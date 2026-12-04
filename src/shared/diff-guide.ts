/**
 * The agent's reading guide for a diff: a line on what each changed file does,
 * how much attention it needs, and short notes pinned to the lines that need
 * explaining. The agent writes it with scop_annotate_diff (or inside its review
 * brief); the Changes tab draws the notes between the lines they're about.
 */

export type NoteKind = 'explain' | 'why' | 'risk' | 'check'
export type FileWeight = 'key' | 'normal' | 'skim'

export interface DiffNote {
  path: string
  /** The line the note is about, on `side`; with endLine, a range. */
  line: number
  endLine?: number
  side: 'new' | 'old'
  kind: NoteKind
  title?: string
  text: string
}

export interface FileGuide {
  path: string
  summary: string
  weight?: FileWeight
}

export interface DiffGuide {
  files: FileGuide[]
  notes: DiffNote[]
  createdAt: string
}

export const NOTE_KINDS: readonly NoteKind[] = ['explain', 'why', 'risk', 'check']
const WEIGHTS: readonly string[] = ['key', 'normal', 'skim']
const MAX_FILES = 200
const MAX_NOTES = 120

type Parsed<T> = { ok: true; value: T } | { ok: false; problem: string }
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined)
const lineNo = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined)

/** Checks what the agent sent; the problem names the item, so it can fix it. */
export function parseGuide(input: unknown): Parsed<Omit<DiffGuide, 'createdAt'>> {
  if (!isObject(input)) return { ok: false, problem: 'Send an object with "files" and/or "notes".' }
  const files: FileGuide[] = []
  const notes: DiffNote[] = []
  if (input.files !== undefined && !Array.isArray(input.files)) return { ok: false, problem: '"files" must be an array.' }
  if (input.notes !== undefined && !Array.isArray(input.notes)) return { ok: false, problem: '"notes" must be an array.' }
  for (const [index, raw] of ((input.files as unknown[]) ?? []).slice(0, MAX_FILES).entries()) {
    const path = isObject(raw) ? text(raw.path, 400) : undefined
    const summary = isObject(raw) ? text(raw.summary, 240) : undefined
    if (!path || !summary) return { ok: false, problem: `files[${index}] needs "path" and "summary".` }
    const weight = isObject(raw) && typeof raw.weight === 'string' && WEIGHTS.includes(raw.weight) ? (raw.weight as FileWeight) : undefined
    files.push({ path, summary, ...(weight && { weight }) })
  }
  for (const [index, raw] of ((input.notes as unknown[]) ?? []).slice(0, MAX_NOTES).entries()) {
    if (!isObject(raw)) return { ok: false, problem: `notes[${index}] must be an object.` }
    const path = text(raw.path, 400)
    const line = lineNo(raw.line)
    const body = text(raw.text, 800)
    if (!path || !line || !body) return { ok: false, problem: `notes[${index}] needs "path", a positive "line" and "text".` }
    const end = lineNo(raw.endLine)
    const kind = typeof raw.kind === 'string' && (NOTE_KINDS as readonly string[]).includes(raw.kind) ? (raw.kind as NoteKind) : 'explain'
    const title = text(raw.title, 100)
    notes.push({ path, line, ...(end && end > line && { endLine: end }), side: raw.side === 'old' ? 'old' : 'new', kind, ...(title && { title }), text: body })
  }
  if (!files.length && !notes.length) return { ok: false, problem: 'Nothing to save: give at least one file summary or one note.' }
  return { ok: true, value: { files, notes } }
}

/**
 * A later guide replaces what it covers: a file's summary by path, and the
 * notes of every file it sends notes for. Everything else is kept, so the
 * agent can annotate a few files at a time.
 */
export function mergeGuide(previous: DiffGuide | undefined, next: DiffGuide): DiffGuide {
  if (!previous) return next
  const summarised = new Set(next.files.map((f) => f.path))
  const annotated = new Set(next.notes.map((n) => n.path))
  return {
    files: [...previous.files.filter((f) => !summarised.has(f.path)), ...next.files],
    notes: [...previous.notes.filter((n) => !annotated.has(n.path)), ...next.notes],
    createdAt: next.createdAt,
  }
}
