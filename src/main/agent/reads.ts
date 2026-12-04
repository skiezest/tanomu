import { posix } from 'node:path'

/**
 * Which files an agent opened, read off its tool calls: Claude Code's Read, Grep,
 * Glob and Skill tools, and shell commands (Codex runs everything as commands).
 * Conservative on purpose: a path counts only when the call clearly reads that
 * file. Searching a folder, globs and anything with shell expansion are skipped.
 */

/** Paths a Claude Code tool call reads. Relative paths are resolved against `cwd`. */
export function readsOfToolUse(name: string, input: Record<string, unknown>, cwd?: string): string[] {
  switch (name) {
    case 'Read':
    case 'NotebookRead':
      return absolute([str(input.file_path) ?? str(input.notebook_path)], cwd)
    case 'Grep':
    case 'Glob':
      // A search counts when it targets one file; a folder or a pattern is not a read.
      return absolute([looksLikeFile(str(input.path)) ? str(input.path) : undefined], cwd)
    case 'Skill': {
      const skill = str(input.skill) ?? str(input.name)
      return skill ? [`skill:${skill}`] : []
    }
    case 'Bash':
      return readsOfCommand(str(input.command) ?? '', cwd)
    default:
      return []
  }
}

/** Commands that print files given as arguments, with the flags that take a value. */
const PRINTERS: Record<string, { valueFlags: string[] }> = {
  cat: { valueFlags: [] },
  bat: { valueFlags: ['-l', '--language', '-r', '--line-range', '--style', '--theme'] },
  head: { valueFlags: ['-n', '-c'] },
  tail: { valueFlags: ['-n', '-c'] },
  less: { valueFlags: [] },
  more: { valueFlags: [] },
  nl: { valueFlags: ['-b', '-w', '-s', '-v', '-i'] },
}

/** Searchers: the first operand is the pattern (unless given with -e/-f), the rest are paths. */
const SEARCHERS: Record<string, { valueFlags: string[]; patternFlags: string[] }> = {
  grep: { valueFlags: ['-A', '-B', '-C', '-m', '--max-count', '--include', '--exclude', '-d', '-D'], patternFlags: ['-e', '-f', '--regexp', '--file'] },
  rg: {
    valueFlags: ['-A', '-B', '-C', '-m', '--max-count', '-g', '--glob', '-t', '--type', '-T', '--type-not', '-M', '--max-columns', '--max-depth', '-j', '--threads', '--sort', '-r', '--replace'],
    patternFlags: ['-e', '-f', '--regexp', '--file'],
  },
}

/**
 * Files a shell command reads: `cat a b`, `sed -n '1,80p' f`, `head -n 20 f`,
 * `rg pattern f.ts`, `nl -ba f`, across `&&`, `;` and `|` segments. Unwrap
 * `bash -lc '…'` before calling.
 */
export function readsOfCommand(command: string, cwd?: string): string[] {
  const paths: string[] = []
  for (const segment of segments(command)) {
    const words = tokenize(segment)
    if (!words) continue // Unbalanced quotes or shell expansion: not sure what it reads.
    while (words.length && /^\w+=/.test(words[0])) words.shift() // FOO=bar cmd …
    const [program, ...args] = words
    const name = program ? posix.basename(program) : ''
    const operands = cutRedirects(args)
    if (PRINTERS[name]) paths.push(...fileOperands(operands, PRINTERS[name].valueFlags))
    else if (name === 'sed') paths.push(...sedFiles(operands))
    else if (SEARCHERS[name]) paths.push(...searchFiles(operands, SEARCHERS[name]))
  }
  return absolute(paths, cwd)
}

/* ───────── Commands ───────── */

function sedFiles(args: string[]): string[] {
  // Only sed -n (print) counts: anything else may be an edit, and -i certainly is.
  const flags = args.filter((a) => a.startsWith('-'))
  if (!flags.some((f) => /^-[a-zA-Z]*n[a-zA-Z]*$/.test(f)) || flags.some((f) => f.startsWith('-i') || f === '--in-place' || /^-[a-zA-Z]*i/.test(f))) return []
  const rest: string[] = []
  let script = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '-e' || arg === '--expression') {
      script = true
      i++
    } else if (!arg.startsWith('-')) rest.push(arg)
  }
  return (script ? rest : rest.slice(1)).filter(isPlainPath)
}

