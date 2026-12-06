import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toolRefusal, withAsked, type DelegateToolCall } from './delegate-tools'

test("a Delegate task leads with the user's own words, quoted, then the brief", () => {
  assert.equal(withAsked('fix the paywall\nit crashes', 'Goal: no crash.'), '> fix the paywall\n> it crashes\n\nGoal: no crash.')
  assert.equal(withAsked('fix it', undefined), '> fix it')
  assert.equal(withAsked('  ', 'Brief'), 'Brief')
  // Already quoted in the brief: not repeated.
  assert.equal(withAsked('fix it', 'The user said "fix it".'), 'The user said "fix it".')
})

const call = <T extends DelegateToolCall>(value: T) => value

test('with the board on, every tool is the Delegate’s', () => {
  assert.equal(toolRefusal(call({ tool: 'create_task', args: { title: 'Fix it' } }), 'board'), undefined)
  assert.equal(toolRefusal(call({ tool: 'manage_map', args: { action: 'link', name: 'Notes', taskKeys: ['SCP-1'] } }), 'board'), undefined)
})

test('a Delegate for maps and skills can’t file, route or run tasks', () => {
  for (const blocked of [
    call({ tool: 'create_task', args: { title: 'Fix it' } }),
    call({ tool: 'update_task', args: { taskKeys: ['SCP-1'], status: 'Done' } }),
    call({ tool: 'task_action', args: { taskKeys: ['SCP-1'], action: 'start' } }),
    call({ tool: 'import_sessions', args: { sessionIds: ['s'] } }),
    call({ tool: 'follow_tasks', args: { all: true } }),
    call({ tool: 'manage_status', args: { action: 'add', name: 'QA' } }),
    call({ tool: 'manage_label', args: { action: 'add', name: 'bug' } }),
    call({ tool: 'manage_machine', args: { action: 'add', name: 'Mini' } }),
    call({ tool: 'message_delegate', args: { projectKey: 'OPA', message: 'hi' } }),
    call({ tool: 'get_state', args: { focus: 'board' } }),
    call({ tool: 'get_state', args: { focus: 'inbox' } }),
    call({ tool: 'show', args: { view: 'board' } }),
    call({ tool: 'show', args: { view: 'settings', section: 'agents' } }),
    call({ tool: 'manage_map', args: { action: 'link', name: 'Notes', taskKeys: ['SCP-1'] } }),
    call({ tool: 'manage_project', args: { action: 'update', skipReview: true } }),
    call({ tool: 'update_settings', args: { permissionMode: 'full' } }),
  ]) {
    assert.ok(toolRefusal(blocked, 'maps'), JSON.stringify(blocked))
  }
})

test('a Delegate for maps and skills reads, writes and shapes notes', () => {
  for (const allowed of [
    call({ tool: 'read_note', args: { mapName: 'skills', notePath: 'CLAUDE.md' } }),
    call({ tool: 'search_notes', args: { query: 'release' } }),
    call({ tool: 'check_map', args: {} }),
    call({ tool: 'manage_map', args: { action: 'write_note', name: 'Notes', notePath: 'a.md', noteContent: '# A' } }),
    call({ tool: 'manage_map', args: { action: 'edit_note', name: 'Notes', notePath: 'a.md', oldText: 'x', newText: '[[b]]' } }),
    call({ tool: 'manage_map', args: { action: 'delete_note', name: 'Notes', notePath: 'a.md' } }),
    call({ tool: 'get_state', args: { focus: 'maps' } }),
    call({ tool: 'show', args: { view: 'maps', mapName: 'Notes', notePath: 'a.md' } }),
    call({ tool: 'show', args: { view: 'settings', section: 'accounts' } }),
    call({ tool: 'manage_project', args: { action: 'update', name: 'Opal', folder: 'pick' } }),
    call({ tool: 'update_settings', args: { theme: 'dark', delegateEffort: 'low', effort: undefined } }),
    call({ tool: 'ask_user', args: { question: 'Which?', options: [{ label: 'A' }, { label: 'B' }] } }),
    call({ tool: 'show_snippet', args: { snippet: {} } }),
    call({ tool: 'run_command', args: { id: 'theme.toggle' } }),
  ]) {
    assert.equal(toolRefusal(allowed, 'maps'), undefined, JSON.stringify(allowed))
  }
})
