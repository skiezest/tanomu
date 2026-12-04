import { useEffect } from 'react'
import { chordFromEvent, isTypingTarget } from '@/ds'
import { bindingFor, commandFor, commands } from './commands'

const SEQUENCE_TIMEOUT = 900

/**
 * Global keyboard handling. Supports chords ("mod+k") and Linear-style sequences
 * ("g b"). Single-key bindings without modifiers are ignored while typing.
 */
export function useShortcuts() {
  useEffect(() => {
    let pending: string | null = null
    let timer: number | undefined

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      const chord = chordFromEvent(event)
      if (['meta', 'shift', 'alt', 'control'].includes(chord.split('+').pop()!)) return

      const typing = isTypingTarget(event.target)
      // Shift with a letter or digit types a capital or a symbol, so it counts as no modifier while typing.
      const hasModifier = chord.includes('+') && !/^shift\+.$/.test(chord)
      const candidates = [pending ? `${pending} ${chord}` : null, chord].filter(Boolean) as string[]

      for (const candidate of candidates) {
        const command = commandFor(candidate, typing)
        if (!command) continue
        if (typing && !hasModifier && candidate !== 'escape') return
        event.preventDefault()
        pending = null
        command.run()
        return
      }

      // Start a sequence if some binding begins with this key.
      if (!typing && !hasModifier && commands.some((c) => bindingFor(c)?.startsWith(`${chord} `))) {
        pending = chord
        window.clearTimeout(timer)
        timer = window.setTimeout(() => (pending = null), SEQUENCE_TIMEOUT)
        return
      }
      pending = null
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
