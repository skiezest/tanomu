import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { MAIN_ACCOUNT_ID, accountsOf, activeAccount, describeStatus, hasSeveralAccounts, type ClaudeAccount } from '@shared/accounts'
import type { MenuItem } from '@/ds'
import { Badge, Button, IconButton, Input, Menu, Morph, Select, Spinner, formatShortcut } from '@/ds'
import { MoreHorizontal, Plus, UserRound } from '@/ds/icons'
import { useActiveProject, useScop } from '@/state/store'
import { addAccount, makeActive, refreshAccounts, removeAccount, renameAccount, signInAccount, useAccountUi } from '@/features/accounts'
import { ADD_ACCOUNT_BINDING, NEXT_ACCOUNT_BINDING, TASK_ACCOUNT_BINDING } from '@/features/accounts'
import { BOARD_ENABLED } from '@shared/product'
import { Group, Page, Row } from './SettingsView'
import './AccountSettings.css'

const FOLLOW_ACTIVE = '__active__'
const USAGE_POLICY = 'https://www.anthropic.com/legal/aup'

/**
 * Settings › Accounts: the Claude accounts agents run on, who each is signed in as, and which one runs what.
 * Sign-in is Anthropic's own page; Scop never sees a password or token.
 */
export function AccountSettings() {
  const settings = useScop((s) => s.settings)
  const project = useActiveProject()
  const updateProject = useScop((s) => s.updateProject)
  const accounts = accountsOf(settings)
  const active = activeAccount(settings)
  // With one account everything runs on it: the "New work" badge and the pickers wait for a second one.
  const several = hasSeveralAccounts(settings)
  useEffect(() => void refreshAccounts(), [])

  const choices: MenuItem[] = accounts.map((account) => ({ value: account.id, label: account.name }))

  return (
    <Page
      title="Accounts"
      lede={`The Claude accounts ${BOARD_ENABLED ? 'agents run' : 'the Delegate runs'} on. Each one signs in on Anthropic’s page and Claude Code keeps the sign-in in your Keychain. Tanomu only sees who is signed in.`}
    >
      <Group title="Claude accounts">
        {accounts.map((account) => (
          <AccountRow key={account.id} account={account} active={account.id === active.id} several={several} />
        ))}
        <Row label="Another account" hint="A work or client account, used for that work.">
          <Button variant="secondary" icon={<Plus />} shortcut={formatShortcut(ADD_ACCOUNT_BINDING).join('')} onClick={() => addAccount()}>
            Add account
          </Button>
        </Row>
      </Group>

      {several && (
        <Group title="Which account runs">
          {/* Without the board (shared/product) the Delegate is all that runs, so there is no project or task to pick for. */}
          <Row
            label={BOARD_ENABLED ? 'New work' : 'Delegate'}
            hint={`${BOARD_ENABLED ? 'Tasks in projects that don’t pick one, the Delegate and process scans.' : 'Every project’s Delegate runs on it.'} ${formatShortcut(NEXT_ACCOUNT_BINDING).join('')} switches.`}
          >
            <Select label={BOARD_ENABLED ? 'Account for new work' : 'Account for the Delegate'} value={active.id} options={choices} onChange={(id) => makeActive(id)} />
          </Row>
          {BOARD_ENABLED && (
            <Row label={`Project · ${project.name}`} hint="Its tasks run on this account.">
              <Select
                label={`Account for ${project.name}`}
                value={project.accountId && accounts.some((a) => a.id === project.accountId) ? project.accountId : FOLLOW_ACTIVE}
                options={[{ value: FOLLOW_ACTIVE, label: `Same as new work (${active.name})` }, ...choices]}
                onChange={(id) => updateProject(project.id, { accountId: id === FOLLOW_ACTIVE ? undefined : id })}
              />
            </Row>
          )}
          {BOARD_ENABLED && (
            <Row label="One task" hint={`Pick one in the task’s sidebar (${formatShortcut(TASK_ACCOUNT_BINDING).join('')}). A task stays on the account it started on, and its conversation carries over when you move it.`} />
          )}
        </Group>
      )}

      <p className="accounts__note">
        Tanomu never changes account on its own, including when one reaches its usage limit. Anthropic’s{' '}
        <a href={USAGE_POLICY} target="_blank" rel="noreferrer">
          Usage Policy
        </a>{' '}
        doesn’t allow using several accounts to get around a plan’s limits, so keep each account for its own work.
      </p>
    </Page>
  )
}

type RowAction = 'rename' | 'signIn' | 'remove'

