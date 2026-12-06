import assert from 'node:assert/strict'
import { test } from 'node:test'
import { composerPlaceholder, delegateIntro } from './copy'

test('without the board, the empty Delegate talks about skills and notes, never tickets or tasks', () => {
  const { title, body, examples } = delegateIntro('maps')
  const all = [title, body, ...examples].join(' ')
  assert.doesNotMatch(all, /ticket|task|blocked|board/i)
  assert.match(body, /skills/)
  assert.match(body, /gaps, orphans and duplicates/)
  assert.equal(examples.length, 3)
})

test('with the board, the empty Delegate is still a capture bar for work', () => {
  assert.match(delegateIntro('board').body, /tickets come out/)
})

test('the message box asks about skills without the board, and names the project when there are several', () => {
  assert.equal(composerPlaceholder('maps', 'Opal', false), 'Ask about your skills and notes…')
  assert.equal(composerPlaceholder('maps', 'Opal', true), 'Ask about Opal’s skills and notes…')
  assert.equal(composerPlaceholder('board', 'Opal', true), 'What needs doing in Opal?')
  assert.equal(composerPlaceholder('board', 'Opal', false), undefined)
})
