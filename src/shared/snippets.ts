import type { ISODate } from './types'

/**
 * Snippets: small pieces of UI an agent puts in front of the user, inline in a
 * task's thread or the Delegate conversation, when a bit of UI helps more than
 * text (a checklist with a button, options as cards, a table, a few numbers).
 *
 * Like the review brief, an agent sends *data*, never markup or code: Scop
 * checks it against the few shapes below and draws them with its own
 * components, so a snippet always looks like the app and can't run anything or
 * reach outside itself. What the user ticks and presses goes back to the agent
 * as their next message, the way a picked answer does. Pure, no dependencies.
 */

export type SnippetTone = 'neutral' | 'success' | 'warning' | 'danger'

export interface SnippetStat {
  label: string
  value: string
  detail?: string
}

export interface SnippetItem {
  /** What the agent gets back for this item, when it differs from the label (a path, a key). */
  id?: string
  label: string
  /** A second line: a path, a short explanation. */
  detail?: string
  /** A short figure on the right: "12.4 GB", "2 min". */
  meta?: string
}

export type SnippetBlock =
  | { type: 'text'; title?: string; markdown: string }
  | { type: 'callout'; tone: SnippetTone; markdown: string }
  | { type: 'stats'; items: SnippetStat[] }
  | { type: 'table'; title?: string; columns: string[]; rows: string[][] }
  | { type: 'bars'; title?: string; unit?: string; items: { label: string; value: number; detail?: string }[] }
  /** Items the user ticks; `checked` lists the indexes ticked to begin with. */
  | { type: 'checklist'; title?: string; items: SnippetItem[]; checked: number[] }
  /** Options shown as cards: pick one, or several with `multiple`. `selected`: picked to begin with. */
  | { type: 'options'; title?: string; items: (SnippetItem & { description?: string })[]; multiple?: boolean; selected: number[] }

export type InputBlock = Extract<SnippetBlock, { type: 'checklist' | 'options' }>

export type SnippetActionStyle = 'primary' | 'secondary' | 'danger'

export interface SnippetAction {
  label: string
  /** What the agent gets back, when it differs from the label. */
  id?: string
  /** primary: the main action (one per snippet); danger: it deletes or can't be undone; secondary: the rest. */
  style: SnippetActionStyle
}

/** What the user sent: the action they pressed and what was picked in each input block, by block index. */
export interface SnippetAnswer {
  action: number
  picks: Record<string, number[]>
  at: ISODate
}

export interface Snippet {
  title?: string
  blocks: SnippetBlock[]
  /** Buttons along the foot. Empty for a snippet that only shows something. */
  actions: SnippetAction[]
  /** Set once the user pressed an action; the snippet then shows what was sent and takes no more input. */
  answer?: SnippetAnswer
}

export const SNIPPET_BLOCK_TYPES = ['text', 'callout', 'stats', 'table', 'bars', 'checklist', 'options'] as const
const TONES: readonly string[] = ['neutral', 'success', 'warning', 'danger']
const STYLES: readonly string[] = ['primary', 'secondary', 'danger']

export const SNIPPET_LIMITS = { blocks: 12, items: 40, stats: 6, columns: 6, actions: 3 } as const

type Parsed<T> = { ok: true; value: T } | { ok: false; problem: string }

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, max: number): string | undefined => {
  const raw = typeof value === 'number' && Number.isFinite(value) ? String(value) : value
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, max) : undefined
}

function list(block: Record<string, unknown>, at: string, max: number = SNIPPET_LIMITS.items): Parsed<Record<string, unknown>[]> {
  if (!Array.isArray(block.items) || !block.items.length) return { ok: false, problem: `${at}: "items" must be a non-empty array.` }
  const items = block.items.slice(0, max)
  if (!items.every(isObject)) return { ok: false, problem: `${at}: every item must be an object.` }
  return { ok: true, value: items }
}

function item(raw: Record<string, unknown>): SnippetItem | undefined {
  const label = text(raw.label, 160)
  if (!label) return undefined
  const id = text(raw.id, 400)
  const detail = text(raw.detail, 300)
  const meta = text(raw.meta, 40)
  return { label, ...(id && id !== label && { id }), ...(detail && { detail }), ...(meta && { meta }) }
}

/** Indexes marked to begin with: each item's `checked` / `selected` flag, or the block's own list of indexes (a snippet parsed before). */
function flagged(block: Record<string, unknown>, items: Record<string, unknown>[], flag: string): number[] {
  const listed = block[flag]
  if (Array.isArray(listed)) return [...new Set(listed.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < items.length))].sort((a, b) => a - b)
  return items.flatMap((raw, i) => (raw[flag] === true ? [i] : []))
}

