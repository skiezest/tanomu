import assert from 'node:assert/strict'
import { test } from 'node:test'
import { imageMimeOfPath, isProjectImageType, shownProjectImage, squareCrop } from './project-image'

test('a wide picture is cropped to its centred square', () => {
  assert.deepEqual(squareCrop(400, 200), { x: 100, y: 0, side: 200 })
})

test('a tall picture keeps its middle', () => {
  assert.deepEqual(squareCrop(300, 501), { x: 0, y: 101, side: 300 })
})

test('a square picture is taken whole', () => {
  assert.deepEqual(squareCrop(64, 64), { x: 0, y: 0, side: 64 })
})

test('only images the browser can decode are accepted', () => {
  assert.equal(isProjectImageType('image/png'), true)
  assert.equal(isProjectImageType('IMAGE/JPEG'), true)
  assert.equal(isProjectImageType('image/heic'), false)
  assert.equal(isProjectImageType('application/pdf'), false)
  assert.equal(isProjectImageType(''), false)
})

test('a picked path gets the MIME type of its extension', () => {
  assert.equal(imageMimeOfPath('/Users/me/logo.PNG'), 'image/png')
  assert.equal(imageMimeOfPath('photo.jpg'), 'image/jpeg')
  assert.equal(imageMimeOfPath('mark.svg'), 'image/svg+xml')
  assert.equal(imageMimeOfPath('notes.txt'), undefined)
  assert.equal(imageMimeOfPath('no-extension'), undefined)
})

test('a stored image shows only when it is a small raster data URL', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo='
  assert.equal(shownProjectImage(png), png)
  assert.equal(shownProjectImage('data:image/webp;base64,UklGRg=='), 'data:image/webp;base64,UklGRg==')
  assert.equal(shownProjectImage(undefined), undefined)
  assert.equal(shownProjectImage(''), undefined)
  assert.equal(shownProjectImage('https://example.com/logo.png'), undefined)
  assert.equal(shownProjectImage('data:image/svg+xml;base64,PHN2Zz4='), undefined)
  assert.equal(shownProjectImage(`data:image/png;base64,${'A'.repeat(300_000)}`), undefined)
})
