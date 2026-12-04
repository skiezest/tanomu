import type { StageSize } from '@shared/bridge'
import { parseKey, type KeyPress } from './keys'
import type { Cdp } from './cdp'
import type { ClickTarget } from './args'
import { FOCUSED_POINT, PAGE_INFO, SELECT_FOCUSED, SNAPSHOT, find, hasText, settle } from './page-scripts'
import { describeChanges, formatSnapshot, type Snapshot } from './snapshot'

export interface PageInfo {
  url: string
  title: string
}

interface EvaluateResult<T> {
  result: { value?: T }
  exceptionDetails?: { text: string; exception?: { description?: string } }
}

export interface DriverOptions {
  /** How long open() waits for the page to load. */
  loadTimeoutMs?: number
  /** How long the page must stay unchanged after an action before its answer goes back. */
  quietMs?: number
  /** The longest an action waits for the page to go quiet. */
  settleMaxMs?: number
  /** How long an action waits for its target to show up (and be enabled). */
  findTimeoutMs?: number
  sleep?: (ms: number) => Promise<void>
}

/** A target found on the page. */
export interface Found {
  x: number
  y: number
  ref?: string | null
  name?: string
  disabled?: boolean
}

/** Evaluations fail this way when the page navigated away mid-script. */
const NAVIGATED = /context was destroyed|navigated or closed|Cannot find context/i

/**
 * Drives one page over CDP: the actions behind the scop_browser_* tools and the
 * user's input when they take over. Knows nothing about Electron; see cdp.ts.
 * Every coordinate is in CSS pixels of the page's viewport.
 *
 * Nothing here sleeps for a fixed time: an action waits for its target to show
 * up, then for the page to go quiet (or for the navigation it started to load),
 * so a fast page answers in tens of milliseconds and a slow one still settles.
 */
export class BrowserDriver {
  private readonly loadTimeoutMs: number
  private readonly quietMs: number
  private readonly settleMaxMs: number
  private readonly findTimeoutMs: number
  private readonly sleep: (ms: number) => Promise<void>
  /** The page as the agent last saw it, so an action can answer with what changed. */
  private seen: Snapshot | undefined
  private mainFrame: string | undefined
  /** Main-frame navigations started so far, and whether one is loading, from CDP events. */
  private navigations = 0
  private loading = false

  constructor(
    private readonly cdp: Cdp,
    options: DriverOptions = {},
  ) {
    this.loadTimeoutMs = options.loadTimeoutMs ?? 15_000
    this.quietMs = options.quietMs ?? 60
    this.settleMaxMs = options.settleMaxMs ?? 1500
    this.findTimeoutMs = options.findTimeoutMs ?? 5000
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    cdp.on?.((method, params) => this.onEvent(method, params ?? {}))
  }

  async init(): Promise<void> {
    await this.cdp.send('Page.enable')
    await this.cdp.send('Runtime.enable')
    const tree = await this.cdp.send<{ frameTree?: { frame: { id: string } } }>('Page.getFrameTree').catch(() => undefined)
    this.mainFrame = tree?.frameTree?.frame.id
  }

  private onEvent(method: string, params: Record<string, unknown>): void {
    const frame = params.frame as { id: string; parentId?: string } | undefined
    if (method === 'Page.frameNavigated' && frame && !frame.parentId) this.mainFrame = frame.id
    const main = !this.mainFrame || params.frameId === this.mainFrame
    if ((method === 'Page.frameRequestedNavigation' || method === 'Page.frameStartedLoading') && main) {
      this.navigations++
      this.loading = true
    } else if ((method === 'Page.frameStoppedLoading' && main) || method === 'Page.loadEventFired') {
      this.loading = false
    }
  }

