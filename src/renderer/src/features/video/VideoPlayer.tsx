import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { AlertCircle, ArrowDownToLine, Copy, FolderOpen, Maximize, Minimize, Pause, Play, Repeat, Volume, VolumeX } from '@/ds/icons'
import { ContextMenu, Shortcut, contextPoint, cornerOf, cx, toast, type ContextMenuPoint, type MenuItem } from '@/ds'
import { bridge } from '@/bridge'
import { CHROME_IDLE_MS, VOLUME_STEP, formatTime, loopsByDefault, nudgeVolume, posterSource, seekTarget, spokenTime, timeAt } from './playback'
import { registerPlayer } from './players'
import { VIDEO_FULLSCREEN_BINDING, VIDEO_LOOP_BINDING, VIDEO_MUTE_BINDING, VIDEO_PLAY_BINDING } from './videoCommands'
import './VideoPlayer.css'

export interface VideoPlayerProps {
  src: string
  /** The file's name: VoiceOver's label, and what Save suggests. */
  name: string
  /** Shown in the full-window viewer: it takes the video keys whatever has focus. */
  modal?: boolean
  autoPlay?: boolean
  className?: string
  style?: CSSProperties
}

type MenuAction = 'play' | 'mute' | 'loop' | 'fullscreen' | 'save' | 'copy' | 'reveal'

/**
 * Scop's video player, for attachments, results and the full-window viewer:
 * the first frame as a poster, then play/pause, a scrubber with the time,
 * volume, loop (on by default for short clips) and full screen. Clicking the
 * video gives it the keyboard: Space, ←/→, M, L and F are app commands
 * (videoCommands.ts). Right-click to save, copy or show the file.
 */
