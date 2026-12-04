import type { ScopBridge, StageAction, StageEvent, StageInput, StageMacAccess, StageState, StageSurface } from '@shared/bridge'
import type { Attachment } from '@shared/types'
import { newId, now } from '@/state/ids'
import { paintBrowser, paintMac, paintSimulator, BROWSER_SIZE, MAC_SIZE, SIMULATOR_SIZE, type BrowserScene, type MacScene, type SimulatorScene } from './webStagePaint'

const STEP_MS = 1500
const TYPE_MS = 45
const DEMO_URL = 'http://localhost:5173/settings/profile'

type DemoAction = Omit<StageAction, 'id' | 'at' | 'by'>

/** One scripted step of the demo agent: what it does and how the page changes. */
type Step = { action?: DemoAction; apply: (scene: BrowserScene) => void; typing?: string; batch?: boolean }

/** How soon the next step of a batch follows, like the steps of one scop_browser_act. */
const BATCH_MS = 120

/** Every kind of action a page sees, so the Stage shows each of its marks in turn. */
const BROWSER_SCRIPT: Step[] = [
  { action: { kind: 'navigate', label: DEMO_URL }, apply: (s) => Object.assign(s, blankScene()) },
  { action: { kind: 'click', x: 640, y: 318 }, apply: (s) => (s.focus = 'name') },
  { action: { kind: 'type', x: 520, y: 318, label: 'Ada Lovelace' }, apply: () => undefined, typing: 'Ada Lovelace' },
  { action: { kind: 'key', label: 'Tab' }, apply: (s) => (s.focus = 'email') },
  // These three come as one batch, faster than the pointer travels, so the Stage plays them as a queue.
  { action: { kind: 'click', x: 1024, y: 470 }, apply: (s) => ((s.focus = undefined), (s.digest = true)), batch: true },
  { action: { kind: 'scroll', x: 760, y: 520, label: 'down' }, apply: (s) => (s.scroll = 120), batch: true },
  { action: { kind: 'click', x: 1046, y: 480 }, apply: (s) => ((s.pressed = true), (s.saved = true)) },
  { action: { kind: 'screenshot' }, apply: (s) => (s.pressed = false) },
  { action: { kind: 'scroll', x: 760, y: 420, label: 'up' }, apply: (s) => (s.scroll = 0) },
  { apply: () => undefined },
]

/** One scripted step on the phone. */
type SimStep = { action?: DemoAction; apply: (scene: SimulatorScene) => void }

/** Taps, a swipe, a long press, typing and a screenshot. */
const SIM_SCRIPT: SimStep[] = [
  { action: { kind: 'tap', x: 201, y: 790 }, apply: (s) => (s.page = (s.page + 1) % 3) },
  { action: { kind: 'swipe', x: 330, y: 300, toX: 70, toY: 300, duration: 300 }, apply: (s) => (s.page = (s.page + 1) % 3) },
  { action: { kind: 'press', x: 250, y: 372, duration: 800 }, apply: (s) => (s.menu = true) },
  { action: { kind: 'tap', x: 110, y: 461 }, apply: (s) => ((s.menu = false), (s.pinned = true)) },
  { action: { kind: 'tap', x: 200, y: 216 }, apply: () => undefined },
  { action: { kind: 'type', label: 'Deep work' }, apply: (s) => (s.query = 'Deep work') },
  { action: { kind: 'screenshot' }, apply: () => undefined },
  { action: { kind: 'tap', x: 201, y: 790 }, apply: (s) => ((s.page = (s.page + 1) % 3), (s.query = ''), (s.pinned = false)) },
]

const RUNNER_URL = 'https://ci.example.com/runners/mac-mini'

/** The demo agent on the Mac tab: Screen Sharing to a Mac mini, pasting a server URL and connecting. */
const MAC_SCRIPT: { action?: DemoAction; apply: (scene: MacScene) => void }[] = [
  { action: { kind: 'click', x: 640, y: 376 }, apply: (s) => Object.assign(s, blankMac(), { focus: true }) },
  { action: { kind: 'paste', label: RUNNER_URL }, apply: (s) => (s.url = RUNNER_URL) },
  { action: { kind: 'click', x: 789, y: 495 }, apply: (s) => ((s.focus = false), (s.pressed = true), (s.connected = true)) },
  { action: { kind: 'screenshot' }, apply: (s) => (s.pressed = false) },
  { apply: () => undefined },
]

