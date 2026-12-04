/**
 * What the agent reads about a page, and what changed since it last looked.
 * Pure (see snapshot.test.ts): the page scripts collect a Snapshot, this turns
 * it into text. Every action answers with the changes, so the agent rarely
 * needs to read the whole page or take a screenshot to see what its step did.
 */

export interface SnapshotElement {
  ref: string
  role: string
  name: string
  /** What's typed into a field, when it isn't already its name. */
  value: string
  /** "disabled", "checked", "expanded", "selected", "focused", space-separated. */
  state: string
  /** Where to scroll to reach it when it's out of view; empty when it's in view. */
  where: string
}

export interface Snapshot {
  title: string
  url: string
  viewport: { width: number; height: number }
  scroll: { x: number; y: number; width: number; height: number }
  elements: SnapshotElement[]
  text: string
}

/** The most page text a full read carries. */
const MAX_TEXT = 4000
/** The most text a change report carries, added and removed. */
const MAX_ADDED_TEXT = 1500
const MAX_REMOVED_TEXT = 400
/** Lines this short are joined with " · " instead of taking a line each (labels, counts, badges). */
const SHORT_LINE = 40
/** A change report longer than this share of a full read is replaced by the full read. */
const FULL_READ_SHARE = 0.6

export function describeElement(element: SnapshotElement): string {
  const name = element.name ? ` "${element.name}"` : ''
  const value = element.value ? ` value "${element.value}"` : ''
  const notes = [element.state, element.where].filter(Boolean).join(', ')
  return `[${element.ref}] ${element.role}${name}${value}${notes ? ` (${notes})` : ''}`
}

/**
 * The page's text as lines: whitespace collapsed, blank and repeated lines
 * dropped, and without what the element list already says (a button's label).
 */
export function textLines(snapshot: Pick<Snapshot, 'text' | 'elements'>): string[] {
  const names = new Set(snapshot.elements.map((element) => element.name.toLowerCase()).filter(Boolean))
  const lines: string[] = []
  let previous = ''
  for (const raw of snapshot.text.split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line || line === previous || names.has(line.toLowerCase())) continue
    previous = line
    lines.push(line)
  }
  return lines
}

/** Joins runs of short lines (counts, badges, labels) with " · " instead of giving each a line of its own. */
export function joinShort(lines: readonly string[]): string[] {
  const out: string[] = []
  let run: string[] = []
  let length = 0
  const flush = () => {
    if (run.length) out.push(run.join(' · '))
    run = []
    length = 0
  }
  for (const line of lines) {
    if (line.length >= SHORT_LINE) {
      flush()
      out.push(line)
      continue
    }
    run.push(line)
    length += line.length + 3
    if (length > 100) flush()
  }
  flush()
  return out
}

function pageLine(snapshot: Snapshot): string {
  const { viewport, scroll } = snapshot
  return `Viewport ${viewport.width}x${viewport.height}, scrolled to ${scroll.x},${scroll.y} of ${scroll.width}x${scroll.height}`
}

/** The whole page, as scop_browser_read returns it. */
export function formatSnapshot(snapshot: Snapshot): string {
  const text = joinShort(textLines(snapshot)).join('\n')
  return [
    `# ${snapshot.title || '(untitled)'}`,
    snapshot.url,
    pageLine(snapshot),
    '',
    '## Interactive elements (act on one by ref or name)',
    snapshot.elements.length ? snapshot.elements.map((element) => describeElement(element)).join('\n') : '(none)',
    '',
    '## Text (besides the elements above)',
    text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n…(cut)` : text || '(empty)',
  ].join('\n')
}

/** Lines in `a` that aren't in `b`, counting repeats. */
function missingFrom(a: readonly string[], b: readonly string[]): string[] {
  const counts = new Map<string, number>()
  for (const line of b) counts.set(line, (counts.get(line) ?? 0) + 1)
  const out: string[] = []
  for (const line of a) {
    const left = counts.get(line) ?? 0
    if (left > 0) counts.set(line, left - 1)
    else out.push(line)
  }
  return out
}

function capped(raw: string[], max: number): string {
  const lines = joinShort(raw)
  let used = 0
  const kept: string[] = []
  for (const line of lines) {
    if (used + line.length > max && kept.length) break
    kept.push(line.length > max ? `${line.slice(0, max)}…` : line)
    used += line.length
  }
  const more = lines.length - kept.length
  return kept.map((line) => `  ${line}`).join('\n') + (more ? `\n  …and ${more} more line${more === 1 ? '' : 's'}` : '')
}

function sameDocument(a: string, b: string): boolean {
  return a.split('#')[0] === b.split('#')[0]
}

/**
 * What changed between two snapshots, for an action's answer: elements that
 * appeared, went or changed state, and text that appeared or went. Positions
 * are left out (refs stay valid as things move). A new page, or a change so big
 * the report would be most of a read, answers with the whole page instead.
 */
export function describeChanges(before: Snapshot | undefined, after: Snapshot): string {
  const full = formatSnapshot(after)
  if (!before || !sameDocument(before.url, after.url)) return `Now on a new page:\n${full}`

  const lines: string[] = []
  if (before.url !== after.url) lines.push(`URL is now ${after.url}`)
  if (before.title !== after.title) lines.push(`Title is now "${after.title}"`)
  if (before.scroll.x !== after.scroll.x || before.scroll.y !== after.scroll.y || before.scroll.height !== after.scroll.height) lines.push(pageLine(after))

  const old = new Map(before.elements.map((element) => [element.ref, element]))
  const now = new Set(after.elements.map((element) => element.ref))
  const added: string[] = []
  const changed: string[] = []
  for (const element of after.elements) {
    const was = old.get(element.ref)
    if (!was) added.push(`+ ${describeElement(element)}`)
    else if (was.name !== element.name || was.state !== element.state || was.value !== element.value || was.role !== element.role) {
      const what =
        was.state !== element.state
          ? ` (was ${was.state || 'plain'})`
          : was.value !== element.value
            ? ` (was ${was.value ? `"${was.value}"` : 'empty'})`
            : was.name !== element.name
              ? ` (was "${was.name}")`
              : ''
      changed.push(`~ ${describeElement(element)}${what}`)
    }
  }
  const removed = before.elements.filter((element) => !now.has(element.ref)).map((element) => `- [${element.ref}] ${element.role}${element.name ? ` "${element.name}"` : ''}`)

  const textBefore = textLines(before)
  const textAfter = textLines(after)
  const textAdded = missingFrom(textAfter, textBefore)
  const textRemoved = missingFrom(textBefore, textAfter)

  if (!lines.length && !added.length && !changed.length && !removed.length && !textAdded.length && !textRemoved.length) return 'Nothing on the page changed.'

  const parts = [...lines]
  if (added.length || changed.length || removed.length) parts.push('Elements:', ...added, ...changed, ...removed)
  if (textAdded.length) parts.push('Text that appeared:', capped(textAdded, MAX_ADDED_TEXT))
  if (textRemoved.length) parts.push('Text that went:', capped(textRemoved, MAX_REMOVED_TEXT))
  const report = `The page changed:\n${parts.join('\n')}`
  return report.length > full.length * FULL_READ_SHARE ? `The page changed a lot; here it is:\n${full}` : report
}
