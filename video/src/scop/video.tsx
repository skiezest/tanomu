import {AbsoluteFill, Freeze, Img, OffthreadVideo, Sequence, staticFile, useCurrentFrame} from 'remotion';
import {useThemeFonts} from '../kit/fonts';
import {bezier, Caption, LINEAR, Push, ramp} from '../kit/motion';
import {Pointer, pointerAt, pressAt} from '../kit/pointer';
import {Soundtrack} from '../kit/soundtrack';
import {resolve, stack, type VideoTheme} from '../kit/theme';
import {SFX} from './audio/cues.mjs';
import {clampView, type Key, viewAt} from './camera';
import clips from './clips';
import themeJson from './theme.json';
import {CAPTIONS, CHECKS, CLIP_START, DIP, SKIP_AT, SKIP_TO, END, END_LINES, END_NAME, FPS, FRAMES, LIST_IN, PRESS, REVIEW_JUMP, SCENES, SEND, TICKETS, XFADE} from './timing';

// Scop's launch film: the real app, recorded from its browser build (scripts/record.mjs), shot through a window with a
// working camera, one caption per beat, and an end card with the app's own icon. Dark, Inter, monochrome: Scop's own
// tokens (src/renderer/src/ds/tokens.css).

export const THEME: VideoTheme = resolve(themeJson as Parameters<typeof resolve>[0]);
const {w: W, h: H} = THEME.frame;
const settle = bezier(THEME.motion.ease.settle);

/** The window the footage plays in: under the caption, bleeding off the bottom edge. */
const WIN = {x: 40, y: 168, w: W - 80, h: H - 168};
const CAPTION_AT = {x: 44, y: 60};

type ClipName = 'delegate' | 'board' | 'stage' | 'review';

/** Where the camera looks in each clip (clip CSS pixels) and how close, keyed on the film's frames. */
const CAMERA: Record<ClipName, Key[]> = {
  // In close on the composer as the last line types; follows the message up as it sends; pulls back as the tickets
  // land beside the board's Working column, which fills with their cards.
  delegate: [
    {f: SKIP_AT, cx: 640, cy: 262, s: 2.3},
    {f: TICKETS[1], cx: 600, cy: 320, s: 1.86},
    {f: TICKETS[3] + 20, cx: 430, cy: 330, s: 1.56},
    {f: SCENES.delegate[1] + XFADE, cx: 420, cy: 324, s: 1.47},
  ],
  // The whole board first, then in on Working and Simulator QA as cards move across by themselves.
  board: [
    {f: SCENES.board[0], cx: 590, cy: 350, s: 1.32},
    {f: SCENES.board[0] + 40, cx: 560, cy: 340, s: 1.4},
    {f: SCENES.board[1] - 30, cx: 420, cy: 300, s: 1.72},
    {f: SCENES.board[1] + XFADE, cx: 410, cy: 290, s: 1.88},
  ],
  // The task the Delegate filed, then in on its Stage (Browser, Simulator, Mac tabs and the page), where the agent's
  // pointer drives the page; on, slowly, toward the pointer.
  stage: [
    {f: SCENES.stage[0], cx: 560, cy: 300, s: 1.56},
    {f: SCENES.stage[0] + 16, cx: 600, cy: 310, s: 1.62},
    {f: SCENES.stage[0] + 74, cx: 876, cy: 314, s: 2.1},
    {f: SCENES.stage[1] + XFADE, cx: 910, cy: 340, s: 2.42},
  ],
  // The agent's write-up, then across to Approve as the pointer comes in.
  review: [
    {f: REVIEW_JUMP, cx: 773, cy: 300, s: 1.56},
    {f: END + XFADE, cx: 800, cy: 290, s: 1.68},
  ],
};
/** Before the footage jumps (the Delegate's skip, the review's click), the camera has its own keys and cuts with it. */
const BEFORE: Partial<Record<ClipName, {until: number; keys: Key[]}>> = {
  // In close on the composer as the last line types and sends.
  delegate: {until: SKIP_AT, keys: [
    {f: 0, cx: 660, cy: 583, s: 3.45},
    {f: SEND - 4, cx: 656, cy: 572, s: 3.25},
    {f: SKIP_AT + 4, cx: 654, cy: 540, s: 3.1},
  ]},
  // The agent's write-up, then on toward Approve as the pointer comes in.
  review: {until: REVIEW_JUMP, keys: [
    {f: SCENES.review[0], cx: 430, cy: 220, s: 1.82},
    {f: SCENES.review[0] + 28, cx: 480, cy: 260, s: 1.62},
    {f: PRESS - 4, cx: 733, cy: 379, s: 1.42},
    {f: REVIEW_JUMP + 6, cx: 739, cy: 383, s: 1.44},
  ]},
};

