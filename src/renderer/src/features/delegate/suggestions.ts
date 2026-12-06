import type { MapHealth } from '@/features/maps/health'

/**
 * What the empty Delegate offers to do first, read off the open map's check: real gaps ("Describe the 4
 * skills with no description") ahead of the fixed examples, the way Notion's agent suggests from the page
 * you're on (knowledge/research/chat-ux.md). Each row is something to say; picking it fills the box.
 */
export interface Suggestion {
  /** What the row says. */
  label: string
  /** What it puts in the message box. */
  prompt: string
}

/** Rows from the map, at most this many; the fixed examples fill the rest. */
const FROM_MAP = 2

/** The map's most useful gaps as things to ask, in order of what an agent misses most. */
export function healthSuggestions(mapName: string, health: MapHealth): Suggestion[] {
  const count = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('#', String(n)))
  const skillsLinted = health.lint.filter((l) => l.path.endsWith('SKILL.md')).length
  const groups = health.duplicates.length
  const rows = [
    health.undescribed.length && count(health.undescribed.length, 'Describe the skill with no description', 'Describe the # skills with no description'),
    skillsLinted && count(skillsLinted, 'Fix the skill agents may skip', 'Fix # skills agents may skip'),
    health.missing.length && count(health.missing.length, 'Write the note that’s linked but missing', 'Write the # notes that are linked but missing'),
    groups && (groups === 1 ? `Merge the ${health.duplicates[0].paths.length} notes that look alike` : `Merge ${groups} sets of notes that look alike`),
    health.orphans.length && count(health.orphans.length, 'Link the note nothing points to', 'Link the # notes nothing points to'),
    health.unlinked.length && count(health.unlinked.length, 'Link the note named without a link', 'Link the # notes named without a link'),
  ].filter((label): label is string => !!label)
  return rows.slice(0, FROM_MAP).map((label) => ({ label, prompt: `${label} in ${mapName}` }))
}

/** The map's suggestions, then the fixed examples, three rows in all; at least one example always stays. */
export function emptyStateRows(fromMap: Suggestion[], examples: string[]): Suggestion[] {
  const kept = fromMap.slice(0, Math.max(0, examples.length - 1))
  // An example that asks the same thing as a suggestion gives way to it; "Write a skill…" always fits.
  const rest = examples.slice(kept.length ? examples.length - (3 - kept.length) : 0).map((prompt) => ({ label: prompt, prompt }))
  return [...kept, ...rest].slice(0, 3)
}
