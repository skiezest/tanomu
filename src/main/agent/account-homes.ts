import { copyFile, cp, lstat, mkdir, readdir, rm, stat, symlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative } from 'node:path'

/**
 * The folders behind Claude accounts (see shared/accounts.ts). Main is Claude Code's own config folder; every other
 * account is a folder Scop makes for it, which Claude Code uses through CLAUDE_CONFIG_DIR. Claude Code keeps that
 * folder's sign-in in the macOS Keychain under an item of its own ("Claude Code-credentials-<hash of the folder>"),
 * so the token never lands in the folder and Scop never reads it.
 *
 * No Electron here, so it can be tested on its own.
 */

/** Claude Code's own config folder: Main's sign-in, and where every conversation is kept. */
export const ownClaudeHome = (env: NodeJS.ProcessEnv = process.env) => env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')

/**
 * What an account's folder shares with Claude Code's own, as links. `projects` holds the conversations, so a task
 * that moves to another account resumes the same one; the rest makes the account work like Main: your
 * instructions, settings, skills, agents, commands and plugins. Never `.claude.json` (it names the signed-in
 * account) and nothing Claude Code keeps per process (todos, shell snapshots, jobs).
 */
export const SHARED_WITH_MAIN = ['projects', 'CLAUDE.md', 'settings.json', 'keybindings.json', 'skills', 'agents', 'commands', 'output-styles', 'plugins'] as const

/**
 * The environment that runs Claude Code on the account whose folder is `home`. Nothing in it may sign Claude Code
 * in some other way: a token or API key there would win over the folder's own sign-in, and
 * CLAUDE_SECURESTORAGE_CONFIG_DIR would make every account share one Keychain item.
 */
export function envForHome(home: string, base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, CLAUDE_CONFIG_DIR: home }
  for (const name of ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_SECURESTORAGE_CONFIG_DIR']) delete env[name]
  return env
}

const exists = (path: string) => stat(path).then(() => true, () => false)
/** True for a link too, even a broken one. */
const present = (path: string) => lstat(path).then(() => true, () => false)

/**
 * Makes an account's folder, or adds what it is missing (a skills folder created since). Links what it shares with
 * `own` and leaves anything already there alone. Returns the folder.
 */
export async function prepareAccountHome(home: string, own: string): Promise<string> {
  await mkdir(home, { recursive: true, mode: 0o700 })
  // Conversations always go to the shared place, even before Claude Code has made it.
  await mkdir(join(own, 'projects'), { recursive: true })
  for (const name of SHARED_WITH_MAIN) {
    const target = join(own, name)
    const link = join(home, name)
    if ((await exists(target)) && !(await present(link))) await symlink(target, link).catch(() => undefined)
  }
  return home
}

/**
 * Deletes an account's folder: its links (never what they point to) and whatever Claude Code kept there. Only a
 * folder directly inside `root`, so a bad id can never reach anything else.
 */
export async function removeAccountHome(home: string, root: string): Promise<void> {
  const rel = relative(root, home)
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.includes('/')) throw new Error(`Refusing to remove ${home}: not an account folder.`)
  // rm doesn't follow links: `projects` and the rest are unlinked, and Main's own folders stay as they were.
  await rm(home, { recursive: true, force: true })
}

const isSessionId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id)

/**
 * Makes a conversation resumable from `home`. Claude Code looks for `<home>/projects/<folder slug>/<id>.jsonl`; an
 * account folder made by Scop shares `projects` with Main, so it is found already. When it isn't there (a folder
 * whose link is missing), it is copied from the first of `sources` that has it, with the folder of its subagents'
 * transcripts. False when no folder has it.
 */
export async function carrySession(sessionId: string, home: string, sources: readonly string[]): Promise<boolean> {
  if (!isSessionId(sessionId)) return false
  const target = join(home, 'projects')
  if (await findSession(target, sessionId)) return true
  for (const source of sources) {
    const root = join(source, 'projects')
    if (root === target) continue
    const file = await findSession(root, sessionId)
    if (!file) continue
    const destination = join(target, relative(root, file))
    await mkdir(dirname(destination), { recursive: true })
    await copyFile(file, destination)
    const extras = file.replace(/\.jsonl$/, '')
    if (await exists(extras)) await cp(extras, destination.replace(/\.jsonl$/, ''), { recursive: true }).catch(() => undefined)
    return true
  }
  return false
}

/** `<root>/<any folder>/<id>.jsonl`, where Claude Code keeps a conversation. */
async function findSession(root: string, sessionId: string): Promise<string | undefined> {
  const folders = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const folder of folders) {
    if (!folder.isDirectory() && !folder.isSymbolicLink()) continue
    const file = join(root, folder.name, `${sessionId}.jsonl`)
    if (await exists(file)) return file
  }
  return undefined
}
