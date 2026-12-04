import { iconMarkup, iconPaths } from '../../ds/icons'
import { highlightLine, languageOf, type HighlightState, type Token } from '../review/highlight'

/**
 * Fenced code blocks, wherever markdown renders: the language a fence names, its
 * highlighted lines (the --syntax-* tokens, as in a diff) and the copy button.
 * Rendered markdown and the note editor's live preview both build on this.
 */

type Family = ReturnType<typeof languageOf>

/** Fence names that aren't the file extension the highlighter knows the language by. */
const EXTENSIONS: Record<string, string> = {
  typescript: 'ts',
  javascript: 'js',
  node: 'js',
  python: 'py',
  python3: 'py',
  ruby: 'rb',
  rust: 'rs',
  kotlin: 'kt',
  golang: 'go',
  'objective-c': 'm',
  objc: 'm',
  'c++': 'cpp',
  'c#': 'cs',
  csharp: 'cs',
  shell: 'sh',
  console: 'sh',
  terminal: 'sh',
  fish: 'sh',
  jsonc: 'json',
  json5: 'json',
  docker: 'dockerfile',
  makefile: 'sh',
  make: 'sh',
}

const LABELS: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TSX',
  js: 'JavaScript',
  jsx: 'JSX',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  swift: 'Swift',
  kt: 'Kotlin',
  java: 'Java',
  go: 'Go',
  rs: 'Rust',
  c: 'C',
  h: 'C',
  cpp: 'C++',
  m: 'Objective-C',
  cs: 'C#',
  dart: 'Dart',
  php: 'PHP',
  py: 'Python',
  rb: 'Ruby',
  sh: 'Shell',
  bash: 'Shell',
  zsh: 'Shell',
  json: 'JSON',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  css: 'CSS',
  scss: 'SCSS',
  html: 'HTML',
  xml: 'XML',
  sql: 'SQL',
  md: 'Markdown',
  markdown: 'Markdown',
  diff: 'Diff',
  graphql: 'GraphQL',
  dockerfile: 'Dockerfile',
  txt: 'Text',
  text: 'Text',
  plaintext: 'Text',
}

export interface CodeLanguage {
  /** What to call it in the block's header; empty when the fence names nothing. */
  label: string
  family: Family
  /** A shell: words there are commands and arguments, not types and calls, so only comments, strings, numbers and keywords are coloured. */
  shell: boolean
}

/** Reads a fence's info string ("ts", "swift title=App.swift", "{.python}"). */
export function codeLanguage(info: string | undefined): CodeLanguage {
  const name = /[\w+#-]+/.exec(info ?? '')?.[0] ?? ''
  if (!name) return { label: '', family: 'plain', shell: false }
  const key = name.toLowerCase()
  const ext = EXTENSIONS[key] ?? key
  return { label: LABELS[ext] ?? name, family: languageOf(`x.${ext}`), shell: /^(sh|bash|zsh)$/.test(ext) }
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** One line's tokens in `language`; `state` carries an open comment or string to the next line. */
export function codeLineTokens(line: string, language: CodeLanguage, state: HighlightState): Token[] {
  const tokens = highlightLine(line, language.family, state)
  if (!language.shell) return tokens
  return tokens.map((token) => (token.kind === 'type' || token.kind === 'call' ? { kind: 'plain', text: token.text } : token))
}

/** The code as HTML: escaped, with a span around each highlighted token. */
export function highlightHtml(code: string, language: CodeLanguage): string {
  const state: HighlightState = {}
  return code
    .split('\n')
    .map((line) =>
      codeLineTokens(line, language, state)
        .map((token) => (token.kind === 'plain' ? escapeHtml(token.text) : `<span class="code-tok--${token.kind}">${escapeHtml(token.text)}</span>`))
        .join(''),
    )
    .join('\n')
}

let copyInner: string | undefined

/** What goes inside a copy button: the copy icon, the check that replaces it, and "Copied". */
export function copyButtonInner(): string {
  copyInner ??=
    `<span class="code-copy__icons">${iconMarkup(iconPaths.copy)}${iconMarkup(iconPaths.check, 14, 'pathLength="1"')}</span>` +
    '<span class="code-copy__label"><span>Copied</span></span>'
  return copyInner
}

export const COPY_BUTTON_ATTRS = 'type="button" class="code-copy" aria-label="Copy code" title="Copy"'

/** A fenced block as HTML: header with the language, the copy button, the code. */
export function codeBlockHtml(code: string, info: string | undefined): string {
  const language = codeLanguage(info)
  const { label } = language
  const text = code.replace(/\n$/, '')
  const bar = label ? `<div class="md-code__bar"><span class="md-code__lang">${escapeHtml(label)}</span></div>` : ''
  return (
    `<div class="md-code${label ? '' : ' md-code--bare'}">${bar}` +
    `<button ${COPY_BUTTON_ATTRS}>${copyButtonInner()}</button>` +
    `<pre><code>${highlightHtml(text, language)}</code></pre></div>\n`
  )
}

const COPIED_MS = 1600
const timers = new WeakMap<Element, number>()

/** Copies `text` and shows the button's confirmation for a moment. */
export async function copyFromButton(button: HTMLElement, text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    return
  }
  window.clearTimeout(timers.get(button))
  button.dataset.copied = ''
  button.setAttribute('aria-label', 'Copied')
  timers.set(
    button,
    window.setTimeout(() => {
      delete button.dataset.copied
      button.setAttribute('aria-label', 'Copy code')
    }, COPIED_MS),
  )
}
