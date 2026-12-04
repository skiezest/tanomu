import { useScop } from '@/state/store'
import { SEEK_STEP_SECONDS } from './playback'
import { activePlayer } from './players'

export const VIDEO_PLAY_BINDING = 'space'
export const VIDEO_BACK_BINDING = 'left'
export const VIDEO_FORWARD_BINDING = 'right'
export const VIDEO_MUTE_BINDING = 'm'
export const VIDEO_LOOP_BINDING = 'l'
export const VIDEO_FULLSCREEN_BINDING = 'f'

interface VideoCommand {
  id: string
  title: string
  group: 'Video'
  binding: string
  when: () => boolean
  run: () => void
}

const playing = () => !!activePlayer()
const withPlayer = (fn: (player: NonNullable<ReturnType<typeof activePlayer>>) => void) => () => {
  const player = activePlayer()
  if (player) fn(player)
}

/**
 * A video's keyboard, as app commands so they are in the palette, the shortcuts
 * sheet and the menu bar and can be rebound. They only run while a video has the
 * keyboard (or fills the window), and come first in commands.ts so Space and
 * the arrows mean play and seek there.
 */
export const videoCommands: VideoCommand[] = [
  { id: 'video.play', title: 'Play or pause the video', group: 'Video', binding: VIDEO_PLAY_BINDING, when: playing, run: withPlayer((p) => p.togglePlay()) },
  { id: 'video.back', title: `Back ${SEEK_STEP_SECONDS} seconds`, group: 'Video', binding: VIDEO_BACK_BINDING, when: playing, run: withPlayer((p) => p.seekBy(-SEEK_STEP_SECONDS)) },
  { id: 'video.forward', title: `Forward ${SEEK_STEP_SECONDS} seconds`, group: 'Video', binding: VIDEO_FORWARD_BINDING, when: playing, run: withPlayer((p) => p.seekBy(SEEK_STEP_SECONDS)) },
  { id: 'video.mute', title: 'Mute or unmute the video', group: 'Video', binding: VIDEO_MUTE_BINDING, when: playing, run: withPlayer((p) => p.toggleMute()) },
  { id: 'video.loop', title: 'Loop the video', group: 'Video', binding: VIDEO_LOOP_BINDING, when: playing, run: withPlayer((p) => p.toggleLoop()) },
  { id: 'video.fullscreen', title: 'Video full screen', group: 'Video', binding: VIDEO_FULLSCREEN_BINDING, when: playing, run: withPlayer((p) => p.toggleFullscreen()) },
]

/** Whether a chord runs one of the commands above, as the user has bound them: the full-window viewer lets those through. */
export function isVideoChord(chord: string): boolean {
  const overrides = useScop.getState().settings.keybindings
  return videoCommands.some((c) => (overrides[c.id] === '' ? undefined : (overrides[c.id] ?? c.binding)) === chord)
}
