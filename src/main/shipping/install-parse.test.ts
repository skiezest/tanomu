import { test } from 'node:test'
import assert from 'node:assert/strict'
import { advance, failureFor, findInstallHelper, installEnv, parseCommits, parseSourceRecord, readInstallLine } from './install-parse'

test('reads the install script’s steps', () => {
  assert.deepEqual(readInstallLine('› Typecheck and tests'), { step: 'checks' })
  assert.deepEqual(readInstallLine('› Building'), { step: 'build' })
  assert.deepEqual(readInstallLine('› Signing ad hoc'), { step: 'sign' })
  assert.deepEqual(readInstallLine('› Signing with Developer ID Application: Example Corp (ABCDE12345)'), { step: 'sign' })
  assert.deepEqual(readInstallLine('› Quitting the running Tanomu (812, 813); its agents are recorded and resume after the restart'), { step: 'quit' })
  // The first install after the rename quits the Scop it replaces.
  assert.deepEqual(readInstallLine('› Quitting the running Scop (812); its agents are recorded and resume after the restart'), { step: 'quit' })
  assert.deepEqual(readInstallLine('› Installing to /Applications/Tanomu.app'), { step: 'swap' })
  assert.deepEqual(readInstallLine('› Opening the new build'), { step: 'open' })
  assert.deepEqual(readInstallLine('› Installed.'), { installed: true })
})

test('finds the helper the script hands over to, from Tanomu or from an agent', () => {
  assert.deepEqual(readInstallLine('› Handed over to a helper (pid 4242): it waits for running agents, quits Tanomu, swaps the app and reopens it.'), { step: 'wait', helper: 4242 })
  assert.deepEqual(readInstallLine('› Running inside this Tanomu, so a helper (pid 77) finishes the install on its own: it waits'), { step: 'wait', helper: 77 })
})

test('reads how many agents it waits for, and the restart notice', () => {
  assert.deepEqual(readInstallLine('› 1 agent is mid-run; checking again in a minute (or pass --now)'), { step: 'wait', agents: 1 })
  assert.deepEqual(readInstallLine('› 3 other agents are mid-run; checking again in a minute (or pass --now)'), { step: 'wait', agents: 3 })
  assert.deepEqual(readInstallLine('› Not waiting for agents any longer; they resume after the restart'), { step: 'wait', agents: 0 })
  assert.deepEqual(readInstallLine('› Restarting Tanomu in 10s'), { step: 'notice', notice: 10 })
  assert.deepEqual(readInstallLine('› Restarting Scop in 10s'), { step: 'notice', notice: 10 })
})

test('keeps tool output and failures, without colour codes', () => {
  assert.deepEqual(readInstallLine('\x1b[32m✔\x1b[39m parses porcelain worktree lists (0.4ms)\r'), { output: '✔ parses porcelain worktree lists (0.4ms)' })
  assert.deepEqual(readInstallLine('✗ Tanomu did not quit within three minutes. Nothing was replaced.'), { failure: 'Tanomu did not quit within three minutes. Nothing was replaced.' })
  assert.deepEqual(readInstallLine('   '), {})
  assert.deepEqual(readInstallLine('› Progress: /Users/a/Library/Logs/Tanomu/install.log'), {})
  assert.equal(readInstallLine('x'.repeat(400)).output?.length, 160)
})

test('marks the tools’ errors, so a failure can name the first one', () => {
  assert.deepEqual(readInstallLine('src/main/index.ts(12,3): error TS2322: Type \'string\' is not assignable to type \'number\'.'), {
    output: 'src/main/index.ts(12,3): error TS2322: Type \'string\' is not assignable to type \'number\'.',
    problem: true,
  })
  assert.equal(readInstallLine('✖ merges a task branch into main (31ms)').problem, true)
  assert.equal(readInstallLine('  ⨯ cannot find module').problem, true)
  assert.equal(readInstallLine('npm error code 2').problem, undefined)
  assert.equal(readInstallLine('✔ merges a task branch into main (31ms)').problem, undefined)
})

