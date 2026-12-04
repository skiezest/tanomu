#!/usr/bin/env node
/**
 * Builds Tanomu from this checkout and installs it, without cutting off agents mid-run.
 *
 *   node scripts/install-tanomu.mjs          typecheck, test, build, wait for agents, swap, relaunch
 *   --skip-checks     build without typecheck and tests
 *   --from <app>      install this already built Tanomu.app instead of building
 *   --app <path>      where to install (default /Applications/Tanomu.app)
 *   --data <dir>      the installed app's data folder, for its agent ledger (default ~/Library/Application Support/Tanomu)
 *   --now             don't wait for running agents: Tanomu resumes them after the restart
 *   --no-launch       leave the new build closed
 *   --by-app          started by Tanomu itself (Settings › About › Install), not by one of its agents
 *
 * The previous app is kept next to the new one as "Tanomu (previous).app" for a quick rollback.
 *
 * Tanomu was called Scop until SCP-83 (scripts/install-scop.mjs still runs this). The first install after the
 * rename quits Scop.app, installs Tanomu.app beside it and keeps Scop as "Scop (previous).app"; Tanomu then moves
 * Scop's data folder to its own on first launch (src/main/data-move.ts). install-lib.mjs decides which is which.
 *
 * Run by an agent inside the app being replaced, the script would die with that agent the moment
 * the app quits, halfway through the swap. So there it builds, then hands the swap to a helper process
 * of its own (output in ~/Library/Logs/<app>/install.log) and returns: the helper waits for the other
 * agents, gives this one a moment to report, quits the app, swaps and relaunches. Tanomu then resumes the agent.
 *
 * Whichever process is waiting for agents stops waiting on SIGUSR2, which is how the app’s "Restart now" skips the wait.
 * Each build records the checkout and commit it came from in Contents/Resources/build-source.json, so the installed
 * app can show what it was built from and offer to install what the checkout has since.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { codesignArgs, installTargets, previousOf, signingIdentity } from './install-lib.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name, fallback) => {
  const at = args.indexOf(name)
  return at >= 0 && args[at + 1] ? resolve(args[at + 1].replace(/^~(?=\/)/, homedir())) : fallback
}

const requested = option('--app', '/Applications/Tanomu.app')
const support = join(homedir(), 'Library', 'Application Support')
// Before Tanomu's first launch its agents are still in Scop's folder (afterwards that path links to Tanomu's).
const data = option('--data', existsSync(join(support, 'Tanomu')) ? join(support, 'Tanomu') : join(support, 'Scop'))
const from = option('--from', undefined)
const WAIT_MS = 60_000
/** Inside the app: how long the agent that asked gets to say so on its task before the app quits. */
const REPORT_MS = 20_000
/** Started from the app's Install button: the notice it shows before it quits, with Cancel and Restart now. */
const NOTICE_MS = 10_000
/** Set on the helper that carries out the swap on its own, away from the agent that started it. */
const helper = flag('--swap')
/** SIGUSR2: stop waiting for running agents and go ahead (they resume after the restart). */
let hurry = flag('--now')
/** Restart now was pressed (rather than --now passed): skip the agent's moment to report too. */
let hurried = false
let wake = () => {}
process.on('SIGUSR2', () => {
  hurry = hurried = true
  wake()
})
const QUIT_TIMEOUT_MS = 3 * 60_000

const say = (text) => console.log(`› ${text}`)
const sh = (command, commandArgs, options = {}) => execFileSync(command, commandArgs, { stdio: 'inherit', cwd: root, ...options })

if (!requested.endsWith('.app')) fail(`--app must be a .app bundle, got ${requested}`)

let built = from
if (helper && !built) fail('--swap needs --from <app>')
if (!built) {
  if (!flag('--skip-checks')) {
    say('Typecheck and tests')
    sh('npm', ['run', 'typecheck'])
    sh('npm', ['test'])
  }
  say('Building')
  sh('npm', ['run', 'dist:mac'])
  built = join(root, 'dist', 'mac-arm64', 'Tanomu.app')
  recordSource(join(built, 'Contents', 'Resources', 'build-source.json'))
}
if (!existsSync(join(built, 'Contents', 'Info.plist'))) fail(`No built app at ${built}`)
if (!helper) sign(built)

