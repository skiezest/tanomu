import assert from 'node:assert/strict'
import { test } from 'node:test'
import { judgeFailure, judgePrompt, parseVerdict } from './judge'

const result = (fields: Record<string, unknown>) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.004, duration_ms: 3100, ...fields })

test('the judge’s prompt holds the task, the numbered checklist, the answer and what it wrote, nothing about the setup', () => {
  const prompt = judgePrompt({ prompt: 'Write the release notes', criteria: ['Bullets', 'Names the build'] }, ' Done. ', [{ path: 'NOTES.md', content: '- one' }])
  assert.match(prompt, /# The task the agent was given\n\nWrite the release notes/)
  assert.match(prompt, /1\. Bullets\n2\. Names the build/)
  assert.match(prompt, /# The agent’s final answer\n\nDone\./)
  assert.match(prompt, /## NOTES\.md\n\n```\n- one\n```/)
  assert.equal(judgePrompt({ prompt: 'p', criteria: ['c'] }, '  ', []).includes('(The agent gave no answer.)'), true)
})

test('a verdict comes from the structured output, with the judge’s cost and time', () => {
  const verdict = parseVerdict(result({ structured_output: { checks: [{ pass: true, why: ' Has bullets. ' }, { pass: false, why: 'No build.' }], note: 'Short.' } }), 2)
  assert.deepEqual(verdict, {
    checks: [
      { pass: true, why: 'Has bullets.' },
      { pass: false, why: 'No build.' },
    ],
    note: 'Short.',
    costUsd: 0.004,
    durationMs: 3100,
  })
})

test('without structured output, JSON in the reply’s text will do, fenced or not', () => {
  const text = 'Here you go:\n```json\n{"checks":[{"pass":true,"why":"ok"}],"note":"{fine}"}\n```'
  assert.deepEqual(parseVerdict(result({ result: text }), 1)?.checks, [{ pass: true, why: 'ok' }])
})

test('items the judge skipped fail; a pass must be a real true', () => {
  const verdict = parseVerdict(result({ structured_output: { checks: [{ pass: 'yes', why: 'Sure' }] } }), 3)
  assert.deepEqual(verdict?.checks, [
    { pass: false, why: 'Sure' },
    { pass: false, why: 'The judge didn’t grade this one.' },
    { pass: false, why: 'The judge didn’t grade this one.' },
  ])
})

test('a result line after other output is still found', () => {
  const stdout = `warning: something\n${result({ structured_output: { checks: [{ pass: true, why: 'ok' }] } })}\n`
  assert.equal(parseVerdict(stdout, 1)?.checks[0].pass, true)
})

test('a failed judge run gives no verdict, and says why', () => {
  const failed = result({ is_error: true, result: 'Not logged in · Please run /login' })
  assert.equal(parseVerdict(failed, 1), undefined)
  assert.equal(judgeFailure(failed), 'Not logged in · Please run /login')
  assert.equal(parseVerdict('not json', 1), undefined)
  assert.equal(parseVerdict(result({ result: 'I think it passes.' }), 1), undefined)
  assert.equal(judgeFailure(result({ structured_output: { checks: [] } })), undefined)
})
