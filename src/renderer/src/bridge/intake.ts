import type { Priority, TaskKind } from '@shared/types'

/**
 * Heuristic intake for the in-browser Delegate: reads a message the way a person
 * skimming it would, without a model. Bullets and numbered lines are one task
 * each; otherwise sentences are split, and "and"/"then"/"also" split a sentence
 * when an action verb follows. A task asked for "then", after another, builds on
 * the one before it. Pure, so it is unit tested.
 */

export interface TaskDraft {
  title: string
  priority: Priority
  /** Label names, matched against the project's labels by the caller. */
  labels: string[]
  kind: TaskKind
  /** Asked for after the task before it ("…, then build the screen"), so it waits for that one to merge. */
  after?: true
}

export type Intent = { kind: 'status' } | { kind: 'tasks'; tasks: TaskDraft[] } | { kind: 'unclear' }

const VERBS = [
  'add', 'build', 'change', 'check', 'clean', 'create', 'debug', 'delete', 'design', 'document', 'draft', 'explore', 'find',
  'fix', 'implement', 'improve', 'investigate', 'make', 'migrate', 'move', 'optimize', 'polish', 'refactor', 'remove',
  'rename', 'replace', 'research', 'review', 'rewrite', 'set', 'ship', 'speed', 'support', 'test', 'update', 'upgrade', 'write',
]
const VERB = `(?:${VERBS.join('|')})`
const FILLER = /^(?:(?:and|also|then|so|plus|please|pls|ok(?:ay)?|hey|could you|can you|would you|i(?:'d| would) like you to|i want you to|we need to|let's|lets)\b[\s,]*)+/i
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/
const STATUS_QUESTION = /\b(what(?:'s| is)? (?:running|blocked|going on|left|done|in progress)|status|progress|anything blocked|needs? (?:my )?input)\b/i

export function readIntent(text: string): Intent {
  const fragments = splitInOrder(text)
  if (fragments.length) return { kind: 'tasks', tasks: fragments.map(({ title, after }, i) => ({ ...draftTask(title), ...(after && i > 0 ? { after } : {}) })) }
  if (STATUS_QUESTION.test(text)) return { kind: 'status' }
  return { kind: 'unclear' }
}

/** The task titles a message asks for, in order. */
export function splitIntoTasks(text: string): string[] {
  return splitInOrder(text).map((part) => part.title)
}

/** Words that put an ask after the one before it. */
const THEN = /^(?:and\s+|so\s+)?(?:then|after that|afterwards|once (?:that|it)(?:'s| is) (?:done|merged|in))\b/i

/** The asks in a message, in order, each marked when it comes "then", after the one before. */
export function splitInOrder(text: string): { title: string; after: boolean }[] {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  const bullets = lines.filter((line) => BULLET.test(line))
  const ask = (fragment: string, joinedBy = '') => ({ title: toTitle(fragment), after: THEN.test(joinedBy.trim() || fragment) })
  if (bullets.length >= 2) return bullets.map((line) => ask(line.replace(BULLET, ''))).filter((part) => part.title)

  // The capture keeps the word that joined two asks, so "then" can mark the second.
  const join = new RegExp(`(?:,\\s*|\\s+)((?:and|then|also|plus)\\s+(?:also\\s+|then\\s+)?)(?=${VERB}\\b)`, 'i')
  return lines
    .flatMap((line) => line.split(/(?<=[.!?;])\s+/))
    .flatMap((sentence) => {
      const pieces = sentence.split(join)
      return pieces.flatMap((piece, i) => (i % 2 ? [] : [ask(piece, i ? pieces[i - 1] : '')]))
    })
    .filter((part) => new RegExp(`^${VERB}\\b`, 'i').test(part.title))
}

function toTitle(fragment: string): string {
  const title = fragment.replace(FILLER, '').replace(/[\s.!?;,]+$/, '').trim()
  return title ? title[0].toUpperCase() + title.slice(1) : ''
}

function draftTask(title: string): TaskDraft {
  const has = (pattern: RegExp) => pattern.test(title)
  const ios = has(/\b(ios|iphone|ipad|swift(?:ui)?|widget|simulator|testflight|app store)\b/i)
  const labels = [
    has(/\b(bug|crash|fix|broken|error)\b/i) && 'Bug',
    has(/^(add|build|create|implement|support)\b/i) && 'Feature',
    has(/\b(design|copy|ui|ux|layout|icon|paywall)\b/i) && 'Design',
    ios && 'iOS',
  ].filter((label): label is string => !!label)
  const priority: Priority = has(/\b(urgent|asap|crash|outage)\b/i) ? 1 : has(/\b(bug|broken|fix)\b/i) ? 2 : 3
  const kind: TaskKind = ios ? 'ios' : has(/^(research|investigate|explore|find|review)\b/i) ? 'research' : 'code'
  return { title, priority, labels, kind }
}