/**
 * Checks and trims what an agent sent, so the screen only gets shapes it knows
 * how to draw. Anything unknown is refused with a problem that names the block,
 * so the agent can fix it and call again.
 */
export function parseSnippet(input: unknown): Parsed<Snippet> {
  if (!isObject(input)) return { ok: false, problem: 'The snippet must be an object: { title?, blocks: [...], actions?: [...] }.' }
  const title = text(input.title, 120)
  if (!Array.isArray(input.blocks) || !input.blocks.length) return { ok: false, problem: '"blocks" must be a non-empty array.' }
  if (input.blocks.length > SNIPPET_LIMITS.blocks) return { ok: false, problem: `Use at most ${SNIPPET_LIMITS.blocks} blocks; a snippet should stay small.` }

  const blocks: SnippetBlock[] = []
  for (const [index, raw] of input.blocks.entries()) {
    const at = `blocks[${index}]`
    if (!isObject(raw)) return { ok: false, problem: `${at} must be an object.` }
    const blockTitle = text(raw.title, 120)
    const titled = blockTitle ? { title: blockTitle } : {}
    switch (raw.type) {
      case 'text': {
        const markdown = text(raw.markdown, 4000)
        if (!markdown) return { ok: false, problem: `${at}: "markdown" is required.` }
        blocks.push({ type: 'text', ...titled, markdown })
        break
      }
      case 'callout': {
        const markdown = text(raw.markdown, 1000)
        if (!markdown) return { ok: false, problem: `${at}: "markdown" is required.` }
        const tone = typeof raw.tone === 'string' && TONES.includes(raw.tone) ? (raw.tone as SnippetTone) : 'neutral'
        blocks.push({ type: 'callout', tone, markdown })
        break
      }
      case 'stats': {
        const items = list(raw, at, SNIPPET_LIMITS.stats)
        if (!items.ok) return items
        const stats: SnippetStat[] = []
        for (const stat of items.value) {
          const label = text(stat.label, 40)
          const value = text(stat.value, 40)
          if (!label || !value) return { ok: false, problem: `${at}: every stat needs "label" and "value".` }
          const detail = text(stat.detail, 80)
          stats.push({ label, value, ...(detail && { detail }) })
        }
        blocks.push({ type: 'stats', items: stats })
        break
      }
      case 'table': {
        const columns = Array.isArray(raw.columns) ? raw.columns.slice(0, SNIPPET_LIMITS.columns).map((c) => text(c, 60)) : []
        if (!columns.length || columns.some((c) => !c)) return { ok: false, problem: `${at}: "columns" must be 1 to ${SNIPPET_LIMITS.columns} non-empty strings.` }
        if (!Array.isArray(raw.rows) || !raw.rows.length) return { ok: false, problem: `${at}: "rows" must be a non-empty array of string arrays.` }
        const rows = raw.rows.slice(0, SNIPPET_LIMITS.items).map((row) => (Array.isArray(row) ? columns.map((_, i) => (row[i] == null ? '' : String(row[i]).slice(0, 300))) : undefined))
        if (rows.some((row) => !row)) return { ok: false, problem: `${at}: every row must be an array.` }
        blocks.push({ type: 'table', ...titled, columns: columns as string[], rows: rows as string[][] })
        break
      }
      case 'bars': {
        const items = list(raw, at)
        if (!items.ok) return items
        const bars = []
        for (const bar of items.value) {
          const label = text(bar.label, 80)
          if (!label || typeof bar.value !== 'number' || !Number.isFinite(bar.value) || bar.value < 0) {
            return { ok: false, problem: `${at}: every bar needs a "label" and a non-negative number "value".` }
          }
          const detail = text(bar.detail, 80)
          bars.push({ label, value: bar.value, ...(detail && { detail }) })
        }
        const unit = text(raw.unit, 20)
        blocks.push({ type: 'bars', ...titled, ...(unit && { unit }), items: bars })
        break
      }
      case 'checklist': {
        const items = list(raw, at)
        if (!items.ok) return items
        const parsed = items.value.map(item)
        if (parsed.some((i) => !i)) return { ok: false, problem: `${at}: every checklist item needs a "label".` }
        blocks.push({ type: 'checklist', ...titled, items: parsed as SnippetItem[], checked: flagged(raw, items.value, 'checked') })
        break
      }
      case 'options': {
        const items = list(raw, at, 9)
        if (!items.ok) return items
        if (items.value.length < 2) return { ok: false, problem: `${at}: give at least two options.` }
        const parsed = []
        for (const option of items.value) {
          const base = item(option)
          if (!base) return { ok: false, problem: `${at}: every option needs a "label".` }
          const description = text(option.description, 300)
          parsed.push({ ...base, ...(description && { description }) })
        }
        const multiple = raw.multiple === true
        const selected = flagged(raw, items.value, 'selected')
        blocks.push({ type: 'options', ...titled, items: parsed, ...(multiple && { multiple }), selected: multiple ? selected : selected.slice(0, 1) })
        break
      }
      default:
        return { ok: false, problem: `${at}: unknown type ${JSON.stringify(raw.type)}. Use one of ${SNIPPET_BLOCK_TYPES.join(', ')}.` }
    }
  }

  const actions: SnippetAction[] = []
  if (input.actions !== undefined) {
    if (!Array.isArray(input.actions)) return { ok: false, problem: '"actions" must be an array of { label, style?, id? }.' }
    if (input.actions.length > SNIPPET_LIMITS.actions) return { ok: false, problem: `Use at most ${SNIPPET_LIMITS.actions} actions.` }
    for (const [index, raw] of input.actions.entries()) {
      const label = isObject(raw) ? text(raw.label, 40) : typeof raw === 'string' ? text(raw, 40) : undefined
      if (!label) return { ok: false, problem: `actions[${index}]: "label" is required.` }
      const fields = isObject(raw) ? raw : {}
      const id = text(fields.id, 120)
      const style = typeof fields.style === 'string' && STYLES.includes(fields.style) ? (fields.style as SnippetActionStyle) : undefined
      actions.push({ label, ...(id && id !== label && { id }), style: style ?? (index === 0 ? 'primary' : 'secondary') })
    }
  }
  // One loud thing: the first primary (or danger) action stays primary, any later one steps down.
  let loud = false
  for (const action of actions) {
    if (action.style === 'secondary') continue
    if (loud) action.style = 'secondary'
    loud = true
  }
  const asks = blocks.some(isInput)
  // Something to pick but no button: a single set of options answers on click; anything else gets a Send.
  if (asks && !actions.length && !answersOnPick({ blocks, actions })) actions.push({ label: 'Send', style: 'primary' })
  return { ok: true, value: { ...(title && { title }), blocks, actions } }
}

