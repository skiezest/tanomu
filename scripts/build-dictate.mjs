// Builds the native dictation helper (src/native/scop-dictate.swift) into
// resources/bin/scop-dictate. macOS only; elsewhere it warns and skips, and Tanomu
// reports dictation as unavailable. Skips the compile when the binary is newer
// than its sources.
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasArchs, swiftc } from './native-arch.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'src/native/scop-dictate.swift')
const plist = join(root, 'src/native/scop-dictate.plist')
const output = join(root, 'resources/bin/scop-dictate')

if (process.platform !== 'darwin') {
  console.warn('[build-dictate] Skipped: the dictation helper builds on macOS only.')
  process.exit(0)
}

const mtime = (path) => statSync(path).mtimeMs
if (existsSync(output) && mtime(output) > Math.max(mtime(source), mtime(plist)) && hasArchs(output)) {
  console.log('[build-dictate] Up to date.')
  process.exit(0)
}

mkdirSync(dirname(output), { recursive: true })
// The plist goes into the binary itself: a command-line tool needs its own usage
// descriptions before macOS lets it ask for the microphone or speech recognition.
const embedPlist = ['-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', plist]
// Without a target swiftc stamps the build Mac's own macOS as the minimum, and the helper
// then refuses to start on any older Mac. The source guards newer APIs with #available.
// A release (SCOP_UNIVERSAL=1) builds it for Apple silicon and Intel in one binary.
swiftc({ source, output, extra: embedPlist })
console.log(`[build-dictate] Built ${output}`)
