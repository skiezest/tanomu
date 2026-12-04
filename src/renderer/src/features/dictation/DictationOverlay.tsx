import { useLayoutEffect, useRef, type RefObject } from 'react'
import { subscribeVoiceLevel } from './levels'
import type { Dictation } from './useDictation'
import './DictationOverlay.css'

/** Text metrics the overlay takes from its field, so every word lands where the field would draw it. */
const MIRRORED = [
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontFeatureSettings', 'fontVariationSettings', 'lineHeight',
  'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform', 'tabSize', 'boxSizing',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
] as const

/** Splits text into words, each carrying the whitespace before it. */
const wordsOf = (text: string) => text.match(/\s*\S+/g) ?? []

/**
 * A key per word that survives the word growing as it's heard ("col", "colum",
 * "columns") so it fades in once, and changes when the recognizer replaces it
 * with a different word, so the correction fades in too.
 */
function useWordKeys(words: string[]): string[] {
  const seen = useRef<{ word: string; generation: number }[]>([])
  const keys = words.map((raw, index) => {
    const word = raw.trim().toLowerCase().replace(/[^\p{L}\p{N}]+$/u, '')
    const previous = seen.current[index]
    const kept = previous && (word.startsWith(previous.word) || previous.word.startsWith(word))
    const generation = kept ? previous.generation : (previous?.generation ?? 0) + 1
    seen.current[index] = { word, generation }
    return `${index}:${generation}`
  })
  seen.current.length = words.length
  return keys
}

/**
 * Live dictation drawn over a text field: words fade in out of a soft blur as
 * they're heard, the last few stay dim until the recognizer settles them, and a
 * caret blinks where the next word goes. The field keeps the real text, focus
 * and layout underneath; it only hides its own glyphs while this shows.
 */
export function DictationOverlay({ field, dictation, value }: { field: RefObject<HTMLTextAreaElement | HTMLInputElement | null>; dictation: Dictation; value: string }) {
  const overlay = useRef<HTMLDivElement>(null)
  const range = dictation.range
  const intact = range !== undefined && range.end <= value.length && range.start <= range.end

  useLayoutEffect(() => {
    const el = field.current
    const layer = overlay.current
    if (!el || !layer || !intact) return
    el.dataset.dictating = ''
    const place = () => {
      const parent = layer.offsetParent ?? document.body
      const box = el.getBoundingClientRect()
      const frame = parent.getBoundingClientRect()
      const style = getComputedStyle(el)
      for (const key of MIRRORED) layer.style[key] = style[key]
      layer.style.left = `${box.left - frame.left + parent.scrollLeft - parent.clientLeft}px`
      layer.style.top = `${box.top - frame.top + parent.scrollTop - parent.clientTop}px`
      layer.style.width = `${box.width}px`
      layer.style.height = `${box.height}px`
      layer.scrollTop = el.scrollTop
    }
    place()
    const resize = new ResizeObserver(place)
    resize.observe(el)
    el.addEventListener('scroll', place)
    return () => {
      resize.disconnect()
      el.removeEventListener('scroll', place)
      delete el.dataset.dictating
    }
  })

  const words = intact ? wordsOf(value.slice(range.start, range.end)) : []
  const keys = useWordKeys(words)
  // The caret's glow follows the voice, eased so it swells and settles rather than flickers.
  useLayoutEffect(() => {
    const layer = overlay.current
    if (!layer || !intact) return
    let shown = 0
    let target = 0
    let frame = 0
    const tick = () => {
      shown += (target - shown) * 0.25
      layer.style.setProperty('--voice-level', shown.toFixed(3))
      frame = requestAnimationFrame(tick)
    }
    const unsubscribe = subscribeVoiceLevel((level) => (target = level))
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      unsubscribe()
    }
  }, [intact])

  if (!intact) return null
  const firstInterim = words.length - range.interim

  return (
    <div ref={overlay} className="dictation-overlay" aria-hidden>
      {value.slice(0, range.start)}
      {words.map((word, index) => (
        <span key={keys[index]} className="dictation-overlay__word" data-interim={index >= firstInterim ? '' : undefined}>
          {word}
        </span>
      ))}
      <span className="dictation-overlay__caret" data-waiting={dictation.status === 'starting' ? '' : undefined} />
      {value.slice(range.end)}
      {/* A trailing newline needs something after it to take up its line, as in the field. */}
      {value.endsWith('\n') && '​'}
    </div>
  )
}
