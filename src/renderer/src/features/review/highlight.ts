/**
 * A small, forgiving highlighter for diff lines, coloured by the --syntax-*
 * tokens. It only knows comments, strings, numbers, keywords, type-like names
 * and calls, which is what reading a diff needs, and works line by line so a
 * diff's fragments never confuse it. Pure.
 */

export type TokenKind = 'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'type' | 'call'
export interface Token {
  kind: TokenKind
  text: string
}

type Family = 'c' | 'hash' | 'css' | 'plain'

const KEYWORDS = new Set(
  (
    'abstract actor any as async await break case catch class const continue default defer delete do else enum export extends extension ' +
    'false fileprivate final finally for fun func function get go guard if implements import in init inout instanceof interface internal ' +
    'is let match mut namespace new nil null object open operator override package private protocol pub public readonly return self Self ' +
    'set some static struct super switch this throw throws true try type typeof undefined use val var void weak when where while with yield ' +
    'def elif except from lambda None True False pass raise not and or end module require then unless until begin rescue fn impl trait crate ' +
    'mod ref loop move dyn unsafe export declare keyof infer satisfies of lazy mutating nonisolated private(set) sealed data suspend companion'
  ).split(' '),
)

export function languageOf(path: string): Family {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  if (/^(ts|tsx|js|jsx|mjs|cjs|swift|kt|kts|java|go|rs|c|cc|cpp|h|hpp|m|mm|cs|dart|scala|php|json|groovy|gradle)$/.test(ext)) return 'c'
  if (/^(py|rb|sh|bash|zsh|yml|yaml|toml|rake|gemspec|dockerfile)$/.test(ext) || /(^|\/)(Podfile|Gemfile|Fastfile|Dockerfile|Makefile)$/.test(path)) return 'hash'
  if (/^(css|scss|less)$/.test(ext)) return 'css'
  return 'plain'
}

/** Carries an unfinished block comment or multi-line string from one line to the next. */
export interface HighlightState {
  open?: '*/' | '"""' | "'''"
}

export function highlightLine(text: string, family: Family, state: HighlightState = {}): Token[] {
  if (family === 'plain') return [{ kind: 'plain', text }]
  const tokens: Token[] = []
  const push = (kind: TokenKind, value: string) => {
    if (!value) return
    const last = tokens[tokens.length - 1]
    if (last && last.kind === kind) last.text += value
    else tokens.push({ kind, text: value })
  }
  let i = 0
  if (state.open) {
    const end = text.indexOf(state.open)
    const kind = state.open === '*/' ? 'comment' : 'string'
    if (end === -1) return [{ kind, text }]
    push(kind, text.slice(0, end + state.open.length))
    i = end + state.open.length
    state.open = undefined
  }
  const lineComment = family === 'hash' ? '#' : '//'
  while (i < text.length) {
    const rest = text.slice(i)
    if (rest.startsWith(lineComment) && !(family === 'c' && text[i - 1] === ':')) {
      push('comment', rest)
      break
    }
    if (family !== 'hash' && rest.startsWith('/*')) {
      const end = rest.indexOf('*/', 2)
      if (end === -1) {
        push('comment', rest)
        state.open = '*/'
        break
      }
      push('comment', rest.slice(0, end + 2))
      i += end + 2
      continue
    }
    const triple = rest.startsWith('"""') ? '"""' : family === 'hash' && rest.startsWith("'''") ? "'''" : undefined
    if (triple) {
      const end = rest.indexOf(triple, 3)
      if (end === -1) {
        push('string', rest)
        state.open = triple
        break
      }
      push('string', rest.slice(0, end + 3))
      i += end + 3
      continue
    }
    const char = text[i]
    if (char === '"' || char === "'" || char === '`') {
      let j = i + 1
      while (j < text.length && text[j] !== char) j += text[j] === '\\' ? 2 : 1
      push('string', text.slice(i, j + 1))
      i = j + 1
      continue
    }
    const number = /^(0x[\da-f_]+|\d[\d_]*(\.\d+)?(e[+-]?\d+)?)/i.exec(rest)
    if (number && !/[\w$]/.test(text[i - 1] ?? '')) {
      push('number', number[0])
      i += number[0].length
      continue
    }
    const word = /^[A-Za-z_$@#][\w$]*/.exec(rest)
    if (word) {
      const value = word[0]
      if (family !== 'css' && KEYWORDS.has(value.replace(/^[@#]/, ''))) push('keyword', value)
      else if (family !== 'css' && /^[A-Z][a-z0-9]/.test(value)) push('type', value)
      else if (family === 'css' && /^[@#]/.test(value)) push('keyword', value)
      else if (family !== 'css' && /^\s*\(/.test(text.slice(i + value.length))) push('call', value)
      else push('plain', value)
      i += value.length
      continue
    }
    push('plain', char)
    i++
  }
  return tokens
}
