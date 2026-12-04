import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import {Blocks, Columns3, Graph, Info, Kanban, Keyboard, List, Network, SlidersHorizontal, UserRound} from '../../../src/renderer/src/ds/icons';
import '../../../src/renderer/src/ds/tokens.css';
import '../../../src/renderer/src/ds/icons.css';
import {FPS, FRAMES, playAt, SIZE} from './timing';

// Tanomu's animated icons, on black. The icons, their keyframes and their timing are the app's own (ds/icons.tsx,
// ds/icons.css, ds/tokens.css): a play is the app's CSS animation, paused at the video's time (CLOCK), so every frame
// is exactly what the app shows at that moment.

/** Every icon that plays, in three centred rows. */
const ROWS = [
  [Kanban, List, Columns3],
  [Graph, Network, Blocks, SlidersHorizontal],
  [Keyboard, UserRound, Info],
];
/** Icon size and the distance between neighbours' centres, in px of the 2000² frame. */
const ICON = 216;
const PITCH = 384;
/** The stroke the app gives a 16 px icon (1.5 px, ds/iconFit.ts), in proportion. */
const STROKE = (ICON * 1.5) / 16;

/**
 * Holds the app's icon animations at --t ms into a play: paused, and started that long ago, each stroke still waiting
 * its turn (--step × --icon-step). Setting the animations' currentTime from script didn't reach the rendered frame.
 */
const CLOCK = `
  [data-icon-play] .ds-icon--plays,
  [data-icon-play] .ds-icon__part[data-play] {
    animation-play-state: paused !important;
  }
  [data-icon-play] .ds-icon--plays { animation-delay: calc(var(--t) * -1ms) !important; }
  [data-icon-play] .ds-icon__part[data-play] {
    animation-delay: calc(var(--step) * var(--icon-step) - var(--t) * 1ms) !important;
  }
`;

const Showcase = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const now = playAt(frame, fps);

  return (
    <AbsoluteFill style={{background: '#000', alignItems: 'center', justifyContent: 'center'}}>
      <style>{CLOCK}</style>
      {/* A new element per play, so each play starts its animations afresh. */}
      <div
        key={now ? `play-${now.play}` : 'rest'}
        data-icon-play={now ? '' : undefined}
        style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: PITCH - ICON, color: 'var(--fg-primary)', ['--t' as string]: now?.ms ?? 0}}
      >
        {ROWS.map((row, r) => (
          <div key={r} style={{display: 'flex', gap: PITCH - ICON}}>
            {row.map(Icon => (
              <Icon key={Icon.displayName} size={ICON} strokeWidth={STROKE} style={{display: 'block'}} />
            ))}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

export const ICONS = {
  id: 'icons',
  component: Showcase,
  width: SIZE,
  height: SIZE,
  fps: FPS,
  durationInFrames: FRAMES,
};
