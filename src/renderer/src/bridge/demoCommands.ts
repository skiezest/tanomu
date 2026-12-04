import type { DelegateToolCall } from '@shared/bridge'
import { PICK_FOLDER } from '@shared/delegate-tools'

/**
 * Commands for the in-browser Delegate: "switch to light mode", "set the folder
 * for Mobile app to ~/code/app", "stop everything on the paywall". Reads a
 * message clause by clause with plain patterns, the way intake.ts reads tasks,
 * and turns each clause into the tool call the real Delegate would make. Pure.
 */

/** A step the demo takes: a tool call, or "stop the running tasks matching these words". */
export type DemoStep = { call: DelegateToolCall } | { stopMatching: string }

const THEME = /\b(?:switch|change|go|turn|set|use|make it)\b.*?\b(light|dark|system)\b(?:\s+(?:mode|theme|appearance))?$/i
const PROVIDER = /\b(?:switch|use|run)\b.*?\b(codex|claude(?: code)?)$/i
const FOLDER = /\bfolder (?:for|of) (?:the )?(.+?)(?: project)?(?: to (\S+))?$/i
const STOP = /\bstop (?:everything|all(?: agents)?|the agents?)(?: (?:on|for|about) (?:the )?(.+))?$/i
const BLOCKED = /\bwhat(?:'s|’s| is)? (?:blocked|waiting|stuck)\b|\bwhat needs me\b|\bwhat(?:'s|’s| is) waiting on me\b/i
const DELETE_PROJECT = /\bdelete (?:the )?(?:project (.+)|(.+?) project)$/i
const NEW_PROJECT = /\b(?:create|add|make) (?:a )?(?:new )?project (?:called |named )?(.+)$/i
const GUIDE = /\b(hide|show)\b.*\bguide\b/i
const SETTINGS = /\b(?:open|show)(?: the)? settings\b/i

/** The steps a message asks for, or undefined when it isn't a command. */
export function readCommands(text: string): DemoStep[] | undefined {
  const clauses = text
    .split(/\s*(?:[.;]\s+|,\s*|\s+and\s+(?=(?:switch|set|stop|delete|create|add|hide|show|open|use|turn|change|make)\b))/i)
    .map((clause) => clause.trim().replace(/[.!?]+$/, ''))
    .filter(Boolean)
  const steps = clauses.map(readClause)
  return steps.length && steps.every(Boolean) ? (steps as DemoStep[]) : undefined
}

function readClause(clause: string): DemoStep | undefined {
  let match: RegExpExecArray | null
  if ((match = FOLDER.exec(clause))) {
    return { call: { tool: 'manage_project', args: { action: 'update', projectKey: match[1].trim(), folder: match[2] ?? PICK_FOLDER } } }
  }
  if ((match = STOP.exec(clause))) return { stopMatching: match[1]?.trim() ?? '' }
  if (BLOCKED.test(clause)) return { call: { tool: 'get_state', args: { focus: 'inbox' } } }
  if ((match = DELETE_PROJECT.exec(clause))) return { call: { tool: 'manage_project', args: { action: 'delete', projectKey: (match[1] ?? match[2]).trim() } } }
  if ((match = NEW_PROJECT.exec(clause))) return { call: { tool: 'manage_project', args: { action: 'create', name: match[1].trim() } } }
  if ((match = GUIDE.exec(clause))) return { call: { tool: 'update_settings', args: { guide: match[1].toLowerCase() === 'hide' ? 'hide' : 'show' } } }
  if (SETTINGS.test(clause)) return { call: { tool: 'show', args: { view: 'settings' } } }
  if ((match = PROVIDER.exec(clause))) return { call: { tool: 'update_settings', args: { provider: /codex/i.test(match[1]) ? 'codex' : 'claude' } } }
  if ((match = THEME.exec(clause))) return { call: { tool: 'update_settings', args: { theme: match[1].toLowerCase() as 'light' | 'dark' | 'system' } } }
  return undefined
}

/** Task keys of running agents in a board listing ("- SCP-3 "…" · Working · agent running: …"). */
export function runningKeys(listing: string): string[] {
  return listing
    .split('\n')
    .filter((line) => / · agent (?:running|queued|waiting)/.test(line))
    .flatMap((line) => /^- ([A-Z][A-Z0-9]*-\d+)/.exec(line)?.[1] ?? [])
}
