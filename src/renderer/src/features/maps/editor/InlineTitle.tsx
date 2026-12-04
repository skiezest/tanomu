import { useState } from 'react'
import { TextArea } from '@/ds'
import './InlineTitle.css'

interface InlineTitleProps {
  title: string
  /** Notes rename by their title; skills and CLAUDE.md keep their file names. */
  editable: boolean
  onRename: (name: string) => void
  /** Enter or ↓ at the end hands over to the note body. */
  onDone: () => void
}

/** Obsidian's inline title: the note's name as its first line, editable to rename the file. */
export function InlineTitle({ title, editable, onRename, onDone }: InlineTitleProps) {
  const [value, setValue] = useState(title)
  if (!editable) return <h1 className="maps-title">{title}</h1>

  const commit = () => {
    const next = value.trim()
    if (next && next !== title) onRename(next)
    else setValue(title)
  }

  return (
    <TextArea
      bare
      rows={1}
      className="maps-title"
      aria-label="Note title"
      data-keeps-text
      spellCheck={false}
      value={value}
      onChange={(event) => setValue(event.target.value.replace(/\n/g, ''))}
      onBlur={commit}
      onKeyDown={(event) => {
        const atEnd = event.currentTarget.selectionStart === value.length
        if (event.key === 'Enter' || (event.key === 'ArrowDown' && atEnd)) {
          event.preventDefault()
          onDone()
        } else if (event.key === 'Escape') {
          setValue(title)
          event.currentTarget.blur()
        }
      }}
    />
  )
}
