// Headless Chrome over the DevTools protocol, and a static server for the repo, for the demo cut's
// recorder and cards. Needs Google Chrome in /Applications and Node 22 or later (its WebSocket).
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, normalize, resolve } from 'node:path'

export const ROOT = resolve(import.meta.dirname, '../..')
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' }

/** Serves the repo's files on localhost, so pages under video/demo can load the site's styles and demo.js. */
export async function serveRepo() {
  const server = createServer((req, res) => {
    const path = normalize(join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)))
    if (!path.startsWith(ROOT)) return void res.writeHead(403).end()
    try {
      if (!statSync(path).isFile()) throw new Error()
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path))
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A headless Chrome tab at `width`×`height` CSS px and `scale` device pixels each, with `send` and `evaluate`. */
export async function openChrome({ width, height, scale = 2, transparent = false }) {
  const port = 9400 + Math.floor(Math.random() * 400)
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'demo-cut-'))}`,
    '--hide-scrollbars',
    '--no-first-run',
    `--window-size=${width},${height}`,
    '--force-color-profile=srgb',
    'about:blank',
  ])
  let target
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200)
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')
    } catch {}
  }
  if (!target) throw new Error('Chrome did not start')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r))
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  })
  const send = (method, params = {}) =>
    new Promise((ok, fail) => {
      const n = ++id
      pending.set(n, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : ok(m.result)))
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400))
    return r.result.value
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
  if (transparent) await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
  const close = () => {
    ws.close()
    chrome.kill()
  }
  /** Opens `url` and waits until `ready` (an expression) is true and the fonts have loaded. */
  const open = async (url, ready = 'true') => {
    await send('Page.navigate', { url })
    for (let i = 0; i < 100; i++) {
      await sleep(100)
      try {
        if (await evaluate(`document.readyState === 'complete' && (${ready})`)) break
      } catch {}
    }
    await evaluate('document.fonts.ready.then(() => true)')
    await sleep(300)
  }
  return { send, evaluate, open, close }
}
