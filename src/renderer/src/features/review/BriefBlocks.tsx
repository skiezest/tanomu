import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Check } from '@/ds/icons'
import type { BriefBlock, BriefLevel, BriefLink } from '@shared/review-brief'
import { DeviceFrame, cx } from '@/ds'
import { useDeviceScreen } from '@/features/board/deviceScreen'
import { Markdown } from '@/features/board/Markdown'
import { openLightbox } from '@/features/board/Lightbox'
import { VideoPlayer } from '@/features/video'
import { mediaOf } from '@shared/results'
import { revealLine } from './reviewActions'

/**
 * Draws a review brief's blocks with the app's own parts. Only these shapes
 * exist (see review-brief.ts), so whatever the agent wrote, it reads as Scop.
 * Anything that names a path opens the diff there.
 */
export function BriefBlocks({ blocks, paths }: { blocks: BriefBlock[]; paths: Set<string> }) {
  return (
    <>
      {blocks.map((block, index) => (
        <Block key={index} block={block} paths={paths} />
      ))}
    </>
  )
}

const LEVEL_LABEL: Record<BriefLevel, string> = { high: 'High', medium: 'Medium', low: 'Low' }

/** Three bars, filled up to the level: the same signal language as priority. */
export function LevelIcon({ level }: { level: BriefLevel }) {
  const filled = level === 'high' ? 3 : level === 'medium' ? 2 : 1
  return (
    <svg className={cx('brief-level', `brief-level--${level}`)} viewBox="0 0 12 12" width="12" height="12" role="img" aria-label={`${LEVEL_LABEL[level]} risk`}>
      {[0, 1, 2].map((i) => (
        <rect key={i} x={1 + i * 4} y={8 - i * 3} width="2.5" height={3 + i * 3} rx="0.75" className={i < filled ? 'brief-level__on' : 'brief-level__off'} />
      ))}
    </svg>
  )
}

function Section({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cx('brief-section', className)}>
      {title && <h3 className="brief-section__title">{title}</h3>}
      {children}
    </section>
  )
}

/** A path (and line) that opens the diff; plain text when the file isn't in this change. */
function Where({ path, line, paths }: BriefLink & { paths: Set<string> }) {
  if (!path) return null
  const label = `${path.slice(path.lastIndexOf('/') + 1)}${line ? `:${line}` : ''}`
  if (!paths.has(path)) return <span className="brief-where brief-where--static" title={path}>{label}</span>
  return (
    <button type="button" className="brief-where" title={`Open ${path}${line ? ` at line ${line}` : ''}`} onClick={() => revealLine(path, line)}>
      {label}
      <ArrowUpRight size={11} />
    </button>
  )
}

/** Long text shows its first lines with a fade; one click shows the rest. */
function FoldedText({ markdown }: { markdown: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const el = box.current
    if (el) setOverflows(el.scrollHeight > el.clientHeight + 4)
  }, [markdown])
  return (
    <div className="brief-fold" data-open={open || undefined} data-overflows={overflows || undefined}>
      <div ref={box} className="brief-fold__body">
        <Markdown text={markdown} className="brief-text" />
      </div>
      {(overflows || open) && (
        <button type="button" className="brief-fold__toggle" onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show all'}
        </button>
      )}
    </div>
  )
}