function searchFiles(args: string[], spec: { valueFlags: string[]; patternFlags: string[] }): string[] {
  const operands: string[] = []
  let pattern = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (spec.patternFlags.includes(arg)) {
      pattern = true
      i++
    } else if (spec.valueFlags.includes(arg)) i++
    else if (arg === '--') {
      operands.push(...args.slice(i + 1))
      break
    } else if (!arg.startsWith('-')) operands.push(arg)
  }
  // Searching a folder isn't reading it; only file-looking operands count.
  return (pattern ? operands : operands.slice(1)).filter((p) => isPlainPath(p) && looksLikeFile(p))
}

function fileOperands(args: string[], valueFlags: string[]): string[] {
  const files: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (valueFlags.includes(arg)) i++
    else if (arg === '-' || arg.startsWith('-') || /^\+\d+$/.test(arg)) continue
    else files.push(arg)
  }
  return files.filter(isPlainPath)
}

/** Drops redirections (`> out`, `2>/dev/null`, `< in`) and everything after a here-doc. */
function cutRedirects(args: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg.startsWith('<<')) break
    if (/^\d*[<>]{1,2}&?$/.test(arg)) {
      i++
      continue
    }
    if (/^\d*[<>]/.test(arg)) continue
    out.push(arg)
  }
  return out
}

/* ───────── Shell words ───────── */

/** Splits on `&&`, `||`, `;`, `|` and newlines outside quotes. */
function segments(command: string): string[] {
  const parts: string[] = []
  let current = ''
  let quote: string | undefined
  for (let i = 0; i < command.length; i++) {
    const c = command[i]
    if (quote) {
      if (c === quote) quote = undefined
      else if (c === '\\' && quote === '"') current += c + (command[++i] ?? '')
      if (c !== '\\' || quote !== '"') current += c
      continue
    }
    if (c === "'" || c === '"') quote = c
    if (c === ';' || c === '\n' || c === '|' || (c === '&' && command[i + 1] === '&')) {
      parts.push(current)
      current = ''
      if ((c === '|' || c === '&') && command[i + 1] === c) i++
      continue
    }
    current += c
  }
  parts.push(current)
  return parts.map((p) => p.trim()).filter(Boolean)
}

/** Shell words with quotes removed, or undefined when the segment uses expansion ($, `, globs) or subshells. */
function tokenize(segment: string): string[] | undefined {
  const words: string[] = []
  let word = ''
  let inWord = false
  let quote: string | undefined
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i]
    if (quote) {
      if (c === quote) quote = undefined
      else if (quote === '"' && (c === '$' || c === '`')) return undefined
      else if (quote === '"' && c === '\\') word += segment[++i] ?? ''
      else word += c
      continue
    }
    if (c === "'" || c === '"') {
      quote = c
      inWord = true
    } else if (c === '\\') {
      word += segment[++i] ?? ''
      inWord = true
    } else if (/\s/.test(c)) {
      if (inWord) words.push(word)
      word = ''
      inWord = false
    } else if ('$`(){}'.includes(c)) return undefined
    else {
      word += c
      inWord = true
    }
  }
  if (quote) return undefined
  if (inWord) words.push(word)
  return words
}

/* ───────── Paths ───────── */

/** A literal path: no globs, no home or variable expansion, not a device. */
function isPlainPath(path: string): boolean {
  return !!path && !/[*?[\]~$]/.test(path) && !path.startsWith('/dev/') && !path.startsWith('-')
}

/** Ends in a name with an extension (or a dotfile like .env): a file, not a folder. */
function looksLikeFile(path: string | undefined): path is string {
  if (!path || !isPlainPath(path) || path.endsWith('/')) return false
  const name = posix.basename(path)
  return /\.[\w-]+$/.test(name) && name !== '.' && name !== '..'
}

function absolute(paths: (string | undefined)[], cwd?: string): string[] {
  const out: string[] = []
  for (const path of paths) {
    if (!path) continue
    const resolved = posix.isAbsolute(path) ? posix.normalize(path) : cwd ? posix.join(cwd, path) : undefined
    if (resolved && !out.includes(resolved)) out.push(resolved)
  }
  return out
}

const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

/** Remembers what a run already reported, so each file is reported once per run. */
export class ReadLog {
  private readonly seen = new Set<string>()

  /** The paths not seen before in this run. */
  fresh(paths: readonly string[]): string[] {
    const fresh = paths.filter((path) => !this.seen.has(path))
    fresh.forEach((path) => this.seen.add(path))
    return fresh
  }
}
