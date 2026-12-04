import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answerText, parseQuestion } from './question'

test('splits a numbered list of answers off the question', () => {
  const text = 'Small widget only, or small and medium? Medium needs a second layout.\n\n1. Both\n2. **Small only**'
  assert.deepEqual(parseQuestion(text), {
    prompt: 'Small widget only, or small and medium? Medium needs a second layout.',
    options: [{ label: 'Both' }, { label: 'Small only' }],
    multiple: false,
  })
})

test('accepts "1)" numbering and keeps text after the list in the prompt', () => {
  assert.deepEqual(parseQuestion('Which icon?\n1) Old\n2) New\nEither is fine by me.'), {
    prompt: 'Which icon?\nEither is fine by me.',
    options: [{ label: 'Old' }, { label: 'New' }],
    multiple: false,
  })
})

test('uses the last list when there are several', () => {
  const text = 'I did:\n1. Read the code\n2. Found two places\n\nWhich should I change?\n1. Settings\n2. Onboarding\n3. Both'
  assert.deepEqual(parseQuestion(text).options.map((o) => o.label), ['Settings', 'Onboarding', 'Both'])
})

test('a question without a numbered list has no options', () => {
  assert.deepEqual(parseQuestion('Old icon or new?'), { prompt: 'Old icon or new?', options: [], multiple: false })
})

test('a single item or a list not numbered from 1 is not a set of options', () => {
  assert.deepEqual(parseQuestion('Go ahead?\n1. Yes').options, [])
  assert.deepEqual(parseQuestion('Steps left:\n3. Build\n4. Test').options, [])
})

test('splits a described option into its label and what it means', () => {
  const { options } = parseQuestion('Which?\n1. **Standing repo rules** — rules every agent reads first\n2. Disk routine – weekly cleanup\n3. Rename agents')
  assert.deepEqual(options, [
    { label: 'Standing repo rules', description: 'rules every agent reads first' },
    { label: 'Disk routine', description: 'weekly cleanup' },
    { label: 'Rename agents' },
  ])
})

test('answers given as data win over the text, and keep the whole text as the prompt', () => {
  const choices = { options: [{ label: 'QA agent', description: 'screenshots each PR' }, { label: 'Repo rules' }], multiple: true }
  assert.deepEqual(parseQuestion('Which should I add?\n1. A\n2. B', choices), { prompt: 'Which should I add?\n1. A\n2. B', options: choices.options, multiple: true })
})

test('a question with one offered answer is not multiple choice', () => {
  assert.equal(parseQuestion('Go?', { options: [{ label: 'Yes' }], multiple: true }).multiple, false)
})

test('an answer is the picked labels, then what was typed', () => {
  assert.equal(answerText(['Both']), 'Both')
  assert.equal(answerText(['Repo rules', 'QA agent']), 'Repo rules, QA agent')
  assert.equal(answerText(['Repo rules'], ' and rename the old ones '), 'Repo rules. Also: and rename the old ones')
  assert.equal(answerText([], 'Neither'), 'Neither')
})
