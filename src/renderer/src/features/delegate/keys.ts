import type { KeyboardEvent } from 'react'
import { chordFromEvent } from '@/ds'

/**
 * Keydown handler for a reply box: ↵ (or ⌘↵) sends, ⇧↵ starts a new line, Esc leaves the field.
 * With `sendNow`, ⌘⇧↵ sends straight away, interrupting the agent; when it has nothing to send it
 * returns false and the keys go on to the app (which sends the first queued message now).
 */
export function replyKeys(send: () => void, sendNow?: () => boolean) {
  return (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (sendNow && chordFromEvent(event.nativeEvent) === 'mod+shift+enter') {
      if (sendNow()) {
        event.preventDefault()
        event.stopPropagation()
      }
      return
    }
    const plainEnter = event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && !event.nativeEvent.isComposing
    if (plainEnter || chordFromEvent(event.nativeEvent) === 'mod+enter') {
      event.preventDefault()
      event.stopPropagation()
      send()
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      event.currentTarget.blur()
    }
  }
}
