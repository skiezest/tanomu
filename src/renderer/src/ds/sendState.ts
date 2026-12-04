export interface SendStateInput {
  /** There is something to send. */
  ready: boolean
  /** Work is running. */
  working: boolean
  /** The button was given a way to stop that work. */
  canStop: boolean
  /** A send just went and its arrow is still on its way out. */
  holding: boolean
  /** Sending while work runs queues the message for when the work ends, instead of waiting or stopping. */
  queues?: boolean
}

/**
 * What the send button shows. It stops work while work runs, if it can; otherwise it sends, and
 * can only be pressed with something to send. Where messages queue, something typed while work
 * runs turns it into a queue button; an empty box still stops. It stays filled while a send is
 * landing, even though the box has already emptied, so the press reads as taken before the button rests.
 */
export function sendState({ ready, working, canStop, holding, queues = false }: SendStateInput) {
  const queueing = working && queues && ready
  const stopping = working && canStop && !queueing
  return { stopping, queueing, filled: holding || (ready && !stopping), disabled: !stopping && !ready }
}
