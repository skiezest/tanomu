import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowDownUp, Camera, Copy, Globe, Keyboard, Monitor, MousePointer2, PanelRightClose, Smartphone, Swipe, Tap } from '@/ds/icons'
import type { StageAction, StageInput, StageState, StageSurface } from '@shared/bridge'
import type { Project, Task } from '@shared/types'
import { bridge } from '@/bridge'
import { Button, IconButton, Kbd, Segmented, Tooltip, motionPresets, spring, toast } from '@/ds'
import { StageScreen } from './StageScreen'
import type { PointerMode } from './StagePointer'
import { STAGE_CONTROL_BINDING, STAGE_MAC_ACCESS_BINDING, STAGE_TOGGLE_BINDING, handBack, requestMacAccess, setStageTab, showStage, snapshotToThread, takeControl } from './stageActions'
import { clearProblem, defaultPrefs, setStageState, subscribeStage, useStage, useTaskStage } from './stageStore'
import { describeAction, shortUrl } from './trail'
import './StagePane.css'

/** A tab pulses for this long after the agent acted on it while another tab was showing. */
const BUSY_MS = 8000
/** The agent counts as at work on the Stage this long after its last action, even between runs. */
const ACTIVE_MS = 10_000

const SURFACES: { value: StageSurface; label: string; icon: ReactNode }[] = [
  { value: 'browser', label: 'Browser', icon: <Globe /> },
  { value: 'simulator', label: 'Simulator', icon: <Smartphone /> },
  { value: 'mac', label: 'Mac', icon: <Monitor /> },
]

/**
 * The Stage beside a task's thread: the surface the agent works on (its browser,
 * its simulator, a window of a Mac app), live, with
 * its pointer and every action drawn on top. Interacting with it (a click,
 * typing, a scroll) takes control on the way through, and the agent waits
 * where it stopped; Esc or the Hand back button returns it.
 */
