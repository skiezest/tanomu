import type { Transition, Variants } from 'motion/react'

/**
 * Motion presets. Durations mirror the CSS tokens so CSS and JS animations feel
 * like one system: quick entrances with a long, soft settle.
 */
export const ease = {
  out: [0.19, 1, 0.22, 1] as const,
  inOut: [0.65, 0, 0.35, 1] as const,
}

/** Durations in seconds, the same as --duration-instant, --duration-fast, --duration-normal and --duration-slide. */
export const duration = {
  instant: 0.08,
  fast: 0.14,
  normal: 0.22,
  /** The maps' columns sliding over while their ends take turns (--ease-slide). */
  slide: 0.8,
}

export const spring = {
  /** Layout moves: cards changing column, list reorders. */
  layout: { type: 'spring', stiffness: 520, damping: 42, mass: 0.9 } satisfies Transition,
  /** Cards gliding between slots and columns: a touch softer than layout, so long moves read as one motion. */
  glide: { type: 'spring', stiffness: 360, damping: 38, mass: 1 } satisfies Transition,
  /** Small pops: badges, checkmarks. */
  pop: { type: 'spring', stiffness: 700, damping: 30 } satisfies Transition,
  /** Panels and islands opening. */
  panel: { type: 'spring', stiffness: 380, damping: 38 } satisfies Transition,
}

/**
 * The Stage's agent pointer, in milliseconds. Each beat of a step (wind-up, travel, press, release)
 * stays at or under 200ms, so a run of steps reads at a glance without ever lagging the agent.
 */
export const pointer = {
  /** The small pull back before it sets off (anticipation). */
  anticipate: 60,
  /** Travel between two points: short hops are quicker, long ones never slower than this cap. */
  travelMin: 110,
  /** --duration-beat in CSS. */
  travelMax: 200,
  /** Pressing down onto the target (squash); --duration-instant in CSS. */
  press: 80,
  /** Springing back after a press (follow-through); --duration-fast with --ease-spring's overshoot in CSS. */
  release: 140,
  /** A long press holds this long after pressing, however long the real one was; --duration-fast in CSS, where its ring draws. */
  hold: 140,
  /** Typed text appears letter by letter over at most this long. */
  typeReveal: 200,
} as const

/** dnd-kit's drop: a lifted item settles into its place (--duration-fast, ease-out). */
export const dropSettle = { duration: 140, easing: `cubic-bezier(${ease.out.join(',')})` }

export const fade: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.14, ease: ease.out } },
  exit: { opacity: 0, transition: { duration: 0.1 } },
}

/** How a popover enters: from above or below its anchor, or (reduced motion) only fading. */
export interface PopFrom {
  /** It opens above its anchor, so it rises into place rather than dropping. */
  above: boolean
  still: boolean
}

/** Popovers and menus: a slight scale from their anchor, moving away from it. Pass a PopFrom as `custom`. */
export const pop: Variants = {
  hidden: ({ above, still }: PopFrom) => (still ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: above ? 4 : -4 }),
  visible: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.18, ease: ease.out } },
  exit: ({ still }: PopFrom) => (still ? { opacity: 0, transition: { duration: 0.1 } } : { opacity: 0, scale: 0.98, transition: { duration: 0.1, ease: ease.out } }),
}

/** Dialogs: rise and settle. */
export const rise: Variants = {
  hidden: { opacity: 0, scale: 0.96, y: 8 },
  visible: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.28, ease: ease.out } },
  exit: { opacity: 0, scale: 0.98, y: 4, transition: { duration: 0.14, ease: ease.out } },
}

/** Lists that appear: children stagger in. */
export const stagger = (step = 0.025): Variants => ({
  visible: { transition: { staggerChildren: step } },
})

/**
 * A message you just sent: it rises out of the reply box below it. `bubble` also grows from
 * its bottom-right corner, where the send button is. Reduced motion only fades it in.
 * Full transform strings, not x/y, so the browser runs it off the main thread while the
 * thread re-renders around it.
 */
export const landing = ({ bubble = false, reduced = false } = {}): Variants => ({
  hidden: reduced ? { opacity: 0 } : { opacity: 0, transform: bubble ? 'translateY(8px) scale(0.96)' : 'translateY(8px)' },
  visible: {
    opacity: 1,
    ...(reduced ? {} : { transform: bubble ? 'translateY(0px) scale(1)' : 'translateY(0px)' }),
    transition: { duration: duration.fast, ease: ease.out },
  },
})

export const item: Variants = {
  hidden: { opacity: 0, y: 4 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.24, ease: ease.out } },
}

/** Which way a sidebar moved: a level in (1, a map from the list of maps) or back out (-1). Pass with `still` as `custom`. */
export interface DrillFrom {
  direction: 1 | -1
  still: boolean
}

/** A sidebar going a level in or out: the new level slides in a few pixels from the side it comes from. Reduced motion only fades. */
export const drill: Variants = {
  hidden: ({ direction, still }: DrillFrom) => (still ? { opacity: 0 } : { opacity: 0, x: direction * 12 }),
  visible: { opacity: 1, x: 0, transition: { duration: duration.fast, ease: ease.out } },
}
