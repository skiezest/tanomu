/**
 * Claude Code appends bookkeeping to a subagent's tool result: an
 * `agentId: … (for resuming …)` line and a `<usage>…</usage>` block with token,
 * tool-use and duration counts. Neither is part of what the subagent reported.
 */
export function cleanSubagentResult(text: string): string {
  return text
    .replace(/<usage>[\s\S]*?(<\/usage>|$)/g, '')
    .split('\n')
    .filter((line) => !/^\s*agentId:\s*\S+/.test(line))
    .join('\n')
    .trim()
}

/** The first readable line of a markdown result, plain and short enough for a one-line row. */
export function summaryLine(text: string, max = 120): string {
  const line =
    cleanSubagentResult(text)
      .split('\n')
      .map((l) =>
        l
          .replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/, '')
          .replace(/[*_`]+/g, '')
          .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
          .replace(/\s+/g, ' ')
          .trim(),
      )
      .find((l) => l.length > 0 && !/^[-=|:\s]+$/.test(l)) ?? ''
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}
