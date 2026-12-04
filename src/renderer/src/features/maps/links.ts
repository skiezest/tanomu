import type { MapFile, MindMap } from '@shared/types'

/**
 * Pure link logic for mind maps: parsing [[wiki links]] and relative markdown
 * links, resolving them to files, and building the graph and backlinks.
 * Everything here is synchronous and side-effect free so it can be memoised.
 */

export interface WikiLink {
  /** What the link points at, without alias or heading: "architecture" in [[architecture#Layers|Arch]]. */
  target: string
  alias?: string
  heading?: string
  /** Offsets of the whole link, brackets included. */
  from: number
  to: number
}

/** [[target]], [[target|alias]], [[target#heading]]. Targets can't contain brackets, pipes or newlines. */
export const WIKI_LINK = /\[\[([^\[\]|\n]+?)(?:\|([^\[\]\n]+?))?\]\]/g

/** [text](relative/path.md) — only local markdown targets count as links. */
const MARKDOWN_LINK = /\[[^\]\n]*\]\(<?([^)\s>]+?\.mdc?)(?:#[^)\s]*)?>?(?:\s+"[^"]*")?\)/g

const FENCE = /^(```|~~~)/

export function parseWikiTarget(raw: string): Pick<WikiLink, 'target' | 'heading'> {
  const [target, heading] = raw.split('#', 2)
  return { target: target.trim(), heading: heading?.trim() || undefined }
}

/** Extracts wiki links, skipping fenced code blocks and inline code. */
export function extractWikiLinks(content: string): WikiLink[] {
  const links: WikiLink[] = []
  forEachProseLine(content, (line, offset) => {
    for (const match of line.matchAll(WIKI_LINK)) {
      const { target, heading } = parseWikiTarget(match[1])
      if (!target) continue
      const from = offset + match.index
      links.push({ target, heading, alias: match[2]?.trim(), from, to: from + match[0].length })
    }
  })
  return links
}

function extractMarkdownLinks(content: string): string[] {
  const targets: string[] = []
  forEachProseLine(content, (line) => {
    for (const match of line.matchAll(MARKDOWN_LINK)) {
      if (!/^[a-z]+:/i.test(match[1])) targets.push(decodeURI(match[1]))
    }
  })
  return targets
}

/** Calls `fn` for each line outside fenced code, with inline code blanked out (offsets preserved). */
function forEachProseLine(content: string, fn: (line: string, offset: number) => void) {
  let inFence = false
  let offset = 0
  for (const line of content.split('\n')) {
    if (FENCE.test(line.trimStart())) inFence = !inFence
    else if (!inFence) fn(line.replace(/`[^`]*`/g, (code) => ' '.repeat(code.length)), offset)
    offset += line.length + 1
  }
}

/* ───────── Names ───────── */

export const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export const dirName = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const stripExtension = (name: string) => name.replace(/\.mdc?$/i, '')

export const isSkillFile = (path: string) => fileName(path) === 'SKILL.md'
export const isInstructionFile = (path: string) => /^(CLAUDE|AGENTS)\.md$/.test(fileName(path))

