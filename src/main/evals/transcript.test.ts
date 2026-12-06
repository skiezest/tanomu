import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EvalTranscript } from './transcript'

const FOLDER = '/var/folders/x/tanomu-eval-abc'
const REAL = '/private/var/folders/x/tanomu-eval-abc'
const toolUse = (name: string, input: Record<string, unknown>) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } })

test('reads of the setup’s files are kept in the order first read, relative to the folder', () => {
  const transcript = new EvalTranscript([FOLDER, REAL])
  assert.equal(transcript.push(toolUse('Read', { file_path: `${FOLDER}/notes/playbook/index.md` })), true)
  assert.equal(transcript.push(toolUse('Read', { file_path: `${REAL}/CLAUDE.md` })), true)
  assert.equal(transcript.push(toolUse('Read', { file_path: `${FOLDER}/notes/playbook/index.md` })), false)
  assert.equal(transcript.push(toolUse('Read', { file_path: '/Users/someone/.zshrc' })), false)
  assert.deepEqual(transcript.read, ['notes/playbook/index.md', 'CLAUDE.md'])
})

test('using a skill counts as reading its SKILL.md', () => {
  const transcript = new EvalTranscript([FOLDER], new Map([['release', '.claude/skills/release/SKILL.md']]))
  assert.equal(transcript.push(toolUse('Skill', { skill: 'release' })), true)
  assert.equal(transcript.push(toolUse('Skill', { skill: 'not-in-the-setup' })), false)
  assert.deepEqual(transcript.read, ['.claude/skills/release/SKILL.md'])
})

test('files it writes are kept apart, and reading them back isn’t reading the setup', () => {
  const transcript = new EvalTranscript([FOLDER])
  transcript.push(toolUse('Write', { file_path: `${FOLDER}/RELEASE_NOTES.md`, content: '- one' }))
  transcript.push(toolUse('Edit', { file_path: `${FOLDER}/RELEASE_NOTES.md` }))
  transcript.push(toolUse('Write', { file_path: '/tmp/elsewhere.md' }))
  assert.equal(transcript.push(toolUse('Read', { file_path: `${FOLDER}/RELEASE_NOTES.md` })), false)
  assert.deepEqual(transcript.wrote, ['RELEASE_NOTES.md'])
  assert.deepEqual(transcript.read, [])
})

test('the result gives the answer, tokens, cost, time and turns', () => {
  const transcript = new EvalTranscript([FOLDER])
  transcript.push(
    JSON.stringify({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: 'Here are the notes.',
      total_cost_usd: 0.021,
      duration_ms: 18_400,
      num_turns: 4,
      usage: { input_tokens: 12, output_tokens: 640, cache_read_input_tokens: 21_000, cache_creation_input_tokens: 3000 },
    }),
  )
  assert.deepEqual(transcript.outcome, {
    ok: true,
    text: 'Here are the notes.',
    tokens: { input: 12, output: 640, cacheRead: 21_000, cacheWrite: 3000 },
    costUsd: 0.021,
    durationMs: 18_400,
    turns: 4,
  })
})

test('a failure reported as success with is_error is a failure, with Claude Code’s own words', () => {
  const transcript = new EvalTranscript([FOLDER])
  transcript.push(JSON.stringify({ type: 'assistant', error: 'authentication_failed', message: { content: [{ type: 'text', text: 'Not logged in · Please run /login' }] } }))
  transcript.push(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: '' }))
  assert.equal(transcript.outcome?.ok, false)
  assert.equal(transcript.outcome?.text, 'Not logged in · Please run /login')
})

test('a run that hit its limit says so', () => {
  const transcript = new EvalTranscript([FOLDER])
  transcript.push(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true }))
  assert.deepEqual([transcript.outcome?.ok, transcript.outcome?.text], [false, 'Run ended: error_max_turns'])
})

test('lines that aren’t JSON are skipped', () => {
  const transcript = new EvalTranscript([FOLDER])
  assert.equal(transcript.push('not json'), false)
  assert.equal(transcript.outcome, undefined)
})
