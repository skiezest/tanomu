import { create } from 'zustand'
import type { DelegateMessage, ID, Task, ThreadEntry } from '@shared/types'
import { initialPicks, snippetAnswerText, togglePickIn, type Snippet, type SnippetAnswer } from '@shared/snippets'
import { owned } from '@/state/owner'
import { useScop } from '@/state/store'
import { now } from '@/state/ids'
import { sendToAgent } from '@/features/board/agentActions'
import { sendToDelegate } from '@/features/delegate/delegate'

/** Where a snippet lives: a message in a task's thread, or a Delegate reply. Plain data, so the menu bar panel can pass it on. */
export type SnippetTarget = { kind: 'task'; taskId: ID; entryId: ID } | { kind: 'delegate'; messageId: ID; projectId: ID }

/** The key its ticks are kept under, so every view of the same snippet agrees. */
export const snippetKey = (target: SnippetTarget) => (target.kind === 'task' ? target.entryId : target.messageId)

/**
 * What has been ticked so far, by snippet. Shared so the task page and the
 * Delegate show the same ticks. Not persisted: a reload starts over from the
 * agent's own ticks.
 */
const useDrafts = create<Record<ID, Record<string, number[]>>>(() => ({}))

export function usePicks(key: ID, snippet: Snippet): Record<string, number[]> {
  const draft = useDrafts((all) => all[key])
  return snippet.answer?.picks ?? draft ?? initialPicks(snippet)
}

export function togglePick(key: ID, snippet: Snippet, blockIndex: number, itemIndex: number) {
  useDrafts.setState((all) => ({ [key]: togglePickIn(snippet, all[key] ?? initialPicks(snippet), blockIndex, itemIndex) }))
}

/** Ticks or unticks every item of a checklist at once. */
export function setAll(key: ID, snippet: Snippet, blockIndex: number, on: boolean) {
  const block = snippet.blocks[blockIndex]
  if (block?.type !== 'checklist') return
  useDrafts.setState((all) => ({ [key]: { ...(all[key] ?? initialPicks(snippet)), [blockIndex]: on ? block.items.map((_, i) => i) : [] } }))
}

function clearDraft(key: ID) {
  const { [key]: _done, ...rest } = useDrafts.getState()
  useDrafts.setState(rest, true)
}

type MessageEntry = Extract<ThreadEntry, { kind: 'message' }>

function snippetAt(target: SnippetTarget): Snippet | undefined {
  const state = useScop.getState()
  if (target.kind === 'task') {
    const entry = state.tasks.find((t) => t.id === target.taskId)?.thread.find((e): e is MessageEntry => e.id === target.entryId && e.kind === 'message')
    return entry?.snippet
  }
  return state.delegate.find((m) => m.id === target.messageId)?.snippet
}

/**
 * Sends the user's answer to a snippet: it is saved on the snippet (which then
 * shows what was sent and takes no more input), and goes to the agent as the
 * user's next message, the way a picked answer does. `action` is the button's
 * index, or -1 when picking a card was the answer.
 */
export const answerSnippet = owned('snippet.answer', answerAsOwner)
async function answerAsOwner(target: SnippetTarget, action: number, picks: Record<string, number[]>): Promise<void> {
  const snippet = snippetAt(target)
  if (!snippet || snippet.answer) return
  const answer: SnippetAnswer = { action, picks, at: now() }
  const text = snippetAnswerText(snippet, answer)
  const answered = { ...snippet, answer }
  const state = useScop.getState()
  if (target.kind === 'task') {
    const task = state.tasks.find((t) => t.id === target.taskId)
    if (!task) return
    const thread: Task['thread'] = task.thread.map((e) => (e.id === target.entryId && e.kind === 'message' ? { ...e, snippet: answered } : e))
    state.updateTask(task.id, { thread })
    clearDraft(snippetKey(target))
    await sendToAgent(task.id, text)
  } else {
    state.updateDelegateMessage(target.messageId, (m: DelegateMessage) => ({ ...m, snippet: answered }))
    clearDraft(snippetKey(target))
    await sendToDelegate(text, [], [], target.projectId)
  }
}
