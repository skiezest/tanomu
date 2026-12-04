import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CLEAN_ACTION,
  emptySnippet,
  folderLabel,
  formatBytes,
  generatedVerdict,
  isDiskFull,
  pickedItems,
  proposalSnippet,
  resultSnippet,
  selectedBytes,
  shouldOfferCleanup,
  skippedLine,
  sortItems,
  spaceLevel,
  worktreeVerdict,
  type CleanupItem,
  type CleanupProposal,
  type WorktreeFacts,
} from './cleanup'
import { explainFailure } from './fixes'
import { initialPicks, togglePickIn } from './snippets'

const GB = 1e9
const facts = (over: Partial<WorktreeFacts> = {}): WorktreeFacts => ({
  task: { key: 'SCP-12', title: 'Launch name', category: 'done' },
  running: false,
  inUse: false,
  dirty: false,
  unmerged: false,
  base: 'main',
  ...over,
})

test('sizes read the way Finder shows them', () => {
  assert.equal(formatBytes(0), '0 KB')
  assert.equal(formatBytes(512_000), '512 KB')
  assert.equal(formatBytes(2_840_000_000), '2.8 GB')
  assert.equal(formatBytes(14_600_000_000), '14.6 GB')
  assert.equal(formatBytes(131_400_000_000), '131 GB')
  assert.equal(formatBytes(1.2e12), '1.2 TB')
})

test('space is low under 15 GB and critical under 5 GB, whatever the disk', () => {
  assert.equal(spaceLevel({ free: 131 * GB, total: 994 * GB }), 'ok')
  assert.equal(spaceLevel({ free: 11 * GB, total: 994 * GB }), 'low')
  assert.equal(spaceLevel({ free: 3 * GB, total: 994 * GB }), 'critical')
  assert.equal(spaceLevel({ free: 16 * GB, total: 256 * GB }), 'ok')
  assert.equal(spaceLevel({ free: 12 * GB, total: 4000 * GB }), 'low')
})

test('the clean-up is offered once, again when it turns critical, and otherwise at most daily', () => {
  const at = 1_000_000_000
  assert.equal(shouldOfferCleanup('ok', undefined, at), false)
  assert.equal(shouldOfferCleanup('low', undefined, at), true)
  assert.equal(shouldOfferCleanup('low', { level: 'low', at }, at + 3_600_000), false)
  assert.equal(shouldOfferCleanup('critical', { level: 'low', at }, at + 60_000), true)
  assert.equal(shouldOfferCleanup('critical', { level: 'critical', at }, at + 3_600_000), false)
  assert.equal(shouldOfferCleanup('critical', { level: 'critical', at }, at + 13 * 3_600_000), true)
  assert.equal(shouldOfferCleanup('low', { level: 'critical', at }, at + 25 * 3_600_000), true)
})

test('a full disk is recognised in Claude Code, git and npm messages, and gets the clean-up button', () => {
  assert.ok(isDiskFull('ENOSPC: no space left on device, write'))
  assert.ok(isDiskFull('fatal: unable to write new index file: No space left on device'))
  assert.ok(isDiskFull('npm ERR! code ENOSPC'))
  assert.equal(isDiskFull('The space bar is left of the device'), false)
  assert.deepEqual(explainFailure('API Error: ENOSPC: no space left on device, open ~/.claude/x.jsonl').fix, { kind: 'clean-up' })
})

test('a finished task’s worktree with everything merged is offered ticked', () => {
  const verdict = worktreeVerdict(facts())
  assert.deepEqual(verdict, { offer: true, safe: true, reason: 'Task done; branch merged into main, nothing uncommitted' })
  assert.equal(worktreeVerdict(facts({ task: { key: 'SCP-3', title: 'x', category: 'canceled' } })).offer, true)
  assert.match((worktreeVerdict(facts({ task: undefined })) as { reason: string }).reason, /No task uses it/)
})

test('an open task’s merged worktree is offered unticked', () => {
  const verdict = worktreeVerdict(facts({ task: { key: 'SCP-8', title: 'x', category: 'review' } }))
  assert.equal(verdict.offer, true)
  assert.equal(verdict.offer && verdict.safe, false)
  assert.match(verdict.offer ? verdict.reason : '', /still in Review/)
})

test('uncommitted, unmerged, unknown, running or in-use worktrees are never offered', () => {
  assert.deepEqual(worktreeVerdict(facts({ dirty: true })), { offer: false, why: 'uncommitted' })
  assert.deepEqual(worktreeVerdict(facts({ unmerged: true })), { offer: false, why: 'unmerged' })
  assert.deepEqual(worktreeVerdict(facts({ unmerged: undefined })), { offer: false, why: 'unknown' })
  assert.deepEqual(worktreeVerdict(facts({ running: true })), { offer: false, why: 'running' })
  assert.deepEqual(worktreeVerdict(facts({ inUse: true })), { offer: false, why: 'in-use' })
  // Running wins: the reason given is the one the user can act on first.
  assert.deepEqual(worktreeVerdict(facts({ running: true, dirty: true })), { offer: false, why: 'running' })
})

