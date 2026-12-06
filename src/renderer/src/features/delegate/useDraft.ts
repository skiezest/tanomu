import { useCallback } from 'react'
import { create } from 'zustand'
import type { Attachment } from '@shared/types'
import { attachFiles, useAttachFiles } from '@/features/board/useAttachFiles'
import { useLinks } from '@/features/links'
import { useScop } from '@/state/store'

/** Kept outside the component, so a message half written survives moving the Delegate between the window and the dock. */
const useDraftStore = create<{ text: string; files: Attachment[] }>(() => ({ text: '', files: [] }))
const setText = (text: string) => useDraftStore.setState({ text })
const setFiles = (fn: (files: Attachment[]) => Attachment[]) => useDraftStore.setState((s) => ({ files: fn(s.files) }))

/** Quotes a passage in the message being written (⌘J with text selected in a note), after what's typed already. */
export function quoteInDraft(text: string) {
  const quote = text
    .split('\n')
    .map((line) => `> ${line}`.trimEnd())
    .join('\n')
  const current = useDraftStore.getState().text.trimEnd()
  setText(current ? `${current}\n\n${quote}\n\n` : `${quote}\n\n`)
}

/** Adds files to the message being written from outside the Delegate, e.g. dropped on its row in the sidebar. */
export async function addDraftFiles(files: File[]) {
  const added = await attachFiles(useScop.getState().activeProjectId, files)
  setFiles((current) => [...current, ...added])
}

/** The message being written to the Delegate: text plus files (droppable anywhere on the island) and the Linear and Slack links in it. */
export function useDraft() {
  const text = useDraftStore((s) => s.text)
  const files = useDraftStore((s) => s.files)
  // Files land in the active project's store; tasks in other projects still reference them by URL.
  const projectId = useScop((s) => s.activeProjectId)
  const attach = useAttachFiles(projectId)
  // Linear and Slack links in the text are read as they appear.
  const links = useLinks(text, projectId)

  const addFiles = useCallback(
    async (list: File[]) => {
      const added = await attach(list)
      setFiles((current) => [...current, ...added])
    },
    [attach],
  )

  return {
    text,
    setText,
    files,
    links,
    addFiles,
    removeFile: (id: string) => setFiles((list) => list.filter((f) => f.id !== id)),
    clear: () => {
      useDraftStore.setState({ text: '', files: [] })
      links.clear()
    },
    isEmpty: !text.trim() && files.length === 0,
  }
}

export type Draft = ReturnType<typeof useDraft>
