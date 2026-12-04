import { useEffect, useRef, useState } from 'react'
import { resolveAccount } from '@shared/accounts'
import { fixKey, type Fix } from '@shared/fixes'
import { Button, Menu, cx, formatShortcut, type MenuItem } from '@/ds'
import { Check, Plus, UserRound } from '@/ds/icons'
import { useScop } from '@/state/store'
import { addAccount, makeActive } from '@/features/accounts/accounts'
import { useAccountUsage } from '@/features/limits/accountUsage'
import { FIX_BINDING, fixStateSince, markFixDone, pendingFix, showFix, useFixes } from './store'

const ADD = '+add'

/**
 * Under a run a usage limit stopped: "Switch account…" opens the Claude accounts with what each has left, and the
 * user picks. Scop never switches by itself (shared/accounts.ts). For a task the pick is that task's account; for the
 * Delegate it is the one new work runs on, which the Delegate follows. With a single account it adds one instead.
 * Once picked it says where the work now runs and offers `retry` (Start again, Ask again).
 */
export function SwitchAccountFix({ fix, since, retry, className }: { fix: Extract<Fix, { kind: 'switch-account' }>; since?: string; retry?: { label: string; run: () => void }; className?: string }) {
  const key = fixKey(fix)
  const state = useFixes((s) => fixStateSince(s.states[key], since))
  const asked = useFixes((s) => s.picking === fix)
  const next = useFixes((s) => pendingFix(s) === fix)
  const binding = useScop((s) => s.settings.keybindings['fix.run'] ?? FIX_BINDING) || undefined
  const shortcut = binding && next ? formatShortcut(binding).join('') : undefined
  const usage = useAccountUsage()
  const task = useScop((s) => (fix.task ? s.tasks.find((t) => t.id === fix.task) : undefined))
  const project = useScop((s) => (task ? s.projects.find((p) => p.id === task.projectId) : undefined))
  const settings = useScop((s) => s.settings)
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)

  const finished = state?.phase === 'done'
  useEffect(() => (finished ? undefined : showFix(fix, since)), [key, since, finished]) // eslint-disable-line react-hooks/exhaustive-deps
  // ⌘⇧F on this button: open its menu.
  useEffect(() => {
    if (!asked) return
    setOpen(true)
    useFixes.setState({ picking: undefined })
  }, [asked])

  const current = task ? resolveAccount(task, project, settings).account : (usage.find((u) => u.active) ?? usage[0]).account

  if (finished) {
    return (
      <span className={cx('fix', 'fix--done', className)} aria-live="polite">
        <Check size={12} className="fix__check" />
        Now on {current.name}
        {retry && (
          <Button size="sm" variant="secondary" onClick={retry.run}>
            {retry.label}
          </Button>
        )}
      </span>
    )
  }

  if (usage.length < 2) {
    return (
      <span className={cx('fix', className)}>
        <Button size="sm" variant={next ? 'primary' : 'secondary'} shortcut={shortcut} onClick={() => addAccount()}>
          Add a Claude account…
        </Button>
      </span>
    )
  }

  const items: MenuItem[] = [
    ...usage.map((u) => ({ value: u.account.id, label: u.account.name, description: u.summary.text, icon: <UserRound />, hint: task && u.active && u.account.id !== current.id ? 'New work' : undefined })),
    { value: ADD, label: 'Add a Claude account…', icon: <Plus />, divider: true },
  ]
  const pick = (id: string) => {
    setOpen(false)
    if (id === ADD) return void addAccount()
    if (id === current.id) return
    if (task) useScop.getState().updateTask(task.id, { accountId: id })
    else makeActive(id, true)
    markFixDone(fix)
  }
  return (
    <span className={cx('fix', className)}>
      <Button ref={anchor} size="sm" variant={next ? 'primary' : 'secondary'} shortcut={shortcut} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        Switch account…
      </Button>
      <Menu open={open} onClose={() => setOpen(false)} anchor={anchor} items={items} selected={current.id} onSelect={pick} searchable={false} dense placement="bottom-start" />
    </span>
  )
}
