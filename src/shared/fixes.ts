/*
 * One-click fixes: what Scop does for the user instead of telling them to run a command in
 * Terminal (AGENTS.md, "Make it easy for the user"). A message that needs the user carries a Fix,
 * and its button carries it out (bridge.fixes.run): it signs in on the service's own page, installs
 * the tool, or opens the page that fixes it. Plain data and pure functions, tested in fixes.test.ts.
 */

import { MAIN_ACCOUNT_ID } from './accounts'
import { isDiskFull } from './cleanup'
import { resetPhrase } from './limits'

export type Fix =
  /**
   * Claude Code signs in on Anthropic's own page (`claude auth login --claudeai`): Claude Code's own sign-in, or with
   * `account`, that Claude account's (Settings › Accounts), the one the failed run was on.
   */
  | { kind: 'claude-sign-in'; account?: string }
  /** Scop installs its own copy of Claude Code (about 90 MB). */
  | { kind: 'claude-install' }
  /** Codex signs in with ChatGPT in the browser (`codex login`). */
  | { kind: 'codex-sign-in' }
  /** Codex is installed with npm or Homebrew, or its download page opens when the Mac has neither. */
  | { kind: 'codex-install' }
  /** The GitHub CLI signs in on github.com (`gh auth login --web`): Scop copies the one-time code and opens the page. */
  | { kind: 'github-sign-in' }
  /** The GitHub CLI is installed with Homebrew, or its download page opens without it. */
  | { kind: 'github-install' }
  /** The disk is full: Scop's clean-up proposes what to remove (see shared/cleanup.ts). Runs in the window, not in main. */
  | { kind: 'clean-up' }
  /**
   * A usage limit stopped a Claude run. Scop never moves work to another account by itself (shared/accounts.ts), so the
   * user picks: for a task (`task`), its account picker opens; for the Delegate, the usage dropdown, where every
   * account's usage shows and the one new work runs on is picked. With a single account it adds one. Runs in the window.
   */
  | { kind: 'switch-account'; task?: string }
  /** A page that fixes it: a settings page, a download. */
  | { kind: 'open'; url: string; label: string }

export type FixKind = Fix['kind']

export interface FixResult {
  /** done: fixed. opened: a page is open where the user finishes. failed: `message` says why. */
  outcome: 'done' | 'opened' | 'failed'
  message?: string
}

/** Pushed while a fix runs, when there's something to read on the way (GitHub's one-time code). */
export interface FixProgress {
  kind: FixKind
  text: string
}

/** What a fix fixes, so two buttons for the same sign-in share one run. */
export const fixKey = (fix: Fix): string =>
  fix.kind === 'open' ? `open:${fix.url}` : (fix.kind === 'claude-sign-in' && fix.account) || (fix.kind === 'switch-account' && fix.task) ? `${fix.kind}:${fix.kind === 'claude-sign-in' ? fix.account : fix.task}` : fix.kind

/**
 * A failure from a run on another Claude account than Claude Code's own: its sign-in button signs in that account,
 * and the message says which one, as does a usage limit's. Anything else passes through.
 */
export function onAccount(explained: { text: string; fix?: Fix }, account: { id: string; name: string } | undefined): { text: string; fix?: Fix } {
  if (explained.fix?.kind === 'switch-account' && account && account.id !== MAIN_ACCOUNT_ID) return { ...explained, text: explained.text.replace(/^Claude reached/, `The ${account.name} account reached`) }
  if (explained.fix?.kind !== 'claude-sign-in' || !account || account.id === MAIN_ACCOUNT_ID) return explained
  return { text: `${explained.text.replace(/\.$/, '')} on the ${account.name} account.`, fix: { kind: 'claude-sign-in', account: account.id } }
}

/** The button. */
export function fixLabel(fix: Fix): string {
  switch (fix.kind) {
    case 'claude-sign-in':
    case 'codex-sign-in':
      return 'Sign in…'
    case 'github-sign-in':
      return 'Sign in to GitHub…'
    case 'claude-install':
      return 'Install Claude Code'
    case 'codex-install':
      return 'Install Codex'
    case 'github-install':
      return 'Install GitHub CLI'
    case 'clean-up':
      return 'Free up space…'
    case 'switch-account':
      return 'Switch account…'
    case 'open':
      return fix.label
  }
}

/** What the button says while the fix runs, until progress says more. */
export function fixBusyText(fix: Fix): string {
  switch (fix.kind) {
    case 'claude-sign-in':
    case 'codex-sign-in':
      return 'Continue in your browser to sign in…'
    case 'github-sign-in':
      return 'Opening GitHub…'
    case 'claude-install':
      return 'Downloading Claude Code, about 90 MB…'
    case 'codex-install':
      return 'Installing Codex…'
    case 'github-install':
      return 'Installing GitHub CLI…'
    case 'clean-up':
    case 'switch-account':
    case 'open':
      return 'Opening…'
  }
}

