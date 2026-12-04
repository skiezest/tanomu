import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { currentStep, setupDone, type SetupStep } from '@shared/setup'
import { IslandHeader, ScopMark, ease } from '@/ds'
import { DelegateComposer } from '@/features/delegate/DelegateComposer'
import { useFollowBottom } from '@/features/delegate/DelegateIsland'
import { DelegateMessageView, DelegateWorking } from '@/features/delegate/DelegateMessageView'
import { sendNowToDelegate, sendToDelegate, stopDelegate, useDelegateTurn } from '@/features/delegate/delegate'
import { DelegateQueue } from '@/features/delegate/DelegateQueue'
import { useDraft } from '@/features/delegate/useDraft'
import { useConversation, useScop } from '@/state/store'
import { ConnectPanel } from './ConnectPanel'
import { SetupActions } from './SetupActions'
import { SetupRail } from './SetupRail'
import { useAgentCheck, useGuideSteps } from './steps'
import './GuideView.css'

/**
 * Getting started is a conversation, not a manual. You connect Claude, and from then on the
 * Delegate sets Scop up with you by doing the real thing: it reads your project, writes down
 * what agents should know, and gets a first task running. The checklist on the right ticks
 * itself from what happens in the workspace.
 */
export function GuideView() {
  const steps = useGuideSteps()
  const check = useAgentCheck()
  const connected = steps[0].done

  return (
    <div className="guide">
      {/* How far along you are is the rail's ticks and the top bar's ring; the header doesn't count again. */}
      <IslandHeader title="Getting started" />
      <div className="guide__layout">
        <section className="guide__main" aria-label="Setup with the Delegate">
          <AnimatePresence mode="wait" initial={false}>
            {connected ? (
              <motion.div key="talk" className="guide__pane" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: ease.out }}>
                <SetupConversation steps={steps} />
              </motion.div>
            ) : check.result ? (
              <motion.div key="connect" className="guide__pane" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16, ease: ease.out }}>
                <ConnectPanel check={check} />
              </motion.div>
            ) : null}
          </AnimatePresence>
        </section>
        <SetupRail steps={steps} check={check.result} />
      </div>
    </div>
  )
}

const PLACEHOLDERS: Partial<Record<NonNullable<ReturnType<typeof currentStep>>, string>> = {
  project: 'Tell the Delegate what you’re working on…',
  task: 'Pick one above, or say what you want done first…',
}

/** The Delegate's conversation at reading width, with the step's own actions above the message box. */
function SetupConversation({ steps }: { steps: SetupStep[] }) {
  // Setup is a conversation with the Delegate of the project being set up.
  const projectId = useScop((s) => s.activeProjectId)
  const messages = useConversation()
  const turn = useDelegateTurn(projectId)
  const busy = turn.turnId !== undefined
  const queue = useScop((s) => s.projects.find((p) => p.id === projectId)?.delegateQueue)
  const draft = useDraft()
  const input = useRef<HTMLTextAreaElement>(null)
  const follow = useFollowBottom([messages, turn.activity, queue])
  const step = currentStep(steps)
  // Messages already there on open rise in with a short stagger; new ones arrive on their own.
  const initialCount = useRef(messages.length)

  useEffect(() => input.current?.focus(), [])

  const sending = useRef(false)
  /** Sends the box: queued while the Delegate works, unless `now`, which interrupts it. */
  const send = async (now = false) => {
    if (sending.current) return
    sending.current = true
    follow.pin()
    const text = draft.text.trim()
    const { files } = draft
    const links = await draft.links.settle(text).finally(() => (sending.current = false))
    draft.clear()
    void (now ? sendNowToDelegate(text, files, links, projectId) : sendToDelegate(text, files, links, projectId))
  }

  return (
    <div className="guide-talk">
      <div className="guide-talk__scroll" ref={follow.ref} onScroll={follow.onScroll}>
        <div className="guide-talk__column">
          <header className="guide-talk__intro">
            <span className="guide-talk__mark">
              <ScopMark />
            </span>
            <h1>Welcome to Tanomu</h1>
            <p>You hand work to agents, they do it on this Mac, and you review what comes back.</p>
          </header>
          <div className="guide-talk__messages">
            {messages.map((message, index) => (
              <motion.div
                key={message.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, ease: ease.out, delay: index < initialCount.current ? Math.min(index, 8) * 0.03 : 0 }}
              >
                <DelegateMessageView message={message} latest={index === messages.length - 1} />
              </motion.div>
            ))}
            {busy && <DelegateWorking activity={turn.activity} />}
            <DelegateQueue projectId={projectId} busy={busy} />
          </div>
        </div>
      </div>
      <div className="guide-talk__foot">
        <div className="guide-talk__column">
          <SetupActions steps={steps} busy={busy} />
          {!setupDone(steps) || messages.length > 0 ? (
            <DelegateComposer draft={draft} busy={busy} onSend={() => void send()} onSendNow={() => void send(true)} onStop={() => stopDelegate(projectId)} inputRef={input} placeholder={step && PLACEHOLDERS[step]} />
          ) : null}
        </div>
      </div>
    </div>
  )
}
