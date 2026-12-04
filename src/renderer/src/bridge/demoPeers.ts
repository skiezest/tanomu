/**
 * Delegates talking to each other, for the browser build's scripted Delegate: which project's
 * Delegate a message asks to talk to, and what to send it. Heuristic, like intake.ts. Pure.
 */

interface ProjectRef {
  id: string
  key: string
  name: string
}

/** "Ask the Kettle Web Delegate what WEB-14 changed" → Kettle Web, "What WEB-14 changed?". */
export function readPeerAsk(text: string, projects: readonly ProjectRef[], selfId: string): { projectKey: string; message: string } | undefined {
  if (!/\b(?:ask|tell|message|hand|check with)\b/i.test(text) || !/\bdelegates?\b/i.test(text)) return undefined
  // Longest name first, so "Kettle Web" wins over "Kettle".
  const others = projects.filter((p) => p.id !== selfId).sort((a, b) => b.name.length - a.name.length)
  const target = others.find((p) => new RegExp(`(?:^|\\W)(?:${escape(p.name)}|${escape(p.key)})(?:'s|’s)?\\s+delegate\\b`, 'i').test(text))
  if (!target) return undefined
  const rest = text.replace(/^[\s\S]*?\bdelegates?\b[\s:,]*/i, '').trim()
  const body = rest || text.trim()
  const sentence = body[0].toUpperCase() + body.slice(1)
  const message = /^(?:what|how|why|when|where|which|who|is|are|did|does|do|can|could)\b/i.test(body) && !/[?.!]$/.test(sentence) ? `${sentence}?` : sentence
  return { projectKey: target.key, message }
}

/** The first task key a message names: "WEB-14". */
export const taskKeyIn = (text: string): string | undefined => /\b[A-Z][A-Z0-9]{0,4}-\d+\b/.exec(text)?.[0]

/** A short answer about one task from `get_state` focus "task": its line, and its agent's last words. */
export function taskAnswer(state: string): string {
  const lines = state.split('\n')
  const head = (lines[0] ?? '').replace(/^- /, '').replace(/ · /g, ', ')
  const last = lines.filter((line) => /^ {2}- Agent: /.test(line)).at(-1)?.replace(/^ {2}- Agent: /, '')
  return last ? `${head}. Its agent’s last word: “${last}”` : `${head}.`
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
