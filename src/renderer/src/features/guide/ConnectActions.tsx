import { useState } from 'react'
import type { AgentCheck } from '@shared/bridge'
import type { AgentProvider } from '@shared/types'
import type { Fix } from '@shared/fixes'
import { Button, Spinner } from '@/ds'
import { bridge } from '@/bridge'
import { refreshShownAccounts } from '@/features/accounts'
import { runFix } from '@/features/fixes'

type Busy = 'install' | 'signIn' | 'update' | null

const busyText: Record<AgentProvider, Record<Exclude<Busy, null>, string>> = {
  claude: { install: 'Downloading Claude Code, about 90 MB…', update: 'Updating Claude Code…', signIn: 'Continue in your browser to sign in…' },
  codex: { install: 'Installing Codex…', update: 'Updating Codex…', signIn: 'Finish signing in with ChatGPT in your browser…' },
}

/** Codex's fixes run through bridge.fixes; then Scop checks Codex again, keeping the reason when the fix failed. */
const codexFix = (fix: Fix) => async (): Promise<AgentCheck> => {
  const result = await runFix(fix)
  const check = await bridge.agent.check('codex')
  return result.outcome === 'failed' && !check.ready ? { ...check, problem: result.message ?? check.problem } : check
}

/**
 * What fixes the connection from inside Scop, never a command for Terminal: install Scop's own
 * Claude Code or Codex, sign in on Anthropic's or ChatGPT's own page, or update the copy.
 */
export function ConnectActions({ provider, check, onResult }: { provider: AgentProvider; check: AgentCheck | undefined; onResult: (check: AgentCheck) => void }) {
  const [busy, setBusy] = useState<Busy>(null)
  if (!check) return null

  const go = (kind: Exclude<Busy, null>, action: () => Promise<AgentCheck>) => async () => {
    setBusy(kind)
    try {
      onResult(await action())
    } catch (error) {
      onResult({ ready: false, problem: (error as Error).message, action: check.action })
    } finally {
      setBusy(null)
      // Settings › Accounts shows who each account is signed in as; this may have just changed it.
      refreshShownAccounts()
    }
  }

  if (busy) {
    return (
      <span className="connect-actions__busy">
        <Spinner size={12} />
        {busyText[provider][busy]}
      </span>
    )
  }
  if (provider === 'codex') {
    if (check.action === 'install') return <Button size="sm" variant="primary" onClick={go('install', codexFix({ kind: 'codex-install' }))}>Install Codex</Button>
    if (check.action === 'signIn') return <Button size="sm" variant="primary" onClick={go('signIn', codexFix({ kind: 'codex-sign-in' }))}>Sign in…</Button>
    return null
  }
  if (check.action === 'install') return <Button size="sm" variant="primary" onClick={go('install', bridge.agent.installClaude)}>Install Claude Code</Button>
  if (check.action === 'signIn') return <Button size="sm" variant="primary" onClick={go('signIn', bridge.agent.signInClaude)}>Sign in…</Button>
  if (check.update) return <Button size="sm" variant="secondary" onClick={go('update', bridge.agent.installClaude)}>Update to {check.update}</Button>
  return null
}
