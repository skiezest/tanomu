import { create } from 'zustand'
import type { ID } from '@shared/types'

/**
 * Answers ticked so far on questions that take several, by question id. Shared
 * so the board's number keys and the list under the pointer tick the same boxes.
 * Not persisted: a reload starts the question over.
 */
export const usePicks = create<Record<ID, number[]>>(() => ({}))

export function togglePick(questionId: ID, index: number) {
  usePicks.setState((all) => {
    const picked = all[questionId] ?? []
    return { [questionId]: picked.includes(index) ? picked.filter((i) => i !== index) : [...picked, index].sort((a, b) => a - b) }
  })
}

export function clearPicks(questionId: ID) {
  const { [questionId]: _cleared, ...rest } = usePicks.getState()
  usePicks.setState(rest, true)
}
