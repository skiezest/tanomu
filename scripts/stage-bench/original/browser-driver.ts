/* The Stage's browser driver as it was before SCP-70, kept so the bench can measure the original. */
import type { StageSize } from '../../../src/shared/bridge'
import { parseKey, type KeyPress } from './keys'
import type { Cdp } from './cdp'
import type { ClickTarget } from '../../../src/main/stage/args'
import { FOCUSED_POINT, PAGE_INFO, READ_PAGE, locate } from './page-scripts'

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
  /** How long actions wait for a navigation they may have caused. */
  settleMs?: number
  sleep?: (ms: number) => Promise<void>
}

/**
 * Drives one page over CDP: the actions behind the scop_browser_* tools and the
 * user's input when they take over. Knows nothing about Electron; see cdp.ts.
 * Every coordinate is in CSS pixels of the page's viewport.
 */
export class BrowserDriver {
  private readonly loadTimeoutMs: number
  private readonly settleMs: number
  private readonly sleep: (ms: number) => Promise<void>

  constructor(
    private readonly cdp: Cdp,
    options: DriverOptions = {},
  ) {
    this.loadTimeoutMs = options.loadTimeoutMs ?? 15_000
    this.settleMs = options.settleMs ?? 250
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  }

  async init(): Promise<void> {
    await this.cdp.send('Page.enable')
    await this.cdp.send('Runtime.enable')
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

  async open(url: string): Promise<PageInfo> {
    const result = await this.cdp.send<{ errorText?: string }>('Page.navigate', { url })
    if (result.errorText) throw new Error(`Couldn't open ${url}: ${result.errorText}. Is the server running?`)
    await this.waitForLoad(this.loadTimeoutMs)
    return this.info()
  }

  async info(): Promise<PageInfo & { width: number; height: number }> {
    const { url, title, width, height } = await this.evaluate<{ url: string; title: string; width: number; height: number }>(PAGE_INFO)
    return { url, title, width, height }
  }

  /** Clicks a point or an element; resolves with the point clicked. */
  async click(target: ClickTarget): Promise<{ x: number; y: number }> {
    const point = 'selector' in target ? await this.locate(target.selector) : target
    await this.mouseClick(point.x, point.y)
    await this.settle()
    return point
  }

  /** Types text into the focused field, or into the target after clicking it. */
  async type(text: string, target?: ClickTarget): Promise<{ x: number; y: number } | undefined> {
    const point = target ? await this.click(target) : undefined
    await this.cdp.send('Input.insertText', { text })
    return point ?? (await this.evaluate<{ x: number; y: number } | null>(FOCUSED_POINT)) ?? undefined
  }

  async key(key: string | KeyPress): Promise<void> {
    const press = typeof key === 'string' ? parseKey(key) : key
    const base = { key: press.key, code: press.code, windowsVirtualKeyCode: press.windowsVirtualKeyCode, modifiers: press.modifiers }
    await this.cdp.send('Input.dispatchKeyEvent', { type: press.text ? 'keyDown' : 'rawKeyDown', ...base, ...(press.text ? { text: press.text } : {}) })
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
    await this.settle()
  }

  /** Scrolls with the mouse wheel at a point (the viewport's center by default). */
  async scroll(delta: { dx?: number; dy?: number; x?: number; y?: number }): Promise<{ x: number; y: number }> {
    const { width, height } = await this.info()
    const x = delta.x ?? Math.round(width / 2)
    const y = delta.y ?? Math.round(height / 2)
    const deltaX = delta.dx ?? 0
    const deltaY = delta.dy ?? (delta.dx === undefined ? Math.round(height * 0.8) : 0)
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY })
    await this.sleep(120) // let smooth scrolling land before a screenshot
    return { x, y }
  }

  /** A PNG of the viewport, base64. */
  async screenshot(): Promise<string> {
    const { data } = await this.cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png' })
    return data
  }

  /** A text snapshot with refs for each interactive element. */
  read(): Promise<string> {
    return this.evaluate<string>(READ_PAGE)
  }

  async mouseClick(x: number, y: number): Promise<void> {
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 })
  }

  async wheel(x: number, y: number, deltaX: number, deltaY: number): Promise<void> {
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY })
  }

  insertText(text: string): Promise<unknown> {
    return this.cdp.send('Input.insertText', { text })
  }

  private async locate(selector: string): Promise<{ x: number; y: number }> {
    const point = await this.evaluate<{ x: number; y: number } | null>(locate(selector))
    if (!point) throw new Error(`Nothing on the page matches ${selector}. Call scop_browser_read to see what's there.`)
    return point
  }

  /** Waits briefly in case the action started a navigation, then for that page to load. */
  private async settle(): Promise<void> {
    await this.sleep(this.settleMs)
    await this.waitForLoad(5000).catch(() => undefined)
  }

  private async waitForLoad(timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const ready = await this.evaluate<string>('document.readyState').catch(() => 'loading')
      if (ready === 'complete') return
      if (Date.now() > deadline) {
        // Pages that keep loading (streams, long polls) are still usable once interactive.
        if (ready === 'interactive') return
        throw new Error('The page is still loading. Try scop_browser_read or a screenshot in a moment.')
      }
      await this.sleep(100)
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
