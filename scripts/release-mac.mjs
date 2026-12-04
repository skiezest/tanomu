#!/usr/bin/env node
/**
 * Publishes a new version of Tanomu to everyone who installed it: builds the commit in a clean
 * checkout, signs it with Tanomu's own certificate (scripts/signing-identity.mjs; no Apple Developer
 * ID, so no notarization), checks the signatures, uploads it and then updates the feed that
 * installed copies read. Running copies find it within a few hours (at
 * launch, every 4 hours, on wake), download it in the background and offer Restart to update.
 *
 *   npm run release -- patch                      0.1.0 → 0.1.1 (minor, major and x.y.z work too)
 *   npm run release -- beta                       0.1.1-beta.1, for the beta channel only
 *   --notes "Faster board"  | --notes-file f.md   what's new, shown in Settings › About
 *   --ref <commit>                                build a branch, tag or commit other than HEAD
 *   --to github                                   (default) the GitHub repo in release.config.json
 *   --to <folder> --feed-url <url>                a folder served at <url> (a website, a test feed)
 *   --no-commit                                   leave package.json and tags alone afterwards
 *   --keep                                        keep the temporary checkout
 *   --name "<app name>"                           a test app with its own name and data (update-e2e.mjs)
 *
 * GitHub layout: every version is a release of its own (v0.2.0: the zip installed copies download,
 * its blockmap, the dmg, and the same dmg as Tanomu.dmg for the website's link; all universal), and one
 * fixed release, `feed`, holds latest-mac.yml and beta-mac.yml. Installed copies read
 * https://github.com/<repo>/releases/download/feed/latest-mac.yml, baked into each build. The
 * channel files are uploaded last: they announce the version, so they never point at files that
 * aren't there yet.
 *
 * Afterwards the version is written to package.json and committed as "Release x.y.z" with a tag
 * v x.y.z, when the build was of HEAD and the tree was clean; otherwise only the tag is added.
 * RELEASING.md has the whole routine.
 */
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildAndSign, capture, fail, git, inCheckout, resolveCommit, root, say, sh } from './mac-build.mjs'
import {
  FEED_TAG,
  channelYaml,
  channelsFor,
  feedVersion,
  githubAssetUrl,
  githubFeedUrl,
  isPrerelease,
  nextVersion,
  parseReleaseArgs,
  RELEASE_ARCH,
  releaseDownloadUrl,
  releaseFeedUrl,
  releaseFile,
  stableDmgName,
} from './release-lib.mjs'
import { releaseSigning } from './signing-identity.mjs'

try {
  await main()
} catch (error) {
  console.error(`✗ ${error.message}`)
  process.exitCode = 1
}

