import type { ReactNode } from 'react'
import { Play } from '@/ds/icons'
import { attachmentType, fileBadge, type AttachmentType, type LinearPreview, type SlackPreview } from '@shared/attachment-preview'
import type { AccentName, Attachment, StatusCategory } from '@shared/types'
import { Avatar, StatusIcon, cx } from '@/ds'
import { bridge } from '@/bridge'
import { ServiceGlyph } from '@/features/links/ServiceGlyph'
import { openAttachment } from './AttachmentViewer'
import { openVideo } from './Lightbox'
import { useAttachmentPreview, usePdfPages } from './attachmentContent'
import { formatBytes, shortDate } from './time'
import './AttachmentCard.css'

const STATUS_COLORS: Record<StatusCategory, AccentName> = {
  backlog: 'gray',
  todo: 'gray',
  active: 'yellow',
  input: 'orange',
  review: 'mono',
  done: 'green',
  canceled: 'gray',
}

const TYPE_NAMES: Partial<Record<AttachmentType, string>> = { pdf: 'PDF', video: 'Video', data: 'Data', code: 'Code', markdown: 'Markdown', text: 'Text' }

interface Parts {
  tile: ReactNode
  /** The strong part of the first line: who, which issue, which file. */
  lead: ReactNode
  /** The quiet rest of the first line. */
  meta: string[]
  body?: ReactNode
  mono?: boolean
  /** One line for the compact chip. */
  line: ReactNode
  tooltip: string
}

/**
 * A file that isn't an image, shown by what it is: a Slack message with its
 * author and words, a Linear issue with its status and title, a document or
 * source file with its first lines, a PDF with its page count. `compact` is the
 * one-line chip for composers and thread messages.
 */
export function AttachmentCard({ attachment, compact }: { attachment: Attachment; compact?: boolean }) {
  const type = attachmentType(attachment)
  const preview = useAttachmentPreview(attachment)
  const pdfPages = usePdfPages(attachment, type === 'pdf' && !compact)
  const size = formatBytes(attachment.size)
  const badge = <span className="attachment-card__badge">{type === 'video' ? <Play size={12} /> : fileBadge(attachment.name)}</span>

  let parts: Parts
  if (preview?.type === 'slack') parts = slackParts(preview)
  else if (preview?.type === 'linear') parts = linearParts(preview)
  else if (preview) {
    const lines = `${preview.lines} ${preview.lines === 1 ? 'line' : 'lines'}`
    parts = {
      tile: badge,
      lead: attachment.name,
      meta: [lines, size],
      body: preview.snippet || undefined,
      mono: preview.type !== 'markdown',
      line: attachment.name,
      tooltip: attachment.name,
    }
  } else {
    const facts = [TYPE_NAMES[type] ?? 'File', pdfPages && `${pdfPages} ${pdfPages === 1 ? 'page' : 'pages'}`, size].filter((fact): fact is string => Boolean(fact))
    parts = { tile: badge, lead: attachment.name, meta: [], body: facts.join(' · '), line: attachment.name, tooltip: attachment.name }
  }

  const open = () => {
    if (type === 'video') openVideo(attachment)
    else if (preview) openAttachment(attachment)
    // Nothing to read in the app: show where the file is.
    else void bridge.files.reveal(attachment.url)
  }

  if (compact) {
    return (
      <button type="button" className={cx('attachment-chip', `attachment-chip--${preview?.type ?? type}`)} title={parts.tooltip} onClick={open}>
        <span className="attachment-chip__glyph">{parts.tile}</span>
        <span className="attachment-chip__label">{parts.line}</span>
        {!preview || (preview.type !== 'slack' && preview.type !== 'linear') ? <span className="attachment-chip__meta">{size}</span> : null}
      </button>
    )
  }

  return (
    <button type="button" className={cx('attachment-card', `attachment-card--${preview?.type ?? type}`)} title={parts.tooltip} onClick={open}>
      <span className="attachment-card__tile">{parts.tile}</span>
      <span className="attachment-card__text">
        <span className="attachment-card__head">
          <span className="attachment-card__lead">{parts.lead}</span>
          {parts.meta.length > 0 && <span className="attachment-card__meta">{parts.meta.join(' · ')}</span>}
        </span>
        {parts.body && <span className={cx('attachment-card__body', parts.mono && 'attachment-card__body--mono')}>{parts.body}</span>}
      </span>
    </button>
  )
}

function slackParts(preview: SlackPreview): Parts {
  const thread = preview.messages ? `${preview.messages} ${preview.messages === 1 ? 'message' : 'messages'}` : undefined
  const meta = [preview.author ? preview.where : undefined, preview.at && shortDate(preview.at), thread].filter((fact): fact is string => Boolean(fact))
  const glyph = <ServiceGlyph service="slack" size={11} />
  return {
    tile: preview.author ? (
      <span className="attachment-card__person">
        <Avatar name={preview.author} size={28} />
        <span className="attachment-card__service">{glyph}</span>
      </span>
    ) : (
      <span className="attachment-card__badge">{glyph}</span>
    ),
    lead: preview.author || preview.where,
    meta,
    body: preview.text || 'Slack message',
    line: (
      <>
        <span className="attachment-chip__strong">{preview.author || preview.where}</span>
        {preview.text && ` ${preview.text}`}
      </>
    ),
    tooltip: `Slack · ${preview.where}${preview.author ? ` · ${preview.author}` : ''}`,
  }
}

function linearParts(preview: LinearPreview): Parts {
  const status = <StatusIcon category={preview.category} color={STATUS_COLORS[preview.category]} size={14} />
  return {
    tile: <span className="attachment-card__badge">{status}</span>,
    lead: <span className="attachment-card__id">{preview.identifier}</span>,
    meta: [preview.status, preview.priority, preview.assignee].filter((fact): fact is string => Boolean(fact)),
    body: preview.title,
    line: (
      <>
        <span className="attachment-chip__strong">{preview.identifier}</span> {preview.title}
      </>
    ),
    tooltip: `Linear · ${preview.identifier} ${preview.title}`,
  }
}
