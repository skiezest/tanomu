import type { DelegateWork } from '@shared/types'

/**
 * What a turn did, kept with its reply: how long it worked, its steps, and how many notes it read. Shown
 * folded into one line above the reply, the way Linear's agent says "Worked for 12s"; the line opens to
 * the steps. Pure, so it's tested on its own.
 */

/** Steps that say nothing about the work: the opening "Thinking" and the like. */
const IDLE_STEPS = /^(thinking|working)(…|\.\.\.)?$/i

/** Turns shorter than this, with nothing read, don't get a line. */
const MIN_MS = 4000

/** Adds a step as it shows live, skipping repeats and idle ones. */
export function addStep(steps: string[], step: string | undefined): string[] {
  const clean = step?.trim()
  if (!clean || IDLE_STEPS.test(clean) || steps.at(-1) === clean) return steps
  return [...steps, clean]
}

/** Whether a turn's work is worth a line: it read or searched something, or took a while. */
export const worthTelling = (work: DelegateWork) => work.reads > 0 || work.searches > 0 || work.ms >= MIN_MS

/** "Worked for 12 s · read 6 notes · searched twice". */
export function workSummary(work: DelegateWork): string {
  const parts = [`Worked for ${duration(work.ms)}`]
  if (work.reads) parts.push(`read ${work.reads} ${work.reads === 1 ? 'note' : 'notes'}`)
  if (work.searches) parts.push(`searched ${work.searches === 1 ? 'once' : work.searches === 2 ? 'twice' : `${work.searches} times`}`)
  return parts.join(' · ')
}

/** "4 s", "1 min 5 s", "12 min". */
export function duration(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return minutes >= 10 || rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`
}