test('generated folders: a checkout keeps its node_modules, and only its packaging output starts ticked', () => {
  assert.deepEqual(generatedVerdict('node_modules', 'checkout'), { offer: false })
  assert.equal(generatedVerdict('src', 'worktree').offer, false)
  const modules = generatedVerdict('node_modules', 'worktree')
  assert.ok(modules.offer && !modules.safe && modules.kind === 'dependencies')
  const out = generatedVerdict('out', 'worktree')
  assert.ok(out.offer && out.safe)
  const dist = generatedVerdict('dist', 'checkout')
  assert.ok(dist.offer && dist.safe)
  const checkoutOut = generatedVerdict('out', 'checkout')
  assert.ok(checkoutOut.offer && !checkoutOut.safe)
})

const item = (id: string, over: Partial<CleanupItem> = {}): CleanupItem => ({ id, kind: 'worktree', group: 'worktrees', label: id, reason: 'why', bytes: GB, safe: true, ...over })

const proposal = (): CleanupProposal => ({
  space: { free: 8 * GB, total: 1000 * GB },
  items: sortItems([
    item('/w/small', { bytes: 0.5 * GB }),
    item('/w/open', { bytes: 3 * GB, safe: false }),
    item('/w/big', { bytes: 2 * GB }),
    item('/apps/prev', { kind: 'previous-app', group: 'scop', bytes: 0.3 * GB }),
    item('/cache/npm', { kind: 'cache', group: 'caches', bytes: 4 * GB, safe: false }),
  ]),
  skipped: { unmerged: 3, running: 1 },
})

test('items sort by group, safe before doubtful, biggest first', () => {
  assert.deepEqual(
    proposal().items.map((i) => i.id),
    ['/w/big', '/w/small', '/w/open', '/apps/prev', '/cache/npm'],
  )
})

test('the proposal snippet ticks safe items, and its total follows the ticks', () => {
  const p = proposal()
  const { snippet, rows } = proposalSnippet(p)
  assert.equal(snippet.blocks[0].type, 'stats')
  const lists = snippet.blocks.filter((b) => b.type === 'checklist')
  assert.deepEqual(
    lists.map((b) => b.type === 'checklist' && b.title),
    ['Task worktrees', 'Tanomu', 'Caches'],
  )
  // Safe ones ticked: big, small and the previous build; the open task and the cache wait.
  let picks = initialPicks(snippet)
  assert.equal(selectedBytes(p, rows, picks), 2.8 * GB)
  assert.equal(snippet.actions[0].label, 'Clean up 2.8 GB')
  assert.equal(snippet.actions[0].id, CLEAN_ACTION)
  assert.equal(snippet.actions[0].style, 'danger')
  // Ticking the open task's worktree adds its 3 GB; the stats and button say so.
  picks = togglePickIn(snippet, picks, 1, 2)
  const total = selectedBytes(p, rows, picks)
  assert.equal(total, 5.8 * GB)
  const updated = proposalSnippet(p, total).snippet
  assert.equal(updated.actions[0].label, 'Clean up 5.8 GB')
  const stats = updated.blocks[0].type === 'stats' ? updated.blocks[0].items : []
  assert.deepEqual(stats.map((s) => s.value), ['8 GB', '5.8 GB', '13.8 GB'])
  assert.deepEqual(
    pickedItems(p, rows, picks).map((i) => i.id),
    ['/w/big', '/w/small', '/w/open', '/apps/prev'],
  )
  // Nothing ticked: the stats say so instead of "0 KB".
  const none = proposalSnippet(p, 0).snippet.blocks[0]
  assert.equal(none.type === 'stats' && none.items[1].value, 'Nothing')
  // What was left alone is said, and why.
  const callout = updated.blocks.at(-1)
  assert.ok(callout?.type === 'callout' && /3 with commits not merged yet, 1 a running agent is using/.test(callout.markdown))
})

test('the skipped line counts what was left alone', () => {
  assert.equal(skippedLine({}), undefined)
  assert.equal(skippedLine({ uncommitted: 1 }), 'Left alone: 1 worktree (1 with uncommitted changes).')
})

test('nothing to remove, and the result after cleaning', () => {
  const empty = emptySnippet({ space: { free: 8 * GB, total: 1000 * GB }, items: [], skipped: {} })
  assert.equal(empty.title, 'Nothing to clean up')
  const done = resultSnippet({ freed: 5.8 * GB, space: { free: 13.8 * GB, total: 1000 * GB }, removed: ['/a', '/b'], failed: [{ id: '/c', label: 'SCP-4', message: 'It has uncommitted changes now.' }], worktrees: [] })
  assert.equal(done.title, 'Freed 5.8 GB')
  assert.ok(done.blocks.some((b) => b.type === 'table' && b.rows[0][1] === 'It has uncommitted changes now.'))
  const none = resultSnippet({ freed: 0, space: { free: 8 * GB, total: 1000 * GB }, removed: [], failed: [], worktrees: [] })
  assert.equal(none.title, 'Nothing was removed')
})

test('a worktree folder without its task gets a readable name', () => {
  assert.equal(folderLabel('scop-scp-25-free-up-disk-space-remove-merged-worktre'), 'SCP-25 · Free up disk space remove merged worktre')
  assert.equal(folderLabel('review-doc-icon'), 'review-doc-icon')
})
