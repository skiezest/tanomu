import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { AlertCircle, AlertTriangle, Check, CheckCircle2, Info } from '@/ds/icons'
import { answersOnPick, canPress, isInput, type InputBlock, type Snippet, type SnippetAction, type SnippetBlock, type SnippetTone } from '@shared/snippets'
import { Button, Morph, cx, formatShortcut } from '@/ds'
import { Markdown } from '@/features/board/Markdown'
import { setAll, togglePick, usePicks } from './answer'
import './Snippet.css'

/** The primary action's key while focus is inside the snippet. */
export const SNIPPET_SEND_BINDING = 'mod+enter'

interface SnippetViewProps {
  snippet: Snippet
  /** Where its ticks are kept (see answer.ts). */
  draftKey: string
  /** Sends the answer: the action's index (-1 for a picked card) and what was picked. Without it the snippet is read-only. */
  onAnswer?: (action: number, picks: Record<string, number[]>) => void
  /** Picks to show instead of the stored ones: for a demo that plays the ticks itself. */
  picks?: Record<string, number[]>
  className?: string
}

/**
 * A snippet an agent sent, drawn with Scop's own parts. It is only data (see
 * shared/snippets.ts): text goes through the app's Markdown, without images,
 * and the only things it can do are tick, pick and press, which come back to
 * the agent as the user's message. Once answered it shows what was sent.
 */
export function SnippetView({ snippet, draftKey, onAnswer, picks: shown, className }: SnippetViewProps) {
  const stored = usePicks(draftKey, snippet)
  const picks = shown ?? stored
  const answered = !!snippet.answer
  const live = !!onAnswer && !answered
  const titleId = useId()
  const onPick = answersOnPick(snippet)

  const toggle = (blockIndex: number, itemIndex: number) => {
    if (!live) return
    if (onPick) {
      onAnswer!(-1, { [blockIndex]: [itemIndex] })
      return
    }
    togglePick(draftKey, snippet, blockIndex, itemIndex)
  }
  const press = (index: number) => live && canPress(snippet, picks, index) && onAnswer!(index, picks)
  const primary = snippet.actions.findIndex((a) => a.style !== 'secondary')

  const onKeyDown = (event: KeyboardEvent) => {
    // ⌘↵ presses the main button from anywhere inside the snippet, like sending from a reply box.
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || !live || primary < 0) return
    event.preventDefault()
    event.stopPropagation()
    press(primary)
  }

  return (
    <section
      className={cx('snippet', className)}
      data-answered={answered || undefined}
      data-live={live || undefined}
      aria-labelledby={snippet.title ? titleId : undefined}
      aria-label={snippet.title ? undefined : 'Snippet'}
      onKeyDown={onKeyDown}
      // Clicks inside act on the snippet only: never open a card or start a drag around it.
      onPointerDown={(event) => event.stopPropagation()}
      tabIndex={-1}
    >
      {snippet.title && (
        <header className="snippet__head">
          <h3 id={titleId} className="snippet__title">
            {snippet.title}
          </h3>
        </header>
      )}
      <div className="snippet__body">
        {snippet.blocks.map((block, i) => (
          <Block key={i} block={block} index={i} picks={picks[i] ?? []} live={live} onPick={onPick} toggle={toggle} draftKey={draftKey} snippet={snippet} />
        ))}
      </div>
      <Footer snippet={snippet} picks={picks} live={live} primary={primary} press={press} />
    </section>
  )
}

interface BlockProps {
  block: SnippetBlock
  index: number
  picks: number[]
  live: boolean
  onPick: boolean
  toggle: (block: number, item: number) => void
  draftKey: string
  snippet: Snippet
}

