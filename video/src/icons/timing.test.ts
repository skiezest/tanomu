import assert from 'node:assert/strict';
import {test} from 'node:test';
import {FPS, FRAMES, HOLD, LEAD, PLAY, PLAYS, STARTS, TAIL, playAt} from './timing';

test('the icons rest, then play three times a second apart', () => {
  assert.equal(PLAYS, 3);
  assert.equal(playAt(0), null);
  assert.equal(playAt(LEAD - 1), null);
  assert.deepEqual(playAt(LEAD), {play: 0, ms: 0});
  assert.deepEqual(playAt(LEAD + 30), {play: 0, ms: 500});
  // The hold after each play is exactly a second.
  assert.equal(playAt(LEAD + PLAY), null);
  assert.equal(playAt(LEAD + PLAY + HOLD - 1), null);
  assert.equal(STARTS[1] - (STARTS[0] + PLAY), FPS);
  assert.deepEqual(playAt(STARTS[2] + 1)?.play, 2);
});

test('a play covers the whole animation and the loop seam is a second too', () => {
  // 504 ms bounce + 240 ms for the latest stroke.
  assert.ok((PLAY / FPS) * 1000 >= 744);
  assert.equal(LEAD + TAIL, HOLD);
  assert.equal(FRAMES, STARTS[2] + PLAY + TAIL);
  assert.equal(playAt(FRAMES - 1), null);
});
