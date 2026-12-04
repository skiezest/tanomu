import { AnimatePresence, motion } from 'motion/react'
import type { AgentCheck } from '@shared/bridge'
import { currentStep, stepTitles, type SetupStep, type SetupStepId } from '@shared/setup'
import { Button, Shortcut, cx, spring } from '@/ds'
import { Check } from '@/ds/icons'
import { isSampleProject } from '@/state/defaults'
import { taskKey, useScop } from '@/state/store'

/** What a step is for, shown while it is the one you're on. */
const about: Record<SetupStepId, string> = {
  claude: 'Agents run on this Mac, on your own Claude subscription.',
  project: 'A folder agents work in, with a board of its own.',
  context: 'Notes agents read before they start: the stack, conventions, how to test.',
  task: 'Say what you want done. An agent takes it into its own worktree.',
  review: 'Read what changed, ask for changes, and press A to approve.',
}

const KEYS: [string, string][] = [
  ['New task', 'c'],
  ['Delegate', 'mod+j'],
  ['Find anything', 'mod+k'],
  ['All shortcuts', '?'],
]

/**
 * The checklist beside the conversation. It only reports: each step ticks when the workspace
 * shows it happened, and a done step says what it found (the project's name, the task's key).
 */
export function SetupRail({ steps, check }: { steps: SetupStep[]; check?: AgentCheck }) {
  const current = currentStep(steps)
  const found = useFound(check)
  const guide = useScop((s) => s.settings.guide)
  const updateSettings = useScop((s) => s.updateSettings)
  const allDone = !current

  return (
    <aside className="guide-rail" aria-label="Setup checklist">
      <h2 className="guide-rail__label">Setup</h2>
      <ol className="guide-rail__steps">
        {steps.map((step) => {
          const detail = step.done ? found[step.id] : step.id === current ? about[step.id] : undefined
          return (
            <li key={step.id} className={cx('guide-rail__step', step.done && 'guide-rail__step--done', step.id === current && 'guide-rail__step--current')} aria-current={step.id === current ? 'step' : undefined}>
              <span className="guide-rail__check" data-done={step.done}>
                <AnimatePresence initial={false}>
                  {step.done && (
                    <motion.span key="tick" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} transition={spring.pop}>
                      <Check />
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
              <div className="guide-rail__text">
                <span className="guide-rail__title">{stepTitles[step.id]}</span>
                <AnimatePresence initial={false}>
                  {detail && (
                    <motion.div className="guide-rail__detail" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={spring.layout}>
                      <p>{detail}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </li>
          )
        })}
      </ol>

      <h2 className="guide-rail__label">Keys worth knowing</h2>
      <ul className="guide-rail__keys">
        {KEYS.map(([label, binding]) => (
          <li key={binding}>
            <span>{label}</span>
            <Shortcut binding={binding} />
          </li>
        ))}
      </ul>

      {/* Once every step is done, "Go to the board" in the conversation finishes the guide; no second button here. */}
      {!allDone && (
        <footer className="guide-rail__footer">
          <Button size="sm" variant="ghost" onClick={() => updateSettings({ guide: { ...guide, dismissed: true } })}>
            Hide guide
          </Button>
        </footer>
      )}
    </aside>
  )
}

/** What each finished step turned up, in a few words. */
function useFound(check?: AgentCheck): Partial<Record<SetupStepId, string>> {
  const provider = useScop((s) => s.settings.provider ?? 'claude')
  const projects = useScop((s) => s.projects).filter((p) => !isSampleProject(p))
  const tasks = useScop((s) => s.tasks)
  const project = projects.find((p) => p.repoPath) ?? projects[0]
  const mapped = projects.find((p) => p.maps.length > 0)
  const task = tasks.find((t) => projects.some((p) => p.id === t.projectId) && (t.thread.length > 0 || t.agent.state !== 'idle'))
  const taskProject = task && projects.find((p) => p.id === task.projectId)
  const name = provider === 'codex' ? 'Codex' : 'Claude Code'
  return {
    claude: check?.ready ? [name, check.version].filter(Boolean).join(' ') : `${name} is connected`,
    project: project && (project.repoPath ? `${project.name} · ${shortPath(project.repoPath)}` : project.name),
    context: mapped && (mapped.maps.length === 1 ? mapped.maps[0].name : `${mapped.maps.length} maps`),
    task: task && taskProject ? `${taskKey(taskProject, task)} · ${task.title}` : undefined,
    review: 'Approved',
  }
}

const shortPath = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, '~')
