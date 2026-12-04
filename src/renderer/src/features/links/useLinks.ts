import { useCallback, useEffect, useRef, useState } from 'react'
import { findLinks, linkFailure, linkKey, type LinkPreview, type LinkRef } from '@shared/links'
import type { ID } from '@shared/types'
import { bridge } from '@/bridge'
import { useIntegrations } from './integrations'

export interface LinkChip {
  key: string
  ref: LinkRef
  /** connect: the service has no token yet (or it was refused). expired: its sign-in ran out. restricted: signed in, but this page isn't open to it. */
  state: 'loading' | 'ready' | 'connect' | 'expired' | 'restricted' | 'error'
  preview?: LinkPreview
  error?: string
}



/** Pause after typing before links are looked for; a paste shows up on the next tick. */
const PARSE_DELAY_MS = 200

/**
 * Linear, Slack and Notion links in a message being written. Each one is fetched as soon
 * as it appears (once), shown as a chip, and its files travel with the message.
 * A link waiting for a token tries again when that service gets connected.
 */
export function useLinks(text: string, projectId: ID) {
  const [chips, setChips] = useState<Map<string, LinkChip>>(() => new Map())
  const [refs, setRefs] = useState<LinkRef[]>([])
  const pending = useRef(new Map<string, Promise<LinkPreview | undefined>>())
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set())
  const version = useIntegrations((s) => s.version)
  const chipsRef = useRef(chips)
  chipsRef.current = chips

  useEffect(() => {
    const timer = setTimeout(() => setRefs(findLinks(text)), PARSE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [text])

  const put = useCallback((chip: LinkChip) => setChips((current) => new Map(current).set(chip.key, chip)), [])

  const fetchLink = useCallback(
    (ref: LinkRef) => {
      const key = linkKey(ref)
      put({ key, ref, state: 'loading' })
      const promise: Promise<LinkPreview | undefined> = bridge.links.resolve(ref.url, projectId).then(
        (preview) => {
          if (pending.current.get(key) === promise) put({ key, ref, state: 'ready', preview })
          return preview
        },
        (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error)
          if (pending.current.get(key) === promise) put({ key, ref, ...linkFailure(message) })
          return undefined
        },
      )
      pending.current.set(key, promise)
      return promise
    },
    [projectId, put],
  )

  useEffect(() => {
    for (const ref of refs) if (!pending.current.has(linkKey(ref)) && !dismissed.has(linkKey(ref))) void fetchLink(ref)
  }, [refs, dismissed, fetchLink])

  // A service was just connected: links that were waiting on it go again.
  useEffect(() => {
    if (!version) return
    for (const chip of chipsRef.current.values()) if (chip.state === 'connect' || chip.state === 'expired' || chip.state === 'restricted') void fetchLink(chip.ref)
  }, [version, fetchLink])

  const visible = refs.filter((ref) => !dismissed.has(linkKey(ref))).flatMap((ref) => chips.get(linkKey(ref)) ?? [])

  return {
    links: visible,
    /** Leaves a link in the text but doesn't read it. */
    dismiss: (key: string) => setDismissed((current) => new Set(current).add(key)),
    retry: (key: string) => {
      const chip = chips.get(key)
      if (chip) void fetchLink(chip.ref)
    },
    /** Everything the message links to, once fetched (links that failed are left out). Starts any not yet seen. */
    async settle(latestText: string): Promise<LinkPreview[]> {
      const wanted = findLinks(latestText).filter((ref) => !dismissed.has(linkKey(ref)))
      const results = await Promise.all(wanted.map((ref) => pending.current.get(linkKey(ref)) ?? fetchLink(ref)))
      return results.filter((preview): preview is LinkPreview => preview !== undefined)
    },
    clear: () => {
      pending.current.clear()
      setChips(new Map())
      setRefs([])
      setDismissed(new Set())
    },
    busy: visible.some((chip) => chip.state === 'loading'),
  }
}

export type Links = ReturnType<typeof useLinks>
