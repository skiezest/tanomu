import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answersOnPick, canPress, initialPicks, isInteractive, parseSnippet, snippetAnswerText, togglePickIn, type Snippet } from './snippets'

const cleanup = {
  title: 'Free up disk space',
  blocks: [
    { type: 'stats', items: [{ label: 'Free', value: '18 GB' }, { label: 'Can free', value: 21.4 }] },
    {
      type: 'checklist',
      title: 'Folders to delete',
      items: [
        { label: 'Xcode DerivedData', id: '~/Library/Developer/Xcode/DerivedData', meta: '12.4 GB', checked: true },
        { label: 'Old simulators', id: 'simulators', meta: '6.1 GB' },
        { label: 'npm cache', meta: '2.9 GB', checked: true },
      ],
    },
  ],
  actions: [{ label: 'Clean up', style: 'danger' }, { label: 'Not now' }],
}

const parsed = (input: unknown): Snippet => {
  const result = parseSnippet(input)
  if (!result.ok) throw new Error(result.problem)
  return result.value
}

test('a clean-up proposal parses into blocks, starting ticks and actions', () => {
  const snippet = parsed(cleanup)
  assert.equal(snippet.title, 'Free up disk space')
  assert.deepEqual(snippet.blocks[0], { type: 'stats', items: [{ label: 'Free', value: '18 GB' }, { label: 'Can free', value: '21.4' }] })
  const list = snippet.blocks[1]
  assert.equal(list.type, 'checklist')
  assert.deepEqual(list.type === 'checklist' && list.checked, [0, 2])
  assert.deepEqual(snippet.actions, [{ label: 'Clean up', style: 'danger' }, { label: 'Not now', style: 'secondary' }])
  assert.deepEqual(initialPicks(snippet), { 1: [0, 2] })
})

test('anything outside the known shapes is refused, naming the block', () => {
  assert.equal(parseSnippet('<div onclick="x">').ok, false)
  assert.equal(parseSnippet({ blocks: [] }).ok, false)
  const html = parseSnippet({ blocks: [{ type: 'html', html: '<script>alert(1)</script>' }] })
  assert.equal(html.ok, false)
  assert.match(!html.ok ? html.problem : '', /blocks\[0\]: unknown type "html"/)
  const noLabel = parseSnippet({ blocks: [{ type: 'checklist', items: [{ detail: 'x' }] }] })
  assert.match(!noLabel.ok ? noLabel.problem : '', /needs a "label"/)
  const tooMany = parseSnippet({ blocks: [{ type: 'text', markdown: 'a' }], actions: ['a', 'b', 'c', 'd'] })
  assert.equal(tooMany.ok, false)
})

test('unknown fields are dropped, so only drawable data is kept', () => {
  const snippet = parsed({ blocks: [{ type: 'text', markdown: 'Hi', style: 'color:red', onClick: 'x' }], script: 'x' })
  assert.deepEqual(snippet, { blocks: [{ type: 'text', markdown: 'Hi' }], actions: [] })
  assert.equal(isInteractive(snippet), false)
})

test('a single set of options answers on pick; anything else to fill gets a Send button', () => {
  const pick = parsed({ blocks: [{ type: 'options', items: [{ label: 'Small' }, { label: 'Large' }] }] })
  assert.equal(answersOnPick(pick), true)
  assert.deepEqual(pick.actions, [])
  assert.equal(isInteractive(pick), true)
  const several = parsed({ blocks: [{ type: 'options', multiple: true, items: [{ label: 'A' }, { label: 'B' }] }] })
  assert.deepEqual(several.actions, [{ label: 'Send', style: 'primary' }])
})

test('only one action stays loud', () => {
  const snippet = parsed({ blocks: [{ type: 'text', markdown: 'x' }], actions: [{ label: 'Go', style: 'primary' }, { label: 'Delete', style: 'danger' }] })
  assert.deepEqual(snippet.actions.map((a) => a.style), ['primary', 'secondary'])
})

test('single-pick options keep one pick; checklists toggle', () => {
  const snippet = parsed({
    blocks: [
      { type: 'options', items: [{ label: 'A' }, { label: 'B' }], selected: true },
      { type: 'checklist', items: [{ label: 'x' }, { label: 'y' }] },
    ],
    actions: ['Go'],
  })
  let picks = initialPicks(snippet)
  picks = togglePickIn(snippet, picks, 0, 1)
  assert.deepEqual(picks[0], [1])
  picks = togglePickIn(snippet, picks, 0, 1)
  assert.deepEqual(picks[0], [1], 'picking the picked card keeps it')
  picks = togglePickIn(snippet, picks, 1, 1)
  picks = togglePickIn(snippet, picks, 1, 0)
  assert.deepEqual(picks[1], [0, 1])
  picks = togglePickIn(snippet, picks, 1, 0)
  assert.deepEqual(picks[1], [1])
  assert.equal(togglePickIn(snippet, picks, 1, 9), picks, 'out of range is ignored')
})

test('the main action waits for a pick; the others never do', () => {
  const snippet = parsed(cleanup)
  assert.equal(canPress(snippet, { 1: [] }, 0), false)
  assert.equal(canPress(snippet, { 1: [] }, 1), true)
  assert.equal(canPress(snippet, { 1: [2] }, 0), true)
})

test('the answer reads as a message and carries the ids', () => {
  const snippet = parsed(cleanup)
  assert.equal(
    snippetAnswerText(snippet, { action: 0, picks: { 1: [0, 2] } }),
    '**Clean up** · Free up disk space\n- Folders to delete (2 of 3): Xcode DerivedData (`~/Library/Developer/Xcode/DerivedData`), npm cache',
  )
  assert.equal(snippetAnswerText(snippet, { action: 1, picks: { 1: [] } }), '**Not now** · Free up disk space\n- Folders to delete: none')
  const pick = parsed({ blocks: [{ type: 'options', items: [{ label: 'Small' }, { label: 'Large', id: 'lg' }] }] })
  assert.equal(snippetAnswerText(pick, { action: -1, picks: { 0: [1] } }), 'Large (`lg`)')
})

test('a parsed snippet parses to itself', () => {
  const once = parsed(cleanup)
  assert.deepEqual(parsed(once), once)
})
