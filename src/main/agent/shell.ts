import { homedir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'

/**
 * Reading shell commands the way a shell would, to decide what an agent's command
 * does before anyone is asked about it: which programs it runs, with what words,
 * and which files it writes. Pure.
 */

/** One simple command: its words from the program on, and the files it redirects output into. */
export interface ShellCommand {
  words: string[]
  writes: string[]
}

const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', '!', '{', '}', 'time', 'exec', 'command', 'builtin'])
const SKIPPED = new Set(['for', 'case', 'esac', 'function', 'select', 'in', '[[', ']]'])

/** The programs a shell command runs. */
export function shellPrograms(source: string): string[] {
  return parseShell(source).map((command) => command.words[0])
}

/**
 * The simple commands in a shell line: quotes and escapes are respected (a quoted
 * commit message is one word, whatever lines it has), heredoc bodies are skipped,
 * and commands inside `$(…)`, backticks and `<(…)` count too.
 */
export function parseShell(source: string): ShellCommand[] {
  const commands: ShellCommand[] = []
  let words: string[] = []
  let writes: string[] = []
  let word = ''
  let inWord = false
  /** The word being read is a redirection target: 'write' for `>`, 'read' for `<`. */
  let target: 'write' | 'read' | undefined
  const heredocs: { tag: string; strip: boolean }[] = []

  const endWord = () => {
    if (inWord) {
      if (target === 'write') writes.push(word)
      else if (!target) words.push(word)
      target = undefined
    }
    word = ''
    inWord = false
  }
  const endCommand = () => {
    endWord()
    let i = 0
    while (i < words.length && (KEYWORDS.has(words[i]) || /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/.test(words[i]))) i++
    const first = words[i]
    if (first && !SKIPPED.has(first) && !/^[()]/.test(first)) commands.push({ words: words.slice(i), writes })
    else if (writes.length) commands.push({ words: [':'], writes })
    words = []
    writes = []
  }
  /** Index of the `)` that closes the `(` before `from`. */
  const closing = (from: number) => {
    let depth = 1
    let quote = ''
    for (let j = from; j < source.length; j++) {
      const c = source[j]
      if (quote) {
        if (c === '\\' && quote === '"') j++
        else if (c === quote) quote = ''
      } else if (c === '\\') j++
      else if (c === "'" || c === '"') quote = c
      else if (c === '(') depth++
      else if (c === ')' && --depth === 0) return j
    }
    return source.length
  }

  let i = 0
  while (i < source.length) {
    const c = source[i]
    const next = source[i + 1]
    if (c === '\\') {
      if (next === '\n') i += 2
      else {
        word += next ?? ''
        inWord = true
        i += 2
      }
      continue
    }
    if (c === "'") {
      const end = source.indexOf("'", i + 1)
      word += source.slice(i + 1, end < 0 ? undefined : end)
      inWord = true
      i = end < 0 ? source.length : end + 1
      continue
    }
    if (c === '"') {
      inWord = true
      let j = i + 1
      while (j < source.length && source[j] !== '"') {
        if (source[j] === '\\') {
          word += source[j + 1] ?? ''
          j += 2
        } else if (source[j] === '$' && source[j + 1] === '(') {
          const end = closing(j + 2)
          commands.push(...parseShell(source.slice(j + 2, end)))
          j = end + 1
        } else if (source[j] === '`') {
          const end = source.indexOf('`', j + 1)
          commands.push(...parseShell(source.slice(j + 1, end < 0 ? undefined : end)))
          j = end < 0 ? source.length : end + 1
        } else word += source[j++]
      }
      i = j + 1
      continue
    }
    if ((c === '$' || c === '<' || c === '>') && next === '(') {
      const end = closing(i + 2)
      commands.push(...parseShell(source.slice(i + 2, end)))
      inWord = true
      i = end + 1
      continue
    }
    if (c === '`') {
      const end = source.indexOf('`', i + 1)
      commands.push(...parseShell(source.slice(i + 1, end < 0 ? undefined : end)))
      inWord = true
      i = end < 0 ? source.length : end + 1
      continue
    }
    if (c === '#' && !inWord) {
      while (i < source.length && source[i] !== '\n') i++
      continue
    }
    if (c === '<' && next === '<' && source[i + 2] !== '<') {
      // Heredoc: note its tag; the body starts on the next line.
      endWord()
      let j = i + 2
      const strip = source[j] === '-'
      if (strip) j++
      while (source[j] === ' ' || source[j] === '\t') j++
      let tag = ''
      while (j < source.length && !/[\s;&|<>()]/.test(source[j])) {
        if (source[j] !== "'" && source[j] !== '"' && source[j] !== '\\') tag += source[j]
        j++
      }
      if (tag) heredocs.push({ tag, strip })
      i = j
      continue
    }
    if (c === '<' || c === '>') {
      // A redirection: its target is a file, not a program or an argument.
      const fd = /^\d+$/.test(word) && inWord ? word : ''
      if (fd) {
        word = ''
        inWord = false
      }
      endWord()
      let j = i + 1
      if (source[j] === '>' || source[j] === '&' || source[j] === '|' || (c === '<' && source[j] === '<')) j++
      i = j
      while (source[i] === ' ' || source[i] === '\t') i++
      // `2>&1`: a file descriptor, not a file.
      if (/[\d-]/.test(source[i] ?? '') && source[i - 1] === '&') {
        while (/[\d-]/.test(source[i] ?? '')) i++
        continue
      }
      target = c === '>' ? 'write' : 'read'
      continue
    }
    if (c === '\n') {
      endCommand()
      i++
      for (const { tag, strip } of heredocs.splice(0)) {
        while (i < source.length) {
          const eol = source.indexOf('\n', i)
          const line = source.slice(i, eol < 0 ? undefined : eol)
          i = eol < 0 ? source.length : eol + 1
          if ((strip ? line.replace(/^\t+/, '') : line) === tag) break
        }
      }
      continue
    }
    if (c === ';' || c === '|' || c === '(' || c === ')') {
      endCommand()
      i += c === '|' && next === '|' ? 2 : c === ';' && next === ';' ? 2 : 1
      continue
    }
    if (c === '&') {
      if (next === '>') {
        endWord()
        i += source[i + 2] === '>' ? 3 : 2
        while (source[i] === ' ' || source[i] === '\t') i++
        target = 'write'
        continue
      }
      endCommand()
      i += next === '&' ? 2 : 1
      continue
    }
    if (c === ' ' || c === '\t') {
      endWord()
      i++
      continue
    }
    word += c
    inWord = true
    i++
  }
  endCommand()
  return commands
}

/* ───────── What a command does ───────── */

/**
 * Programs that run whatever they're given. "Always allow `python3`" would allow
 * anything, so a standing rule for a command using one covers that exact command only.
 */
export const INTERPRETERS = new Set([
  'sh', 'bash', 'zsh', 'fish', 'dash', 'python', 'python3', 'node', 'ruby', 'perl', 'php', 'deno', 'bun', 'osascript',
  'eval', 'exec', 'source', '.', 'xargs', 'env', 'sudo', 'doas', 'su', 'nohup', 'timeout', 'nice', 'time', 'command', 'npx', 'bunx', 'awk', 'parallel', 'watch',
])

/** Programs that only read and print. */
const READ_ONLY = new Set([
  'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'pwd', 'echo', 'printf', 'which', 'whereis', 'type', 'file', 'stat',
  'du', 'tree', 'basename', 'dirname', 'realpath', 'readlink', 'whoami', 'uname', 'sort', 'uniq', 'cut', 'tr', 'diff', 'cmp', 'jq',
  'true', 'false', 'test', '[', ':', 'nl', 'column', 'md5', 'shasum', 'sw_vers',
])

/** Options that make a reader write a file or run another program (`rg --pre`, `sort -o`, `git grep -O`). */
const RUNS_OR_WRITES: Record<string, RegExp> = {
  rg: /^--pre(=|$)/,
  sort: /^(-o|--output)/,
  tree: /^-o$/,
  file: /^-C$/,
  git: /^(--output|--ext-diff|-O|--open-files-in-pager)/,
}

const READ_ONLY_GIT = new Set(['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files', 'blame', 'describe', 'shortlog', 'grep', 'merge-base', 'cat-file', 'ls-tree', 'reflog', 'whatchanged'])
const READ_ONLY_GH = new Map([
  ['pr', new Set(['view', 'list', 'status', 'checks', 'diff'])],
  ['issue', new Set(['view', 'list', 'status'])],
  ['run', new Set(['view', 'list'])],
  ['repo', new Set(['view'])],
])

/** The subcommand of `git`, skipping options that come before it (`git -C dir status`). */
function gitSubcommand(words: string[]): { name?: string; rest: string[] } {
  let i = 1
  while (i < words.length && words[i].startsWith('-')) i += words[i] === '-C' || words[i] === '-c' ? 2 : 1
  return { name: words[i], rest: words.slice(i + 1) }
}

/** Whether one command only reads: no writes, and nothing that runs other code. */
function readsOnly({ words, writes }: ShellCommand): boolean {
  if (writes.some((file) => file !== '/dev/null')) return false
  const program = basename(words[0])
  if (RUNS_OR_WRITES[program] && words.some((w) => RUNS_OR_WRITES[program].test(w))) return false
  // `uniq in out` writes its second file.
  if (program === 'uniq' && words.slice(1).filter((w) => !w.startsWith('-')).length > 1) return false
  if (program === 'find') return !words.some((w) => /^-(exec|execdir|ok|okdir|delete|fprint|fprintf|fls)$/.test(w))
  if (program === 'sed') return !words.some((w) => /^(-i|--in-place)/.test(w) || /^-[a-zA-Z]*i/.test(w))
  if (program === 'git') {
    const { name, rest } = gitSubcommand(words)
    if (name === 'branch') return rest.every((w) => /^(-a|-r|-v|-vv|--all|--list|--show-current|--remotes|--contains|--merged|--no-merged)$/.test(w))
    if (name === 'remote') return rest.every((w) => w === '-v' || w === 'show' || w === 'get-url' || !w.startsWith('-'))
    if (name === 'stash') return rest[0] === 'list' || rest[0] === 'show'
    if (name === 'worktree') return rest[0] === 'list'
    if (name === 'config') return rest.some((w) => w === '--get' || w === '--list' || w === '-l' || w === '--get-all')
    return !!name && READ_ONLY_GIT.has(name)
  }
  if (program === 'gh') return !!READ_ONLY_GH.get(words[1])?.has(words[2])
  if (program === 'xcrun') return words[1] === 'simctl' && words[2] === 'list'
  return READ_ONLY.has(program)
}

/** A word that names a path outside the task's folder (`/etc/hosts`, `~/.ssh`, `../other`). */
function pathOutside(word: string, cwd: string): boolean {
  if (word === '/dev/null' || word.startsWith('-')) return false
  if (!(word.startsWith('/') || word.startsWith('~') || word.startsWith('..'))) return false
  const absolute = word.startsWith('~') ? join(homedir(), word.slice(1)) : resolve(cwd, word)
  return !inside(absolute, cwd)
}

export function inside(path: string, folder: string): boolean {
  const rel = relative(folder, path)
  return !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * Whether a whole command line only reads inside the task's folder, so Scop can let
 * it through without asking: every command is a known reader, nothing is written,
 * and no argument points outside the folder.
 */
export function isReadOnly(source: string, cwd: string): boolean {
  const commands = parseShell(source)
  return commands.length > 0 && commands.every((command) => readsOnly(command) && !command.words.some((word, i) => i > 0 && pathOutside(word, cwd)))
}

const PROTECTED_BRANCHES = /^(main|master|staging|production|release\/.+)$/

/** Why one command is risky: it destroys work, reaches outside the project, or can't be taken back. */
function commandRisk({ words, writes }: ShellCommand, cwd: string): string | undefined {
  const program = basename(words[0])
  const args = words.slice(1)
  const flags = args.filter((w) => w.startsWith('-'))
  const hasFlag = (short: string, ...long: string[]) => flags.some((f) => long.includes(f) || (/^-[a-zA-Z]+$/.test(f) && f.includes(short)))
  const outside = args.some((w) => pathOutside(w, cwd))

  if (program === 'sudo' || program === 'doas' || program === 'su') return 'Runs as an administrator'
  if (writes.some((file) => pathOutside(file, cwd) && !file.startsWith('/tmp/'))) return 'Writes a file outside the task’s folder'
  if (program === 'rm' || program === 'rmdir' || program === 'trash') {
    if (outside) return 'Deletes files outside the task’s folder'
    if (hasFlag('r', '--recursive') || hasFlag('R')) return 'Deletes folders'
  }
  if ((program === 'mv' || program === 'cp' || program === 'ln') && outside) return 'Changes files outside the task’s folder'
  if ((program === 'chmod' || program === 'chown') && (outside || hasFlag('R'))) return 'Changes permissions on files'
  if (['dd', 'mkfs', 'diskutil', 'launchctl', 'security', 'crontab', 'killall', 'pkill', 'shutdown', 'reboot', 'csrutil', 'spctl', 'tccutil', 'networksetup', 'pmset', 'scutil'].includes(program))
    return 'Changes the Mac itself'
  if (program === 'defaults' && (args[0] === 'write' || args[0] === 'delete')) return 'Changes a Mac setting'
  if (program === 'git') {
    const { name, rest } = gitSubcommand(words)
    if (name === 'push') {
      if (rest.some((w) => w === '--force' || w === '-f' || w === '--mirror' || w === '--delete' || w === '-d' || (/^-[a-zA-Z]+$/.test(w) && w.includes('f')))) return 'Force-pushes or deletes on the remote'
      const branch = rest.filter((w) => !w.startsWith('-')).slice(1).map((ref) => ref.replace(/^\+/, '').split(':').at(-1)!)
      if (rest.some((w) => w.startsWith(':'))) return 'Deletes a branch on the remote'
      const protectedRef = branch.find((ref) => PROTECTED_BRANCHES.test(ref.replace(/^refs\/heads\//, '')))
      if (protectedRef) return `Pushes to ${protectedRef}`
    }
    if (name === 'reset' && rest.includes('--hard')) return 'Throws away uncommitted changes'
    if (name === 'clean' && rest.some((w) => /^-[a-zA-Z]*f/.test(w) || w === '--force')) return 'Deletes untracked files'
    if ((name === 'checkout' || name === 'restore') && (rest.includes('--') || rest.includes('.')) && !rest.includes('--staged')) return 'Throws away uncommitted changes'
    if (name === 'branch' && rest.some((w) => w === '-D' || (w === '--delete' && rest.includes('--force')))) return 'Deletes a branch that may not be merged'
    if (name === 'stash' && (rest[0] === 'drop' || rest[0] === 'clear')) return 'Drops stashed work'
    if (name === 'worktree' && rest[0] === 'remove' && rest.some((w) => w === '--force' || w === '-f')) return 'Removes a worktree with its changes'
    if (name === 'filter-branch' || name === 'filter-repo') return 'Rewrites the repository’s history'
  }
  if (program === 'gh') {
    if (args[0] === 'pr' && (args[1] === 'merge' || args[1] === 'close')) return args[1] === 'merge' ? 'Merges a pull request' : 'Closes a pull request'
    if (args[0] === 'repo' && ['delete', 'archive', 'rename', 'edit'].includes(args[1])) return 'Changes the GitHub repository'
    if (args[0] === 'release' && ['create', 'delete', 'upload', 'edit'].includes(args[1])) return 'Publishes or changes a release'
    if (args[0] === 'secret' || args[0] === 'auth' || args[0] === 'ssh-key' || args[0] === 'gpg-key') return 'Changes GitHub credentials or secrets'
    if (args[0] === 'api' && args.some((w, i) => (w === '-X' || w === '--method') && /^(DELETE|PUT|PATCH)$/i.test(args[i + 1] ?? ''))) return 'Changes data on GitHub'
  }
  if (['npm', 'pnpm', 'yarn', 'bun', 'cargo', 'gem', 'twine', 'pod'].includes(program) && (args[0] === 'publish' || args[0] === 'trunk' || (program === 'twine' && args[0] === 'upload')))
    return 'Publishes a package'
  if (program === 'xcrun' && args[0] === 'altool') return 'Uploads to App Store Connect'
  if (program === 'fastlane') return 'Runs a release lane'
  return undefined
}

const DOWNLOADERS = new Set(['curl', 'wget'])
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'python', 'python3', 'node', 'ruby', 'perl'])

/** Why a command line is risky, if it is. */
export function shellRisk(source: string, cwd: string): string | undefined {
  const commands = parseShell(source)
  const programs = commands.map((c) => basename(c.words[0]))
  if (programs.some((p) => DOWNLOADERS.has(p)) && programs.some((p) => SHELLS.has(p))) return 'Runs a script downloaded from the internet'
  for (const command of commands) {
    const risk = commandRisk(command, cwd)
    if (risk) return risk
  }
  return undefined
}
