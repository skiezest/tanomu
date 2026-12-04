import { useEffect, useRef } from 'react'
import { setupDone, type SetupStep } from '@shared/setup'
import { toast } from '@/ds'
import { newId, now } from '@/state/ids'
import { conversationOf, useScop } from '@/state/store'
import { useGuideSteps } from './steps'

/** The Delegate's first words: written here so they arrive at once, before any turn runs. */
export const GREETING = [
  'I’m the Delegate. You tell me what needs doing, I put it on the board, and agents on this Mac do the work while you get on with something else.',
  'Let’s set you up by getting one real task done. **What are you working on?** Open your repo’s folder and I’ll read it, or just tell me about the project.',
].join('\n\n')

export const CLOSING =
  'That’s the whole loop: you hand work off, agents do it, you review. From here, press **⌘J** anywhere to reach me, **C** to write a task yourself, and **⌘K** to find anything.'

/**
 * Keeps the setup conversation moving where no turn of the Delegate is needed: it greets
 * a new user once Claude is connected, and closes once their first task is approved.
 * Runs for the app's lifetime; marks in settings keep each line from being said twice.
 */
export function useSetupFlow(): void {
  const steps = useGuideSteps()
  const onGuide = useScop((s) => s.view.kind === 'guide')
  const guide = useScop((s) => s.settings.guide)
  const empty = useScop((s) => conversationOf(s, s.activeProjectId).length === 0)
  const before = useRef<SetupStep[]>(undefined)
  const key = steps.map((s) => (s.done ? 1 : 0)).join('')

  useEffect(() => {
    const was = before.current
    before.current = steps
    if (guide?.dismissed) return
    const said = guide?.done ?? []
    const say = (mark: string, text: string) => {
      const state = useScop.getState()
      state.appendDelegateMessage(state.activeProjectId, { id: newId(), author: 'delegate', text, createdAt: now() })
      state.markGuideStep(mark)
    }
    const connected = steps[0].done
    if (onGuide && connected && empty && !setupDone(steps) && !said.includes('greeted')) say('greeted', GREETING)
    // Only someone who came through the guided setup gets the closing line, the moment the last step ticks.
    else if (was && !setupDone(was) && setupDone(steps) && said.includes('greeted') && !said.includes('finished')) {
      say('finished', CLOSING)
      // Approving usually happens away from the guide; say it where they are, too.
      if (!onGuide) toast({ title: 'You’re set up', body: 'Your first task went from an idea to approved work. ⌘J reaches the Delegate from anywhere.' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, onGuide, guide?.dismissed, empty])
}
