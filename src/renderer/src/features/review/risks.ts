import type { ChangedFile } from '@shared/review'

/**
 * Cheap warnings for a review, read from file paths and sizes alone: things a
 * reviewer wants to know before reading a line of the diff. Pure.
 */

export interface RiskFlag {
  id: string
  label: string
  /** The files (or task) behind the flag, for its tooltip. */
  detail?: string
  /** "warn" flags deserve a look; "note" flags are context. */
  tone: 'warn' | 'note'
}

/** Another open task's worktree and the files it changed. */
export interface OtherWork {
  key: string
  paths: string[]
}

/** Above this many changed lines (generated files aside) a change is "large". */
export const LARGE_CHANGE_LINES = 800
export const LARGE_CHANGE_FILES = 40

const SOURCE = /\.(ts|tsx|js|jsx|mjs|cjs|swift|m|mm|kt|kts|java|py|rb|go|rs|c|cc|cpp|h|hpp|cs|php|scala|dart|vue|svelte)$/i
const TEST = /(^|\/)(tests?|__tests__|spec|specs|UITests|[A-Za-z]+Tests)\/|[._-](test|spec)\.[a-z]+$|Tests?\.(swift|kt|java)$|_test\.(go|py|rb)$|(^|\/)test_[^/]+\.py$/
const LOCK = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Podfile\.lock|Package\.resolved|Cartfile\.resolved|Cargo\.lock|Gemfile\.lock|poetry\.lock|uv\.lock|composer\.lock|go\.sum|gradle\.lockfile)$/
const MANIFEST = /(^|\/)(package\.json|Podfile|Package\.swift|Cargo\.toml|Gemfile|pyproject\.toml|requirements[^/]*\.txt|go\.mod|build\.gradle(\.kts)?)$/
const MIGRATION = /(^|\/)(migrations?|migrate)\/|\.sql$|(^|\/)schema\.prisma$|\.xcdatamodeld?\//i
const PAYMENT = /payment|paywall|payout|applepay|(^|[^a-z])pay([^a-z]|$)|billing|checkout|stripe|invoice|subscription|purchase|storekit|(^|[^a-z])iap([^a-z]|$)|revenuecat|pricing|refund/i
const SECURITY = /(^|\/)\.env(\.|$)|auth(?!or)|secret|credential|keychain|password|(access|refresh|api)[-_]?(token|key)|\.entitlements$|crypto/i
const CI = /(^|\/)(\.github\/workflows|\.circleci|\.gitlab-ci\.yml|fastlane|bitrise\.yml|Jenkinsfile|\.buildkite)/

const names = (files: ChangedFile[]) => {
  const shown = files.slice(0, 4).map((f) => f.path)
  return files.length > 4 ? `${shown.join(', ')} and ${files.length - 4} more` : shown.join(', ')
}

export function riskFlags(files: ChangedFile[], others: OtherWork[] = []): RiskFlag[] {
  const flags: RiskFlag[] = []
  const add = (id: string, label: string, tone: RiskFlag['tone'], matched: ChangedFile[]) => {
    if (matched.length) flags.push({ id, label, tone, detail: names(matched) })
  }

  const code = files.filter((f) => SOURCE.test(f.path) && !TEST.test(f.path) && !f.generated && f.status !== 'deleted')
  const tests = files.filter((f) => TEST.test(f.path))
  if (code.length && !tests.length) flags.push({ id: 'no-tests', label: 'No tests touched', tone: 'warn', detail: `${code.length} source ${code.length === 1 ? 'file' : 'files'} changed, no test files` })

  add('payments', 'Touches payment code', 'warn', files.filter((f) => PAYMENT.test(f.path)))
  add('security', 'Touches auth or secrets', 'warn', files.filter((f) => SECURITY.test(f.path)))
  add('migrations', 'Database migration', 'warn', files.filter((f) => MIGRATION.test(f.path)))
  add('dependencies', 'Dependencies changed', 'note', files.filter((f) => LOCK.test(f.path) || MANIFEST.test(f.path)))
  add('ci', 'Changes CI', 'note', files.filter((f) => CI.test(f.path)))

  const lines = files.filter((f) => !f.generated).reduce((sum, f) => sum + f.additions + f.deletions, 0)
  if (lines > LARGE_CHANGE_LINES || files.length > LARGE_CHANGE_FILES) {
    flags.push({ id: 'large', label: `Large change · ${lines.toLocaleString('en-US')} lines`, tone: 'warn', detail: `${files.length} files` })
  }

  const mine = new Set(files.flatMap((f) => (f.oldPath ? [f.path, f.oldPath] : [f.path])))
  for (const other of others) {
    const overlap = other.paths.filter((path) => mine.has(path))
    if (overlap.length) {
      flags.push({
        id: `conflict:${other.key}`,
        label: `Overlaps ${other.key}`,
        tone: 'warn',
        detail: `${other.key} also changes ${overlap.slice(0, 4).join(', ')}${overlap.length > 4 ? ` and ${overlap.length - 4} more` : ''}`,
      })
    }
  }
  return flags
}
