import type { Project, Status, Task } from './types'

/**
 * What approving a task in Review does, set per project. Approving is the same
 * for every task: you accept the result and the card moves to Done. When the
 * task produced something code-shaped, the project can carry it one step further:
 *
 * ready: mark the task's draft pull request ready for review, so other people see it.
 * merge-pr: merge the task's pull request on GitHub.
 * merge-branch: merge the task's worktree branch into the branch it came from, on this Mac.
 * agent: hand the agent the user's own instructions (deploy, post in Slack…), then Done.
 * done: only move the card to Done.
 *
 * A step only applies to what the task itself produced: a task with no pull request of
 * its own, or whose branch changed nothing (a rebase of another PR, research, a
 * question), is simply approved.
 */
export const APPROVE_ACTIONS = ['ready', 'merge-pr', 'merge-branch', 'agent', 'done'] as const
export type ApproveAction = (typeof APPROVE_ACTIONS)[number]

export interface ApproveSetting {
  action: ApproveAction
  /** For "agent": what the agent does once you approve, in your words. */
  instructions?: string
  /**
   * Finished tasks skip Review: when the agent reports the work finished, Scop approves it
   * itself (runs the step above) and the card goes straight to Done. A step that fails hands
   * the task back to its agent (see finishWithoutReview in features/board).
   */
  skipReview?: boolean
}

export const approveSettingOf = (project: Pick<Project, 'onApprove'>): ApproveSetting => project.onApprove ?? { action: 'ready' }

/** The project approves finished tasks itself instead of stopping them in Review. */
export const skipsReview = (project: Pick<Project, 'onApprove'>): boolean => !!project.onApprove?.skipReview

/** The step approval runs before the card moves to Done. */
export type ApprovalStep =
  | { kind: 'pr-ready'; url: string; number: number; cwd: string }
  | { kind: 'pr-merge'; url: string; number: number; cwd: string }
  | { kind: 'merge-branch'; repo: string; branch: string; base: string; worktree: string }
  | { kind: 'agent'; instructions: string }
  | { kind: 'none' }

export interface ApprovalPlan {
  /** The button's label: what pressing it does. */
  label: string
  step: ApprovalStep
  /** One line per effect, for the hover preview; the first is the headline. */
  effects: string[]
}

type PlanTask = Pick<Task, 'pr' | 'workspace'>
type PlanProject = Pick<Project, 'statuses' | 'repoPath' | 'onApprove'>

/** What is known about the task's own changes: `changed: false` when its branch differs from its base in nothing. */
export interface PlanContext {
  changed?: boolean
}

export function planApproval(task: PlanTask, project: PlanProject, context: PlanContext = {}): ApprovalPlan {
  const setting = approveSettingOf(project)
  const done: Status | undefined = project.statuses.find((s) => s.category === 'done')
  const doneName = done?.name ?? 'Done'
  const toDone = `Moves the card to ${doneName}.`
  const worktree = task.workspace.worktree
  // Only the task's own PR: a link to someone else's (the PR a rebase task rebased) is not its to merge or mark ready.
  const pr = task.pr && isOwnPr(task.pr, worktree) ? task.pr : undefined
  const cwd = worktree?.path ?? task.workspace.cwd ?? project.repoPath ?? ''
  const justDone = (): ApprovalPlan => {
    const left = leftAlone(task, context)
    return { label: 'Approve', step: { kind: 'none' }, effects: [`Accepts the result and ${toDone.charAt(0).toLowerCase()}${toDone.slice(1)}`, ...(left ? [left] : [])] }
  }

  switch (setting.action) {
    case 'done':
      return justDone()
    case 'ready': {
      if (!pr) return justDone()
      if (pr.state !== 'OPEN') return justDone()
      if (!pr.isDraft) return justDone()
      return {
        label: 'Mark PR ready',
        step: { kind: 'pr-ready', url: pr.url, number: pr.number, cwd },
        effects: [`Marks pull request #${pr.number} ready for review on GitHub, so reviewers see it.`, toDone, 'Tanomu keeps watching it for review comments.'],
      }
    }
    case 'merge-pr': {
      if (!pr) return justDone()
      if (pr.state !== 'OPEN') return justDone()
      return {
        label: `Merge PR #${pr.number}`,
        step: { kind: 'pr-merge', url: pr.url, number: pr.number, cwd },
        effects: [
          `Merges pull request #${pr.number} on GitHub${pr.isDraft ? ', marking it ready first' : ''}, the way the repository allows (squash first).`,
          toDone,
          'If GitHub refuses (checks, required reviews, conflicts), nothing changes and the card stays in Review.',
        ],
      }
    }
    case 'merge-branch': {
      const repo = project.repoPath
      if (!worktree || !repo || context.changed === false) return justDone()
      return {
        label: `Merge into ${worktree.base}`,
        step: { kind: 'merge-branch', repo, branch: worktree.branch, base: worktree.base, worktree: worktree.path },
        effects: [
          `Merges ${worktree.branch} into ${worktree.base} on this Mac. Nothing is pushed.`,
          toDone,
          'If the merge conflicts, or uncommitted changes on either side are in its way, nothing changes and the card stays in Review.',
        ],
      }
    }
    case 'agent': {
      const instructions = setting.instructions?.trim()
      if (!instructions) return justDone()
      return {
        label: 'Approve and hand off',
        step: { kind: 'agent', instructions },
        effects: [`Moves the card to ${doneName} and tells the agent: “${clip(instructions)}”`, 'If it gets stuck, it asks you on the card.'],
      }
    }
  }
}

