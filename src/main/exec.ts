import { execFile, type ExecFileException } from 'node:child_process'

export interface RunOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
  /** Also return stderr, for tools that report there and exit 0 (e.g. `codex login status`). */
  withStderr?: boolean
}

/** A failed command, with the tool's own stderr as the message. */
export class CommandError extends Error {
  /** The executable was not found (ENOENT). */
  readonly missing: boolean
  /** What the command printed before failing; some tools report on stdout and exit non-zero. */
  readonly stdout: string

  constructor(command: string, cause: ExecFileException, stderr: string, stdout = '') {
    super(errorLines(stderr) || stderr.trim() || cause.message)
    this.name = 'CommandError'
    this.missing = cause.code === 'ENOENT'
    this.stdout = stdout
    this.cause = cause
    if (this.missing) this.message = `${command} was not found`
  }
}

/** Tools like git mix progress into stderr; the "fatal:"/"error:" lines are the reason. */
function errorLines(stderr: string): string {
  return stderr
    .split('\n')
    .filter((line) => /^(fatal|error): /.test(line))
    .map((line) => line.replace(/^\w+: /, ''))
    .join('\n')
}

/** Runs a command without a shell and resolves with its trimmed stdout. */
export function run(command: string, args: string[], options: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { cwd: options.cwd, env: options.env, timeout: options.timeoutMs, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(new CommandError(command, error, stderr, stdout))
        else resolve(options.withStderr ? `${stdout}\n${stderr}`.trim() : stdout.trim())
      },
    )
  })
}