export const isInput = (block: SnippetBlock): block is InputBlock => block.type === 'checklist' || block.type === 'options'

/** The snippet asks something back: it has buttons, or options that answer when picked. */
export const isInteractive = (snippet: Pick<Snippet, 'blocks' | 'actions'>): boolean => snippet.actions.length > 0 || answersOnPick(snippet)

/** Its only input is one set of single-pick options and there are no buttons: picking a card sends it, like a question's answers. */
export function answersOnPick(snippet: Pick<Snippet, 'blocks' | 'actions'>): boolean {
  const inputs = snippet.blocks.filter(isInput)
  return !snippet.actions.length && inputs.length === 1 && inputs[0].type === 'options' && !inputs[0].multiple
}

/** What each input block starts with, by block index. */
export function initialPicks(snippet: Pick<Snippet, 'blocks'>): Record<string, number[]> {
  const picks: Record<string, number[]> = {}
  snippet.blocks.forEach((block, i) => {
    if (block.type === 'checklist') picks[i] = [...block.checked]
    else if (block.type === 'options') picks[i] = [...block.selected]
  })
  return picks
}

/** Ticks or unticks an item; single-pick options keep only the latest pick. */
export function togglePickIn(snippet: Pick<Snippet, 'blocks'>, picks: Record<string, number[]>, blockIndex: number, itemIndex: number): Record<string, number[]> {
  const block = snippet.blocks[blockIndex]
  if (!block || !isInput(block) || itemIndex < 0 || itemIndex >= block.items.length) return picks
  const current = picks[blockIndex] ?? []
  const single = block.type === 'options' && !block.multiple
  const next = current.includes(itemIndex) ? (single ? current : current.filter((i) => i !== itemIndex)) : single ? [itemIndex] : [...current, itemIndex].sort((a, b) => a - b)
  return { ...picks, [blockIndex]: next }
}

/**
 * Whether an action can be pressed now. The primary and danger actions act on
 * what was picked, so they wait until something is; the others ("Not now")
 * never wait.
 */