/** Minimal front matter: `key: value` lines between leading `---` fences. */
export function parseFrontMatter(content: string): { data: Record<string, string>; body: string; length: number } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(content)
  if (!match) return { data: {}, body: content, length: 0 }
  const data: Record<string, string> = {}
  for (const line of match[1].split('\n')) {
    const pair = /^([\w-]+):\s*(.*)$/.exec(line)
    if (pair) data[pair[1]] = pair[2].trim().replace(/^(['"])(.*)\1$/, '$2')
  }
  return { data, body: content.slice(match[0].length), length: match[0].length }
}

/** The note a map opens on and its tree grows from: index, README or CLAUDE.md, else a skill, else the first file. */
export function entryNote(files: MapFile[]): MapFile | undefined {
  return files.find((f) => /^(index|readme|claude)\.md$/i.test(f.path)) ?? files.find((f) => isSkillFile(f.path)) ?? files[0]
}

/**
 * The name a file goes by in links and in the graph. A skill is named after its
 * folder (or the `name:` in its front matter); every other note after its file.
 */
export function noteTitle(file: MapFile): string {
  if (isSkillFile(file.path)) {
    return parseFrontMatter(file.content).data.name || fileName(dirName(file.path)) || 'SKILL'
  }
  if (isInstructionFile(file.path)) {
    const folder = fileName(dirName(file.path))
    return folder ? `${folder}/${fileName(file.path)}` : fileName(file.path)
  }
  return stripExtension(fileName(file.path))
}

/** Lower-cased keys a link may use to reach a file. */
function linkKeys(file: MapFile): string[] {
  const keys = [stripExtension(file.path), stripExtension(fileName(file.path))]
  if (isSkillFile(file.path)) {
    keys.push(fileName(dirName(file.path)))
    const name = parseFrontMatter(file.content).data.name
    if (name) keys.push(name)
  }
  return keys.map((key) => key.toLowerCase())
}

/* ───────── Resolution ───────── */

export interface LinkIndex {
  resolve(target: string): string | undefined
  files: MapFile[]
}

/** Builds a case-insensitive resolver. Shorter paths win when two files share a name. */
export function createLinkIndex(files: MapFile[]): LinkIndex {
  const byKey = new Map<string, string>()
  const ordered = [...files].sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path))
  for (const file of ordered) {
    for (const key of linkKeys(file)) if (!byKey.has(key)) byKey.set(key, file.path)
  }
  return {
    files,
    resolve: (target) => byKey.get(stripExtension(target.trim()).toLowerCase().replace(/^\.?\//, '')),
  }
}

/** Joins a relative markdown link onto the linking file's folder. */
function resolveRelative(from: string, target: string): string {
  const parts = target.startsWith('/') ? [] : dirName(from).split('/').filter(Boolean)
  for (const segment of target.split('/')) {
    if (segment === '..') parts.pop()
    else if (segment && segment !== '.') parts.push(segment)
  }
  return parts.join('/')
}

/** The file path a new note for an unresolved link should get. */
export function pathForTarget(target: string, map: Pick<MindMap, 'kind'>): string {
  const clean = target.trim().replace(/[\\:*?"<>|]/g, '-').replace(/^\/+/, '')
  if (map.kind === 'skills' && !clean.includes('/')) return `.claude/skills/${clean}/SKILL.md`
  return /\.mdc?$/i.test(clean) ? clean : `${clean}.md`
}

/* ───────── Graph ───────── */

export type EdgeKind = 'link' | 'mention' | 'scope'

export interface GraphEdge {
  source: string
  target: string
  kind: EdgeKind
}

export interface Backlink {
  from: string
  /** The line the link sits on, for context. */
  excerpt: string
}

export interface MapGraph {
  /** Unresolved link targets, keyed by lower-cased target, so the graph can show them as ghosts. */
  ghosts: Map<string, string>
  edges: GraphEdge[]
  backlinks: Map<string, Backlink[]>
  /** Skills maps: files that name a skill without linking it (Obsidian's "unlinked mentions"). */
  mentions: Map<string, Backlink[]>
  index: LinkIndex
}

/**
 * Links between files of one map. Besides explicit links, skills maps get two
 * implicit kinds so a codebase's skills read as a map even when they never link:
 * "mention" when a skill's name appears in another file, and "scope" from a
 * CLAUDE.md / AGENTS.md to the skills in its folder.
 */
export function buildMapGraph(files: MapFile[], kind: MindMap['kind'] = 'notes'): MapGraph {
  const index = createLinkIndex(files)
  const edges: GraphEdge[] = []
  const seen = new Set<string>()
  const ghosts = new Map<string, string>()
  const backlinks = new Map<string, Backlink[]>()
  const mentions = new Map<string, Backlink[]>()
  const paths = new Set(files.map((f) => f.path))

  const addEdge = (source: string, target: string, edgeKind: EdgeKind) => {
    if (source === target) return
    const id = source < target ? `${source}\0${target}` : `${target}\0${source}`
    if (seen.has(id)) return
    seen.add(id)
    edges.push({ source, target, kind: edgeKind })
  }
  const addTo = (into: Map<string, Backlink[]>) => (target: string, from: string, excerpt: string) => {
    const list = into.get(target) ?? []
    if (!list.some((b) => b.from === from)) list.push({ from, excerpt })
    into.set(target, list)
  }
  const addBacklink = addTo(backlinks)

  for (const file of files) {
    for (const link of extractWikiLinks(file.content)) {
      const excerpt = lineAround(file.content, link.from)
      const path = index.resolve(link.target)
      if (path) {
        addEdge(file.path, path, 'link')
        if (path !== file.path) addBacklink(path, file.path, excerpt)
      } else {
        const key = link.target.toLowerCase()
        if (!ghosts.has(key)) ghosts.set(key, link.target)
        addEdge(file.path, ghostId(key), 'link')
      }
    }
    for (const target of extractMarkdownLinks(file.content)) {
      const resolved = resolveRelative(file.path, target)
      const path = paths.has(resolved) ? resolved : undefined
      if (path && path !== file.path) {
        addEdge(file.path, path, 'link')
        addBacklink(path, file.path, lineAround(file.content, file.content.indexOf(target)))
      }
    }
  }

  if (kind === 'skills') addImplicitSkillEdges(files, addEdge, addTo(mentions))
  for (const [target, list] of mentions) {
    const linked = new Set(backlinks.get(target)?.map((b) => b.from))
    const unlinked = list.filter((m) => !linked.has(m.from))
    if (unlinked.length) mentions.set(target, unlinked)
    else mentions.delete(target)
  }
  return { ghosts, edges, backlinks, mentions, index }
}

function addImplicitSkillEdges(
  files: MapFile[],
  addEdge: (a: string, b: string, kind: EdgeKind) => void,
  addMention: (target: string, from: string, excerpt: string) => void,
) {
  const skills = files.filter((f) => isSkillFile(f.path)).map((f) => ({ path: f.path, name: noteTitle(f).toLowerCase() }))
  // Short or one-word names ("ui", "tests") are too common to count as a mention.
  const byName = new Map<string, string[]>()
  for (const skill of skills) {
    if (skill.name.length < 5 || !/[-_]/.test(skill.name)) continue
    byName.set(skill.name, [...(byName.get(skill.name) ?? []), skill.path])
  }
  // One pass over each file's words instead of one search per skill: the work grows with the text, not files × skills.
  for (const file of files) {
    const text = file.content.toLowerCase()
    const found = new Set<string>()
    for (const match of text.matchAll(WORD)) {
      const name = match[0]
      if (found.has(name)) continue
      const paths = byName.get(name)
      if (!paths) continue
      found.add(name)
      const target = nearest(file.path, paths)
      if (!target) continue
      addEdge(file.path, target, 'mention')
      addMention(target, file.path, lineAround(file.content, match.index))
    }
    if (isInstructionFile(file.path)) {
      const scope = dirName(file.path)
      for (const skill of skills) if (!scope || skill.path.startsWith(`${scope}/`)) addEdge(file.path, skill.path, 'scope')
    }
  }
}

/** A skill name counts only as a whole word: runs of letters, digits, "_" and "-". */
const WORD = /[\w-]+/g

/** When several skills share a name (copies in nested packages), a mention means the one closest to the mentioning file. */
function nearest(from: string, paths: string[]): string | undefined {
  let best: string | undefined
  let bestShared = -1
  for (const path of paths) {
    if (path === from) continue
    const shared = sharedSegments(from, path)
    if (shared > bestShared) {
      best = path
      bestShared = shared
    }
  }
  return best
}

function sharedSegments(a: string, b: string): number {
  const left = a.split('/')
  const right = b.split('/')
  let count = 0
  while (count < left.length - 1 && count < right.length - 1 && left[count] === right[count]) count++
  return count
}

export const GHOST_PREFIX = '\0ghost:'
export const ghostId = (key: string) => `${GHOST_PREFIX}${key}`
export const isGhostId = (id: string) => id.startsWith(GHOST_PREFIX)

function lineAround(content: string, at: number): string {
  const start = content.lastIndexOf('\n', at - 1) + 1
  const end = content.indexOf('\n', at)
  return content
    .slice(start, end === -1 ? undefined : end)
    .replace(/^\s*(?:[-*+]|\d+\.|#+)\s+/, '')
    .trim()
}

/* ───────── Rewrites ───────── */

/** Points [[old]] links at `next`, keeping aliases and headings. Used when a file is renamed. */
export function retargetLinks(content: string, resolvesToRenamed: (target: string) => boolean, next: string): string {
  let changed = false
  const out = content.replace(WIKI_LINK, (whole, raw: string, alias?: string) => {
    const { target, heading } = parseWikiTarget(raw)
    if (!resolvesToRenamed(target)) return whole
    changed = true
    return `[[${next}${heading ? `#${heading}` : ''}${alias ? `|${alias}` : ''}]]`
  })
  return changed ? out : content
}

/** A path not yet taken: "untitled.md", "untitled 2.md", … */
export function uniquePath(files: MapFile[], wanted: string): string {
  const taken = new Set(files.map((f) => f.path.toLowerCase()))
  if (!taken.has(wanted.toLowerCase())) return wanted
  const base = wanted.replace(/\.md$/i, '')
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}.md`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}