/** What the button says once the fix worked. */
export function fixDoneText(fix: Fix): string {
  switch (fix.kind) {
    case 'claude-sign-in':
    case 'codex-sign-in':
    case 'github-sign-in':
      return 'Signed in'
    case 'claude-install':
    case 'codex-install':
    case 'github-install':
      return 'Installed'
    case 'clean-up':
    case 'switch-account':
    case 'open':
      return 'Opened'
  }
}

/** Where to manage the connectors of a claude.ai account: sign in again, or into the right organization. */
export const CLAUDE_CONNECTORS_URL = 'https://claude.ai/settings/connectors'
/** Xcode in the Mac App Store. */
export const XCODE_URL = 'macappstore://apps.apple.com/app/xcode/id497799835'
export const GITHUB_CLI_URL = 'https://cli.github.com'
export const CODEX_URL = 'https://github.com/openai/codex#installing-and-running-codex-cli'

/** Pages a fix may open: the web, and the App Store. */
export function isOpenableUrl(url: string): boolean {
  try {
    return ['https:', 'macappstore:'].includes(new URL(url).protocol)
  } catch {
    return false
  }
}

/** Claude Code's ways of saying it needs signing in: "Not logged in · Please run /login", an expired or revoked token, a refused key. */
const CLAUDE_SIGN_IN = /please run \/login|\bnot logged in\b|invalid api key|oauth token (?:has )?(?:expired|revoked)|authentication_(?:error|failed)/i
const CLAUDE_EXPIRED = /expired|revoked/i
/** Codex's: "Not logged in", or a hint to run `codex login`. */
const CODEX_SIGN_IN = /\bcodex login\b|\bnot logged in\b/i

/**
 * Claude Code's ways of saying a plan limit stopped it: "You've hit your limit · resets 4pm (Europe/Paris)", "5-hour
 * limit reached ∙ resets 3pm", the older "Claude AI usage limit reached|1760000000", "out of extra usage".
 */
const CLAUDE_LIMIT = /usage limit reached|hit your (?:[\w-]+ )?limit|\blimit reached\b.*\bresets?\b|out of extra usage/i
const CLAUDE_LIMIT_RESET = /\bresets?\s+(?:at\s+)?([^\n|·∙•]+?)\s*$/im

/** Whether a message from Claude Code means a usage limit stopped it. */
export const hitClaudeLimit = (text: string) => CLAUDE_LIMIT.test(text)

/** Whether a message from Claude Code means it isn't signed in. */
export const needsClaudeSignIn = (text: string) => CLAUDE_SIGN_IN.test(text)

/**
 * A failed agent run's message in plain words, with the fix when there is one, so the user gets a
 * button instead of "Please run /login". Anything else comes back as it was.
 */
export function explainFailure(text: string, provider: 'claude' | 'codex' = 'claude', now = Date.now()): { text: string; fix?: Fix } {
  if (isDiskFull(text)) return { text: 'The Mac ran out of disk space, so the agent couldn’t go on.', fix: { kind: 'clean-up' } }
  if (provider === 'codex' ? CODEX_SIGN_IN.test(text) : CLAUDE_SIGN_IN.test(text)) {
    const name = provider === 'codex' ? 'Codex' : 'Claude Code'
    return { text: CLAUDE_EXPIRED.test(text) ? `${name}’s sign-in has expired.` : `${name} isn’t signed in.`, fix: { kind: provider === 'codex' ? 'codex-sign-in' : 'claude-sign-in' } }
  }
  if (provider === 'claude' && hitClaudeLimit(text)) {
    const epoch = /usage limit reached\|(\d{9,13})/i.exec(text)?.[1]
    const reset = epoch ? resetPhrase(Number(epoch) < 1e12 ? Number(epoch) * 1000 : Number(epoch), now) : CLAUDE_LIMIT_RESET.exec(text)?.[1]?.trim()
    return { text: `Claude reached its usage limit${reset ? `; it resets ${reset}` : ''}. Tanomu doesn’t switch accounts by itself.`, fix: { kind: 'switch-account' } }
  }
  return { text }
}

/** Why `gh` failed, in words, with the fix: install it, or sign it in. */
export function githubProblem(error: { missing?: boolean; message: string }): { message: string; fix?: Fix } {
  if (error.missing) return { message: 'Tanomu watches pull requests with the GitHub CLI, which isn’t on this Mac yet.', fix: { kind: 'github-install' } }
  if (/auth login|not logged|authentication required|bad credentials|HTTP 401/i.test(error.message)) {
    return { message: 'The GitHub CLI isn’t signed in, so Tanomu can’t watch the pull request.', fix: { kind: 'github-sign-in' } }
  }
  return { message: `Couldn’t check the pull request: ${error.message}` }
}

/** `gh auth login --web` without a terminal: "! First copy your one-time code: 1BF4-CE57" and "Open this URL … https://github.com/login/device". */
export function readGithubDeviceCode(output: string): { code?: string; url?: string } {
  const code = output.match(/one-time code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i)?.[1]
  const url = output.match(/https:\/\/github\.com\/login\/device\S*/)?.[0]
  return { code, url }
}