function Block({ block, paths }: { block: BriefBlock; paths: Set<string> }) {
  switch (block.type) {
    case 'text':
      return (
        <Section title={block.title}>
          <FoldedText markdown={block.markdown} />
        </Section>
      )

    case 'stats':
      return (
        <div className="brief-stats" style={{ gridTemplateColumns: `repeat(${Math.min(block.items.length, 4)}, minmax(0, 1fr))` }}>
          {block.items.map((item, i) => (
            <div key={i} className="brief-stat">
              <span className="brief-stat__label">{item.label}</span>
              <span className="brief-stat__value">{item.value}</span>
              {item.detail && <span className="brief-stat__detail">{item.detail}</span>}
            </div>
          ))}
        </div>
      )

    case 'risks': {
      const order: BriefLevel[] = ['high', 'medium', 'low']
      const sorted = [...block.items].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))
      return (
        <Section title={block.title ?? 'Risks'}>
          <ul className="brief-list">
            {sorted.map((item, i) => (
              <li key={i} className="brief-risk">
                <LevelIcon level={item.level} />
                <div className="brief-risk__body">
                  <div className="brief-risk__head">
                    <span className="brief-risk__title">{item.title}</span>
                    <Where path={item.path} line={item.line} paths={paths} />
                  </div>
                  {item.detail && <p className="brief-risk__detail">{item.detail}</p>}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )
    }

    case 'checklist':
      return (
        <Section title={block.title ?? 'What to check'}>
          <ol className="brief-steps">
            {block.items.map((item, i) => (
              <li key={i} className="brief-step">
                <span className="brief-step__no">{i + 1}</span>
                <span className="brief-step__text">{item.text}</span>
                <Where path={item.path} line={item.line} paths={paths} />
              </li>
            ))}
          </ol>
        </Section>
      )

    case 'files':
      return (
        <Section title={block.title ?? 'Files'}>
          <ul className="brief-files">
            {block.items.map((item, i) => {
              const slash = item.path.lastIndexOf('/')
              const known = paths.has(item.path)
              return (
                <li key={i}>
                  <button type="button" className="brief-file" disabled={!known} onClick={() => revealLine(item.path, item.line)}>
                    <span className="brief-file__name">
                      <span className="brief-file__base">{item.path.slice(slash + 1)}</span>
                      {slash > 0 && <span className="brief-file__dir">{item.path.slice(0, slash)}</span>}
                    </span>
                    <span className="brief-file__what">{item.what}</span>
                    {item.risk ? <LevelIcon level={item.risk} /> : <span className="brief-file__norisk" />}
                  </button>
                </li>
              )
            })}
          </ul>
        </Section>
      )

    case 'bars': {
      const max = Math.max(...block.items.map((item) => item.value), 1)
      return (
        <Section title={block.title}>
          <div className="brief-bars">
            {block.items.map((item, i) => (
              <div key={i} className="brief-bar" title={item.detail}>
                <span className="brief-bar__label">{item.label}</span>
                <span className="brief-bar__track">
                  <span className="brief-bar__fill" style={{ width: `${Math.max((item.value / max) * 100, 1.5)}%`, animationDelay: `${i * 30}ms` }} />
                </span>
                <span className="brief-bar__value">
                  {item.value.toLocaleString('en-US')}
                  {block.unit && i === 0 ? ` ${block.unit}` : ''}
                </span>
              </div>
            ))}
          </div>
        </Section>
      )
    }

    case 'table':
      return (
        <Section title={block.title}>
          <div className="brief-table__wrap">
            <table className="brief-table">
              <thead>
                <tr>
                  {block.columns.map((column, i) => (
                    <th key={i}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td key={c}>{cell === '✓' ? <Check size={13} /> : cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )

    case 'images':
      return (
        <Section title={block.title}>
          <div className={cx('brief-images', block.items.length === 1 && 'brief-images--single')}>
            {block.items.map(({ attachment, caption }) =>
              mediaOf(attachment) === 'video' ? (
                <figure key={attachment.id} className="brief-image brief-image--video">
                  <VideoPlayer src={attachment.url} name={attachment.name} />
                  {caption && <figcaption>{caption}</figcaption>}
                </figure>
              ) : (
              <BriefImage
                key={attachment.id}
                src={attachment.url}
                alt={caption ?? attachment.name}
                caption={caption}
                onOpen={() => openLightbox({ src: attachment.url, alt: caption ?? attachment.name, caption }, block.items.filter((i) => mediaOf(i.attachment) !== 'video').map((i) => ({ src: i.attachment.url, alt: i.caption ?? i.attachment.name, caption: i.caption })))}
              />
              ),
            )}
          </div>
        </Section>
      )
  }
}

/** Tallest a brief image shows; match .brief-image img. */
const BRIEF_IMAGE_HEIGHT = 360

/** One image of the brief's gallery; a device's screenshot shows inside the device. */
function BriefImage({ src, alt, caption, onOpen }: { src: string; alt: string; caption?: string; onOpen: () => void }) {
  const [device, onLoad] = useDeviceScreen(src)
  const image = <img src={src} alt={alt} onLoad={onLoad} />
  return (
    <figure className={cx('brief-image', device && 'brief-image--device')}>
      <button type="button" onClick={onOpen} style={device ? { width: `min(100%, ${Math.round(BRIEF_IMAGE_HEIGHT * device.ratio)}px)` } : undefined}>
        {device ? (
          <DeviceFrame match={device.match} screen={device.screen}>
            {image}
          </DeviceFrame>
        ) : (
          image
        )}
      </button>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  )
}
