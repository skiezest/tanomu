import { test } from 'node:test'
import assert from 'node:assert/strict'
import { codeBlockHtml, codeLanguage, highlightHtml } from './codeBlock'

test('a fence name maps to a label and a highlighter family', () => {
  assert.deepEqual(codeLanguage('ts'), { label: 'TypeScript', family: 'c', shell: false })
  assert.deepEqual(codeLanguage('python'), { label: 'Python', family: 'hash', shell: false })
  assert.deepEqual(codeLanguage('Swift title=App.swift'), { label: 'Swift', family: 'c', shell: false })
  assert.deepEqual(codeLanguage('bash'), { label: 'Shell', family: 'hash', shell: true })
  assert.deepEqual(codeLanguage('css'), { label: 'CSS', family: 'css', shell: false })
})

test('an unknown language keeps its name and stays plain; no name means no label', () => {
  assert.deepEqual(codeLanguage('mermaid'), { label: 'mermaid', family: 'plain', shell: false })
  assert.deepEqual(codeLanguage(''), { label: '', family: 'plain', shell: false })
  assert.deepEqual(codeLanguage(undefined), { label: '', family: 'plain', shell: false })
})

test('code is escaped, inside tokens and outside them', () => {
  const html = highlightHtml('let a = "<b>" // <i>\na < b', codeLanguage('ts'))
  assert.ok(!/<b>|<i>/.test(html))
  assert.match(html, /<span class="code-tok--string">&quot;&lt;b&gt;&quot;<\/span>/)
  assert.match(html, /a &lt; b$/)
  assert.equal(highlightHtml('<script>alert(1)</script>', codeLanguage('')), '&lt;script&gt;alert(1)&lt;/script&gt;')
})

test('a block comment carries across lines', () => {
  const html = highlightHtml('/* one\ntwo */ let', codeLanguage('swift'))
  assert.match(html, /<span class="code-tok--comment">two \*\/<\/span>/)
})

test('a block has a header only when the fence names a language, and escapes that name', () => {
  assert.match(codeBlockHtml('let a = 1\n', 'swift'), /md-code__lang">Swift</)
  const bare = codeBlockHtml('plain\n', undefined)
  assert.match(bare, /md-code--bare/)
  assert.ok(!bare.includes('md-code__bar'))
  assert.match(bare, /<pre><code>plain<\/code><\/pre>/)
  assert.ok(!codeBlockHtml('x', 'a"><img').includes('<img'))
})

test('a shell colours comments and strings, not the words of a command', () => {
  const html = highlightHtml('xcodebuild test -only-testing:FocusTests "a b" # run', codeLanguage('sh'))
  assert.ok(!html.includes('code-tok--type'))
  assert.match(html, /code-tok--string/)
  assert.match(html, /code-tok--comment/)
})
