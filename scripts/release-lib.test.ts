import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  channelYaml,
  channelsFor,
  compareVersions,
  feedVersion,
  githubAssetUrl,
  githubDownloadUrl,
  githubFeedUrl,
  isPrerelease,
  hostConfig,
  hostDomains,
  nextVersion,
  RELEASE_ARCH,
  releaseDownloadUrl,
  releaseFeedUrl,
  releaseFile,
  stableDmgName,
  LEGACY_DMG,
  parseReleaseArgs,
} from './release-lib.mjs'

test('reads the version and where to publish', () => {
  const options = parseReleaseArgs(['patch', '--notes', 'Faster board'])
  assert.equal(options.version, 'patch')
  assert.equal(options.to, 'github')
  assert.equal(options.notes, 'Faster board')
  assert.equal(options.ref, 'HEAD')
  assert.equal(options.commit, true)
  const folder = parseReleaseArgs(['0.2.0', '--to', '/tmp/feed', '--feed-url', 'http://127.0.0.1:8765', '--no-commit', '--name', 'Scop Update Test'])
  assert.equal(folder.to, '/tmp/feed')
  assert.equal(folder.feedUrl, 'http://127.0.0.1:8765')
  assert.equal(folder.commit, false)
  assert.equal(folder.name, 'Scop Update Test')
})

test('refuses unclear arguments before building', () => {
  assert.throws(() => parseReleaseArgs([]), /Say which version/)
  assert.throws(() => parseReleaseArgs(['patch', 'minor']), /Say which version/)
  assert.throws(() => parseReleaseArgs(['patch', '--force']), /Unknown option --force/)
  assert.throws(() => parseReleaseArgs(['patch', '--to', '/tmp/feed']), /needs --feed-url/)
  assert.throws(() => parseReleaseArgs(['patch', '--notes']), /--notes needs a value/)
  assert.throws(() => parseReleaseArgs(['patch', '--notes', 'a', '--notes-file', 'b']), /not both/)
})

test('orders versions the way electron-updater does', () => {
  assert.ok(compareVersions('0.2.0', '0.1.9') > 0)
  assert.ok(compareVersions('0.10.0', '0.9.0') > 0)
  assert.ok(compareVersions('0.2.0-beta.1', '0.2.0') < 0)
  assert.ok(compareVersions('0.2.0-beta.2', '0.2.0-beta.10') < 0)
  assert.ok(compareVersions('0.2.0-beta.1', '0.1.0') > 0)
  assert.equal(compareVersions('v1.0.0', '1.0.0'), 0)
  assert.ok(isPrerelease('0.2.0-beta.1'))
  assert.ok(!isPrerelease('0.2.0'))
})

test('counts on from the newest published version', () => {
  assert.equal(nextVersion('patch', { current: '0.1.0' }), '0.1.1')
  assert.equal(nextVersion('patch', { current: '0.1.0', latest: '0.1.4' }), '0.1.5')
  assert.equal(nextVersion('minor', { current: '0.1.0', latest: '0.1.4' }), '0.2.0')
  assert.equal(nextVersion('major', { current: '0.3.1' }), '1.0.0')
  assert.equal(nextVersion('beta', { current: '0.1.0' }), '0.1.1-beta.1')
  assert.equal(nextVersion('beta', { current: '0.1.0', beta: '0.1.1-beta.1' }), '0.1.1-beta.2')
  // A patch after a beta ships the release the beta led up to.
  assert.equal(nextVersion('patch', { current: '0.1.0', latest: '0.1.0', beta: '0.1.1-beta.2' }), '0.1.1')
  assert.equal(nextVersion('0.4.0', { current: '0.1.0', latest: '0.3.0' }), '0.4.0')
})

