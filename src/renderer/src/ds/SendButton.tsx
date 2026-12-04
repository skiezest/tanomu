import { useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'motion/react'
import { ArrowUp, Clock, Square } from './icons'
import { cx } from './cx'
import { duration, ease } from './motion'
import { sendState } from './sendState'
import { Tooltip } from './Tooltip'
import './SendButton.css'

export interface SendButtonProps {
  /** There is something to send: the button fills in. */
  ready: boolean
  onSend: () => void
  /**
   * Counts sends, by click or by ↵. Each new count launches the arrow out of the top while a
   * fresh one rises from below; the fill holds until it lands, then the button rests.
   */
  sent?: number
  /** Work is running: with `onStop`, the same button stops it, and the arrow gives way to a square. */
  working?: boolean
  onStop?: () => void
  /**
   * Sending while `working` queues the message for when the work ends: with something typed the
   * button becomes a queue button (a clock in place of the arrow); with the box empty it still stops.
   */
  queues?: boolean
  label?: string
  stopLabel?: string
  queueLabel?: string
  /** Shown in the tooltip, e.g. "enter". */
  shortcut?: string
  size?: 'sm' | 'md'
  className?: string
}

/**
 * Glyphs come in from below. A glyph leaves by shrinking in place, except the arrow that was
 * just sent (`custom` is true while the fill holds): its launch copy has taken its place, so it
 * goes at once. With reduced motion everything only fades.
 */
const glyph = (reduced: boolean): Variants => ({
  below: reduced ? { opacity: 0 } : { opacity: 0, transform: 'translateY(100%) scale(1)' },
  rest: { opacity: 1, transform: 'translateY(0%) scale(1)', transition: { duration: duration.fast, ease: ease.out } },
  gone: (sent: boolean) =>
    sent ? { opacity: 0, transition: { duration: 0 } } : reduced ? { opacity: 0 } : { opacity: 0, transform: 'translateY(0%) scale(0.6)', transition: { duration: duration.fast, ease: ease.out } },
})

/** The arrow that was sent, flying out of the top of the button. */
const launch = (reduced: boolean): Variants => ({
  rest: { opacity: 1, transform: 'translateY(0%)' },
  out: reduced ? { opacity: 0, transition: { duration: duration.fast, ease: ease.out } } : { opacity: 0, transform: 'translateY(-100%)', transition: { duration: duration.fast, ease: ease.out } },
})

/**
 * The round button that sends a message. It fills in once there is something to send, presses
 * in under the pointer, and on each send its arrow shoots up and out while the next one rises
 * into place. Sending never waits on any of it: the message is already gone.
 */
export function SendButton({ ready, onSend, sent = 0, working = false, onStop, queues = false, label = 'Send', stopLabel = 'Stop', queueLabel = 'Queue', shortcut, size = 'sm', className }: SendButtonProps) {
  const reduced = useReducedMotion() ?? false
  // The fill holds from a send until its arrow is out, so the press reads as taken before the button rests.
  const [seen, setSeen] = useState(sent)
  const [holding, setHolding] = useState(false)
  // What flies out is what was showing when you pressed: the arrow, or the clock of a queued message.
  const showedQueue = useRef(false)
  const [launchQueued, setLaunchQueued] = useState(false)
  if (sent !== seen) {
    setSeen(sent)
    setHolding(true)
    setLaunchQueued(showedQueue.current)
  }
  const { stopping, queueing, filled, disabled } = sendState({ ready, working, canStop: onStop !== undefined, holding, queues })
  showedQueue.current = queueing
  const variants = glyph(reduced)
  const name = stopping ? stopLabel : queueing ? queueLabel : label

  return (
    <Tooltip label={name} shortcut={stopping ? undefined : shortcut}>
      <button
        type="button"
        className={cx('ds-button', `ds-button--${size}`, 'ds-button--icon', 'ds-send', className)}
        data-filled={filled || undefined}
        data-stopping={stopping || undefined}
        data-queueing={queueing || undefined}
        aria-label={name}
        disabled={disabled}
        onClick={stopping ? onStop : onSend}
      >
        {/* Each glyph is its own presence child, so ones that mount later still animate in. */}
        <span className="ds-send__glyphs" aria-hidden>
          <AnimatePresence>
            {sent > 0 && (
              <motion.span key={sent} className="ds-send__glyph" variants={launch(reduced)} initial="rest" animate="out" onAnimationComplete={() => setHolding(false)}>
                {launchQueued ? <Clock size={14} /> : <ArrowUp size={14} />}
              </motion.span>
            )}
          </AnimatePresence>
          <AnimatePresence initial={false} custom={holding}>
            {stopping ? (
              <motion.span key="stop" className="ds-send__glyph" variants={variants} custom={holding} initial="below" animate="rest" exit="gone">
                <Square size={14} />
              </motion.span>
            ) : queueing ? (
              <motion.span key={`queue-${sent}`} className="ds-send__glyph" variants={variants} custom={holding} initial="below" animate="rest" exit="gone">
                <Clock size={14} />
              </motion.span>
            ) : (
              <motion.span key={`send-${sent}`} className="ds-send__glyph" variants={variants} custom={holding} initial="below" animate="rest" exit="gone">
                <ArrowUp size={14} />
              </motion.span>
            )}
          </AnimatePresence>
        </span>
      </button>
    </Tooltip>
  )
}
