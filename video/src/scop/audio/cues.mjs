// Scop's sound map (references/sound.md): the music's shape from timing.ts, and each effect on the frame its picture
// event happens. Rendered with `npm run audio src/scop`.
import {BPM, CHECKS, DROP, END, FPS, FRAMES, PRESS, REVIEW_JUMP, SCENES, SEND, TICKETS, TYPED_UNTIL} from '../timing.ts';

export const MUSIC = {fps: FPS, bpm: BPM, frames: FRAMES, drop: DROP, end: END, key: 'F major', preset: 'calm'};

export const SFX = [
  // A soft key tick for the last line of the list typing, every 3 frames, then Enter.
  {name: 'letter', at: Array.from({length: Math.floor(TYPED_UNTIL / 3)}, (_, i) => i * 3 + 1), level: -44},
  // Enter: on the frame the message leaves the composer.
  {name: 'press', at: [SEND + 7], level: -36},
  // A ping as each ticket lands in the Delegate's reply.
  {name: 'ping', at: TICKETS, level: -38},
  {name: 'step', at: [SCENES.board[0], SCENES.stage[0], SCENES.review[0]], level: -40},
  {name: 'tap', sound: 'press', at: [PRESS], level: -34},
  // The approved card lands in Done.
  {name: 'done', sound: 'ping', at: [REVIEW_JUMP], level: -36},
  {name: 'thump', at: [END], level: -32},
  // The opening's list checked off on the end card, one tick a line.
  {name: 'tick', at: CHECKS, level: -38},
];
