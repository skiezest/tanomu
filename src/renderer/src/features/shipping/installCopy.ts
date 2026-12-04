import type { BuildSource, InstallState } from '@shared/release'

/*
 * The words Settings › About and the install toasts use for a build from source. Plain functions
 * so the copy for every state is tested (installCopy.test.ts).
 */

type Running = Extract<InstallState, { kind: 'running' }>

export const shortSha = (sha: string) => sha.slice(0, 7)

/** "/Users/alex/scop" → "~/scop". */
export const tilde = (path: string) => path.replace(/^\/Users\/[^/]+(?=\/|$)/, '~')

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The row with the Install button: what installing would bring in. `fresh` is false when there's nothing new. */
export function pendingCopy(source: BuildSource): { label: string; fresh: boolean } {
  const { branch, head } = source
  if (!source.built) return { label: `Install ${branch} at ${shortSha(head)}`, fresh: true }
  if (source.aheadCount === undefined) return { label: `${branch} is at ${shortSha(head)}`, fresh: true }
  if (source.aheadCount > 0) return { label: `${count(source.aheadCount, 'new commit')} on ${branch}`, fresh: true }
  if (source.dirty) return { label: `Uncommitted changes on ${branch}`, fresh: true }
  return { label: `Up to date with ${branch}`, fresh: false }
}

/** What happens when you press Install, and anything to know first. */
export function pendingHint(source: BuildSource, agents: number): string {
  const parts: string[] = []
  if (!source.built) parts.push('Replaces /Applications/Tanomu.app with a build of this checkout.')
  else if (source.aheadCount === undefined) parts.push('This build’s commit isn’t in the checkout any more.')
  if (source.dirty) parts.push(`Uncommitted changes in ${tilde(source.checkout)} are built too.`)
  const after = agents > 0 ? `once ${count(agents, 'running agent')} ${agents === 1 ? 'finishes' : 'finish'}` : 'when it’s done'
  parts.push(`Checks and builds take a few minutes, then Tanomu restarts ${after}.`)
  return parts.join(' ')
}

/** The step a running install is on, as the row's title. */
export function stepCopy(state: Running, secondsLeft?: number): string {
  switch (state.step) {
    case 'checks':
      return 'Running the typecheck and tests'
    case 'build':
      return 'Building'
    case 'sign':
      return 'Signing the build'
    case 'wait':
      return state.agents ? `Waiting for ${count(state.agents, 'agent')} to finish` : 'Getting ready to restart'
    case 'notice':
      return `Restarting Tanomu in ${Math.max(0, secondsLeft ?? 10)}s`
    case 'quit':
      return 'Quitting Tanomu'
    case 'swap':
      return 'Installing'
    case 'open':
      return 'Opening the new build'
  }
}

/** The line under the step: the tools' own output while building, then what happens next. */
export function stepHint(state: Running): { text: string; output: boolean } | undefined {
  switch (state.step) {
    case 'checks':
    case 'build':
    case 'sign':
      return state.line ? { text: state.line, output: true } : undefined
    case 'wait':
      return state.agents ? { text: 'Or restart now: they pick up again afterwards.', output: false } : undefined
    case 'notice':
      return { text: 'Nothing has been replaced yet. Cancel to keep working.', output: false }
    case 'quit':
    case 'swap':
    case 'open':
      return { text: 'Tanomu reopens on its own in a moment.', output: false }
  }
}

/** Three phases for the progress track: checks, build, restart. */
export function phaseOf(state: Running): 0 | 1 | 2 {
  if (state.step === 'checks') return 0
  if (state.step === 'build' || state.step === 'sign') return 1
  return 2
}

/** The line under "A new build is ready": what it waits for, and that skipping the wait loses nothing. */
export function waitBody(agents: number | undefined): string {
  if (agents === 0) return 'Tanomu restarts in a moment. Agents resume afterwards.'
  const who = agents === undefined ? 'running agents finish' : `${agents} agent${agents === 1 ? ' finishes' : 's finish'}`
  return `Tanomu restarts once ${who}. Agents resume afterwards, so now is fine too.`
}
