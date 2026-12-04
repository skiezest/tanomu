import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diffStats, parseUnifiedDiff, unquote } from './diff-parse'

test('parses a modified file into numbered hunks', () => {
  const diff = [
    'diff --git a/src/app.ts b/src/app.ts',
    'index 1111111..2222222 100644',
    '--- a/src/app.ts',
    '+++ b/src/app.ts',
    '@@ -1,4 +1,5 @@ export function main() {',
    ' const a = 1',
    '-const b = 2',
    '+const b = 3',
    '+const c = 4',
    ' ',
    ' console.log(a)',
    '@@ -20 +21 @@',
    '-old',
    '+new',
    '\\ No newline at end of file',
    '',
  ].join('\n')
  const [file] = parseUnifiedDiff(diff)
  assert.equal(file.path, 'src/app.ts')
  assert.equal(file.oldPath, undefined)
  assert.equal(file.status, 'modified')
  assert.equal(file.hunks.length, 2)
  const [first, second] = file.hunks
  assert.equal(first.section, 'export function main() {')
  assert.deepEqual(
    first.lines.map((l) => [l.kind, l.oldNo, l.newNo, l.text]),
    [
      ['context', 1, 1, 'const a = 1'],
      ['del', 2, undefined, 'const b = 2'],
      ['add', undefined, 2, 'const b = 3'],
      ['add', undefined, 3, 'const c = 4'],
      ['context', 3, 4, ''],
      ['context', 4, 5, 'console.log(a)'],
    ],
  )
  assert.deepEqual([second.oldStart, second.oldLines, second.newStart, second.newLines], [20, 1, 21, 1])
  assert.equal(second.lines[1].noNewline, true)
  assert.deepEqual(diffStats(file), { additions: 3, deletions: 2 })
})

test('keeps deleted lines that look like file headers inside a hunk', () => {
  const diff = ['diff --git a/notes.md b/notes.md', '--- a/notes.md', '+++ b/notes.md', '@@ -1,2 +1 @@', '--- a/heading', '++ kept'].join('\n')
  const [file] = parseUnifiedDiff(diff)
  assert.deepEqual(
    file.hunks[0].lines.map((l) => [l.kind, l.text]),
    [
      ['del', '-- a/heading'],
      ['add', '+ kept'],
    ],
  )
})

test('recognises new, deleted, renamed and binary files', () => {
  const diff = [
    'diff --git a/new.txt b/new.txt',
    'new file mode 100644',
    'index 0000000..e69de29',
    '--- /dev/null',
    '+++ b/new.txt',
    '@@ -0,0 +1 @@',
    '+hello',
    'diff --git a/gone.txt b/gone.txt',
    'deleted file mode 100644',
    '--- a/gone.txt',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-bye',
    'diff --git a/Old Name.swift b/New Name.swift',
    'similarity index 90%',
    'rename from Old Name.swift',
    'rename to New Name.swift',
    'index 1..2 100644',
    '--- a/Old Name.swift',
    '+++ b/New Name.swift',
    '@@ -1 +1 @@',
    '-struct Old {}',
    '+struct New {}',
    'diff --git a/hero.png b/hero.png',
    'new file mode 100644',
    'Binary files /dev/null and b/hero.png differ',
    'diff --git a/same.txt b/moved/same.txt',
    'similarity index 100%',
    'rename from same.txt',
    'rename to moved/same.txt',
  ].join('\n')
  const files = parseUnifiedDiff(diff)
  assert.deepEqual(
    files.map((f) => [f.status, f.path, f.oldPath, f.binary, f.hunks.length]),
    [
      ['added', 'new.txt', undefined, false, 1],
      ['deleted', 'gone.txt', undefined, false, 1],
      ['renamed', 'New Name.swift', 'Old Name.swift', false, 1],
      ['added', 'hero.png', undefined, true, 0],
      ['renamed', 'moved/same.txt', 'same.txt', false, 0],
    ],
  )
  assert.equal(files[0].hunks[0].lines[0].newNo, 1)
  assert.equal(files[1].hunks[0].lines[0].oldNo, 1)
})

test('reads quoted paths', () => {
  assert.equal(unquote('"caf\\303\\251 \\"x\\".txt"'), 'café "x".txt')
  const diff = ['diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"', '--- "a/caf\\303\\251.txt"', '+++ "b/caf\\303\\251.txt"', '@@ -1 +1 @@', '-a', '+b'].join('\n')
  assert.equal(parseUnifiedDiff(diff)[0].path, 'café.txt')
})

test('returns nothing for empty output', () => {
  assert.deepEqual(parseUnifiedDiff(''), [])
})
