import { useState, type KeyboardEvent } from 'react'
import { ArrowRight, Check, PenLine } from '@/ds/icons'
import type { ID, QuestionOption } from '@shared/types'
import { Button, TextArea, cx, isTypingTarget } from '@/ds'
import { clearPicks, togglePick, usePicks } from './picks'
import { answerText, SKIPPED_ANSWER } from './question'
import './ChoiceList.css'

/** Clicks inside the list act on the list only: they never open the card or start a drag. */
const contain = { onPointerDown: (e: { stopPropagation(): void }) => e.stopPropagation() }

interface ChoiceListProps {
  /** The question's id: ticks are kept under it, so every view of the question agrees. */
  id: ID
  options: QuestionOption[]
  /** Several can be picked: rows tick, and Done sends them together. */
  multiple?: boolean
  onAnswer: (text: string) => void
  /** Typing an answer happens elsewhere (the card's reply box). Without it, "Something else" opens a field here. */
  onReply?: () => void
  /** Offer Skip, which tells the agent to use its judgment. */
  skippable?: boolean
  /** The number keys pick here (on the board, where they work without focus). */
  numbered?: boolean
  className?: string
}

/**
 * A question's answers as a list to pick from. One row per answer with its
 * number key, label and a line on what it means. With one answer to give, a
 * click sends it; with several, rows tick and Done sends them. "Something else"
 * takes a typed answer, alone or alongside the ticks. No row is pre-emphasised:
 * the agent's first guess isn't a default.
 */
export function ChoiceList({ id, options, multiple = false, onAnswer, onReply, skippable, numbered, className }: ChoiceListProps) {
  const picked = usePicks((all) => all[id]) ?? []
  const [typing, setTyping] = useState(false)
  const [other, setOther] = useState('')
  if (!options.length && !onReply && !skippable) return null

  const send = (text: string) => {
    if (!text) return
    clearPicks(id)
    setOther('')
    setTyping(false)
    onAnswer(text)
  }
  const done = () => send(answerText(picked.map((i) => options[i].label), other))
  const choose = (index: number) => (multiple ? togglePick(id, index) : send(options[index].label))
  const canSend = picked.length > 0 || !!other.trim()

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return
    const index = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1
    if (index < 0 || index >= options.length) return
    event.preventDefault()
    choose(index)
  }

  return (
    <div className={cx('choice-list', className)} role="group" onKeyDown={onKeyDown} {...contain}>
      <div className="choice-list__options">
        {options.map((option, i) => {
          const on = picked.includes(i)
          return (
            <button
              key={`${i}:${option.label}`}
              type="button"
              className="choice"
              aria-pressed={multiple ? on : undefined}
              data-picked={on || undefined}
              title={option.description ? `${option.label}: ${option.description}` : option.label}
              onClick={(event) => {
                event.stopPropagation()
                choose(i)
              }}
            >
              <span className={cx('choice__key', multiple && 'choice__key--box')} data-live={numbered || undefined}>
                {on ? <Check aria-hidden /> : i + 1}
              </span>
              <span className="choice__text">
                <span className="choice__label">{option.label}</span>
                {option.description && <span className="choice__description">{option.description}</span>}
              </span>
              {!multiple && <ArrowRight className="choice__go" aria-hidden />}
            </button>
          )
        })}
        {typing ? (
          <div className="choice choice--field">
            <span className="choice__key">
              <PenLine aria-hidden />
            </span>
            <TextArea
              bare
              autoFocus
              rows={1}
              className="choice__input"
              placeholder={multiple ? 'Add something else…' : 'Something else…'}
              value={other}
              onChange={(e) => setOther(e.target.value)}
              onBlur={() => !other.trim() && setTyping(false)}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  if (multiple) done()
                  else send(other.trim())
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  setOther('')
                  setTyping(false)
                }
              }}
            />
            {!multiple && (
              <Button size="sm" variant={other.trim() ? 'primary' : 'ghost'} disabled={!other.trim()} onClick={() => send(other.trim())} className="choice__send">
                Send
              </Button>
            )}
          </div>
        ) : (
          (onReply || options.length > 0) && (
            <button
              type="button"
              className="choice choice--other"
              onClick={(event) => {
                event.stopPropagation()
                if (onReply && !multiple) onReply()
                else setTyping(true)
              }}
            >
              <span className="choice__key">
                <PenLine aria-hidden />
              </span>
              <span className="choice__text">
                <span className="choice__label">{other.trim() ? other.trim() : 'Something else…'}</span>
              </span>
            </button>
          )
        )}
      </div>
      {(multiple || skippable) && (
        <div className="choice-list__footer">
          {multiple && <span className="choice-list__hint">{picked.length ? `${picked.length} picked` : 'Choose all that apply'}</span>}
          {skippable && (
            <Button size="sm" variant="ghost" className="choice-list__skip" onClick={() => send(SKIPPED_ANSWER)} title="Tell the agent to use its judgment">
              Skip
            </Button>
          )}
          {multiple && (
            <Button size="sm" variant="primary" disabled={!canSend} onClick={done}>
              Done
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