  /**
   * Emulates a viewport size. Kept a desktop viewport (mobile: false) even at
   * phone widths: media queries still respond, and pages without a viewport meta
   * tag don't lay out at 980px, so screenshot pixels, read() coordinates and
   * clicks all share one space.
   */
  async setViewport(size: StageSize): Promise<void> {
    await this.cdp.send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 0, mobile: false })
  }

  /** Opens a URL and waits until it has loaded and rendered. */
  async open(url: string): Promise<PageInfo> {
    const result = await this.cdp.send<{ errorText?: string }>('Page.navigate', { url })
    if (result.errorText) throw new Error(`Couldn't open ${url}: ${result.errorText}. Is the server running?`)
    this.seen = undefined
    await this.waitForLoad(this.loadTimeoutMs)
    // Apps render after load (module scripts, data fetches): wait for that to settle too.
    await this.quiet(this.settleMaxMs * 2)
    return this.info()
  }

  async info(): Promise<PageInfo & { width: number; height: number }> {
    const { url, title, width, height } = await this.evaluate<{ url: string; title: string; width: number; height: number }>(PAGE_INFO)
    return { url, title, width, height }
  }

  /**
   * Where a target is, scrolled into view. Waits for it to show up and be
   * enabled, so the agent can act on what's about to appear without reading
   * first. A ref the page has since re-rendered falls back to its name.
   */
  async locate(target: ClickTarget, timeoutMs = this.findTimeoutMs): Promise<Found> {
    if ('x' in target) return target
    const byName = 'ref' in target && target.ref ? this.seen?.elements.find((element) => element.ref === target.ref)?.name : undefined
    const deadline = Date.now() + timeoutMs
    let disabled: Found | undefined
    for (;;) {
      const found =
        (await this.evaluateOrNull<Found>(find('name' in target ? { name: target.name } : { selector: target.selector }))) ??
        (byName ? await this.evaluateOrNull<Found>(find({ name: byName })) : null)
      if (found && !found.disabled) return found
      if (found) disabled = found
      if (Date.now() > deadline) break
      await this.sleep(50)
    }
    if (disabled) throw new Error(`${describe(target)} is disabled.`)
    throw new Error(`Nothing on the page matches ${describe(target)} (waited ${Math.round(timeoutMs / 1000)} s).`)
  }

  /** Clicks a point or an element; resolves with what it clicked. Doesn't wait for the page: call settle(). */
  async click(target: ClickTarget, count = 1): Promise<Found> {
    const found = await this.locate(target)
    await this.mouseClick(found.x, found.y, count)
    return found
  }

  /**
   * Types text into the focused field, or into the target after clicking it.
   * `replace` selects what's in the field first, so the text replaces it.
   */
  async type(text: string, target?: ClickTarget, replace = false): Promise<Found | undefined> {
    const found = target ? await this.click(target) : undefined
    if (replace) await this.evaluate(SELECT_FOCUSED)
    await this.cdp.send('Input.insertText', { text })
    return found ?? (await this.evaluate<Found | null>(FOCUSED_POINT)) ?? undefined
  }

  /** Presses a key. Doesn't wait for the page (the user's keys go through here too). */
  async key(key: string | KeyPress): Promise<void> {
    const press = typeof key === 'string' ? parseKey(key) : key
    const base = { key: press.key, code: press.code, windowsVirtualKeyCode: press.windowsVirtualKeyCode, modifiers: press.modifiers }
    await this.cdp.send('Input.dispatchKeyEvent', { type: press.text ? 'keyDown' : 'rawKeyDown', ...base, ...(press.text ? { text: press.text } : {}) })
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }

  /** Scrolls with the mouse wheel at a point (the viewport's center by default). */
  async scroll(delta: { dx?: number; dy?: number; x?: number; y?: number }): Promise<{ x: number; y: number }> {
    const { width, height } = await this.info()
    const x = delta.x ?? Math.round(width / 2)
    const y = delta.y ?? Math.round(height / 2)
    const deltaX = delta.dx ?? 0
    const deltaY = delta.dy ?? (delta.dx === undefined ? Math.round(height * 0.8) : 0)
    await this.wheel(x, y, deltaX, deltaY)
    return { x, y }
  }

  /** Waits until some text shows on the page. */
  async waitForText(text: string, timeoutMs = 10_000): Promise<void> {
    const deadline = Date.now() + timeoutMs
    while (!(await this.evaluate<boolean>(hasText(text)).catch(() => false))) {
      if (Date.now() > deadline) throw new Error(`"${text}" didn't show on the page within ${Math.round(timeoutMs / 1000)} s.`)
      await this.sleep(50)
    }
  }

  /** The viewport as an image, base64: PNG to keep, JPEG (smaller to send) to look at. */
  async screenshot(format: 'png' | 'jpeg' = 'png'): Promise<string> {
    const { data } = await this.cdp.send<{ data: string }>('Page.captureScreenshot', format === 'jpeg' ? { format, quality: 80 } : { format })
    return data
  }

  /** The page as data. */
  snapshot(): Promise<Snapshot> {
    return this.evaluate<Snapshot>(SNAPSHOT)
  }

  /** The whole page as text, with refs for each interactive element. */
  async read(): Promise<string> {
    this.seen = await this.snapshot()
    return formatSnapshot(this.seen)
  }

  /** What changed on the page since the agent last saw it (its last read or action). */
  async changes(): Promise<string> {
    const before = this.seen
    this.seen = await this.snapshot()
    return describeChanges(before, this.seen)
  }

  /**
   * Waits for the page to respond to an action: until it stops changing, and,
   * when the action started a navigation, until the new page has loaded and
   * rendered.
   */
  async settle(): Promise<void> {
    const navigations = this.navigations
    const navigated = !(await this.quiet(this.settleMaxMs))
    if (!this.cdp.on && !navigated) {
      // Without CDP events a navigation can't be seen starting; check the document.
      if ((await this.evaluate<string>('document.readyState').catch(() => 'loading')) === 'complete') return
    } else if (!navigated && navigations === this.navigations && !this.loading) return
    await this.waitForLoad(5000).catch(() => undefined)
    await this.quiet(this.settleMaxMs)
  }

  async mouseClick(x: number, y: number, count = 1): Promise<void> {
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    for (let click = 1; click <= count; click++) {
      await this.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: click })
      await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: click })
    }
  }

  async wheel(x: number, y: number, deltaX: number, deltaY: number): Promise<void> {
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY })
  }

  insertText(text: string): Promise<unknown> {
    return this.cdp.send('Input.insertText', { text })
  }

  /** Waits for the page to go quiet; false when it navigated away meanwhile. */
  private async quiet(maxMs: number): Promise<boolean> {
    try {
      await this.evaluate(settle(this.quietMs, maxMs))
      return true
    } catch (error) {
      if (NAVIGATED.test((error as Error).message)) return false
      throw error
    }
  }

  private async waitForLoad(timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const ready = await this.evaluate<string>('document.readyState').catch(() => 'loading')
      if (ready === 'complete' && !this.loading) return
      if (Date.now() > deadline) {
        // Pages that keep loading (streams, long polls) are still usable once interactive.
        if (ready === 'interactive' || ready === 'complete') return
        throw new Error('The page is still loading. Try scop_browser_read or a screenshot in a moment.')
      }
      await this.sleep(50)
    }
  }

  /** Evaluates, answering null while the page is between documents. */
  private async evaluateOrNull<T>(expression: string): Promise<T | null> {
    try {
      return (await this.evaluate<T | null>(expression)) ?? null
    } catch (error) {
      if (NAVIGATED.test((error as Error).message)) return null
      throw error
    }
  }

  private async evaluate<T>(expression: string): Promise<T> {
    const response = await this.cdp.send<EvaluateResult<T>>('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text)
    }
    return response.result.value as T
  }
}

function describe(target: Exclude<ClickTarget, { x: number }>): string {
  if ('name' in target) return `"${target.name}"`
  return target.ref ?? target.selector
}
