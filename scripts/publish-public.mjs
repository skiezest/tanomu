#!/usr/bin/env node
/*
 * Publishes a snapshot of this repo to the public one (github.com/skiezest/tanomu).
 *
 *   node scripts/publish-public.mjs            build the snapshot and check it, push nothing
 *   node scripts/publish-public.mjs --push     ...and push it to the public repo's main
 *
 * The public repo has its own short history: each publish is one commit on top of the last, made
 * from `main` (or --ref <ref>) without the paths in PRIVATE_PATHS (knowledge/). The full history
 * never leaves this Mac. Before anything is pushed, every file is scanned for signing material,
 * tokens and internal details (scripts/publish-public-lib.mjs), and the publish stops on any hit.
 * Commits are authored with the GitHub account's noreply address, never a personal email.
 *
 *   --remote <name>   the public repo's remote (default "public", added on first run)
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findLeaks, isPrivatePath, publicPackageJson, snapshotMessage } from './publish-public-lib.mjs'

const PUBLIC_REPO = 'skiezest/tanomu'
const LOCAL_REF = 'refs/public/main'

const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const push = args.includes('--push')
const ref = option('--ref', 'main')
const remote = option('--remote', 'public')

const tmp = mkdtempSync(join(tmpdir(), 'tanomu-public-'))
const index = join(tmp, 'index')
const git = (argv, env = {}) =>
  execFileSync('git', argv, { env: { ...process.env, GIT_INDEX_FILE: index, ...env }, maxBuffer: 1 << 28 }).toString()
const tryGit = (argv) => {
  try {
    return execFileSync('git', argv, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}

try {
  const source = git(['rev-parse', `${ref}^{commit}`]).trim()
  const version = JSON.parse(git(['show', `${source}:package.json`])).version

  // The tree: the source commit's, less the private paths.
  git(['read-tree', source])
  const files = git(['ls-files', '-s']).trim().split('\n').map((line) => {
    const [meta, path] = line.split('\t')
    return { blob: meta.split(' ')[1], path }
  })
  const dropped = files.filter((f) => isPrivatePath(f.path))
  if (dropped.length) git(['rm', '--cached', '-q', '--', ...dropped.map((f) => f.path)])
  const kept = files.filter((f) => !isPrivatePath(f.path))
  // The test script names scripts/local/'s tests, which the snapshot leaves out: drop them there too.
  const pkg = kept.find((f) => f.path === 'package.json')
  const publicPkg = pkg && publicPackageJson(execFileSync('git', ['cat-file', 'blob', pkg.blob]).toString())
  if (publicPkg) {
    pkg.blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { input: publicPkg }).toString().trim()
    git(['update-index', '--cacheinfo', `100644,${pkg.blob},package.json`])
  }

  const leaks = []
  for (const { blob, path } of kept) {
    const buf = execFileSync('git', ['cat-file', 'blob', blob], { maxBuffer: 1 << 28 })
    if (!buf.includes(0)) leaks.push(...findLeaks(path, buf.toString()))
  }
  if (leaks.length) {
    console.error(`Not published: ${leaks.length} file(s) hold things that must stay private.\n  ${leaks.join('\n  ')}`)
    process.exit(1)
  }
  const tree = git(['write-tree']).trim()
  console.log(`› ${kept.length} files from ${source.slice(0, 12)}, ${dropped.length} private files left out, no leaks found`)

  // The public history so far.
  if (!tryGit(['remote', 'get-url', remote])) git(['remote', 'add', remote, `git@github.com:${PUBLIC_REPO}.git`])
  const remoteHead = tryGit(['ls-remote', remote, 'refs/heads/main']).split('\t')[0]
  if (remoteHead) git(['fetch', '-q', remote, `+refs/heads/main:${LOCAL_REF}`])
  const parent = remoteHead || ''
  if (parent && git(['rev-parse', `${parent}^{tree}`]).trim() === tree) {
    console.log('› The public repo already has this snapshot. Nothing to publish.')
    process.exit(0)
  }

  // Authored as the GitHub account, with its noreply address.
  const user = JSON.parse(execFileSync('gh', ['api', 'user']).toString())
  const email = `${user.id}+${user.login}@users.noreply.github.com`
  const name = user.name || user.login
  const identity = { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email }
  const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', snapshotMessage(version, source, !parent)], identity).trim()
  console.log(`› Snapshot ${commit.slice(0, 12)} (${parent ? `on top of ${parent.slice(0, 12)}` : 'first commit'}), by ${name} <${email}>`)

  if (!push) {
    console.log('› Dry run. Add --push to publish it.')
    process.exit(0)
  }
  git(['push', remote, `${commit}:refs/heads/main`])
  git(['update-ref', LOCAL_REF, commit])
  console.log(`› Published https://github.com/${PUBLIC_REPO}`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
