import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ExternalSession } from './sessions'
import { claudeProjectDir, forksImported, importedDescription, isScopSession, parseClaudeSession, parseCodexSession, runProvider, within, workedInFolder } from './sessions'

const line = (value: object) => JSON.stringify(value)
const user = (content: unknown, extra: object = {}) =>
  line({ type: 'user', sessionId: 's1', cwd: '/repo/.claude/worktrees/a', gitBranch: 'alex/fix', timestamp: '2026-11-01T10:00:00Z', message: { role: 'user', content }, ...extra })
const assistant = (text: string) =>
  line({ type: 'assistant', sessionId: 's1', cwd: '/repo/.claude/worktrees/a', gitBranch: 'alex/fix', timestamp: '2026-11-01T10:05:00Z', message: { role: 'assistant', content: [{ type: 'text', text }] } })

test('reads a Claude Code session: the user’s own words, the last reply, title, branch and PR', () => {
  const session = parseClaudeSession(
    [
      user('Fix the streak widget after midnight'),
      user([{ type: 'tool_result', content: 'ok' }], { toolUseResult: {} }),
      user('<system-reminder>ignore me</system-reminder>', { isMeta: true }),
      assistant('Looking into it.'),
      line({ type: 'ai-title', aiTitle: 'Streak widget at midnight', sessionId: 's1' }),
      user('<command-message>review</command-message><command-name>/review</command-name><command-args>staged</command-args>'),
      user([{ type: 'text', text: 'Now add a test <system-reminder>noise</system-reminder>' }]),
      user('agent work', { isSidechain: true }),
      assistant('Done. Tests pass.'),
      line({ type: 'pr-link', sessionId: 's1', prUrl: 'https://github.com/o/r/pull/9' }),
      'not json',
    ],
    'file-id',
  )
  assert.ok(session)
  assert.equal(session.id, 's1')
  assert.equal(session.title, 'Streak widget at midnight')
  assert.equal(session.cwd, '/repo/.claude/worktrees/a')
  assert.equal(session.branch, 'alex/fix')
  assert.deepEqual(session.prompts, ['Fix the streak widget after midnight', '/review staged', 'Now add a test'])
  assert.equal(session.lastReply, 'Done. Tests pass.')
  assert.equal(session.prUrl, 'https://github.com/o/r/pull/9')
})

test('a custom title wins over the generated one, and a session nobody typed in is skipped', () => {
  const titled = parseClaudeSession([line({ type: 'custom-title', customTitle: 'Mine', sessionId: 's1' }), line({ type: 'ai-title', aiTitle: 'Generated', sessionId: 's1' }), user('Hi')], 'x')
  assert.equal(titled?.title, 'Mine')
  assert.equal(parseClaudeSession([assistant('Hello')], 'x'), undefined)
  assert.equal(parseClaudeSession([user('[Request interrupted by user]')], 'x'), undefined)
})

test('keeps the first prompt and the latest ones when a session is long', () => {
  const lines = Array.from({ length: 30 }, (_, i) => user(`prompt ${i}`))
  const session = parseClaudeSession(lines, 'x')!
  assert.equal(session.prompts.length, 12)
  assert.equal(session.prompts[0], 'prompt 0')
  assert.equal(session.prompts.at(-1), 'prompt 29')
})

test('reads a Codex rollout, skipping the context Codex sends as user messages', () => {
  const codex = (type: string, payload: object) => line({ timestamp: '2026-11-02T09:00:00Z', type, payload })
  const session = parseCodexSession(
    [
      codex('session_meta', { id: 'c1', cwd: '/repo', timestamp: '2026-11-02T08:00:00Z', git: { branch: 'paywall' } }),
      codex('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>cwd</environment_context>' }] }),
      codex('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md instructions for /repo' }] }),
      codex('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Translate the paywall' }] }),
      codex('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'French is done.' }] }),
    ],
    'Paywall strings',
  )
  assert.ok(session)
  assert.equal(session.id, 'c1')
  assert.equal(session.title, 'Paywall strings')
  assert.equal(session.branch, 'paywall')
  assert.deepEqual(session.prompts, ['Translate the paywall'])
  assert.equal(session.lastReply, 'French is done.')
})

