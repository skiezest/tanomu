import type { ChangeStatus, DiffHunk, DiffLine, FileDiff } from './review'

/**
 * Parses git's unified diff output (`git diff`, `git diff --no-index`) into files,
 * hunks and numbered lines. Handles renames, copies, new and deleted files, mode
 * changes, binary files, quoted paths and "\ No newline at end of file". Pure.
 */
export function parseUnifiedDiff(text: string): FileDiff[] {
  const files: FileDiff[] = []
  let file: FileDiff | undefined
  let hunk: DiffHunk | undefined
  let oldNo = 0
  let newNo = 0
  // Rename/copy headers name the old path; ---/+++ lines confirm them.
  let renamed = false

  const lines = text.split('\n')
  // A trailing newline leaves an empty last element that is not a diff line.
  if (lines.length && lines[lines.length - 1] === '') lines.pop()

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      const paths = splitGitPaths(line.slice('diff --git '.length))
      file = { path: paths?.[1] ?? '', status: 'modified', binary: false, hunks: [] }
      if (paths && paths[0] !== paths[1]) file.oldPath = paths[0]
      files.push(file)
      hunk = undefined
      renamed = false
      continue
    }
    if (!file) continue

    if (hunk && (line.startsWith(' ') || line.startsWith('+') || line.startsWith('-') || line === '')) {
      // "--- " / "+++ " only start a file header before the first hunk; inside one they're content.
      const kind = line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : 'context'
      const entry: DiffLine = { kind, text: line.slice(1) }
      if (kind !== 'add') entry.oldNo = oldNo++
      if (kind !== 'del') entry.newNo = newNo++
      hunk.lines.push(entry)
      continue
    }
    if (line.startsWith('\\')) {
      const last = hunk?.lines[hunk.lines.length - 1]
      if (last) last.noNewline = true
      continue
    }
    const range = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line)
    if (range) {
      hunk = {
        oldStart: Number(range[1]),
        oldLines: range[2] === undefined ? 1 : Number(range[2]),
        newStart: Number(range[3]),
        newLines: range[4] === undefined ? 1 : Number(range[4]),
        lines: [],
      }
      if (range[5]) hunk.section = range[5]
      oldNo = hunk.oldStart
      newNo = hunk.newStart
      file.hunks.push(hunk)
      continue
    }
    // File header lines, before the first hunk.
    if (line.startsWith('new file mode')) file.status = 'added'
    else if (line.startsWith('deleted file mode')) file.status = 'deleted'
    else if (line.startsWith('rename from ')) {
      file.status = 'renamed'
      file.oldPath = unquote(line.slice('rename from '.length))
      renamed = true
    } else if (line.startsWith('rename to ')) file.path = unquote(line.slice('rename to '.length))
    else if (line.startsWith('copy from ')) {
      file.status = 'copied'
      file.oldPath = unquote(line.slice('copy from '.length))
      renamed = true
    } else if (line.startsWith('copy to ')) file.path = unquote(line.slice('copy to '.length))
    else if (line.startsWith('Binary files ') || line === 'GIT binary patch') file.binary = true
    else if (line.startsWith('--- ')) {
      const path = headerPath(line.slice(4))
      if (path && !renamed) file.oldPath = path
      if (!path) file.status = 'added'
    } else if (line.startsWith('+++ ')) {
      const path = headerPath(line.slice(4))
      if (path) file.path = path
      else file.status = 'deleted'
    }
  }

  for (const f of files) {
    if (f.status === 'deleted' && f.oldPath && !f.path) f.path = f.oldPath
    if (f.oldPath === f.path || f.status === 'added' || f.status === 'deleted') delete f.oldPath
    if (f.oldPath && f.status === 'modified') f.status = 'renamed'
  }
  return files
}

/** A path from a ---/+++ header without its a/ or b/ prefix; undefined for /dev/null. */
function headerPath(raw: string): string | undefined {
  const path = unquote(raw.replace(/\t.*$/, ''))
  if (path === '/dev/null') return undefined
  return path.replace(/^[ab]\//, '')
}

/**
 * The two paths of a "diff --git a/x b/y" line. Unquoted paths may contain
 * spaces, so when both are plain the line is split where the halves match.
 */
function splitGitPaths(rest: string): [string, string] | undefined {
  if (rest.startsWith('"')) {
    const first = readQuoted(rest)
    if (!first) return undefined
    const second = rest.slice(first.length + 1)
    return [strip(unquote(first)), strip(unquote(second))]
  }
  const quotedSecond = rest.indexOf(' "')
  if (quotedSecond !== -1) return [strip(rest.slice(0, quotedSecond)), strip(unquote(rest.slice(quotedSecond + 1)))]
  // "a/<p> b/<p>" for the common unrenamed case: the halves are equal.
  const half = (rest.length - 1) / 2
  if (Number.isInteger(half) && rest[half] === ' ' && strip(rest.slice(0, half)) === strip(rest.slice(half + 1))) {
    return [strip(rest.slice(0, half)), strip(rest.slice(half + 1))]
  }
  const split = rest.indexOf(' b/')
  return split === -1 ? undefined : [strip(rest.slice(0, split)), strip(rest.slice(split + 1))]
}

const strip = (path: string) => path.replace(/^[ab]\//, '')

function readQuoted(text: string): string | undefined {
  for (let i = 1; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '"') return text.slice(0, i + 1)
  }
  return undefined
}

/** Undoes git's C-style path quoting ("caf\303\251.txt" → "café.txt"). */
export function unquote(path: string): string {
  if (!path.startsWith('"') || !path.endsWith('"')) return path
  const body = path.slice(1, -1)
  const bytes: number[] = []
  const escapes: Record<string, number> = { n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 }
  for (let i = 0; i < body.length; i++) {
    const char = body[i]
    if (char !== '\\') {
      bytes.push(...new TextEncoder().encode(char))
      continue
    }
    const next = body[++i]
    if (/[0-7]/.test(next)) {
      bytes.push(parseInt(body.slice(i, i + 3), 8))
      i += 2
    } else bytes.push(escapes[next] ?? next.charCodeAt(0))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

/** Counts of added and deleted lines in a parsed file. */
export function diffStats(file: Pick<FileDiff, 'hunks'>): { additions: number; deletions: number } {
  let additions = 0
  let deletions = 0
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.kind === 'add') additions++
      else if (line.kind === 'del') deletions++
    }
  }
  return { additions, deletions }
}

export const STATUS_LETTERS: Record<ChangeStatus, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  untracked: 'U',
}
