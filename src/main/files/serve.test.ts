import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { byteRange, contentTypeOf, replyFor } from './serve'

test('byte ranges are read the way Chromium asks for them', () => {
  assert.deepEqual(byteRange('bytes=0-', 1000), { start: 0, end: 999 })
  assert.deepEqual(byteRange('bytes=100-199', 1000), { start: 100, end: 199 })
  assert.deepEqual(byteRange('bytes=900-5000', 1000), { start: 900, end: 999 }, 'clamped to the file')
  assert.deepEqual(byteRange('bytes=-100', 1000), { start: 900, end: 999 }, 'a suffix')
  assert.deepEqual(byteRange('bytes=-5000', 1000), { start: 0, end: 999 })
  assert.equal(byteRange('bytes=1000-', 1000), 'unsatisfiable')
  assert.equal(byteRange('bytes=-0', 1000), 'unsatisfiable')
  assert.equal(byteRange(null, 1000), undefined)
  assert.equal(byteRange('bytes=0-1,5-9', 1000), undefined, 'several ranges get the whole file')
  assert.equal(byteRange('bytes=9-1', 1000), undefined)
  assert.equal(byteRange('items=0-1', 1000), undefined)
})

test('a range request gets a 206 with only those bytes, so videos load and seek', () => {
  const reply = replyFor('x.mp4', 9_141_216, 'bytes=9000000-')
  assert.equal(reply.status, 206)
  assert.equal(reply.headers['Content-Type'], 'video/mp4')
  assert.equal(reply.headers['Accept-Ranges'], 'bytes')
  assert.equal(reply.headers['Content-Range'], 'bytes 9000000-9141215/9141216')
  assert.equal(reply.headers['Content-Length'], '141216')
  assert.deepEqual(reply.body, { start: 9_000_000, end: 9_141_215 })
})

test('a plain request gets the whole file and says ranges are accepted', () => {
  const reply = replyFor('flow.mov', 500, null)
  assert.equal(reply.status, 200)
  assert.equal(reply.headers['Content-Type'], 'video/quicktime')
  assert.equal(reply.headers['Accept-Ranges'], 'bytes')
  assert.equal(reply.headers['Content-Length'], '500')
  assert.deepEqual(reply.body, { start: 0, end: 499 })
  assert.equal(replyFor('empty.txt', 0, null).body, undefined)
  assert.equal(replyFor('x.mp4', 500, null, 'HEAD').body, undefined)
})

test('a range past the end is a 416 that names the size', () => {
  const reply = replyFor('x.mp4', 500, 'bytes=600-')
  assert.equal(reply.status, 416)
  assert.equal(reply.headers['Content-Range'], 'bytes */500')
  assert.equal(reply.body, undefined)
})

test('attachments are served with their real type', () => {
  assert.equal(contentTypeOf('launch.MP4'), 'video/mp4')
  assert.equal(contentTypeOf('clip.webm'), 'video/webm')
  assert.equal(contentTypeOf('shot.png'), 'image/png')
  assert.equal(contentTypeOf('logo.svg'), 'image/svg+xml')
  assert.equal(contentTypeOf('id_rsa'), 'application/octet-stream')
})

test('the renderer may play scop-file:// media (without media-src, default-src blocked every video)', () => {
  for (const page of ['index.html', 'explore.html']) {
    const html = readFileSync(join(process.cwd(), 'src/renderer', page), 'utf8')
    const policy = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] ?? ''
    const media = policy.split(';').map((d) => d.trim()).find((d) => d.startsWith('media-src'))
    assert.ok(media?.split(/\s+/).includes('scop-file:'), `${page} lets <video> load scop-file:`)
  }
})
