import { forwardRef, useLayoutEffect, useRef, useState, type ReactNode, type SVGProps } from 'react'
import { fitPath, LIVE_SCALE, strokeFor, subpaths } from './iconFit'

/**
 * True once `value` has changed since the component appeared. Put `data-icon-play` on the current
 * item while it is true, so icons play when something is chosen, not when the list first shows.
 */
export function useChanged<T>(value: T): boolean {
  const [initial] = useState(value)
  const [changed, setChanged] = useState(false)
  if (!changed && value !== initial) setChanged(true)
  return changed
}

/**
 * Scop's icon set. Drawn on a 24 grid with 3-unit corners, round caps and round joins.
 * An icon is not scaled to its size: its path is refitted to the device pixels of the size
 * it renders at (iconFit.ts), enlarged a little about the middle, with a stroke that is about
 * 9% of the size (1.25px under 16px, 1.5px from 16px, 1.75px from 20px). Status and priority glyphs are separate
 * (StatusIcon, PriorityIcon).
 *
 * To add an icon: keep outlines on the 3.5–20.5 frame, leave at least 5 units between
 * parallel strokes so it holds at 12px, and use the R, C and dot helpers.
 *
 * An icon can also say how it comes alive (`play`): one entry per stroke, in the order the
 * path draws them. It plays once whenever an ancestor gains `data-icon-play`, e.g. a tab
 * becoming current (icons.css).
 */

/**
 * How one stroke enters: `grow` stretches downwards past its length and springs back, `unroll` does
 * the same without overshooting (for strokes held inside a frame), `pop` scales up from its centre, `from-left` and
 * `from-right` slide into place. `step` is its turn. A stroke with `null` only rides the glyph's bounce.
 */
type Play = readonly [kind: 'grow' | 'unroll' | 'pop' | 'from-left' | 'from-right', step: number] | null

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string
}

export type Icon = ReturnType<typeof icon>

/** A rounded box as a path. */
function R(x: number, y: number, w: number, h: number, r = 3): string {
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`
}

/** A ring as a path, in four quarters so each extreme is a point that gets fitted. */
function C(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 0 1 ${r} ${-r}a${r} ${r} 0 0 1 ${r} ${r}a${r} ${r} 0 0 1 ${-r} ${r}a${r} ${r} 0 0 1 ${-r} ${-r}z`
}

/** A dot the width of the stroke. */
function dot(x: number, y: number): string {
  return `M${x} ${y}h.01`
}

const round = (n: number) => Math.round(n * 100) / 100

/** A ring broken into `n` dashes, drawn as arcs so each dash is fitted like any other stroke. */
function dashes(cx: number, cy: number, r: number, n: number, fill = 0.5): string {
  let d = ''
  for (let i = 0; i < n; i++) {
    const a0 = ((i - fill / 2) / n) * 2 * Math.PI - Math.PI / 2
    const a1 = ((i + fill / 2) / n) * 2 * Math.PI - Math.PI / 2
    d += `M${round(cx + r * Math.cos(a0))} ${round(cy + r * Math.sin(a0))}A${r} ${r} 0 0 1 ${round(cx + r * Math.cos(a1))} ${round(cy + r * Math.sin(a1))}`
  }
  return d
}

/** A cog outline: `n` flat teeth between two radii. */
function cog(cx: number, cy: number, outer: number, inner: number, n: number): string {
  const step = (2 * Math.PI) / n
  const pts: string[] = []
  for (let i = 0; i < n; i++) {
    const a = i * step - Math.PI / 2
    for (const [off, r] of [[-0.3, inner], [-0.17, outer], [0.17, outer], [0.3, inner]] as const) {
      pts.push(`${round(cx + r * Math.cos(a + off * step))} ${round(cy + r * Math.sin(a + off * step))}`)
    }
  }
  return `M${pts.join('L')}z`
}

const fitted = new Map<string, string>()

