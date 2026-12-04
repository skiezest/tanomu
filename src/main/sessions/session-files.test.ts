import assert from 'node:assert/strict'
import { test } from 'node:test'
import { claudeArgs } from '../agent/claude-cli'
import { repoNote } from '../agent/prompt'
import { metaCwd } from './index'

test('reads the folder from a Codex session_meta line cut off mid-way', () => {
  const full = JSON.stringify({ type: 'session_meta', payload: { id: 'c1', cwd: '/Users/me/my "app"', base_instructions: 'x'.repeat(100) } })
  assert.equal(metaCwd(full.slice(0, full.indexOf('base_instructions'))), '/Users/me/my "app"')
  assert.equal(metaCwd('{"type":"session_meta","payload":{"id":"c1"'), '')
})

test('resuming an imported session forks it, so the original stays as it was', () => {
  const base = { systemPrompt: 's', mcpConfig: {}, permissionMode: 'auto' as const }
  const forked = claudeArgs({ ...base, resumeSessionId: 's1', forkSession: true })
  assert.deepEqual(forked.slice(forked.indexOf('--resume'), forked.indexOf('--resume') + 3), ['--resume', 's1', '--fork-session'])
  assert.ok(!claudeArgs({ ...base, forkSession: true }).includes('--fork-session'))
  assert.ok(!claudeArgs({ ...base, resumeSessionId: 's1' }).includes('--fork-session'))
})

test('points each CLI at a repository set up for the other one', () => {
  const codexRepo = { claudeMd: false, agentsMd: true, claudeSkills: false, agentsSkills: true }
  assert.match(repoNote('claude', codexRepo), /AGENTS\.md, which Claude Code doesn't load/)
  assert.match(repoNote('claude', codexRepo), /\.agents\/skills/)
  assert.equal(repoNote('codex', codexRepo), '')
  const claudeRepo = { claudeMd: true, agentsMd: false, claudeSkills: true, agentsSkills: false }
  assert.match(repoNote('codex', claudeRepo), /CLAUDE\.md/)
  assert.equal(repoNote('claude', claudeRepo), '')
  assert.equal(repoNote('claude', { claudeMd: true, agentsMd: true, claudeSkills: true, agentsSkills: true }), '')
})
