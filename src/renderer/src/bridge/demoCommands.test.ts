import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readCommands, runningKeys } from './demoCommands'

test('reads several commands in one message', () => {
  assert.deepEqual(readCommands('Switch to light mode and set the folder for Mobile app to ~/Developer/mobile'), [
    { call: { tool: 'update_settings', args: { theme: 'light' } } },
    { call: { tool: 'manage_project', args: { action: 'update', projectKey: 'Mobile app', folder: '~/Developer/mobile' } } },
  ])
})

test('a folder without a path opens the picker', () => {
  assert.deepEqual(readCommands('set the folder for Mobile app'), [{ call: { tool: 'manage_project', args: { action: 'update', projectKey: 'Mobile app', folder: 'pick' } } }])
})

test('stop everything on a topic', () => {
  assert.deepEqual(readCommands('stop everything on the paywall'), [{ stopMatching: 'paywall' }])
})

test('questions about what waits on you read the inbox', () => {
  assert.deepEqual(readCommands('what’s blocked?'), [{ call: { tool: 'get_state', args: { focus: 'inbox' } } }])
})

test('work is not a command', () => {
  assert.equal(readCommands('Fix the onboarding crash and add a widget'), undefined)
  assert.equal(readCommands('Switch to dark mode and fix the crash'), undefined, 'mixed messages are left to intake')
})

test('finds running agents in a listing', () => {
  const listing = ['- SCP-3 "Paywall copy" · Working · agent running: Editing', '- SCP-4 "Paywall tests" · Inbox', '- SCP-5 "Paywall A/B" · Working · agent queued'].join('\n')
  assert.deepEqual(runningKeys(listing), ['SCP-3', 'SCP-5'])
})
