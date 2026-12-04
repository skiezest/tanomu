#!/usr/bin/env node
/**
 * The download's home on Alex's domain: a Vercel project with no files, only redirects to GitHub
 * Releases (scripts/release-lib.mjs, hostConfig). Releases never touch it; run it only when
 * release.config.json changes (another repo, domain or project).
 *
 *   npm run release:host              rewrite release-host/vercel.json from release.config.json
 *   npm run release:host -- --deploy  and deploy it to production on Vercel (signs in if needed)
 *
 * Every domain (release.config.json's host and legacyHosts) is added to the project by --deploy
 * when it's missing. Never drop a legacy host: copies installed from older builds read their feed there.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { root, say } from './mac-build.mjs'
import { hostConfig, hostDomains, LEGACY_DMG, stableDmgName } from './release-lib.mjs'

const config = JSON.parse(readFileSync(join(root, 'release.config.json'), 'utf8'))
const dir = join(root, 'release-host')
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'vercel.json'), `${JSON.stringify(hostConfig({ repo: config.github, dmgName: stableDmgName('Tanomu'), legacyDmgs: [LEGACY_DMG], home: config.home }), null, 2)}\n`)
say(`Wrote release-host/vercel.json: ${config.host} → github.com/${config.github}`)

if (process.argv.includes('--deploy')) {
  const vercel = (args, options = {}) => execFileSync('vercel', args, { cwd: dir, stdio: 'inherit', ...options })
  if (spawnSync('vercel', ['whoami'], { cwd: dir, stdio: 'ignore' }).status !== 0) {
    say('Signing in to Vercel: a browser window opens.')
    vercel(['login'])
  }
  vercel(['link', '--yes', '--project', config.vercelProject])
  vercel(['deploy', '--prod', '--yes'])
  for (const domain of hostDomains(config)) {
    const listed = spawnSync('vercel', ['domains', 'inspect', domain], { cwd: dir, encoding: 'utf8' })
    if (!`${listed.stdout}${listed.stderr}`.includes(config.vercelProject)) {
      say(`Adding ${domain} to ${config.vercelProject}`)
      vercel(['domains', 'add', domain, config.vercelProject])
    }
  }
  say(`Download: ${config.host}/download · Feed: ${config.host}/updates/latest-mac.yml`)
}
