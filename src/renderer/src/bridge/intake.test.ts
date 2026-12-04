import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readIntent, splitInOrder, splitIntoTasks } from './intake'

test('splits "and" when a new action follows', () => {
  assert.deepEqual(splitIntoTasks('Fix the onboarding crash and add a widget for focus stats'), [
    'Fix the onboarding crash',
    'Add a widget for focus stats',
  ])
})

test('keeps "and" inside a single action', () => {
  assert.deepEqual(splitIntoTasks('Add a title and subtitle to the paywall'), ['Add a title and subtitle to the paywall'])
})

test('one task per bullet or numbered line', () => {
  assert.deepEqual(splitIntoTasks('This week:\n- fix login\n- the paywall copy is off\n2) write release notes.'), [
    'Fix login',
    'The paywall copy is off',
    'Write release notes',
  ])
})

test('splits sentences and drops filler and chatter', () => {
  assert.deepEqual(splitIntoTasks('Hey! Can you update the README? Then also migrate settings to async/await. Thanks'), [
    'Update the README',
    'Migrate settings to async/await',
  ])
})

test('reads tasks, status questions and chatter', () => {
  const intent = readIntent('Fix the crash when opening settings offline on iPhone')
  assert.equal(intent.kind, 'tasks')
  assert.deepEqual(intent.kind === 'tasks' && intent.tasks[0], {
    title: 'Fix the crash when opening settings offline on iPhone',
    priority: 1,
    labels: ['Bug', 'iOS'],
    kind: 'ios',
  })
  assert.deepEqual(readIntent("What's running right now?"), { kind: 'status' })
  assert.deepEqual(readIntent('Thanks!'), { kind: 'unclear' })
})

test('an ask that comes "then", after another, is marked as building on it', () => {
  assert.deepEqual(splitInOrder('Add a focus stats API, then build the widget on top of it'), [
    { title: 'Add a focus stats API', after: false },
    { title: 'Build the widget on top of it', after: true },
  ])
  assert.deepEqual(
    splitInOrder('Fix the onboarding crash and add a widget').map((part) => part.after),
    [false, false],
  )
  assert.deepEqual(
    splitInOrder('- add the API\n- then build the screen').map((part) => part.after),
    [false, true],
  )
  const intent = readIntent('Add a focus stats API, then build the widget on it')
  assert.equal(intent.kind === 'tasks' && intent.tasks[1].after, true)
  assert.equal(intent.kind === 'tasks' && intent.tasks[0].after, undefined)
})
