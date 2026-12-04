// Summarises bench runs (out/bench/<variant>-<n>.json) as a markdown table. See README.md.
import { readdirSync, readFileSync } from 'node:fs'

const dir = process.argv[2] ?? 'out/bench'
const runs = new Map()
for (const file of readdirSync(dir).filter((name) => /^(before|steps|batch)-\d+\.json$/.test(name))) {
  const run = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'))
  const variant = file.split('-')[0]
  runs.set(variant, [...(runs.get(variant) ?? []), run])
}
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}
const rows = []
for (const variant of ['before', 'steps', 'batch']) {
  const list = runs.get(variant)
  if (!list) continue
  const summary = list.map(({ calls, turnMs }) => {
    const chars = calls.reduce((sum, call) => sum + call.chars, 0)
    const imageTokens = calls.reduce((sum, call) => sum + (call.imagePx ? Math.ceil(call.imagePx / 750) : 0), 0)
    const toolMs = calls.reduce((sum, call) => sum + call.ms, 0)
    return {
      calls: calls.length,
      reads: calls.filter((call) => call.tool === 'read').length,
      screenshots: calls.filter((call) => call.tool === 'screenshot').length,
      chars,
      tokens: Math.round(chars / 4) + imageTokens,
      toolMs,
      wallMs: toolMs + (calls.length - 1) * turnMs,
    }
  })
  const pick = (key) => median(summary.map((run) => run[key]))
  rows.push({ variant, runs: list.length, ...Object.fromEntries(['calls', 'reads', 'screenshots', 'chars', 'tokens', 'toolMs', 'wallMs'].map((key) => [key, pick(key)])) })
}
console.log('| Drive | Runs | Tool calls | Reads | Screenshots | Text back (chars) | Tokens back (≈) | Tool time | Wall time at 2 s a turn |')
console.log('|---|---|---|---|---|---|---|---|---|')
for (const row of rows) {
  console.log(`| ${row.variant} | ${row.runs} | ${row.calls} | ${row.reads} | ${row.screenshots} | ${row.chars.toLocaleString('en')} | ${row.tokens.toLocaleString('en')} | ${(row.toolMs / 1000).toFixed(2)} s | ${(row.wallMs / 1000).toFixed(1)} s |`)
}