/** Only worth saying when the task left a branch with work on it: everything else has nothing to leave. */
function leftAlone(task: PlanTask, context: PlanContext): string | undefined {
  const worktree = task.workspace.worktree
  if (!worktree || context.changed === false) return undefined
  return `Leaves branch ${worktree.branch} as it is: nothing is merged into ${worktree.base}, pushed or deleted.`
}

/** A PR the task opened from its own branch; a task without a branch of its own made none Scop can tell. */
export function isOwnPr(pr: NonNullable<Task['pr']>, worktree: Task['workspace']['worktree']): boolean {
  if (!worktree) return false
  return !pr.headRefName || pr.headRefName === worktree.branch
}

const clip = (text: string, max = 120) => {
  const line = text.replace(/\s+/g, ' ')
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** What the agent is told when the user approved with instructions. */
export function approvalBrief(instructions: string, doneName = 'Done'): string {
  return [
    `The user approved your work on this task, and the card is in "${doneName}". For every approved task in this project they want you to do this:`,
    '',
    instructions.trim(),
    '',
    'Do it now. When it is done, call `scop_update_status` with category "done" and a note saying what you did. If you can’t do it without the user, ask with category "input".',
  ].join('\n')
}

/* ───────── Skipping review ───────── */

/** How the thread line of a task Scop finished itself begins; the Delegate's "done" update carries that line. */
export const FINISHED_WITHOUT_REVIEW = 'Finished without review'

/** What finishing without review did, from the task's thread ("Finished without review. Merged `b` into `main`."), if it did. */
export function finishedWithoutReview(task: Pick<Task, 'thread'>): string | undefined {
  const line = task.thread.findLast((e) => e.kind === 'event' && e.text.startsWith(FINISHED_WITHOUT_REVIEW))
  return line?.kind === 'event' ? line.text : undefined
}

/** A finish that keeps failing stops in Review after this many tries, so a merge the agent can't fix doesn't loop. */
export const FINISH_TRIES = 3

/**
 * Whether an agent's move should finish the task without review: it asked for Review on its own
 * (not a run that failed and fell back there, not a move to a named column) in a project that skips it.
 */
export function finishesWithoutReview(
  move: { category: string; statusId?: string },
  task: Pick<Task, 'agent'>,
  project: Pick<Project, 'onApprove' | 'statuses'>,
): boolean {
  if (move.category !== 'review' || move.statusId || !skipsReview(project)) return false
  if (task.agent.state === 'error') return false
  return project.statuses.some((s) => s.category === 'done')
}

/** What the agent of a skip-review project is told up front, so it neither waits for a review nor opens a PR nobody reads. */
export function skipReviewNote(plan: Pick<ApprovalPlan, 'step' | 'effects'>, doneName = 'Done'): string {
  const lines = [
    `## This project skips review`,
    `When you report the work finished (\`scop_update_status\` with category "review"), the card does not stop in Review: Tanomu approves it itself and moves it to "${doneName}". Nothing waits on the user.`,
  ]
  if (plan.step.kind !== 'none') lines.push(`Approving here does this: ${plan.effects[0]}`)
  if (plan.step.kind === 'merge-branch') {
    lines.push(
      `Do not open a pull request: Tanomu merges your branch itself. Commit everything on your branch before you report, since uncommitted changes are not merged.`,
    )
  }
  lines.push(
    `You don't need a review brief or diff notes. If Tanomu can't finish (a conflict, failing checks), you get the task back with the reason: fix it, commit, and report "review" again.`,
  )
  return lines.join('\n')
}

/** What the agent hears when finishing its task without review failed (`tries` times so far, fewer than FINISH_TRIES): why, and what to do. */
export function handBackBrief(step: string, reason: string, tries: number): string {
  const left = Math.max(1, FINISH_TRIES - tries)
  return [
    `Tanomu tried to finish this task without review and couldn't ${step}:`,
    '',
    reason.trim(),
    '',
    'The card is back with you. Fix what stopped it (for a conflict, merge the base branch into yours and resolve it; for uncommitted changes, commit them; for failing checks, make them pass), commit, then call `scop_update_status` with category "review" again and Tanomu tries once more.',
    `If it fails ${left} more ${left === 1 ? 'time' : 'times'}, the task stops in Review for the user instead.`,
  ].join('\n')
}

/* ───────── Picking how GitHub merges ───────── */

export type MergeMethod = 'squash' | 'merge' | 'rebase'

/** Squash keeps the base branch's history one commit per task; fall back to what the repository allows. */
export function mergeMethodFor(allowed: { squashMergeAllowed?: boolean; mergeCommitAllowed?: boolean; rebaseMergeAllowed?: boolean }): MergeMethod {
  if (allowed.squashMergeAllowed !== false) return 'squash'
  if (allowed.mergeCommitAllowed !== false) return 'merge'
  if (allowed.rebaseMergeAllowed) return 'rebase'
  return 'squash'
}

/** Files `git merge` stopped on, from `git diff --name-only --diff-filter=U`. */
export function conflictMessage(branch: string, base: string, conflicted: string): string {
  const files = conflicted.split('\n').map((f) => f.trim()).filter(Boolean)
  const list = files.length ? `: ${files.slice(0, 5).join(', ')}${files.length > 5 ? ` and ${files.length - 5} more` : ''}` : ''
  return `Merging ${branch} into ${base} conflicts${list}. Nothing was merged. Ask the agent to bring its branch up to date with ${base}, then approve again.`
}
