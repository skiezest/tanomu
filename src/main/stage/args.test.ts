import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeUrl, parseClickTarget, parseViewport } from './args'

test('opens local dev servers over http and other hosts over https', () => {
  assert.equal(normalizeUrl('localhost:5173'), 'http://localhost:5173/')
  assert.equal(normalizeUrl('127.0.0.1:3000/settings'), 'http://127.0.0.1:3000/settings')
  assert.equal(normalizeUrl('myapp.test'), 'http://myapp.test/')
  assert.equal(normalizeUrl('example.com/docs'), 'https://example.com/docs')
  assert.equal(normalizeUrl(' https://linear.app '), 'https://linear.app/')
  assert.equal(normalizeUrl('/Users/me/site/index.html'), 'file:///Users/me/site/index.html')
  assert.equal(normalizeUrl('about:blank'), 'about:blank')
})

test('refuses schemes that are not pages', () => {
  assert.throws(() => normalizeUrl('javascript:alert(1)'), /not javascript:/)
  assert.throws(() => normalizeUrl('chrome://settings'), /not chrome:/)
  assert.throws(() => normalizeUrl('  '), /Give a URL/)
})

test('a click takes exactly one target', () => {
  assert.deepEqual(parseClickTarget({ x: 10.4, y: 20.6 }), { x: 10, y: 21 })
  assert.deepEqual(parseClickTarget({ selector: ' #go ' }), { selector: '#go' })
  assert.deepEqual(parseClickTarget({ ref: 'e12' }), { selector: '[data-scop-ref="e12"]', ref: 'e12' })
  assert.deepEqual(parseClickTarget({ ref: '[e3]' }), { selector: '[data-scop-ref="e3"]', ref: 'e3' })
  assert.deepEqual(parseClickTarget({ name: ' Sign in… ' }), { name: 'Sign in…' })
  assert.throws(() => parseClickTarget({ name: 'Go', ref: 'e1' }), /exactly one/)
  assert.throws(() => parseClickTarget({}), /exactly one/)
  assert.throws(() => parseClickTarget({ x: 1, y: 2, selector: 'a' }), /exactly one/)
  assert.throws(() => parseClickTarget({ x: 1 }), /both be numbers/)
  assert.throws(() => parseClickTarget({ x: -1, y: 2 }), /both be numbers/)
  assert.throws(() => parseClickTarget({ ref: 'button' }), /isn't a ref/)
})

test('viewports come from a preset or a clamped size', () => {
  assert.equal(parseViewport({}), undefined)
  assert.deepEqual(parseViewport({ viewport: 'mobile' }), { width: 390, height: 844 })
  assert.deepEqual(parseViewport({ width: 100, height: 9000 }), { width: 240, height: 2560 })
  assert.deepEqual(parseViewport({ width: 1024 }), { width: 1024, height: 800 })
  assert.throws(() => parseViewport({ viewport: 'watch' }), /Unknown viewport/)
})
