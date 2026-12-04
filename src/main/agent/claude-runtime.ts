import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, chmod, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run } from '../exec'

/**
 * Scop's own copy of Claude Code, so nobody needs Terminal to start.
 *
 * Anthropic publishes the unmodified `claude` executable for each platform on npm as
 * `@anthropic-ai/claude-agent-sdk-<platform>` (the Agent SDK runs it). Scop downloads that
 * package, checks npm's sha512 integrity, and keeps the executable under its data folder.
 * The copy's own updater is off (see `managedEnv`): Scop offers updates instead, from Settings.
 * Sign-in still goes through Anthropic's own page (`claude auth login`), and the CLI keeps
 * the credentials; Scop never sees them.
 */

const REGISTRY = 'https://registry.npmjs.org'
const SDK_PACKAGE = '@anthropic-ai/claude-agent-sdk'

export interface ManagedClaude {
  /** Claude Code's version, e.g. 2.1.322. */
  version: string
  /** The npm package version it came from. */
  sdkVersion: string
  executable: string
}

export interface ClaudeRelease {
  version: string
  sdkVersion: string
}

let runtimeRoot: string | undefined
/** Where Scop keeps its copy (set once at startup; tests leave it unset, so nothing is managed). */
export function configureClaudeRuntime(dir: string) {
  runtimeRoot = dir
}
const root = () => {
  if (!runtimeRoot) throw new Error('Claude Code runtime folder is not configured.')
  return runtimeRoot
}
const manifestPath = () => join(root(), 'current.json')

export function platformPackage(platform: string = process.platform, arch: string = process.arch): string {
  const target = `${platform}-${arch}`
  if (!['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64'].includes(target)) throw new Error(`Tanomu can't install Claude Code on ${target}.`)
  return `${SDK_PACKAGE}-${target}`
}

/** The copy Scop installed, if there is one. */
export async function managedClaude(): Promise<ManagedClaude | undefined> {
  if (!runtimeRoot) return undefined
  try {
    const manifest = JSON.parse(await readFile(manifestPath(), 'utf8')) as Partial<ManagedClaude>
    if (!manifest.version || !manifest.sdkVersion || !manifest.executable) return undefined
    await access(manifest.executable, constants.X_OK)
    return manifest as ManagedClaude
  } catch {
    return undefined
  }
}

/** Environment for running the managed copy: its self-updater stays off, since Scop updates it. */
export const managedEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({ ...env, DISABLE_AUTOUPDATER: '1' })

/** Whether a resolved command is Scop's own copy. */
export const isManagedPath = (command: string) => !!runtimeRoot && command.startsWith(runtimeRoot)

/** The environment to run a resolved `claude` with. */
export const claudeEnv = (command: string, env: NodeJS.ProcessEnv) => (isManagedPath(command) ? managedEnv(env) : env)

let latestCache: { at: number; release: ClaudeRelease } | undefined

/** The newest Claude Code on npm (cached for an hour). */
export async function latestClaude(fetchImpl: typeof fetch = fetch): Promise<ClaudeRelease> {
  if (latestCache && Date.now() - latestCache.at < 60 * 60_000) return latestCache.release
  const meta = await getJson<{ version: string; claudeCodeVersion?: string }>(fetchImpl, `${REGISTRY}/${encodeName(SDK_PACKAGE)}/latest`)
  const release = { sdkVersion: meta.version, version: meta.claudeCodeVersion ?? meta.version }
  latestCache = { at: Date.now(), release }
  return release
}

/**
 * Downloads and installs a release (the newest by default), replacing any older copy.
 * Steps: npm metadata → tarball → sha512 check → extract `package/claude` → `--version` runs → swap in.
 */
export async function installClaude(fetchImpl: typeof fetch = fetch, release?: ClaudeRelease): Promise<ManagedClaude> {
  const target = release ?? (await latestClaude(fetchImpl))
  const pkg = platformPackage()
  const meta = await getJson<{ dist: { tarball: string; integrity: string } }>(fetchImpl, `${REGISTRY}/${encodeName(pkg)}/${target.sdkVersion}`)
  const response = await fetchImpl(meta.dist.tarball)
  if (!response.ok) throw new Error(`Couldn't download Claude Code (${response.status}).`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (!matchesIntegrity(bytes, meta.dist.integrity)) throw new Error('The Claude Code download was damaged (checksum mismatch). Try again.')

  await mkdir(root(), { recursive: true })
  const temp = await mkdtemp(join(tmpdir(), 'scop-claude-'))
  try {
    const archive = join(temp, 'claude.tgz')
    await writeFile(archive, bytes, { mode: 0o600 })
    await run('tar', ['-xzf', archive, '-C', temp, '--no-same-owner', 'package/claude'], { timeoutMs: 120_000 })
    const staged = join(temp, 'package', 'claude')
    await chmod(staged, 0o755)
    // Make sure it starts before replacing a working copy.
    await run(staged, ['--version'], { env: managedEnv(process.env), timeoutMs: 30_000 })

    const dir = join(root(), target.sdkVersion)
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir, { recursive: true })
    const executable = join(dir, 'claude')
    await rename(staged, executable)
    const installed: ManagedClaude = { version: target.version, sdkVersion: target.sdkVersion, executable }
    await writeFile(manifestPath(), JSON.stringify(installed, null, 2))
    await removeOthers(target.sdkVersion)
    return installed
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

/** npm's `sha512-<base64>` integrity string against the downloaded bytes. */
export function matchesIntegrity(bytes: Buffer, integrity: string): boolean {
  const expected = integrity
    .split(/\s+/)
    .find((entry) => entry.startsWith('sha512-'))
    ?.slice('sha512-'.length)
  return !!expected && createHash('sha512').update(bytes).digest('base64') === expected
}

/** Whether `latest` is newer than `installed` (numeric dotted versions). */
export function isNewer(latest: string, installed: string): boolean {
  const a = latest.split('.').map(Number)
  const b = installed.split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [x, y] = [a[i] ?? 0, b[i] ?? 0]
    if (x !== y) return x > y
  }
  return false
}

async function removeOthers(keep: string) {
  for (const entry of await readdir(root(), { withFileTypes: true }).catch(() => [])) {
    if (entry.isDirectory() && entry.name !== keep) await rm(join(root(), entry.name), { recursive: true, force: true })
  }
}

const encodeName = (name: string) => name.replace('/', '%2f')

async function getJson<T>(fetchImpl: typeof fetch, url: string): Promise<T> {
  const response = await fetchImpl(url, { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`Couldn't reach npm to get Claude Code (${response.status}).`)
  return (await response.json()) as T
}
