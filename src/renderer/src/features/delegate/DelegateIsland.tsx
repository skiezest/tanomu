import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, ArrowUpRight, ChevronUp, History, SquarePen, X } from '@/ds/icons'
import { motion, useReducedMotion } from 'motion/react'
import { IconButton, ProjectMark, Tooltip, chordFromEvent, ease, isTypingTarget, landing } from '@/ds'
import { DropOverlay } from '@/features/board/Attachments'
import { useFileDrop } from '@/features/board/useAttachFiles'
import { BOARD_ENABLED, DELEGATE_SCOPE } from '@shared/product'
import { bridge } from '@/bridge'
import { isPanel } from '@/state/owner'
import { useActiveProject, useConversation, useScop } from '@/state/store'
import { openFrom } from './changeLog'
import { undoLastChange } from './changes'
import { DelegateComposer } from './DelegateComposer'
import { isLeftOut, putBack, useViewContext } from './context'
import { composerPlaceholder } from './copy'
import { DelegateEmpty } from './DelegateEmpty'
import { HistoryList, PastConversation, conversationTitle } from './DelegateHistory'
import { DelegateMessageView, DelegateWorking } from './DelegateMessageView'
import { resetDelegate, resumeConversation, sendNowToDelegate, sendToDelegate, startDelegate, stopDelegate, useDelegateTurn } from './delegate'
import { DelegateQueue } from './DelegateQueue'
import { Inbox } from './Inbox'
import { useDelegatePlacement } from './placement'
import { waitingItems } from './inbox-items'
import { useDraft } from './useDraft'
import './DelegateIsland.css'

/** How close to the bottom counts as "following" the conversation. */
const FOLLOW_THRESHOLD = 80
/** Exchanges that stay open; older ones fold away. Tickets are the durable record, not this. */
const OPEN_EXCHANGES = 3

/**
 * The Delegate of the project you're in, in three parts: an inbox of what's waiting
 * on you there at the top (only with the board), a short and disposable log of what
 * you asked and what it did, and the capture bar at the foot. Switching project switches the conversation;
 * the header names the project. The shell shows it in a small floating window or a
 * panel docked on the right (⌘J opens it, ⌘⇧J moves it between the two). The menu
 * bar panel shows it alone, with a way into the main window in place of those.
 * ↑ in an empty message box steps into the inbox; ⌘Z undoes the last change.
 */