function blankMac(): MacScene {
  return { url: '', focus: false, pressed: false, connected: false }
}

function blankScene(): BrowserScene {
  return { name: '', focus: undefined, digest: false, pressed: false, saved: false, scroll: 0 }
}

function blankSimulator(): SimulatorScene {
  return { page: 0, menu: false, pinned: false, query: '' }
}

/**
 * The Stage in a browser: a scripted demo of an agent working in a web app and
 * on a phone, painted onto a canvas and streamed as JPEG frames like the desktop
 * app's, so the real Stage UI runs unchanged. Live only for tasks whose (demo)
 * agent was started, so untouched tasks show the empty Stage.
 */
export function createWebStage(isLive: (taskId: string) => boolean): ScopBridge['stage'] {
  const listeners = new Set<(event: StageEvent) => void>()
  const emit = (event: StageEvent) => listeners.forEach((listener) => listener(event))
  const controllers = new Map<string, 'agent' | 'user'>()
  const scenes = new Map<string, { browser: BrowserScene; simulator: SimulatorScene; mac: MacScene; step: number; simStep: number; macStep: number }>()
  /** The demo's macOS permissions: missing until "Open System Settings" is pressed, so the setup state can be seen. */
  let access: StageMacAccess = { accessibility: false, screenRecording: false }
  let watching: { taskId: string; surface: StageSurface; timer: number } | undefined

  const sceneFor = (taskId: string) => {
    let scene = scenes.get(taskId)
    if (!scene) scenes.set(taskId, (scene = { browser: blankScene(), simulator: blankSimulator(), mac: blankMac(), step: 0, simStep: 0, macStep: 0 }))
    return scene
  }

  const state = (taskId: string): StageState => ({
    taskId,
    controller: controllers.get(taskId) ?? 'agent',
    browser: isLive(taskId) ? { url: DEMO_URL, title: 'Profile · Acme', viewport: BROWSER_SIZE } : undefined,
    simulator: isLive(taskId) ? { udid: 'demo', input: 'axe' } : undefined,
    mac: isLive(taskId) ? { window: { id: 1, app: 'Screen Sharing', title: 'mac-mini', size: MAC_SIZE }, access: { accessibility: true, screenRecording: true } } : { access },
  })

  const frame = (taskId: string, surface: StageSurface) => {
    const scene = sceneFor(taskId)
    emit({ type: 'frame', taskId, surface, data: paint(scene, surface), size: surface === 'browser' ? BROWSER_SIZE : surface === 'mac' ? MAC_SIZE : SIMULATOR_SIZE })
  }

  const paint = (scene: ReturnType<typeof sceneFor>, surface: StageSurface) =>
    surface === 'browser' ? paintBrowser(scene.browser, DEMO_URL) : surface === 'mac' ? paintMac(scene.mac) : paintSimulator(scene.simulator)

  const act = (taskId: string, surface: StageSurface, action: DemoAction, by: 'agent' | 'user' = 'agent') =>
    emit({ type: 'action', taskId, surface, action: { ...action, id: newId(), at: Date.now(), by } })

  const tick = async (taskId: string, surface: StageSurface) => {
    if (controllers.get(taskId) === 'user' || !isLive(taskId)) return
    const scene = sceneFor(taskId)
    if (surface === 'mac') {
      const step = MAC_SCRIPT[scene.macStep++ % MAC_SCRIPT.length]
      if (step.action) act(taskId, surface, step.action)
      step.apply(scene.mac)
      frame(taskId, surface)
      return
    }
    if (surface === 'simulator') {
      const step = SIM_SCRIPT[scene.simStep++ % SIM_SCRIPT.length]
      if (step.action) act(taskId, surface, step.action)
      step.apply(scene.simulator)
      frame(taskId, surface)
      return
    }
    const step = BROWSER_SCRIPT[scene.step++ % BROWSER_SCRIPT.length]
    if (step.action) act(taskId, surface, step.action)
    step.apply(scene.browser)
    if (step.typing) {
      for (const char of step.typing) {
        if (watching?.taskId !== taskId) return
        scene.browser.name += char
        frame(taskId, surface)
        await new Promise((resolve) => setTimeout(resolve, TYPE_MS))
      }
    }
    frame(taskId, surface)
    if (step.batch) {
      await new Promise((resolve) => setTimeout(resolve, BATCH_MS))
      if (watching?.taskId === taskId) await tick(taskId, surface)
    }
  }

  const stop = () => {
    if (watching) window.clearInterval(watching.timer)
    watching = undefined
  }

  return {
    async watch(taskId, surface) {
      stop()
      if (!isLive(taskId)) return state(taskId)
      const scene = sceneFor(taskId)
      // Start mid-script so the first look already shows the agent at work.
      if (surface === 'browser' && scene.step === 0) {
        for (const step of BROWSER_SCRIPT.slice(0, 3)) step.apply(scene.browser)
        scene.browser.name = 'Ada Lovelace'
        scene.step = 3
        act(taskId, 'browser', { kind: 'click', x: 640, y: 318 })
        act(taskId, 'browser', { kind: 'type', x: 520, y: 318, label: 'Ada Lovelace' })
      }
      if (surface === 'mac' && scene.macStep === 0) {
        Object.assign(scene.mac, { focus: true, url: RUNNER_URL })
        scene.macStep = 2
        act(taskId, 'mac', { kind: 'click', x: 640, y: 376 })
        act(taskId, 'mac', { kind: 'paste', label: RUNNER_URL })
      }
      frame(taskId, surface)
      watching = { taskId, surface, timer: window.setInterval(() => void tick(taskId, surface), STEP_MS) }
      return state(taskId)
    },
    async unwatch(taskId) {
      if (watching?.taskId === taskId) stop()
    },
    async takeOver(taskId) {
      controllers.set(taskId, 'user')
      const value = state(taskId)
      emit({ type: 'state', state: value })
      return value
    },
    async handBack(taskId) {
      controllers.delete(taskId)
      const value = state(taskId)
      emit({ type: 'state', state: value })
      return value
    },
    async input(taskId, surface, input: StageInput) {
      if (controllers.get(taskId) !== 'user') throw new Error('Take over the Stage first.')
      const scene = sceneFor(taskId)
      if (input.type === 'scroll' && surface === 'browser') {
        scene.browser.scroll = input.dy > 0 ? 120 : 0
        frame(taskId, surface)
        return
      }
      if (input.type !== 'click') return
      act(taskId, surface, { kind: surface === 'simulator' ? 'tap' : 'click', x: input.x, y: input.y }, 'user')
      if (surface === 'simulator') {
        if (scene.simulator.menu) scene.simulator.menu = false
        else scene.simulator.page = (scene.simulator.page + 1) % 3
      } else if (surface === 'mac') scene.mac.focus = input.y > 360 && input.y < 392
      else if (Math.abs(input.y + scene.browser.scroll - 600) < 30) scene.browser.saved = true
      frame(taskId, surface)
    },
    async navigate(taskId) {
      return state(taskId)
    },
    async snapshot(taskId, surface): Promise<Attachment> {
      const data = paint(sceneFor(taskId), surface)
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      return {
        id: newId(),
        name: `${surface}-snapshot.jpg`,
        mime: 'image/jpeg',
        size: bytes.byteLength,
        url: URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })),
        kind: 'screenshot',
        createdAt: now(),
      }
    },
    async macAccess(request) {
      if (request) {
        access = { accessibility: true, screenRecording: true }
        for (const taskId of scenes.keys()) emit({ type: 'state', state: state(taskId) })
        if (watching) emit({ type: 'state', state: state(watching.taskId) })
      }
      return access
    },
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