function icon(name: string, d: string, extra?: ReactNode, play?: readonly Play[]) {
  const Component = forwardRef<SVGSVGElement, IconProps>(function Icon({ size, className, children, ...rest }, ref) {
    const own = useRef<SVGSVGElement | null>(null)
    // Sized by CSS: read the size it was laid out at, so it is fitted to that.
    const [measured, setMeasured] = useState(14)
    useLayoutEffect(() => {
      if (size !== undefined || !own.current) return
      const w = parseFloat(getComputedStyle(own.current).width)
      if (w > 0 && w !== measured) setMeasured(w)
    })
    const px = typeof size === 'number' ? size : size !== undefined ? parseFloat(size) || 24 : measured
    const dpr = typeof window === 'undefined' ? 2 : Math.max(1, Math.round(window.devicePixelRatio || 1))
    const stroke = strokeFor(px)
    const key = `${name}/${px}/${dpr}`
    let path = fitted.get(key)
    if (path === undefined) {
      path = fitPath(d, px, stroke, dpr)
      fitted.set(key, path)
    }
    return (
      <svg
        ref={(el) => {
          own.current = el
          if (typeof ref === 'function') ref(el)
          else if (ref) ref.current = el
        }}
        width={size ?? 24}
        height={size ?? 24}
        viewBox={`0 0 ${px} ${px}`}
        overflow="visible"
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className={`ds-icon${play ? ' ds-icon--plays' : ''}${className ? ` ${className}` : ''}`}
        {...rest}
      >
        {play ? (
          subpaths(path).map((part, i) => (
            <path key={i} d={part} className="ds-icon__part" data-play={play[i]?.[0]} style={{ ['--step' as string]: play[i]?.[1] ?? 0 }} />
          ))
        ) : (
          <path d={path} />
        )}
        {extra && (
          <g transform={`translate(${px / 2} ${px / 2}) scale(${(px / 24) * LIVE_SCALE}) translate(-12 -12)`} fill="currentColor" stroke="none">
            {extra}
          </g>
        )}
        {children}
      </svg>
    )
  })
  Component.displayName = name
  return Component
}

/**
 * An icon as an SVG string, fitted like the components above, for markup built outside
 * React (rendered markdown, editor widgets). `attrs` is added to the path as written.
 */
export function iconMarkup(d: string, size = 14, attrs = ''): string {
  const dpr = typeof window === 'undefined' ? 2 : Math.max(1, Math.round(window.devicePixelRatio || 1))
  const stroke = strokeFor(size)
  return `<svg class="ds-icon" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${fitPath(d, size, stroke, dpr)}"${attrs ? ` ${attrs}` : ''} /></svg>`
}

const RING = C(12, 12, 8.5)
const FRAME = R(3, 4, 18, 16)
const FILE = 'M13.5 3h-5a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V8zM13.5 3v3.5A1.5 1.5 0 0 0 15 8h3.5'
const FOLDER = 'M3.5 7a3 3 0 0 1 3-3h2.3a2 2 0 0 1 1.6.8l1 1.4a2 2 0 0 0 1.6.8h4.5a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3z'
const PENCIL = 'M4 20l1-4.5L16.2 4.3a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19zM14 6.5l3.5 3.5'
const MONITOR = `${R(3, 4, 18, 12.5)}M12 16.5V20M8 20h8`
const TURN_BACK = 'M4 12a8 8 0 1 0 2.34-5.66L4.5 8.2M4.5 3.7v4.5H9'

