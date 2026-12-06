import { useEffect, useMemo } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Island, Shortcut, spring, usePanes } from '@/ds'
import { PROPERTIES_PANE } from '@/features/board'
import { useActiveProject, useScop } from '@/state/store'
import { DelegateIsland, DelegateMark, provideCommands, useDelegatePlacement, useDelegateTurn, useDelegateUnread, waitingItems } from '@/features/delegate'
import { commands } from './commands'
import './DelegateWindow.css'

/**
 * The Delegate of the project you're in lives in a small window at the bottom right,
 * like Linear's agent (⌘J), or docked as a panel on the right of the window (⌘⇧J
 * switches). Closed, it folds into a launcher that counts what's waiting on you in
 * this project: questions and reviews. It can run any command the palette can.
 */
export function DelegateWindow() {
  const open = useScop((s) => s.delegateOpen)
  const docked = useDelegatePlacement() === 'docked'
  // Review is full-window with its own bar along the bottom: the launcher steps aside (⌘J still opens it).
  // The guide is a conversation with the Delegate already, so there too.
  // A task too narrow for its properties runs its composer under the launcher's corner, so it steps aside there as well.
  const crowded = usePanes((s) => !!s.narrow[PROPERTIES_PANE])
  const reviewing = useScop((s) => s.view.kind === 'review' || s.view.kind === 'guide' || (s.view.kind === 'task' && crowded))
  const setUi = useScop((s) => s.setUi)
  const tasks = useScop((s) => s.tasks)
  const project = useActiveProject()
  const waiting = useMemo(() => waitingItems(tasks, [project]).length, [tasks, project])
  // Updates this project's Delegate posted on its own while closed: a dot on its mark until you open it.
  const unread = useDelegateUnread(project.id)
  // Closed while it works: its mark pulses on the pill, with the step it's on as the tooltip.
  const turn = useDelegateTurn(project.id)
  const working = turn.turnId !== undefined

  useEffect(() => provideCommands(() => commands), [])

  return (
    <AnimatePresence initial={false} mode="popLayout">
      {open && docked ? null : open ? (
        <motion.section
          key="window"
          className="delegate-window"
          aria-label="Delegate"
          initial={{ opacity: 0, scale: 0.92, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 8, transition: { duration: 0.14 } }}
          transition={spring.panel}
        >
          <DelegateIsland />
        </motion.section>
      ) : reviewing ? null : (
        <motion.button
          key="launcher"
          className="delegate-launcher"
          onClick={() => setUi({ delegateOpen: true })}
          title={working ? turn.activity : undefined}
          aria-label={working ? `Delegate, working${turn.activity ? `: ${turn.activity}` : ''}` : undefined}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9 }}
          transition={spring.pop}
          whileTap={{ scale: 0.96 }}
        >
          <AnimatePresence>
            {unread > 0 && (
              <motion.span
                className="delegate-launcher__unread"
                aria-label={`${unread} new ${unread === 1 ? 'update' : 'updates'}`}
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0 }}
                transition={spring.pop}
              />
            )}
          </AnimatePresence>
          {working && <DelegateMark live />}
          Delegate
          {waiting > 0 ? <span className="delegate-launcher__count">{waiting}</span> : <Shortcut binding="mod+j" />}
        </motion.button>
      )}
    </AnimatePresence>
  )
}

/** The docked Delegate: a panel at the right of the window that takes its share of the width instead of covering the view. */
export function DelegateDock() {
  return (
    <Island as="aside" aria-label="Delegate" className="delegate-dock">
      <motion.div
        className="delegate-dock__body"
        initial={{ opacity: 0, x: 12 }}
        animate={{ opacity: 1, x: 0 }}
        transition={spring.panel}
      >
        <DelegateIsland />
      </motion.div>
    </Island>
  )
}
