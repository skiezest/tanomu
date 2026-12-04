import type { GraphInput } from '../../src/renderer/src/features/maps/graph/engine'

// The demo's mind map: an iOS team's playbook, as the .md files it is.
// `offline-sync` starts as an orphan (nothing links to it, it links to
// nothing), so the tree shows it on its own until the demo links it from
// architecture and it joins the tree beside networking.

export const ENTRY = 'index'

export const NOTES: Record<string, string> = {
  index: '# iOS playbook\nHow we build the app. Start with [[architecture]], then [[swiftui-style]].\n- Testing: [[snapshot-tests]]\n- Shipping: [[release-checklist]]',
  architecture:
    'Feature modules, each with its own `Store`. They never import each other; shared code lives in `Core`.\nData comes in through [[networking]]. Screens follow [[swiftui-style]].',
  networking: 'One `APIClient`, async/await all the way down. A request retries twice with backoff, then shows the error.\nOffline states are covered by [[snapshot-tests]].',
  'swiftui-style': 'Small views, one per file. Use the design system’s `Button` and tokens, never raw colors.\nEvery view has previews for its states, which [[snapshot-tests]] record.',
  'snapshot-tests': 'Run `make snapshots` on the iPhone 17 simulator. Record new references only when the PR says why.\nThey gate the [[release-checklist]].',
  'release-checklist': '1. [[snapshot-tests]] pass on CI.\n2. Bump the build number.\n3. Write the App Store notes.',
  'offline-sync': 'What the app shows without a connection, and the changes it queues until it’s back.',
}

const LINK = /\[\[([^\]]+)\]\]/g

/** The notes a body links to, in order, each once. */
export const linksOf = (text: string): string[] => [...new Set([...text.matchAll(LINK)].map((m) => m[1]))]

/** The notes with `line` added as a new last line of `note`'s body (the line being written). */
export function withLine(notes: Record<string, string>, note: string, line: string): Record<string, string> {
  return line ? { ...notes, [note]: `${notes[note]}\n${line}` } : notes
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

/**
 * What `[[` autocompletion offers for a line being typed: the notes whose name
 * contains what follows an unclosed `[[`, the current note left out. Null when
 * the line has no unclosed `[[`.
 */
export function completions(notes: Record<string, string>, current: string, line: string): { query: string; names: string[] } | null {
  const open = line.lastIndexOf('[[')
  if (open < 0 || line.indexOf(']]', open) >= 0) return null
  const query = line.slice(open + 2)
  const names = Object.keys(notes)
    .filter((n) => n !== current && n.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.localeCompare(b))
  return { query, names }
}
