import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPeerAsk, taskAnswer, taskKeyIn } from './demoPeers'

const projects = [
  { id: 'k', key: 'KTL', name: 'Kettle iOS' },
  { id: 'w', key: 'WEB', name: 'Kettle Web' },
]

test('the demo Delegate sees which other Delegate a message asks to talk to', () => {
  assert.deepEqual(readPeerAsk('Ask the Kettle Web Delegate what WEB-14 changed', projects, 'k'), { projectKey: 'WEB', message: 'What WEB-14 changed?' })
  // By key too, in any case.
  assert.deepEqual(readPeerAsk('tell the web delegate: fix the pricing table', projects, 'k'), { projectKey: 'WEB', message: 'Fix the pricing table' })
  // Not its own, and not without a Delegate named.
  assert.equal(readPeerAsk('Ask the Kettle iOS Delegate about KTL-3', projects, 'k'), undefined)
  assert.equal(readPeerAsk('Ask Kettle Web about WEB-14', projects, 'k'), undefined)
})

test('the demo answers about a task from its state', () => {
  assert.equal(taskKeyIn('What did WEB-14 change?'), 'WEB-14')
  assert.equal(
    taskAnswer('- WEB-14 "New hero" · Review · Design\nDescription:\nx\nLatest messages:\n  - User: go\n  - Agent: Swapped the hero for three screenshots.'),
    'WEB-14 "New hero", Review, Design. Its agent’s last word: “Swapped the hero for three screenshots.”',
  )
})
