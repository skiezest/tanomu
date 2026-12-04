import { BookOpen, Globe, Terminal, Wrench } from '@/ds/icons'
import { cx } from '@/ds'
import { BRAND_PATHS } from './brandPaths'
import { connectorMark, type Fallback } from './brand'

const GLYPHS: Record<Exclude<Fallback, 'letter'>, typeof Globe> = { build: Wrench, docs: BookOpen, command: Terminal, url: Globe }

/**
 * A connector's mark on a small tile: the service's logo in one colour, a glyph, or its initial. Decorative: the row
 * names the connector.
 */
export function ConnectorMark({ id, custom, size = 'md' }: { id: string; custom?: { url: boolean }; size?: 'sm' | 'md' }) {
  const mark = connectorMark(id, custom)
  let glyph
  if ('brand' in mark) {
    glyph = (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d={BRAND_PATHS[mark.brand]} />
      </svg>
    )
  } else if (mark.fallback === 'letter') {
    glyph = <span className="connector-mark__letter">{mark.letter}</span>
  } else {
    const Glyph = GLYPHS[mark.fallback]
    glyph = <Glyph aria-hidden />
  }
  return (
    <span className={cx('connector-mark', `connector-mark--${size}`)} aria-hidden>
      {glyph}
    </span>
  )
}
