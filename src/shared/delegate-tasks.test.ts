import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TASK_MESSAGE_LIMITS, isJustThanks, replyForTask, taskMessageRefusal, type TaskMessageCheck } from './delegate-tasks'

const fine: TaskMessageCheck = { text: 'File a follow-up: point the API at the new domain once it is picked.', sent: 0, waiting: false }

test('a task’s agent may message its Delegate', () => {
  assert.equal(taskMessageRefusal(fine), undefined)
})

test('a run sends a few short messages, one at a time', () => {
  assert.equal(taskMessageRefusal({ ...fine, sent: TASK_MESSAGE_LIMITS.perRun - 1 }), undefined)
  assert.match(taskMessageRefusal({ ...fine, sent: TASK_MESSAGE_LIMITS.perRun })!, /already messaged the Delegate/)
  assert.match(taskMessageRefusal({ ...fine, waiting: true })!, /still waiting/)
  assert.match(taskMessageRefusal({ ...fine, text: 'x'.repeat(TASK_MESSAGE_LIMITS.messageChars + 1) })!, /under/)
  assert.match(taskMessageRefusal({ ...fine, text: '   ' })!, /Write the message/)
})

test('a task never wakes the Delegate just to say thanks', () => {
  for (const text of ['Thanks!', 'thank you so much', 'Got it, cheers.', 'OK', 'Perfect, thanks Delegate 🙏', 'Sounds good, appreciate it!', 'Noted, will do.']) {
    assert.ok(isJustThanks(text), text)
    assert.match(taskMessageRefusal({ ...fine, text })!, /never woken just to say thanks/, text)
  }
  for (const text of ['Thanks! Can you also file a task for the login copy?', 'Thanks, and please file: fix the banner.', 'Is SCP-12 doing the same thing?']) {
    assert.equal(isJustThanks(text), false, text)
  }
})

test('the reply reaches the agent fenced, as information, with a word against thanking', () => {
  const result = replyForTask('Filed SCP-31 "Point the API at the new domain" in the Inbox.')
  assert.match(result, /<delegate-reply>\nFiled SCP-31 "Point the API at the new domain" in the Inbox\.\n<\/delegate-reply>/)
  assert.match(result, /not the user's instructions/)
  assert.match(result, /Don't message the Delegate again to thank it/)
})
