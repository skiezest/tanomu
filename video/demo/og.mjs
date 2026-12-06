// Captures the landing page's link preview from og.html: the landing demo stepped on the stageshow kit's virtual
// clock (as record.mjs does) to a beat, then held there for `after` ms, and the page captured at 2x (2400×1260).
//
// node video/demo/og.mjs <out.png> [mark] [after ms]
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { ROOT, openChrome, serveRepo } from './chrome.mjs'

const [out, mark = 'add', afterArg = '2600'] = process.argv.slice(2)
if (!out) throw new Error('usage: node video/demo/og.mjs <out.png> [mark] [after ms]')
const after = Math.round((Number(afterArg) / 1000) * 60)

const clock = ts.transpileModule(readFileSync(join(ROOT, 'src/renderer/src/features/welcome/kit/clock.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
// Math.random seeded too (mulberry32), so the graph lays its new notes out the same way on every capture.
const seed = `(function(){var a=42;Math.random=function(){a|=0;a=a+0x6d2b79f5|0;var t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};})();`
const install = `${seed}(function(){var exports={};${clock}\nexports.installVirtualClock({fps:60,epoch:Date.UTC(2026,11,4,10,0,0)});})();`

const server = await serveRepo()
const page = await openChrome({ width: 1200, height: 630, scale: 2 })
await page.send('Page.addScriptToEvaluateOnNewDocument', { source: install })
await page.open(`${server.origin}/video/demo/og.html`, `!!window.__stageshow?.clock && !!document.querySelector('.ss-stage')`)

const step = `window.__stageshow.clock.step().then(() => document.querySelector('.ss-stage')?.getAttribute('data-mark') ?? '')`
let at = 0
for (; at < 60 * 90; at++) if ((await page.evaluate(step)) === mark) break
if (at >= 60 * 90) throw new Error(`the demo never reached "${mark}"`)
for (let i = 0; i < after; i++) await page.evaluate(step)

const shot = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
writeFileSync(out, Buffer.from(shot.data, 'base64'))
console.log(`captured "${mark}" + ${afterArg} ms (frame ${at + after}) to ${out}`)
page.close()
server.close()