export function DelegateIsland() {
  const project = useActiveProject()
  const several = useScop((s) => s.projects.length > 1)
  const messages = useConversation()
  const turn = useDelegateTurn(project.id)
  const busy = turn.turnId !== undefined
  const draft = useDraft()
  const input = useRef<HTMLTextAreaElement>(null)
  const inbox = useRef<HTMLDivElement>(null)
  const tasks = useScop((s) => s.tasks)
  const waiting = useMemo(() => waitingItems(tasks, [project]).length, [tasks, project])
  const [showEarlier, setShowEarlier] = useState(false)
  const allHistory = useScop((s) => s.delegateHistory)
  const history = useMemo(() => (allHistory ?? []).filter((c) => c.projectId === project.id), [allHistory, project.id])
  /** Undefined: the current conversation. 'list': earlier ones. An id: that one, read-only. */
  const [past, setPast] = useState<'list' | string>()
  const viewing = past && past !== 'list' ? history.find((c) => c.id === past) : undefined
  const start = showEarlier ? 0 : openFrom(messages, OPEN_EXCHANGES)
  const shown = messages.slice(start)
  const drop = useFileDrop((files) => void draft.addFiles(files))
  const follow = useFollowBottom([messages, turn.activity, project.delegateQueue])
  // Messages already there on open rise in with a short stagger; new ones arrive on their own,
  // and yours grows out of the message box from the corner the send button is in.
  const initialCount = useRef(messages.length)
  const initialIds = useRef(new Set(messages.map((message) => message.id)))
  const sentLanding = landing({ bubble: true, reduced: useReducedMotion() ?? false })
  const placement = useDelegatePlacement()
  const viewContext = useViewContext()

  useEffect(startDelegate, [])
  useEffect(() => input.current?.focus(), [])
  // Another project, another conversation: its latest messages, even if you'd scrolled up in the last one.
  const shownProject = useRef(project.id)
  useLayoutEffect(() => {
    if (shownProject.current === project.id) return
    shownProject.current = project.id
    setPast(undefined)
    setShowEarlier(false)
    follow.toBottom()
  }, [project.id, follow])

  const sending = useRef(false)
  /** Sends the box: queued while the Delegate works, unless `now`, which interrupts it. */
  const send = async (now = false) => {
    if (sending.current) return
    sending.current = true
    follow.pin()
    setShowEarlier(false)
    setPast(undefined)
    const text = draft.text.trim()
    const { files } = draft
    // Links still being read finish first, with their chips spinning in the message box.
    const links = await draft.links.settle(text).finally(() => (sending.current = false))
    // The chip in the box says whether what you have open goes with the message; after it, it's back in.
    const withoutView = isLeftOut(viewContext?.key)
    draft.clear()
    putBack()
    void (now ? sendNowToDelegate(text, files, links, project.id, withoutView) : sendToDelegate(text, files, links, project.id, withoutView))
  }

  const pickExample = (prompt: string) => {
    draft.setText(prompt)
    input.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const chord = chordFromEvent(event.nativeEvent)
    const inComposer = event.target === input.current
    const composerEmpty = !draft.text
    if (event.key === 'Escape' && past && (!inComposer || composerEmpty)) {
      event.preventDefault()
      event.stopPropagation()
      setPast(past === 'list' ? undefined : 'list')
      return
    }
    // ⌘Z undoes the Delegate's last change, unless there's text being edited.
    if (chord === 'mod+z' && (!isTypingTarget(event.target) || (inComposer && composerEmpty))) {
      if (undoLastChange()) event.preventDefault()
      return
    }
    if (inComposer && composerEmpty && event.key === 'ArrowUp' && inbox.current) {
      event.preventDefault()
      inbox.current.focus()
    }
  }

  return (
    <div className="delegate-island" data-placement={isPanel ? 'panel' : placement} {...drop.handlers} onKeyDown={onKeyDown}>
      <header className="delegate-island__header">
        {past ? (
          <>
            <Tooltip label="Back" shortcut="escape">
              <IconButton size="sm" icon={<ArrowLeft />} label="Back" className="delegate-island__back" onClick={() => setPast(past === 'list' ? undefined : 'list')} />
            </Tooltip>
            <h2 className="delegate-island__title">{viewing ? conversationTitle(viewing) : 'Earlier conversations'}</h2>
          </>
        ) : (
          <>
            <h2 className="delegate-island__title">
              Delegate
              <span className="delegate-island__project" title={`${project.name}’s Delegate: ${BOARD_ENABLED ? 'its tasks, questions and news' : 'its mind maps and skills'}`}>
                <ProjectMark name={project.name} color={project.color} image={project.image} size="sm" />
                <span className="truncate">{project.name}</span>
              </span>
            </h2>
            <Tooltip label="Earlier conversations">
              <IconButton size="sm" icon={<History />} label="Earlier conversations" onClick={() => setPast('list')} />
            </Tooltip>
            <Tooltip label="New conversation">
              <IconButton size="sm" icon={<SquarePen />} label="New conversation" disabled={messages.length === 0} onClick={() => void resetDelegate(project.id)} />
            </Tooltip>
          </>
        )}
        {isPanel ? (
          <Tooltip label="Open Tanomu">
            <IconButton size="sm" icon={<ArrowUpRight />} label="Open Tanomu" onClick={() => void bridge.panel.openMain()} />
          </Tooltip>
        ) : (
          // Docking or floating it is ⌘⇧J and View › Dock or Float Delegate; the header keeps only Close.
          <Tooltip label="Close" shortcut="mod+j">
            <IconButton size="sm" icon={<X />} label="Close" onClick={() => useScop.getState().setUi({ delegateOpen: false })} />
          </Tooltip>
        )}
      </header>
      {/* Only tasks ask things, so without the board (shared/product) there is no inbox. */}
      {!past && BOARD_ENABLED && <Inbox listRef={inbox} onLeave={() => input.current?.focus()} />}
      <div className="delegate-island__scroll" ref={follow.ref} onScroll={follow.onScroll}>
        {past === 'list' ? (
          <HistoryList conversations={history} onOpen={setPast} />
        ) : viewing ? (
          <PastConversation
            conversation={viewing}
            onContinue={() => {
              setPast(undefined)
              follow.pin()
              void resumeConversation(project.id, viewing.id).then(() => input.current?.focus())
            }}
          />
        ) : messages.length === 0 && !busy ? (
          // With things waiting on you, the inbox is the first screen; the examples would only crowd it.
          waiting === 0 && <DelegateEmpty onPick={pickExample} />
        ) : (
          <div className="delegate-island__messages">
            {start > 0 && (
              <button type="button" className="delegate-island__earlier" onClick={() => setShowEarlier(true)}>
                <ChevronUp size={12} />
                {start} earlier {start === 1 ? 'message' : 'messages'}
              </button>
            )}
            {shown.map((message, index) => {
              const sent = message.author === 'user' && !initialIds.current.has(message.id)
              const arrival = sent
                ? { variants: sentLanding, initial: 'hidden', animate: 'visible', className: 'delegate-island__sent' }
                : { initial: { opacity: 0, y: 4 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.24, ease: ease.out, delay: index < initialCount.current ? Math.min(index, 8) * 0.03 : 0 } }
              return (
                <motion.div key={message.id} {...arrival}>
                  <DelegateMessageView message={message} latest={start + index === messages.length - 1} />
                </motion.div>
              )
            })}
            {busy && <DelegateWorking activity={turn.activity} />}
            <DelegateQueue projectId={project.id} busy={busy} />
          </div>
        )}
      </div>
      <DelegateComposer
        draft={draft}
        busy={busy}
        onSend={() => void send()}
        onSendNow={() => void send(true)}
        onStop={() => stopDelegate(project.id)}
        inputRef={input}
        context={viewContext}
        placeholder={composerPlaceholder(DELEGATE_SCOPE, project.name, several)}
      />
      <DropOverlay visible={drop.dragging} label="Drop to attach to your message" />
    </div>
  )
}

/** Keeps a scroll container pinned to the bottom as content arrives, unless the user scrolled up to read. */
export function useFollowBottom(deps: unknown[]) {
  const ref = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const resizes = useRef<ResizeObserver>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (following.current) el.scrollTop = el.scrollHeight
    // What's inside can still grow after this (a ticket's live row opening), and is watched below.
    for (const child of el.children) resizes.current?.observe(child)
  }, deps)

  // Sizes change after the scroll too: the pane shrinks when the inbox above it grows (another project's
  // Delegate), and messages grow as their tickets open up. While following, stay at the bottom.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      if (following.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    resizes.current = observer
    return () => observer.disconnect()
  }, [])

  return {
    ref,
    onScroll: () => {
      const el = ref.current
      if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < FOLLOW_THRESHOLD
    },
    /** Follow again, e.g. after the user sends a message. */
    pin: () => {
      following.current = true
    },
    /** Follow again and go to the bottom now. */
    toBottom: () => {
      following.current = true
      if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
    },
  }
}
