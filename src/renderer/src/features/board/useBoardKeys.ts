import { useEffect, useRef } from 'react'
import type { ID } from '@shared/types'
import { isTypingTarget } from '@/ds'
import { useScop } from '@/state/store'
import { sendToAgent, startOrResume } from './agentActions'
import { useBoard } from './boardStore'
import { focusedReviewTask, focusedTask } from './reviewTarget'
import { clearPicks, togglePick, usePicks } from './picks'
import { answerText } from './question'
import { openQuestionOf } from './taskMeta'
import { canReview, openReview } from '@/features/review'

export type CardMenu = 'status' | 'priority' | 'labels'

const menuKeys: Record<string, CardMenu> = { s: 'status', p: 'priority', l: 'labels' }

/**
 * Board keyboard: j/k or ↑/↓ move within a column, ←/→ across columns, Enter
 * opens, and on the focused card s/p/l open its pickers, a starts its agent and
 * 1–9 pick an answer to its question (tick it, when it takes several; Enter sends the ticks). A card in Review
 * takes no verdict here: Enter opens it, and A and R approve or reply on the task page
 * (commands.ts). Global shortcuts (c, ⌘K, g-sequences) belong to the shell.
 */
export function useBoardKeys(order: ID[][], openMenu: (menu: CardMenu, taskId: ID) => void) {
  const latest = useRef({ order, openMenu })
  latest.current = { order, openMenu }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if (isTypingTarget(event.target) || (event.target as HTMLElement).closest?.('[role="dialog"]')) return
      // A modal dialog (a delete confirmation) owns the keyboard even when focus has slipped to the page.
      if (document.querySelector('[aria-modal]')) return
      const { focusedTaskId, createTaskOpen, setUi, navigate } = useScop.getState()
      if (createTaskOpen) return
      const { order, openMenu } = latest.current

      const move = (dx: number, dy: number) => {
        const next = neighbour(order, focusedTaskId, dx, dy)
        if (!next) return
        useBoard.setState({ keyboardFocus: true })
        setUi({ focusedTaskId: next })
        requestAnimationFrame(() => cardElement(next)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
      }

      const key = event.key
      let handled = true
      if (key === 'j' || key === 'ArrowDown') move(0, 1)
      else if (key === 'k' || key === 'ArrowUp') move(0, -1)
      else if (key === 'ArrowRight') move(1, 0)
      else if (key === 'ArrowLeft') move(-1, 0)
      else if (key === 'Enter' && focusedTaskId && sendTicked()) handled = true
      else if (key === 'Enter' && focusedTaskId) {
        const review = focusedReviewTask()
        if (review?.id === focusedTaskId && canReview(review)) openReview(review.id)
        else navigate({ kind: 'task', taskId: focusedTaskId })
      }
      else if (key === 'Escape' && focusedTaskId) setUi({ focusedTaskId: undefined })
      else if (menuKeys[key] && focusedTaskId) openMenu(menuKeys[key], focusedTaskId)
      // The card's right-click menu (Open, Stop or Start), as on any Mac list.
      else if (((key === 'F10' && event.shiftKey) || key === 'ContextMenu') && focusedTaskId) useBoard.setState({ cardMenuTaskId: focusedTaskId })
      else if (key === 'a' && canStart()) void startOrResume(focusedTaskId!)
      else if (/^[1-9]$/.test(key) && focusedTaskId) handled = answerWithOption(Number(key) - 1)
      else handled = false
      if (handled) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

/** A starts the focused card's agent unless it is in Review (approved on its task page) or its agent already finished or asked. */
function canStart(): boolean {
  const task = focusedTask()?.task
  return !!task && !focusedReviewTask() && task.agent.state !== 'done' && task.agent.state !== 'waiting'
}

/** Answers the focused card's question with its n-th suggested answer, or ticks it when the question takes several. */
function answerWithOption(index: number): boolean {
  const found = focusedTask()
  const question = found && openQuestionOf(found.task, found.project)
  const option = question?.options[index]
  if (!found || !question || !option) return false
  useBoard.setState({ keyboardFocus: true })
  if (question.multiple) togglePick(question.entryId, index)
  else void sendToAgent(found.task.id, option.label)
  return true
}

/** Sends the answers ticked on the focused card's question, if any. */
function sendTicked(): boolean {
  const found = focusedTask()
  const question = found && openQuestionOf(found.task, found.project)
  const picked = question && usePicks.getState()[question.entryId]
  if (!found || !question || !picked?.length) return false
  clearPicks(question.entryId)
  void sendToAgent(found.task.id, answerText(picked.map((i) => question.options[i].label)))
  return true
}

export const cardElement = (taskId: ID) => document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(taskId)}"]`)

/** The card next to `current` in a grid of columns; the first card when nothing is focused. */
function neighbour(order: ID[][], current: ID | undefined, dx: number, dy: number): ID | undefined {
  const col = current ? order.findIndex((ids) => ids.includes(current)) : -1
  if (col === -1) return order.find((ids) => ids.length)?.[0]
  const row = order[col].indexOf(current!)
  if (dy) return order[col][Math.max(0, Math.min(order[col].length - 1, row + dy))]
  for (let c = col + dx; c >= 0 && c < order.length; c += dx) {
    if (order[c].length) return order[c][Math.min(row, order[c].length - 1)]
  }
  return current
}
