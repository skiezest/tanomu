import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentEvent, DelegateToolResult } from '@shared/bridge'
import { TASK_MESSAGE_LIMITS, replyForTask, type TaskMessage } from '@shared/delegate-tasks'
import { messageDelegate, type DelegateMessageDeps } from './delegate-messages'
import type { RunContext } from './relay'

const run = (): RunContext => ({ taskId: 'task-10', runId: 'run-1', projectId: 'scp', cwd: '/tmp', agent: { id: 'claude', name: 'Claude' }, taskKey: 'SCP-10', taskTitle: 'Pick a domain' })

function deps(answer: (message: TaskMessage) => Promise<DelegateToolResult>) {
  const events: AgentEvent[] = []
  const asked: { projectId: string; message: TaskMessage }[] = []
  let id = 0
  const d: DelegateMessageDeps = {
    ask: (projectId, message) => {
      asked.push({ projectId, message })
      return answer(message)
    },
    emit: (event) => events.push(event),
    newId: () => `e${++id}`,
    now: () => '2026-11-24T10:00:00.000Z',
  }
  return { d, events, asked }
}

test('a task’s message goes to its own project’s Delegate, and the reply comes back as the result and onto the thread', async () => {
  const reply = replyForTask('Filed SCP-31 "Point the API at the new domain" in the Inbox.')
  const { d, events, asked } = deps(async () => ({ ok: true, text: reply, taskRefs: ['task-31'] }))
  const result = await messageDelegate('  File a follow-up: point the API at the new domain.  ', run(), d)

  assert.equal(result, reply)
  assert.deepEqual(asked, [{ projectId: 'scp', message: { taskId: 'task-10', taskKey: 'SCP-10', taskTitle: 'Pick a domain', text: 'File a follow-up: point the API at the new domain.' } }])
  // The thread shows the message waiting, then the answer with the task it filed.
  assert.equal(events[0].type, 'entry')
  assert.deepEqual(events[0].type === 'entry' && events[0].entry, { kind: 'delegate', agent: { id: 'claude', name: 'Claude' }, text: 'File a follow-up: point the API at the new domain.', state: 'waiting', id: 'e1', createdAt: '2026-11-24T10:00:00.000Z' })
  assert.deepEqual(events[1], { type: 'entry-update', taskId: 'task-10', runId: 'run-1', entryId: 'e1', patch: { state: 'answered', reply: 'Filed SCP-31 "Point the API at the new domain" in the Inbox.', taskRefs: ['task-31'] } })
})

test('no answer: the thread says why and the agent gets an error', async () => {
  const { d, events } = deps(async () => ({ ok: false, text: 'it took too long, so Tanomu stopped it.' }))
  await assert.rejects(messageDelegate('Is SCP-12 doing the same thing?', run(), d), /The Delegate didn't answer: it took too long/)
  assert.deepEqual(events[1].type === 'entry-update' && events[1].patch, { state: 'failed', error: 'it took too long, so Tanomu stopped it.' })
})

test('a run messages the Delegate a few times at most, one at a time, and never just to say thanks', async () => {
  const context = run()
  let release: (result: DelegateToolResult) => void = () => undefined
  const { d, asked } = deps(() => new Promise((resolve) => (release = resolve)))

  await assert.rejects(messageDelegate('Thanks, got it!', context, d), /never woken just to say thanks/)
  assert.equal(asked.length, 0)

  const first = messageDelegate('Is SCP-12 doing the same thing?', context, d)
  await assert.rejects(messageDelegate('And SCP-13?', context, d), /still waiting/)
  release({ ok: true, text: replyForTask('No.') })
  await first

  for (let sent = 1; sent < TASK_MESSAGE_LIMITS.perRun; sent++) {
    const next = messageDelegate(`Question ${sent}?`, context, d)
    release({ ok: true, text: replyForTask('Yes.') })
    await next
  }
  await assert.rejects(messageDelegate('One more?', context, d), /already messaged the Delegate/)
  assert.equal(asked.length, TASK_MESSAGE_LIMITS.perRun)
  // A new run (the next follow-up) starts counting again.
  const fresh = messageDelegate('One more?', run(), d)
  release({ ok: true, text: replyForTask('Sure.') })
  await fresh
})

test('a failed ask still frees the run for its next message', async () => {
  const context = run()
  const { d } = deps(() => Promise.reject(new Error('window closed')))
  await assert.rejects(messageDelegate('Is SCP-12 doing the same thing?', context, d), /window closed/)
  assert.deepEqual(context.delegateMessages, { sent: 1, waiting: false })
})