// Marks and arrows
const CHECK = 'M5 12.5l4.5 4.5L19 7.5'
const COPY = `${R(8.5, 8.5, 12, 12)}M15.5 8.5v-2a3 3 0 0 0-3-3h-6a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3h2`
export const Check = icon('Check', CHECK)
export const Copy = icon('Copy', COPY)
/** Path data for icons that are also drawn outside React (see iconMarkup). */
export const iconPaths = { check: CHECK, copy: COPY }
export const X = icon('X', 'M6.5 6.5l11 11M17.5 6.5l-11 11')
export const Plus = icon('Plus', 'M12 5v14M5 12h14')
export const Minus = icon('Minus', 'M5 12h14')
export const ChevronRight = icon('ChevronRight', 'M9.5 6l6 6-6 6')
export const ChevronLeft = icon('ChevronLeft', 'M14.5 6l-6 6 6 6')
export const ChevronDown = icon('ChevronDown', 'M6 9.5l6 6 6-6')
export const ChevronUp = icon('ChevronUp', 'M6 14.5l6-6 6 6')
export const ChevronsUpDown = icon('ChevronsUpDown', 'M8 9.5l4-4 4 4M8 14.5l4 4 4-4')
export const ChevronsDownUp = icon('ChevronsDownUp', 'M8 5l4 4 4-4M8 19l4-4 4 4')
export const ArrowUp = icon('ArrowUp', 'M12 19.5v-15M6 10.5l6-6 6 6')
export const ArrowDown = icon('ArrowDown', 'M12 4.5v15M6 13.5l6 6 6-6')
export const ArrowRight = icon('ArrowRight', 'M4.5 12h15M13.5 6l6 6-6 6')
export const ArrowLeft = icon('ArrowLeft', 'M19.5 12h-15M10.5 6l-6 6 6 6')
export const ArrowUpRight = icon('ArrowUpRight', 'M7 17L17 7M8.5 7H17v8.5')
export const ArrowDownToLine = icon('ArrowDownToLine', 'M12 3.5v12M6.5 10l5.5 5.5 5.5-5.5M5 20h14')
export const ArrowDownUp = icon('ArrowDownUp', 'M7.5 4.5v15M3.5 15.5l4 4 4-4M16.5 19.5v-15M12.5 8.5l4-4 4 4')
export const CornerDownRight = icon('CornerDownRight', 'M5 5v6a3 3 0 0 0 3 3h11M14.5 9.5L19 14l-4.5 4.5')
export const Undo2 = icon('Undo2', 'M9 13.5L4.5 9 9 4.5M4.5 9H14a5 5 0 0 1 0 10h-3')
export const RotateCcw = icon('RotateCcw', TURN_BACK)
export const RotateCw = icon('RotateCw', 'M20 12a8 8 0 1 1-2.34-5.66L19.5 8.2M19.5 3.7v4.5H15')
export const RefreshCw = icon('RefreshCw', 'M4.14 10.5A8 8 0 0 1 19.5 8.5M19.5 4v4.5H15M19.86 13.5A8 8 0 0 1 4.5 15.5M4.5 20v-4.5H9')
export const History = icon('History', `${TURN_BACK}M12 8v4l2.5 2`)

