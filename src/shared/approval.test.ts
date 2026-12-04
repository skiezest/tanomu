import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TaskPullRequest } from './pull-requests'
import type { Project, Status, Task } from './types'
import { FINISH_TRIES, approvalBrief, conflictMessage, finishesWithoutReview, handBackBrief, mergeMethodFor, planApproval, skipReviewNote, skipsReview, type ApproveSetting } from './approval'

const statuses: Status[] = [
  { id: 'review', name: 'Review', category: 'review', color: 'yellow' },
  { id: 'done', name: 'Shipped', category: 'done', color: 'green' },
]
const worktree = { path: '/wt/scp-6', branch: 'scop/scp-6', base: 'main' }
const pr = (patch: Partial<TaskPullRequest> = {}): TaskPullRequest => ({
  number: 12,
  url: 'https://github.com/o/r/pull/12',
  title: 'Fix it',
  state: 'OPEN',
  isDraft: true,
  trackedSince: '2026-11-12T00:00:00.000Z',
  ...patch,
})
const task = (patch: Partial<Pick<Task, 'pr' | 'workspace'>> = {}): Pick<Task, 'pr' | 'workspace'> => ({ workspace: { worktree }, ...patch })
const project = (onApprove?: ApproveSetting): Pick<Project, 'statuses' | 'repoPath' | 'onApprove'> => ({ statuses, repoPath: '/repo', onApprove })

test('by default approving marks a draft PR ready, in the task’s worktree', () => {
  const plan = planApproval(task({ pr: pr() }), project())
  assert.equal(plan.label, 'Mark PR ready')
  assert.deepEqual(plan.step, { kind: 'pr-ready', url: 'https://github.com/o/r/pull/12', number: 12, cwd: '/wt/scp-6' })
})

test('a task that made nothing to act on is simply approved, with no talk of PRs or merging', () => {
  const research = planApproval(task({ workspace: {} }), project())
  assert.equal(research.label, 'Approve')
  assert.equal(research.step.kind, 'none')
  assert.deepEqual(research.effects, ['Accepts the result and moves the card to Shipped.'])

  const alreadyReady = planApproval(task({ pr: pr({ isDraft: false }) }), project())
  assert.equal(alreadyReady.label, 'Approve')
  assert.equal(alreadyReady.step.kind, 'none')

  const merged = planApproval(task({ pr: pr({ state: 'MERGED' }) }), project({ action: 'merge-pr' }))
  assert.equal(merged.step.kind, 'none')

  // A rebase of another PR: its own branch changed nothing.
  const rebase = planApproval(task(), project({ action: 'merge-branch' }), { changed: false })
  assert.equal(rebase.label, 'Approve')
  assert.equal(rebase.effects.length, 1)

  const noBranch = planApproval(task({ workspace: {} }), project({ action: 'merge-branch' }))
  assert.equal(noBranch.step.kind, 'none')

  const noInstructions = planApproval(task(), project({ action: 'agent', instructions: '  ' }))
  assert.equal(noInstructions.step.kind, 'none')
})

test('merge-pr merges an open PR, draft or not', () => {
  const plan = planApproval(task({ pr: pr() }), project({ action: 'merge-pr' }))
  assert.equal(plan.label, 'Merge PR #12')
  assert.equal(plan.step.kind, 'pr-merge')
  assert.match(plan.effects[0], /marking it ready first/)
})

test('merge-branch names the base and never pushes', () => {
  const plan = planApproval(task(), project({ action: 'merge-branch' }))
  assert.equal(plan.label, 'Merge into main')
  assert.deepEqual(plan.step, { kind: 'merge-branch', repo: '/repo', branch: 'scop/scp-6', base: 'main', worktree: '/wt/scp-6' })
  assert.match(plan.effects[0], /Nothing is pushed/)
})

test('agent hands over the user’s instructions', () => {
  const plan = planApproval(task(), project({ action: 'agent', instructions: 'Deploy to staging' }))
  assert.deepEqual(plan.step, { kind: 'agent', instructions: 'Deploy to staging' })
  const brief = approvalBrief('Deploy to staging', 'Shipped')
  assert.match(brief, /Deploy to staging/)
  assert.match(brief, /"Shipped"/)
  assert.match(brief, /category "done"/)
})

