import type { ID, Project, Task } from '@shared/types'
import { questionOf, type Question } from '../board/question'

/**
 * New questions from task agents. The question itself lives in the task's
 * thread (see board/question.ts): the Delegate's inbox, the board card and the
 * ticket all read the same object, so answering it anywhere settles it
 * everywhere. This only finds the ones the user hasn't been told about. Pure.
 */

export { answerOf, questionOf, type Question } from '../board/question'

/** Questions from tasks waiting on the user whose entry isn't in `seen` yet. */
export function newQuestions(tasks: Task[], projects: Project[], seen: ReadonlySet<ID>): Question[] {
  const inputStatuses = new Set(projects.flatMap((p) => p.statuses.filter((s) => s.category === 'input').map((s) => s.id)))
  return tasks.flatMap((task) => {
    if (!inputStatuses.has(task.statusId)) return []
    const question = questionOf(task)
    return question && !seen.has(question.entryId) ? [question] : []
  })
}
