import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describeChanges, formatSnapshot, joinShort, textLines, type Snapshot, type SnapshotElement } from './snapshot'

const button = (ref: string, name: string, state = ''): SnapshotElement => ({ ref, role: 'button', name, value: '', state, where: '' })

function page(elements: SnapshotElement[], text: string, url = 'http://localhost:5173/'): Snapshot {
  return { title: 'App', url, viewport: { width: 1280, height: 800 }, scroll: { x: 0, y: 0, width: 1280, height: 800 }, elements, text }
}

const board = page(
  [button('e1', 'New task'), button('e2', 'Sign in…'), { ref: 'e3', role: 'input[text]', name: 'Title', value: '', state: '', where: '' }],
  'Inbox\n5\n5\nNew task\nAgents are Claude Code, running on this Mac on your own Claude subscription.\nReview\n1',
)

test('a read lists elements without in-view coordinates and leaves their labels out of the text', () => {
  const text = formatSnapshot({ ...board, elements: [...board.elements, { ...button('e4', 'More'), where: 'below, scroll down' }] })
  assert.match(text, /\[e1\] button "New task"\n/)
  assert.match(text, /\[e4\] button "More" \(below, scroll down\)/)
  assert.doesNotMatch(text, /@/)
  // "New task" is a button's name already; the repeated "5" goes; short lines share one.
  assert.match(text, /## Text[^\n]*\nInbox · 5\nAgents are Claude Code[^\n]*\nReview · 1$/)
})

test('short lines join, long ones keep a line each', () => {
  assert.deepEqual(joinShort(['Inbox', '5', 'A sentence that is long enough to stand on a line of its own.', 'Done', '1']), [
    'Inbox · 5',
    'A sentence that is long enough to stand on a line of its own.',
    'Done · 1',
  ])
  assert.deepEqual(textLines(page([button('e1', 'Go')], ' Go \n\n Hello   world \nHello world')), ['Hello world'])
})

test('an action answers with only what changed', () => {
  const after = page(
    [button('e1', 'New task'), { ref: 'e3', role: 'input[text]', name: 'Title', value: 'Dark mode', state: 'focused', where: '' }, button('e5', 'Create', 'disabled')],
    'Inbox\n6\nNew task\nAgents are Claude Code, running on this Mac on your own Claude subscription.\nReview\n1\nCreated SCP-8',
  )
  const report = describeChanges(board, after)
  assert.equal(
    report,
    [
      'The page changed:',
      'Elements:',
      '+ [e5] button "Create" (disabled)',
      '~ [e3] input[text] "Title" value "Dark mode" (focused) (was plain)',
      '- [e2] button "Sign in…"',
      'Text that appeared:',
      '  6 · Created SCP-8',
      'Text that went:',
      '  5',
    ].join('\n'),
  )
})

test('no change says so; a rename says what it was', () => {
  assert.equal(describeChanges(board, board), 'Nothing on the page changed.')
  const renamed = page([button('e1', 'New task (2)'), ...board.elements.slice(1)], board.text)
  assert.match(describeChanges(board, renamed), /~ \[e1\] button "New task \(2\)" \(was "New task"\)/)
})

test('a new page, or a change bigger than most of a read, answers with the whole page', () => {
  assert.match(describeChanges(board, { ...board, url: 'http://localhost:5173/settings' }), /^Now on a new page:\n# App/)
  assert.match(describeChanges(undefined, board), /^Now on a new page:/)
  const elsewhere = page([button('e9', 'Back'), button('e10', 'Save'), button('e11', 'Cancel')], 'Settings\nAppearance\nTheme')
  assert.match(describeChanges(board, elsewhere), /^The page changed a lot; here it is:\n# App/)
  // A hash change is the same document: a change report, with the new URL.
  assert.match(describeChanges(board, { ...board, url: 'http://localhost:5173/#done' }), /^The page changed:\nURL is now http:\/\/localhost:5173\/#done/)
})

test('long added text is cut with a count of what was left out', () => {
  const lines = Array.from({ length: 60 }, (_, index) => `A new paragraph number ${index} that is long enough to keep its own line.`)
  const big = { ...board, text: `${board.text}\n${lines.join('\n')}` }
  const elements = [...board.elements, ...Array.from({ length: 40 }, (_, index) => button(`e${100 + index}`, `Item ${index}`))]
  const report = describeChanges({ ...board, elements }, { ...big, elements })
  assert.match(report, /…and \d+ more lines$/)
  assert.ok(report.length < 1700, `report is ${report.length} chars`)
})
