import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { MAPS_TOOLS } from '@shared/delegate-tools'
import { registerDelegateTools } from './mcp-tools'

interface Registered {
  description: string
  inputSchema: Record<string, z.ZodType>
}

/** The tools the Delegate is offered in a scope, by name, as Claude Code would list them. */
function toolsFor(scope: 'board' | 'maps'): Map<string, Registered> {
  const tools = new Map<string, Registered>()
  const server = { registerTool: (name: string, config: Registered) => tools.set(name, config) } as unknown as McpServer
  registerDelegateTools(server, async () => ({ content: [] }), scope)
  return tools
}

test('with the board, the Delegate files and runs tasks', () => {
  const tools = toolsFor('board')
  for (const name of ['scop_create_task', 'scop_update_task', 'scop_task_action', 'scop_import_sessions', 'scop_follow_tasks', 'scop_message_delegate', 'scop_read_note', 'scop_check_map']) assert.ok(tools.has(name), name)
})

test('without the board, the Delegate gets only its tools for mind maps and skills', () => {
  const tools = toolsFor('maps')
  assert.deepEqual([...tools.keys()].sort(), MAPS_TOOLS.map((tool) => `scop_${tool}`).sort())
})

test('nothing offered without the board files, routes or runs tasks, or says ticket', () => {
  for (const [name, { description, inputSchema }] of toolsFor('maps')) {
    if (name === 'scop_show_snippet') continue // its shapes are shared with the board and describe UI, not work
    const text = `${description} ${JSON.stringify(z.toJSONSchema(z.object(inputSchema)))}`
    assert.doesNotMatch(text, /ticket|taskKey|scop_create_task|board/i, name)
  }
})

test('without the board, maps can be written, edited and pruned but not linked to tasks', () => {
  const action = toolsFor('maps').get('scop_manage_map')!.inputSchema.action
  assert.equal(action.safeParse('edit_note').success, true)
  assert.equal(action.safeParse('delete_note').success, true)
  assert.equal(action.safeParse('link').success, false)
  const show = toolsFor('maps').get('scop_show')!.inputSchema
  assert.equal(show.view.safeParse('board').success, false)
  assert.equal(show.section.safeParse('agents').success, false)
  assert.equal(show.section.safeParse('accounts').success, true)
})
