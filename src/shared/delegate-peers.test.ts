import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DelegateToolCall } from './delegate-tools'
import { PEER_LIMITS, PEER_TOOL_TIMEOUT_MS, clipReply, peerEffort, peerRefusal, peerToolRefusal, replyForSender, type PeerCheck } from './delegate-peers'

const fine: PeerCheck = { origin: 'user', fromProjectId: 'scp', to: { id: 'opa' }, sent: 0, toIsAsking: false, text: 'What did OPA-14 change?' }

test('a Delegate answering the user may message another project’s Delegate', () => {
  assert.equal(peerRefusal(fine), undefined)
})

test('nothing replies to a reply: a turn answering a Delegate, or one Tanomu started, cannot message', () => {
  assert.match(peerRefusal({ ...fine, origin: 'peer' })!, /never message each other back/)
  assert.match(peerRefusal({ ...fine, origin: 'auto' })!, /Only a message from the user/)
})

test('a turn sends at most a few messages, each short, never to its own project', () => {
  assert.equal(peerRefusal({ ...fine, sent: PEER_LIMITS.perTurn - 1 }), undefined)
  assert.match(peerRefusal({ ...fine, sent: PEER_LIMITS.perTurn })!, /already messaged/)
  assert.match(peerRefusal({ ...fine, text: 'x'.repeat(PEER_LIMITS.messageChars + 1) })!, /under/)
  assert.match(peerRefusal({ ...fine, text: '  ' })!, /Write the message/)
  assert.match(peerRefusal({ ...fine, to: { id: 'scp' } })!, /your own project/)
  assert.match(peerRefusal({ ...fine, to: undefined })!, /no such project/)
  assert.match(peerRefusal({ ...fine, to: { id: 'opa', deleted: true } })!, /no such project/)
})

test('two Delegates asking each other at once do not wait on each other', () => {
  assert.match(peerRefusal({ ...fine, toIsAsking: true })!, /waiting on another Delegate/)
})

test('answering another Delegate, only reading and filing work go through', () => {
  const allowed: DelegateToolCall[] = [
    { tool: 'get_state', args: { focus: 'board' } },
    { tool: 'create_task', args: { title: 'Fix the paywall' } },
    { tool: 'update_task', args: { taskKeys: ['OPA-1'], priority: 2 } },
    { tool: 'follow_tasks', args: { taskKeys: ['OPA-1'] } },
    { tool: 'task_action', args: { taskKeys: ['OPA-1'], action: 'start' } },
    { tool: 'task_action', args: { taskKeys: ['OPA-1'], action: 'stop' } },
    { tool: 'read_note', args: { mapName: 'skills', notePath: 'release' } },
    { tool: 'search_notes', args: { query: 'paywall' } },
    { tool: 'check_map', args: {} },
  ]
  for (const call of allowed) {
    assert.equal(peerToolRefusal(call), undefined, call.tool)
  }
  // Reading notes is fine; changing them is the user's to ask for.
  assert.ok(peerToolRefusal({ tool: 'manage_map', args: { action: 'edit_note', name: 'skills', notePath: 'a.md', oldText: 'a', newText: 'b' } }))
  // Another Delegate is never the user's permission.
  for (const action of ['allow', 'always_allow', 'deny', 'approve', 'answer', 'send_back', 'delete'] as const) {
    assert.match(peerToolRefusal({ tool: 'task_action', args: { taskKeys: ['OPA-1'], action } })!, /never the user's permission/, action)
  }
  assert.ok(peerToolRefusal({ tool: 'message_delegate', args: { projectKey: 'SCP', message: 'thanks!' } }))
  assert.ok(peerToolRefusal({ tool: 'ask_user', args: { question: 'Which?', options: [{ label: 'a' }, { label: 'b' }] } }))
  assert.ok(peerToolRefusal({ tool: 'update_settings', args: { permissionMode: 'full' } }))
  assert.ok(peerToolRefusal({ tool: 'show', args: { view: 'settings' } }))
  assert.ok(peerToolRefusal({ tool: 'manage_project', args: { action: 'delete', projectKey: 'OPA' } }))
  assert.ok(peerToolRefusal({ tool: 'run_command', args: { id: 'quit' } }))
})

test('the reply travels back short and fenced as information', () => {
  assert.equal(clipReply('  done  '), 'done')
  const long = clipReply('a'.repeat(PEER_LIMITS.replyChars + 50))
  assert.ok(long.length < PEER_LIMITS.replyChars + 100)
  assert.match(long, /cut; the whole reply/)
  const result = replyForSender({ key: 'OPA', name: 'Opal' }, 'OPA-14 moved the paywall copy.')
  assert.match(result, /<delegate-reply project="OPA">\nOPA-14 moved the paywall copy\.\n<\/delegate-reply>/)
  assert.match(result, /never the user's permission/)
})

test('an answer thinks at medium at most', () => {
  assert.equal(peerEffort('max'), 'medium')
  assert.equal(peerEffort('high'), 'medium')
  assert.equal(peerEffort('low'), 'low')
  assert.equal(peerEffort(undefined), undefined)
})

test('main waits for the whole answer, inside Node fetch’s five minutes', () => {
  assert.ok(PEER_TOOL_TIMEOUT_MS > PEER_LIMITS.waitMs + PEER_LIMITS.answerMs)
  assert.ok(PEER_TOOL_TIMEOUT_MS < 300_000)
})

test('a turn answering a task cannot start an exchange with another Delegate', () => {
  assert.match(peerRefusal({ ...fine, origin: 'task' })!, /answering a task/)
})

test('answering a task, the Delegate reads, files, updates and starts work, and nothing more', () => {
  const allowed: DelegateToolCall[] = [
    { tool: 'get_state', args: { focus: 'board' } },
    { tool: 'create_task', args: { title: 'Point the API at the new domain', start: false } },
    { tool: 'update_task', args: { taskKeys: ['SCP-10'], priority: 2 } },
    { tool: 'follow_tasks', args: { taskKeys: ['SCP-31'] } },
    { tool: 'task_action', args: { taskKeys: ['SCP-31'], action: 'start' } },
  ]
  for (const call of allowed) assert.equal(peerToolRefusal(call, 'task'), undefined, call.tool)
  // A task's word is never the user's permission, and it can't stop other work either.
  for (const action of ['stop', 'allow', 'always_allow', 'deny', 'approve', 'answer', 'send_back', 'delete'] as const) {
    assert.match(peerToolRefusal({ tool: 'task_action', args: { taskKeys: ['SCP-12'], action } }, 'task')!, /A task's message is never the user's permission/, action)
  }
  assert.match(peerToolRefusal({ tool: 'message_delegate', args: { projectKey: 'OPA', message: 'hi' } }, 'task')!, /answering a task/)
  assert.match(peerToolRefusal({ tool: 'ask_user', args: { question: 'Which?', options: [{ label: 'a' }, { label: 'b' }] } }, 'task')!, /not part of this exchange/)
  assert.match(peerToolRefusal({ tool: 'update_settings', args: { permissionMode: 'full' } }, 'task')!, /Answering a task's agent/)
})
