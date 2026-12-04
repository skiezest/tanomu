import { linksIn, mediaOf, type ResultMedia } from '@shared/results'
import type { Attachment, Task, ThreadEntry } from '@shared/types'

/**
 * What the Review screen shows above the diff, read from the task's thread:
 * the agent's own summary, its screenshots, and whether tests ran. Pure.
 */

export interface Evidence {
  /** The agent's last word on the task, plain text, for a two-line summary. */
  summary: string
  /** The same message as the agent wrote it (markdown), minus its answers to review comments. */
  report?: string
  screenshots: { attachment: Attachment; caption?: string }[]
  /** Everything the agent attached as its work's result, oldest first: images, recordings and files. */
  outputs: { attachment: Attachment; caption?: string; media: ResultMedia }[]
  /** Links in its report: what it made or touched outside Scop (a PR, a doc). */
  links: string[]
  tests?: { state: 'passed' | 'failed'; summary: string }
}

const TESTS = /\b(tests?|vitest|jest|pytest|xcodebuild test|swift test|gradlew test|spec|rspec|go test|cargo test|npm test|playwright test)\b/i

export function evidenceOf(task: Pick<Task, 'thread'>): Evidence {
  const report = reportOf(task.thread)
  return {
    summary: summaryOf(task.thread),
    report,
    screenshots: screenshotsOf(task.thread),
    outputs: outputsOf(task.thread),
    links: report ? linksIn(report) : [],
    tests: testsOf(task.thread),
  }
}

const ANSWER = /^\s*(?:[-*]\s+)?(?:\*\*)?\[?C\d+\b/

/**
 * The lead agent's reports on the work, oldest first. Replies to questions asked during
 * review answer those questions; they are the conversation, not the report.
 */
export function agentReports(thread: ThreadEntry[]): Extract<ThreadEntry, { kind: 'message' }>[] {
  let answering = false
  const reports: Extract<ThreadEntry, { kind: 'message' }>[] = []
  for (const entry of thread) {
    if (entry.kind !== 'message') continue
    if (entry.author === 'user') answering = !!(entry.inReview || (entry as { question?: boolean }).question)
    else if (!entry.agent?.parentId && !answering) reports.push(entry)
  }
  return reports
}

const lastReport = (thread: ThreadEntry[]) => agentReports(thread).at(-1)

function reportOf(thread: ThreadEntry[]): string | undefined {
  const said = lastReport(thread)
  if (said?.kind !== 'message') return undefined
  return said.text.split('\n').filter((line) => !ANSWER.test(line)).join('\n').trim() || undefined
}

/** The lead agent's last message as plain text: markdown marks and code fences dropped, lines joined. */
function summaryOf(thread: ThreadEntry[]): string {
  const said = lastReport(thread)
  if (said?.kind !== 'message') return ''
  return said.text
    .replace(/```[\s\S]*?```/g, ' ')
    .split('\n')
    // Answers to review comments ("C3: Renamed it.") show on the comments themselves.
    .filter((line) => !ANSWER.test(line) && !/^\s*#/.test(line))
    .map((line) => line.replace(/^\s*(#+|[-*]|\d+\.|>)\s*/, '').replace(/[*_`]/g, '').trim())
    .filter(Boolean)
    .join(' ')
}

function screenshotsOf(thread: ThreadEntry[]): Evidence['screenshots'] {
  const shots: Evidence['screenshots'] = []
  for (const entry of thread) {
    if (entry.kind === 'screenshot') shots.push({ attachment: entry.attachment, caption: entry.caption })
    else if (entry.kind === 'message' && entry.author === 'agent') {
      for (const attachment of entry.attachments ?? []) if (attachment.kind !== 'file') shots.push({ attachment })
    }
  }
  return shots.slice(-6)
}

/** The agent's attachments, the user's own excluded: the latest dozen, so a long task shows its end state. */
function outputsOf(thread: ThreadEntry[]): Evidence['outputs'] {
  const outputs: Evidence['outputs'] = []
  for (const entry of thread) {
    if (entry.kind === 'screenshot') outputs.push({ attachment: entry.attachment, caption: entry.caption, media: 'image' })
    else if (entry.kind === 'message' && entry.author === 'agent') {
      for (const attachment of entry.attachments ?? []) {
        const media = mediaOf(attachment)
        outputs.push({ attachment, caption: media === 'file' ? undefined : entry.text.trim() || undefined, media })
      }
    }
  }
  return outputs.slice(-12)
}

/** The last finished test run: a tool call or a subagent whose summary mentions tests. */
function testsOf(thread: ThreadEntry[]): Evidence['tests'] {
  const run = thread.findLast(
    (e) =>
      (e.kind === 'tool' && e.state !== 'running' && TESTS.test(`${e.summary} ${e.detail ?? ''}`)) ||
      (e.kind === 'subagent' && e.state !== 'running' && TESTS.test(`${e.task} ${e.result ?? ''}`)),
  )
  if (run?.kind === 'tool') return { state: run.state === 'error' ? 'failed' : 'passed', summary: run.summary }
  if (run?.kind === 'subagent') {
    const failed = run.state === 'error' || /\b[1-9]\d* (failed|failing)\b/i.test(run.result ?? '')
    return { state: failed ? 'failed' : 'passed', summary: run.result ?? run.task }
  }
  return undefined
}
