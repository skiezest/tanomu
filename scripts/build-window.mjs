// Builds the window-control helper (src/native/scop-window.swift) into
// resources/bin/Tanomu Window Control.app. macOS only; elsewhere it warns and
// skips, and Tanomu reports window control as unavailable. Skips the build when
// the bundle is newer than its sources.
//
// The helper holds Accessibility and Screen Recording under its own name, and
// macOS ties those grants to its code signature. So the build is reproducible:
// compiled from inside src/native (no absolute paths in the binary) and signed
// ad hoc, the same sources give the same signature on every Mac and checkout,
// and a grant survives reinstalling Tanomu until this helper's code changes.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasArchs, swiftc, universal } from './native-arch.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const native = join(root, 'src/native')
const sources = ['scop-window.swift', 'scop-window.plist'].map((name) => join(native, name))
const icon = join(root, 'build/icon.png')
const bundle = join(root, 'resources/bin/Tanomu Window Control.app')
const binary = join(bundle, 'Contents/MacOS/scop-window')

if (process.platform !== 'darwin') {
  console.warn('[build-window] Skipped: the window-control helper builds on macOS only.')
  process.exit(0)
}

const mtime = (path) => statSync(path).mtimeMs
if (existsSync(binary) && mtime(binary) > Math.max(...[...sources, icon].map(mtime)) && hasArchs(binary)) {
  console.log('[build-window] Up to date.')
  process.exit(0)
}

rmSync(bundle, { recursive: true, force: true })
mkdirSync(dirname(binary), { recursive: true })
mkdirSync(join(bundle, 'Contents/Resources'), { recursive: true })
copyFileSync(join(native, 'scop-window.plist'), join(bundle, 'Contents/Info.plist'))
// A build from source keeps its old flags (no -target), so this Mac's grants survive. A release
// (SCOP_UNIVERSAL=1) pins macOS 14 as the minimum and holds Apple silicon and Intel.
swiftc({ source: 'scop-window.swift', output: binary, cwd: native, pinTarget: universal })

// Tanomu's icon, so System Settings shows something recognisable next to "Tanomu Window Control".
const iconset = join(mkdtempSync(join(tmpdir(), 'scop-window-')), 'icon.iconset')
mkdirSync(iconset)
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`
    execFileSync('sips', ['-z', String(size * scale), String(size * scale), icon, '--out', join(iconset, name)], { stdio: 'ignore' })
  }
}
execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(bundle, 'Contents/Resources/icon.icns')])
rmSync(dirname(iconset), { recursive: true, force: true })

execFileSync('codesign', ['--force', '--sign', '-', bundle], { stdio: 'inherit' })
console.log(`[build-window] Built ${bundle}`)
