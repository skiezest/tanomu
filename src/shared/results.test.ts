import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linkLabel, linksIn, mediaOf, resultMimeFor } from './results'

test('only result file types can be attached; secrets can’t', () => {
  assert.equal(resultMimeFor('flow.MOV'), 'video/quicktime')
  assert.equal(resultMimeFor('report.pdf'), 'application/pdf')
  assert.equal(resultMimeFor('shot.png'), 'image/png')
  assert.equal(resultMimeFor('.env'), undefined)
  assert.equal(resultMimeFor('id_rsa'), undefined)
  assert.equal(resultMimeFor('secrets.pem'), undefined)
})

test('attachments sort into images, videos and files', () => {
  assert.equal(mediaOf({ mime: 'video/mp4', name: 'a.mp4' }), 'video')
  assert.equal(mediaOf({ mime: 'application/octet-stream', name: 'a.mov' }), 'video')
  assert.equal(mediaOf({ mime: 'image/png', name: 'a.png' }), 'image')
  assert.equal(mediaOf({ mime: 'application/pdf', name: 'a.pdf' }), 'file')
})

test('links in a report come out once each, without trailing punctuation', () => {
  const text = 'Rebased https://github.com/acme/app/pull/1809. See https://github.com/acme/app/pull/1809 and (https://linear.app/acme/issue/IOS-12).'
  assert.deepEqual(linksIn(text), ['https://github.com/acme/app/pull/1809', 'https://linear.app/acme/issue/IOS-12'])
  assert.equal(linkLabel('https://github.com/acme/app/pull/1809'), 'app PR #1809')
  assert.equal(linkLabel('https://linear.app/acme/issue/IOS-12'), 'linear.app/acme/issue/IOS-12')
})
