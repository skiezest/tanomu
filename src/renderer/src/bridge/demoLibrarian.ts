import type { DelegateRequest, DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { proposalSnippet } from '@shared/proposals'
import type { Snippet } from '@shared/snippets'

/**
 * The browser build's Delegate without the board (shared/product DELEGATE_SCOPE "maps"): it looks
 * after the project's mind maps and skills through the same tool calls the real one makes
 * (scop_check_map, scop_search_notes, scop_read_note, scop_manage_map), so the rows, Undo and
 * snippets are the app's own. It reads the message with plain patterns, like demoCommands.ts.
 */

export type LibrarianIntent =
  | { kind: 'check' }
  | { kind: 'search'; query: string }
  | { kind: 'write'; topic: string }
  | { kind: 'branch' }
  | { kind: 'add-branch'; paths: string[] }
  | { kind: 'read'; note: string }
  | { kind: 'not-now' }
  | { kind: 'other' }

const ADD_BRANCH = /^\*\*Add branch\*\*/
const NOT_NOW = /^\*\*Not now\*\*/
const BRANCH = /\bbranch(?:es)?\b/i
const CHECK = /\b(?:missing|gaps?|orphan(?:s|ed)?|duplicates?|same thing|overlap\w*|health|tidy|clean ?up|improve)\b/i
const WRITE = /\b(?:write|add|create|draft|make)\s+(?:(?:a|an|the|new|one)\s+)*(?:skill|note|page)s?\b\s*(?:(?:for|on|about|called|named|that explains)\s+)?(.+)$/i
const SEARCH = /\b(?:find|search(?: for)?|look up|where(?: do| does| is| are)?)\s+(?:(?:the|a|our|my|any)\s+)?(?:(?:notes?|skills?)\s+)?(?:(?:about|on|for|that mention|mentioning|we|explain\w*|cover\w*)\s+)*(.+)$/i
const READ = /\b(?:read|open|show me|summari[sz]e)\s+(?:(?:the|our|my)\s+)?(.+?)(?:\s+(?:note|skill))?$/i
const FILLER = new Set(['a', 'an', 'the', 'we', 'our', 'do', 'does', 'is', 'are', 'how', 'what', 'about', 'notes', 'note', 'skills', 'skill', 'any', 'that', 'to', 'of', 'in'])

/** What a message asks of the Delegate that looks after maps and skills. Pure. */
export function readLibrarianIntent(text: string): LibrarianIntent {
  const message = text.trim().replace(/[.!?]+$/, '')
  if (ADD_BRANCH.test(message)) return { kind: 'add-branch', paths: [...message.matchAll(/\(`([^`]+)`\)/g)].map((m) => m[1]) }
  if (NOT_NOW.test(message)) return { kind: 'not-now' }
  if (BRANCH.test(message)) return { kind: 'branch' }
  if (CHECK.test(message)) return { kind: 'check' }
  let match: RegExpExecArray | null
  if ((match = WRITE.exec(message))) return { kind: 'write', topic: match[1].trim() }
  if ((match = SEARCH.exec(message))) {
    const query = keywords(match[1])
    if (query) return { kind: 'search', query }
  }
  if ((match = READ.exec(message))) return { kind: 'read', note: match[1].trim() }
  return { kind: 'other' }
}

/** The words worth searching for, as the real Delegate would pick them. */
export function keywords(text: string): string {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}-]+/u)
    .filter((word) => word && !FILLER.has(word))
    .join(' ')
}

/** "how we release" → { title: "How we release", path: "how-we-release.md" }. */
export function noteFor(topic: string): { title: string; path: string } {
  const clean = topic.replace(/^["“']|["”']$/g, '').trim()
  const title = clean.charAt(0).toUpperCase() + clean.slice(1)
  const slug = clean
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
  return { title, path: `${slug || 'note'}.md` }
}

interface BranchNote {
  path: string
  title: string
  /** How a sentence names it: "accessibility", "App Store review". */
  topic: string
  detail: string
  content: string
}

const IOS_BRANCH: BranchNote[] = [
  {
    path: 'accessibility.md',
    topic: 'accessibility',
    title: 'Accessibility',
    detail: 'VoiceOver, Dynamic Type, contrast',
    content: '# Accessibility\n\n- Every control has a VoiceOver label.\n- Text follows Dynamic Type up to the largest size.\n- Check contrast in light and dark.\n\nViews follow [[swiftui-style]]; [[snapshot-tests]] cover the largest text size.\n',
  },
  {
    path: 'localization.md',
    topic: 'localization',
    title: 'Localization',
    detail: 'String Catalogs and plurals',
    content: '# Localization\n\n- Copy lives in String Catalogs, never in the view.\n- Plurals use the catalog’s variations.\n- [[snapshot-tests]] run in German, the longest language we ship.\n',
  },
  {
    path: 'app-store-review.md',
    topic: 'App Store review',
    title: 'App Store review',
    detail: 'What reviewers need from us',
    content: '# App Store review\n\n- Review notes and a demo account go in with every build from the [[release-checklist]].\n- Paywall changes need new screenshots and review notes.\n',
  },
]

const GENERAL_BRANCH: BranchNote[] = [
  { path: 'decisions.md', topic: 'decisions', title: 'Decisions', detail: 'What we decided, and why', content: '# Decisions\n\nOne line per decision, newest first, with the date and why.\n' },
  { path: 'glossary.md', topic: 'a glossary', title: 'Glossary', detail: 'Our words, and what they mean', content: '# Glossary\n\nThe project’s own words, one per line, with what they mean here.\n' },
  { path: 'onboarding.md', topic: 'onboarding', title: 'Onboarding', detail: 'Where a new agent starts', content: '# Onboarding\n\nStart at [[index]]. Read these first, in order.\n' },
]

/** The notes a demo map's new branch would hold. */
export function branchNotes(mapName: string): BranchNote[] {
  return /\bios\b|swift|app/i.test(mapName) ? IOS_BRANCH : GENERAL_BRANCH
}

/** The proposal, as the app asks it (shared/proposals.ts): the branch's notes, ticked, with Add branch, hanging off the index. */
export function branchSnippet(mapName: string, notes = branchNotes(mapName)): Snippet {
  return proposalSnippet(mapName, proposedNotes(notes), { fromTitle: 'index' })
}

const proposedNotes = (notes: BranchNote[]) => notes.map(({ path, title, detail }) => ({ path, title, about: detail }))

/** A first draft of a note the user asked for: a release skill gets real steps, anything else a short start. */
export function draftNote(title: string): string {
  if (/releas|ship/i.test(title)) {
    return `# ${title}\n\n1. Merge to main only with green CI and [[snapshot-tests]].\n2. Bump the version and build number in one commit.\n3. Write the release notes from what merged since the last release.\n4. Upload to TestFlight, then follow the [[release-checklist]].\n`
  }
  return `# ${title}\n\nWhat an agent should know before it works on ${title.toLowerCase()}, and where to look first: [[index]].\n`
}

/** Where a new link goes in the index: after its last list item, or its last line. */
export function linkLine(index: string, links: string[]): { oldText: string; newText: string } | undefined {
  const lines = index.split('\n').filter((line) => line.trim())
  const anchor = [...lines].reverse().find((line) => /^\s*[-*] /.test(line)) ?? lines.at(-1)
  if (!anchor || index.split(anchor).length !== 2) return undefined
  const added = links.map((link) => `- [[${link}]]`).join('\n')
  return { oldText: anchor, newText: `${anchor}\n${added}` }
}

/** scop_search_notes' result as a short list: each note's title, and the first line that matched as plain prose. */
export function searchHits(result: string): string[] {
  return [...result.matchAll(/^- .+? \/ (.+?) \(“(.+?)”\)(?:\n {4}(.+))?/gm)].map(([, , title, line]) => {
    const prose = line && plainLine(line)
    return `- **${title}**${prose ? `: ${prose}` : ''}`
  })
}

/** "- Previews, checked by [[snapshot-tests]]." → "Previews, checked by snapshot-tests."; a heading alone says nothing. */
function plainLine(line: string): string {
  if (/^#+\s/.test(line)) return ''
  return line.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, alias?: string) => alias ?? target).replace(/^(?:[-*]|\d+\.)\s+/, '')
}

export interface LibrarianKit {
  say: (text: string) => void
  activity: (text?: string) => void
  pause: (ms: number) => Promise<unknown>
  callTool: (call: DelegateToolCall) => Promise<DelegateToolResult>
  cancelled: () => boolean
}

/** "a, b or c". */
function listed(items: string[]): string {
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} or ${items.at(-1)}` : items[0]
}

/** Search results the reply lists; the rest are counted. */
const SHOWN_HITS = 3

export const LIBRARIAN_HELP = 'Ask me what’s missing from the map, to find a note (“Find notes about networking”), or to write one (“Write a skill for how we release”). Anything I change can be undone.'

/** Handles a message about the maps; false when it isn't one, so the caller can try commands. */
export async function runDemoLibrarian(request: DelegateRequest, kit: LibrarianKit): Promise<boolean> {
  const { say, activity, pause, callTool, cancelled } = kit
  const intent = readLibrarianIntent(request.text)
  if (intent.kind === 'other') return false
  const project = request.projects.find((p) => p.id === request.projectId) ?? request.projects[0]
  const mapName = project?.skillsMaps?.[0] ?? project?.maps[0]
  if (!project || !mapName) {
    say('This project has no mind map yet. Want me to start one? Tell me the codebase folder and I’ll mirror its skills, or say “Create a map called Notes”.')
    return true
  }
  const projectKey = project.key

  const linkFromIndex = async (paths: string[]) => {
    const index = await callTool({ tool: 'read_note', args: { mapName, notePath: 'index.md', projectKey } })
    if (!index.ok) return false
    const body = index.text.split('\n').slice(4).join('\n')
    const edit = linkLine(body, paths.map((path) => path.replace(/\.md$/, '')))
    if (!edit) return false
    const result = await callTool({ tool: 'manage_map', args: { action: 'edit_note', name: mapName, projectKey, notePath: 'index.md', ...edit } })
    return result.ok
  }

  /** The branch's notes the map doesn't have yet. */
  const unwritten = async () => {
    const notes: BranchNote[] = []
    for (const note of branchNotes(mapName)) {
      const found = await callTool({ tool: 'read_note', args: { mapName, notePath: note.path, projectKey } })
      if (!found.ok) notes.push(note)
    }
    return notes
  }

  switch (intent.kind) {
    case 'not-now':
      say('Okay, I left the map as it is.')
      return true
    case 'check': {
      activity(`Checking ${mapName}`)
      await pause(500)
      const result = await callTool({ tool: 'check_map', args: { mapName, projectKey } })
      if (cancelled()) return true
      if (!result.ok) {
        say(result.text)
        return true
      }
      const [summary, ...findings] = result.text.split('\n')
      if (/No gaps, orphans or duplicates/.test(result.text)) {
        const topics = (await unwritten()).map((note) => note.topic)
        const healthy = `${summary.replace(/\.$/, '')}, and nothing is broken: every note is linked and none say the same thing.`
        say(topics.length ? `${healthy} What’s missing is topics: nothing yet on ${listed(topics)}. Want me to propose a branch for them?` : `${healthy} Tell me a topic agents keep asking about and I’ll write it up.`)
      } else {
        say(`Here’s what stands out in ${mapName}:\n\n${findings.join('\n')}\n\nWant me to fix these? I’ll link what’s named and fold the duplicates into one note.`)
      }
      return true
    }
    case 'branch': {
      activity(`Reading ${mapName}`)
      await pause(500)
      if (cancelled()) return true
      const notes = await unwritten()
      if (!notes.length) {
        say(`${mapName} already covers what I’d add. Tell me a topic and I’ll propose a branch for it.`)
        return true
      }
      say(`${notes.length === 1 ? 'One note' : `${['Two', 'Three'][notes.length - 2] ?? notes.length} notes`} would cover what ${mapName} is missing. Untick any you don’t want.`)
      await callTool({ tool: 'propose_branch', args: { mapName, projectKey, from: 'index.md', notes: proposedNotes(notes) } })
      return true
    }
    case 'add-branch': {
      const notes = branchNotes(mapName).filter((note) => intent.paths.includes(note.path))
      if (!notes.length) {
        say('Nothing was ticked, so I left the map as it is.')
        return true
      }
      // Linked first, so on the graph each ghost turns into its note in place.
      activity('Linking them from the index')
      await pause(300)
      const linked = await linkFromIndex(notes.map((note) => note.path))
      for (const note of notes) {
        activity(`Writing “${note.title}”`)
        await pause(450)
        if (cancelled()) return true
        await callTool({ tool: 'manage_map', args: { action: 'write_note', name: mapName, projectKey, notePath: note.path, noteContent: note.content } })
      }
      say(`Added ${notes.map((note) => note.title).join(', ')}${linked ? ', linked from the index' : ''}. Each links back to the notes it builds on.`)
      return true
    }
    case 'write': {
      const note = noteFor(intent.topic)
      activity(`Writing “${note.title}”`)
      await pause(600)
      if (cancelled()) return true
      const result = await callTool({ tool: 'manage_map', args: { action: 'write_note', name: mapName, projectKey, notePath: note.path, noteContent: draftNote(note.title) } })
      if (!result.ok) {
        say(result.text)
        return true
      }
      activity('Linking it from the index')
      const linked = await linkFromIndex([note.path])
      say(`Wrote “${note.title}”${linked ? ' and linked it from the index' : ''}. It points agents at the notes it builds on; change anything and I’ll keep the links right.`)
      return true
    }
    case 'search': {
      activity(`Searching for “${intent.query}”`)
      await pause(450)
      const result = await callTool({ tool: 'search_notes', args: { query: intent.query, projectKey } })
      if (cancelled()) return true
      const hits = searchHits(result.text)
      const more = hits.length > SHOWN_HITS ? `\n\nAnd ${hits.length - SHOWN_HITS} more.` : ''
      say(
        hits.length
          ? `${hits.length === 1 ? 'One note mentions' : `${hits.length} notes mention`} ${intent.query}. The closest:\n\n${hits.slice(0, SHOWN_HITS).join('\n')}${more}`
          : `Nothing in ${mapName} mentions “${intent.query}”. Want me to write a note on it?`,
      )
      return true
    }
    case 'read': {
      const path = noteFor(intent.note).path
      activity(`Reading ${intent.note}`)
      await pause(400)
      const result = await callTool({ tool: 'read_note', args: { mapName, notePath: path, projectKey } })
      if (cancelled()) return true
      if (!result.ok) {
        say(`I can’t find “${intent.note}” in ${mapName}. Try “Find notes about ${intent.note}”.`)
        return true
      }
      await callTool({ tool: 'show', args: { view: 'maps', mapName, notePath: path, projectKey } })
      const [, links, from] = result.text.split('\n')
      say(`Opened it. ${links}. ${from}.`)
      return true
    }
  }
}
