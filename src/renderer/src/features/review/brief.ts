import type { ChangedFile, ReviewChanges } from '@shared/review'
import type { BriefBlock, BriefLevel, ReviewBrief } from '@shared/review-brief'
import { planApproval } from '@shared/approval'
import type { Project, ReviewComment, Task } from '@shared/types'
import type { Evidence } from './evidence'
import type { RiskFlag } from './risks'

/**
 * What the Overview shows: the agent's brief when it wrote one, otherwise a
 * brief Scop builds from the diff and the thread. And what each verdict will
 * actually do to the task, spelled out before you press it. Pure.
 */

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const size = (file: ChangedFile) => file.additions + file.deletions
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function whatChanged(file: ChangedFile): string {
  switch (file.status) {
    case 'added':
    case 'untracked':
      return `New file, ${plural(file.additions, 'line')}`
    case 'deleted':
      return `Deleted (${plural(file.deletions, 'line')})`
    case 'renamed':
      return file.additions + file.deletions ? `Renamed from ${file.oldPath} and edited` : `Renamed from ${file.oldPath}`
    case 'copied':
      return `Copied from ${file.oldPath}`
    case 'modified':
      return file.binary ? 'Binary file replaced' : `+${file.additions} −${file.deletions}`
  }
}

const MAX_RISKS = 3
/** Room for about two lines under the title. */
const LEAD_CHARS = 220

/** The first sentence or two of a summary, never cut mid-word. */
export function lead(text: string): string {
  if (text.length <= LEAD_CHARS) return text
  const sentences = text.match(/.+?[.!?]+(?=\s|$)/g) ?? []
  let out = ''
  for (const sentence of sentences) {
    if ((out + sentence).length > LEAD_CHARS) break
    out += sentence
  }
  if (out.trim()) return out.trim()
  return `${text.slice(0, text.lastIndexOf(' ', LEAD_CHARS)).trim()}…`
}

/** Flags that name files say so in their detail; this finds which of the change's files a flag is about. */
const flaggedFiles = (flag: RiskFlag, files: ChangedFile[]) => files.filter((f) => flag.detail?.includes(f.path))

/**
 * A brief from what Scop can see: the diff when there is one, the thread always.
 * `updates` are the agent's own notes from the thread, newest last.
 */
export function fallbackBrief(input: {
  task: Pick<Task, 'title'>
  changes?: ReviewChanges
  evidence: Evidence
  flags: RiskFlag[]
  openComments: number
  updates?: string[]
}): ReviewBrief {
  const { task, changes, evidence, flags, updates = [] } = input
  const files = changes?.files ?? []
  const readable = files.filter((f) => !f.generated && !f.binary)
  const additions = files.reduce((n, f) => n + f.additions, 0)
  const deletions = files.reduce((n, f) => n + f.deletions, 0)
  const blocks: BriefBlock[] = []
  const tests = { label: 'Tests', value: evidence.tests ? (evidence.tests.state === 'passed' ? 'Pass' : 'Failed') : 'Not reported', ...(evidence.tests && { detail: evidence.tests.summary }) }
  const shots = { label: 'Screenshots', value: String(evidence.screenshots.length) }

  blocks.push({
    type: 'stats',
    items: changes
      ? [
          { label: 'Files', value: String(files.length), detail: plural(files.filter((f) => f.status === 'added' || f.status === 'untracked').length, 'new file') },
          { label: 'Lines', value: `+${additions.toLocaleString('en-US')} −${deletions.toLocaleString('en-US')}` },
          tests,
          shots,
        ]
      : [{ label: 'Updates', value: String(updates.length) }, tests, shots],
  })

  // A few real warnings read; a wall of them doesn't. Warnings first.
  const shown = [...flags].sort((a, b) => Number(b.tone === 'warn') - Number(a.tone === 'warn')).slice(0, MAX_RISKS)
  if (shown.length) {
    blocks.push({
      type: 'risks',
      title: 'Worth a closer look',
      items: shown.map((flag) => {
        const level: BriefLevel = flag.tone === 'warn' ? (flag.id === 'payments' || flag.id === 'security' || flag.id === 'migrations' ? 'high' : 'medium') : 'low'
        const first = flaggedFiles(flag, files)[0]
        return { title: flag.label, level, ...(flag.detail && { detail: flag.detail }), ...(first && { path: first.path }) }
      }),
    })
  }

  // Read the biggest hand-written changes first; tests after the code they cover.
  const start = [...readable].filter((f) => f.status !== 'deleted').sort((a, b) => size(b) - size(a)).slice(0, 3)
  const checklist: { text: string; path?: string }[] = []
  if (evidence.tests?.state === 'failed') checklist.push({ text: `Tests failed: ${evidence.tests.summary}` })
  checklist.push(...start.map((f) => ({ text: `Read ${fileName(f.path)}: ${whatChanged(f).toLowerCase()}`, path: f.path })))
  if (evidence.screenshots.length) checklist.push({ text: `Compare the ${plural(evidence.screenshots.length, 'screenshot')} below with what you expect` })
  if (checklist.length) blocks.push({ type: 'checklist', title: 'Start here', items: checklist })

  if (evidence.screenshots.length) blocks.push({ type: 'images', title: 'What it looks like', items: evidence.screenshots })

  // The agent's own words, as it wrote them; the page shows the start and folds the rest.
  const report = changes ? evidence.report : updates.slice(-4).join('\n\n---\n\n') || evidence.report
  if (report) blocks.push({ type: 'text', title: 'The agent’s report', markdown: report })

  const ranked = [...readable].sort((a, b) => size(b) - size(a)).filter((f) => size(f) > 0)
  if (ranked.length > 1) {
    blocks.push({
      type: 'bars',
      title: 'Where the change is',
      unit: 'lines',
      items: ranked.slice(0, 8).map((f) => ({ label: fileName(f.path), value: size(f), detail: `+${f.additions} −${f.deletions}` })),
    })
  }

  return {
    headline: task.title,
    summary: lead(evidence.summary) || (changes ? 'The agent left no summary of this change. The numbers below come from the diff.' : 'The agent left no summary. Its notes from the thread are below.'),
    blocks,
    by: 'scop',
    createdAt: new Date(changes?.at ?? Date.now()).toISOString(),
  }
}

/* ───────── What each verdict does ───────── */

export interface Consequences {
  approve: string[]
  send: string[]
}

export function verdictConsequences(input: {
  task: Pick<Task, 'statusId' | 'thread' | 'workspace' | 'pr'>
  project: Pick<Project, 'statuses' | 'repoPath' | 'onApprove'>
  pending: Pick<ReviewComment, 'id'>[]
  /** False when the task's branch changed nothing, so there is no diff to speak of. */
  changed?: boolean
}): Consequences {
  const { task, project, pending, changed } = input
  const worktree = changed === false ? undefined : task.workspace.worktree
  const plan = planApproval(task, project, { changed })

  const approve = [...plan.effects]
  if (pending.length) approve.push(`Your ${plural(pending.length, 'unsent comment')} stay${pending.length === 1 ? 's' : ''} on the task, unsent.`)
  else if (plan.step.kind !== 'agent') approve.push('The agent does not run again.')

  const send = [
    `Sends ${plural(Math.max(1, pending.length), 'comment')} to the agent in the conversation.`,
    `It answers or makes the changes${worktree ? ` on ${worktree.branch}` : ''} while the card stays in Review; the overview updates here.`,
  ]
  return { approve, send }
}