export function canPress(snippet: Pick<Snippet, 'blocks' | 'actions'>, picks: Record<string, number[]>, actionIndex: number): boolean {
  const action = snippet.actions[actionIndex]
  if (!action) return false
  if (action.style === 'secondary') return true
  const inputs = snippet.blocks.flatMap((block, i) => (isInput(block) ? [i] : []))
  return !inputs.length || inputs.some((i) => (picks[i] ?? []).length > 0)
}

/** "`id`" after a label, when the agent gave one: what it needs to act on the pick. */
const named = (thing: { label: string; id?: string }) => (thing.id ? `${thing.label} (\`${thing.id}\`)` : thing.label)

/**
 * The message the user's answer sends: the action, then one line per input
 * block with what was picked. It reads well as the user's own message in the
 * thread, and carries each item's id for the agent.
 */
export function snippetAnswerText(snippet: Snippet, answer: Pick<SnippetAnswer, 'action' | 'picks'>): string {
  const action = snippet.actions[answer.action]
  const inputs = snippet.blocks.flatMap((block, i) => (isInput(block) ? [{ block, picks: (answer.picks[i] ?? []).filter((p) => p < block.items.length) }] : []))
  // Picking a card answered on its own: the card is the answer.
  if (!action && inputs.length === 1) {
    const picked = inputs[0].picks.map((p) => named(inputs[0].block.items[p]))
    return picked.join(', ')
  }
  const head = action ? `**${action.label}**${action.id ? ` (\`${action.id}\`)` : ''}` : 'Sent'
  const lines = inputs.map(({ block, picks }, n) => {
    const name = block.title ?? (block.type === 'checklist' ? (inputs.length > 1 ? `Checklist ${n + 1}` : 'Ticked') : 'Picked')
    if (!picks.length) return `- ${name}: none`
    const count = block.type === 'checklist' && block.items.length > 1 ? ` (${picks.length} of ${block.items.length})` : ''
    return `- ${name}${count}: ${picks.map((p) => named(block.items[p])).join(', ')}`
  })
  const titled = snippet.title ? `${head} · ${snippet.title}` : head
  return [titled, ...lines].join('\n')
}

/** One line for places that only have room for text: the card, the Delegate's inbox. */
export function snippetSummary(snippet: Pick<Snippet, 'title' | 'blocks'>): string {
  if (snippet.title) return snippet.title
  const first = snippet.blocks.find((b) => 'title' in b && b.title)
  return (first && 'title' in first && first.title) || 'A snippet to answer'
}

/** How the snippet tools describe the shapes, for the task agent's tool and the Delegate's alike. */
export const SNIPPET_SHAPES = [
  'snippet = { title?, blocks: [...], actions?: [...] }. Block types:',
  '{ type: "text", title?, markdown }',
  '{ type: "callout", tone: "neutral"|"success"|"warning"|"danger", markdown } (one line that must not be missed: "This can\'t be undone")',
  '{ type: "stats", items: [{ label, value, detail? }] } (up to 6 numbers)',
  '{ type: "table", title?, columns: string[], rows: string[][] }',
  '{ type: "bars", title?, unit?, items: [{ label, value: number, detail? }] } (a simple bar chart)',
  '{ type: "checklist", title?, items: [{ label, id?, detail?, meta?, checked? }] } (the user ticks items; checked: ticked to begin with)',
  '{ type: "options", title?, multiple?, items: [{ label, id?, description?, meta?, selected? }] } (2-9 options as cards; one, or several with multiple)',
  'actions = up to 3 buttons [{ label, style?: "primary"|"danger"|"secondary", id? }]; the first is primary unless styled. Use "danger" when it deletes or cannot be undone. The primary/danger button stays disabled until something is ticked or picked.',
  'A snippet whose only input is one single-pick "options" block and has no actions answers as soon as a card is clicked.',
  'Give items an `id` (a path, a key) when you need it to act on the pick: the answer lists each pick as "label (`id`)".',
  'meta is a short figure on the right ("12.4 GB"); detail is a second line (a path, a short reason).',
].join('\n')

/** When to reach for a snippet, for both agents' prompts. */
export const SNIPPET_WHEN =
  'Reach for a snippet only when UI helps more than text: the user picks or ticks among several things (folders to delete, which fixes to apply), compares options side by side, or reads numbers at a glance (a table, a few stats, a bar chart). For a plain question with a few answers use choices instead, and for a status note, an explanation or anything you would say in a sentence or a short list, write text. Keep it small: one decision per snippet.'
