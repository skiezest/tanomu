import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentRunRequest } from '@shared/bridge'
import type { Task } from '@shared/types'
import { connectorKey, connectorNames, mergeFollowUp, restartEvent, restartPrompt } from './session-restart'

test('a run’s connector set compares the same whatever the order', () => {
  assert.equal(connectorKey({ servers: ['linear', 'figma'], claudeAi: ['Slack'] }), connectorKey({ servers: ['figma', 'linear'], claudeAi: ['Slack'] }))
  assert.notEqual(connectorKey({ servers: ['linear'], claudeAi: [] }), connectorKey({ servers: ['linear'], claudeAi: ['Notion'] }))
  // A server and a claude.ai connector with the same name are not the same connector.
  assert.notEqual(connectorKey({ servers: ['Slack'], claudeAi: [] }), connectorKey({ servers: [], claudeAi: ['Slack'] }))
})

test('connector names tell claude.ai ones apart', () => {
  assert.deepEqual(connectorNames({ servers: ['linear'], claudeAi: ['Slack', 'Notion'] }), ['linear', 'Slack (claude.ai)', 'Notion (claude.ai)'])
})

test('the thread and the resumed agent read the reason as a phrase after "to"', () => {
  assert.equal(restartEvent('Load the Slack and Notion connectors.'), 'Restarted the agent’s session to load the Slack and Notion connectors.')
  assert.equal(restartEvent('to load Figma'), 'Restarted the agent’s session to load Figma.')
  assert.equal(restartEvent(undefined), 'Restarted the agent’s session to load the connectors changed since it started.')
  assert.equal(restartEvent('Notion connector'), 'Restarted the agent’s session to Notion connector.')
  const prompt = restartPrompt('load Slack', ['linear', 'Slack (claude.ai)'])
  assert.match(prompt, /as you asked, to load Slack\./)
  assert.match(prompt, /connectors: linear, Slack \(claude\.ai\)\./)
  assert.match(restartPrompt(undefined, []), /connectors for this project changed.*no connectors from the user/s)
})

test('two messages written before the restart reach the new run together', () => {
  const request = (prompt: string, names: string[]): AgentRunRequest => ({ task: {} as Task, prompt, context: [], attachments: names.map((name) => ({ id: name, name, kind: 'file', url: name }) as never) })
  const first = request('first', ['a.png'])
  assert.equal(mergeFollowUp(undefined, first), first)
  const merged = mergeFollowUp(first, request('second', ['b.png']))
  assert.equal(merged.prompt, 'first\n\nsecond')
  assert.deepEqual(merged.attachments?.map((a) => a.name), ['a.png', 'b.png'])
})
