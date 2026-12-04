// Every frame of the Scop launch film as a beat (references/story.md, "Script"). The music (audio/cues.mjs) reads the
// same anchors, so a re-timing is one constant here. Ranges are [from, to): from inclusive, to exclusive.
//
// Clip times are seconds into the footage in public/scop/*.mp4, recorded from the real app by scripts/record.mjs;
// their marks come from src/scop/clips.ts.
import clips from './clips.ts';

export const FPS = 60;
export const BPM = 80;
export const BEAT = (FPS * 60) / BPM; // 45 frames
export const b = (beats: number) => Math.round(beats * BEAT);

export const FRAMES = b(19);
/** The beat comes in as the first tickets land: the story's turn. */
export const DROP = b(3);
/** The end card lands here, on the tonic. */
export const END = b(16);

export const SCENES = {
  delegate: [0, b(6)],
  board: [b(6), b(10)],
  stage: [b(10), b(13)],
  review: [b(13), END],
  end: [END, FRAMES],
} as const;
export type SceneName = keyof typeof SCENES;

/** The Stage's page dips to the ground over this many frames before the cut to the review. */
export const DIP = 9;
/** Frames each scene's last camera key sits past its cut, so the camera is still easing, not stopped, at the cut. */
export const XFADE = 10;

/** Where each scene's footage starts, in clip seconds. */
export const CLIP_START: Record<Exclude<SceneName, 'end'>, number> = {
  // Typing is under way on frame 0: the last line of the list types, then the message sends
  delegate: 0.6,
  // The new cards finish their first pass and glide on to Simulator QA by themselves
  board: 2.6,
  // The agent's pointer clicks the toggle with its arc, then scrolls and saves
  stage: 1.05,
  // So that Approve is pressed on PRESS
  review: 0,
};

/** The message sends: Enter in the real composer. */
export const SEND = Math.round((clips.delegate.marks.send - CLIP_START.delegate) * FPS);
/** The Delegate's footage jumps ahead once, just after the message leaves the composer, past its "Thinking", to the
 * sent message with the first ticket being made: at this frame it goes on from SKIP_TO (clip seconds). The camera
 * cuts with it. Planned, so it's in STEPS. */
export const SKIP_AT = SEND + 10;
export const SKIP_TO = 3.07;
/** The frame a moment of the Delegate's footage shows on (clip seconds). */
export const delegateFrame = (clipSec: number) =>
  clipSec < SKIP_TO ? Math.round((clipSec - CLIP_START.delegate) * FPS) : SKIP_AT + Math.round((clipSec - SKIP_TO) * FPS);
/** The pointer presses Approve, on the beat; the clip is timed so the app takes the click here. */
export const PRESS = b(15);
CLIP_START.review = clips.review.marks.approve - (PRESS - SCENES.review[0]) / FPS;
/** The app answers the click: back on the board, the approved card now heads Done. Clip frame 128 of the review
 * footage, read off it; the camera cuts with it. */
export const REVIEW_JUMP = SCENES.review[0] + 128 - Math.round(CLIP_START.review * FPS);

/** Captions, one per beat of the story, plain words (references/story.md, "Captions"). */
// Each one leaves before the next arrives in the same place: its words take 12 frames and a little more to go.
export const CAPTIONS = [
  {text: 'Paste in your whole list', from: -16, to: DROP - 17},
  {text: 'Each line gets its own agent', from: DROP - 1, to: SCENES.board[0] - 30},
  {text: 'They work the board on their own', from: SCENES.board[0] + 4, to: SCENES.stage[0] - 30},
  {text: 'They test it like you would', from: SCENES.stage[0] + 4, to: SCENES.review[0] - 30},
  {text: 'You review and approve', from: SCENES.review[0] + 4, to: END - 30},
];

/** Each ticket's row lands in the Delegate's reply, read off the footage (clip frames at 60 fps). */
export const TICKETS = [220, 251, 267, 291].map(raw => delegateFrame(raw / 60));
/** The last line of the list types on screen until here (clip seconds 0.295 to 1.86). */
export const TYPED_UNTIL = delegateFrame(1.86);

/** The end card: the icon and the name land with the cut, then the two lines, a beat apart. */
export const END_NAME = END;
export const END_LINES = [END + b(0.6), END + b(1.1)];
/** The opening's list comes back under the name, then each line is checked off, a third of a beat apart. */
export const LIST_IN = END + 14;
export const CHECKS = [0, 1, 2, 3].map(i => END + b(1.2) + i * 15);

/** Hard cuts on purpose, for the jump and energy checks: the clips cut on the beat; the end card fades in. */
export const CUTS = [SCENES.board[0], SCENES.stage[0], SCENES.review[0], END];
/** One-frame steps that are the app's own: in the Delegate, the "Creating" line and each ticket's row appear at
 * once (clip seconds, read off the footage with frame-jumps.mjs); on the Stage, the page answers the agent's click. */
export const STEPS: number[] = [
  SKIP_AT,
  ...[203, 220, 234, 251].map(raw => delegateFrame(raw / 60)),
  // On the board, a column reflows as a card moves on, and a status line swaps, each in one frame.
  ...[161, 179, 208].map(raw => SCENES.board[0] + Math.round((raw / 60 - CLIP_START.board) * FPS)),
  SCENES.stage[0] + Math.round((168 / 60 - CLIP_START.stage) * FPS),
  REVIEW_JUMP,
];

export const STILLS = [10, SKIP_AT + 8, b(4.5), b(8), b(11.5), b(14.5), PRESS + 2, END + b(1.5), FRAMES - 10];
export const THUMBNAIL = b(4.5);
