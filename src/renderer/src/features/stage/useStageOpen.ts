import { useCallback, useEffect, useRef } from 'react'
import type { PanelSize } from 'react-resizable-panels'
import type { Task } from '@shared/types'
import { isPaneNarrow, isPeeking } from '@/ds'
import { STAGE_PANE, toggleStage } from './stageActions'
import { DEFAULT_STAGE_SIZE, subscribeStage, useStage } from './stageStore'

type StageStoreState = ReturnType<typeof useStage.getState>

/** The user's choice for this task, else open when there's something live to show. */
export function isStageOpen(task: Task, s: StageStoreState = useStage.getState()): boolean {
  const chosen = s.prefs[task.id]?.open
  if (chosen !== undefined) return chosen
  const stage = s.tasks[task.id]
  return !!task.workspace.simulator || !!stage?.state?.browser || Object.keys(stage?.activeAt ?? {}).length > 0
}

/** Whether the user sees the Stage: open beside the task, or over it while the task view is too narrow. */
export function isStageShowing(task: Task): boolean {
  return isPaneNarrow(STAGE_PANE) ? isPeeking(STAGE_PANE) : isStageOpen(task)
}

/**
 * Whether a task's Stage is open, and its width. Remembered per task once the
 * user chooses; until then it opens by itself for tasks with something to show
 * (a simulator, or an agent that has acted on the Stage).
 */
export function useStageOpen(task: Task) {
  useEffect(subscribeStage, [])
  const open = useStage((s) => isStageOpen(task, s))
  const size = useStage((s) => s.prefs[task.id]?.size ?? DEFAULT_STAGE_SIZE)

  const saved = useRef(size)
  const onResize = useCallback(
    (panel: PanelSize) => {
      if (panel.inPixels === 0) {
        toggleStage(task.id, false)
        return
      }
      const percent = Math.round(panel.asPercentage)
      if (Math.abs(percent - saved.current) < 1) return
      saved.current = percent
      useStage.getState().setPrefs(task.id, { size: percent })
    },
    [task.id],
  )

  return { open, size, onResize }
}
