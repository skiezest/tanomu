import type { Attachment, ID, ISODate } from './types'

/**
 * Review materials: the things a task puts in front of you to judge its result,
 * beyond its own diff and brief. A diff of a range of commits (one PR of a
 * stack), a file it produced, a link to what it made elsewhere. A review can
 * hold any number, and you can ask the agent for another one mid-review ("show
 * me the diff of #1809 only"); it adds it with `scop_review_material`.
 */
export type ReviewMaterial = MaterialBase & (DiffMaterial | FileMaterial | LinkMaterial)

interface MaterialBase {
  id: ID
  /** What it is, in a few words: "PR #1809 only". Adding one with the same title replaces it. */
  title: string
  /** One line on what to look at in it. */
  note?: string
  createdAt: ISODate
}

export interface DiffMaterial {
  kind: 'diff'
  /** The commit range: what `head` adds on top of where it forks from `base`. */
  base: string
  head: string
  /** The repository folder the refs live in, when it isn't the task's own. */
  repo?: string
}

export interface FileMaterial {
  kind: 'file'
  attachment: Attachment
}

export interface LinkMaterial {
  kind: 'link'
  url: string
}

export const MATERIAL_KINDS = ['diff', 'file', 'link'] as const

/** What the agent passes to `scop_review_material`. */
export interface MaterialArgs {
  kind: (typeof MATERIAL_KINDS)[number]
  title: string
  note?: string
  base?: string
  head?: string
  path?: string
  url?: string
}

/** The material's fields minus what main fills in (id, date, the copied file). */
export type MaterialDraft = { title: string; note?: string } & ({ kind: 'diff'; base: string; head: string } | { kind: 'file'; path: string } | { kind: 'link'; url: string })

/**
 * Checks the agent's arguments. Refs are passed to git as arguments, never
 * through a shell, but one starting with "-" would still read as an option.
 */
export function parseMaterial(args: MaterialArgs): { ok: true; value: MaterialDraft } | { ok: false; problem: string } {
  const title = args.title?.trim()
  if (!title) return { ok: false, problem: 'Give it a title, such as "PR #1809 only".' }
  const note = args.note?.trim() || undefined
  switch (args.kind) {
    case 'diff': {
      const base = args.base?.trim()
      const head = args.head?.trim()
      if (!base || !head) return { ok: false, problem: 'A diff needs `base` and `head`: the branch or commit it starts from and the one it ends at.' }
      const bad = [base, head].find((ref) => !isRef(ref))
      if (bad) return { ok: false, problem: `"${bad}" isn't a branch or commit name.` }
      if (base === head) return { ok: false, problem: '`base` and `head` are the same, so the diff would be empty.' }
      return { ok: true, value: { kind: 'diff', title, note, base, head } }
    }
    case 'file': {
      const path = args.path?.trim()
      if (!path) return { ok: false, problem: 'A file needs `path`.' }
      return { ok: true, value: { kind: 'file', title, note, path } }
    }
    case 'link': {
      const url = args.url?.trim()
      if (!url || !/^https?:\/\/\S+$/i.test(url)) return { ok: false, problem: 'A link needs an http(s) `url`.' }
      return { ok: true, value: { kind: 'link', title, note, url } }
    }
  }
}

const isRef = (ref: string) => /^[^-\s~^:?*[\\][^\s:?*[\\]*$/.test(ref) && !ref.includes('..')

/** The materials with this one added, replacing any with the same title (case aside). */
export function withMaterial(materials: ReviewMaterial[] | undefined, material: ReviewMaterial): ReviewMaterial[] {
  const key = material.title.trim().toLowerCase()
  const kept = (materials ?? []).filter((m) => m.title.trim().toLowerCase() !== key)
  return [...kept, material]
}
