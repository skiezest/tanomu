import type { MapFile, MindMap } from '@shared/types'
import { buildMapGraph, dirName, entryNote, fileName, type MapGraph, isGhostId, isInstructionFile, isSkillFile, noteTitle, parseFrontMatter, GHOST_PREFIX, WIKI_LINK } from './links'

/**
 * What a librarian looks for in a map (knowledge/explore/skills-librarian.md): where it has gaps, which notes
 * hang on their own, what is written twice, and where a note names another without linking it. Pure, so the
 * Delegate's check_map tool and tests share it. Signals, not verdicts: the Delegate reads the notes before it
 * suggests a change.
 */
export interface MapHealth {
  notes: number
  links: number
  /** [[Links]] to notes that don't exist, with the notes that use them. */
  missing: { target: string; from: string[] }[]
  /** Skills that don't say when to use them, so an agent can't pick them. */
  undescribed: string[]
  /** Notes with a title, or front matter, and nothing else. */
  empty: string[]
  /** Notes nothing links to or names, and that link nowhere. The entry note and CLAUDE.md / AGENTS.md are roots, never orphans. */
  orphans: string[]
  /** Notes that probably say the same thing. */
  duplicates: { paths: string[]; why: string }[]
  /** A note named in another's text without a [[link]] to it. */
  unlinked: { path: string; title: string; from: string[] }[]
  /** Skills and instruction files that break the guidance on writing them, so agents may skip or misread them. */
  lint: { path: string; problems: string[] }[]
}

/** Two notes sharing at least this much of their vocabulary probably cover the same thing. */
const SIMILAR = 0.6
/** Notes with fewer distinct words than this are too short to compare. */
const MIN_WORDS = 12
/** Comparing every pair grows fast: past this many notes, only names are compared. */
const MAX_COMPARED = 600
/** A title shorter than this ("ui", "api") is too common a word to count as a mention. */
const MIN_MENTION = 5

export function checkMapHealth(files: MapFile[], kind: MindMap['kind'] = 'notes'): MapHealth {
  const graph = buildMapGraph(files, kind)
  const entry = entryNote(files)?.path
  const connected = new Set<string>()
  const missing = new Map<string, { target: string; from: Set<string> }>()
  let links = 0
  for (const edge of graph.edges) {
    if (isGhostId(edge.target)) {
      const key = edge.target.slice(GHOST_PREFIX.length)
      const entryOf = missing.get(key) ?? { target: graph.ghosts.get(key) ?? key, from: new Set<string>() }
      entryOf.from.add(edge.source)
      missing.set(key, entryOf)
      continue
    }
    links++
    // A CLAUDE.md is in scope of every skill under it: that says nothing about whether anything points at the skill.
    if (edge.kind === 'scope') continue
    connected.add(edge.source)
    connected.add(edge.target)
  }

  return {
    notes: files.length,
    links,
    missing: [...missing.values()].map(({ target, from }) => ({ target, from: [...from].sort() })).sort((a, b) => b.from.length - a.from.length || a.target.localeCompare(b.target)),
    undescribed: files.filter((f) => isSkillFile(f.path) && !parseFrontMatter(f.content).data.description?.trim()).map((f) => f.path),
    empty: files.filter((f) => isEmpty(f.content)).map((f) => f.path),
    orphans: files.filter((f) => f.path !== entry && !isInstructionFile(f.path) && !connected.has(f.path) && !isEmpty(f.content)).map((f) => f.path),
    duplicates: duplicatesOf(files),
    unlinked: unlinkedMentions(files, kind, graph),
    lint: files.flatMap((file) => {
      const problems = isSkillFile(file.path) ? lintSkill(file) : isInstructionFile(file.path) ? lintInstructions(file) : []
      return problems.length ? [{ path: file.path, problems }] : []
    }),
  }
}

/* ───────── Skill guidance ───────── */

/**
 * The checks a prompt engineer would run by hand, from Anthropic's skill authoring guidance and the Agent
 * Skills spec (knowledge/research/ai-setup-tools.md): mistakes that never error, the agent just does worse.
 */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_NAME = 64
