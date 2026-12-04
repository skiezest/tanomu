import assert from 'node:assert/strict'
import { test } from 'node:test'
import { explainFailure, fixKey, fixLabel, githubProblem, isOpenableUrl, needsClaudeSignIn, onAccount, readGithubDeviceCode } from './fixes'

test('Claude Code asking for /login becomes a sign-in button, in plain words', () => {
  assert.deepEqual(explainFailure('Not logged in · Please run /login'), { text: 'Claude Code isn’t signed in.', fix: { kind: 'claude-sign-in' } })
  assert.deepEqual(explainFailure('Invalid API key · Please run /login'), { text: 'Claude Code isn’t signed in.', fix: { kind: 'claude-sign-in' } })
  assert.deepEqual(explainFailure('API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired."}}'), {
    text: 'Claude Code’s sign-in has expired.',
    fix: { kind: 'claude-sign-in' },
  })
  assert.ok(needsClaudeSignIn('OAuth token revoked · Please run /login'))
})

test('other failures pass through unchanged, with no fix', () => {
  assert.deepEqual(explainFailure('Run ended: error_max_turns'), { text: 'Run ended: error_max_turns' })
  // "login" alone (a task about a login screen) is not a sign-in problem.
  assert.equal(needsClaudeSignIn('The login screen crashed on submit'), false)
})

test('Codex failures that ask for `codex login` get the Codex sign-in', () => {
  assert.deepEqual(explainFailure('Not logged in. Run `codex login`.', 'codex'), { text: 'Codex isn’t signed in.', fix: { kind: 'codex-sign-in' } })
  assert.deepEqual(explainFailure('stream disconnected', 'codex'), { text: 'stream disconnected' })
})

test('gh problems offer the install or the sign-in instead of a command', () => {
  assert.deepEqual(githubProblem({ missing: true, message: 'spawn gh ENOENT' }).fix, { kind: 'github-install' })
  assert.deepEqual(githubProblem({ message: 'To get started with GitHub CLI, please run:  gh auth login' }).fix, { kind: 'github-sign-in' })
  assert.deepEqual(githubProblem({ message: 'HTTP 401: Bad credentials (https://api.github.com/graphql)' }).fix, { kind: 'github-sign-in' })
  const offline = githubProblem({ message: 'error connecting to api.github.com' })
  assert.equal(offline.fix, undefined)
  assert.match(offline.message, /^Couldn’t check the pull request/)
  for (const message of [githubProblem({ missing: true, message: '' }).message, githubProblem({ message: 'gh auth login' }).message]) {
    assert.doesNotMatch(message, /`|brew|gh auth|Terminal/)
  }
})

test('reads the one-time code and page from gh auth login --web', () => {
  const output = '\n! First copy your one-time code: 1BF4-CE57\nOpen this URL to continue in your web browser: https://github.com/login/device\n'
  assert.deepEqual(readGithubDeviceCode(output), { code: '1BF4-CE57', url: 'https://github.com/login/device' })
  assert.deepEqual(readGithubDeviceCode('! First copy your one-time code: 1BF4'), { code: undefined, url: undefined })
})

test('a fix opens only web and App Store pages', () => {
  assert.ok(isOpenableUrl('https://claude.ai/settings/connectors'))
  assert.ok(isOpenableUrl('macappstore://apps.apple.com/app/xcode/id497799835'))
  assert.equal(isOpenableUrl('file:///Applications/Calculator.app'), false)
  assert.equal(isOpenableUrl('javascript:alert(1)'), false)
  assert.equal(isOpenableUrl('not a url'), false)
})

test('buttons say what they do', () => {
  assert.equal(fixLabel({ kind: 'claude-sign-in' }), 'Sign in…')
  assert.equal(fixLabel({ kind: 'github-install' }), 'Install GitHub CLI')
  assert.equal(fixLabel({ kind: 'open', url: 'https://claude.ai/settings/connectors', label: 'Open connector settings' }), 'Open connector settings')
})

test('two buttons for the same sign-in share one run; pages are told apart by address', () => {
  assert.equal(fixKey({ kind: 'claude-sign-in' }), fixKey({ kind: 'claude-sign-in' }))
  assert.notEqual(fixKey({ kind: 'open', url: 'https://claude.ai/settings/connectors', label: 'a' }), fixKey({ kind: 'open', url: 'https://cli.github.com', label: 'a' }))
  assert.equal(fixLabel({ kind: 'claude-install' }), 'Install Claude Code')
})

test('a sign-in failure on another Claude account signs in that account, and says which', () => {
  const work = { id: 'acct-work', name: 'Work' }
  assert.deepEqual(onAccount(explainFailure('Not logged in · Please run /login'), work), {
    text: 'Claude Code isn’t signed in on the Work account.',
    fix: { kind: 'claude-sign-in', account: 'acct-work' },
  })
  // Claude Code's own sign-in, or no account known: unchanged.
  assert.deepEqual(onAccount(explainFailure('Not logged in · Please run /login'), { id: 'main', name: 'Personal' }), explainFailure('Not logged in · Please run /login'))
  assert.deepEqual(onAccount(explainFailure('Not logged in · Please run /login'), undefined), explainFailure('Not logged in · Please run /login'))
  // Other failures keep their text and fix.
  assert.deepEqual(onAccount(explainFailure('Rate limited'), work), explainFailure('Rate limited'))
  // Two accounts' sign-ins are separate runs; the same account's share one.
  assert.notEqual(fixKey({ kind: 'claude-sign-in', account: 'acct-work' }), fixKey({ kind: 'claude-sign-in' }))
  assert.equal(fixKey({ kind: 'claude-sign-in', account: 'acct-work' }), fixKey({ kind: 'claude-sign-in', account: 'acct-work' }))
})

test('a usage limit says when it resets and offers to switch account, naming the account it hit', () => {
  const now = new Date(2026, 10, 21, 13, 0).getTime()
  const hit = explainFailure('You’ve hit your limit · resets 4pm (Europe/Paris)', 'claude', now)
  assert.deepEqual(hit, { text: 'Claude reached its usage limit; it resets 4pm (Europe/Paris). Tanomu doesn’t switch accounts by itself.', fix: { kind: 'switch-account' } })
  assert.equal(explainFailure("You've hit your session limit ∙ resets 1am").fix?.kind, 'switch-account')
  assert.match(explainFailure('5-hour limit reached ∙ resets 3pm').text, /resets 3pm\./)
  const old = explainFailure(`Claude AI usage limit reached|${Math.round(new Date(2026, 10, 21, 16, 30).getTime() / 1000)}`, 'claude', now).text
  assert.match(old, /^Claude reached its usage limit; it resets 4:30/)
  // On another account than Main, the message names it.
  assert.equal(onAccount(hit, { id: 'work', name: 'Work' }).text.startsWith('The Work account reached its usage limit'), true)
  assert.equal(onAccount(hit, { id: 'main', name: 'Main' }), hit)
  // Codex has no accounts to switch between in Scop, and a task about limits isn't one.
  assert.equal(explainFailure('You’ve hit your usage limit', 'codex').fix, undefined)
  assert.equal(explainFailure('Add a rate limit to the import API').fix, undefined)
  assert.equal(fixKey({ kind: 'switch-account', task: 't1' }), 'switch-account:t1')
  assert.equal(fixLabel({ kind: 'switch-account' }), 'Switch account…')
})
