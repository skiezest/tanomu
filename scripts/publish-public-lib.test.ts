import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findLeaks, isPrivatePath, PRIVATE_WORDS, publicPackageJson, snapshotMessage, wordHash } from './publish-public-lib.mjs'

test('knowledge/ and signing material stay private', () => {
  assert.equal(isPrivatePath('knowledge/README.md'), true)
  assert.equal(isPrivatePath('knowledge'), true)
  assert.equal(isPrivatePath('keys/AuthKey_ABC.p8'), true)
  assert.equal(isPrivatePath('.env.local'), true)
  assert.equal(isPrivatePath('workspace-backup-2026-11-20.json'), true)
  assert.equal(isPrivatePath('.self-host/app.zip'), true)
  assert.equal(isPrivatePath('repo.bundle'), true)
  assert.equal(isPrivatePath('scripts/local/recover-scop-data.mjs'), true)
})

test('ordinary files are public', () => {
  for (const path of ['README.md', 'src/main/index.ts', '.claude/skills/scop-knowledge/SKILL.md', 'src/renderer/src/ds/tokens.css', 'scripts/install-lib.test.ts', 'environment.ts'])
    assert.equal(isPrivatePath(path), false, path)
})

test('finds tokens by their shape', () => {
  assert.deepEqual(findLeaks('b.ts', `const t = 'ghp_${'a'.repeat(36)}'`), ['b.ts: access token'])
  assert.deepEqual(findLeaks('k.pem', ['-----BEGIN EC', 'PRIVATE KEY-----'].join(' ')), ['k.pem: private key'])
})

test('finds private words in emails, domains, URLs and prose, without naming them', () => {
  const words = new Set(['dana', 'corp.example', 'team9'].map(wordHash))
  assert.deepEqual(findLeaks('a.md', 'Mail dana@corp.example now.', words), ['a.md: private word (…, co…le)'])
  assert.deepEqual(findLeaks('b.md', 'See https://ci.corp.example/runners', words), ['b.md: private word (co…le)'])
  assert.deepEqual(findLeaks('c.md', 'Signed by Example (TEAM9).', words), ['c.md: private word (te…m9)'])
  assert.deepEqual(findLeaks('d.md', 'danabc and corp.examples are fine', words), [])
})

test('placeholders and examples are not leaks', () => {
  assert.deepEqual(findLeaks('d.ts', "placeholder: 'github_pat_…', 'lin_api_x', 'Developer ID Application: Example Corp (ABCDE12345)', https://acme.slack.com"), [])
  assert.deepEqual(findLeaks('e.ts', 'export APPLE_API_KEY=~/keys/AuthKey_XXXX.p8 skiezest/scop-releases'), [])
  assert.ok(PRIVATE_WORDS.size > 0)
})

test('snapshot message names its source commit', () => {
  assert.match(snapshotMessage('0.1.0', 'abcdef1234567890', true), /^Tanomu 0\.1\.0\n\nSnapshot of abcdef123456\./)
  assert.match(snapshotMessage('0.1.1', 'abcdef1234567890', false), /^Tanomu 0\.1\.1: update\n/)
})

test('the public package.json drops the private tests from its test script', () => {
  const pkg = (test: string) => JSON.stringify({ name: 'x', scripts: { test } }, null, 2) + '\n'
  const out = publicPackageJson(pkg('rolldown a.test.ts scripts/local/b.test.ts c.test.ts -d out/test'))
  assert.equal(JSON.parse(out!).scripts.test, 'rolldown a.test.ts c.test.ts -d out/test')
  assert.equal(publicPackageJson(pkg('rolldown a.test.ts -d out/test')), undefined)
})
