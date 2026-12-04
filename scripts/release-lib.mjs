// The decisions behind scripts/release-mac.mjs, as plain functions so they can be tested
// (release-lib.test.ts). Nothing here runs a command or touches the network.

/** The GitHub release that holds the feed files; each version has a release of its own. */
export const FEED_TAG = 'feed'

const USAGE =
  'Use: npm run release -- <patch | minor | major | beta | x.y.z[-beta.n]> [--notes "…" | --notes-file <file>] ' +
  '[--to github | --to <folder> --feed-url <url>] [--ref <commit>] [--no-commit] [--keep]'

const VALUE_FLAGS = ['--notes', '--notes-file', '--to', '--feed-url', '--repo', '--ref', '--name']
const BARE_FLAGS = ['--no-commit', '--keep']

/**
 * npm run release -- <version> [options]
 * @param {string[]} argv
 */
export function parseReleaseArgs(argv) {
  const values = {}
  const bare = new Set()
  const positional = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (VALUE_FLAGS.includes(arg)) {
      const value = argv[++i]
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} needs a value. ${USAGE}`)
      values[arg.slice(2)] = value
    } else if (BARE_FLAGS.includes(arg)) bare.add(arg.slice(2))
    else if (arg.startsWith('-')) throw new Error(`Unknown option ${arg}. ${USAGE}`)
    else positional.push(arg)
  }
  if (positional.length !== 1) throw new Error(`Say which version to release. ${USAGE}`)
  if (values.notes !== undefined && values['notes-file'] !== undefined) throw new Error('Give --notes or --notes-file, not both.')
  const to = values.to ?? 'github'
  if (to !== 'github' && !values['feed-url']) throw new Error(`Publishing to a folder needs --feed-url: the address that folder is served from. ${USAGE}`)
  return {
    version: positional[0],
    to,
    feedUrl: values['feed-url'],
    repo: values.repo,
    ref: values.ref ?? 'HEAD',
    notes: values.notes,
    notesFile: values['notes-file'],
    name: values.name,
    commit: !bare.has('no-commit'),
    keep: bare.has('keep'),
  }
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

/** @param {string} version */
export function parseVersion(version) {
  const match = SEMVER.exec(version.trim().replace(/^v/, ''))
  if (!match) return undefined
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), pre: match[4] ? match[4].split('.') : [] }
}

/** Whether a version is a prerelease (0.2.0-beta.1), which only the beta channel gets. */
export function isPrerelease(version) {
  return (parseVersion(version)?.pre.length ?? 0) > 0
}

/** Semver order: negative when a comes first. A prerelease comes before its release. */
export function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) throw new Error(`Not a version: ${!x ? a : b}`)
  for (const part of ['major', 'minor', 'patch']) if (x[part] !== y[part]) return x[part] - y[part]
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    const pn = /^\d+$/.test(p)
    const qn = /^\d+$/.test(q)
    if (pn && qn && Number(p) !== Number(q)) return Number(p) - Number(q)
    if (pn !== qn) return pn ? -1 : 1
    if (p !== q) return p < q ? -1 : 1
  }
  return 0
}

/**
 * The version to release: given outright, or the next patch, minor, major or beta after the newest
 * of `current` (package.json) and what the feed already has. It must be newer than everything the
 * channel it goes to has published, or installed copies would never take it.
 * @param {string} spec patch | minor | major | beta | x.y.z[-pre]
 * @param {{ current: string, latest?: string, beta?: string }} known
 */
export function nextVersion(spec, { current, latest, beta }) {
  const max = (versions) => versions.filter(Boolean).reduce((a, b) => (compareVersions(a, b) >= 0 ? a : b), '0.0.0')
  const s = parseVersion(max([current, latest].filter((x) => x && !isPrerelease(x))))
  const n = parseVersion(max([current, latest, beta]))
  const core = (v) => `${v.major}.${v.minor}.${v.patch}`
  /** The newest version is a beta of a release still to come (0.3.0-beta.2 after 0.2.0). */
  const betaAhead = n.pre.length > 0 && compareVersions(core(n), core(s)) > 0
  let next
  if (spec === 'patch') next = betaAhead ? core(n) : `${s.major}.${s.minor}.${s.patch + 1}`
  else if (spec === 'minor') next = `${s.major}.${s.minor + 1}.0`
  else if (spec === 'major') next = `${s.major + 1}.0.0`
  else if (spec === 'beta') {
    const counter = betaAhead && n.pre[0] === 'beta' && /^\d+$/.test(n.pre[1] ?? '') ? Number(n.pre[1]) : undefined
    next = counter !== undefined ? `${core(n)}-beta.${counter + 1}` : `${s.major}.${s.minor}.${s.patch + 1}-beta.1`
  } else {
    if (!parseVersion(spec)) throw new Error(`${spec} isn't a version. Give x.y.z, x.y.z-beta.n, patch, minor, major or beta.`)
    next = spec.replace(/^v/, '')
  }
  const rival = isPrerelease(next) ? [latest, beta] : [latest]
  for (const published of rival.filter(Boolean)) {
    if (compareVersions(next, published) <= 0) throw new Error(`${next} isn't newer than ${published}, which the feed already has: installed copies would never take it.`)
  }
  return next
}

/**
 * The channel files to write for a version. A release goes to `latest` and also to `beta`, so beta
 * testers move on to it, unless the beta is already ahead. A prerelease goes to `beta` only.
 * @returns {('latest' | 'beta')[]}
 */
