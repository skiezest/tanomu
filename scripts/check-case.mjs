// macOS file systems ignore case, so `./Inbox` and `./inbox` are the same module there.
// Linux CI would not notice; fail when two source modules differ only in case.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const seen = new Map()
const clashes = []
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path)
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      const key = path.replace(/\.(ts|tsx|js|mjs)$/, '').toLowerCase()
      const other = seen.get(key)
      if (other && other.replace(/\.\w+$/, '') !== path.replace(/\.\w+$/, '')) clashes.push(`${other} ↔ ${path}`)
      seen.set(key, path)
    }
  }
}
walk('src')
if (clashes.length) {
  console.error(`Modules that clash on a case-insensitive disk:\n${clashes.join('\n')}`)
  process.exit(1)
}
