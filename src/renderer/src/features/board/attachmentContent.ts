import { useEffect, useState } from 'react'
import { attachmentType, isReadable, pdfPageCount, previewOf, type AttachmentPreview } from '@shared/attachment-preview'
import type { Attachment } from '@shared/types'

/** Text files larger than this keep the plain card: a card needs a few lines, not a megabyte. */
const MAX_TEXT_BYTES = 512 * 1024
const MAX_PDF_BYTES = 24 * 1024 * 1024

/* One read per file for the whole session: the same attachment shows on the task, in the thread and in the viewer. */
const texts = new Map<string, Promise<string | undefined>>()
const loaded = new Map<string, string | undefined>()
const pages = new Map<string, Promise<number | undefined>>()

/** The text of an attachment, or undefined when it isn't text, is too big or can't be read. */
export function attachmentText(attachment: Attachment): Promise<string | undefined> {
  if (!isReadable(attachmentType(attachment)) || attachment.size > MAX_TEXT_BYTES) return Promise.resolve(undefined)
  let pending = texts.get(attachment.url)
  if (!pending) {
    pending = fetch(attachment.url)
      .then((response) => (response.ok ? response.text() : undefined))
      .catch(() => undefined)
      .then((text) => {
        loaded.set(attachment.url, text)
        return text
      })
    texts.set(attachment.url, pending)
  }
  return pending
}

/** The attachment's text once read; undefined before that and for files without any. */
export function useAttachmentText(attachment: Attachment): string | undefined {
  const [text, setText] = useState(() => loaded.get(attachment.url))
  useEffect(() => {
    let current = true
    setText(loaded.get(attachment.url))
    void attachmentText(attachment).then((value) => current && setText(value))
    return () => {
      current = false
    }
  }, [attachment])
  return text
}

/** What the card shows: from the name at first, from the text once it's read. */
export function useAttachmentPreview(attachment: Attachment): AttachmentPreview | undefined {
  return previewOf(attachment, useAttachmentText(attachment))
}

export function usePdfPages(attachment: Attachment, enabled: boolean): number | undefined {
  const [count, setCount] = useState<number>()
  useEffect(() => {
    if (!enabled || attachment.size > MAX_PDF_BYTES) return
    let current = true
    let pending = pages.get(attachment.url)
    if (!pending) {
      pending = fetch(attachment.url)
        .then((response) => (response.ok ? response.arrayBuffer() : undefined))
        .then((data) => (data ? pdfPageCount(new Uint8Array(data)) : undefined))
        .catch(() => undefined)
      pages.set(attachment.url, pending)
    }
    void pending.then((value) => current && setCount(value))
    return () => {
      current = false
    }
  }, [attachment, enabled])
  return count
}
