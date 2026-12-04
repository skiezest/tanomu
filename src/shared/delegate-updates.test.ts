import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FINISHED_WITHOUT_REVIEW } from './approval'
import { needsDelegate, plainUpdates, type TaskUpdate } from './delegate-updates'

const update = (kind: TaskUpdate['kind'], detail?: string): TaskUpdate => ({ taskId: 't', key: 'SCP-9', title: 'Fix it', kind, detail })

test('tasks that finished without review are told in plain words, without waking the Delegate', () => {
  const done = update('done', `${FINISHED_WITHOUT_REVIEW}. Merged \`scop/scp-9\` into \`main\`.`)
  assert.equal(needsDelegate([done, update('done')], false), false)
  assert.equal(plainUpdates([done]), 'SCP-9 is done. Merged `scop/scp-9` into `main`.')
})

test('anything that waits on the user still goes to the Delegate', () => {
  for (const kind of ['review', 'question', 'permission', 'failed'] as const) {
    assert.equal(needsDelegate([update('done'), update(kind)], false), true, kind)
  }
})

test('during setup the Delegate tells every update, since it leads the next step', () => {
  assert.equal(needsDelegate([update('done')], true), true)
})
