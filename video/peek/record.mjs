// Records a peek scene (columns.html or windows.html) frame by frame on the stageshow kit's virtual clock, as video/demo/record.mjs
// does for the landing demo: every frame is exactly 1/60 s on, so nothing drops however slow the capture. Writes
// <out>/frames/00000.jpg… at 2x (2160×2160) and <out>/log.json: per frame, the scene's time, its beat and the cursor.
// Records one loop of the scene and one frame more, which should match the first (compose.py checks).
//
// node video/peek/record.mjs <out> [scene]                 the loop of columns.html (the default) or windows.html
// node video/peek/record.mjs <out> [scene] --at 1.5,2.6    stills at those times (<scene>.html?t=), to check a layout
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { ROOT, openChrome, serveRepo } from '../demo/chrome.mjs'

const args = process.argv.slice(2)
const out = args[0]
const at = args.indexOf('--at')
const times = at > 0 ? args[at + 1] : null
const name = args[1] && args[1] !== '--at' ? args[1] : 'columns'
if (!out || !['columns', 'windows', 'aqua'].includes(name)) throw new Error('usage: node video/peek/record.mjs <out> [columns|windows|aqua] [--at t1,t2,…]')
const server = await serveRepo()
const page = await openChrome({ width: 1080, height: 1080, scale: 2 })
const scene = `${server.origin}/video/peek/${name}.html`
const ready = `!!window.__peek && document.fonts.status === 'loaded'`

if (times) {
  mkdirSync(out, { recursive: true })
  for (const t of times.split(',')) {
    await page.open(`${scene}?t=${t}`, ready)
    const shot = await page.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(out, `t${Number(t).toFixed(2).padStart(6, '0')}.png`), Buffer.from(shot.data, 'base64'))
    console.log('still', t)
  }
} else {
  mkdirSync(join(out, 'frames'), { recursive: true })
  // The kit's clock, installed before the scene's script runs, so the scene only moves when we step it.
  const clock = ts.transpileModule(readFileSync(join(ROOT, 'src/renderer/src/features/welcome/kit/clock.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const install = `(function(){var exports={};${clock}\nexports.installVirtualClock({fps:60,epoch:Date.UTC(2026,11,9,9,50,0)});})();`
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: install })
  await page.open(scene, ready)

  const loop = await page.evaluate('window.__peek.loop')
  const frames = Math.round(loop * 60) + 1
  const probe = `(async () => {
    await window.__stageshow.clock.step()
    const p = window.__peek
    return { t: Math.round(p.t * 1e6) / 1e6, mark: p.mark, hover: p.hover, cur: p.cur, strip: Math.round(p.strip * 100) / 100, cursor: p.cursor.map((v) => Math.round(v * 10) / 10), pressed: p.pressed, event: p.event, edges: p.edges, mid: p.mid, edgeShot: p.edgeShot ?? null, lean: p.lean ?? null, hand: p.hand ?? null }
  })()`
  const capture = async (f) => {
    const shot = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 94, fromSurface: true })
    writeFileSync(join(out, 'frames', `${String(f).padStart(5, '0')}.jpg`), Buffer.from(shot.data, 'base64'))
  }
  const log = []
  const started = Date.now()
  for (let f = 0; f < frames; f++) {
    const state = await page.evaluate(probe)
    await capture(f)
    log.push({ f, ...state })
    if (f % 120 === 0) console.log(`frame ${f}/${frames} ${state.mark} ${((Date.now() - started) / 1000).toFixed(0)}s`)
  }
  writeFileSync(join(out, 'log.json'), JSON.stringify(log))

  // Now and then headless Chrome hands back a frame drawn wrong (every tile showing the same piece of the page): in
  // the video, a cut of a frame or two. cuts.py finds them; the scene runs on the virtual clock, so it's started over
  // and stepped to each of them to capture it again, until there are none.
  for (let pass = 1; ; pass++) {
    const wrong = JSON.parse(execFileSync('python3', [join(import.meta.dirname, 'cuts.py'), out], { encoding: 'utf8' }))
    if (!wrong.length) break
    if (pass > 3) throw new Error(`frames ${wrong.join(', ')} keep coming out wrong`)
    console.log('drawn wrong, capturing again:', wrong.join(', '))
    await page.open(scene, ready)
    for (let f = 0; f <= wrong.at(-1); f++) {
      await page.evaluate('window.__stageshow.clock.step()')
      if (wrong.includes(f)) await capture(f)
    }
  }
  console.log('recorded', frames, 'frames to', out)
}
page.close()
server.close()
