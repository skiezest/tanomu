import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import CodeMirror, { EditorView, placeholder, type ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { refreshWikiLinks, scopEditorTheme, scopHighlighting, wikiExtensions, type WikiContext } from './wikiExtensions'
import { livePreview } from './livePreview'
import { consumeEditorFocus } from './focusRequest'
import '@/features/board/codeBlock.css'
import './MarkdownEditor.css'

export interface MarkdownEditorHandle {
  /** Focuses the editor with the cursor at the start of the note. */
  focusStart(): void
}

interface MarkdownEditorProps {
  value: string
  onChange: (value: string) => void
  wiki: WikiContext
  /** Changes whenever link resolution may have changed (files added, renamed). */
  linkVersion: unknown
}

const setup = {
  lineNumbers: false,
  foldGutter: false,
  highlightActiveLine: false,
  highlightActiveLineGutter: false,
  highlightSelectionMatches: false,
  bracketMatching: false,
  autocompletion: false,
  crosshairCursor: false,
  rectangularSelection: false,
  indentOnInput: false,
  foldKeymap: false,
  lintKeymap: false,
}

/** CodeMirror 6 markdown editor in live preview, dressed in Scop tokens, with [[wiki link]] support. */
export const MarkdownEditor = forwardRef<MarkdownEditorHandle, MarkdownEditorProps>(function MarkdownEditor(
  { value, onChange, wiki, linkVersion },
  handle,
) {
  const ref = useRef<ReactCodeMirrorRef>(null)
  const [autoFocus] = useState(consumeEditorFocus)
  const wikiRef = useRef(wiki)
  wikiRef.current = wiki

  useImperativeHandle(handle, () => ({
    focusStart() {
      const view = ref.current?.view
      if (!view) return
      view.focus()
      view.dispatch({ selection: { anchor: 0 }, scrollIntoView: true })
    },
  }))

  const extensions = useMemo(
    () => [
      markdown({ base: markdownLanguage }),
      EditorView.lineWrapping,
      scopEditorTheme,
      scopHighlighting,
      livePreview,
      placeholder('Start writing… Type [[ to link a note.'),
      ...wikiExtensions(() => wikiRef.current),
    ],
    [],
  )

  useEffect(() => {
    ref.current?.view?.dispatch({ effects: refreshWikiLinks.of(null) })
  }, [linkVersion])

  return (
    <CodeMirror
      ref={ref}
      className="maps-cm"
      data-keeps-text
      value={value}
      onChange={onChange}
      extensions={extensions}
      basicSetup={setup}
      theme="none"
      autoFocus={autoFocus}
      indentWithTab={false}
    />
  )
})
