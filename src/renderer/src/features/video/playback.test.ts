import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatTime, loopsByDefault, nudgeVolume, posterSource, seekTarget, spokenTime, timeAt } from './playback'

test('the time reads like QuickTime', () => {
  assert.equal(formatTime(0), '0:00')
  assert.equal(formatTime(7.9), '0:07')
  assert.equal(formatTime(64), '1:04')
  assert.equal(formatTime(3729), '1:02:09')
  assert.equal(formatTime(Number.NaN), '0:00', 'before the metadata loads')
  assert.equal(formatTime(Number.POSITIVE_INFINITY), '0:00', 'a stream with no end yet')
})

test('VoiceOver hears the time in words', () => {
  assert.equal(spokenTime(0), '0 seconds')
  assert.equal(spokenTime(1), '1 second')
  assert.equal(spokenTime(64), '1 minute 4 seconds')
  assert.equal(spokenTime(120), '2 minutes')
  assert.equal(spokenTime(3601), '1 hour 1 second')
})

test('a seek stays inside the clip', () => {
  assert.equal(seekTarget(10, 5, 14.25), 14.25)
  assert.equal(seekTarget(3, -5, 14.25), 0)
  assert.equal(seekTarget(3, 5, 14.25), 8)
  assert.equal(seekTarget(3, 5, Number.NaN), 8, 'no duration yet')
})

test('the scrubber maps a point to a time', () => {
  assert.equal(timeAt(50, 200, 20), 5)
  assert.equal(timeAt(-10, 200, 20), 0)
  assert.equal(timeAt(400, 200, 20), 20)
  assert.equal(timeAt(50, 0, 20), 0)
  assert.equal(timeAt(50, 200, Number.NaN), 0)
})

test('short clips loop, long ones play once', () => {
  assert.equal(loopsByDefault(14.25), true, 'the SCP-73 launch video')
  assert.equal(loopsByDefault(30), true)
  assert.equal(loopsByDefault(95), false)
  assert.equal(loopsByDefault(Number.NaN), false)
  assert.equal(loopsByDefault(Number.POSITIVE_INFINITY), false)
})

test('volume moves in steps and stays between silent and full', () => {
  assert.equal(nudgeVolume(0.5, 0.1), 0.6)
  assert.equal(nudgeVolume(0.95, 0.1), 1)
  assert.equal(nudgeVolume(0.05, -0.1), 0)
})

test('the source starts a hair in, so a poster frame paints', () => {
  assert.equal(posterSource('scop-file://attachments/p/abc-launch.mp4'), 'scop-file://attachments/p/abc-launch.mp4#t=0.001')
  assert.equal(posterSource('blob:http://localhost/1'), 'blob:http://localhost/1#t=0.001')
  assert.equal(posterSource('clip.mp4#t=3'), 'clip.mp4#t=3', 'an existing fragment wins')
  assert.equal(posterSource(''), '')
})
