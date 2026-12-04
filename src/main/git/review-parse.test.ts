import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isGenerated, isIgnoredWatchPath, mergeChanges, parseNameStatus, parseNumStat } from './review-parse'

test('parses name-status and numstat listings, renames and binaries included', () => {
  const names = parseNameStatus('M\0src/a.ts\0R087\0old/b.ts\0new/b.ts\0A\0img.png\0D\0gone.ts\0')
  assert.deepEqual(names, [
    { status: 'modified', path: 'src/a.ts' },
    { status: 'renamed', path: 'new/b.ts', oldPath: 'old/b.ts' },
    { status: 'added', path: 'img.png' },
    { status: 'deleted', path: 'gone.ts' },
  ])
  const stats = parseNumStat('3\t1\tsrc/a.ts\0' + '2\t2\t\0old/b.ts\0new/b.ts\0' + '-\t-\timg.png\0' + '0\t9\tgone.ts\0')
  assert.deepEqual(stats, [
    { path: 'src/a.ts', additions: 3, deletions: 1, binary: false },
    { path: 'new/b.ts', additions: 2, deletions: 2, binary: false },
    { path: 'img.png', additions: 0, deletions: 0, binary: true },
    { path: 'gone.ts', additions: 0, deletions: 9, binary: false },
  ])
  const files = mergeChanges(names, stats, new Map([['src/a.ts', 'abc']]))
  assert.deepEqual(
    files.map((f) => [f.path, f.status, f.additions, f.deletions, f.binary, f.signature]),
    [
      ['gone.ts', 'deleted', 0, 9, false, 'deleted:0:9'],
      ['img.png', 'added', 0, 0, true, 'added:0:0'],
      ['new/b.ts', 'renamed', 2, 2, false, 'renamed:2:2'],
      ['src/a.ts', 'modified', 3, 1, false, 'abc'],
    ],
  )
  assert.equal(files[2].oldPath, 'old/b.ts')
})

test('marks large files and generated ones', () => {
  const [big] = mergeChanges([{ status: 'modified', path: 'package-lock.json' }], [{ path: 'package-lock.json', additions: 4000, deletions: 10, binary: false }], new Map())
  assert.equal(big.large, true)
  assert.equal(big.generated, true)
  assert.equal(isGenerated('ios/App.xcodeproj/project.pbxproj'), true)
  assert.equal(isGenerated('src/index.ts'), false)
})

test('ignores dependency, build and git-internal paths but not HEAD or refs', () => {
  for (const path of ['node_modules/x/index.js', 'web/dist/app.js', '.git/index', '.git/objects/ab/cd', 'ios/DerivedData/x', 'src/.DS_Store', 'a.swp']) {
    assert.equal(isIgnoredWatchPath(path), true, path)
  }
  for (const path of ['src/app.ts', '.git/HEAD', '.git/refs/heads/main', 'Sources/Build.swift', '.github/workflows/ci.yml']) {
    assert.equal(isIgnoredWatchPath(path), false, path)
  }
})
