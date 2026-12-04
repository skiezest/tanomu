#!/usr/bin/env node
/**
 * Proves the update path end to end on this Mac: an older build sees a newer published version,
 * downloads it, restarts into it. Nothing here touches the real Tanomu: the test app is called
 * "Tanomu Update Test", with its own bundle id, data folder (~/Library/Application Support/Tanomu Update Test),
 * logs and update cache, and its feed is a folder served on localhost.
 *
 *   node scripts/update-e2e.mjs                 build 0.0.1 and 0.0.2 (signed like a release), serve, open 0.0.1
 *   node scripts/update-e2e.mjs --serve <dir>   serve and open a run already built, without building again
 *   --manual                                    leave Restart to update to you instead of choosing it itself
 *   --leave-open                                keep 0.0.2 open after PASS
 *   --port <n>                                  where the feed is served (default 8765)
 *   --clean                                     remove the test app's data, logs and caches, and stop
 *
 * Builds commit HEAD with scripts/release-mac.mjs (twice, a few minutes each), so commit first.
 * The test app opens on screen. About 20 s after launch it checks the feed, downloads 0.0.2 and shows
 * "Version 0.0.2 is ready" with Restart to update (also in its app menu, ⌘⇧U). Unattended, the app
 * chooses it itself (SCOP_UPDATE_E2E_RESTART, the same path as the button, waiting for agents and all);
 * with --manual you do. The app quits, Squirrel swaps the bundle and opens 0.0.2. The script watches
 * the test app's log, says PASS when 0.0.2 has started from the swapped bundle, and stops serving.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { root, say, sh } from './mac-build.mjs'
import { releaseFile } from './release-lib.mjs'

const NAME = 'Tanomu Update Test'
const OLD = '0.0.1'
const NEW = '0.0.2'
const args = process.argv.slice(2)
const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback)
const port = Number(option('--port', '8765'))
const feedUrl = `http://127.0.0.1:${port}`
const library = join(homedir(), 'Library')
const leftovers = [
  join(library, 'Application Support', NAME),
  join(library, 'Logs', NAME),
  join(library, 'Caches', 'tanomuupdatetest-updater'),
  join(library, 'Caches', 'app.tanomu.desktop.tanomuupdatetest'),
  join(library, 'Caches', 'app.tanomu.desktop.tanomuupdatetest.ShipIt'),
  join(library, 'Preferences', 'app.tanomu.desktop.tanomuupdatetest.plist'),
  join(library, 'Saved Application State', 'app.tanomu.desktop.tanomuupdatetest.savedState'),
]

if (args.includes('--clean')) {
  quitTestApp()
  for (const path of leftovers) rmSync(path, { recursive: true, force: true })
  say('Removed the test app’s data, logs and caches')
  process.exit(0)
}

const run = option('--serve', undefined) ?? join(tmpdir(), `scop-update-e2e-${Date.now()}`)
const feed = join(run, 'feed')
const apps = join(run, 'Applications')
const app = join(apps, `${NAME}.app`)

if (!args.includes('--serve')) {
  mkdirSync(apps, { recursive: true })
  for (const path of leftovers) rmSync(path, { recursive: true, force: true })
  const release = (version) =>
    sh(process.execPath, [join(root, 'scripts', 'release-mac.mjs'), version, '--to', feed, '--feed-url', feedUrl, '--name', NAME, '--no-commit', '--notes', `Test release ${version}.`])
  say(`Building ${NAME} ${OLD}, the copy that's "installed"`)
  release(OLD)
  sh('ditto', ['-x', '-k', join(feed, releaseFile('TanomuUpdateTest', OLD, 'zip')), apps])
  say(`Building ${NAME} ${NEW}, the update`)
  release(NEW)
}
if (!existsSync(app)) {
  console.error(`✗ No test app at ${app}`)
  process.exit(1)
}

const server = createServer((request, response) => {
  const path = normalize(decodeURIComponent(new URL(request.url, feedUrl).pathname)).replace(/^\/+/, '')
  const file = join(feed, path)
  say(`feed: ${request.method} /${path}`)
  if (!file.startsWith(feed) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end('Not found')
    return
  }
  const types = { '.yml': 'text/yaml', '.zip': 'application/zip', '.dmg': 'application/x-apple-diskimage' }
  response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Length': statSync(file).size })
  createReadStream(file).pipe(response)
})
server.listen(port, '127.0.0.1', () => {
  say(`Serving ${feed} at ${feedUrl}`)
  say(`Opening ${NAME} ${OLD}: in about 20 s it finds ${NEW}${args.includes('--manual') ? '; then choose Restart to update' : ' and restarts into it by itself'}`)
  const unattended = args.includes('--manual') ? [] : ['--env', 'SCOP_UPDATE_E2E_RESTART=1']
  spawn('open', ['-n', ...unattended, app], { stdio: 'ignore' })
  watchLog()
})

/** How long the old build has to find, download and restart into the new one before the test fails. */
const GIVE_UP_AFTER = (args.includes('--manual') ? 15 : 5) * 60 * 1000

/** Waits for the test app's log to say the new version started, from the bundle that was 0.0.1. */
function watchLog() {
  const log = join(library, 'Logs', NAME, 'main.log')
  const seen = new Set()
  const finish = (passed, text) => {
    clearInterval(timer)
    clearTimeout(deadline)
    say(text)
    setTimeout(() => {
      if (!passed || !args.includes('--leave-open')) quitTestApp()
      server.close()
      say(`The run is in ${run}; node scripts/update-e2e.mjs --clean removes the test app's data`)
      process.exitCode = passed ? 0 : 1
    }, passed ? 8_000 : 0)
  }
  const timer = setInterval(() => {
    const text = existsSync(log) ? readFileSync(log, 'utf8') : ''
    for (const line of text.split('\n')) {
      if (seen.has(line) || !/\[main\] .* started|\[updates\] (Found|New version|e2e|restarting|.*[Ee]rror)/.test(line)) continue
      seen.add(line)
      say(`app: ${line}`)
    }
    if (!text.includes(`${NAME} ${NEW} started`)) return
    // The swapped bundle is the one that was "installed": its Info.plist says the new version now.
    const version = spawnSync('defaults', ['read', join(app, 'Contents', 'Info.plist'), 'CFBundleShortVersionString'], { encoding: 'utf8' }).stdout.trim()
    if (version === NEW) finish(true, `PASS: ${NAME} updated itself from ${OLD} to ${version} and relaunched`)
    else finish(false, `FAIL: ${NEW} started, but ${app} is still ${version || 'unreadable'}`)
  }, 1_000)
  const deadline = setTimeout(() => finish(false, `FAIL: ${NAME} didn't restart into ${NEW} within ${GIVE_UP_AFTER / 60_000} minutes; its log is ${log}`), GIVE_UP_AFTER)
}

/** Quits the test app with SIGTERM (Electron quits cleanly on it), not Apple Events, which can stop on a permission prompt. */
function quitTestApp() {
  spawnSync('pkill', ['-TERM', '-f', `${NAME}.app/Contents/MacOS/${NAME}`], { stdio: 'ignore' })
}
