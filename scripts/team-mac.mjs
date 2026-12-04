#!/usr/bin/env node
/**
 * Builds a Tanomu to hand to teammates directly (Slack, AirDrop, a shared drive): signed with the
 * Developer ID in the login keychain, notarized by Apple and stapled, as a .dmg and a .zip, with no
 * update feed and no "Install from source". A teammate's copy keeps its data in the usual
 * ~/Library/Application Support/Tanomu and doesn't depend on this Mac.
 *
 *   npm run team:mac                     build this checkout's HEAD
 *   npm run team:mac -- main             build a branch, tag or commit (one that has this script)
 *   --skip-notarize                      signed only; teammates then open it through
 *                                        System Settings › Privacy & Security › Open Anyway
 *   --keep                               keep the temporary checkout, to look into a failed build
 *
 * Notarizes with APPLE_ID + APPLE_APP_SPECIFIC_PASSWORD + APPLE_TEAM_ID, or APPLE_API_KEY +
 * APPLE_API_KEY_ID + APPLE_API_ISSUER, or APPLE_KEYCHAIN_PROFILE, and otherwise with the notarytool
 * keychain profile "OpalDeveloperID", saved once per Mac with
 * `xcrun notarytool store-credentials OpalDeveloperID --key <AuthKey.p8> --key-id <id> --issuer <uuid>`.
 *
 * The build runs in a temporary checkout of the commit, never in this folder, for two reasons:
 * only committed code ships, and that checkout gets a real node_modules. An agent's worktree links
 * node_modules to the main checkout's, and electron-builder then leaves every dependency's own
 * dependencies out of the app (1,800 files in app.asar instead of 5,600), so it can't start.
 *
 * Leaves Tanomu-<version>-<commit>-arm64.dmg and .zip in dist-team/, with verification.txt: what
 * codesign, Gatekeeper (spctl) and stapler said about the app, the zip's copy of it and the dmg.
 */
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildAndSign, fail, inCheckout, preflightSigning, resolveCommit, root, say } from './mac-build.mjs'
import { parseArgs } from './team-mac-lib.mjs'

try {
  await main()
} catch (error) {
  console.error(`✗ ${error.message}`)
  process.exitCode = 1
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const { commit, short } = resolveCommit(options.ref)
  const credential = preflightSigning({ skipNotarize: options.skipNotarize })

  await inCheckout({ commit, label: `${options.ref} (${short})`, keep: options.keep, prefix: 'scop-team-' }, (work) => {
    const { dmg, zip, report } = buildAndSign({ work, config: 'electron-builder.team.cjs', output: 'dist-team', credential, env: { SCOP_BUILD_COMMIT: short } })

    const out = join(root, 'dist-team')
    rmSync(out, { recursive: true, force: true })
    mkdirSync(out, { recursive: true })
    for (const file of [dmg, zip]) copyFileSync(file, join(out, file.split('/').pop()))
    const version = JSON.parse(readFileSync(join(work, 'package.json'), 'utf8')).version
    const header = [`Tanomu ${version} from ${options.ref} at ${commit}`, `Built ${new Date().toISOString()}`, '']
    writeFileSync(join(out, 'verification.txt'), [...header, report.text].join('\n') + '\n')

    console.log(`\n${report.text}\n`)
    if (!report.ok) fail(`Some checks failed; see ${join(out, 'verification.txt')}`)
    say(`Done: ${join(out, dmg.split('/').pop())}`)
    say(`      ${join(out, zip.split('/').pop())}`)
    if (!credential) say('Not notarized: teammates open it once through System Settings › Privacy & Security › Open Anyway.')
  })
}