export function StagePane({ task, project }: { task: Task; project: Project }) {
  const tab = useStage((s) => s.prefs[task.id]?.tab ?? defaultPrefs().tab)
  const stage = useTaskStage(task.id)
  const [hasFrame, setHasFrame] = useState(false)
  const controller = stage.state?.controller ?? 'agent'
  const driving = controller === 'user'
  const simulatorUdid = task.workspace.simulator?.udid
  const running = useActing(task.agent.state === 'running', stage.activeAt[tab])

  useEffect(subscribeStage, [])

  // Stream frames only while this pane shows the surface.
  useEffect(() => {
    let current = true
    clearProblem(task.id)
    bridge.stage.watch(task.id, tab, { simulatorUdid }).then(
      (state) => current && setStageState(state),
      (error: Error) => current && toast({ title: error.message }),
    )
    return () => {
      current = false
      void bridge.stage.unwatch(task.id)
    }
  }, [task.id, tab, simulatorUdid])

  // Esc hands control back before anything else hears it (it would otherwise close the task).
  useEffect(() => {
    if (!driving) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      event.stopPropagation()
      // Handing back is leaving the Stage, so its focus ring doesn't linger like a "still yours" edge.
      if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.stage')) document.activeElement.blur()
      void handBack(task.id)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [driving, task.id])

  /** Your input takes control first when the agent has it, then goes through: no separate step. */
  const onInput = (input: StageInput) => {
    void takeControl(task.id).then((ok) => {
      if (ok) bridge.stage.input(task.id, tab, input).catch((error: Error) => toast({ title: error.message }))
    })
  }

  const now = Date.now()
  const otherBusy = SURFACES.find((s) => s.value !== tab && now - (stage.activeAt[s.value] ?? 0) < BUSY_MS)?.value
  const recent = stage.recent[tab]
  const problem = stage.problem?.surface === tab ? stage.problem.message : undefined
  const pointer: PointerMode = driving ? 'parked' : running ? 'active' : 'hidden'
  const browser = stage.state?.browser

  return (
    <section className="stage" aria-label="Stage">
      <header className="stage__bar">
        <Segmented
          id={`stage-tabs-${task.id}`}
          value={tab}
          onChange={(value) => setStageTab(task.id, value)}
          options={SURFACES.map((s) => ({ ...s, label: s.value === otherBusy ? `${s.label} •` : s.label }))}
        />
        <span className="stage__spacer" />
        <AnimatePresence initial={false}>{hasFrame && driving && <HandBack key="hand-back" onClick={() => void handBack(task.id)} />}</AnimatePresence>
        <Tooltip label="Snapshot to the thread">
          <IconButton size="sm" icon={<Camera />} label="Snapshot to the thread" disabled={!hasFrame} onClick={() => void snapshotToThread(task, project, tab)} />
        </Tooltip>
        <Tooltip label="Hide the Stage" shortcut={STAGE_TOGGLE_BINDING}>
          <IconButton size="sm" icon={<PanelRightClose />} label="Hide the Stage" onClick={() => showStage(task.id, false)} />
        </Tooltip>
      </header>

      <div className={driving ? 'stage__frame stage__frame--driving' : 'stage__frame'}>
        <StageScreen
          taskId={task.id}
          surface={tab}
          trail={stage.trail[tab]}
          recent={recent}
          rest={stage.pointer[tab]}
          driving={driving}
          pointer={pointer}
          bar={browser && <AddressBar key={browser.url} taskId={task.id} url={browser.url} />}
          caption={caption(tab, stage.state, task)}
          onInput={onInput}
          onHasFrame={setHasFrame}
        />
        {!hasFrame && <EmptyStage surface={tab} problem={problem} hasSimulator={!!simulatorUdid} mac={stage.state?.mac} />}
      </div>

      <footer className="stage__footer">
        <ActionLog actions={recent} />
      </footer>
    </section>
  )
}

/** Whether the agent is at work here: running, or it acted a moment ago. Re-renders when that moment passes. */
function useActing(running: boolean, lastActed = 0): boolean {
  const [, rerender] = useState(0)
  useEffect(() => {
    const left = lastActed + ACTIVE_MS - Date.now()
    if (left <= 0) return
    const timer = window.setTimeout(() => rerender((n) => n + 1), left)
    return () => window.clearTimeout(timer)
  }, [lastActed])
  return running || Date.now() - lastActed < ACTIVE_MS
}

/**
 * The way back while you drive the Stage. While the agent has it, its pointer
 * is the only cue: no badge, no name tag. Your turn shows in the frame's edge
 * and the dimmed, waiting pointer; this is just the exit, with its key.
 */
function HandBack({ onClick }: { onClick: () => void }) {
  return (
    <Tooltip label="Hand control back to Tanomu" shortcut={STAGE_CONTROL_BINDING}>
      <motion.button className="stage-hand-back" variants={motionPresets.fade} initial="hidden" animate="visible" exit="exit" onClick={onClick}>
        Hand back <Kbd>Esc</Kbd>
      </motion.button>
    </Tooltip>
  )
}

const ACTION_ICONS: Record<StageAction['kind'], ReactNode> = {
  click: <MousePointer2 size={12} />,
  tap: <Tap size={12} />,
  press: <Tap size={12} />,
  swipe: <Swipe size={12} />,
  scroll: <ArrowDownUp size={12} />,
  type: <Keyboard size={12} />,
  paste: <Copy size={12} />,
  drag: <Swipe size={12} />,
  key: <Keyboard size={12} />,
  navigate: <Globe size={12} />,
  screenshot: <Camera size={12} />,
}

/** The last few actions, newest first, each with the mark of its kind; a new one slides in at the front. */
function ActionLog({ actions }: { actions: StageAction[] }) {
  const reduced = useReducedMotion()
  if (actions.length === 0) return <span className="stage-log__empty">Every action is saved to the thread</span>
  return (
    <ol className="stage-log" aria-live="polite">
      <AnimatePresence initial={false}>
        {[...actions].reverse().map((action, index) => (
          <motion.li
            key={action.id}
            layout={!reduced}
            className="stage-log__item"
            data-newest={index === 0 || undefined}
            data-by={action.by}
            initial={reduced ? { opacity: 0 } : { opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0 }}
            // The others make room first, then the new one fades in, so words never overlap.
            transition={{ ...spring.layout, opacity: { duration: 0.14, delay: reduced ? 0 : 0.08 } }}
          >
            {ACTION_ICONS[action.kind]}
            <span className="stage-log__text">{describeAction(action)}</span>
          </motion.li>
        ))}
      </AnimatePresence>
    </ol>
  )
}

function caption(tab: StageSurface, state: ReturnType<typeof useTaskStage>['state'], task: Task): { name: string; detail?: string } | undefined {
  if (tab === 'browser') {
    const browser = state?.browser
    if (!browser) return undefined
    return { name: browser.title || shortUrl(browser.url), detail: `${browser.viewport.width} × ${browser.viewport.height}` }
  }
  if (tab === 'mac') {
    const window = state?.mac?.window
    return window && { name: window.app, detail: window.title || `${window.size.width} × ${window.size.height}` }
  }
  // An empty name lets the screen name the device it recognised.
  return { name: task.workspace.simulator?.name ?? '', detail: 'Simulator' }
}

/**
 * The address field in the browser window's bar. Focusing it is interacting
 * with the Stage, so it takes control; Return opens the address.
 */
function AddressBar({ taskId, url }: { taskId: string; url: string }) {
  const [value, setValue] = useState(url)
  const [editing, setEditing] = useState(false)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void takeControl(taskId).then((ok) => {
      if (ok) bridge.stage.navigate(taskId, value).then(setStageState, (error: Error) => toast({ title: error.message }))
    })
  }
  return (
    <form className="stage-address" onSubmit={submit}>
      <Globe size={12} className="stage-address__icon" />
      <input
        className="stage-address__input"
        value={editing ? value : shortUrl(url)}
        title={url}
        onFocus={(event) => {
          setEditing(true)
          setValue(url)
          void takeControl(taskId)
          requestAnimationFrame(() => event.target.select())
        }}
        onBlur={() => setEditing(false)}
        onChange={(event) => setValue(event.target.value)}
        aria-label="Address"
        spellCheck={false}
      />
    </form>
  )
}

