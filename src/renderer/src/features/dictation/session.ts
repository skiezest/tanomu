import type { VoiceEvent } from '@shared/bridge'
import { bridge } from '@/bridge'
import { toast } from '@/ds'
import { installHoldToTalk } from './hold'
import { setVoiceLevel } from './levels'

/** Default binding of the "dictation.toggle" command. */
export const DICTATE_BINDING = 'mod+shift+d'

/** A field that can take dictation: one per mounted useDictation. */
export interface DictationOwner {
  /** The text field, used to find which owner the shortcut means. */
  field(): HTMLElement | null
  /** Turns dictation on or off in this field. */
  toggle(): void
  onText(text: string, final: boolean): void
  /** The session is over (stopped, failed or taken by another field). */
  onEnd(): void
}

/**
 * The one dictation session at a time, shared by every field. Events from the
 * bridge are routed to whichever field started it; anything from an older
 * session is ignored.
 */
let active: { owner: DictationOwner; session?: number } | undefined
const owners = new Set<DictationOwner>()
let subscribed = false
/** The field focus was last in, so the shortcut still finds it from the command palette. */
let lastFocused: DictationOwner | undefined

const ownerOf = (node: EventTarget | null) =>
  node instanceof Node ? [...owners].find((owner) => owner.field()?.contains(node)) : undefined

function trackFocus(event: FocusEvent) {
  lastFocused = ownerOf(event.target) ?? lastFocused
}

function route(event: VoiceEvent) {
  if (!active || active.session !== event.session) return
  if (event.type === 'level') setVoiceLevel(event.level)
  else if (event.type === 'partial' || event.type === 'final') active.owner.onText(event.text, event.type === 'final')
  else if (event.type === 'error') toast({ title: 'Dictation stopped', body: event.message })
  else finish()
}

function finish() {
  const owner = active?.owner
  active = undefined
  setVoiceLevel(0)
  owner?.onEnd()
}

/** Starts listening for `owner`, ending any other field's session. Resolves true once the microphone is live. */
export async function startDictation(owner: DictationOwner): Promise<boolean> {
  if (!subscribed) {
    bridge.voice.onEvent(route)
    subscribed = true
  }
  if (active) finish()
  active = { owner }
  const result = await bridge.voice.start()
  if (active?.owner !== owner) {
    // Stopped or taken over while the microphone was starting.
    if (result.ok) void bridge.voice.stop()
    return false
  }
  if (!result.ok) {
    finish()
    toast({ title: 'Can’t dictate', body: result.problem }, 6000)
    return false
  }
  active.session = result.session
  return true
}

/** Stops `owner`'s session; its last words still arrive before it ends. */
export function stopDictation(owner: DictationOwner) {
  if (active?.owner !== owner) return
  if (active.session === undefined) finish()
  else void bridge.voice.stop()
}

let removeHoldToTalk: (() => void) | undefined

export function registerDictationOwner(owner: DictationOwner): () => void {
  if (!owners.size) {
    document.addEventListener('focusin', trackFocus)
    removeHoldToTalk = installHoldToTalk()
  }
  owners.add(owner)
  return () => {
    owners.delete(owner)
    if (lastFocused === owner) lastFocused = undefined
    if (!owners.size) {
      document.removeEventListener('focusin', trackFocus)
      removeHoldToTalk?.()
    }
    stopDictation(owner)
  }
}

/** The field a hold-to-talk speaks into: the focused one, else the last focused, else any on screen. */
function holdTarget(): DictationOwner | undefined {
  const shown = (owner: DictationOwner) => {
    const field = owner.field()
    return !!field && field.isConnected && field.getClientRects().length > 0
  }
  const focused = ownerOf(document.activeElement) ?? lastFocused
  if (focused && shown(focused)) return focused
  return [...owners].reverse().find(shown)
}

let held: DictationOwner | undefined

/** Hold to talk began: starts dictating unless a session is already running. */
export function startHeldDictation(): boolean {
  if (active) return false
  held = holdTarget()
  if (!held) return false
  held.toggle()
  return true
}

/** Hold to talk ended: stops the session it started; the last words still arrive. */
export function stopHeldDictation() {
  const owner = held
  held = undefined
  if (owner && active?.owner === owner) owner.toggle()
}

/** The shortcut: stops the running session, or starts one in the focused (else last focused) field. */
export function toggleFocusedDictation() {
  if (active) return active.owner.toggle()
  const owner = ownerOf(document.activeElement) ?? lastFocused
  if (owner) owner.toggle()
  else toast({ title: 'Nothing to dictate into', body: 'Click into a message box first.' })
}
