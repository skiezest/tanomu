import assert from 'node:assert/strict'
import { lstat, mkdir, mkdtemp, readFile, readlink, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { carrySession, envForHome, prepareAccountHome, removeAccountHome } from './account-homes'

const SESSION = '11111111-2222-4333-8444-555555555555'

/** A Claude Code folder for Main with a conversation in it, and a root for account folders. */
async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'scop-accounts-'))
  const own = join(dir, 'claude')
  const root = join(dir, 'claude-accounts')
  await mkdir(join(own, 'projects', '-Users-me-app'), { recursive: true })
  await mkdir(join(own, 'skills', 'deploy'), { recursive: true })
  await writeFile(join(own, 'CLAUDE.md'), 'Be brief.')
  await writeFile(join(own, 'settings.json'), '{}')
  await writeFile(join(own, '.credentials.json'), 'never shared')
  await writeFile(join(own, 'projects', '-Users-me-app', `${SESSION}.jsonl`), '{"type":"user"}\n')
  return { dir, own, root, done: () => rm(dir, { recursive: true, force: true }) }
}

test('an account folder links Main’s conversations, instructions and skills, never its sign-in', async () => {
  const { own, root, done } = await setup()
  try {
    const home = await prepareAccountHome(join(root, 'work'), own)
    assert.equal(await readlink(join(home, 'projects')), join(own, 'projects'))
    assert.equal(await readlink(join(home, 'CLAUDE.md')), join(own, 'CLAUDE.md'))
    assert.equal(await readlink(join(home, 'skills')), join(own, 'skills'))
    const names = await readdir(home)
    assert.ok(!names.includes('.credentials.json') && !names.includes('.claude.json'))
    assert.ok(!names.includes('commands'), 'only what Main has is linked')
    assert.equal((await lstat(home)).mode & 0o777, 0o700)
  } finally {
    await done()
  }
})

test('preparing again adds what Main gained since and keeps what is there', async () => {
  const { own, root, done } = await setup()
  try {
    const home = await prepareAccountHome(join(root, 'work'), own)
    await rm(join(home, 'settings.json'))
    await writeFile(join(home, 'settings.json'), '{"own": true}')
    await mkdir(join(own, 'commands'))
    await prepareAccountHome(home, own)
    assert.equal(await readFile(join(home, 'settings.json'), 'utf8'), '{"own": true}')
    assert.equal(await readlink(join(home, 'commands')), join(own, 'commands'))
  } finally {
    await done()
  }
})

test('Main’s conversations folder is made first, so the link never points nowhere', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'scop-accounts-'))
  try {
    const own = join(dir, 'claude')
    const home = await prepareAccountHome(join(dir, 'claude-accounts', 'work'), own)
    assert.ok((await lstat(join(home, 'projects'))).isSymbolicLink())
    assert.deepEqual(await readdir(join(own, 'projects')), [])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('removing an account folder unlinks, and leaves Main’s conversations and skills alone', async () => {
  const { own, root, done } = await setup()
  try {
    const home = await prepareAccountHome(join(root, 'work'), own)
    await writeFile(join(home, '.claude.json'), '{}')
    await removeAccountHome(home, root)
    await assert.rejects(lstat(home))
    assert.equal(await readFile(join(own, 'projects', '-Users-me-app', `${SESSION}.jsonl`), 'utf8'), '{"type":"user"}\n')
    assert.deepEqual(await readdir(join(own, 'skills')), ['deploy'])
  } finally {
    await done()
  }
})

test('only a folder directly inside the accounts root can be removed', async () => {
  const { own, root, done } = await setup()
  try {
    await assert.rejects(removeAccountHome(own, root))
    await assert.rejects(removeAccountHome(root, root))
    await assert.rejects(removeAccountHome(join(root, 'work', 'nested'), root))
    await assert.rejects(removeAccountHome(join(root, '..', 'claude'), root))
  } finally {
    await done()
  }
})

test('a conversation is already reachable from an account folder Tanomu made: nothing is copied', async () => {
  const { own, root, done } = await setup()
  try {
    const home = await prepareAccountHome(join(root, 'work'), own)
    assert.equal(await carrySession(SESSION, home, [own]), true)
    assert.ok((await lstat(join(home, 'projects'))).isSymbolicLink(), 'still the shared folder')
  } finally {
    await done()
  }
})

test('switching to a folder without the link copies the conversation and its subagents to the same place', async () => {
  const { own, root, done } = await setup()
  try {
    await mkdir(join(own, 'projects', '-Users-me-app', SESSION, 'subagents'), { recursive: true })
    await writeFile(join(own, 'projects', '-Users-me-app', SESSION, 'subagents', 'agent-1.jsonl'), '{}\n')
    const home = join(root, 'elsewhere')
    await mkdir(join(home, 'projects'), { recursive: true })
    assert.equal(await carrySession(SESSION, home, [own]), true)
    assert.equal(await readFile(join(home, 'projects', '-Users-me-app', `${SESSION}.jsonl`), 'utf8'), '{"type":"user"}\n')
    assert.equal(await readFile(join(home, 'projects', '-Users-me-app', SESSION, 'subagents', 'agent-1.jsonl'), 'utf8'), '{}\n')
  } finally {
    await done()
  }
})

test('a conversation no folder has, or an id that is not one, is reported, not invented', async () => {
  const { own, root, done } = await setup()
  try {
    const home = await prepareAccountHome(join(root, 'work'), own)
    assert.equal(await carrySession('99999999-0000-4000-8000-000000000000', home, [own]), false)
    assert.equal(await carrySession('../../etc/passwd', home, [own]), false)
  } finally {
    await done()
  }
})

test('an account’s environment points Claude Code at its folder and drops every other way to sign in', () => {
  const base = {
    PATH: '/usr/bin',
    HOME: '/Users/me',
    CLAUDE_CONFIG_DIR: '/Users/me/.claude',
    CLAUDE_CODE_OAUTH_TOKEN: 'secret',
    ANTHROPIC_AUTH_TOKEN: 'secret',
    ANTHROPIC_API_KEY: 'secret',
    CLAUDE_SECURESTORAGE_CONFIG_DIR: '/Users/me/.claude',
  }
  const env = envForHome('/data/claude-accounts/work', base)
  assert.deepEqual(env, { PATH: '/usr/bin', HOME: '/Users/me', CLAUDE_CONFIG_DIR: '/data/claude-accounts/work' })
  assert.equal(base.CLAUDE_CODE_OAUTH_TOKEN, 'secret', 'the base environment is left as it was')
})
