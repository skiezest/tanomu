import { AnimatePresence, motion } from 'motion/react'
import { currentStep, setupDone, type SetupStep } from '@shared/setup'
import { Button, Shortcut, ease } from '@/ds'
import { bridge } from '@/bridge'
import { openFolderAsProject } from '@/app/openFolder'
import { isSampleProject } from '@/state/defaults'
import { useScop } from '@/state/store'

interface Action {
  label: string
  binding?: string
  primary?: boolean
  run: () => void
}

/**
 * What the current step can be done with in one press, above the message box: open a folder,
 * watch the first task, open its review. Typing to the Delegate always works too.
 */
export function SetupActions({ steps, busy }: { steps: SetupStep[]; busy: boolean }) {
  const actions = useActions(steps)
  // While the Delegate is mid-turn the next move is its own; the buttons come back when it's yours.
  const shown = busy ? [] : actions
  const key = shown.map((a) => a.label).join('|')
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {shown.length > 0 && (
        <motion.div
          key={key}
          className="guide-actions"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: 0.08 } }}
          transition={{ duration: 0.2, ease: ease.out }}
        >
          {shown.map((action) => (
            <Button key={action.label} size="sm" variant={action.primary ? 'primary' : 'secondary'} onClick={action.run}>
              {action.label}
              {action.binding && <Shortcut binding={action.binding} />}
            </Button>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function useActions(steps: SetupStep[]): Action[] {
  const projects = useScop((s) => s.projects)
  const tasks = useScop((s) => s.tasks)
  const navigate = useScop((s) => s.navigate)
  const step = currentStep(steps)
  const state = useScop.getState

  if (setupDone(steps)) {
    const finish = () => {
      const { settings, updateSettings } = state()
      updateSettings({ guide: { ...settings.guide, dismissed: true } })
      navigate({ kind: 'board' })
    }
    return [{ label: 'Go to the board', primary: true, run: finish }]
  }
  if (step === 'project') {
    return [
      { label: 'Open folder…', binding: 'mod+o', run: () => void openFolder() },
      { label: 'Look around a sample project', run: () => state().addSampleProject() },
    ]
  }
  if (step === 'review') {
    // The first task of your own that an agent took: where it is decides what you can do with it.
    const own = projects.filter((p) => !isSampleProject(p))
    const task = tasks.find((t) => own.some((p) => p.id === t.projectId) && (t.thread.length > 0 || t.agent.state !== 'idle'))
    const category = task && own.find((p) => p.id === task.projectId)?.statuses.find((s) => s.id === task.statusId)?.category
    if (task && category === 'review') return [{ label: 'Open the review', primary: true, run: () => navigate({ kind: 'review', taskId: task.id }) }]
    if (task && category === 'input') return [{ label: 'Answer its question', primary: true, run: () => navigate({ kind: 'task', taskId: task.id }) }]
    if (task) return [{ label: 'Watch it on the board', binding: 'g b', run: () => navigate({ kind: 'board' }) }]
  }
  return []
}

async function openFolder() {
  const folder = await bridge.files.pickFolder()
  if (folder) await openFolderAsProject(folder)
}
