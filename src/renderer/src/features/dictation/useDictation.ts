import { useEffect, useRef, useState, type RefObject } from 'react'
import { registerDictationOwner, startDictation, stopDictation, type DictationOwner } from './session'
import { placeDictation, settleDictation, type LiveText } from './text'

export type DictationStatus = 'idle' | 'starting' | 'listening'

/** Where this session's words sit in the field's value, while dictating. */
export interface DictatedRange {
  start: number
  end: number
  /** How many of the last words are still being heard and may change. */
  interim: number
}

/** Words of the utterance still being heard that show as provisional. */
const INTERIM_WORDS = 2

export interface Dictation {
  status: DictationStatus
  /** This session's words in the field, for the live overlay; undefined while idle. */
  range?: DictatedRange
  toggle(): void
  /** Stops and drops words still on their way, e.g. once the message is sent. */
  cancel(): void
}

type TextField = HTMLTextAreaElement | HTMLInputElement

/**
 * Dictation into a controlled text field. Words stream in at the caret as they
 * are heard, keeping whatever was typed around them. Click again, press Esc or
 * the shortcut to stop. The shortcut starts it when focus is in the field, or
 * anywhere inside `scope` when given (a form whose description takes dictation).
 */
export function useDictation(
  field: RefObject<TextField | null>,
  value: string,
  setValue: (value: string) => void,
  scope?: RefObject<HTMLElement | null>,
): Dictation {
  const [status, setStatus] = useState<DictationStatus>('idle')
  const latest = useRef({ value, setValue })
  latest.current = { value, setValue }
  const live = useRef<LiveText>({ start: 0, text: '' })
  const [range, setRange] = useState<DictatedRange>()
  const discarding = useRef(false)

  const owner = useRef<DictationOwner>(null)
  owner.current ??= {
    field: () => scope?.current ?? field.current,
    toggle: () => toggle(),
    onText(heard, final) {
      if (discarding.current) return
      const el = field.current
      const placed = placeDictation(latest.current.value, live.current, heard, el?.selectionEnd ?? latest.current.value.length)
      live.current = final ? settleDictation(placed) : placed.live
      setRange((previous) => {
        // Words keep their place in the session's run unless the user moved the caret elsewhere.
        const start = previous && previous.start <= placed.live.start && previous.end >= placed.live.start - 1 ? previous.start : placed.live.start
        const words = heard.trim() ? heard.trim().split(/\s+/).length : 0
        return { start, end: placed.caret, interim: final ? 0 : Math.min(INTERIM_WORDS, words) }
      })
      latest.current.value = placed.value
      latest.current.setValue(placed.value)
      requestAnimationFrame(() => {
        if (el && document.activeElement === el) el.setSelectionRange(placed.caret, placed.caret)
      })
    },
    onEnd: () => {
      setStatus('idle')
      setRange(undefined)
    },
  }

  const statusRef = useRef(status)
  statusRef.current = status
  function toggle() {
    const self = owner.current!
    if (statusRef.current !== 'idle') return stopDictation(self)
    const el = field.current
    el?.focus()
    live.current = { start: el?.selectionEnd ?? latest.current.value.length, text: '' }
    setRange({ start: live.current.start, end: live.current.start, interim: 0 })
    discarding.current = false
    setStatus('starting')
    void startDictation(self).then((ok) => ok && setStatus('listening'))
  }

  useEffect(() => registerDictationOwner(owner.current!), [])

  // Esc stops dictation before it reaches the field or a dialog.
  useEffect(() => {
    if (status === 'idle') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      stopDictation(owner.current!)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [status])

  const cancel = () => {
    if (statusRef.current === 'idle') return
    discarding.current = true
    stopDictation(owner.current!)
  }

  return { status, range: status === 'idle' ? undefined : range, toggle, cancel }
}
