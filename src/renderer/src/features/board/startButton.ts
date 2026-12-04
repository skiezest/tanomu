import type { StatusCategory } from '@shared/types'

/**
 * Whether the sidebar's Start / Run again button steps back to secondary. In review the result's Approve is the
 * screen's one loud button; once a task is done or canceled, running it again is the lesser choice too.
 */
export function quietAgentAction(category: StatusCategory | undefined): boolean {
  return category === 'review' || category === 'done' || category === 'canceled'
}
