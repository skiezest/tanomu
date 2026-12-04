import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MapFile } from '@shared/types'
import { importPath, isNoteFile, planMove } from './move'

const files = (...paths: string[]): MapFile[] => paths.map((path) => ({ path, content: '', updatedAt: '' }))
const tree = files('index.md', 'art/sprites.md', 'art/audio/music.md', 'design/loop.md', 'design/sprites.md')

test('a file moves into a folder, or out to the root', () => {
  assert.deepEqual(planMove(tree, { kind: 'file', path: 'index.md' }, 'art'), { moves: [['index.md', 'art/index.md']] })
  assert.deepEqual(planMove(tree, { kind: 'file', path: 'art/audio/music.md' }, ''), { moves: [['art/audio/music.md', 'music.md']] })
})

test('dropping where it already is does nothing', () => {
  assert.deepEqual(planMove(tree, { kind: 'file', path: 'art/sprites.md' }, 'art'), { refused: 'same-place' })
  assert.deepEqual(planMove(tree, { kind: 'folder', path: 'art/audio' }, 'art'), { refused: 'same-place' })
})

test('a note never lands on another of the same name', () => {
  assert.deepEqual(planMove(tree, { kind: 'file', path: 'art/sprites.md' }, 'design'), { refused: 'name-taken' })
})

test('a folder moves with everything under it', () => {
  assert.deepEqual(planMove(tree, { kind: 'folder', path: 'art' }, 'design'), {
    moves: [
      ['art/sprites.md', 'design/art/sprites.md'],
      ['art/audio/music.md', 'design/art/audio/music.md'],
    ],
  })
})

test('a folder cannot move into itself', () => {
  assert.deepEqual(planMove(tree, { kind: 'folder', path: 'art' }, 'art'), { refused: 'into-itself' })
  assert.deepEqual(planMove(tree, { kind: 'folder', path: 'art' }, 'art/audio'), { refused: 'into-itself' })
})

test('markdown and text files are notes', () => {
  assert.ok(isNoteFile('Brief.md') && isNoteFile('notes.TXT') && isNoteFile('rule.mdc'))
  assert.ok(!isNoteFile('sprite.png') && !isNoteFile('Makefile'))
})

test('imports become markdown and never overwrite', () => {
  assert.equal(importPath(tree, 'art', 'palette.txt'), 'art/palette.md')
  assert.equal(importPath(tree, '', 'index.md'), 'index 2.md')
  assert.equal(importPath(tree, 'design', 'a:b.markdown'), 'design/a-b.md')
})
