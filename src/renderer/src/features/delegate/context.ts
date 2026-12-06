import { useMemo } from 'react'
import { create } from 'zustand'
import { dirName, fileName, isSkillFile, stripExtension } from '@/features/maps/links'
import { selectedNoteText } from '@/features/maps'
import { taskKey, useScop, type ScopState } from '@/state/store'
import { showDelegate } from '@/state/strip'
import { quoteInDraft } from './useDraft'

/**
 * What the Delegate is told you're looking at, shown as a chip in its message box so "this note" is safe
 * to say (Linear's "use as context", Notion's current page: knowledge/research/chat-ux.md). The chip can
 * leave it out of the next message; it comes back once that's sent, or when you open something else.
 */
export interface ViewContext {
  /** Changes when you open something else. */
  key: string
  label: string
  /** Where it is: the map, for a note. */
  detail?: string
  kind: 'note' | 'map' | 'task'
}

const useLeftOut = create<{ key?: string }>(() => ({}))

/** What you have open, as the chip names it; nothing for views that aren't one thing. */
export function useViewContext(): ViewContext | undefined {
  // Selected as a string, so the chip renders again only when what's open changes.
  const encoded = useScop((s) => {
    const context = contextOf(s)
    return context ? JSON.stringify(context) : ''
  })
  return useMemo(() => (encoded ? (JSON.parse(encoded) as ViewContext) : undefined), [encoded])
}

function contextOf(s: ScopState): ViewContext | undefined {
  const project = s.projects.find((p) => p.id === s.activeProjectId)
  const { view } = s
  if (view.kind === 'maps') {
    const map = project?.maps.find((m) => m.id === view.mapId)
    if (!map) return undefined
    if (!view.path) return { key: `map:${map.id}`, label: map.name, kind: 'map' }
    return { key: `note:${map.id}:${view.path}`, label: noteLabel(view.path), detail: map.name, kind: 'note' }
  }
  if (view.kind === 'task') {
    const task = s.tasks.find((t) => t.id === view.taskId)
    return task && project ? { key: `task:${task.id}`, label: taskKey(project, task), detail: task.title, kind: 'task' } : undefined
  }
  return undefined
}

/** Whether the chip for `key` was taken out of the next message. */
export const useLeftOutOf = (key: string | undefined) => useLeftOut((s) => !!key && s.key === key)
export const isLeftOut = (key: string | undefined) => !!key && useLeftOut.getState().key === key
export const leaveOut = (key: string) => useLeftOut.setState({ key })
/** Back in: after a message is sent, or on the chip's + . */
export const putBack = () => useLeftOut.setState({ key: undefined })

/**
 * ⌘J with text selected in a note: the Delegate opens with the passage quoted in its message box, ready
 * for what you want done with it. Returns false when nothing is selected, so ⌘J only toggles.
 */
export function askAboutSelection(): boolean {
  const quote = selectedNoteText()
  if (!quote) return false
  quoteInDraft(quote)
  putBack()
  showDelegate()
  // The box may only now be mounting; put the caret after the quote once it's there.
  requestAnimationFrame(() => {
    const box = document.querySelector<HTMLTextAreaElement>('.delegate-composer__input')
    box?.focus()
    box?.setSelectionRange(box.value.length, box.value.length)
  })
  return true
}

/** "index" for index.md, the folder for a skill's SKILL.md. */
function noteLabel(path: string): string {
  return isSkillFile(path) ? fileName(dirName(path)) || 'SKILL' : stripExtension(fileName(path))
}
