import { BRAND_PATHS } from './brandPaths'

/** Catalog ids and claude.ai names whose mark is under another key ("Jira and Confluence" is Atlassian's). */
const ALIASES: Record<string, string> = {
  'app-store-connect': 'appstore',
  'app store connect': 'appstore',
  'jira and confluence': 'atlassian',
  confluence: 'atlassian',
  'google drive': 'googledrive',
}

/** What stands in for a service without a mark: a glyph from Tanomu's set, or its initial. */
export type Fallback = 'build' | 'docs' | 'command' | 'url' | 'letter'

const FALLBACKS: Record<string, Fallback> = { xcodebuild: 'build', context7: 'docs' }

/**
 * The mark a connector shows, by catalog id or by the name claude.ai gives it ("Slack", "Google Drive"). Unknown names
 * get a fallback: a custom server's command or URL glyph, else its initial.
 */
export function connectorMark(key: string, custom?: { url: boolean }): { brand: string } | { fallback: Fallback; letter: string } {
  const name = key.trim().toLowerCase()
  const brand = ALIASES[name] ?? name.replace(/[^a-z0-9]/g, '')
  if (!custom && brand in BRAND_PATHS) return { brand }
  const letter = (key.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase()
  if (custom) return { fallback: custom.url ? 'url' : 'command', letter }
  return { fallback: FALLBACKS[name] ?? 'letter', letter }
}

/** A custom server's target is a URL's host ("mcp.example.com") or a command line ("npx -y some-mcp"). */
export const customKind = (target: string): { url: boolean } => ({ url: /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i.test(target.trim()) })
