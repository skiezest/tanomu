import type { AgentRef, ThreadEntry } from '@shared/types'

export type ToolEntry = Extract<ThreadEntry, { kind: 'tool' }>
export type SubagentEntry = Extract<ThreadEntry, { kind: 'subagent' }>
export type PlainEntry = Exclude<ThreadEntry, ToolEntry | SubagentEntry>

/** What the thread renders: entries, runs of tool calls, and subagents with their own tool calls. */
export type ThreadItem =
  | { type: 'entry'; key: string; entry: PlainEntry }
  | { type: 'tools'; key: string; agent: AgentRef; tools: ToolEntry[] }
  | { type: 'subagent'; key: string; entry: SubagentEntry; tools: ToolEntry[] }

/**
 * Shapes the flat thread for reading: tool calls made by a subagent nest under
 * it, and consecutive tool calls by the same agent collapse into one group.
 */
export function buildThread(entries: ThreadEntry[]): ThreadItem[] {
  const subagents = new Set(entries.flatMap((e) => (e.kind === 'subagent' ? [e.agent.id] : [])))
  const ownerOf = (tool: ToolEntry) =>
    subagents.has(tool.agent.id) ? tool.agent.id : tool.agent.parentId && subagents.has(tool.agent.parentId) ? tool.agent.parentId : undefined

  const nested = new Map<string, ToolEntry[]>()
  for (const entry of entries) {
    if (entry.kind !== 'tool') continue
    const owner = ownerOf(entry)
    if (owner) nested.set(owner, [...(nested.get(owner) ?? []), entry])
  }

  const items: ThreadItem[] = []
  for (const entry of entries) {
    if (entry.kind === 'tool') {
      if (ownerOf(entry)) continue
      const last = items.at(-1)
      if (last?.type === 'tools' && last.agent.id === entry.agent.id) last.tools.push(entry)
      else items.push({ type: 'tools', key: entry.id, agent: entry.agent, tools: [entry] })
    } else if (entry.kind === 'subagent') {
      items.push({ type: 'subagent', key: entry.id, entry, tools: nested.get(entry.agent.id) ?? [] })
    } else {
      items.push({ type: 'entry', key: entry.id, entry })
    }
  }
  return items
}

/** Display name for the author of an entry. */
export const authorName = (agent: AgentRef | undefined) => agent?.name ?? 'Tanomu'

export const avatarKind = (agent: AgentRef | undefined): 'agent' | 'subagent' => (agent?.parentId ? 'subagent' : 'agent')