async function main() {
  const options = parseReleaseArgs(process.argv.slice(2))
  const config = JSON.parse(readFileSync(join(root, 'release.config.json'), 'utf8'))
  const github = options.to === 'github'
  const repo = options.repo ?? config.github
  // Installed copies read the feed through the host on Alex's domain (release-host/, on Vercel),
  // which redirects to the files on GitHub. The script itself reads GitHub directly.
  const feedUrl = github ? releaseFeedUrl(hostFor(config, options)) : options.feedUrl.replace(/\/+$/, '')
  const folder = github ? undefined : options.to
  const name = options.name ?? 'Tanomu'
  const fileName = name.replace(/\s+/g, '')

  const { commit, short } = resolveCommit(options.ref)
  if (options.ref === 'HEAD' && git('status', '--porcelain', '--untracked-files=no')) say('Uncommitted changes are not part of the release: it builds the last commit.')

  if (github) prepareGitHub(repo)
  const published = github ? await readGitHubFeed(githubFeedUrl(repo)) : readFolderFeed(folder)
  const current = JSON.parse(git('show', `${commit}:package.json`)).version
  const version = nextVersion(options.version, { current, ...published })
  const notes = options.notesFile ? readFileSync(options.notesFile, 'utf8') : options.notes
  const selfSigned = releaseSigning()

  say(`Releasing ${name} ${version} from ${options.ref} (${short}) to ${github ? `github.com/${repo}` : folder}`)
  say(`Installed copies read ${feedUrl}${published.latest ? `; they have ${published.latest} now` : ''}`)

  const out = join(root, 'dist-release', version)
  await inCheckout({ commit, label: `${options.ref} (${short})`, keep: options.keep, prefix: 'scop-release-' }, async (work) => {
    setVersion(join(work, 'package.json'), version)
    const env = { SCOP_UPDATE_URL: feedUrl, SCOP_BUILD_COMMIT: short, SCOP_ARCH: RELEASE_ARCH, SCOP_UNIVERSAL: RELEASE_ARCH === 'universal' ? '1' : '0', ...(options.name ? { SCOP_PRODUCT_NAME: name } : {}) }
    const { app, dmg, zip, report } = buildAndSign({ work, config: 'electron-builder.release.cjs', output: 'dist-release', selfSigned, env, appName: name })

    const baked = readFileSync(join(app, 'Contents', 'Resources', 'app-update.yml'), 'utf8')
    if (!baked.includes(feedUrl)) fail(`The app's app-update.yml doesn't point at ${feedUrl}:\n${baked}`)
    console.log(`\n${report.text}\n`)
    rmSync(out, { recursive: true, force: true })
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'verification.txt'), `${name} ${version} from ${options.ref} at ${commit}\nBuilt ${new Date().toISOString()}\n\n${report.text}\n`)
    if (!report.ok) fail(`Some checks failed, so nothing was published; see ${join(out, 'verification.txt')}`)

    const files = [zip, `${zip}.blockmap`, dmg].filter((file) => existsSync(file))
    for (const file of files) copyFileSync(file, join(out, file.split('/').pop()))
    copyFileSync(dmg, join(out, stableDmgName(fileName)))
  })

  // The channel files: the zip's checksum and size, which electron-updater checks the download against.
  const zipName = releaseFile(fileName, version, 'zip')
  const zipPath = join(out, zipName)
  const sha512 = createHash('sha512').update(readFileSync(zipPath)).digest('base64')
  const size = readFileSync(zipPath).length
  const url = github ? githubAssetUrl(repo, version, zipName) : zipName
  const channels = channelsFor(version, published.beta)
  for (const channel of channels) {
    writeFileSync(join(out, `${channel}-mac.yml`), channelYaml({ version, url, sha512, size, releaseDate: new Date().toISOString(), notes }))
  }
  const uploads = [zipName, `${zipName}.blockmap`, releaseFile(fileName, version, 'dmg'), stableDmgName(fileName)].filter((file) => existsSync(join(out, file)))
  const ymls = channels.map((channel) => `${channel}-mac.yml`)

  if (github) publishToGitHub({ repo, version, name, notes, out, uploads, ymls })
  else publishToFolder({ folder, out, uploads, ymls })

  if (options.commit) recordVersion({ commit, version, name })

  say(`Published ${name} ${version} on the ${channels.join(' and ')} channel${channels.length > 1 ? 's' : ''}.`)
  say(`Feed: ${feedUrl}/${ymls[0]}`)
  if (github) {
    say(`Release: https://github.com/${repo}/releases/tag/v${version}`)
    if (!isPrerelease(version)) say(`Website download link: ${releaseDownloadUrl(hostFor(config, options), stableDmgName(fileName))}`)
  }
  say(`Signed as "${selfSigned.name}", not notarized: people open a fresh download once with Open Anyway (System Settings › Privacy & Security).`)
}

/** Signed in to GitHub, and the releases repo exists (created public on the first release: downloads must work without an account). */
function prepareGitHub(repo) {
  if (!capture('gh', ['--version']).ok) fail('Publishing to GitHub needs the GitHub CLI. Install it from https://cli.github.com, or Tanomu’s Settings can.')
  if (!capture('gh', ['auth', 'status', '--hostname', 'github.com']).ok) {
    say('Signing in to GitHub: a browser window opens.')
    sh('gh', ['auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https'])
  }
  if (!capture('gh', ['repo', 'view', repo, '--json', 'name']).ok) {
    say(`Creating ${repo}: a public repository for the releases`)
    sh('gh', ['repo', 'create', repo, '--public', '--add-readme', '--description', 'Tanomu for macOS: releases and the update feed.'])
  }
}

/** The host's redirects point at the repo in release.config.json, so another --repo goes without it. */
function hostFor(config, options) {
  return options.repo && options.repo !== config.github ? { github: options.repo } : config
}

