import { memo, useMemo } from 'react'
import { Marked } from 'marked'
import { cx } from '@/ds'
import { openLightboxIn } from './Lightbox'
import { codeBlockHtml, copyFromButton } from './codeBlock'
import './codeBlock.css'
import './Markdown.css'

/**
 * Markdown from people and agents. Raw HTML is shown as text and only safe URL
 * schemes become links or images: agent output is untrusted.
 */
const md = new Marked({ gfm: true, breaks: true, async: false })
/** The same, without images: for snippets, which must not load anything from outside themselves. */
const contained = new Marked({ gfm: true, breaks: true, async: false })

const renderer = {
  html({ text }) {
    return escapeHtml(text)
  },
  code({ text, lang }) {
    return codeBlockHtml(text, lang)
  },
  link({ href, title, tokens }) {
    const text = this.parser.parseInline(tokens)
    if (!isSafeUrl(href, linkSchemes)) return text
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : ''
    return `<a href="${escapeHtml(href)}"${titleAttr} target="_blank" rel="noreferrer">${text}</a>`
  },
  image({ href, text }) {
    if (!isSafeUrl(href, imageSchemes)) return escapeHtml(text)
    return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}" loading="lazy" />`
  },
} satisfies Parameters<Marked['use']>[0]['renderer']

md.use({ renderer })
contained.use({ renderer: { ...renderer, image: ({ text }) => escapeHtml(text) } })

const linkSchemes = ['http:', 'https:', 'mailto:']
const imageSchemes = ['http:', 'https:', 'data:', 'blob:', 'scop-file:']

function isSafeUrl(href: string, schemes: string[]): boolean {
  try {
    return schemes.includes(new URL(href, 'https://relative.invalid').protocol)
  } catch {
    return false
  }
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

interface MarkdownProps {
  text: string
  className?: string
  /** One line of inline markdown (code spans, emphasis, links) without block wrappers. */
  inline?: boolean
  /** Images show as their alt text, so nothing is fetched from outside (snippets). */
  noImages?: boolean
}

export const Markdown = memo(function Markdown({ text, className, inline, noImages }: MarkdownProps) {
  const html = useMemo(() => {
    const parser = noImages ? contained : md
    return (inline ? parser.parseInline(text) : parser.parse(text)) as string
  }, [text, inline, noImages])
  const Tag = inline ? 'span' : 'div'
  return (
    <Tag
      className={cx('board-markdown', inline && 'board-markdown--inline', className)}
      dangerouslySetInnerHTML={{ __html: html }}
      onMouseDown={(event: React.MouseEvent<HTMLElement>) => {
        // Pressing the copy button moves neither the focus nor a selection.
        if ((event.target as HTMLElement).closest('.code-copy')) event.preventDefault()
      }}
      onClick={(event: React.MouseEvent<HTMLElement>) => {
        const target = event.target as HTMLElement
        const copy = target.closest<HTMLElement>('.code-copy')
        if (copy) {
          // Markdown also sits inside cards and rows that act on a click.
          event.preventDefault()
          event.stopPropagation()
          void copyFromButton(copy, copy.parentElement?.querySelector('pre')?.textContent ?? '')
          return
        }
        // An image inside a link follows the link.
        if (!(target instanceof HTMLImageElement) || target.closest('a')) return
        event.preventDefault()
        openLightboxIn(target, event.currentTarget)
      }}
    />
  )
})
