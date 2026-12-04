import { parsePrUrl } from '@shared/pull-requests'
import { linksIn, mediaOf } from '@shared/results'
import type { AgentPhase, Task, ThreadEntry } from '@shared/types'
import { agentReports } from '../review/evidence'
import { taskPrLink } from './taskPr'

/**
 * What an agent has done on a task, read from its thread: the phase a working
 * card shows (Plan · Build · Verify) and what a card in Review shows came back.
 * Pure.
 */

type ToolEntry = Extract<ThreadEntry, { kind: 'tool' }>

/** Tools that change files: Claude Code's, and Codex's file_change. */
const CHANGE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'file_change'])
/** Tools that read, search or change files rather than run anything: editing a .test.ts file is not a test run. */
const QUIET_TOOLS = new Set([...CHANGE_TOOLS, 'Read', 'Grep', 'Glob', 'Skill', 'WebFetch', 'WebSearch', 'TodoWrite'])
/** Commands and tools that check work: builds, tests, linters, screenshots, simulators, browsers. */
const CHECKS = /\b(tests?|xcodebuild|built|build|lint|typecheck|tsc|vitest|jest|pytest|swift test|gradlew|screenshot|simulator|simctl|playwright|browser)\b/i
const TESTS = /\b(tests?|vitest|jest|pytest|xcodebuild test|swift test|spec)\b/i
/** Test targets named in CamelCase, as Xcode and Swift name them: "Ran TimerTests: 20 passed". */
const TEST_TARGET = /[a-z]Tests?\b/
const FAILED = /\b[1-9]\d* (failed|failing)\b/i

const isChange = (entry: ThreadEntry): entry is ToolEntry => entry.kind === 'tool' && CHANGE_TOOLS.has(entry.tool)
const isCheck = (entry: ThreadEntry) =>
  entry.kind === 'screenshot' || (entry.kind === 'tool' && !CHANGE_TOOLS.has(entry.tool) && CHECKS.test(`${entry.tool} ${entry.summary}`))

/** The thread since the user last spoke: a reply starts the work over. */
export function currentLeg(thread: ThreadEntry[]): ThreadEntry[] {
  return thread.slice(thread.findLastIndex((e) => e.kind === 'message' && e.author === 'user') + 1)
}

/**
 * The phase to show on a working card: the one the agent reported, else read from
 * the thread. Changing files (or starting subagents) means building; checking
 * after a change means verifying. Phases only move forward, so the strip never flickers back.
 */
export function phaseOf(task: Pick<Task, 'agent' | 'thread'>): AgentPhase {
  if (task.agent.phase) return task.agent.phase
  let phase: AgentPhase = 'plan'
  for (const entry of currentLeg(task.thread)) {
    if (phase === 'plan' && (isChange(entry) || entry.kind === 'subagent')) phase = 'build'
    else if (phase === 'build' && isCheck(entry)) return 'verify'
  }
  return phase
}

/** Something the finished work left for you, as the ready card shows it: an icon, maybe a count, and the words for it. */
export interface ResultItem {
  kind: 'changes' | 'diffs' | 'screenshots' | 'recordings' | 'files' | 'links' | 'pr' | 'tests' | 'proposals' | 'reads'
  /** How many; 1 for the pull request and the tests. */
  count: number
  /** In words, for the tooltip and screen readers: "3 files changed", "tests failed". */
  label: string
  /** What sits next to the icon: the count when there are several, the PR's number. An icon alone means one. */
  badge?: string
  failed?: boolean
}

type ResultSources = Pick<Task, 'thread' | 'reads' | 'review' | 'pr' | 'description'>

/**
 * What came back from the work, for a card in Review: files changed, diffs to
 * review, screenshots, recordings, files, links, the pull request, tests, note
 * updates waiting, notes read. Each shows only when there is one. `pr: false`
 * leaves the pull request out where the card shows it already.
 */
export function reviewResults(task: ResultSources, { pr = true }: { pr?: boolean } = {}): ResultItem[] {
  const files = new Set(task.thread.filter(isChange).map((e) => e.detail ?? e.summary))
  const materials = task.review?.materials ?? []
  const media = { image: 0, video: 0, file: 0 }
  for (const entry of task.thread) {
    if (entry.kind === 'screenshot') media.image++
    else if (entry.kind === 'message' && entry.author === 'agent') for (const attachment of entry.attachments ?? []) media[mediaOf(attachment)]++
  }
  const link = taskPrLink(task)
  const report = agentReports(task.thread).at(-1)?.text ?? ''
  const links = new Set([...linksIn(report), ...materials.flatMap((m) => (m.kind === 'link' ? [m.url] : []))].filter((url) => !parsePrUrl(url)))
  const tests = task.thread.findLast((e): e is ToolEntry => e.kind === 'tool' && !QUIET_TOOLS.has(e.tool) && e.state !== 'running' && isTestRun(`${e.summary} ${e.detail ?? ''}`))
  const testsFailed = tests && (tests.state === 'error' || FAILED.test(tests.summary))
  const proposals = task.thread.filter((e) => e.kind === 'proposal' && e.state === 'pending').length
  const notesRead = new Set((task.reads ?? []).flatMap((r) => (r.note ? [`${r.note.mapId}\0${r.note.path}`] : []))).size

  const items: ResultItem[] = []
  const add = (kind: ResultItem['kind'], count: number, one: string, many: string) => {
    if (count > 0) items.push({ kind, count, label: plural(count, one, many), ...(count > 1 && { badge: String(count) }) })
  }
  add('changes', files.size, 'file changed', 'files changed')
  add('diffs', materials.filter((m) => m.kind === 'diff').length, 'diff to review', 'diffs to review')
  add('screenshots', media.image, 'screenshot', 'screenshots')
  add('recordings', media.video, 'recording', 'recordings')
  add('files', media.file + materials.filter((m) => m.kind === 'file').length, 'file attached', 'files attached')
  add('links', links.size, 'link', 'links')
  if (pr && link) items.push({ kind: 'pr', count: 1, label: `pull request #${link.number}`, badge: `#${link.number}` })
  if (tests) items.push({ kind: 'tests', count: 1, label: testsFailed ? 'tests failed' : 'tests pass', ...(testsFailed && { failed: true }) })
  add('proposals', proposals, 'note update to look at', 'note updates to look at')
  // Notes read only add to a summary of work; alone they'd say nothing came back.
  if (items.length) add('reads', notesRead, 'note read', 'notes read')
  return items
}

/** The items in words, as one sentence: "3 files changed · 2 screenshots · tests pass". */
export function describeResults(items: ResultItem[]): string {
  const text = items.map((item) => item.label).join(' · ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const isTestRun = (text: string) => TESTS.test(text) || TEST_TARGET.test(text)

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
