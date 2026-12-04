/** The dictated text currently in the field: where it starts and exactly what was inserted. */
export interface LiveText {
  start: number
  text: string
}

export interface Placed {
  value: string
  live: LiveText
  /** Where the caret goes: right after the words, before any spacer added after them. */
  caret: number
}

const isSpace = (char: string | undefined) => char === undefined || /\s/.test(char)

/**
 * Puts what was heard into `value`, replacing the previous partial of the same
 * utterance, and pads it with spaces so it never glues onto neighbouring words.
 * If the user changed the field under the live text, it starts afresh at `caret`.
 */
export function placeDictation(value: string, live: LiveText, heard: string, caret: number): Placed {
  const intact = live.start <= value.length && value.startsWith(live.text, live.start)
  const start = intact ? live.start : Math.min(Math.max(caret, 0), value.length)
  const end = start + (intact ? live.text.length : 0)
  const words = heard.trim()

  const before = value.slice(0, start)
  const after = value.slice(end)
  const lead = words && !isSpace(before.at(-1)) ? ' ' : ''
  const trail = words && !isSpace(after[0]) ? ' ' : ''
  const text = lead + words + trail

  return { value: before + text + after, live: { start, text }, caret: start + lead.length + words.length }
}

/** After an utterance is final, the next one starts at the caret with nothing live. */
export function settleDictation(placed: Placed): LiveText {
  return { start: placed.caret, text: '' }
}
