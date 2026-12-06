import { EditorView } from '@uiw/react-codemirror'

/** Longest passage ⌘J hands the Delegate as a quote; past it, the start of the passage and an ellipsis. */
const MAX_QUOTE = 1200

/**
 * The text selected in the note editor, if the keyboard is in one and something is selected: what ⌘J
 * hands the Delegate as a quote, the way Linear sends a selection to its agent.
 */
export function selectedNoteText(): string | undefined {
  const editor = document.activeElement?.closest('.maps-cm .cm-editor')
  const view = editor instanceof HTMLElement ? EditorView.findFromDOM(editor) : null
  if (!view) return undefined
  const text = view.state.selection.ranges.map((range) => view.state.sliceDoc(range.from, range.to)).filter(Boolean).join('\n…\n').trim()
  if (!text) return undefined
  return text.length > MAX_QUOTE ? `${text.slice(0, MAX_QUOTE).trimEnd()}…` : text
}
