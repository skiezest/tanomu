import type { Attachment } from './types'

/**
 * The review brief: a short page about a task's change, shown before its diff.
 * The agent writes it as data (scop_review_brief) and Scop draws it with its
 * own components, so it always looks like the app and can't run anything. When
 * the agent wrote none, the Review screen builds one from the diff itself.
 */

export type BriefLevel = 'low' | 'medium' | 'high'

/** A place in the diff a block can point at; clicking it opens the line. */
export interface BriefLink {
  path?: string
  line?: number
}

export type BriefBlock =
  | { type: 'text'; title?: string; markdown: string }
  | { type: 'stats'; items: { label: string; value: string; detail?: string }[] }
  | { type: 'files'; title?: string; items: ({ path: string; what: string; risk?: BriefLevel } & BriefLink)[] }
  | { type: 'risks'; title?: string; items: ({ title: string; detail?: string; level: BriefLevel } & BriefLink)[] }
  | { type: 'checklist'; title?: string; items: ({ text: string } & BriefLink)[] }
  | { type: 'bars'; title?: string; unit?: string; items: { label: string; value: number; detail?: string }[] }
  | { type: 'table'; title?: string; columns: string[]; rows: string[][] }
  | { type: 'images'; title?: string; items: { attachment: Attachment; caption?: string }[] }

export interface ReviewBrief {
  headline: string
  summary: string
  blocks: BriefBlock[]
  /** Who wrote it: the task's agent, or Scop from the diff alone. */
  by: 'agent' | 'scop'
  createdAt: string
}

/** What the agent sends: images name a file on disk, which Scop copies in as an attachment. */
export type BriefInputBlock = Exclude<BriefBlock, { type: 'images' }> | { type: 'images'; title?: string; items: { path: string; caption?: string }[] }
export interface BriefInput {
  headline: string
  summary: string
  blocks: BriefInputBlock[]
}

export const BRIEF_BLOCK_TYPES = ['text', 'stats', 'files', 'risks', 'checklist', 'bars', 'table', 'images'] as const

const MAX_BLOCKS = 16
const MAX_ITEMS = 40
const LEVELS: readonly string[] = ['low', 'medium', 'high']

type Parsed<T> = { ok: true; value: T } | { ok: false; problem: string }

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined)
const optional = (value: unknown, max: number) => text(value, max)

function link(item: Record<string, unknown>): BriefLink {
  const path = optional(item.path, 400)
  const line = typeof item.line === 'number' && Number.isInteger(item.line) && item.line > 0 ? item.line : undefined
  return { ...(path && { path }), ...(line && { line }) }
}

function items(block: Record<string, unknown>, at: string): Parsed<Record<string, unknown>[]> {
  if (!Array.isArray(block.items) || !block.items.length) return { ok: false, problem: `${at}: "items" must be a non-empty array.` }
  const list = block.items.slice(0, MAX_ITEMS)
  if (!list.every(isObject)) return { ok: false, problem: `${at}: every item must be an object.` }
  return { ok: true, value: list }
}

/**
 * Checks and trims what an agent sent, so the screen only ever gets the shapes
 * it knows how to draw. The problem names the block, so the agent can fix it.
 */