/** The Delegate's composer sits at the clip's bottom right: the opening close-up runs past those edges onto the
 * app's ground (the same colour as the film's), so the composer can sit in the middle of the frame. */
const OVER: Partial<Record<ClipName, {x: number; y: number}>> = {delegate: {x: 40, y: 90}};
const keysFor = (name: ClipName, f: number) => { const b = BEFORE[name]; return b && f < b.until ? b.keys : CAMERA[name]; };
const viewFor = (name: ClipName, f: number) => clampView(viewAt(keysFor(name, f), f), WIN, clips[name], OVER[name]);
/** A point in a clip, in the frame's pixels, under the camera at f. */
const toScreen = (name: ClipName, f: number, x: number, y: number) => {
  const v = viewFor(name, f);
  return {x: WIN.x + WIN.w / 2 + (x - v.cx) * v.s, y: WIN.y + WIN.h / 2 + (y - v.cy) * v.s};
};

/** One clip in the window, from its scene's start, fading in over XFADE frames on top of the one before. */
function Footage({name, from, to, fadeIn, hold, start = CLIP_START[name]}: {name: ClipName; from: number; to: number; fadeIn: boolean; hold?: number; start?: number}) {
  return (
    <Sequence name={name} from={from} durationInFrames={to - from} premountFor={30}>
      <Shot name={name} from={from} fadeIn={fadeIn} hold={hold} start={start}/>
    </Sequence>
  );
}

function Shot({name, from, fadeIn, hold, start}: {name: ClipName; from: number; fadeIn: boolean; hold?: number; start: number}) {
  const local = useCurrentFrame();
  const f = local + from;
  const v = viewFor(name, f);
  const clip = clips[name];
  const video = <OffthreadVideo src={staticFile(`scop/${name}.mp4`)} muted trimBefore={Math.round(start * FPS)}
    style={{width: clip.w, height: clip.h, display: 'block'}}/>;
  return (
    <div style={{position: 'absolute', left: WIN.x, top: WIN.y, width: WIN.w, height: WIN.h, overflow: 'hidden',
      // Never quite 1: Chrome draws a layer at full opacity on another path, and the switch stepped the frame.
      opacity: fadeIn ? ramp(f, [from, from + XFADE], [0, 0.999], LINEAR) : 1}}>
      <div style={{position: 'absolute', left: 0, top: 0, width: clip.w, height: clip.h, transformOrigin: '0 0',
        transform: `translate(${WIN.w / 2 - v.cx * v.s}px, ${WIN.h / 2 - v.cy * v.s}px) scale(${v.s}) rotate(0.02deg)`}}>
        {hold === undefined ? video : <Freeze frame={hold} active={(fr: number) => fr >= hold}>{video}</Freeze>}
      </div>
    </div>
  );
}

/** The window's edge: a hairline, over every clip, so the cross-fades happen inside one window. */
function Frame() {
  const t = THEME;
  return <div style={{position: 'absolute', left: WIN.x, top: WIN.y, width: WIN.w, height: WIN.h + 40, borderRadius: t.shape.radius.panel,
    border: `${t.shape.hairline}px solid ${t.color.hair}`, boxShadow: `0 0 0 ${WIN.x}px ${t.color.paper}`, pointerEvents: 'none'}}/>;
}

