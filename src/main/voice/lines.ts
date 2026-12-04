/** What the native dictation helper (src/native/scop-dictate.swift) writes, one JSON object per line. */
export type HelperMessage =
  | { type: 'ready' }
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'error'; message: string }
  | { type: 'level'; level: number }

/** Parses one stdout line of the helper. Blank, malformed or unknown lines give undefined. */
export function parseHelperLine(line: string): HelperMessage | undefined {
  const trimmed = line.trim()
  if (!trimmed.startsWith('{')) return undefined
  let value: unknown
  try {
    value = JSON.parse(trimmed)
  } catch {
    return undefined
  }
  if (typeof value !== 'object' || value === null) return undefined
  const { type, text, message, value: level } = value as Record<string, unknown>
  switch (type) {
    case 'ready':
      return { type }
    case 'partial':
    case 'final':
      return typeof text === 'string' ? { type, text } : undefined
    case 'level': {
      const parsed = Number(level)
      return Number.isFinite(parsed) ? { type, level: Math.min(1, Math.max(0, parsed)) } : undefined
    }
    case 'error':
      return { type, message: typeof message === 'string' && message.trim() ? message.trim() : 'Dictation stopped unexpectedly.' }
    default:
      return undefined
  }
}
