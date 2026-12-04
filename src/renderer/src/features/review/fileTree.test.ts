import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileTree, treeOrder, visibleRows } from './fileTree'

const files = ['README.md', 'App/Sources/Paywall/PaywallView.swift', 'App/Sources/Paywall/PaywallCopy.swift', 'App/Tests/PaywallTests.swift', 'App/Resources/en.lproj/Localizable.strings', 'package.json'].map((path) => ({ path }))

test('folders come before files at each level, and single-folder chains collapse into one row', () => {
  const tree = fileTree(files)
  assert.deepEqual(
    tree.map((n) => (n.kind === 'folder' ? `${n.name}/` : n.file.path)),
    ['App/', 'package.json', 'README.md'],
  )
  const app = tree[0]
  assert.equal(app.kind, 'folder')
  assert.deepEqual(app.kind === 'folder' && app.children.map((n) => (n.kind === 'folder' ? n.name : n.file.path)), ['Resources/en.lproj', 'Sources/Paywall', 'Tests'])
})

test('the diff order matches the tree', () => {
  assert.deepEqual(treeOrder(files).map((f) => f.path), [
    'App/Resources/en.lproj/Localizable.strings',
    'App/Sources/Paywall/PaywallCopy.swift',
    'App/Sources/Paywall/PaywallView.swift',
    'App/Tests/PaywallTests.swift',
    'package.json',
    'README.md',
  ])
})

test('a closed folder hides everything under it but keeps its own row', () => {
  const rows = visibleRows(fileTree(files), { 'App/Sources/Paywall': true })
  const labels = rows.map((n) => (n.kind === 'folder' ? `${n.path}/` : n.file.path))
  assert.ok(labels.includes('App/Sources/Paywall/'))
  assert.ok(!labels.includes('App/Sources/Paywall/PaywallCopy.swift'))
  assert.ok(labels.includes('App/Tests/PaywallTests.swift'))
})