export function parseBrief(input: unknown): Parsed<BriefInput> {
  if (!isObject(input)) return { ok: false, problem: 'The brief must be an object.' }
  const headline = text(input.headline, 160)
  const summary = text(input.summary, 1200)
  if (!headline) return { ok: false, problem: '"headline" is required: one line on what the change does.' }
  if (!summary) return { ok: false, problem: '"summary" is required: two or three sentences on what changed and why.' }
  if (!Array.isArray(input.blocks)) return { ok: false, problem: '"blocks" must be an array (it may be empty).' }
  const blocks: BriefInputBlock[] = []
  for (const [index, raw] of input.blocks.slice(0, MAX_BLOCKS).entries()) {
    const at = `blocks[${index}]`
    if (!isObject(raw)) return { ok: false, problem: `${at} must be an object.` }
    const title = optional(raw.title, 120)
    const titled = title ? { title } : {}
    switch (raw.type) {
      case 'text': {
        const markdown = text(raw.markdown, 4000)
        if (!markdown) return { ok: false, problem: `${at}: "markdown" is required.` }
        blocks.push({ type: 'text', ...titled, markdown })
        break
      }
      case 'stats': {
        const list = items(raw, at)
        if (!list.ok) return list
        const parsed = list.value.map((item) => ({ label: text(item.label, 40), value: text(String(item.value ?? ''), 40), detail: optional(item.detail, 80) }))
        if (parsed.some((item) => !item.label || !item.value)) return { ok: false, problem: `${at}: every stat needs "label" and "value".` }
        blocks.push({ type: 'stats', items: parsed.slice(0, 6).map(({ label, value, detail }) => ({ label: label!, value: value!, ...(detail && { detail }) })) })
        break
      }
      case 'files': {
        const list = items(raw, at)
        if (!list.ok) return list
        const parsed = []
        for (const item of list.value) {
          const path = text(item.path, 400)
          const what = text(item.what, 300)
          if (!path || !what) return { ok: false, problem: `${at}: every file needs "path" and "what".` }
          const risk = typeof item.risk === 'string' && LEVELS.includes(item.risk) ? (item.risk as BriefLevel) : undefined
          parsed.push({ ...link(item), path, what, ...(risk && { risk }) })
        }
        blocks.push({ type: 'files', ...titled, items: parsed })
        break
      }
      case 'risks': {
        const list = items(raw, at)
        if (!list.ok) return list
        const parsed = []
        for (const item of list.value) {
          const itemTitle = text(item.title, 160)
          if (!itemTitle) return { ok: false, problem: `${at}: every risk needs a "title".` }
          if (typeof item.level !== 'string' || !LEVELS.includes(item.level)) return { ok: false, problem: `${at}: "level" must be "low", "medium" or "high".` }
          const detail = optional(item.detail, 600)
          parsed.push({ ...link(item), title: itemTitle, level: item.level as BriefLevel, ...(detail && { detail }) })
        }
        blocks.push({ type: 'risks', ...titled, items: parsed })
        break
      }
      case 'checklist': {
        const list = items(raw, at)
        if (!list.ok) return list
        const parsed = list.value.map((item) => ({ ...link(item), text: text(item.text, 300) }))
        if (parsed.some((item) => !item.text)) return { ok: false, problem: `${at}: every checklist item needs "text".` }
        blocks.push({ type: 'checklist', ...titled, items: parsed.map((item) => ({ ...item, text: item.text! })) })
        break
      }
      case 'bars': {
        const list = items(raw, at)
        if (!list.ok) return list
        const parsed = []
        for (const item of list.value) {
          const label = text(item.label, 80)
          if (!label || typeof item.value !== 'number' || !Number.isFinite(item.value) || item.value < 0) {
            return { ok: false, problem: `${at}: every bar needs a "label" and a non-negative number "value".` }
          }
          const detail = optional(item.detail, 80)
          parsed.push({ label, value: item.value, ...(detail && { detail }) })
        }
        const unit = optional(raw.unit, 20)
        blocks.push({ type: 'bars', ...titled, ...(unit && { unit }), items: parsed })
        break
      }
      case 'table': {
        const columns = Array.isArray(raw.columns) ? raw.columns.slice(0, 6).map((c) => text(c, 60)) : []
        if (!columns.length || columns.some((c) => !c)) return { ok: false, problem: `${at}: "columns" must be 1 to 6 non-empty strings.` }
        if (!Array.isArray(raw.rows) || !raw.rows.length) return { ok: false, problem: `${at}: "rows" must be a non-empty array of string arrays.` }
        const rows = raw.rows.slice(0, MAX_ITEMS).map((row) => (Array.isArray(row) ? columns.map((_, i) => (row[i] === undefined ? '' : String(row[i]).slice(0, 300))) : undefined))
        if (rows.some((row) => !row)) return { ok: false, problem: `${at}: every row must be an array.` }
        blocks.push({ type: 'table', ...titled, columns: columns as string[], rows: rows as string[][] })
        break
      }
      case 'images': {
        const list = items(raw, at)
        if (!list.ok) return list
        const parsed = []
        for (const item of list.value.slice(0, 8)) {
          const path = text(item.path, 1000)
          if (!path) return { ok: false, problem: `${at}: every image needs a "path" to a PNG or JPEG.` }
          const caption = optional(item.caption, 200)
          parsed.push({ path, ...(caption && { caption }) })
        }
        blocks.push({ type: 'images', ...titled, items: parsed })
        break
      }
      default:
        return { ok: false, problem: `${at}: unknown type ${JSON.stringify(raw.type)}. Use one of ${BRIEF_BLOCK_TYPES.join(', ')}.` }
    }
  }
  return { ok: true, value: { headline, summary, blocks } }
}
