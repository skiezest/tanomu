import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseHelperLine } from './lines'

test('parses each kind of helper line', () => {
  assert.deepEqual(parseHelperLine('{"type":"ready"}'), { type: 'ready' })
  assert.deepEqual(parseHelperLine('{"type":"partial","text":"Fix the"}'), { type: 'partial', text: 'Fix the' })
  assert.deepEqual(parseHelperLine('  {"type":"final","text":"Fix the crash."}\r'), { type: 'final', text: 'Fix the crash.' })
  assert.deepEqual(parseHelperLine('{"type":"error","message":" Microphone access is off. "}'), { type: 'error', message: 'Microphone access is off.' })
})

test('keeps empty transcripts, which clear the live text', () => {
  assert.deepEqual(parseHelperLine('{"type":"partial","text":""}'), { type: 'partial', text: '' })
})

test('gives errors without a message a readable one', () => {
  assert.deepEqual(parseHelperLine('{"type":"error"}'), { type: 'error', message: 'Dictation stopped unexpectedly.' })
})

test('ignores noise: blank, non-JSON, malformed and unknown lines', () => {
  for (const line of ['', '   ', '2026-11-10 12:00:00 AddInstanceForFactory', '{"type":', 'null', '[1]', '{"type":"volume","value":0.4}', '{"type":"partial","text":3}']) {
    assert.equal(parseHelperLine(line), undefined, line)
  }
})

test('parses microphone levels and clamps them to 0…1', () => {
  assert.deepEqual(parseHelperLine('{"type":"level","value":"0.420"}'), { type: 'level', level: 0.42 })
  assert.deepEqual(parseHelperLine('{"type":"level","value":"1.7"}'), { type: 'level', level: 1 })
  assert.equal(parseHelperLine('{"type":"level","value":"loud"}'), undefined)
})