export function channelsFor(version, publishedBeta) {
  if (isPrerelease(version)) return ['beta']
  if (publishedBeta && compareVersions(publishedBeta, version) > 0) return ['latest']
  return ['latest', 'beta']
}

/** The version a channel file names, or undefined for none (no file, or not a feed). */
export function feedVersion(yml) {
  const match = /^version:\s*['"]?([^'"\s]+)['"]?\s*$/m.exec(yml ?? '')
  return match && parseVersion(match[1]) ? match[1] : undefined
}

/** Where installed copies look for releases published to GitHub: the assets of the fixed `feed` release. */
export function githubFeedUrl(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw new Error(`"${repo}" isn't a GitHub owner/name.`)
  return `https://github.com/${repo}/releases/download/${FEED_TAG}`
}

/** The page the website's Download button links to: always the newest non-beta release's dmg. */
export function githubDownloadUrl(repo, dmgName) {
  return `https://github.com/${repo}/releases/latest/download/${dmgName}`
}

/** A version's own release, where its zip and dmg live. */
export function githubAssetUrl(repo, version, file) {
  return `https://github.com/${repo}/releases/download/v${version}/${file}`
}

/**
 * The channel file electron-updater reads (latest-mac.yml, beta-mac.yml). `url` may be relative to
 * the feed (a folder) or absolute (a GitHub release of its own). Strings are written JSON-quoted,
 * which YAML reads as double-quoted scalars.
 * @param {{ version: string, url: string, sha512: string, size: number, releaseDate: string, notes?: string }} info
 */
export function channelYaml({ version, url, sha512, size, releaseDate, notes }) {
  const q = JSON.stringify
  const lines = [
    `version: ${q(version)}`,
    'files:',
    `  - url: ${q(url)}`,
    `    sha512: ${q(sha512)}`,
    `    size: ${size}`,
    `path: ${q(url)}`,
    `sha512: ${q(sha512)}`,
    `releaseDate: ${q(releaseDate)}`,
  ]
  if (notes?.trim()) lines.push(`releaseNotes: ${q(notes.trim())}`)
  return `${lines.join('\n')}\n`
}

/**
 * What a release is built for: one universal app (Apple silicon and Intel), so the website has one
 * download button and electron-updater takes the same zip on every Mac. electron-builder.release.cjs
 * and the helper builds (scripts/native-arch.mjs, SCOP_UNIVERSAL=1) follow it.
 */
export const RELEASE_ARCH = 'universal'

/** A versioned file of a release, as electron-builder names it: Tanomu-0.2.0-universal.zip. */
export function releaseFile(fileName, version, ext) {
  return `${fileName}-${version}-${RELEASE_ARCH}.${ext}`
}

/** The dmg name the website links to, the same for every version: Tanomu.dmg. */
export function stableDmgName(fileName) {
  return `${fileName}.dmg`
}

/** The dmg name Scop's releases used. Links to it on the host still work: they redirect to the newest Tanomu.dmg. */
export const LEGACY_DMG = 'Scop.dmg'

/**
 * The Vercel project that gives releases a home on Alex's domain (release-host/vercel.json). It holds
 * no files, only redirects: `/download` to the newest dmg and `/updates/<file>` to the feed, both
 * on GitHub Releases. Installed copies read the feed at `${host}/updates`, so the files can move
 * (another repo, a bucket) by changing a redirect here, without a new build. Redirects are
 * temporary (307) so browsers and updaters ask again every time. `legacyDmgs` are older names
 * (Scop.dmg) that still lead to the newest dmg.
 * @param {{ repo: string, dmgName: string, home?: string, legacyDmgs?: string[] }} options
 */
export function hostConfig({ repo, dmgName, home, legacyDmgs = [] }) {
  const feed = githubFeedUrl(repo)
  const latest = githubDownloadUrl(repo, dmgName)
  const redirects = [
    { source: '/download', destination: latest, permanent: false },
    ...[dmgName, ...legacyDmgs.filter((name) => name !== dmgName)].map((name) => ({ source: `/${name}`, destination: latest, permanent: false })),
    { source: '/updates/:file', destination: `${feed}/:file`, permanent: false },
  ]
  if (home) redirects.push({ source: '/', destination: home, permanent: false })
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    cleanUrls: true,
    redirects,
    headers: [{ source: '/updates/(.*)', headers: [{ key: 'Cache-Control', value: 'no-store' }] }],
  }
}

/**
 * Every domain the host answers on: `host`, which new builds bake in and the website links to, and
 * `legacyHosts`, which older copies still read their feed from (scop.cucos.zip, baked into Scop
 * 0.1.0), so those can never be dropped.
 * @param {{ host?: string, legacyHosts?: string[] }} config
 */
export function hostDomains(config) {
  return [...new Set([config.host, ...(config.legacyHosts ?? [])].filter(Boolean).map((url) => new URL(url).hostname))]
}

/** The feed address baked into a release: the host's `/updates` when there is one, else GitHub's own. */
export function releaseFeedUrl(config) {
  return config.host ? `${config.host.replace(/\/+$/, '')}/updates` : githubFeedUrl(config.github)
}

/** The link for the website's Download button. */
export function releaseDownloadUrl(config, dmgName) {
  return config.host ? `${config.host.replace(/\/+$/, '')}/download` : githubDownloadUrl(config.github, dmgName)
}
