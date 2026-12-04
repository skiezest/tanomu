import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAIN_ACCOUNT_ID, accountsOf, activeAccount, cardAccount, describeStatus, forgetAccount, isAccountId, limitAccounts, nextAccount, parseAccountStatus, resolveAccount, runsOnAccount, whenAccountsChange } from './accounts'

const work = { id: 'work', name: 'Work' }
const client = { id: 'client', name: 'Client' }
const settings = { accounts: [work, client] }
const fresh = { agent: {} }

test('Main is always there and first, under the name you gave it', () => {
  assert.deepEqual(accountsOf({}).map((a) => a.id), [MAIN_ACCOUNT_ID])
  assert.deepEqual(accountsOf(settings).map((a) => a.id), [MAIN_ACCOUNT_ID, 'work', 'client'])
  assert.equal(accountsOf({ accounts: [work, { id: MAIN_ACCOUNT_ID, name: 'Personal' }] })[0].name, 'Personal')
  assert.equal(accountsOf({ accounts: [{ id: MAIN_ACCOUNT_ID, name: '  ' }] })[0].name, 'Main')
})

test('ids that could reach outside an account folder are not accounts', () => {
  assert.equal(isAccountId('V1StGXR8_Z5j'), true)
  for (const id of ['../x', 'a/b', '', '.', 'a b', 'x'.repeat(65), 7]) assert.equal(isAccountId(id), false)
  assert.deepEqual(accountsOf({ accounts: [{ id: '../../etc', name: 'Bad' }, work] }).map((a) => a.id), [MAIN_ACCOUNT_ID, 'work'])
})

test('new work runs on the active account, Main when none or a removed one is set', () => {
  assert.equal(activeAccount(settings).id, MAIN_ACCOUNT_ID)
  assert.equal(activeAccount({ ...settings, activeAccountId: 'work' }).id, 'work')
  assert.equal(activeAccount({ ...settings, activeAccountId: 'gone' }).id, MAIN_ACCOUNT_ID)
})

test('a task runs on its own pick, else the account it started on, else its project’s, else the active one', () => {
  const active = { ...settings, activeAccountId: 'client' }
  assert.deepEqual(resolveAccount(fresh, undefined, active), { account: client, source: 'active' })
  assert.deepEqual(resolveAccount(fresh, { accountId: 'work' }, active), { account: work, source: 'project' })
  assert.deepEqual(resolveAccount({ agent: { account: { id: MAIN_ACCOUNT_ID, name: 'Main' } } }, { accountId: 'work' }, active).source, 'started')
  assert.deepEqual(resolveAccount({ accountId: 'client', agent: { account: work } }, { accountId: 'work' }, settings), { account: client, source: 'task' })
})

test('switching the active account leaves a task that already ran where it was', () => {
  const task = { agent: { account: work } }
  assert.equal(resolveAccount(task, undefined, { ...settings, activeAccountId: 'work' }).account.id, 'work')
  assert.equal(resolveAccount(task, undefined, { ...settings, activeAccountId: 'client' }).account.id, 'work')
})

test('an account that was removed is skipped wherever it was named', () => {
  const task = { accountId: 'gone', agent: { account: { id: 'also-gone', name: 'Old' } } }
  assert.deepEqual(resolveAccount(task, { accountId: 'gone' }, { ...settings, activeAccountId: 'work' }), { account: work, source: 'active' })
})

test('the switch shortcut walks through the accounts and back to Main', () => {
  let current: { accounts: typeof settings.accounts; activeAccountId?: string } = settings
  const seen: string[] = []
  for (let i = 0; i < 4; i++) {
    const next = nextAccount(current)
    seen.push(next.id)
    current = { ...current, activeAccountId: next.id }
  }
  assert.deepEqual(seen, ['work', 'client', MAIN_ACCOUNT_ID, 'work'])
  assert.equal(nextAccount({}).id, MAIN_ACCOUNT_ID)
})

