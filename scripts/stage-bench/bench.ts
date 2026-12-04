/*
 * The Stage bench (SCP-70): the representative drive through the browser
 * build (`npm run web`), run by a scripted agent against the current browser
 * tools, in a headless Electron page like the Stage's own. Records each tool
 * call: how long it took, how much text (and image) it sent back to the model.
 *
 *   VARIANT=steps  one tool call per action, reading only when a name it needs
 *                  hasn't shown up in an answer yet (an agent exploring)
 *   VARIANT=batch  the clicks and typing in one scop_browser_act (an agent that
 *                  knows the flow, e.g. checking its own change)
 *
 * TURN_MS stands in for the model's turn between calls. See README.md.
 */
import { app, BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import { BrowserDriver } from '../../src/main/stage/browser-driver'
import { runSteps, type BrowserStep } from '../../src/main/stage/browser-steps'

const URL = process.env.URL ?? 'http://localhost:5871/'
const TITLE = 'Add a dark mode toggle to Settings'
const TURN_MS = Number(process.env.TURN_MS ?? 2000)
const VARIANT = process.env.VARIANT ?? 'steps'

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
    const { debugger: cdp } = window.webContents
    cdp.attach('1.3')
    const driver = new BrowserDriver({
      send: (method, params) => cdp.sendCommand(method, params),
      on: (listener) => cdp.on('message', (_event, method, params) => listener(method, params)),
    })
    await driver.init()
    await driver.setViewport({ width: 1280, height: 800 })
    const marks: string[] = []
    const mark = (fields: { kind: string }) => marks.push(fields.kind)

    const call = async (tool: string, work: () => Promise<string | { text: string; imagePx: number }>) => {
      if (calls.length) await new Promise((r) => setTimeout(r, TURN_MS))
      const started = performance.now()
      const reply = await work()
      const ms = Math.round(performance.now() - started)
      const text = typeof reply === 'string' ? reply : reply.text
      calls.push({ tool, ms, chars: text.length, imagePx: typeof reply === 'string' ? undefined : reply.imagePx })
      known = tool === 'read' || tool === 'open' ? text : `${known}\n${text}`
      if (process.env.DEBUG) console.log(`--- ${tool} (${ms} ms)\n${text}`)
      return text
    }
    const seen = (name: string) => known.includes(`"${name}`)
    /** The agent reads only when the element it wants hasn't shown up in anything it got back. */
    const step = async (name: string, action: BrowserStep) => {
      if (!seen(name)) await call('read', () => driver.read())
      await call(action.action, () => runSteps(driver, [action], mark))
    }

    await call('open', async () => {
      const page = await driver.open(URL)
      return `Opened "${page.title || page.url}" at 1280x800; the user watches it live on the task's Stage. Act by ref or name: every action answers with what changed.\n\n${await driver.read()}`
    })
    const flow: [string, BrowserStep][] = [
      ['Get started', { action: 'click', name: 'Get started' }],
      ['Sign in…', { action: 'click', name: 'Sign in…' }],
      ['Look around a sample project', { action: 'click', name: 'Look around a sample project' }],
      ['New task"', { action: 'click', name: 'New task' }],
      ['Title', { action: 'type', name: 'Title', text: TITLE }],
      ['Description', { action: 'type', name: 'Description', text: 'Users keep asking for it.' }],
      ['Create ⌘↵', { action: 'click', name: 'Create ⌘↵' }],
    ]
    if (VARIANT === 'batch') {
      await call('act', () => runSteps(driver, flow.map(([, action]) => action), mark))
    } else {
      for (const [name, action] of flow) await step(name, action)
    }
    if (!known.includes(TITLE)) throw new Error('the new task did not show in any answer')
    await call('screenshot', async () => {
      await driver.screenshot()
      return { text: 'Attached to the task thread (attachments/browser.png).', imagePx: 1280 * 800 }
    })
    if (process.env.SHOT) writeFileSync(process.env.SHOT, Buffer.from(await driver.screenshot(), 'base64'))
  } catch (error) {
    console.error('BENCH FAILED', (error as Error).message, process.env.DEBUG ? known : '')
    app.exit(1)
    return
  }
  writeFileSync(process.env.OUT ?? `out/bench/${VARIANT}.json`, JSON.stringify({ variant: VARIANT, turnMs: TURN_MS, calls }, null, 2))
  console.log(JSON.stringify(calls))
  app.exit(0)
})
