// Renders the demo cut's stills from cards.html to <out>/<name>.png at 2x, as the footage is: the backdrop
// alone (plate) and the app icon with its shadow (icon).
//
// node video/demo/cards.mjs <out>
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openChrome, serveRepo } from './chrome.mjs'

const [out] = process.argv.slice(2)
if (!out) throw new Error('usage: node video/demo/cards.mjs <out>')
mkdirSync(out, { recursive: true })

const server = await serveRepo()
const page = await openChrome({ width: 1080, height: 1080, scale: 2, transparent: true })
await page.open(`${server.origin}/video/demo/cards.html`, `[...document.images].every((i) => i.complete)`)
const names = await page.evaluate(`[...document.querySelectorAll('[data-name]')].map((e) => e.dataset.name)`)
for (const name of names) {
  const box = await page.evaluate(`(() => {
    for (const e of document.querySelectorAll('[data-name]')) e.classList.toggle('on', e.dataset.name === ${JSON.stringify(name)})
    const b = document.querySelector('[data-name=${JSON.stringify(name)}]').getBoundingClientRect()
    return { x: b.x, y: b.y, width: b.width, height: b.height }
  })()`)
  const shot = await page.send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 }, captureBeyondViewport: true })
  writeFileSync(join(out, `${name}.png`), Buffer.from(shot.data, 'base64'))
  console.log(name)
}
page.close()
server.close()
