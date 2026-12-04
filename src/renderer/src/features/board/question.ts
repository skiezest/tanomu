import type { ID, QuestionChoices, QuestionOption, Task, ThreadEntry } from '@shared/types'
import { snippetSummary, type Snippet } from '@shared/snippets'

/**
 * One question object. When a task's agent stops to ask the user something, the
 * question lives in the task's thread (the agent's message) and nowhere else; the
 * board card, the ticket thread, the Delegate and the Agents view all read it from
 * there. The user's next message in the thread answers it, wherever it was typed,
 * so every view settles at once. Pure.
 */

export interface Question {
  taskId: ID
  /** The thread entry that asks: the agent's latest message, else the move to "input". */
  entryId: ID
  text: string
  /** The answers the agent offered as data, when it gave them that way. */
  choices?: QuestionChoices
  /** The agent asked with a snippet: it is answered there, not from a list of answers. */
  snippet?: Snippet
}

type MessageEntry = Extract<ThreadEntry, { kind: 'message' }>

/** The question a task asked since the user last spoke, if any. */
export function questionOf(task: Pick<Task, 'id' | 'thread'>): Question | undefined {
  // Only what happened since the user last spoke can be the open question; their reply answers anything earlier.
  const sinceUser = task.thread.slice(task.thread.findLastIndex((e) => e.kind === 'message' && e.author === 'user') + 1)
  const asked = sinceUser.findLast((e): e is MessageEntry => e.kind === 'message' && e.author === 'agent')
  if (asked) {
    const text = asked.text.trim() || (asked.snippet ? snippetSummary(asked.snippet) : asked.text)
    return { taskId: task.id, entryId: asked.id, text, ...(asked.choices && { choices: asked.choices }), ...(asked.snippet && { snippet: asked.snippet }) }
  }
  const moved = sinceUser.findLast((e) => e.kind === 'status')
  return moved && { taskId: task.id, entryId: moved.id, text: 'Needs your input.' }
}

/** The user's reply to a question: their first message in the task thread after it. */
export function answerOf(task: Pick<Task, 'thread'>, entryId: ID): MessageEntry | undefined {
  const at = task.thread.findIndex((e) => e.id === entryId)
  if (at < 0) return undefined
  return task.thread.slice(at + 1).find((e): e is MessageEntry => e.kind === 'message' && e.author === 'user')
}

/** Most options a question offers as quick replies: one per number key. */
export const MAX_OPTIONS = 9
const OPTION = /^\s*(\d)[.)]\s+(.+?)\s*$/

/** A question split into what it asks and the answers to pick from. */
export interface ParsedQuestion {
  prompt: string
  options: QuestionOption[]
  /** Several answers can be picked together. */
  multiple: boolean
}

/**
 * A question split into its prompt and the answers the agent offered. Answers
 * given as data (`choices`) win. Otherwise agents list likely answers as a
 * numbered list ("1. Both", "2. **Small only** — skip medium"); the last such
 * list, numbered from 1, becomes the options. Without one, the whole text is the
 * prompt and there are no quick replies.
 */
export function parseQuestion(text: string, choices?: QuestionChoices): ParsedQuestion {
  const offered = choices?.options.filter((o) => o.label.trim()).slice(0, MAX_OPTIONS) ?? []
  if (offered.length) return { prompt: text.trim(), options: offered, multiple: !!choices?.multiple && offered.length > 1 }
  const lines = text.split('\n')
  let end = lines.length - 1
  while (end >= 0 && !OPTION.test(lines[end])) end--
  let start = end
  while (start > 0 && OPTION.test(lines[start - 1])) start--
  const options = end < 0 ? [] : lines.slice(start, end + 1).map((line) => OPTION.exec(line)!)
  const numbered = options.length >= 2 && options.length <= MAX_OPTIONS && options.every((m, i) => Number(m[1]) === i + 1)
  if (!numbered) return { prompt: text.trim(), options: [], multiple: false }
  const prompt = [...lines.slice(0, start), ...lines.slice(end + 1)].join('\n').trim()
  return { prompt, options: options.map((m) => option(m[2])), multiple: false }
}

/** "**Label** — what it means" or "Label – what it means" in a numbered list. */
const DESCRIBED = /^(?:\*\*(.+?)\*\*\s*[:—–]|(.+?)\s+[—–])\s+(.+)$/

function option(text: string): QuestionOption {
  const described = DESCRIBED.exec(text)
  if (!described) return { label: plain(text) }
  return { label: plain(described[1] ?? described[2]), description: plain(described[3]) }
}

/** Option text without inline markdown emphasis, as the user would say it. */
const plain = (text: string) => text.replace(/\*\*|__|`/g, '').trim()

/** What a skipped question tells the agent. */
export const SKIPPED_ANSWER = 'Skip this one: use your best judgment and carry on.'

/** The reply a set of picks sends: the labels, then anything typed under "Something else". */
export function answerText(picked: readonly string[], other = ''): string {
  const typed = other.trim()
  if (!picked.length) return typed
  const picks = picked.length === 1 ? picked[0] : picked.join(', ')
  return typed ? `${picks}. Also: ${typed}` : picks
}
