import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentEvent } from '@shared/bridge'
import { CodexTranslator } from './codex-stream'
import { annotateReads, describeNote, indexNotes, planContext } from './context'
import { buildNoteProposal } from './note-proposals'
import { readsOfCommand, readsOfToolUse } from './reads'
import { StreamTranslator } from './stream'

const CWD = '/work/app'

test('Claude: Read and NotebookRead read their file', () => {
  assert.deepEqual(readsOfToolUse('Read', { file_path: '/work/app/src/a.ts' }), ['/work/app/src/a.ts'])
  assert.deepEqual(readsOfToolUse('Read', { file_path: 'src/b.ts' }, CWD), ['/work/app/src/b.ts'])
  assert.deepEqual(readsOfToolUse('NotebookRead', { notebook_path: '/n/x.ipynb' }), ['/n/x.ipynb'])
})

test('Claude: Grep and Glob count only when they target one file', () => {
  assert.deepEqual(readsOfToolUse('Grep', { pattern: 'foo', path: '/work/app/README.md' }), ['/work/app/README.md'])
  assert.deepEqual(readsOfToolUse('Grep', { pattern: 'foo', path: '/work/app/src' }), [])
  assert.deepEqual(readsOfToolUse('Grep', { pattern: 'foo' }), [])
  assert.deepEqual(readsOfToolUse('Glob', { pattern: '**/*.md', path: '/work/app' }), [])
})

test('Claude: skills are reported by name, other tools read nothing', () => {
  assert.deepEqual(readsOfToolUse('Skill', { skill: 'swiftui-patterns' }), ['skill:swiftui-patterns'])
  assert.deepEqual(readsOfToolUse('Edit', { file_path: '/work/app/a.ts' }), [])
  assert.deepEqual(readsOfToolUse('Read', {}), [])
})

test('commands: cat, head, tail, nl, sed -n read their files', () => {
  assert.deepEqual(readsOfCommand('cat src/a.ts README.md', CWD), ['/work/app/src/a.ts', '/work/app/README.md'])
  assert.deepEqual(readsOfCommand('head -n 40 src/a.ts', CWD), ['/work/app/src/a.ts'])
  assert.deepEqual(readsOfCommand('tail -n +20 /etc/hosts'), ['/etc/hosts'])
  assert.deepEqual(readsOfCommand('nl -ba src/a.ts | sed -n "1,80p"', CWD), ['/work/app/src/a.ts'])
  assert.deepEqual(readsOfCommand("sed -n '1,200p' src/main.swift", CWD), ['/work/app/src/main.swift'])
  assert.deepEqual(readsOfCommand("sed -n -e '5p' a.md b.md", CWD), ['/work/app/a.md', '/work/app/b.md'])
})

test('commands: sed that edits is not a read', () => {
  assert.deepEqual(readsOfCommand("sed -i '' 's/a/b/' src/a.ts", CWD), [])
  assert.deepEqual(readsOfCommand("sed 's/a/b/' src/a.ts", CWD), [])
})

test('commands: rg and grep read file operands, not the pattern or folders', () => {
  assert.deepEqual(readsOfCommand('rg -n "TODO" src/a.ts src', CWD), ['/work/app/src/a.ts'])
  assert.deepEqual(readsOfCommand('grep -e main.ts -A 3 notes.md', CWD), ['/work/app/notes.md'])
  assert.deepEqual(readsOfCommand('rg --files', CWD), [])
  assert.deepEqual(readsOfCommand('rg -g "*.ts" foo', CWD), [])
})

test('commands: chains are split; expansion, globs and redirects are skipped', () => {
  assert.deepEqual(readsOfCommand('cd x && cat a.md; cat b.md 2>/dev/null', CWD), ['/work/app/a.md', '/work/app/b.md'])
  assert.deepEqual(readsOfCommand('cat $HOME/.zshrc'), [])
  assert.deepEqual(readsOfCommand('cat src/*.ts', CWD), [])
  assert.deepEqual(readsOfCommand('cat ~/notes.md'), [])
  assert.deepEqual(readsOfCommand('cat <<EOF > out.md'), [])
  assert.deepEqual(readsOfCommand("echo 'cat a.md' > b.md", CWD), [])
  assert.deepEqual(readsOfCommand('npm test'), [])
  assert.deepEqual(readsOfCommand('cat "my notes.md"', CWD), ['/work/app/my notes.md'])
})

const ctx = { taskId: 't1', runId: 'r1', agent: { id: 'a', name: 'A' }, cwd: CWD, now: () => 'T' }

