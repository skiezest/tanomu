/*
 * What goes into the public repo (github.com/skiezest/tanomu) and what must never.
 * scripts/publish-public.mjs uses these; the full history stays in this repo only.
 */
import { createHash } from 'node:crypto'

/**
 * Paths left out of every public snapshot: the product notes, quotes and usage research, and the
 * one-off scripts that fix something on the developer's own Mac (scripts/local/), which no user runs.
 */
export const PRIVATE_PATHS = ['knowledge/', 'scripts/local/']

/** Files that must never be published, wherever they are. */
const PRIVATE_FILES = [
  /\.(p8|p12|pem|key|cer|mobileprovision|provisionprofile)$/i,
  /(^|\/)\.env(\.|$)/,
  /(^|\/)workspace-backup-[^/]*\.json$/,
  /\.bundle$/,
  /(^|\/)\.self-host\//,
]

/** Secrets by their shape. */
const SECRET_SHAPES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk-ant-[A-Za-z0-9_-]{20,}|xox[abpr]-[0-9A-Za-z-]{20,}|AKIA[0-9A-Z]{16})/, 'access token'],
]

/**
 * Words that mean internal or personal details slipped back in: a Team ID, a key ID, emails, the
 * employer's domains and repo names. Kept as SHA-256 prefixes so this public file doesn't publish
 * them itself. Add one with: node -e "console.log(require('crypto').createHash('sha256').update('word').digest('hex').slice(0, 16))"
 */
export const PRIVATE_WORDS = new Set([
  'c948da74f1c4a0f1',
  'f8aa82ca6e0656e2',
  '48dc130365c61f35',
  'efa5b60388ab2535',
  '7259fe7528b6075f',
  '33fcc4b987f02fd0',
  '3c18bb285578e454',
  '302c6373e22ba56d',
])

export function wordHash(word) {
  return createHash('sha256').update(word).digest('hex').slice(0, 16)
}

/** A token and the pieces worth checking on their own: "a@b.c.d" gives a@b.c.d, a, b.c.d, c.d. */
function candidates(token) {
  const out = new Set([token])
  for (const part of token.split('@')) {
    out.add(part)
    const labels = part.split('.')
    for (let i = 1; i < labels.length - 1; i++) out.add(labels.slice(i).join('.'))
  }
  return out
}

export function isPrivatePath(path) {
  return PRIVATE_PATHS.some((p) => path === p.replace(/\/$/, '') || path.startsWith(p)) || PRIVATE_FILES.some((re) => re.test(path))
}

/** Every leak in one file, as "path: what". */
export function findLeaks(path, text, privateWords = PRIVATE_WORDS) {
  const hits = SECRET_SHAPES.filter(([re]) => re.test(text)).map(([, what]) => `${path}: ${what}`)
  const words = new Set()
  for (const raw of text.toLowerCase().match(/[a-z0-9.@_+-]+/g) ?? []) {
    const token = raw.replace(/^[.\-_]+|[.\-_]+$/g, '')
    if (!token) continue
    for (const word of candidates(token)) if (privateWords.has(wordHash(word))) words.add(word.length > 4 ? `${word.slice(0, 2)}…${word.slice(-2)}` : '…')
  }
  if (words.size) hits.push(`${path}: private word (${[...words].join(', ')})`)
  return hits
}

/** The public commit's message: the private commit it was made from, so a snapshot can be traced back. */
export function snapshotMessage(version, sourceCommit, first) {
  const title = first ? `Tanomu ${version}` : `Tanomu ${version}: update`
  return `${title}\n\nSnapshot of ${sourceCommit.slice(0, 12)}. Tanomu is developed in a private repository; each public commit is a snapshot of it.\n`
}

/**
 * package.json as the public snapshot carries it: the test script without the private files it lists (scripts/local/'s
 * tests), so `npm test` passes in a checkout that doesn't have them. Undefined when nothing needs dropping.
 * @param {string} text
 * @returns {string | undefined}
 */
export function publicPackageJson(text) {
  const pkg = JSON.parse(text)
  const test = pkg.scripts?.test
  if (typeof test !== 'string') return undefined
  const kept = test
    .split(' ')
    .filter((word) => !(/\.test\.[cm]?[jt]s$/.test(word) && isPrivatePath(word)))
    .join(' ')
  if (kept === test) return undefined
  pkg.scripts.test = kept
  return `${JSON.stringify(pkg, null, 2)}\n`
}
