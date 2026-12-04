import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DelegateToolCall } from '@shared/bridge'
import { expandHome, resolveFolders, type FolderDeps } from './folders'

const deps = (folders: string[], picked?: string): FolderDeps => ({
  home: '/Users/alex',
  isDirectory: async (path) => folders.includes(path),
  pick: async () => picked,
})
const setFolder = (folder: string): DelegateToolCall => ({ tool: 'manage_project', args: { action: 'update', projectKey: 'MOB', folder } })

test('expands the home folder', () => {
  assert.equal(expandHome('~/code/app', '/Users/alex'), '/Users/alex/code/app')
  assert.equal(expandHome('~', '/Users/alex'), '/Users/alex')
  assert.equal(expandHome(' /tmp/x ', '/Users/alex'), '/tmp/x')
})

test('a folder that exists is passed on as an absolute path', async () => {
  assert.deepEqual(await resolveFolders(setFolder('~/code/app'), deps(['/Users/alex/code/app'])), { ok: true, call: setFolder('/Users/alex/code/app') })
})

test('a missing or relative folder is refused before the UI sees it', async () => {
  assert.equal((await resolveFolders(setFolder('~/nope'), deps([]))).ok, false)
  assert.equal((await resolveFolders(setFolder('code/app'), deps(['code/app']))).ok, false)
})

test('"pick" opens the folder picker', async () => {
  assert.deepEqual(await resolveFolders(setFolder('pick'), deps([], '/Users/alex/app')), { ok: true, call: setFolder('/Users/alex/app') })
  assert.equal((await resolveFolders(setFolder('pick'), deps([]))).ok, false, 'cancelled')
})

test('clearing a folder and other tools pass straight through', async () => {
  assert.deepEqual(await resolveFolders(setFolder(''), deps([])), { ok: true, call: setFolder('') })
  const other: DelegateToolCall = { tool: 'update_settings', args: { theme: 'light' } }
  assert.deepEqual(await resolveFolders(other, deps([])), { ok: true, call: other })
})
