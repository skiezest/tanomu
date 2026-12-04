import { clipboard, shell } from 'electron'
import { spawn } from 'node:child_process'
import { CODEX_URL, GITHUB_CLI_URL, fixKey, isOpenableUrl, readGithubDeviceCode, type Fix, type FixProgress, type FixResult } from '@shared/fixes'
import type { AgentCheck } from '@shared/bridge'
import { installClaudeCode, signInClaude } from './agent/claude-cli'
import { resolveBinary, resolveClaude } from './agent/claude-path'
import { claudeEnv } from './agent/claude-runtime'
import { signInAccount } from './agent/accounts'
import { checkCodex, resolveCodex } from './agent/codex-cli'
import { agentEnv } from './agent/shell-env'
import { CommandError, run } from './exec'
import { log } from './shipping/log'

const SIGN_IN_TIMEOUT = 10 * 60_000
const INSTALL_TIMEOUT = 10 * 60_000
const GITHUB_DEVICE_PAGE = 'https://github.com/login/device'

/*
 * The one-click fixes behind the buttons under messages that need the user (bridge.fixes): Scop
 * signs in on the service's own page, installs the tool, or opens the page that fixes it, instead
 * of telling the user to run a command in Terminal (AGENTS.md, "Make it easy for the user").
 */
export function createFixesService(paths: () => { claudePath: string; codexPath: string }, emit: (progress: FixProgress) => void) {
  /** A second press while a fix runs waits for the same run rather than opening a second sign-in page. */
  const running = new Map<string, Promise<FixResult>>()

  async function carryOut(fix: Fix): Promise<FixResult> {
    switch (fix.kind) {
      case 'claude-sign-in': {
        if (!fix.account) return fromCheck(await signInClaude(paths().claudePath))
        // A run on another Claude account failed: that account signs in, into its own folder and Keychain item.
        const command = await resolveClaude(paths().claudePath)
        const status = await signInAccount(command, fix.account, claudeEnv(command, await agentEnv()))
        return status.signedIn ? { outcome: 'done' } : { outcome: 'failed', message: status.problem ?? 'That account isn’t signed in yet.' }
      }
      case 'claude-install': {
        // Installed is enough here: if it then needs signing in, the next run says so with its own button.
        const check = await installClaudeCode(paths().claudePath)
        return check.version ? { outcome: 'done' } : { outcome: 'failed', message: check.problem }
      }
      case 'codex-sign-in':
        return signInCodex(paths().codexPath)
      case 'codex-install':
        return installCodex(paths().codexPath)
      case 'github-sign-in':
        return signInGithub((text) => emit({ kind: fix.kind, text }))
      case 'github-install':
        return installWithBrew('gh', GITHUB_CLI_URL)
      case 'clean-up':
      case 'switch-account':
        // The window opens the clean-up or the account picker itself (features/fixes); nothing to do here.
        return { outcome: 'opened' }
      case 'open':
        return openPage(fix.url)
    }
  }

  return {
    handlers: {
      run(fix: Fix): Promise<FixResult> {
        const key = fixKey(fix)
        const pending = running.get(key)
        if (pending && fix.kind !== 'open') return pending
        const next = carryOut(fix)
          .catch((error: Error): FixResult => ({ outcome: 'failed', message: error.message }))
          .then((result) => {
            log.info('[fixes]', fix.kind, result.outcome, result.message ?? '')
            return result
          })
          .finally(() => running.delete(key))
        running.set(key, next)
        return next
      },
    },
  }
}

function fromCheck(check: AgentCheck): FixResult {
  return check.ready ? { outcome: 'done' } : { outcome: 'failed', message: check.problem }
}

async function openPage(url: string): Promise<FixResult> {
  if (!isOpenableUrl(url)) return { outcome: 'failed', message: 'Tanomu only opens web pages and the App Store.' }
  await shell.openExternal(url)
  return { outcome: 'opened' }
}