test('done never touches the PR', () => {
  const plan = planApproval(task({ pr: pr() }), project({ action: 'done' }))
  assert.equal(plan.step.kind, 'none')
  assert.match(plan.effects[1], /nothing is merged into main/)
})

test('GitHub merges with squash unless the repository forbids it', () => {
  assert.equal(mergeMethodFor({ squashMergeAllowed: true, mergeCommitAllowed: true }), 'squash')
  assert.equal(mergeMethodFor({ squashMergeAllowed: false, mergeCommitAllowed: true }), 'merge')
  assert.equal(mergeMethodFor({ squashMergeAllowed: false, mergeCommitAllowed: false, rebaseMergeAllowed: true }), 'rebase')
})

test('a conflict names the files and what to do', () => {
  const text = conflictMessage('scop/scp-6', 'main', 'a.ts\nb.ts\n')
  assert.match(text, /conflicts: a\.ts, b\.ts\. Nothing was merged/)
  assert.match(text, /up to date with main/)
})

test('a PR the task only worked on (a rebase of someone else’s) is never marked ready or merged', () => {
  const rebase = planApproval(task({ pr: pr({ headRefName: 'alex/ios-1234' }) }), project({ action: 'merge-pr' }))
  assert.equal(rebase.step.kind, 'none')
  assert.equal(rebase.label, 'Approve')
  const own = planApproval(task({ pr: pr({ headRefName: 'scop/scp-6' }) }), project())
  assert.equal(own.step.kind, 'pr-ready')
  const noBranch = planApproval(task({ workspace: {}, pr: pr() }), project())
  assert.equal(noBranch.step.kind, 'none')
})

test('only a project that asks for it skips review', () => {
  assert.equal(skipsReview(project()), false)
  assert.equal(skipsReview(project({ action: 'merge-branch' })), false)
  assert.equal(skipsReview(project({ action: 'merge-branch', skipReview: true })), true)
})

test('an agent asking for Review finishes without it, but not a failed run or a named column', () => {
  const skip = { ...project({ action: 'merge-branch', skipReview: true }) }
  const finished = { agent: { state: 'done' } } as Pick<Task, 'agent'>
  const failed = { agent: { state: 'error' } } as Pick<Task, 'agent'>
  assert.equal(finishesWithoutReview({ category: 'review' }, finished, skip), true)
  assert.equal(finishesWithoutReview({ category: 'review' }, failed, skip), false)
  assert.equal(finishesWithoutReview({ category: 'review', statusId: 'review' }, finished, skip), false)
  assert.equal(finishesWithoutReview({ category: 'input' }, finished, skip), false)
  assert.equal(finishesWithoutReview({ category: 'review' }, finished, project({ action: 'merge-branch' })), false)
  assert.equal(finishesWithoutReview({ category: 'review' }, finished, { ...skip, statuses: [statuses[0]] }), false)
})

test('agents of a project that merges branches are told not to open a PR', () => {
  const merging = skipReviewNote(planApproval(task(), project({ action: 'merge-branch', skipReview: true })), 'Shipped')
  assert.match(merging, /Do not open a pull request/)
  assert.match(merging, /"Shipped"/)
  const ready = skipReviewNote(planApproval(task({ pr: pr() }), project({ action: 'ready', skipReview: true })))
  assert.doesNotMatch(ready, /Do not open a pull request/)
})

test('a failed finish hands the reason back with the tries left', () => {
  const brief = handBackBrief('merge into main', 'Merging scop/scp-6 into main conflicts: a.ts.', 1)
  assert.match(brief, /conflicts: a\.ts/)
  assert.match(brief, /category "review" again/)
  assert.match(brief, new RegExp(`fails ${FINISH_TRIES - 1} more times`))
  assert.match(handBackBrief('merge into main', 'x', FINISH_TRIES - 1), /fails 1 more time,/)
})