test('the Claude translator reports each file once per run', () => {
  let n = 0
  const t = new StreamTranslator({ ...ctx, newId: () => `e${++n}` })
  const use = (id: string, name: string, input: object) =>
    t.push(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } }))
  const first = use('u1', 'Read', { file_path: '/work/app/a.md' })
  const again = use('u2', 'Read', { file_path: '/work/app/a.md' })
  assert.deepEqual(first.filter((e) => e.type === 'reads'), [{ type: 'reads', taskId: 't1', runId: 'r1', reads: [{ path: '/work/app/a.md', at: 'T' }] }])
  assert.equal(again.filter((e) => e.type === 'reads').length, 0)
})

test('the Codex translator reads paths off commands', () => {
  let n = 0
  const t = new CodexTranslator({ ...ctx, newId: () => `e${++n}` })
  const events: AgentEvent[] = t.push(JSON.stringify({ type: 'item.started', item: { id: 'i1', type: 'command_execution', command: "bash -lc 'sed -n 1,80p docs/build.md'" } }))
  const reads = events.find((e) => e.type === 'reads')
  assert.ok(reads?.type === 'reads')
  assert.deepEqual(reads.reads.map((r) => r.path), ['/work/app/docs/build.md'])
})

const notes = [
  { path: 'build.md', content: '---\ndescription: How to build\n---\n# Build\n\nUse Xcode 17.\n' },
  { path: '.claude/skills/swift/SKILL.md', content: '---\nname: swift\ndescription: Swift style\n---\nBody' },
]

test('maps rooted in the repo are opened in the worktree; others in a scratch folder', () => {
  const maps = planContext(
    {
      repo: '/repo',
      context: [
        { map: 'Skills', mapId: 'm1', root: '/repo', files: [notes[1]] },
        { map: 'Notes', mapId: 'm2', files: [notes[0]] },
      ],
    },
    '/wt/scp-1',
    (name, i) => `/data/context/t1/${i + 1}-${name}`,
  )
  assert.deepEqual(
    maps.map((m) => [m.dir, m.mirrors, m.materialized]),
    [
      ['/wt/scp-1', ['/repo'], false],
      ['/data/context/t1/2-Notes', [], true],
    ],
  )
  const index = indexNotes(maps)
  const reads = annotateReads(
    [
      { path: '/repo/.claude/skills/swift/SKILL.md', at: 'T' },
      { path: '/wt/scp-1/.claude/skills/swift/SKILL.md', at: 'T' },
      { path: 'skill:swift', at: 'T' },
      { path: '/data/context/t1/2-Notes/build.md', at: 'T' },
      { path: '/wt/scp-1/src/a.ts', at: 'T' },
    ],
    index,
  )
  assert.deepEqual(
    reads.map((r) => r.note?.path ?? null),
    ['.claude/skills/swift/SKILL.md', '.claude/skills/swift/SKILL.md', '.claude/skills/swift/SKILL.md', 'build.md', null],
  )
})

test('describes a note by its front matter or first heading', () => {
  assert.deepEqual(describeNote(notes[0]), { title: 'Build', description: 'How to build' })
  assert.deepEqual(describeNote(notes[1]), { title: 'swift', description: 'Swift style' })
  assert.deepEqual(describeNote({ path: 'x/plain.md', content: 'Just text here.' }), { title: 'plain', description: 'Just text here.' })
})

test('builds a proposal from edits or whole content, with useful errors', async () => {
  const maps = planContext({ context: [{ map: 'Notes', mapId: 'm2', files: [notes[0]] }] }, CWD, () => '/data/n')
  const read = async (_map: unknown, path: string) => notes.find((n) => n.path === path)?.content

  const edit = await buildNoteProposal({ map: 'notes', path: 'build.md', edits: [{ find: 'Xcode 17', replace: 'Xcode 17.1' }], reason: 'Newer Xcode needed' }, maps, read)
  assert.equal(edit.after, notes[0].content.replace('Xcode 17', 'Xcode 17.1'))
  assert.equal(edit.before, notes[0].content)
  assert.equal(edit.mapId, 'm2')

  const fresh = await buildNoteProposal({ path: '/data/n/ci.md', content: '# CI', reason: 'New' }, maps, read)
  assert.deepEqual([fresh.path, fresh.before, fresh.after], ['ci.md', '', '# CI\n'])

  await assert.rejects(buildNoteProposal({ map: 'Other', path: 'a.md', content: 'x', reason: 'r' }, maps, read), /No linked map is called "Other"/)
  await assert.rejects(buildNoteProposal({ path: 'build.md', edits: [{ find: 'nope', replace: '' }], reason: 'r' }, maps, read), /not in the note/)
  await assert.rejects(buildNoteProposal({ path: '../x.md', content: 'x', reason: 'r' }, maps, read), /inside the map/)
  await assert.rejects(buildNoteProposal({ path: 'build.md', content: 'x', edits: [{ find: 'a', replace: 'b' }], reason: 'r' }, maps, read), /either/)
  await assert.rejects(buildNoteProposal({ path: 'a.md', content: 'x', reason: 'r' }, [], read), /no linked mind maps/)
})