/** `codex login` opens ChatGPT's sign-in in the browser and exits once it completes. */
async function signInCodex(codexPath: string): Promise<FixResult> {
  const command = await resolveCodex(codexPath)
  try {
    await run(command, ['login'], { env: await agentEnv(), timeoutMs: SIGN_IN_TIMEOUT })
  } catch (error) {
    const check = await checkCodex(codexPath)
    return check.ready ? { outcome: 'done' } : { outcome: 'failed', message: `Sign-in didn’t finish: ${(error as Error).message}` }
  }
  return fromCheck(await checkCodex(codexPath))
}

/** With npm (Codex is an npm package), else Homebrew, else its download page. */
async function installCodex(codexPath: string): Promise<FixResult> {
  const env = await agentEnv()
  const npm = await resolveBinary('npm')
  if (npm !== 'npm' || (await has('npm', env))) {
    try {
      await run(npm, ['install', '-g', '@openai/codex'], { env, timeoutMs: INSTALL_TIMEOUT })
      return codexReady(codexPath)
    } catch (error) {
      log.warn('[fixes] npm couldn’t install Codex', (error as Error).message)
    }
  }
  const brewed = await installWithBrew('codex', CODEX_URL)
  return brewed.outcome === 'done' ? codexReady(codexPath) : brewed
}

/** Installed: done, even when Codex still needs its sign-in (the check then offers that). */
async function codexReady(codexPath: string): Promise<FixResult> {
  const check = await checkCodex(codexPath)
  return check.version ? { outcome: 'done' } : { outcome: 'failed', message: check.problem }
}

/** `brew install <formula>`; without Homebrew, the tool's own download page opens instead. */
async function installWithBrew(formula: string, page: string): Promise<FixResult> {
  const env = await agentEnv()
  const brew = await resolveBinary('brew')
  if (brew === 'brew' && !(await has('brew', env))) return openPage(page)
  try {
    await run(brew, ['install', formula], { env: { ...env, HOMEBREW_NO_AUTO_UPDATE: '1', NONINTERACTIVE: '1' }, timeoutMs: INSTALL_TIMEOUT })
    return { outcome: 'done' }
  } catch (error) {
    return { outcome: 'failed', message: (error as Error).message }
  }
}

/**
 * `gh auth login --web` without a terminal: gh prints a one-time code and the device page, then
 * waits for the user to approve there. Scop copies the code, opens the page and says so, and
 * resolves once gh has the sign-in.
 */
async function signInGithub(say: (text: string) => void): Promise<FixResult> {
  const env = await agentEnv()
  const gh = await resolveBinary('gh')
  return new Promise((resolve) => {
    // GH_BROWSER=true: gh's own "open the browser" does nothing, so the page opens once, from Scop, after the code is copied.
    const child = spawn(gh, ['auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https'], {
      env: { ...env, GH_BROWSER: 'true', BROWSER: 'true', GH_PROMPT_DISABLED: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let output = ''
    let opened = false
    const timer = setTimeout(() => child.kill(), SIGN_IN_TIMEOUT)
    const read = (chunk: Buffer) => {
      output += chunk.toString('utf8')
      if (/press enter/i.test(output)) child.stdin.write('\n')
      const { code, url } = readGithubDeviceCode(output)
      if (!code || opened) return
      opened = true
      clipboard.writeText(code)
      say(`Paste ${code} on GitHub (copied)`)
      void shell.openExternal(url ?? GITHUB_DEVICE_PAGE)
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      resolve({ outcome: 'failed', message: error.code === 'ENOENT' ? 'The GitHub CLI isn’t installed.' : error.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) return resolve({ outcome: 'done' })
      const reason = output.split('\n').map((line) => line.trim()).filter(Boolean).at(-1)
      resolve({ outcome: 'failed', message: reason ? `Sign-in didn’t finish: ${reason}` : 'Sign-in didn’t finish.' })
    })
  })
}

/** Whether a bare command runs at all on the login shell's PATH. */
async function has(command: string, env: NodeJS.ProcessEnv): Promise<boolean> {
  try {
    await run(command, ['--version'], { env, timeoutMs: 15_000 })
    return true
  } catch (error) {
    return !(error instanceof CommandError && error.missing)
  }
}
