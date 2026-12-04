import type { ChangedFile } from '@shared/review'

/**
 * Files you've read, the way a pull request tracks them: a viewed file folds
 * away, and it comes back if its content changes after you viewed it. The mark
 * is the file's signature at the time, so "changed since viewed" falls out.
 * Groups let you clear a whole kind of file (tests, docs, a file type) at once.
 */

export type ViewedState = 'unviewed' | 'viewed' | 'changed'

export const viewedState = (file: Pick<ChangedFile, 'path' | 'signature'>, viewed: Record<string, string>): ViewedState =>
  !(file.path in viewed) ? 'unviewed' : viewed[file.path] === file.signature ? 'viewed' : 'changed'

export interface FileGroup {
  id: string
  label: string
  paths: string[]
}

const KINDS: { id: string; label: string; test: (file: ChangedFile) => boolean }[] = [
  { id: 'deleted', label: 'Deleted files', test: (f) => f.status === 'deleted' },
  { id: 'generated', label: 'Generated', test: (f) => f.generated },
  {
    id: 'tests',
    label: 'Tests',
    test: (f) => /(^|\/)(tests?|__tests__|specs?|[A-Za-z]+Tests)\//.test(f.path) || /[._-](test|spec)\.[a-z]+$/i.test(f.path) || /Tests?\.swift$/.test(f.path),
  },
  { id: 'docs', label: 'Docs', test: (f) => /\.(md|mdx|markdown|txt|rst)$/i.test(f.path) || /(^|\/)docs?\//.test(f.path) },
]

export const extensionOf = (path: string) => {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot) : name
}

/** Tests and docs, which a reviewer reads after the code (see the rail's split). */
export const isTest = (file: ChangedFile) => KINDS.find((k) => k.id === 'tests')!.test(file)
export const isDoc = (file: ChangedFile) => !isTest(file) && KINDS.find((k) => k.id === 'docs')!.test(file)

/** Kinds first (only those present), then file types by how many files they cover. */
export function fileGroups(files: ChangedFile[]): FileGroup[] {
  const kinds = KINDS.map((kind) => ({ id: `kind:${kind.id}`, label: kind.label, paths: files.filter(kind.test).map((f) => f.path) })).filter((g) => g.paths.length)
  const byType = new Map<string, string[]>()
  for (const file of files) {
    const type = extensionOf(file.path)
    byType.set(type, [...(byType.get(type) ?? []), file.path])
  }
  const types = [...byType.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([type, paths]) => ({ id: `type:${type}`, label: type, paths }))
  return [...kinds, ...types]
}

const storageKey = (taskId: string) => `scop.review.viewed:${taskId}`

export function loadViewed(taskId: string | undefined): Record<string, string> {
  if (!taskId) return {}
  try {
    const raw = localStorage.getItem(storageKey(taskId))
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {}
  } catch {
    return {}
  }
}

export function saveViewed(taskId: string, viewed: Record<string, string>): void {
  try {
    if (Object.keys(viewed).length) localStorage.setItem(storageKey(taskId), JSON.stringify(viewed))
    else localStorage.removeItem(storageKey(taskId))
  } catch {
    // Storage is a convenience: without it, marks last as long as the review is open.
  }
}