test('removing an account drops it from Settings, projects and tasks; Main stays', () => {
  const projects = [{ id: 'p1', accountId: 'work' }, { id: 'p2', accountId: 'client' }]
  const tasks = [{ id: 't1', accountId: 'work' }, { id: 't2' }]
  const next = forgetAccount('work', { ...settings, activeAccountId: 'work' }, projects, tasks)
  assert.deepEqual(next.settings, { accounts: [client], activeAccountId: undefined })
  assert.deepEqual(next.projects, [{ id: 'p1' }, { id: 'p2', accountId: 'client' }])
  assert.deepEqual(next.tasks, [{ id: 't1' }, { id: 't2' }])
  const kept = forgetAccount(MAIN_ACCOUNT_ID, settings, projects, tasks)
  assert.equal(kept.projects, projects)
})

test('who is signed in comes from claude auth status, without anything else from it', () => {
  const output = 'warning first\n{"loggedIn": true, "authMethod": "claude.ai", "email": "me@example.com", "orgName": "Acme", "subscriptionType": "max", "orgId": "x"}'
  assert.deepEqual(parseAccountStatus('work', output), { id: 'work', signedIn: true, email: 'me@example.com', org: 'Acme', plan: 'max' })
  assert.deepEqual(parseAccountStatus('work', '{"loggedIn": false, "authMethod": "none", "email": "stale@example.com"}'), { id: 'work', signedIn: false })
  assert.deepEqual(parseAccountStatus('work', 'error: unknown command'), { id: 'work' })
})

test('the account row says who is signed in, or what is missing', () => {
  assert.equal(describeStatus({ id: 'w', signedIn: true, email: 'me@example.com', plan: 'max' }), 'me@example.com · Max')
  assert.equal(describeStatus({ id: 'w', signedIn: false }), 'Not signed in')
  assert.equal(describeStatus({ id: 'w', problem: 'Claude Code isn’t installed yet.' }), 'Claude Code isn’t installed yet.')
  assert.equal(describeStatus(undefined), 'Checking…')
})

test('a board card names its account only when it isn’t what new work in its project runs on', () => {
  const active = { ...settings, activeAccountId: 'work' }
  assert.equal(cardAccount(fresh, undefined, active), undefined)
  assert.equal(cardAccount({ agent: { account: work } }, undefined, active), undefined)
  assert.equal(cardAccount({ agent: { account: client } }, undefined, active)?.id, 'client')
  assert.equal(cardAccount({ accountId: MAIN_ACCOUNT_ID, agent: {} }, undefined, active)?.id, MAIN_ACCOUNT_ID)
  // The project's own account is the usual one for its tasks.
  assert.equal(cardAccount({ agent: { account: client } }, { accountId: 'client' }, active), undefined)
  assert.equal(cardAccount({ agent: { account: work } }, { accountId: 'client' }, active)?.id, 'work')
  // One account: nothing to tell apart.
  assert.equal(cardAccount({ accountId: MAIN_ACCOUNT_ID, agent: {} }, undefined, {}), undefined)
})

test('Codex and local models run on no Claude account', () => {
  const idle = { state: 'idle' as const }
  assert.equal(runsOnAccount({ agent: idle }, {}), true)
  assert.equal(runsOnAccount({ agent: idle }, { provider: 'codex' }), false)
  assert.equal(runsOnAccount({ agent: idle, model: 'local:ollama/qwen3-coder:30b' }, {}), false)
  assert.equal(runsOnAccount({ agent: idle }, { model: 'local:ollama/qwen3-coder:30b' }), false)
  // The task's own Claude model wins over a local default.
  assert.equal(runsOnAccount({ agent: idle, model: 'opus' }, { model: 'local:ollama/qwen3-coder:30b' }), true)
})

test('plan limits follow the accounts: when new work moves to another one, or one is added or removed', () => {
  let current: { accounts: typeof settings.accounts; activeAccountId?: string } = { accounts: settings.accounts }
  let changes = 0
  const saved = whenAccountsChange(() => current, () => changes++)
  saved()
  assert.equal(changes, 0)
  current = { ...current, activeAccountId: 'work' }
  saved()
  saved()
  assert.equal(changes, 1)
  // A renamed account is still the same account.
  current = { ...current, accounts: current.accounts?.map((a) => ({ ...a, name: `${a.name}!` })) }
  saved()
  assert.equal(changes, 1)
  // An active account that was removed falls back to Main: that's a switch too.
  current = { accounts: [client], activeAccountId: 'work' }
  saved()
  assert.equal(changes, 2)
  assert.deepEqual(limitAccounts(current), { ids: [MAIN_ACCOUNT_ID, client.id], active: MAIN_ACCOUNT_ID })
})
