// Records the landing page's demo (site/demo, built into site/demo.js by `npm run site:build`) for the demo
// cut, frame by frame on the stageshow kit's virtual clock (kit/clock.ts): every frame is exactly 1/60 s
// apart, so nothing drops however slow the capture. Writes <out>/frames/00000.jpg… at 2x (2160×2160) and
// <out>/log.json: per frame, the beat (the stage's data-mark), the cursor and the rects the camera frames.
// `speed` above 1 steps the clock further per frame, so the demo plays that much faster at 60 fps, as smooth.
//
// node video/demo/record.mjs <out> [frames] [speed]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { ROOT, openChrome, serveRepo } from './chrome.mjs'

const [out, framesArg = '2700', speedArg = '1'] = process.argv.slice(2)
if (!out) throw new Error('usage: node video/demo/record.mjs <out> [frames] [speed]')
const frames = Number(framesArg)
const speed = Number(speedArg)
mkdirSync(join(out, 'frames'), { recursive: true })

// The kit's clock, installed before the page's own scripts run, so the demo only moves when we step it.
const clock = ts.transpileModule(readFileSync(join(ROOT, 'src/renderer/src/features/welcome/kit/clock.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const install = `(function(){var exports={};${clock}\nexports.installVirtualClock({fps:${60 / speed},epoch:Date.UTC(2026,11,4,10,0,0)});})();`

const server = await serveRepo()
const page = await openChrome({ width: 1080, height: 1080, scale: 2 })
await page.send('Page.addScriptToEvaluateOnNewDocument', { source: install })
await page.open(`${server.origin}/video/demo/studio.html`, `!!window.__stageshow?.clock && !!document.querySelector('.ss-stage')`)

const probe = `(async () => {
  await window.__stageshow.clock.step()
  const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 10) / 10) }
  return {
    t: window.__stageshow.clock.now(),
    mark: document.querySelector('.ss-stage')?.getAttribute('data-mark') ?? null,
    cursor: r('.ss-cursor__arrow') ?? r('.ss-cursor'),
    window: r('.td-window'),
    editor: r('.td-editor'),
    graph: r('[data-target="graph-canvas"]'),
    delegate: r('.td-dg'),
    messages: r('.td-dg__messages') ?? r('.td-dg-empty'),
    proposal: r('.td-sn'),
    changes: r('.td-dg-changes'),
    composer: r('.td-dg-composer'),
  }
})()`

const log = []
const started = Date.now()
for (let f = 0; f < frames; f++) {
  const state = await page.evaluate(probe)
  const shot = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 93, fromSurface: true })
  writeFileSync(join(out, 'frames', `${String(f).padStart(5, '0')}.jpg`), Buffer.from(shot.data, 'base64'))
  log.push({ f, ...state })
  if (f % 120 === 0) console.log(`frame ${f} ${state.mark ?? ''} ${((Date.now() - started) / 1000).toFixed(0)}s`)
}
writeFileSync(join(out, 'log.json'), JSON.stringify(log))
console.log('recorded', frames, 'frames to', out)
page.close()
server.close()
