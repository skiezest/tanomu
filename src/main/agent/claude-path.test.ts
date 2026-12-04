import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { parseLoggedIn } from './claude-cli'
import { compareVersionsDesc, findInDesktopApp } from './claude-path'

test('versions sort newest first', () => {
  assert.deepEqual(['2.0.9', '2.0.14', '1.9.0'].sort(compareVersionsDesc), ['2.0.14', '2.0.9', '1.9.0'])
})

test('finds the claude binary inside the Claude desktop app', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scop-claude-'))
  for (const version of ['2.0.9', '2.0.14']) {
    const dir = join(root, version, 'bundle', 'claude.app', 'Contents', 'MacOS')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'claude'), '#!/bin/sh\n')
    await chmod(join(dir, 'claude'), 0o755)
  }
  assert.equal(await findInDesktopApp(root), join(root, '2.0.14', 'bundle', 'claude.app', 'Contents', 'MacOS', 'claude'))
  assert.equal(await findInDesktopApp(join(root, 'missing')), undefined)
})

test('reads the sign-in state from claude auth status', () => {
  assert.equal(parseLoggedIn('{"loggedIn": true, "authMethod": "claude.ai"}'), true)
  assert.equal(parseLoggedIn('warning: something\n{"loggedIn":false}\n'), false)
  assert.equal(parseLoggedIn('Usage: claude [options]'), undefined)
})
