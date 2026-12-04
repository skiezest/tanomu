import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DelegateMessage, Project, Task, Workspace } from '@shared/types'
import { byProject, migrateDelegates, settleExchanges, withProjects } from './delegates'

const at = '2026-11-10T12:00:00.000Z'
const projects = [{ id: 'scp', key: 'SCP' }, { id: 'opa', key: 'OPA' }, { id: 'one', key: 'P' }] as Project[]
const tasks = [{ id: 's1', projectId: 'scp' }, { id: 'o1', projectId: 'opa' }, { id: 'o2', projectId: 'opa' }] as Task[]

const you = (id: string, text: string, projectId?: string): DelegateMessage => ({ id, author: 'user', text, createdAt: at, ...(projectId && { projectId }) })
const reply = (id: string, text: string, extra: Partial<DelegateMessage> = {}): DelegateMessage => ({ id: `${id}:reply`, author: 'delegate', text, createdAt: at, ...extra })
/** Which project each message went to, by project. */
const split = (messages: DelegateMessage[]) =>
  Object.fromEntries([...byProject(withProjects(messages, tasks, projects, 'scp'))].map(([project, list]) => [project, list.map((m) => m.id)]))

test('each exchange goes to the project of the tasks it touched', () => {
  const messages = [
    you('a', 'the paywall copy is off'),
    reply('a', 'Filed it.', { taskRefs: ['o1'] }),
    you('b', 'and the board feels slow'),
    reply('b', 'Filed it.', { taskRefs: ['s1'] }),
  ]
  assert.deepEqual(split(messages), { opa: ['a', 'a:reply'], scp: ['b', 'b:reply'] })
})

test('updates and relayed questions stand alone, by their task', () => {
  const messages = [
    you('a', 'fix the crash'),
    reply('a', 'Filed it.', { taskRefs: ['s1'] }),
    reply('u1', 'OPA-14 is ready for review.', { update: true, taskRefs: ['o1'] }),
    reply('q1', 'OPA-15 asks which icon.', { question: { taskId: 'o2', entryId: 'e' } }),
    reply('u2', 'SCP-3 is done.', { update: true, taskRefs: ['s1'] }),
  ]
  assert.deepEqual(split(messages), { scp: ['a', 'a:reply', 'u2:reply'], opa: ['u1:reply', 'q1:reply'] })
})

test('task keys in the text count when the cards are gone', () => {
  assert.deepEqual(split([you('a', 'what is OPA-9 waiting on?'), reply('a', 'OPA-9 waits on your review.')]), { opa: ['a', 'a:reply'] })
  assert.deepEqual(split([you('a', 'and P-3?'), reply('a', 'P-3 is done.')]), { one: ['a', 'a:reply'] })
})

test('an exchange about no task stays with the one before it, or the first one at the start', () => {
  const messages = [
    you('hi', 'hello'),
    reply('hi', 'Hi.'),
    you('a', 'file the paywall fix'),
    reply('a', 'Filed it.', { taskRefs: ['o1'] }),
    you('b', 'switch to dark mode'),
    reply('b', 'Done.', { changes: [{ id: 'c', summary: 'Theme: Light → Dark', state: 'applied' }] }),
  ]
  assert.deepEqual(split(messages), { opa: ['hi', 'hi:reply', 'a', 'a:reply', 'b', 'b:reply'] })
})

test('a conversation about no task goes to the fallback', () => {
  assert.deepEqual(split([you('a', 'hello'), reply('a', 'Hi.')]), { scp: ['a', 'a:reply'] })
})

test('the most-touched project wins an exchange that spans two', () => {
  assert.deepEqual(split([you('a', 'three things'), reply('a', 'Filed them.', { taskRefs: ['s1', 'o1', 'o2'] })]), { opa: ['a', 'a:reply'] })
})

test('a project a message already has wins, and its reply follows it', () => {
  // An older build after a rollback adds replies without a project to tagged messages.
  const messages = [you('a', 'file it for Opal', 'scp'), reply('a', 'Filed.', { taskRefs: ['o1'] })]
  assert.deepEqual(split(messages), { scp: ['a', 'a:reply'] })
})

test('a conversation already tagged comes back as the same array', () => {
  const messages = [you('a', 'x', 'scp')]
  assert.equal(withProjects(messages, tasks, projects, 'scp'), messages)
})

test('migrating loses no message and splits history in place', () => {
  const legacy = [you('a', 'x'), reply('a', 'Filed.', { taskRefs: ['o1'] }), reply('u', 'SCP-1 is done.', { update: true, taskRefs: ['s1'] })]
  const old = [you('h', 'y'), reply('h', 'Filed.', { taskRefs: ['s1'] }), you('i', 'z'), reply('i', 'Filed.', { taskRefs: ['o2'] })]
  const kept = { id: 'k', projectId: 'scp', messages: [you('k', 'already split', 'scp')], endedAt: at }
  const saved = { projects, tasks, delegate: legacy, delegateHistory: [{ id: 'c1', messages: old, endedAt: at }, kept] } as unknown as Workspace
  const migrated = migrateDelegates(saved)

  assert.deepEqual(
    migrated.delegate.map((m) => [m.id, m.projectId]),
    [
      ['a', 'opa'],
      ['a:reply', 'opa'],
      ['u:reply', 'scp'],
    ],
  )
  assert.deepEqual(
    migrated.delegateHistory?.map((c) => [c.id, c.projectId, c.messages.map((m) => m.id)]),
    [
      ['c1:scp', 'scp', ['h', 'h:reply']],
      ['c1:opa', 'opa', ['i', 'i:reply']],
      ['k', 'scp', ['k']],
    ],
  )
  const before = [...legacy, ...old, ...kept.messages].map((m) => m.id).sort()
  const after = [...migrated.delegate, ...(migrated.delegateHistory ?? []).flatMap((c) => c.messages)].map((m) => m.id).sort()
  assert.deepEqual(after, before)
})

test('a workspace already migrated passes through unchanged', () => {
  const saved = { projects, tasks, delegate: [you('a', 'x', 'scp')], delegateHistory: [{ id: 'k', projectId: 'opa', messages: [], endedAt: at }] } as unknown as Workspace
  assert.equal(migrateDelegates(saved), saved)
})

test('a message to another Delegate still waiting at load reads as unanswered', () => {
  const waiting = {
    delegate: [
      { id: 'u', projectId: 'p1', author: 'user', text: 'ask Opal', createdAt: '' },
      {
        id: 'u:reply',
        projectId: 'p1',
        author: 'delegate',
        text: '',
        exchanges: [
          { id: 'x', projectId: 'p2', text: 'What changed?', state: 'waiting' },
          { id: 'y', projectId: 'p2', text: 'And this?', reply: 'Nothing.', state: 'answered' },
        ],
        createdAt: '',
      },
    ],
  } as Workspace
  const settled = settleExchanges(waiting)
  assert.deepEqual(settled.delegate[1].exchanges?.map((e) => e.state), ['failed', 'answered'])
  assert.match(settled.delegate[1].exchanges?.[0].error ?? '', /closed before it answered/)
  // Nothing waiting: the same workspace back.
  assert.equal(settleExchanges(settled), settled)
})