const MAX_DESCRIPTION = 1024
/** Shorter than this, a description can't say both what a skill does and when to use it. */
const MIN_DESCRIPTION = 40
const MAX_SKILL_LINES = 500
const MAX_INSTRUCTION_LINES = 200
/** Words in capitals that shout a rule instead of explaining it. Past this many, say so. */
const SHOUTING = /\b(?:MUST|NEVER|ALWAYS|IMPORTANT|CRITICAL|DO NOT)\b/g
const MAX_SHOUTS = 3
/** A description that names when to use the skill. */
const SAYS_WHEN = /\b(?:when|whenever|use (?:it |this )?(?:for|to|if|on)|if (?:the|you|a)|for (?:any|tasks|questions|requests)|before|after)\b/i
/** A description in the first or second person ("I can…", "You can…") rather than the third ("Processes…"). */
const NOT_THIRD_PERSON = /^(?:i|i'm|i’m|you|we|let me|this skill lets you)\b|\b(?:I can|I will|you can|you should)\b/i

function lintSkill(file: MapFile): string[] {
  const { data, body } = parseFrontMatter(file.content)
  const problems: string[] = []
  const folder = fileName(dirName(file.path))
  const name = data.name?.trim()
  if (name && (!SKILL_NAME.test(name) || name.length > MAX_NAME)) problems.push(`its name “${name}” should be lowercase letters, digits and hyphens, at most ${MAX_NAME} characters`)
  else if (name && folder && name !== folder) problems.push(`its name “${name}” doesn't match its folder “${folder}”`)
  const description = data.description?.trim()
  if (description) {
    if (description.length > MAX_DESCRIPTION) problems.push(`its description is ${description.length.toLocaleString('en')} characters; the limit is ${MAX_DESCRIPTION.toLocaleString('en')}`)
    else if (description.length < MIN_DESCRIPTION) problems.push(`its description is too short to tell when to use it`)
    else if (!SAYS_WHEN.test(description)) problems.push(`its description says what it does but not when to use it`)
    if (NOT_THIRD_PERSON.test(description)) problems.push(`its description should be in the third person (“Writes…”, not “I can…” or “You can…”)`)
  }
  const lines = body.split('\n').length
  if (lines > MAX_SKILL_LINES) problems.push(`it's ${lines} lines; keep SKILL.md under ${MAX_SKILL_LINES} and move details into reference files`)
  const shouts = body.match(SHOUTING)?.length ?? 0
  if (shouts > MAX_SHOUTS) problems.push(`it shouts ${shouts} rules in capitals (MUST, NEVER…); saying why works better`)
  return problems
}

function lintInstructions(file: MapFile): string[] {
  const problems: string[] = []
  const lines = file.content.split('\n').length
  if (lines > MAX_INSTRUCTION_LINES) problems.push(`it's ${lines} lines and loads into every session; keep it under ${MAX_INSTRUCTION_LINES} and move procedures into skills`)
  const shouts = file.content.match(SHOUTING)?.length ?? 0
  if (shouts > MAX_SHOUTS) problems.push(`it shouts ${shouts} rules in capitals (MUST, NEVER…); saying why works better`)
  return problems
}

/** Nothing but headings, front matter and blank lines. */
function isEmpty(content: string): boolean {
  const { body } = parseFrontMatter(content)
  return body.replace(/^#.*$/gm, '').trim().length < 3
}

/* ───────── Duplicates ───────── */

const STOP = new Set(
  'the and for with that this from into when what which your you are was were will can not but use used uses using its it’s their them they there then than also each only more most some such have has had been being how why who about over under after before here like just make makes made should would could must does do done any all one two'.split(' '),
)

/** The distinct words a note is made of, front matter's description included and link brackets left out. */
function vocabulary(file: MapFile): Set<string> {
  const { data, body } = parseFrontMatter(file.content)
  const text = `${data.description ?? ''} ${body}`.toLowerCase().replace(/[`*_>#[\]()|]/g, ' ')
  return new Set(text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]{2,}/gu)?.filter((word) => !STOP.has(word)) ?? [])
}

function overlap(a: Set<string>, b: Set<string>): number {
  let shared = 0
  for (const word of a) if (b.has(word)) shared++
  return shared / (a.size + b.size - shared)
}

function duplicatesOf(files: MapFile[]): MapHealth['duplicates'] {
  const found: MapHealth['duplicates'] = []
  const paired = new Set<string>()
  const pairKey = (a: string, b: string) => (a < b ? `${a}\0${b}` : `${b}\0${a}`)

  // The same name twice: two skills an agent can't tell apart, or a note copied into another folder.
  const byTitle = new Map<string, string[]>()
  for (const file of files) {
    if (isInstructionFile(file.path)) continue
    const title = noteTitle(file).toLowerCase()
    byTitle.set(title, [...(byTitle.get(title) ?? []), file.path])
  }
  for (const [title, paths] of byTitle) {
    if (paths.length < 2) continue
    found.push({ paths, why: `both called “${title}”` })
    for (const a of paths) for (const b of paths) if (a !== b) paired.add(pairKey(a, b))
  }

  // Different names, nearly the same words.
  if (files.length <= MAX_COMPARED) {
    const words = files.filter((f) => !isInstructionFile(f.path)).map((file) => ({ path: file.path, words: vocabulary(file) })).filter((f) => f.words.size >= MIN_WORDS)
    for (let i = 0; i < words.length; i++) {
      for (let j = i + 1; j < words.length; j++) {
        const a = words[i]
        const b = words[j]
        if (paired.has(pairKey(a.path, b.path))) continue
        const share = overlap(a.words, b.words)
        if (share >= SIMILAR) found.push({ paths: [a.path, b.path], why: `${Math.round(share * 100)}% of their words are the same` })
      }
    }
  }
  return found
}

/* ───────── Unlinked mentions ───────── */

/** Notes named in another note's prose without a link: where a [[link]] would join them up. */
function unlinkedMentions(files: MapFile[], kind: MindMap['kind'], graph: MapGraph): MapHealth['unlinked'] {
  const byPath = new Map(files.map((f) => [f.path, f]))
  if (kind === 'skills') {
    // The skills graph already finds these, for skills named in other files.
    return [...graph.mentions]
      .map(([path, mentions]) => ({ path, title: byPath.has(path) ? noteTitle(byPath.get(path)!) : path, from: mentions.map((m) => m.from).sort() }))
      .sort((a, b) => a.path.localeCompare(b.path))
  }
  if (files.length > MAX_COMPARED) return []
  const linkedFrom = (path: string) => new Set(graph.backlinks.get(path)?.map((b) => b.from))
  const prose = new Map(files.map((f) => [f.path, proseOf(f.content).toLowerCase()]))
  const found: MapHealth['unlinked'] = []
  for (const file of files) {
    const title = noteTitle(file)
    if (title.length < MIN_MENTION || isInstructionFile(file.path)) continue
    const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escape(title.toLowerCase())}($|[^\\p{L}\\p{N}])`, 'u')
    const linked = linkedFrom(file.path)
    const from = files.filter((other) => other.path !== file.path && !linked.has(other.path) && pattern.test(prose.get(other.path)!)).map((other) => other.path)
    if (from.length) found.push({ path: file.path, title, from: from.sort() })
  }
  return found
}

/** The text a reader sees: no front matter, code, or links (a linked name isn't an unlinked mention). */
function proseOf(content: string): string {
  return parseFrontMatter(content)
    .body.replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(WIKI_LINK, ' ')
    .replace(/\[[^\]]*\]\([^)]*\)/g, ' ')
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/* ───────── For the Delegate ───────── */

/** How many of each kind the Delegate reads; it can always read the notes themselves. */
const LISTED = 15

const list = <T>(items: T[], line: (item: T) => string) => [...items.slice(0, LISTED).map((item) => `- ${line(item)}`), ...(items.length > LISTED ? [`- …and ${items.length - LISTED} more`] : [])]

/** The check as the Delegate reads it: one line per finding, grouped, quietest when there's nothing to say. */
export function describeHealth(name: string, health: MapHealth): string {
  const lines = [`${name}: ${health.notes} ${health.notes === 1 ? 'note' : 'notes'}, ${health.links} ${health.links === 1 ? 'link' : 'links'}.`]
  const gaps = [
    ...health.missing.map((m) => `[[${m.target}]] doesn't exist yet; linked from ${m.from.join(', ')}`),
    ...health.undescribed.map((path) => `${path} has no description, so agents can't tell when to use it`),
    ...health.empty.map((path) => `${path} has nothing in it`),
  ]
  if (gaps.length) lines.push('Gaps:', ...list(gaps, (gap) => gap))
  if (health.orphans.length) lines.push('Orphans (nothing links to or names them, and they link nowhere):', ...list(health.orphans, (path) => path))
  if (health.duplicates.length) lines.push('Likely duplicates:', ...list(health.duplicates, (d) => `${d.paths.join(' and ')}: ${d.why}`))
  if (health.unlinked.length) lines.push('Named without a link (where a [[link]] would join them):', ...list(health.unlinked, (u) => `“${u.title}” (${u.path}) in ${u.from.join(', ')}`))
  if (health.lint.length) lines.push('Against the skill guidance (agents may skip or misread these):', ...list(health.lint, (l) => `${l.path}: ${l.problems.join('; ')}`))
  if (lines.length === 1) lines.push('No gaps, orphans or duplicates stand out.')
  return lines.join('\n')
}
