import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentEvent } from '@shared/bridge'
import { FINISH_TRIES } from '@shared/approval'
import type { Project, Status, Task } from '@shared/types'
import { createFinisher, type FinishOutcome } from './finish'

const statuses: Status[] = [
  { id: 'working', name: 'Working', category: 'active', color: 'yellow' },
  { id: 'review', name: 'Review', category: 'review', color: 'mono' },
  { id: 'done', name: 'Done', category: 'done', color: 'green' },
]
const project = (skipReview = true) => ({ id: 'p', statuses, repoPath: '/repo', onApprove: { action: 'merge-branch', skipReview } }) as Project

/** A board of one task, with the finisher wired to fakes that record what it did. */
function setup({ skipReview = true, outcomes = [] as FinishOutcome[] } = {}) {
  let task = { id: 't', projectId: 'p', statusId: 'working', thread: [], agent: { state: 'running' } } as unknown as Task
  const applied: AgentEvent[] = []
  const notes: string[] = []
  const handedBack: string[] = []
  const reviews: string[] = []
  let approvals = 0
  const finisher = createFinisher({
    lookup: () => ({ task, project: project(skipReview) }),
    apply: (event) => {
      applied.push(event)
      if (event.type === 'agent') task = { ...task, agent: { ...task.agent, ...event.patch } }
    },
    approve: async () => {
      approvals++
      const outcome = outcomes.shift() ?? { ok: true, did: 'Merged `scop/scp-1` into `main`' }
      if (outcome.ok) task = { ...task, statusId: 'done' }
      return outcome
    },
    approving: () => false,
    note: (_id, text) => notes.push(text),
    handBack: (_id, prompt) => handedBack.push(prompt),
    toReview: (_id, title, reason) => {
      task = { ...task, statusId: 'review' }
      reviews.push(`${title}: ${reason}`)
    },
  })
  return {
    finisher,
    applied,
    notes,
    handedBack,
    reviews,
    approvals: () => approvals,
    task: () => task,
    /** The agent reports the work finished, then its run ends. */
    async finishRun(state: 'done' | 'error' | 'stopped' = 'done') {
      task = { ...task, agent: { ...task.agent, state: 'running' } }
      assert.equal(finisher.route({ type: 'status', taskId: 't', runId: 'r', category: 'review' }), undefined)
      await finisher.route({ type: 'agent', taskId: 't', runId: 'r', patch: { state } })
    },
  }
}

const conflict: FinishOutcome = { ok: false, title: 'Couldn’t merge into main', reason: 'Merging scop/scp-1 into main conflicts: a.ts.', step: 'merge into main' }

test('a finished task waits for its run to end, then is approved and lands in Done without a stop in Review', async () => {
  const board = setup()
  board.finisher.route({ type: 'status', taskId: 't', runId: 'r', category: 'review' })
  assert.equal(board.approvals(), 0, 'nothing is merged while the agent may still commit')
  assert.equal(board.applied.length, 0, 'the card does not move to Review')
  await board.finisher.route({ type: 'agent', taskId: 't', runId: 'r', patch: { state: 'done' } })
  assert.equal(board.approvals(), 1)
  assert.equal(board.task().statusId, 'done')
  assert.deepEqual(board.notes, ['Finished without review. Merged `scop/scp-1` into `main`.'])
})

test('a project that reviews moves the card to Review as before', async () => {
  const board = setup({ skipReview: false })
  await board.finishRun()
  assert.equal(board.approvals(), 0)
  assert.deepEqual(
    board.applied.map((e) => e.type === 'status' && e.category),
    ['review', false],
  )
})

test('a merge that fails hands the task back to the agent, and the next finish lands in Done', async () => {
  const board = setup({ outcomes: [conflict] })
  await board.finishRun()
  assert.equal(board.task().statusId, 'working', 'not in Review: nothing waits on the user')
  assert.equal(board.reviews.length, 0)
  assert.equal(board.handedBack.length, 1)
  assert.match(board.handedBack[0], /couldn't merge into main/)
  assert.match(board.handedBack[0], /conflicts: a\.ts/)
  assert.match(board.notes[0], /Handed it back to the agent/)

  await board.finishRun()
  assert.equal(board.task().statusId, 'done')
  assert.equal(board.approvals(), 2)
})

test(`after ${FINISH_TRIES} failed finishes in a row it stops in Review for the user`, async () => {
  const board = setup({ outcomes: Array.from({ length: FINISH_TRIES }, () => conflict) })
  for (let i = 0; i < FINISH_TRIES; i++) await board.finishRun()
  assert.equal(board.handedBack.length, FINISH_TRIES - 1)
  assert.equal(board.task().statusId, 'review')
  assert.match(board.reviews[0], new RegExp(`Tried ${FINISH_TRIES} times`))
})

test('a run that fails or is stopped after reporting is left where it is', async () => {
  for (const state of ['error', 'stopped'] as const) {
    const board = setup()
    await board.finishRun(state)
    assert.equal(board.approvals(), 0, state)
    assert.equal(board.task().statusId, 'working', state)
  }
})

test('moving elsewhere before the run ends calls the finish off', async () => {
  const board = setup()
  board.finisher.route({ type: 'status', taskId: 't', runId: 'r', category: 'review' })
  board.finisher.route({ type: 'status', taskId: 't', runId: 'r', category: 'input' })
  await board.finisher.route({ type: 'agent', taskId: 't', runId: 'r', patch: { state: 'done' } })
  assert.equal(board.approvals(), 0)
})

test('a report from an agent that is no longer running finishes at once', async () => {
  const board = setup()
  board.finisher.route({ type: 'agent', taskId: 't', runId: 'r', patch: { state: 'done' } })
  await board.finisher.route({ type: 'status', taskId: 't', runId: 'r', category: 'review' })
  assert.equal(board.task().statusId, 'done')
})
