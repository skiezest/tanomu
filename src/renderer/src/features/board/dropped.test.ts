import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readDropped, type DroppedData } from './dropped'

const file = (name: string) => ({ name }) as File
const item = (name: string, isDirectory = false) => ({ kind: 'file', getAsFile: () => file(name), webkitGetAsEntry: () => ({ isDirectory }) })

test('folders are told apart from files', () => {
  const data: DroppedData = { files: [], items: [item('a.png'), item('Assets', true), item('Makefile')] }
  const { files, folders } = readDropped(data)
  assert.deepEqual(files.map((f) => f.name), ['a.png', 'Makefile'])
  assert.deepEqual(folders.map((f) => f.name), ['Assets'])
})

test('dragged text travelling with the files is ignored', () => {
  const text = { kind: 'string', getAsFile: () => null }
  assert.deepEqual(readDropped({ files: [], items: [text, item('a.png')] }).files.map((f) => f.name), ['a.png'])
})

test('without items, the file list is used as it is', () => {
  assert.deepEqual(readDropped({ files: [file('a.txt')] }), { files: [file('a.txt')], folders: [] })
})