function Block(props: BlockProps) {
  const { block } = props
  switch (block.type) {
    case 'text':
      return (
        <Section title={block.title}>
          <Markdown text={block.markdown} className="snippet-text" noImages />
        </Section>
      )
    case 'callout':
      return (
        <div className={cx('snippet-callout', `snippet-callout--${block.tone}`)} role={block.tone === 'danger' || block.tone === 'warning' ? 'note' : undefined}>
          <span className="snippet-callout__icon" aria-hidden>
            {TONE_ICON[block.tone]}
          </span>
          <Markdown text={block.markdown} className="snippet-callout__text" noImages />
        </div>
      )
    case 'stats':
      return (
        // Up to four in a row; five or six as two rows of three.
        <dl className="snippet-stats" data-count={block.items.length} style={{ ['--snippet-stats' as string]: block.items.length > 4 ? 3 : block.items.length }}>
          {block.items.map((item, i) => (
            <div key={i} className="snippet-stat">
              <dt className="snippet-stat__label">{item.label}</dt>
              <dd className="snippet-stat__value">
                <Morph>{item.value}</Morph>
              </dd>
              {item.detail && <dd className="snippet-stat__detail">{item.detail}</dd>}
            </div>
          ))}
        </dl>
      )
    case 'table':
      return (
        <Section title={block.title}>
          <div className="snippet-table__wrap" tabIndex={0} role="region" aria-label={block.title ?? 'Table'}>
            <table className="snippet-table">
              <thead>
                <tr>
                  {block.columns.map((column, i) => (
                    <th key={i} scope="col">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td key={c}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )
    case 'bars': {
      const max = Math.max(...block.items.map((item) => item.value), 1)
      return (
        <Section title={block.title}>
          <ul className="snippet-bars">
            {block.items.map((item, i) => (
              <li key={i} className="snippet-bar" title={item.detail}>
                <span className="snippet-bar__label">{item.label}</span>
                <span className="snippet-bar__track" aria-hidden>
                  <span className="snippet-bar__fill" style={{ width: `${Math.max((item.value / max) * 100, 1.5)}%` }} />
                </span>
                <span className="snippet-bar__value">
                  {item.value.toLocaleString('en-US')}
                  {block.unit ? ` ${block.unit}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )
    }
    case 'checklist':
      return <Checklist {...props} block={block} />
    case 'options':
      return <Options {...props} block={block} />
  }
}

const TONE_ICON: Record<SnippetTone, ReactNode> = {
  neutral: <Info size={14} />,
  success: <CheckCircle2 size={14} />,
  warning: <AlertTriangle size={14} />,
  danger: <AlertCircle size={14} />,
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="snippet-section">
      {title && <h4 className="snippet-section__title">{title}</h4>}
      {children}
    </div>
  )
}

/** Items to tick: native checkboxes (Space ticks, VoiceOver reads them as such), drawn as Scop's boxes. */
function Checklist({ block, index, picks, live, toggle, draftKey, snippet }: BlockProps & { block: Extract<InputBlock, { type: 'checklist' }> }) {
  const all = picks.length === block.items.length
  const legend = block.title ?? 'Items'
  return (
    <fieldset className="snippet-section snippet-fieldset" disabled={!live}>
      {/* The legend names the group for VoiceOver; the row below is what shows, so the title and "Select all" share a line. */}
      <legend className="sr-only">{legend}</legend>
      {(block.title || (live && block.items.length > 2)) && (
        <div className="snippet-section__head">
          {block.title && (
            <span className="snippet-section__title" aria-hidden>
              {block.title}
            </span>
          )}
          {live && block.items.length > 2 && (
            <button type="button" className="snippet-section__all" onClick={() => setAll(draftKey, snippet, index, !all)}>
              {all ? 'Clear all' : 'Select all'}
            </button>
          )}
        </div>
      )}
      <div className="snippet-rows">
        {block.items.map((item, i) => {
          const on = picks.includes(i)
          return (
            <label key={i} className="snippet-row" data-on={on || undefined} data-item={`${index}.${i}`}>
              <input type="checkbox" className="snippet-row__input" checked={on} onChange={() => toggle(index, i)} />
              <span className="snippet-box" aria-hidden>
                {on && <Check />}
              </span>
              <span className="snippet-row__text">
                <span className="snippet-row__label">{item.label}</span>
                {item.detail && <span className="snippet-row__detail">{item.detail}</span>}
              </span>
              {item.meta && <span className="snippet-row__meta">{item.meta}</span>}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

/**
 * Options as cards. When picking one is the answer, they are buttons that send
 * at once (Enter or a click), so arrowing through them never answers by
 * accident; otherwise radio buttons or checkboxes that wait for the footer's
 * button.
 */
function Options({ block, index, picks, live, onPick, toggle }: BlockProps & { block: Extract<InputBlock, { type: 'options' }> }) {
  const name = useId()
  const legend = block.title ?? (block.multiple ? 'Choose any' : 'Choose one')
  const card = (item: (typeof block.items)[number], i: number) => (
    <>
      <span className={cx('snippet-box', !block.multiple && 'snippet-box--round')} aria-hidden>
        {picks.includes(i) && (block.multiple ? <Check /> : <span className="snippet-box__dot" />)}
      </span>
      <span className="snippet-card__text">
        <span className="snippet-card__top">
          <span className="snippet-card__label">{item.label}</span>
          {item.meta && <span className="snippet-card__meta">{item.meta}</span>}
        </span>
        {item.description && <span className="snippet-card__description">{item.description}</span>}
        {item.detail && <span className="snippet-card__detail">{item.detail}</span>}
      </span>
    </>
  )
  return (
    <fieldset className="snippet-section snippet-fieldset" disabled={!live}>
      <legend className="sr-only">{legend}</legend>
      {block.title && (
        <span className="snippet-section__title" aria-hidden>
          {block.title}
        </span>
      )}
      <div className="snippet-cards" data-count={Math.min(block.items.length, 3)}>
        {block.items.map((item, i) => {
          const on = picks.includes(i)
          return onPick ? (
            <button key={i} type="button" className="snippet-card" data-on={on || undefined} data-item={`${index}.${i}`} aria-pressed={on} onClick={() => toggle(index, i)}>
              {card(item, i)}
            </button>
          ) : (
            <label key={i} className="snippet-card" data-on={on || undefined} data-item={`${index}.${i}`}>
              <input type={block.multiple ? 'checkbox' : 'radio'} name={name} className="snippet-row__input" checked={on} onChange={() => toggle(index, i)} />
              {card(item, i)}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

const VARIANT: Record<SnippetAction['style'], 'primary' | 'danger' | 'secondary'> = { primary: 'primary', danger: 'danger', secondary: 'secondary' }

function Footer({ snippet, picks, live, primary, press }: { snippet: Snippet; picks: Record<string, number[]>; live: boolean; primary: number; press: (i: number) => void }) {
  const { answer } = snippet
  if (answer) {
    const action = snippet.actions[answer.action]
    return (
      <footer className="snippet__foot snippet__foot--sent" role="status">
        <Check size={12} className="snippet__sent-icon" aria-hidden />
        <span className="snippet__sent">{action ? <>You chose <strong>{action.label}</strong></> : 'Sent'}</span>
      </footer>
    )
  }
  if (!snippet.actions.length) return null
  const inputs = snippet.blocks.filter(isInput)
  const picked = snippet.blocks.reduce((n, block, i) => n + (isInput(block) ? (picks[i] ?? []).length : 0), 0)
  const total = inputs.reduce((n, block) => n + block.items.length, 0)
  const waiting = primary >= 0 && !canPress(snippet, picks, primary)
  return (
    <footer className="snippet__foot">
      {inputs.length > 0 && (
        <span className="snippet__hint" aria-live="polite">
          <Morph>{waiting ? 'Pick at least one' : inputs.some((b) => b.type === 'checklist') ? `${picked} of ${total} selected` : ''}</Morph>
        </span>
      )}
      <div className="snippet__actions">
        {snippet.actions.map((action, i) => (
          <Button
            key={i}
            size="sm"
            variant={VARIANT[action.style]}
            data-action={i}
            disabled={!live || !canPress(snippet, picks, i)}
            shortcut={i === primary && live ? formatShortcut(SNIPPET_SEND_BINDING).join('') : undefined}
            onClick={() => press(i)}
          >
            <Morph>{action.label}</Morph>
          </Button>
        ))}
      </div>
    </footer>
  )
}
