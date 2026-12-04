/*
 * The "before" half of the Stage bench (SCP-70): the representative drive as an
 * agent ran it against the original tools, which answered an action with only
 * the point it clicked, so the agent read the page before each click and checked
 * after each step. Kept as it was measured; see bench.ts for the current tools.
 */
import { app, BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import { BrowserDriver } from './original/browser-driver'

const URL = process.env.URL ?? 'http://localhost:5871/'
const TITLE = 'Add a dark mode toggle to Settings'
const TURN_MS = Number(process.env.TURN_MS ?? 2000)

interface Call {
  tool: string
  ms: number
  chars: number
  imagePx?: number
}

app.whenReady().then(async () => {
  const calls: Call[] = []
  let known = ''
  try {
    const window = new BrowserWindow({ show: false, width: 1280, height: 800, useContentSize: true, webPreferences: { offscreen: true, partition: `bench-${Date.now()}`, backgroundThrottling: false } })
    await window.webContents.loadURL('about:blank')
    window.webContents.debugger.attach('1.3')
    const driver = new BrowserDriver({ send: (m, p) => window.webContents.debugger.sendCommand(m, p) })
    await driver.init()
    await driver.setViewport({ width: 1280, height: 800 })

    const call = async (tool: string, work: () => Promise<string | { text: string; imagePx: number }>) => {
      if (calls.length) await new Promise((r) => setTimeout(r, TURN_MS))
      const started = performance.now()
      const reply = await work()
      const ms = Math.round(performance.now() - started)
      const text = typeof reply === 'string' ? reply : reply.text
      calls.push({ tool, ms, chars: text.length, imagePx: typeof reply === 'string' ? undefined : reply.imagePx })
      known = tool === 'read' ? text : known + '\n' + text
      return text
    }
    const ref = (name: string) => new RegExp(`\\[(e\\d+)\\] [^\\n]*?"${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).exec(known)?.[1]
    /** Reads until the element shows (the agent reads again when it isn't there yet). */
    const readFor = async (name: string) => {
      for (let i = 0; i < 5 && !ref(name); i++) await call('read', () => driver.read())
      const found = ref(name)
      if (!found) throw new Error(`never found ${name}`)
      return `[data-scop-ref="${found}"]`
    }
    const click = (selector: string) =>
      call('click', async () => {
        const point = await driver.click({ selector })
        const { url } = await driver.info()
        return `Clicked at (${point.x}, ${point.y}) on ${selector}. The page is ${url}.`
      })

    await call('open', async () => {
      const page = await driver.open(URL)
      return `Opened "${page.title || page.url}" (${page.url}) at 1280x800. The user watches this page live on the task's Stage. Call scop_browser_read to find elements to click.`
    })
    await click(await readFor('Get started'))
    await click(await readFor('Sign in…'))
    await click(await readFor('Look around a sample project'))
    await click(await readFor('New task"'))
    const type = (text: string, selector: string) =>
      call('type', async () => {
        await driver.type(text, { selector })
        return `Typed ${JSON.stringify(text)}.`
      })
    await type(TITLE, await readFor('Title'))
    await type('Users keep asking for it.', await readFor('Description'))
    await click(await readFor('Create ⌘↵'))
    await call('read', () => driver.read())
    if (!known.includes(TITLE)) throw new Error('the message did not land')
    await call('screenshot', async () => {
      const data = await driver.screenshot()
      return { text: 'Attached to the task thread (attachments/browser.png).', imagePx: 1280 * 800, bytes: data.length }
    })
  } catch (error) {
    console.error('BENCH FAILED', (error as Error).message, process.env.DEBUG ? known : '')
    app.exit(1)
    return
  }
  writeFileSync(process.env.OUT ?? 'out/bench/before.json', JSON.stringify({ variant: 'before', turnMs: TURN_MS, calls }, null, 2))
  console.log(JSON.stringify(calls))
  app.exit(0)
})
