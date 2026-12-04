import { useSyncExternalStore, type ComponentType } from 'react'
import type { Project, Task } from '@shared/types'

/**
 * Sections other features add to the Review screen, between the evidence and
 * the diff. The agent's proposed mind-map note updates register here (id
 * "note-proposals"), so a reviewer accepts the code and the learnings in one pass:
 *
 *   registerReviewSection({ id: 'note-proposals', order: 10, Component: ReviewNoteProposals })
 *
 * A section renders nothing (returns null) when it has nothing for the task.
 */

export interface ReviewSectionProps {
  task: Task
  project: Project
}

export interface ReviewSection {
  id: string
  /** Lower comes first. */
  order: number
  Component: ComponentType<ReviewSectionProps>
}

let sections: ReviewSection[] = []
const listeners = new Set<() => void>()

/** Adds (or replaces, by id) a section. Returns a function that removes it. */
export function registerReviewSection(section: ReviewSection): () => void {
  sections = [...sections.filter((s) => s.id !== section.id), section].sort((a, b) => a.order - b.order)
  listeners.forEach((listener) => listener())
  return () => {
    sections = sections.filter((s) => s !== section)
    listeners.forEach((listener) => listener())
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** ── Slot: note proposals and any other registered sections render here. ── */
export function ReviewSections(props: ReviewSectionProps) {
  const current = useSyncExternalStore(subscribe, () => sections)
  return (
    <>
      {current.map(({ id, Component }) => (
        <Component key={id} {...props} />
      ))}
    </>
  )
}
