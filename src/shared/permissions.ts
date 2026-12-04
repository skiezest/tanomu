import type { PermissionAnswer } from './bridge'
import type { ID, PermissionOption, PermissionRequest } from './types'

/**
 * Standing permission rules: what "Always allow" covers, per project. Kept by main
 * (userData/permission-rules.json), listed and removed in Settings › Project. Keys:
 * - `bash:<program>`: shell commands made only of allowed programs;
 * - `edits`: file edits inside the task's own folder;
 * - `tool:<name>`: a tool such as WebFetch;
 * - `exact:<command>`: one command, word for word (for interpreters like `python3`);
 * - `mac:<app>`: driving that Mac app's windows (scop_mac_open).
 */
export type PermissionRules = Record<ID, string[]>

/** A rule in words, for Settings and the question. */
export function ruleLabel(key: string): string {
  if (key === 'edits') return 'File edits in the task’s folder'
  if (key.startsWith('bash:')) return `\`${key.slice('bash:'.length)}\` commands`
  if (key.startsWith('exact:')) return `\`${clip(key.slice('exact:'.length), 80)}\``
  if (key.startsWith('tool:')) return key.slice('tool:'.length)
  if (key.startsWith('mac:')) return `${key.slice('mac:'.length)} windows`
  return key
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

/** The answers a request offers when it carries none (requests saved by older builds). */
export const DEFAULT_OPTIONS: PermissionOption[] = [
  { label: 'Allow', decision: 'allow' },
  { label: 'Always allow', decision: 'always' },
  { label: 'Deny', decision: 'deny' },
]

const optionsOf = (request?: Pick<PermissionRequest, 'options'>) => request?.options?.length ? request.options : DEFAULT_OPTIONS

const YES = /^(y|yes|yep|yeah|ok|okay|sure|allow|allow it|allow once|approve|approved|go|go ahead|do it|run it|proceed|fine|lgtm|👍)[.! ]*$/i
const ALWAYS = /^always\b/i
const NO = /^(n|no|nope|deny|denied|don'?t|stop|reject)[.! ]*$/i

/**
 * What the user meant, from a number, an option's label or their own words. Anything
 * that isn't a clear yes is a no that carries their words, so the agent can read them.
 * "Always" on a request that doesn't offer it (a risky one) is a single yes.
 */
export function permissionAnswer(text: string, request?: Pick<PermissionRequest, 'options'>): PermissionAnswer {
  const answer = text.trim()
  const options = optionsOf(request)
  const byNumber = /^[1-9]$/.test(answer) ? options[Number(answer) - 1] : undefined
  const byLabel = options.find((option) => option.label.toLowerCase() === answer.toLowerCase())
  const picked = byNumber ?? byLabel
  if (picked) return { decision: picked.decision }
  if (ALWAYS.test(answer)) return { decision: options.some((o) => o.decision === 'always') ? 'always' : 'allow' }
  if (YES.test(answer)) return { decision: 'allow' }
  if (NO.test(answer)) return { decision: 'deny' }
  return { decision: 'deny', message: answer }
}

/** The option a decision picks, for the line the thread shows ("Allow", "Always allow `git` in SCP"). */
export function optionFor(request: Pick<PermissionRequest, 'options'> | undefined, decision: PermissionAnswer['decision']): PermissionOption | undefined {
  return optionsOf(request).find((option) => option.decision === decision)
}