// The bundle to install and the ones it replaces: Tanomu.app, and Scop.app on the first install after the rename.
const { app, retire } = installTargets(requested, built, existsSync)
const bundles = [app, ...retire]
const newName = nameOf(app)
/** What the running app calls itself, for the lines a person (or that app's Install screen) reads. */
const runningName = () => nameOf(bundles.find((bundle) => pidsOf(bundle).length) ?? retire[0] ?? app)

// The agent that runs this inside the app is itself one of the running agents, and goes down with it.
const inside = !helper && bundles.some(insideApp)
if (inside) {
  const { log, pid } = handOver()
  const name = runningName()
  if (flag('--by-app')) {
    say(`Handed over to a helper (pid ${pid}): it waits for running agents${flag('--now') ? ' (skipped: --now)' : ''}, quits ${name}, swaps the app and reopens it.`)
  } else {
    say(`Running inside this ${name}, so a helper (pid ${pid}) finishes the install on its own: it waits for other agents${flag('--now') ? ' (skipped: --now)' : ''}, quits ${name} in about ${REPORT_MS / 1000}s, swaps the app and reopens it.`)
    say(`${newName} resumes this task after the restart.`)
  }
  say(`Progress: ${log}`)
  process.exit(0)
}

// The helper's own agent still counts as running, so one is as idle as it gets.
if (!hurry) await waitForIdleAgents(flag('--own-run') ? 1 : 0)
if (flag('--own-run') && !hurried) await pause(REPORT_MS)
else if (flag('--by-app') && runningPids().length && !hurry) {
  say(`Restarting ${runningName()} in ${NOTICE_MS / 1000}s`)
  await pause(NOTICE_MS)
}

for (const bundle of bundles) {
  const running = pidsOf(bundle)
  if (!running.length) continue
  const name = nameOf(bundle)
  say(`Quitting the running ${name} (${running.join(', ')}); its agents are recorded and resume after the restart`)
  spawnSync('osascript', ['-e', `tell application (POSIX file ${JSON.stringify(bundle)} as text) to quit`], { stdio: 'inherit' })
  const deadline = Date.now() + QUIT_TIMEOUT_MS
  while (pidsOf(bundle).length && Date.now() < deadline) await sleep(500)
  if (pidsOf(bundle).length) fail(`${name} did not quit within three minutes. Nothing was replaced.`)
}

// Each replaced bundle stays next to the new one as "<name> (previous).app", for a rollback.
const kept = []
for (const bundle of bundles.filter((path) => existsSync(path))) {
  const previous = previousOf(bundle)
  rmSync(previous, { recursive: true, force: true })
  renameSync(bundle, previous)
  kept.push([bundle, previous])
}
say(`Installing to ${app}`)
try {
  sh('ditto', [built, app])
} catch (error) {
  for (const [bundle, previous] of kept) if (existsSync(previous) && !existsSync(bundle)) renameSync(previous, bundle)
  throw error
}
// The Scop kept at the switch has served its turn once Tanomu has a previous build of its own.
const oldPrevious = previousOf(join(dirname(app), 'Scop.app'))
if (!retire.length && existsSync(previousOf(app)) && existsSync(oldPrevious)) rmSync(oldPrevious, { recursive: true, force: true })

if (!flag('--no-launch')) {
  say('Opening the new build')
  sh('open', [app])
}
say('Installed.')

/**
 * Signs with a certificate when this Mac has one, so the keychain knows each new build as the same app
 * and doesn't ask for its Safe Storage key after every install (install-lib.mjs explains). Ad hoc otherwise.
 */
