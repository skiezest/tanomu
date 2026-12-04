import { create } from 'zustand'
import { ArrowUpRight, FolderOpen, X } from '@/ds/icons'
import { SERVICE_NAMES } from '@shared/links'
import type { Attachment } from '@shared/types'
import { Button, Dialog, IconButton, Spinner } from '@/ds'
import { bridge } from '@/bridge'
import { Markdown } from './Markdown'
import { useAttachmentPreview, useAttachmentText } from './attachmentContent'
import './AttachmentViewer.css'

const useViewer = create<{ attachment?: Attachment }>(() => ({}))

/** Opens a text attachment to read: a Slack thread, a Linear issue, a document, a source file. */
export const openAttachment = (attachment: Attachment) => useViewer.setState({ attachment })
const close = () => useViewer.setState({ attachment: undefined })

/** Rendered once, by the app shell. */
export function AttachmentViewer() {
  const attachment = useViewer((s) => s.attachment)
  return (
    <Dialog open={!!attachment} onClose={close} size="lg" label={attachment?.name ?? 'Attachment'}>
      {attachment && <Content attachment={attachment} />}
    </Dialog>
  )
}

function Content({ attachment }: { attachment: Attachment }) {
  const text = useAttachmentText(attachment)
  const preview = useAttachmentPreview(attachment)
  const source = preview && (preview.type === 'slack' || preview.type === 'linear') ? preview : undefined
  const title = preview?.type === 'slack' ? `Slack · ${preview.where}` : preview?.type === 'linear' ? `${preview.identifier} ${preview.title}` : attachment.name
  const rendered = preview?.type === 'slack' || preview?.type === 'linear' || preview?.type === 'markdown'
  return (
    <>
      <header className="attachment-viewer__header">
        <span className="attachment-viewer__title">{title}</span>
        {source?.url && (
          <Button size="sm" variant="ghost" icon={<ArrowUpRight />} onClick={() => window.open(source.url, '_blank', 'noreferrer')}>
            Open in {SERVICE_NAMES[source.type]}
          </Button>
        )}
        {bridge.platform !== 'web' && <IconButton size="sm" icon={<FolderOpen />} label="Show in Finder" onClick={() => void bridge.files.reveal(attachment.url)} />}
        <IconButton size="sm" icon={<X />} label="Close" shortcut="Esc" onClick={close} />
      </header>
      <div className="attachment-viewer__body">
        {text === undefined ? (
          <div className="attachment-viewer__loading">
            <Spinner size={14} />
          </div>
        ) : rendered ? (
          <Markdown text={text} />
        ) : (
          <pre className="attachment-viewer__source">{text}</pre>
        )}
      </div>
    </>
  )
}
