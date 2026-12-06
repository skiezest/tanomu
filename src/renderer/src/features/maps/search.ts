import type { MapFile } from '@shared/types'
import { noteTitle } from './links'

/** A note that matches a search, best first, with the lines that matched. */
export interface NoteMatch {
  path: string
  title: string
  score: number
  lines: string[]
}

const MAX_LINES = 3
const LINE_CHARS = 160

/**
 * Finds notes by the words of a query: a word in the title counts most, then in the path, then each time it
 * appears in the text (up to a few). Notes that have every word rank above notes that have some. Pure.
 */
export function searchNotes(files: MapFile[], query: string, limit = 12): NoteMatch[] {
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_.-]*/gu) ?? [])]
  if (!words.length) return []
  const matches: NoteMatch[] = []
  for (const file of files) {
    const title = noteTitle(file)
    const lowerTitle = title.toLowerCase()
    const lowerPath = file.path.toLowerCase()
    const text = file.content.toLowerCase()
    let score = 0
    let found = 0
    for (const word of words) {
      const inTitle = lowerTitle.includes(word)
      const inPath = lowerPath.includes(word)
      const times = Math.min(count(text, word), 5)
      if (inTitle || inPath || times) found++
      score += (inTitle ? 6 : 0) + (inPath ? 3 : 0) + times
    }
    if (!found) continue
    if (found === words.length) score += 10
    matches.push({ path: file.path, title, score, lines: matchingLines(file.content, words) })
  }
  return matches.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, limit)
}

function count(text: string, word: string): number {
  let times = 0
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + word.length)) times++
  return times
}

function matchingLines(content: string, words: string[]): string[] {
  const lines: string[] = []
  for (const line of content.split('\n')) {
    const lower = line.toLowerCase()
    if (!words.some((word) => lower.includes(word))) continue
    const trimmed = line.trim()
    lines.push(trimmed.length > LINE_CHARS ? `${trimmed.slice(0, LINE_CHARS - 1)}…` : trimmed)
    if (lines.length === MAX_LINES) break
  }
  return lines
}

/** The matches as the Delegate reads them. */
export function describeMatches(matches: { map: string; match: NoteMatch }[], query: string): string {
  if (!matches.length) return `No note matches “${query}”.`
  return matches.map(({ map, match }) => [`- ${map} / ${match.path} (“${match.title}”)`, ...match.lines.map((line) => `    ${line}`)].join('\n')).join('\n')
}