function AccountRow({ account, active, several }: { account: ClaudeAccount; active: boolean; several: boolean }) {
  const status = useAccountUi((s) => s.statuses[account.id])
  const busy = useAccountUi((s) => s.busy[account.id])
  const editing = useAccountUi((s) => s.editing === account.id)
  const [confirming, setConfirming] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  // Leaving the confirmation or the name field by keyboard puts focus back on the row's menu button.
  const backToMenu = useRef(false)
  useEffect(() => {
    if (confirming || !backToMenu.current) return
    backToMenu.current = false
    anchor.current?.focus()
  }, [confirming])
  const cancelRemove = () => {
    backToMenu.current = true
    setConfirming(false)
  }
  const main = account.id === MAIN_ACCOUNT_ID
  const signedIn = status?.signedIn === true

  const actions: MenuItem<RowAction>[] = [
    { value: 'rename', label: 'Rename' },
    { value: 'signIn', label: signedIn ? 'Sign in again' : 'Sign in', description: 'Opens Anthropic’s page. Sign in as a different account to change who this is.' },
    ...(main ? [] : [{ value: 'remove' as const, label: 'Remove…', description: 'Signs it out and deletes its Keychain item. Its conversations stay in Tanomu.' }]),
  ]
  const act = (action: RowAction) => {
    if (action === 'rename') useAccountUi.setState({ editing: account.id })
    if (action === 'signIn') void signInAccount(account.id)
    if (action === 'remove') setConfirming(true)
  }

  const label = (
    <span className="accounts__label">
      <UserRound size={14} className="accounts__icon" />
      {editing ? <NameField account={account} onKeyboardDone={() => anchor.current?.focus()} /> : <span className="accounts__name">{account.name}</span>}
      {active && several && (
        <Badge size="sm" variant="solid">
          New work
        </Badge>
      )}
    </span>
  )

  if (confirming) {
    return (
      <Row label={label} hint={`Sign ${account.name} out and remove it? Its Keychain item is deleted; its conversations stay.`}>
        {/* Cancel is the default, as in a Mac alert; Esc on either button backs out. Its key makes it a new button
            (else React reuses "Use for new work" in the same place, and autoFocus only acts on a new one). */}
        <Button key="cancel" variant="ghost" autoFocus onClick={cancelRemove} onKeyDown={escapeTo(cancelRemove)}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={busy === 'remove'}
          onKeyDown={escapeTo(cancelRemove)}
          onClick={() => {
            setConfirming(false)
            void removeAccount(account.id)
          }}
        >
          Remove
        </Button>
      </Row>
    )
  }

  return (
    <Row label={label} hint={<Morph>{busy === 'signIn' ? 'Finish signing in on Anthropic’s page in your browser…' : `${describeStatus(status)}${main ? ' · Claude Code’s own sign-in' : ''}`}</Morph>}>
      {busy ? (
        <Spinner />
      ) : status?.signedIn === false ? (
        <Button variant="primary" onClick={() => void signInAccount(account.id)}>
          Sign in…
        </Button>
      ) : null}
      {/* Which account takes new work is the "New work" picker under Which account runs. */}
      <IconButton ref={anchor} variant="ghost" icon={<MoreHorizontal />} label={`More for ${account.name}`} onClick={() => setMenuOpen(true)} />
      <Menu open={menuOpen} onClose={() => setMenuOpen(false)} anchor={anchor} placement="bottom-end" searchable={false} items={actions} onSelect={act} />
    </Row>
  )
}

/** Esc handled here rather than by the page (which would leave Settings). */
const escapeTo = (run: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Escape') return
  event.stopPropagation()
  run()
}

/** The account's name, edited in place: Enter or leaving the field keeps it, Esc puts the old one back. */
function NameField({ account, onKeyboardDone }: { account: ClaudeAccount; onKeyboardDone: () => void }) {
  const [name, setName] = useState(account.name)
  // Moving focus away after Enter or Esc blurs the field too: only the first ending counts.
  const finished = useRef(false)
  const done = (keep: boolean) => {
    if (finished.current) return
    finished.current = true
    if (keep && name.trim() && name.trim() !== account.name) renameAccount(account.id, name.trim())
    useAccountUi.setState({ editing: undefined })
  }
  return (
    <Input
      autoFocus
      aria-label="Account name"
      className="accounts__name-input"
      value={name}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setName(event.target.value)}
      onBlur={() => done(true)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          // Else the same key press reaches the menu button that focus moves to, and opens its menu.
          event.preventDefault()
          done(true)
          onKeyboardDone()
        }
        if (event.key === 'Escape') {
          event.stopPropagation()
          done(false)
          onKeyboardDone()
        }
      }}
    />
  )
}
