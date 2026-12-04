import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BrowserDriver, type Found } from './browser-driver'
import { runSteps } from './browser-steps'
import type { Cdp } from './cdp'
import type { Snapshot } from './snapshot'

/** A page behind a fake CDP: answers the driver's scripts from plain state the test changes. */
function fakePage() {
  const page = {
    /** Answers to find(), by what was asked for; a function runs on each try. */
    find: new Map<string, () => Found | null>(),
    snapshot: {
      title: 'App',
      url: 'http://localhost:5173/',
      viewport: { width: 1280, height: 800 },
      scroll: { x: 0, y: 0, width: 1280, height: 800 },
      elements: [],
      text: '',
    } as Snapshot,
    readyState: 'complete',
    sent: [] as string[],
    sleeps: [] as number[],
    settles: 0,
    /** Runs when the mouse is released, like a click handler. */
    onClick: () => {},
    listener: undefined as ((method: string, params?: Record<string, unknown>) => void) | undefined,
  }
  const cdp: Cdp = {
    async send<T>(method: string, params?: Record<string, unknown>): Promise<T> {
      page.sent.push(method === 'Input.dispatchMouseEvent' ? `mouse:${params?.type}` : method)
      if (method === 'Input.dispatchMouseEvent' && params?.type === 'mouseReleased') page.onClick()
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'main' } } } as T
      if (method !== 'Runtime.evaluate') return {} as T
      const expression = String(params?.expression)
      const value = (() => {
        if (expression.includes('MutationObserver')) return page.settles++
        if (expression === 'document.readyState') return page.readyState
        if (expression.includes('__scopRefs')) return page.snapshot
        const asked = /const target = (\{.*\})/.exec(expression)?.[1]
        if (asked) {
          const target = JSON.parse(asked) as { name?: string; selector?: string }
          return page.find.get(target.name ?? target.selector ?? '')?.() ?? null
        }
        if (expression.includes('activeElement')) return null
        return undefined
      })()
      return { result: { value } } as T
    },
    on(listener) {
      page.listener = listener
    },
  }
  const driver = new BrowserDriver(cdp, {
    sleep: async (ms) => {
      page.sleeps.push(ms)
    },
  })
  return { page, driver }
}

test('clicking by name waits for the element to show up, then answers with what changed', async () => {
  const { page, driver } = fakePage()
  await driver.init()
  await driver.read()
  let tries = 0
  page.find.set('Look around', () => (++tries < 3 ? null : { x: 10, y: 20, ref: 'e4', name: 'Look around a sample project' }))
  page.onClick = () => {
    page.snapshot = { ...page.snapshot, elements: [{ ref: 'e5', role: 'button', name: 'New task', value: '', state: '', where: '' }] }
  }
  const marks: unknown[] = []
  const reply = await runSteps(driver, [{ action: 'click', name: 'Look around' }], (mark) => marks.push(mark))
  assert.equal(reply, 'Clicked "Look around a sample project" [e4].\n\nThe page changed:\nElements:\n+ [e5] button "New task"')
  assert.deepEqual(marks, [{ kind: 'click', x: 10, y: 20 }])
  assert.equal(tries, 3)
  // Polls while it waits; never a fixed sleep after the click.
  assert.deepEqual(page.sleeps, [50, 50])
  assert.equal(page.settles, 1)
})

test('a click that starts a navigation waits for the new page to load', async () => {
  const { page, driver } = fakePage()
  await driver.init()
  page.find.set('Docs', () => ({ x: 5, y: 5 }))
  page.onClick = () => {
    page.readyState = 'loading'
    page.listener?.('Page.frameStartedLoading', { frameId: 'main' })
    let polls = 0
    page.find.set('poll', () => null)
    // The page finishes loading after a few polls.
    const original = page.sleeps.push.bind(page.sleeps)
    page.sleeps.push = (...ms: number[]) => {
      if (++polls === 3) {
        page.readyState = 'complete'
        page.listener?.('Page.loadEventFired', {})
      }
      return original(...ms)
    }
  }
  await runSteps(driver, [{ action: 'click', name: 'Docs' }], () => {})
  assert.equal(page.readyState, 'complete')
  assert.equal(page.settles, 2, 'went quiet before and after the load')
  assert.ok(page.sleeps.length >= 3)
})

test('a ref the page re-rendered falls back to the name it had', async () => {
  const { page, driver } = fakePage()
  page.snapshot = { ...page.snapshot, elements: [{ ref: 'e7', role: 'button', name: 'Save', value: '', state: '', where: '' }] }
  await driver.read()
  page.find.set('Save', () => ({ x: 1, y: 2, ref: null, name: 'Save' }))
  const found = await driver.click({ selector: '[data-scop-ref="e7"]', ref: 'e7' })
  assert.deepEqual(found, { x: 1, y: 2, ref: null, name: 'Save' })
})

test('a step that fails says which, and what had changed by then', async () => {
  const { page, driver } = fakePage()
  const quick = new BrowserDriver({ send: (method, params) => (driver as unknown as { cdp: Cdp }).cdp.send(method, params) }, { findTimeoutMs: 0, sleep: async () => {} })
  page.find.set('Title', () => ({ x: 3, y: 4, name: 'Title' }))
  page.find.set('Create', () => ({ x: 9, y: 9, name: 'Create', disabled: true }))
  await assert.rejects(
    runSteps(
      quick,
      [
        { action: 'type', name: 'Title', text: 'Dark mode' },
        { action: 'click', name: 'Create' },
      ],
      () => {},
    ),
    (error: Error) => {
      assert.match(error.message, /^1\. Typed "Dark mode" into "Title"\.\nStep 2 \(click\) failed: "Create" is disabled\./)
      assert.match(error.message, /Now on a new page/)
      return true
    },
  )
  await assert.rejects(runSteps(quick, [], () => {}), /at least one step/)
})
