// How the Swift helpers (scop-dictate, Tanomu Window Control) are compiled. A build from source is
// for this Mac: its own architecture, and the window helper keeps the flags its ad hoc signature
// (and so its Accessibility and Screen Recording grants) was made with. A release sets
// SCOP_UNIVERSAL=1: each helper is compiled for Apple silicon and Intel with macOS 14 as the
// minimum, then joined with lipo, so the same binary runs in the universal app on any Mac it
// supports (electron-builder copies identical files into both halves of a universal app).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const MIN_MACOS = '14'
export const universal = process.env.SCOP_UNIVERSAL === '1'
const own = process.arch === 'x64' ? 'x86_64' : 'arm64'
export const archs = universal ? ['arm64', 'x86_64'] : [own]

/** The architectures in a Mach-O file, or [] when it can't be read. */
export function archsOf(binary) {
  try {
    return execFileSync('lipo', ['-archs', binary], { encoding: 'utf8' }).trim().split(/\s+/)
  } catch {
    return []
  }
}

/** True when `binary` already holds every architecture this build needs. */
export function hasArchs(binary) {
  const found = archsOf(binary)
  return archs.every((arch) => found.includes(arch))
}

/**
 * Compiles `source` (relative to `cwd`) to `output`. `pinTarget` passes -target <arch>-apple-macos14
 * even for a single-architecture build; a universal build always does.
 */
export function swiftc({ source, output, cwd, extra = [], pinTarget = true }) {
  if (archs.length === 1) {
    const target = pinTarget ? ['-target', `${archs[0]}-apple-macos${MIN_MACOS}`] : []
    execFileSync('xcrun', ['swiftc', '-O', ...target, ...extra, '-o', output, source], { cwd, stdio: 'inherit' })
    return
  }
  const dir = mkdtempSync(join(tmpdir(), 'scop-swift-'))
  try {
    const slices = archs.map((arch) => {
      const slice = join(dir, arch)
      execFileSync('xcrun', ['swiftc', '-O', '-target', `${arch}-apple-macos${MIN_MACOS}`, ...extra, '-o', slice, source], { cwd, stdio: 'inherit' })
      return slice
    })
    execFileSync('lipo', ['-create', ...slices, '-output', output], { stdio: 'inherit' })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
