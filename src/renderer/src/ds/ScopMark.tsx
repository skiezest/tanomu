import { useId } from 'react'

/** The mark's canvas: the app icon's 1024 square (its flat drawing, build/icon-mark), so the mark is the icon's own drawing. */
export const SCOP_MARK_VIEWBOX = '0 0 1024 1024'

/**
 * The mark's shapes, in currentColor, on the icon's canvas: a note, with its links running off the right edge,
 * cropped by the icon's rounded square. The links are lighter, as in the icon. Place it in an svg (or a nested svg)
 * with SCOP_MARK_VIEWBOX.
 */
export function ScopMarkGlyph() {
  const clip = `scop-mark-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <>
      <defs>
        <clipPath id={clip}>
          <rect width="1024" height="1024" rx="230" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <path
          d="M347.5 512.1C922.5 512.1 748.3 61.1 1174.1 61.1M347.5 512.1H1174.1M347.5 512.1C919 512.1 748.3 963.2 1174.1 963.2"
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.5}
          strokeWidth={122}
          strokeLinecap="round"
        />
        <circle cx="348.1" cy="512.1" r="212.8" fill="currentColor" />
      </g>
    </>
  )
}

/**
 * Tanomu's logo: the app icon's note and links. It marks Tanomu itself: an agent's avatar, the welcome and connect
 * screens. Don't put it next to a label that already says "Delegate" or "agent".
 */
export function ScopMark({ size, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox={SCOP_MARK_VIEWBOX} aria-hidden>
      <ScopMarkGlyph />
    </svg>
  )
}
