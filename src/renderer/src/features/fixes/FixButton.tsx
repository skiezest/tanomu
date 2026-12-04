import { useEffect } from 'react'
import { fixBusyText, fixDoneText, fixKey, fixLabel, type Fix } from '@shared/fixes'
import { Button, Morph, Spinner, cx, formatShortcut } from '@/ds'
import { Check } from '@/ds/icons'
import { useScop } from '@/state/store'
import { FIX_BINDING, fixStateSince, pendingFix, runFix, showFix, useFixes } from './store'
import { SwitchAccountFix } from './SwitchAccountFix'
import './FixButton.css'

/**
 * What Scop does about a problem instead of handing the user a command: Sign in…, Install GitHub
 * CLI, Open connector settings. Under an error in a task's thread, the Delegate's reply, a pull
 * request problem. While it runs it says what's happening (GitHub's one-time code included); once
 * it worked, `retry` offers to run again what failed, in one click.
 *
 * `since`: when the problem was raised, so a sign-in that finished before it doesn't count.
 */
export function FixButton(props: { fix: Fix; since?: string; retry?: { label: string; run: () => void }; className?: string }) {
  // A usage limit: the user picks the account in a menu of their own.
  if (props.fix.kind === 'switch-account') return <SwitchAccountFix {...props} fix={props.fix} />
  return <OneClickFix {...props} />
}

function OneClickFix({ fix, since, retry, className }: { fix: Fix; since?: string; retry?: { label: string; run: () => void }; className?: string }) {
  const key = fixKey(fix)
  const state = useFixes((s) => fixStateSince(s.states[key], since))
  const binding = useScop((s) => s.settings.keybindings['fix.run'] ?? FIX_BINDING) || undefined
  // Only the button ⌘⇧F would press shows the keys.
  const next = useFixes((s) => pendingFix(s) === fix)
  const shortcut = binding && next ? formatShortcut(binding).join('') : undefined

  // Register while on screen, so ⌘⇧F runs the newest fix showing; a finished one stands aside.
  const finished = state?.phase === 'done'
  useEffect(() => (finished ? undefined : showFix(fix, since)), [key, since, finished]) // eslint-disable-line react-hooks/exhaustive-deps

  if (state?.phase === 'busy') {
    return (
      <span className={cx('fix', 'fix--busy', className)} aria-live="polite">
        <Spinner size={12} />
        <Morph>{state.text ?? fixBusyText(fix)}</Morph>
      </span>
    )
  }
  if (state?.phase === 'done' && state.outcome === 'done') {
    return (
      <span className={cx('fix', 'fix--done', className)} aria-live="polite">
        <Check size={12} className="fix__check" />
        {fixDoneText(fix)}
        {retry && (
          <Button size="sm" variant="secondary" onClick={retry.run}>
            {retry.label}
          </Button>
        )}
      </span>
    )
  }
  return (
    <span className={cx('fix', className)}>
      {/* One primary per screen: the fix ⌘⇧F would run. An older problem's button steps back. */}
      <Button size="sm" variant={next ? 'primary' : 'secondary'} shortcut={shortcut} onClick={() => void runFix(fix)}>
        {fixLabel(fix)}
      </Button>
      {state?.phase === 'failed' && <span className="fix__failed">{state.message}</span>}
    </span>
  )
}
