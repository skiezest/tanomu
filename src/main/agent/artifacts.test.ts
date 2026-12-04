import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ThreadEntry } from '@shared/types'
import { artifactEnv, hasArtifactLink, needsArtifacts, signedInToClaudeAi } from './artifacts'
import { UNUSABLE_TOOLS, claudeArgs } from './claude-cli'

const base = { systemPrompt: 's', mcpConfig: {}, permissionMode: 'auto' as const }
const deniedTools = (args: string[]) => args[args.indexOf('--disallowedTools') + 1].split(',')
const message = (text: string, author: 'user' | 'agent' = 'user'): ThreadEntry => ({ id: text, createdAt: '2026-11-19T00:00:00.000Z', kind: 'message', author, text })
const task = (fields: { title?: string; description?: string; thread?: ThreadEntry[] } = {}) => ({ title: 'Fix the login screen', description: 'It flickers.', thread: [], ...fields })

test('finds claude.ai artifact links in their forms, and nothing else', () => {
  for (const text of [
    'Read https://claude.ai/artifact/JccAMgSSc6mM9bHqzavS6q please',
    'see claude.ai/code/artifact/3f2a8c1e-1b2c-4d5e-9f00-123456789abc',
    '(https://preview.claude.ai/artifact/abc123)',
    '[the brief](https://claude.ai/artifact/abc_123-x)',
  ])
    assert.ok(hasArtifactLink(text), text)
  for (const text of [
    'https://claude.ai/chat/0a1b2c3d',
    'a claude.ai/artifact/… link',
    'https://notclaude.ai/artifact/abc',
    'https://claude.ai/artifacts',
    '',
    undefined,
  ])
    assert.ok(!hasArtifactLink(text), String(text))
})

test('a run needs artifacts when this turn, the brief or a message of the thread links one', () => {
  const link = 'https://claude.ai/artifact/abc123'
  assert.ok(needsArtifacts(task(), `Look at ${link}`), 'this turn')
  assert.ok(needsArtifacts(task({ description: `Spec: ${link}` }), 'Go'), 'the description')
  assert.ok(needsArtifacts(task({ title: `Build ${link}` }), 'Go'), 'the title')
  assert.ok(needsArtifacts(task({ thread: [message(`Relayed: ${link}`)] }), 'Carry on'), 'an earlier message')
  assert.ok(!needsArtifacts(task({ thread: [message('No links here'), { id: 'e', createdAt: '2026-11-19T00:00:00.000Z', kind: 'event', text: link }] }), 'Go'), 'only messages count')
  assert.ok(!needsArtifacts(task(), 'Go'))
})

test('a run without an artifact link keeps the Artifact tool off, so its token cost stays the same', () => {
  const args = claudeArgs(base)
  assert.deepEqual(deniedTools(args), UNUSABLE_TOOLS)
  assert.ok(deniedTools(claudeArgs({ ...base, artifacts: false })).includes('Artifact'))
  assert.equal(artifactEnv({ PATH: '/usr/bin' }, false).CLAUDE_CODE_ARTIFACT, '0')
  // Off even when the user's shell switches artifacts on.
  assert.equal(artifactEnv({ CLAUDE_CODE_ARTIFACT: '1' }, false).CLAUDE_CODE_ARTIFACT, '0')
})

test('a run with an artifact link has the Artifact tool on, and the other unusable tools still off', () => {
  const denied = deniedTools(claudeArgs({ ...base, artifacts: true }))
  assert.ok(!denied.includes('Artifact'))
  assert.deepEqual(denied, UNUSABLE_TOOLS.filter((tool) => tool !== 'Artifact'))
  const shell = { PATH: '/usr/bin' }
  assert.deepEqual(artifactEnv(shell, true), { PATH: '/usr/bin', CLAUDE_CODE_ARTIFACT: '1' })
  assert.equal('CLAUDE_CODE_ARTIFACT' in shell, false, 'the shell environment is left as it was')
})

test('reading artifacts needs a claude.ai sign-in: an API key, Console login or no login is not one', () => {
  assert.equal(signedInToClaudeAi('{"loggedIn": true, "authMethod": "claude.ai"}'), true)
  assert.equal(signedInToClaudeAi('{"loggedIn": true, "authMethod": "console"}'), false)
  assert.equal(signedInToClaudeAi('warning: x\n{"loggedIn": false}\n'), false)
  // An older Claude Code that doesn't say how it signed in: don't open a sign-in for nothing.
  assert.equal(signedInToClaudeAi('{"loggedIn": true}'), undefined)
  assert.equal(signedInToClaudeAi('Usage: claude [options]'), undefined)
})