async function readGitHubFeed(feedUrl) {
  const read = async (channel) => {
    try {
      const response = await fetch(`${feedUrl}/${channel}-mac.yml`, { redirect: 'follow' })
      if (response.status === 404) return undefined
      if (!response.ok) fail(`Couldn’t read the feed at ${feedUrl} (${response.status})`)
      return feedVersion(await response.text())
    } catch (error) {
      fail(`Couldn’t read the feed at ${feedUrl}: ${error.message}`)
    }
  }
  return { latest: await read('latest'), beta: await read('beta') }
}

function readFolderFeed(folder) {
  const read = (channel) => {
    const file = join(folder, `${channel}-mac.yml`)
    return existsSync(file) ? feedVersion(readFileSync(file, 'utf8')) : undefined
  }
  return { latest: read('latest'), beta: read('beta') }
}

/** Writes the version into a package.json, keeping its layout. */
function setVersion(file, version) {
  const text = readFileSync(file, 'utf8')
  writeFileSync(file, text.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`))
}

function publishToFolder({ folder, out, uploads, ymls }) {
  mkdirSync(folder, { recursive: true })
  say(`Copying the release to ${folder}`)
  for (const file of uploads) copyFileSync(join(out, file), join(folder, file))
  // Last: the channel files announce the version.
  for (const file of ymls) copyFileSync(join(out, file), join(folder, file))
}

function publishToGitHub({ repo, version, name, notes, out, uploads, ymls }) {
  const tag = `v${version}`
  const pre = isPrerelease(version)
  const notesDir = mkdtempSync(join(tmpdir(), 'scop-notes-'))
  const notesFile = join(notesDir, 'notes.md')
  writeFileSync(notesFile, notes?.trim() || `${name} ${version}`)
  try {
    say(`Uploading ${tag} to github.com/${repo} (a draft until every file is there)`)
    sh('gh', ['release', 'create', tag, '--repo', repo, '--draft', '--title', `${name} ${version}`, '--notes-file', notesFile, ...(pre ? ['--prerelease'] : []), ...uploads.map((f) => join(out, f))])
    sh('gh', ['release', 'edit', tag, '--repo', repo, '--draft=false', ...(pre ? ['--prerelease'] : ['--latest'])])
    if (!capture('gh', ['release', 'view', FEED_TAG, '--repo', repo]).ok) {
      say('Creating the feed release')
      writeFileSync(notesFile, `The update feed installed copies of ${name} read. Download the app from the newest release instead.`)
      sh('gh', ['release', 'create', FEED_TAG, '--repo', repo, '--title', 'Update feed', '--notes-file', notesFile, '--prerelease', '--latest=false'])
    }
    say('Updating the feed')
    sh('gh', ['release', 'upload', FEED_TAG, '--repo', repo, '--clobber', ...ymls.map((f) => join(out, f))])
  } finally {
    rmSync(notesDir, { recursive: true, force: true })
  }
}

/** package.json and a tag say which version shipped, so the next `npm run release -- patch` counts on from it. */
function recordVersion({ commit, version, name }) {
  const tag = `v${version}`
  const clean = !git('status', '--porcelain', '--untracked-files=no')
  if (git('rev-parse', 'HEAD') === commit && clean && git('rev-parse', '--abbrev-ref', 'HEAD') !== 'HEAD') {
    setVersion(join(root, 'package.json'), version)
    const lock = join(root, 'package-lock.json')
    if (existsSync(lock)) {
      const text = readFileSync(lock, 'utf8')
      // The lockfile names the version twice: at the top, and for the root package.
      writeFileSync(lock, text.replace(/("version":\s*")[^"]+(")/, `$1${version}$2`).replace(/("packages":\s*\{\s*"":\s*\{[^}]*?"version":\s*")[^"]+(")/, `$1${version}$2`))
    }
    sh('git', ['commit', '--quiet', '-m', `Release ${name} ${version}`, '--', 'package.json', 'package-lock.json'])
    sh('git', ['tag', '-a', tag, '-m', `${name} ${version}`])
    say(`Committed the version and tagged it ${tag}`)
  } else {
    sh('git', ['tag', '-a', tag, commit, '-m', `${name} ${version}`])
    say(`Tagged ${commit.slice(0, 7)} as ${tag} (package.json left as it is: the build wasn’t of a clean HEAD)`)
  }
}