test('a new step clears the last one’s output; the notice gets a deadline', () => {
  const start = { kind: 'running' as const, step: 'checks' as const, startedAt: '2026-11-17T10:00:00.000Z' }
  const testing = advance(start, { output: '✔ parses lines' })
  assert.equal(testing.line, '✔ parses lines')
  const building = advance(testing, { step: 'build' })
  assert.deepEqual(building, { kind: 'running', step: 'build', startedAt: start.startedAt })
  const waiting = advance(advance(building, { step: 'wait', helper: 9 }), { step: 'wait', agents: 2 })
  assert.deepEqual(waiting, { kind: 'running', step: 'wait', agents: 2, startedAt: start.startedAt })
  const notice = advance(waiting, { step: 'notice', notice: 10 }, new Date('2026-11-17T10:05:00.000Z'))
  assert.equal(notice.restartAt, '2026-11-17T10:05:10.000Z')
  assert.equal(notice.agents, undefined)
})

test('says what failed when the script died without a message of its own', () => {
  assert.match(failureFor('checks'), /typecheck or the tests/)
  assert.match(failureFor('swap'), /Tanomu \(previous\)\.app/)
})

test('reads the build’s record of where it came from', () => {
  const json = JSON.stringify({ checkout: '/Users/a/scop', commit: '9c858c5f17267f82f39167459c7356ed42cc20dc', branch: 'main', dirty: false, builtAt: '2026-11-17T14:00:00.000Z' })
  assert.deepEqual(parseSourceRecord(json), {
    checkout: '/Users/a/scop',
    built: { commit: '9c858c5f17267f82f39167459c7356ed42cc20dc', branch: 'main', dirty: false, at: '2026-11-17T14:00:00.000Z' },
  })
  assert.equal(parseSourceRecord('{"checkout":"/x","commit":"not a sha"}'), undefined)
  assert.equal(parseSourceRecord('nope'), undefined)
})

test('parses commit lists', () => {
  assert.deepEqual(parseCommits('9c858c5\tInstall from a Scop task: hand the swap\n30d35b5\tMerge branch \'drag-drop\'\n'), [
    { sha: '9c858c5', subject: 'Install from a Scop task: hand the swap' },
    { sha: '30d35b5', subject: 'Merge branch \'drag-drop\'' },
  ])
  assert.deepEqual(parseCommits(''), [])
})

test('runs the installer without a development build’s environment', () => {
  const env = installEnv({ PATH: '/opt/homebrew/bin:/usr/bin', HOME: '/Users/a', NODE_ENV: 'development', ELECTRON_RENDERER_URL: 'http://localhost:5173', npm_lifecycle_event: 'dev', VITE_X: '1' })
  assert.deepEqual(env, { PATH: '/opt/homebrew/bin:/usr/bin', HOME: '/Users/a' })
})

test('finds the helper a task’s agent left waiting to replace this Tanomu, and nothing else', () => {
  const ps = [
    '  412 /Applications/Tanomu.app/Contents/MacOS/Tanomu',
    '24605 /opt/homebrew/bin/node /Users/a/scop/scripts/install-tanomu.mjs --from /Users/a/scop/dist/mac-arm64/Tanomu.app --app /Applications/Tanomu.app --data /Users/a/Library/Application Support/Tanomu --swap --own-run',
    '24610 node /Users/a/scop/scripts/install-tanomu.mjs --skip-checks',
  ].join('\n')
  assert.equal(findInstallHelper(ps, '/Applications/Tanomu.app'), 24605)
  // Started under the script's old name, as a Scop from before the rename does.
  assert.equal(findInstallHelper('9 node /x/scripts/install-scop.mjs --from /b --app /Applications/Scop.app --swap', '/Applications/Scop.app'), 9)
  // A helper for a Scop installed elsewhere, or the build script itself, is not this copy's.
  assert.equal(findInstallHelper(ps, '/Users/a/Applications/Scop.app'), undefined)
  assert.equal(findInstallHelper('24610 node /Users/a/scop/scripts/install-scop.mjs --app /Applications/Scop.app', '/Applications/Scop.app'), undefined)
  // The bundle path can have spaces; the app's own name with a suffix doesn't count.
  assert.equal(findInstallHelper('7 node /x/scripts/install-scop.mjs --from /b --app /Applications/Scop Beta.app --swap', '/Applications/Scop Beta.app'), 7)
  assert.equal(findInstallHelper('7 node /x/scripts/install-scop.mjs --from /b --app /Applications/Scop.app.old --swap', '/Applications/Scop.app'), undefined)
})