// Controls
export const Play = icon('Play', 'M8.5 5.5l10 6.5-10 6.5z')
export const Square = icon('Square', R(5, 5, 14, 14, 3.5))
export const SkipForward = icon('SkipForward', 'M6 5.5v13l9.5-6.5zM18.5 5.5v13')
export const Pause = icon('Pause', 'M8.5 5.5v13M15.5 5.5v13')
const SPEAKER = 'M3.5 9.5a1 1 0 0 1 1-1h2.8L12 4.5v15l-4.7-4h-2.8a1 1 0 0 1-1-1z'
export const Volume = icon('Volume', `${SPEAKER}M16 8.5a5 5 0 0 1 0 7`)
export const VolumeX = icon('VolumeX', `${SPEAKER}M15.5 9.5l5 5M20.5 9.5l-5 5`)
export const Maximize = icon('Maximize', 'M4 9V6.5A2.5 2.5 0 0 1 6.5 4H9M15 4h2.5A2.5 2.5 0 0 1 20 6.5V9M20 15v2.5a2.5 2.5 0 0 1-2.5 2.5H15M9 20H6.5A2.5 2.5 0 0 1 4 17.5V15')
export const Minimize = icon('Minimize', 'M9 4v2.5A2.5 2.5 0 0 1 6.5 9H4M20 9h-2.5A2.5 2.5 0 0 1 15 6.5V4M15 20v-2.5a2.5 2.5 0 0 1 2.5-2.5H20M4 15h2.5A2.5 2.5 0 0 1 9 17.5V20')
export const Repeat = icon('Repeat', 'M16.5 3.5l3 3-3 3M4.5 11.5v-2a3 3 0 0 1 3-3h12M7.5 20.5l-3-3 3-3M19.5 12.5v2a3 3 0 0 1-3 3h-12')
export const Circle = icon('Circle', RING)
export const CircleDashed = icon('CircleDashed', dashes(12, 12, 8.5, 8))
export const CheckCircle2 = icon('CheckCircle2', `${RING}M8.5 12.2l2.5 2.5 4.5-5`)
export const AlertCircle = icon('AlertCircle', `${RING}M12 8v4.5${dot(12, 15.8)}`)
export const Ban = icon('Ban', `${RING}M6 6l12 12`)
/** Waiting its turn: a message queued until the agent finishes. */
export const Clock = icon('Clock', `${RING}M12 7.5V12l3 2`)
/* Plays as an i being dotted: the dot lands, then the stem drops from it. */
export const Info = icon('Info', `${RING}M12 11.5V16${dot(12, 8.2)}`, undefined, [null, ['grow', 1], ['pop', 0]])
export const HelpCircle = icon('HelpCircle', `${RING}M9.7 9.7a2.4 2.4 0 1 1 3.5 2.1c-.8.4-1.2.9-1.2 1.7${dot(12, 16.3)}`)
export const AlertTriangle = icon('AlertTriangle', `M10.3 4.5a2 2 0 0 1 3.4 0l7 12a2 2 0 0 1-1.7 3H5a2 2 0 0 1-1.7-3zM12 9.5v4${dot(12, 16.3)}`)
export const MoreHorizontal = icon('MoreHorizontal', '', <><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></>)
export const GripVertical = icon('GripVertical', '', <><circle cx="9" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" /><circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" /><circle cx="9" cy="18" r="1.5" /><circle cx="15" cy="18" r="1.5" /></>)
export const Search = icon('Search', `${C(10.5, 10.5, 6.5)}M15.5 15.5L20 20`)
export const SearchX = icon('SearchX', `${C(10.5, 10.5, 6.5)}M15.5 15.5L20 20M8.5 8.5l4 4M12.5 8.5l-4 4`)
/* Plays as the sliders being set: each knob slides along its track and settles. */
export const SlidersHorizontal = icon('SlidersHorizontal', `M4 8h7M15 8h5M4 16h3M11 16h9${C(13, 8, 2)}${C(9, 16, 2)}`, undefined, [null, null, null, null, ['from-left', 0], ['from-right', 1]])
export const Settings2 = icon('Settings2', `M4 7.5h9.5M18.5 7.5H20M4 16.5h1.5M10.5 16.5H20${C(16, 7.5, 2.5)}${C(8, 16.5, 2.5)}`)
export const Settings = icon('Settings', `${cog(12, 12, 9, 6.8, 6)}${C(12, 12, 2.75)}`)
export const Eye = icon('Eye', `M2.5 12c2.2-4.3 5.4-6.5 9.5-6.5s7.3 2.2 9.5 6.5c-2.2 4.3-5.4 6.5-9.5 6.5S4.7 16.3 2.5 12z${C(12, 12, 3)}`)
export const Focus = icon('Focus', `${C(12, 12, 3)}M4 8.5V7a3 3 0 0 1 3-3h1.5M15.5 4H17a3 3 0 0 1 3 3v1.5M20 15.5V17a3 3 0 0 1-3 3h-1.5M8.5 20H7a3 3 0 0 1-3-3v-1.5`)
export const Sun = icon('Sun', `${C(12, 12, 3.5)}M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M5.6 18.4l1.1-1.1M17.3 6.7l1.1-1.1`)
export const Moon = icon('Moon', 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z')
export const Sparkles = icon('Sparkles', 'M10 6c.6 4.2 2.8 6.4 7 7-4.2.6-6.4 2.8-7 7-.6-4.2-2.8-6.4-7-7 4.2-.6 6.4-2.8 7-7zM18.5 3v5M16 5.5h5')
export const Lightbulb = icon('Lightbulb', 'M9.5 17.5v-1.2c0-.7-.3-1.3-.9-1.8a6 6 0 1 1 6.8 0c-.6.5-.9 1.1-.9 1.8v1.2zM10 20.5h4')
export const MousePointer2 = icon('MousePointer2', 'M4.5 4.5l5.2 15 2.6-7.2 7.2-2.6z')
/** A fingertip on glass: the touch, with the ring it spreads. */
export const Tap = icon('Tap', `${C(12, 12, 8.5)}${C(12, 12, 3)}`)
/** A touch dragged sideways. */
export const Swipe = icon('Swipe', `${C(6.5, 12, 3)}M11.5 12h8.5M16.5 8.5L20 12l-3.5 3.5`)
export const Mic = icon('Mic', `${R(9, 3, 6, 11)}M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3`)
export const Link2 = icon('Link2', 'M10 7.5H7.5a4.5 4.5 0 0 0 0 9H10M14 7.5h2.5a4.5 4.5 0 0 1 0 9H14M8.5 12h7')
export const Paperclip = icon('Paperclip', 'M19.5 11L12 18.5a4.5 4.5 0 0 1-6.36-6.36l7.2-7.2a2.25 2.25 0 0 1 3.18 3.18l-6.5 6.5')
export const Tag = icon('Tag', `M3.5 6.5a3 3 0 0 1 3-3h4.3a3 3 0 0 1 2.1.9l6.7 6.7a3 3 0 0 1 0 4.2l-4.3 4.3a3 3 0 0 1-4.2 0L4.4 12.9a3 3 0 0 1-.9-2.1z${dot(8, 8)}`)
export const Trash2 = icon('Trash2', 'M4.5 6.5h15M9.5 6.5V5A1.5 1.5 0 0 1 11 3.5h2A1.5 1.5 0 0 1 14.5 5v1.5M6.5 6.5l.7 11.2a3 3 0 0 0 3 2.8h3.6a3 3 0 0 0 3-2.8l.7-11.2M10 11v5M14 11v5')
export const Wrench = icon('Wrench', 'M17 4.4a5 5 0 0 0-6.5 6.5l-6 6a2.3 2.3 0 0 0 3.2 3.2l6-6a5 5 0 0 0 6.5-6.5l-3 3-2.6-.6-.6-2.6z')
export const Camera = icon('Camera', `M3 9a3 3 0 0 1 3-3h1.2a1.5 1.5 0 0 0 1.3-.7l.6-1a1.5 1.5 0 0 1 1.3-.8h3.2a1.5 1.5 0 0 1 1.3.8l.6 1a1.5 1.5 0 0 0 1.3.7H18a3 3 0 0 1 3 3v7.5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z${C(12, 12.5, 3.5)}`)
export const ImageIcon = icon('ImageIcon', `${FRAME}${C(8.5, 9.5, 1.5)}M20.5 15l-3.4-3.4a2 2 0 0 0-2.8 0L6.5 19.5`)
export const Video = icon('Video', `${R(3.5, 6.5, 12, 11)}M15.5 10.5l3.7-2.3a.85.85 0 0 1 1.3.7v6.2a.85.85 0 0 1-1.3.7l-3.7-2.3`)

// Writing
export const Pencil = icon('Pencil', PENCIL)
export const PenLine = icon('PenLine', `${PENCIL}M13 20h7`)
export const SquarePen = icon('SquarePen', 'M11 4.5H7a3 3 0 0 0-3 3V17a3 3 0 0 0 3 3h9.5a3 3 0 0 0 3-3v-4M10 14l.6-3L18 3.6A1.7 1.7 0 0 1 20.4 6L13 13.4z')
export const TextQuote = icon('TextQuote', 'M4 6h16M10 12h10M10 18h10M4 11.5v7')
export const ListChecks = icon('ListChecks', 'M3.5 6.5l1.75 1.75L8.5 5M3.5 16.5l1.75 1.75L8.5 15M12 7h8.5M12 17h8.5')
export const MessageSquare = icon('MessageSquare', 'M4 7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-5l-4 3.5V17H7a3 3 0 0 1-3-3z')

// Files and folders
export const FileText = icon('FileText', `${FILE}M9 13h6M9 16.5h3.5`)
export const FileQuestion = icon('FileQuestion', `${FILE}M10.2 12.4a1.9 1.9 0 1 1 2.7 1.7c-.6.3-.9.7-.9 1.3${dot(12, 17.8)}`)
export const FilePlus2 = icon('FilePlus2', `${FILE}M12 11.5v6M9 14.5h6`)
export const FileWarning = icon('FileWarning', `${FILE}M12 11.5V15${dot(12, 17.6)}`)
export const FilePen = icon('FilePen', `${FILE}M9.5 17.5l.5-2.2 3.8-3.8 1.7 1.7-3.8 3.8z`)
export const FileDiff = icon('FileDiff', `${FILE}M12 10.5v4M10 12.5h4M10 17.5h4`)
export const Folder = icon('Folder', FOLDER)
export const FolderOpen = icon('FolderOpen', `${FOLDER}M3.5 11h17`)
export const FolderPlus = icon('FolderPlus', `${FOLDER}M12 10.5v6M9 13.5h6`)
export const FolderGit2 = icon('FolderGit2', `${FOLDER}${C(9, 13.5, 1.75)}${C(15, 13.5, 1.75)}M10.75 13.5h2.5`)
export const FolderKanban = icon('FolderKanban', `${FOLDER}M8.5 10.5v5M12 10.5v3M15.5 10.5v6`)
export const FolderSearch = icon('FolderSearch', `${FOLDER}${C(11.5, 13, 2.5)}M13.4 14.9l2.1 2.1`)
export const BookMarked = icon('BookMarked', 'M5 18.5V6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v10H7.5a2.5 2.5 0 0 0 0 5H19M10 3v6l2.25-1.75L14.5 9V3')
export const BookOpen = icon('BookOpen', 'M12 6.5c-1.6-1.4-3.8-2-7-2A1.5 1.5 0 0 0 3.5 6v10A1.5 1.5 0 0 0 5 17.5c3.2 0 5.4.6 7 2 1.6-1.4 3.8-2 7-2a1.5 1.5 0 0 0 1.5-1.5V6A1.5 1.5 0 0 0 19 4.5c-3.2 0-5.4.6-7 2zM12 6.5v13')
export const NotebookPen = icon('NotebookPen', `${R(5.5, 3, 14, 18)}M3 8h3.5M3 12h3.5M3 16h3.5M10.5 8.5h5M10.5 12h3`)

// Code and git
export const Code2 = icon('Code2', 'M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5l-3 14')
export const Terminal = icon('Terminal', `${FRAME}M7.5 9.5l3 2.5-3 2.5M13 15h3.5`)
export const GitBranch = icon('GitBranch', `${C(7, 6, 2.5)}${C(7, 18, 2.5)}${C(17, 8, 2.5)}M7 8.5v7M17 10.5a4.5 4.5 0 0 1-4.5 4.5H7.3`)
export const GitFork = icon('GitFork', `${C(7, 6, 2.5)}${C(17, 6, 2.5)}${C(12, 18, 2.5)}M7 8.5V9a3 3 0 0 0 3 3h4a3 3 0 0 0 3-3v-.5M12 12v3.5`)
export const GitPullRequest = icon('GitPullRequest', `${C(6.5, 6, 2.5)}${C(6.5, 18, 2.5)}${C(17.5, 18, 2.5)}M6.5 8.5v7M17.5 15.5V9a3 3 0 0 0-3-3H12M14 3.5L11.5 6 14 8.5`)
export const GitCompareArrows = icon('GitCompareArrows', `${C(6, 6, 2.5)}${C(18, 18, 2.5)}M18 15.5V9a3 3 0 0 0-3-3h-3.5M13.5 3.5L11 6l2.5 2.5M6 8.5V15a3 3 0 0 0 3 3h3.5M10.5 15.5L13 18l-2.5 2.5`)

// Layout
export const LayoutGrid = icon('LayoutGrid', `${R(3.5, 3.5, 7, 7, 2)}${R(13.5, 3.5, 7, 7, 2)}${R(3.5, 13.5, 7, 7, 2)}${R(13.5, 13.5, 7, 7, 2)}`)
/* Plays as a block being plugged in. */
export const Blocks = icon('Blocks', `${R(12.5, 3.5, 8, 8, 2)}M9 7.5H6.5a3 3 0 0 0-3 3v7a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V15`, undefined, [['pop', 1], null])
export const Layers = icon('Layers', 'M12 4l8.5 4.5L12 13 3.5 8.5zM3.5 13.5L12 18l8.5-4.5')
/* Plays as columns filling, left to right. */
export const Kanban = icon('Kanban', 'M6 5v14M12 5v8M18 5v11', undefined, [['grow', 0], ['grow', 1], ['grow', 2]])
export const SquareKanban = icon('SquareKanban', `${R(3, 3, 18, 18)}M8 7.5v9M12 7.5V12M16 7.5v7`)
export const Columns2 = icon('Columns2', `${FRAME}M12 4v16`)
/* Plays as the board being divided into columns. */
export const Columns3 = icon('Columns3', `${FRAME}M9 4v16M15 4v16`, undefined, [null, ['unroll', 0], ['unroll', 2]])
export const Rows2 = icon('Rows2', `${FRAME}M3 12h18`)
/* Plays as the rows being written, top to bottom. */
export const List = icon('List', `M9 6.5h11.5M9 12h11.5M9 17.5h11.5${dot(4.75, 6.5)}${dot(4.75, 12)}${dot(4.75, 17.5)}`, undefined, [['from-left', 0], ['from-left', 1], ['from-left', 2], null, null, null])
export const PanelLeft = icon('PanelLeft', `${FRAME}M9 4v16`)
export const PanelRight = icon('PanelRight', `${FRAME}M15 4v16`)
export const PanelRightClose = icon('PanelRightClose', `${FRAME}M15 4v16M8 9.5l2.5 2.5L8 14.5`)
export const PictureInPicture2 = icon('PictureInPicture2', `${R(3, 4.5, 18, 15)}${R(11.5, 11, 6.5, 5.5, 1.5)}`)
export const Waypoints = icon('Waypoints', `${C(6, 6, 2.5)}${C(18, 12, 2.5)}${C(8, 18.5, 2.5)}M8.24 7.12l7.52 3.76M15.9 13.36l-5.8 3.78`)
/* The graph of a map's notes: a note linked out to three others. Plays as the note, its links, then the notes they reach. */
export const Graph = icon('Graph', `${C(12, 11.5, 2.5)}${C(5.5, 5.5, 2)}${C(18.5, 5.5, 2)}${C(12, 18.5, 2)}M10.23 9.73L6.91 6.91M13.77 9.73l3.32-2.82M12 14v2.5`, undefined, [['pop', 0], ['pop', 2], ['pop', 2], ['pop', 2], ['grow', 1], ['grow', 1], ['grow', 1]])
/* Plays as a map being linked: the root, its branches, then the two notes they reach. */
export const Network = icon('Network', `${R(9, 3.5, 6, 5.5, 1.5)}${R(3.5, 15, 6, 5.5, 1.5)}${R(14.5, 15, 6, 5.5, 1.5)}M12 9v3M6.5 15v-1.5A1.5 1.5 0 0 1 8 12h8a1.5 1.5 0 0 1 1.5 1.5V15`, undefined, [['pop', 0], ['pop', 3], ['pop', 4], ['grow', 1], ['grow', 2]])

// Devices
export const Smartphone = icon('Smartphone', `${R(6.5, 2.5, 11, 19)}M10.5 18h3`)
export const Laptop = icon('Laptop', `${R(4.5, 5, 15, 10.5, 2.5)}M2.5 19h19`)
export const Monitor = icon('Monitor', MONITOR)
export const MonitorPlay = icon('MonitorPlay', `${MONITOR}M10.5 7.8v5l4-2.5z`)
export const MonitorSmartphone = icon('MonitorSmartphone', `M17.5 7.5V7a3 3 0 0 0-3-3H6a3 3 0 0 0-3 3v6.5a3 3 0 0 0 3 3h5M7.5 20H11M9.5 16.5V20${R(14.5, 10.5, 7, 10, 2)}`)
export const Server = icon('Server', `${R(3.5, 4, 17, 7, 2.5)}${R(3.5, 13, 17, 7, 2.5)}${dot(7.5, 7.5)}${dot(7.5, 16.5)}`)
/* Plays as typing: three keys in a row, then the space bar. */
export const Keyboard = icon('Keyboard', `${R(2.5, 5.5, 19, 13)}M8.5 15h7${dot(7.5, 10.5)}${dot(12, 10.5)}${dot(16.5, 10.5)}`, undefined, [null, ['pop', 3], ['pop', 0], ['pop', 1], ['pop', 2]])
/* An account. Plays as someone arriving: the shoulders, then the head. */
export const UserRound = icon('UserRound', `${C(12, 8, 4)}M4.5 20.5a7.5 7.5 0 0 1 15 0`, undefined, [['pop', 1], ['pop', 0]])
export const Globe = icon('Globe', `${RING}M3.5 12h17M12 3.5c-2.3 2.3-3.5 5.2-3.5 8.5s1.2 6.2 3.5 8.5c2.3-2.3 3.5-5.2 3.5-8.5S14.3 5.8 12 3.5z`)