function sign(bundle) {
  const found = spawnSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' })
  const identity = signingIdentity(found.stdout ?? '', process.env)
  if (identity) {
    say(`Signing with ${identity.name}`)
    const signed = spawnSync('codesign', codesignArgs(bundle, identity), { stdio: 'inherit', cwd: root })
    if (signed.status === 0) return
    say(`Couldn’t sign with ${identity.name}; signing ad hoc instead, so macOS will ask for the keychain again after this install`)
  } else {
    say('Signing ad hoc')
  }
  sh('codesign', codesignArgs(bundle, undefined))
}

/** Agent runs the app is in the middle of, from its ledger (src/main/agent/run-ledger.ts). */
function runningAgents() {
  try {
    const runs = JSON.parse(readFileSync(join(data, 'agent-runs.json'), 'utf8'))
    return Array.isArray(runs) ? runs.length : 0
  } catch {
    return 0
  }
}

async function waitForIdleAgents(own = 0) {
  for (let count = runningAgents() - own; count > 0 && runningPids().length && !hurry; count = runningAgents() - own) {
    say(`${count} ${own ? 'other ' : ''}agent${count === 1 ? ' is' : 's are'} mid-run; checking again in a minute (or pass --now)`)
    await pause(WAIT_MS)
  }
  if (hurry && runningAgents() - own > 0) say('Not waiting for agents any longer; they resume after the restart')
}

/** What the installed app shows in Settings › About: where it was built from, so it can offer what the checkout has since. */
function recordSource(file) {
  const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  try {
    const source = {
      checkout: root,
      commit: git('rev-parse', 'HEAD'),
      branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
      dirty: git('status', '--porcelain', '--untracked-files=no') !== '',
      builtAt: new Date().toISOString(),
    }
    writeFileSync(file, `${JSON.stringify(source, null, 2)}\n`)
  } catch {
    say('Not a git checkout, so the build doesn’t record where it came from')
  }
}

/** Whether this script descends from a process of this bundle: an agent of the app being replaced started it. */
function insideApp(bundle) {
  for (let pid = process.ppid, hops = 0; pid > 1 && hops < 40; hops++) {
    const result = spawnSync('ps', ['-o', 'ppid=,command=', '-p', String(pid)], { encoding: 'utf8' })
    const match = result.stdout.trim().match(/^(\d+)\s+(.*)$/s)
    if (!match) return false
    if (match[2].includes(`${bundle}/Contents/`)) return true
    pid = Number(match[1])
  }
  return false
}

/**
 * Starts the swap in a process group of its own, so quitting the app (which stops its agents and their children) leaves it running.
 * The log is the running app's (~/Library/Logs/Scop during the switch), which its Install screen follows, and the helper
 * keeps this script's name and --app, by which that screen finds it.
 */
function handOver() {
  const logs = join(homedir(), 'Library', 'Logs', runningName())
  mkdirSync(logs, { recursive: true })
  const log = join(logs, 'install.log')
  const out = openSync(log, 'a')
  // The app's own Install button has no agent run to discount or give time to report; the helper gives a notice instead.
  const own = flag('--by-app') ? ['--by-app'] : ['--own-run']
  const pass = ['--from', built, '--app', requested, '--data', data, '--swap', ...own, ...['--now', '--no-launch'].filter(flag)]
  const script = process.argv[1] ? resolve(process.argv[1]) : fileURLToPath(import.meta.url)
  const child = spawn(process.execPath, [script, ...pass], { detached: true, stdio: ['ignore', out, out], cwd: homedir() })
  child.unref()
  return { log, pid: child.pid }
}

/** Processes running from this bundle, so a copy installed elsewhere is never touched. */
function pidsOf(bundle) {
  const result = spawnSync('pgrep', ['-f', `${bundle}/Contents/MacOS/`], { encoding: 'utf8' })
  return result.stdout.split('\n').filter(Boolean)
}

function runningPids() {
  return bundles.flatMap(pidsOf)
}

function nameOf(bundle) {
  return basename(bundle, '.app')
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms))
}

/** A sleep that SIGUSR2 cuts short. */
function pause(ms) {
  return new Promise((done) => {
    const timer = setTimeout(done, ms)
    wake = () => {
      clearTimeout(timer)
      done()
    }
  })
}

function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}
