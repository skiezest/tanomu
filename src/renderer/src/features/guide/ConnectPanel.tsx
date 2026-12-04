import { Button, ScopMark } from '@/ds'
import { ConnectActions } from './ConnectActions'
import type { useAgentCheck } from './steps'

const copy = {
  claude: {
    title: 'Connect Claude to wake the Delegate',
    body: 'Agents are Claude Code, running on this Mac on your own Claude subscription. Tanomu installs it and keeps it up to date; you sign in once on Anthropic’s own page. A Claude Code you installed yourself works too.',
  },
  codex: {
    title: 'Connect Codex to wake the Delegate',
    body: 'Agents are OpenAI’s Codex CLI, running on this Mac with your ChatGPT sign-in. Tanomu installs it for you; you sign in once on ChatGPT’s own page. A Codex you installed yourself works too.',
  },
}

/**
 * Before anything else: the one step no agent can help with. Once Claude is connected the
 * Delegate takes over, so this is the only screen of setup that is a form.
 */
export function ConnectPanel({ check }: { check: ReturnType<typeof useAgentCheck> }) {
  const { provider, result, recheck, settle } = check
  const { title, body } = copy[provider]
  return (
    <div className="guide-connect">
      <span className="guide-connect__mark" aria-hidden>
        <ScopMark />
      </span>
      <h1>{title}</h1>
      <p>
        <WithCode text={body} />
      </p>
      {result?.problem && !result.ready && (
        <p className="guide-connect__problem">
          <WithCode text={result.problem} />
        </p>
      )}
      <div className="guide-connect__actions">
        <ConnectActions provider={provider} check={result} onResult={settle} />
        <Button size="sm" variant="secondary" onClick={recheck}>
          Check again
        </Button>
      </div>
      <p className="guide-connect__next">Then the Delegate reads your project and gets a first task running with you. About five minutes.</p>
    </div>
  )
}

/** Renders `backticked` parts of a message as code, so commands are easy to spot and copy. */
function WithCode({ text }: { text: string }) {
  return <>{text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</>
}