function EmptyStage({ surface, problem, hasSimulator, mac }: { surface: StageSurface; problem?: string; hasSimulator: boolean; mac?: StageState['mac'] }) {
  if (surface === 'mac') return <EmptyMac problem={problem} mac={mac} />
  const copy =
    surface === 'browser'
      ? { title: 'No page open yet', body: "When the agent opens your dev server or a site, you'll watch it here live, and can step in just by clicking." }
      : { title: hasSimulator ? 'Waiting for the simulator' : 'No simulator for this task', body: problem ?? 'Once the agent builds and runs the app, its simulator shows here live, with every tap marked.' }
  return (
    <div className="stage__empty">
      {surface === 'browser' ? <Globe size={18} /> : <Smartphone size={18} />}
      <div className="stage__empty-title">{copy.title}</div>
      <div className="stage__empty-body">{copy.body}</div>
    </div>
  )
}

/** The Mac tab before there's a window to show: what will appear, and the macOS permissions it needs first. */
function EmptyMac({ problem, mac }: { problem?: string; mac?: StageState['mac'] }) {
  const access = mac?.access
  const missing = access ? [!access.accessibility && 'Accessibility', !access.screenRecording && 'Screen Recording'].filter(Boolean) : []
  const title = mac?.window ? `Waiting for ${mac.window.app}` : 'No Mac window yet'
  const body =
    problem ??
    (missing.length
      ? `To see and drive Mac windows, turn on Tanomu Window Control in System Settings › Privacy & Security › ${missing.join(' and ')}.`
      : "When the agent opens a window on this Mac, like Screen Sharing to another Mac or an app it built, you'll watch it here with the agent's pointer, and can step in just by clicking.")
  return (
    <div className="stage__empty">
      <Monitor size={18} />
      <div className="stage__empty-title">{title}</div>
      <div className="stage__empty-body">{body}</div>
      {missing.length > 0 && (
        <Tooltip label="Allow window control" shortcut={STAGE_MAC_ACCESS_BINDING}>
          <Button size="sm" variant="secondary" className="stage__empty-action" onClick={() => void requestMacAccess()}>
            Open System Settings
          </Button>
        </Tooltip>
      )}
    </div>
  )
}
