import { memo } from 'react'
import type { DiffHunk, DiffLine } from '@shared/review'
import { highlightLine, languageOf, type HighlightState, type Token } from './highlight'
import { markSpan, type Span } from './wordDiff'

/**
 * A diff line's code, highlighted. Tokens are computed once per hunk, in order,
 * with the old and new sides tracked separately so a block comment opened on
 * one side doesn't leak into the other.
 */

const cache = new WeakMap<DiffHunk, Map<DiffLine, Token[]>>()

export function hunkTokens(hunk: DiffHunk, path: string): Map<DiffLine, Token[]> {
  const cached = cache.get(hunk)
  if (cached) return cached
  const family = languageOf(path)
  const oldState: HighlightState = {}
  const newState: HighlightState = {}
  const tokens = new Map<DiffLine, Token[]>()
  for (const line of hunk.lines) {
    if (line.kind === 'context') {
      const result = highlightLine(line.text, family, newState)
      oldState.open = newState.open
      tokens.set(line, result)
    } else tokens.set(line, highlightLine(line.text, family, line.kind === 'add' ? newState : oldState))
  }
  cache.set(hunk, tokens)
  return tokens
}

/** `span` is the edited part of a changed line (wordDiff.ts), drawn as a mark. */
export const DiffCode = memo(function DiffCode({ tokens, text, span }: { tokens?: Token[]; text: string; span?: Span }) {
  if (!text) return <code className="diff-code">{'​'}</code>
  return (
    <code className="diff-code">
      {markSpan(tokens ?? [{ kind: 'plain', text }], span).map((token, i) => {
        if (token.kind === 'plain' && !token.changed) return token.text
        const className = [token.kind !== 'plain' && `diff-tok diff-tok--${token.kind}`, token.changed && 'diff-word'].filter(Boolean).join(' ')
        return (
          <span key={i} className={className}>
            {token.text}
          </span>
        )
      })}
    </code>
  )
})