test('refuses a version installed copies would never take', () => {
  assert.throws(() => nextVersion('0.1.0', { current: '0.1.0', latest: '0.1.0' }), /isn't newer than 0\.1\.0/)
  assert.throws(() => nextVersion('0.2.0-beta.1', { current: '0.1.0', beta: '0.2.0-beta.3' }), /isn't newer/)
  assert.throws(() => nextVersion('soon', { current: '0.1.0' }), /isn't a version/)
})

test('a release reaches beta testers too, unless the beta is ahead', () => {
  assert.deepEqual(channelsFor('0.2.0', undefined), ['latest', 'beta'])
  assert.deepEqual(channelsFor('0.2.0', '0.2.0-beta.3'), ['latest', 'beta'])
  assert.deepEqual(channelsFor('0.2.0', '0.3.0-beta.1'), ['latest'])
  assert.deepEqual(channelsFor('0.3.0-beta.1', '0.2.0'), ['beta'])
})

test('writes a channel file electron-updater reads, and reads its version back', () => {
  const yml = channelYaml({ version: '0.2.0', url: 'Scop-0.2.0-arm64.zip', sha512: 'abc+/=', size: 1234, releaseDate: '2026-11-22T10:00:00.000Z', notes: 'Line one\n"Quoted"' })
  assert.equal(
    yml,
    [
      'version: "0.2.0"',
      'files:',
      '  - url: "Scop-0.2.0-arm64.zip"',
      '    sha512: "abc+/="',
      '    size: 1234',
      'path: "Scop-0.2.0-arm64.zip"',
      'sha512: "abc+/="',
      'releaseDate: "2026-11-22T10:00:00.000Z"',
      'releaseNotes: "Line one\\n\\"Quoted\\""',
      '',
    ].join('\n'),
  )
  assert.equal(feedVersion(yml), '0.2.0')
  assert.equal(feedVersion("version: 0.1.3\npath: x\n"), '0.1.3')
  assert.equal(feedVersion('<html>Not Found</html>'), undefined)
  assert.equal(feedVersion(undefined), undefined)
})

test('GitHub addresses: a fixed feed, a release per version, a stable download link', () => {
  assert.equal(githubFeedUrl('alex/scop-releases'), 'https://github.com/alex/scop-releases/releases/download/feed')
  assert.equal(githubAssetUrl('alex/scop-releases', '0.2.0', 'Scop-0.2.0-arm64.zip'), 'https://github.com/alex/scop-releases/releases/download/v0.2.0/Scop-0.2.0-arm64.zip')
  assert.equal(githubDownloadUrl('alex/scop-releases', 'Scop-arm64.dmg'), 'https://github.com/alex/scop-releases/releases/latest/download/Scop-arm64.dmg')
  assert.throws(() => githubFeedUrl('not a repo'), /owner\/name/)
})

test('releases are universal: one zip for the feed and one dmg name for the website', () => {
  assert.equal(RELEASE_ARCH, 'universal')
  assert.equal(releaseFile('Scop', '0.2.0', 'zip'), 'Scop-0.2.0-universal.zip')
  assert.equal(releaseFile('ScopUpdateTest', '0.0.1', 'dmg'), 'ScopUpdateTest-0.0.1-universal.dmg')
  assert.equal(stableDmgName('Scop'), 'Scop.dmg')
  assert.equal(stableDmgName('Tanomu'), 'Tanomu.dmg')
})

test('the Vercel host redirects to GitHub, and release-host/vercel.json matches release.config.json', () => {
  const config = { github: 'alex/scop-releases', host: 'https://scop.example.com/', home: 'https://example.com' }
  assert.equal(releaseFeedUrl(config), 'https://scop.example.com/updates')
  assert.equal(releaseDownloadUrl(config, 'Scop.dmg'), 'https://scop.example.com/download')
  assert.equal(releaseFeedUrl({ github: 'alex/scop-releases' }), 'https://github.com/alex/scop-releases/releases/download/feed')
  assert.equal(releaseDownloadUrl({ github: 'alex/scop-releases' }, 'Scop.dmg'), 'https://github.com/alex/scop-releases/releases/latest/download/Scop.dmg')
  const host = hostConfig({ repo: config.github, dmgName: 'Scop.dmg', home: config.home })
  const to = (source: string) => host.redirects.find((r) => r.source === source)?.destination
  assert.equal(to('/download'), 'https://github.com/alex/scop-releases/releases/latest/download/Scop.dmg')
  assert.equal(to('/updates/:file'), 'https://github.com/alex/scop-releases/releases/download/feed/:file')
  assert.equal(to('/'), 'https://example.com')
  assert.ok(host.redirects.every((r) => r.permanent === false))

  const real = JSON.parse(readFileSync(join(process.cwd(), 'release.config.json'), 'utf8'))
  const checkedIn = JSON.parse(readFileSync(join(process.cwd(), 'release-host', 'vercel.json'), 'utf8'))
  assert.deepEqual(checkedIn, hostConfig({ repo: real.github, dmgName: stableDmgName('Tanomu'), legacyDmgs: [LEGACY_DMG], home: real.home }), 'Regenerate release-host/vercel.json: npm run release:host')
})

test('old dmg names and old domains keep leading to the newest release', () => {
  const host = hostConfig({ repo: 'alex/tanomu', dmgName: 'Tanomu.dmg', legacyDmgs: ['Scop.dmg', 'Tanomu.dmg'] })
  const latest = 'https://github.com/alex/tanomu/releases/latest/download/Tanomu.dmg'
  assert.deepEqual(host.redirects.filter((r) => r.destination === latest).map((r) => r.source), ['/download', '/Tanomu.dmg', '/Scop.dmg'])
  assert.deepEqual(hostDomains({ host: 'https://tanomu.example.com/', legacyHosts: ['https://scop.example.com', 'https://tanomu.example.com'] }), ['tanomu.example.com', 'scop.example.com'])
  assert.deepEqual(hostDomains({}), [])
  const real = JSON.parse(readFileSync(join(process.cwd(), 'release.config.json'), 'utf8'))
  assert.ok(hostDomains(real).includes('scop.cucos.zip'), 'Scop 0.1.0 and Tanomu 0.1.1 read their feed on scop.cucos.zip: keep it')
})