/** The Stage's white page dips to the film's ground before the cut to the dark review, so the cut doesn't flash. */
function StageOut({frame}: {frame: number}) {
  const at = SCENES.review[0];
  if (frame < at - DIP || frame >= at) return null;
  return <div style={{position: 'absolute', left: WIN.x, top: WIN.y, width: WIN.w, height: WIN.h, background: THEME.color.paper,
    opacity: ramp(frame, [at - DIP, at - 1], [0, 1], LINEAR)}}/>;
}

/** Approve goes down under the pointer's press: the button's own pressed shade, on the frozen footage. */
function ApprovePress({frame}: {frame: number}) {
  if (frame < PRESS - 4 || frame >= REVIEW_JUMP) return null;
  const box = clips.approveBox;
  const a = toScreen('review', frame, box.x, box.y), b = toScreen('review', frame, box.x + box.width, box.y + box.height);
  const k = ramp(frame, [PRESS - 1, PRESS + 1], [0, 1], LINEAR);
  return <div style={{position: 'absolute', left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y, borderRadius: THEME.shape.radius.control,
    background: THEME.color.paper, opacity: 0.22 * k}}/>;
}

/** A pointer comes in and presses Approve; the footage's own click lands on the same frame. */
function ReviewPointer({frame}: {frame: number}) {
  if (frame < SCENES.review[0] || frame >= REVIEW_JUMP + 12) return null;
  const box = clips.approveBox;
  const tx = box.x + box.width * 0.16, ty = box.y + box.height * 0.55;
  const p = pointerAt(frame, [
    {x: tx - 420, y: ty - 300, at: PRESS - 72},
    {x: tx, y: ty, at: PRESS - 12},
    {x: tx, y: ty, at: PRESS + 40},
  ], 50);
  // Once the app has answered, the pointer stays where it pressed, on the screen, and fades.
  const s = toScreen('review', Math.min(frame, REVIEW_JUMP - 1), p.x, p.y);
  const opacity = ramp(frame, [PRESS - 72, PRESS - 58], [0, 1], LINEAR) * (1 - ramp(frame, [REVIEW_JUMP, REVIEW_JUMP + 10], [0, 1], LINEAR));
  return <Pointer theme={THEME} x={s.x} y={s.y} press={pressAt(frame, PRESS)} opacity={opacity} dark/>;
}

/** The list pasted in the opening. */
const LIST = ['Fix the crash when a timer ends', 'Add search to the grocery list', 'Speed up cold launch', 'Support Dynamic Type in recipes'];

/** One line of the opening's list, back on the end card, checked off on its beat in Scop's green. */
function ListLine({text, i, frame}: {text: string; i: number; frame: number}) {
  const t = THEME;
  const at = LIST_IN + i * 5;
  const p = ramp(frame, [at, at + 24], [0, 1], settle);
  const k = ramp(frame, [CHECKS[i], CHECKS[i] + 10], [0, 1], settle);
  const size = 30;
  return (
    <div style={{display: 'flex', alignItems: 'center', gap: 20, height: 58, whiteSpace: 'nowrap', opacity: ramp(frame, [at, at + 8], [0, 1], LINEAR),
      transform: `translateY(${(1 - p) * 24}px)`}}>
      <svg width={size} height={size} viewBox="0 0 30 30" style={{flex: 'none'}}>
        <circle cx={15} cy={15} r={13} fill="none" stroke={t.color.muted} strokeWidth={2}/>
        <circle cx={15} cy={15} r={13 * k} fill={t.color.accent}/>
        <path d="M9.5 15.5 L13.5 19.5 L21 11.5" fill="none" stroke={t.color.onAccent} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"
          strokeDasharray={20} strokeDashoffset={(20 * (1 - ramp(frame, [CHECKS[i] + 3, CHECKS[i] + 13], [0, 1], settle))).toFixed(2)}/>
      </svg>
      <span style={{fontFamily: stack(t.font.text), fontWeight: 500, fontSize: 34, letterSpacing: '-0.01em',
        color: k > 0 ? `color-mix(in oklab, ${t.color.muted} ${((1 - k) * 100).toFixed(1)}%, ${t.color.ink})` : t.color.muted}}>{text}</span>
    </div>
  );
}

