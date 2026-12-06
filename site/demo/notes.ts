import type { GraphInput } from '../../src/renderer/src/features/maps/graph/engine'

// The demo's mind map: an iOS team's playbook, as the .md files it is, and
// the branch the Delegate adds to it. Every note is linked and none repeat
// another, so the Delegate finds nothing broken, only topics missing. The
// branch's notes are what the browser build's Delegate writes for an iOS map
// (bridge/demoLibrarian.ts): each links back to the notes it builds on, and
// the index links each of them.

export const ENTRY = 'index'

export const NOTES: Record<string, string> = {
  index: '# iOS playbook\nHow we build the app. Start with [[architecture]], then [[swiftui-style]].\n- Testing: [[snapshot-tests]]\n- Shipping: [[release-checklist]]',
  architecture:
    'Feature modules, each with its own `Store`. They never import each other; shared code lives in `Core`.\nData comes in through [[networking]]. Screens follow [[swiftui-style]].',
  networking: 'One `APIClient`, async/await all the way down. A request retries twice with backoff, then shows the error.\nOffline states are covered by [[snapshot-tests]].',
  'swiftui-style': 'Small views, one per file. Use the design system’s `Button` and tokens, never raw colors.\nEvery view has previews for its states, which [[snapshot-tests]] record.',
  'snapshot-tests': 'Run `make snapshots` on the iPhone 17 simulator. Record new references only when the PR says why.\nThey gate the [[release-checklist]].',
  'release-checklist': '1. [[snapshot-tests]] pass on CI.\n2. Bump the build number.\n3. Write the App Store notes.',
}

export interface BranchNote {
  name: string
  title: string
  /** How a sentence names it: "accessibility", "App Store review". */
  topic: string
  /** The checklist row's second line. */
  detail: string
  body: string
}

/** The branch the Delegate proposes, in the order it writes them. */
export const BRANCH: BranchNote[] = [
  {
    name: 'accessibility',
    title: 'Accessibility',
    topic: 'accessibility',
    detail: 'VoiceOver, Dynamic Type, contrast',
    body: '- Every control has a VoiceOver label.\n- Text follows Dynamic Type up to the largest size.\nViews follow [[swiftui-style]]; [[snapshot-tests]] cover the largest text size.',
  },
  {
    name: 'localization',
    title: 'Localization',
    topic: 'localization',
    detail: 'String Catalogs and plurals',
    body: '- Copy lives in String Catalogs, never in the view.\n- [[snapshot-tests]] run in German, the longest language we ship.',
  },
  {
    name: 'app-store-review',
    title: 'App Store review',
    topic: 'App Store review',
    detail: 'What reviewers need from us',
    body: '- Review notes and a demo account go in with every build from the [[release-checklist]].',
  },
]

const LINK = /\[\[([^\]]+)\]\]/g

/** The notes a body links to, in order, each once. */
export const linksOf = (text: string): string[] => [...new Set([...text.matchAll(LINK)].map((m) => m[1]))]

/**
 * The map with the first `written` notes of the branch added, and, once `linked`, a line in the
 * index for each, after its last list item (as the Delegate's edit_note puts them).
 */
export function withBranch(written: number, linked: boolean): Record<string, string> {
  const notes = { ...NOTES }
  const added = BRANCH.slice(0, written)
  for (const note of added) notes[note.name] = note.body
  if (linked && added.length) notes[ENTRY] = `${NOTES[ENTRY]}\n${added.map((note) => `- [[${note.name}]]`).join('\n')}`
  return notes
}

/** The map as the graph engine takes it: a node per note, a link per [[link]] between two notes. */
export function graphOf(notes: Record<string, string>): GraphInput {
  const names = Object.keys(notes)
  const links = names.flatMap((source) => linksOf(notes[source]).filter((target) => target !== source && target in notes).map((target) => ({ source, target, kind: 'link' as const })))
  return { nodes: names.map((id) => ({ id, label: id })), links }
}

/** The notes that link to `name`, each with the line that does, as Linked mentions lists them. */
export function mentionsOf(notes: Record<string, string>, name: string): { note: string; line: string }[] {
  return Object.entries(notes).flatMap(([note, body]) => {
    const line = note === name ? undefined : body.split('\n').find((l) => linksOf(l).includes(name))
    return line ? [{ note, line: plain(line) }] : []
  })
}

/** A markdown line as plain text: no list marker, link brackets or code ticks. */
export const plain = (line: string) =>
  line
    .replace(/^(#|-|\d+\.) /, '')
    .replace(LINK, '$1')
    .replace(/[`*]/g, '')

/** "a, b or c", as the Delegate lists things. */
export const listed = (items: string[], last = 'or') => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`)

/** What the Delegate says after checking the map: its size, that nothing is broken, and the topics it lacks. */
export function checkReply(map: string): string {
  const { nodes, links } = graphOf(NOTES)
  return `${map}: ${nodes.length} notes, ${links.length} links, and nothing is broken. What’s missing is topics: nothing yet on ${listed(BRANCH.map((note) => note.topic))}. Want me to propose a branch for them?`
}