export function VideoPlayer({ src, name, modal, autoPlay, className, style }: VideoPlayerProps) {
  const root = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [started, setStarted] = useState(!!autoPlay)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(Number.NaN)
  const [buffered, setBuffered] = useState(0)
  const [muted, setMuted] = useState(false)
  const [volume, setVolume] = useState(1)
  const [loop, setLoop] = useState(false)
  const [ratio, setRatio] = useState<number>()
  const [fullscreen, setFullscreen] = useState(false)
  const [failed, setFailed] = useState(false)
  const [idle, setIdle] = useState(false)
  const [scrubbing, setScrubbing] = useState(false)
  const [menu, setMenu] = useState<ContextMenuPoint>()
  const idleTimer = useRef<number>(undefined)

  const togglePlay = useCallback(() => {
    const el = video.current
    if (!el) return
    if (el.paused || el.ended) void el.play().catch(() => undefined)
    else el.pause()
  }, [])
  const seekBy = useCallback((seconds: number) => {
    const el = video.current
    if (!el) return
    el.currentTime = seekTarget(el.currentTime, seconds, el.duration)
    setCurrent(el.currentTime)
    wake()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const toggleMute = useCallback(() => {
    const el = video.current
    if (!el) return
    // Unmuting at zero volume would still be silent.
    if (el.muted && el.volume === 0) el.volume = 1
    el.muted = !el.muted
  }, [])
  const toggleLoop = useCallback(() => setLoop((on) => !on), [])
  const toggleFullscreen = useCallback(() => {
    const el = root.current
    if (!el) return
    if (document.fullscreenElement === el) void document.exitFullscreen()
    else void el.requestFullscreen?.().catch(() => undefined)
  }, [])

  useEffect(() => registerPlayer({ element: () => root.current, modal, togglePlay, seekBy, toggleMute, toggleLoop, toggleFullscreen }), [modal, togglePlay, seekBy, toggleMute, toggleLoop, toggleFullscreen])

  useEffect(() => {
    const onChange = () => setFullscreen(!!root.current && document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  // The scrubber's fill follows every frame while playing; the readout only needs the second.
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const tick = () => {
      const el = video.current
      if (el && root.current && el.duration > 0) root.current.style.setProperty('--video-progress', String(el.currentTime / el.duration))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  // The controls step aside while it plays and the pointer rests; any movement or key brings them back.
  const wake = () => {
    setIdle(false)
    window.clearTimeout(idleTimer.current)
    idleTimer.current = window.setTimeout(() => setIdle(true), CHROME_IDLE_MS)
  }
  useEffect(() => () => window.clearTimeout(idleTimer.current), [])

  const progress = duration > 0 ? current / duration : 0
  const chromeShown = !started || !playing || !idle || scrubbing || !!menu
  const label = `Video, ${name}`

  const onMenu = (action: MenuAction) => {
    switch (action) {
      case 'play':
        return togglePlay()
      case 'mute':
        return toggleMute()
      case 'loop':
        return toggleLoop()
      case 'fullscreen':
        return toggleFullscreen()
      case 'save':
        return void bridge.files.saveCopy(src, name).catch((error: Error) => toast({ title: 'Couldn’t save the video', body: error.message }))
      case 'copy':
        return void bridge.files
          .copyFile(src)
          .then(() => toast({ title: 'Video copied', body: `${name} pastes as a file in Finder, Mail or Slack.` }))
          .catch((error: Error) => toast({ title: 'Couldn’t copy the video', body: error.message }))
      case 'reveal':
        return void bridge.files.reveal(src)
    }
  }
  const desktop = bridge.platform !== 'web'
  const menuItems: MenuItem<MenuAction>[] = [
    { value: 'play', label: playing ? 'Pause' : 'Play', icon: playing ? <Pause /> : <Play />, hint: <Shortcut binding={VIDEO_PLAY_BINDING} /> },
    { value: 'mute', label: muted ? 'Unmute' : 'Mute', icon: muted ? <Volume /> : <VolumeX />, hint: <Shortcut binding={VIDEO_MUTE_BINDING} /> },
    { value: 'loop', label: loop ? 'Stop Looping' : 'Loop', icon: <Repeat />, hint: <Shortcut binding={VIDEO_LOOP_BINDING} /> },
    { value: 'fullscreen', label: fullscreen ? 'Exit Full Screen' : 'Enter Full Screen', icon: fullscreen ? <Minimize /> : <Maximize />, hint: <Shortcut binding={VIDEO_FULLSCREEN_BINDING} /> },
    { value: 'save', label: 'Save Video…', icon: <ArrowDownToLine />, divider: true },
    ...(desktop
      ? ([
          { value: 'copy', label: 'Copy Video', icon: <Copy /> },
          { value: 'reveal', label: 'Show in Finder', icon: <FolderOpen /> },
        ] satisfies MenuItem<MenuAction>[])
      : []),
  ]

  return (
    <div
      ref={root}
      className={cx('video-player', className)}
      style={{ ...style, ['--video-ratio' as string]: ratio ?? 16 / 9, ['--video-progress' as string]: progress, ['--video-buffered' as string]: duration > 0 ? buffered / duration : 0 }}
      role="group"
      aria-label={label}
      aria-roledescription="video player"
      tabIndex={0}
      data-playing={playing || undefined}
      data-started={started || undefined}
      data-chrome={chromeShown ? 'shown' : 'hidden'}
      data-fullscreen={fullscreen || undefined}
      onPointerMove={wake}
      onPointerLeave={() => playing && setIdle(true)}
      onKeyDown={(event) => {
        wake()
        // ⇧F10 and the menu key open the right-click menu from the keyboard, as on a card.
        if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
          event.preventDefault()
          setMenu(cornerOf(event.currentTarget))
        }
      }}
      // A focused control would click on Space's key-up as well, playing and pausing at once: Space belongs to the player here.
      onKeyUp={(event) => event.key === ' ' && event.target instanceof HTMLButtonElement && event.preventDefault()}
      onContextMenu={(event) => {
        event.preventDefault()
        setMenu(contextPoint(event))
      }}
    >
      <video
        ref={video}
        className="video-player__video"
        src={posterSource(src)}
        preload="metadata"
        playsInline
        autoPlay={autoPlay}
        loop={loop}
        aria-hidden
        onClick={() => {
          root.current?.focus({ preventScroll: true })
          togglePlay()
        }}
        onDoubleClick={toggleFullscreen}
        onPlay={() => {
          setPlaying(true)
          setStarted(true)
          wake()
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
        onSeeked={(event) => setCurrent(event.currentTarget.currentTime)}
        onProgress={(event) => {
          const ranges = event.currentTarget.buffered
          setBuffered(ranges.length ? ranges.end(ranges.length - 1) : 0)
        }}
        onLoadedMetadata={(event) => {
          const el = event.currentTarget
          setDuration(el.duration)
          if (el.videoWidth && el.videoHeight) setRatio(el.videoWidth / el.videoHeight)
          setLoop(loopsByDefault(el.duration))
          setFailed(false)
        }}
        onDurationChange={(event) => setDuration(event.currentTarget.duration)}
        onVolumeChange={(event) => {
          setMuted(event.currentTarget.muted || event.currentTarget.volume === 0)
          setVolume(event.currentTarget.volume)
        }}
        onError={() => setFailed(true)}
      />

      {failed ? (
        <div className="video-player__failed" role="alert">
          <AlertCircle size={16} />
          <span>Tanomu can’t play this video’s format.</span>
          {desktop && (
            <button type="button" className="video-player__failed-action" onClick={() => void bridge.files.reveal(src)}>
              Show in Finder
            </button>
          )}
        </div>
      ) : (
        !started && (
          <>
            <button type="button" className="video-player__start" aria-label={`Play ${name}`} onClick={() => (root.current?.focus({ preventScroll: true }), togglePlay())}>
              <Play size={20} fill="currentColor" />
            </button>
            {duration > 0 && <span className="video-player__badge">{formatTime(duration)}</span>}
          </>
        )
      )}

      {started && !failed && (
        <div className="video-player__bar">
          <ControlButton label={playing ? 'Pause' : 'Play'} shortcut={VIDEO_PLAY_BINDING} onClick={togglePlay}>
            {playing ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
          </ControlButton>
          <Scrubber
            current={current}
            duration={duration}
            onScrub={(time, phase) => {
              const el = video.current
              if (!el) return
              el.currentTime = time
              setCurrent(time)
              root.current?.style.setProperty('--video-progress', String(duration > 0 ? time / duration : 0))
              setScrubbing(phase !== 'end')
            }}
            video={video}
          />
          <span className="video-player__time" aria-hidden>
            {formatTime(current)}
            <span className="video-player__time-total"> / {formatTime(duration)}</span>
          </span>
          <VolumeControl
            muted={muted}
            volume={volume}
            onToggle={toggleMute}
            onVolume={(next) => {
              const el = video.current
              if (!el) return
              el.volume = next
              el.muted = next === 0
            }}
          />
          <ControlButton label={loop ? 'Stop looping' : 'Loop'} shortcut={VIDEO_LOOP_BINDING} pressed={loop} onClick={toggleLoop}>
            <Repeat size={16} />
          </ControlButton>
          <ControlButton label={fullscreen ? 'Exit full screen' : 'Full screen'} shortcut={VIDEO_FULLSCREEN_BINDING} onClick={toggleFullscreen}>
            {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </ControlButton>
        </div>
      )}

      <ContextMenu at={menu} onClose={() => setMenu(undefined)} items={menuItems} onSelect={onMenu} label={label} />
    </div>
  )
}

function ControlButton({ label, shortcut, pressed, onClick, children }: { label: string; shortcut: string; pressed?: boolean; onClick: () => void; children: React.ReactNode }) {
  const keys = shortcut === 'space' ? 'Space' : shortcut.toUpperCase()
  return (
    <button type="button" className="video-player__button" aria-label={label} aria-pressed={pressed} data-pressed={pressed || undefined} title={`${label} (${keys})`} onClick={onClick}>
      {children}
    </button>
  )
}

/**
 * The timeline: drag or click to seek, with the time under the pointer above it.
 * As a slider it reads "1 minute 4 seconds of 2 minutes"; ←/→ seek through the
 * app's commands, Home and End go to either end.
 */
function Scrubber({ current, duration, onScrub, video }: { current: number; duration: number; onScrub: (time: number, phase: 'move' | 'end') => void; video: React.RefObject<HTMLVideoElement | null> }) {
  const track = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<{ x: number; time: number }>()
  const resume = useRef(false)

  const at = (clientX: number) => {
    const box = track.current?.getBoundingClientRect()
    if (!box) return { x: 0, time: 0 }
    const x = Math.min(box.width, Math.max(0, clientX - box.left))
    return { x, time: timeAt(x, box.width, duration) }
  }

  return (
    <div
      ref={track}
      className="video-player__scrubber"
      role="slider"
      tabIndex={0}
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Number.isFinite(duration) ? Math.floor(duration) : 0}
      aria-valuenow={Math.floor(current)}
      aria-valuetext={`${spokenTime(current)} of ${spokenTime(duration)}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        const el = video.current
        // Pause while dragging so frames follow the hand, then carry on.
        resume.current = !!el && !el.paused
        el?.pause()
        onScrub(at(event.clientX).time, 'move')
      }}
      onPointerMove={(event) => {
        const point = at(event.clientX)
        setHover(point)
        if (event.currentTarget.hasPointerCapture(event.pointerId)) onScrub(point.time, 'move')
      }}
      onPointerUp={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
        onScrub(at(event.clientX).time, 'end')
        if (resume.current) void video.current?.play().catch(() => undefined)
        resume.current = false
      }}
      onPointerLeave={() => setHover(undefined)}
      onKeyDown={(event) => {
        if (event.key !== 'Home' && event.key !== 'End') return
        event.preventDefault()
        onScrub(event.key === 'Home' ? 0 : duration || 0, 'end')
      }}
    >
      <div className="video-player__track">
        <div className="video-player__buffered" />
        <div className="video-player__played" />
        <div className="video-player__thumb" />
      </div>
      {hover && Number.isFinite(duration) && (
        <span className="video-player__hover-time" style={{ left: hover.x }} aria-hidden>
          {formatTime(hover.time)}
        </span>
      )}
    </div>
  )
}

/** Mute, with a volume slider that opens beside it on hover or focus. ↑/↓ (and ←/→) on the slider change the volume. */
function VolumeControl({ muted, volume, onToggle, onVolume }: { muted: boolean; volume: number; onToggle: () => void; onVolume: (volume: number) => void }) {
  const track = useRef<HTMLDivElement>(null)
  const level = muted ? 0 : volume
  const fromPointer = (clientX: number) => {
    const box = track.current?.getBoundingClientRect()
    if (!box?.width) return
    onVolume(Math.round(Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * 100) / 100)
  }
  return (
    <div className="video-player__volume">
      <ControlButton label={muted ? 'Unmute' : 'Mute'} shortcut={VIDEO_MUTE_BINDING} pressed={muted} onClick={onToggle}>
        {muted ? <VolumeX size={16} /> : <Volume size={16} />}
      </ControlButton>
      <div
        ref={track}
        className="video-player__volume-slider"
        role="slider"
        tabIndex={0}
        aria-label="Volume"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(level * 100)}
        aria-valuetext={muted ? 'Muted' : `${Math.round(level * 100)}%`}
        style={{ ['--video-volume' as string]: level }}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          fromPointer(event.clientX)
        }}
        onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && fromPointer(event.clientX)}
        onKeyDown={(event) => {
          const step = { ArrowUp: VOLUME_STEP, ArrowRight: VOLUME_STEP, ArrowDown: -VOLUME_STEP, ArrowLeft: -VOLUME_STEP }[event.key]
          if (step === undefined) return
          // The arrows mean volume here, not seeking.
          event.preventDefault()
          event.stopPropagation()
          onVolume(nudgeVolume(level, step))
        }}
      >
        <div className="video-player__track">
          <div className="video-player__played video-player__played--volume" />
        </div>
      </div>
    </div>
  )
}