/** The end card's camera: in from further back as it arrives, then on, slowly, to the last frame. */
const END_PUSH: Key[] = [{f: END, cx: 0, cy: 0, s: 0.94}, {f: END + 80, cx: 0, cy: 0, s: 0.996}, {f: FRAMES, cx: 0, cy: 0, s: 1.014}];

function EndCard({frame}: {frame: number}) {
  const t = THEME;
  if (frame < END) return null;
  const icon = ramp(frame, [END - 1, END + 26], [0.35, 1], settle);
  const name = ramp(frame, [END_NAME, END_NAME + 30], [0, 1], settle);
  // The whole card drifts in slowly the whole time it's up: never a still end card.
  const push = viewAt(END_PUSH, frame).s;
  const left = 350, top = 178;
  return (
    <AbsoluteFill style={{background: t.color.paper}}>
      <Push scale={push} max={1.014} origin={[W / 2, H / 2]} style={{left: 0, top: 0}}>
        <div style={{position: 'absolute', left, top, display: 'flex', alignItems: 'center', gap: 26}}>
          <Img src={staticFile('scop/icon.png')} style={{width: 220, height: 220, margin: -22, opacity: icon,
            transform: `translateY(${(1 - icon) * 40}px) scale(${0.9 + 0.1 * icon})`}}/>
          <div style={{fontFamily: stack(t.font.display), fontWeight: 650, fontSize: 190, letterSpacing: '-0.04em', lineHeight: 1, color: t.color.ink,
            opacity: ramp(frame, [END_NAME, END_NAME + 10], [0, 1], LINEAR), transform: `translateY(${(1 - name) * 60}px)`}}>Scop</div>
        </div>
        <Caption theme={t} text="Hand off the list" from={END_LINES[0]} to={FRAMES + 60} frame={frame} x={left} y={top + 250} style={{fontSize: 76}}/>
        <Caption theme={t} text="Approve the work" from={END_LINES[1]} to={FRAMES + 60} frame={frame} x={left} y={top + 342} style={{fontSize: 76}} color={t.color.muted}/>
        <div style={{position: 'absolute', left, top: top + 474, width: W - left}}>
          {LIST.map((line, i) => <ListLine key={line} text={line} i={i} frame={frame}/>)}
        </div>
      </Push>
    </AbsoluteFill>
  );
}

export const Scop = () => {
  useThemeFonts(THEME);
  const frame = useCurrentFrame();
  const t = THEME;
  return (
    <AbsoluteFill style={{background: t.color.paper}}>
      <style>{'*{transition:none!important;animation:none!important}'}</style>
      {/* Hard cuts on the beat between clips: a dissolve laid two framings of the app over each other. */}
      <Footage name="delegate" from={0} to={SKIP_AT} fadeIn={false}/>
      <Footage name="delegate" from={SKIP_AT} to={SCENES.delegate[1]} fadeIn={false} start={SKIP_TO}/>
      <Footage name="board" from={SCENES.board[0]} to={SCENES.board[1]} fadeIn={false}/>
      <Footage name="stage" from={SCENES.stage[0]} to={SCENES.stage[1]} fadeIn={false}/>
      <Footage name="review" from={SCENES.review[0]} to={END} fadeIn={false}/>
      <StageOut frame={frame}/>
      <Frame/>
      <ApprovePress frame={frame}/>
      <ReviewPointer frame={frame}/>
      {CAPTIONS.map(c => <Caption key={c.text} theme={t} {...c} frame={frame} x={CAPTION_AT.x} y={CAPTION_AT.y}/>)}
      <EndCard frame={frame}/>
      <Soundtrack name="scop" sfx={SFX}/>
    </AbsoluteFill>
  );
};

export const SCOP = {id: 'scop', component: Scop, durationInFrames: FRAMES, fps: THEME.frame.fps, width: W, height: H};