test('older Codex rollouts carry the prompt as a user_message event', () => {
  const session = parseCodexSession([
    line({ type: 'session_meta', payload: { id: 'c2', cwd: '/repo', timestamp: 't' } }),
    line({ type: 'event_msg', payload: { type: 'user_message', message: 'Fix the build' } }),
    line({ type: 'event_msg', payload: { type: 'task_complete', last_agent_message: 'Fixed.' } }),
  ])
  assert.deepEqual(session?.prompts, ['Fix the build'])
  assert.equal(session?.lastReply, 'Fixed.')
  assert.equal(session?.title, 'Fix the build')
})

test('finds Claude Code’s folder for a path and tells Tanomu’s own sessions apart', () => {
  assert.equal(claudeProjectDir('/Users/me/my-app/.claude/worktrees/x_y'), '-Users-me-my-app--claude-worktrees-x-y')
  assert.ok(within('/repo/sub', '/repo'))
  assert.ok(within('/repo', '/repo/'))
  assert.ok(!within('/repo-other', '/repo'))
  assert.ok(isScopSession({ prompts: ['## Tanomu now\n\nThe user is looking at…'] }))
  assert.ok(isScopSession({ prompts: ['## Scop now\n\nSaved before the rename.'] }))
  assert.ok(isScopSession({ prompts: ['<scop-instructions>…'] }))
  assert.ok(!isScopSession({ prompts: ['Fix it'] }))
})

test('an imported session resumes in its own CLI and forks only on its first Tanomu turn', () => {
  const origin = { tool: 'codex' as const, sessionId: 'c1', title: 't', importedAt: 'now' }
  const imported = { agent: { state: 'stopped' as const, sessionId: 'c1', provider: 'codex' as const }, origin }
  assert.equal(runProvider(imported, 'claude', true), 'codex')
  assert.equal(runProvider(imported, 'claude', false), 'claude')
  // Scop's own tasks start over when the provider changes.
  assert.equal(runProvider({ agent: { state: 'stopped', sessionId: 'x', provider: 'codex' } }, 'claude', true), 'claude')

  const claude = { agent: { state: 'stopped' as const, sessionId: 's1', provider: 'claude' as const }, origin: { ...origin, tool: 'claude' as const, sessionId: 's1' } }
  assert.ok(forksImported(claude))
  assert.ok(!forksImported({ ...claude, agent: { ...claude.agent, sessionId: 'forked' } }))
  assert.ok(!forksImported(imported))
})

test('the imported task quotes what was asked and says where the work stopped', () => {
  const session: ExternalSession = {
    tool: 'claude',
    id: 's1',
    title: 'Streak widget',
    cwd: '/repo/wt',
    branch: 'alex/fix',
    startedAt: '',
    updatedAt: '',
    prompts: ['Fix it\nplease', 'Add a test'],
    lastReply: 'Tests pass.',
    prUrl: 'https://github.com/o/r/pull/9',
    resumable: true,
    live: false,
  }
  const description = importedDescription(session)
  assert.match(description, /Continued from a Claude Code session on branch `alex\/fix` in `\/repo\/wt`\./)
  assert.match(description, /> Fix it\n> please\n\n> Add a test/)
  assert.match(description, /## Where Claude Code left off\n\nTests pass\./)
  assert.match(description, /Pull request: https:\/\/github\.com\/o\/r\/pull\/9/)
})

test('finds the folder a session kept working in, from its paths', () => {
  const folders = ['/Users/me/scop', '/Users/me/scop-import']
  const text = ['cd /Users/me/scop-import && npm test', '"file_path":"/Users/me/scop-import/src/a.ts"', 'git -C /Users/me/scop-import status', 'ls /Users/me/scop'].join('\n')
  assert.equal(workedInFolder(text, folders), '/Users/me/scop-import')
  assert.equal(workedInFolder('cd /Users/me/scop once', folders), undefined)
  assert.equal(workedInFolder('/Users/me/scopx/a /Users/me/scopx/b /Users/me/scopx/c', folders), undefined)
})

test('titles skip attachments and relay preambles, and relayed messages lose their tags', () => {
  const relayed = parseClaudeSession([user('<relay from="x"><note>The note below was written by the coordinator.\nAdd an import dialog &amp; tests</note></relay>')], 'x')
  assert.equal(relayed?.title, 'Add an import dialog & tests')
  assert.equal(parseClaudeSession([user('@"/tmp/shot.png" the button is clipped')], 'x')?.title, 'the button is clipped')
})
