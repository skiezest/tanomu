import { useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Paperclip, Plus, X } from '@/ds/icons'
import type { Attachment } from '@shared/types'
import { IconButton, cx, spring } from '@/ds'
import { attachmentType } from '@shared/attachment-preview'
import { VideoPlayer, VideoThumb } from '@/features/video'
import { AttachmentCard } from './AttachmentCard'
import { openLightbox, openVideo } from './Lightbox'
import './Attachments.css'

const isImage = (a: Attachment) => a.kind !== 'file' || a.mime.startsWith('image/')
const isVideo = (a: Attachment) => !isImage(a) && attachmentType(a) === 'video'

interface AttachmentStripProps {
  attachments: Attachment[]
  onRemove?: (id: string) => void
  /** Shows an "add" tile that opens the file picker. */
  onAdd?: (files: File[]) => void
  size?: 'md' | 'sm'
  /** Videos play right here, in Scop's player, instead of as a chip that opens one: a conversation's recordings. */
  playVideos?: boolean
}

/** Thumbnails for images and videos, a card by type for everything else (see AttachmentCard). Both open in the lightbox, videos playing. */
export function AttachmentStrip({ attachments, onRemove, onAdd, size = 'md', playVideos }: AttachmentStripProps) {
  if (!attachments.length && !onAdd) return null
  return (
    <div className={cx('board-attachments', `board-attachments--${size}`)}>
      <AnimatePresence initial={false}>
        {attachments.map((attachment) => (
          <motion.div
            key={attachment.id}
            layout
            className="board-attachment"
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.12 } }}
            transition={spring.pop}
          >
            {isImage(attachment) ? (
              <button
                type="button"
                className="board-attachment__thumb"
                title={attachment.name}
                onClick={() => openLightbox({ src: attachment.url, alt: attachment.name, caption: attachment.name }, attachments.filter(isImage).map((a) => ({ src: a.url, alt: a.name, caption: a.name })))}
              >
                <img src={attachment.url} alt={attachment.name} draggable={false} />
              </button>
            ) : isVideo(attachment) && playVideos ? (
              <VideoPlayer className="board-attachment__video" src={attachment.url} name={attachment.name} />
            ) : isVideo(attachment) && size === 'md' ? (
              <VideoThumb className="board-attachment__thumb" src={attachment.url} name={attachment.name} onOpen={() => openVideo(attachment)} />
            ) : (
              <AttachmentCard attachment={attachment} compact={size === 'sm'} />
            )}
            {onRemove && (
              <button type="button" className="board-attachment__remove" aria-label={`Remove ${attachment.name}`} onClick={() => onRemove(attachment.id)}>
                <X size={10} />
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
      {onAdd && <AddFilesTile onAdd={onAdd} compact={size === 'sm'} />}
    </div>
  )
}

function AddFilesTile({ onAdd, compact }: { onAdd: (files: File[]) => void; compact: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className="board-attachment-add" onClick={() => input.current?.click()}>
        <Plus size={14} />
        {!compact && <span>Attach files</span>}
      </button>
      <FileInput ref={input} onFiles={onAdd} />
    </>
  )
}

/** Paperclip button with its own hidden file input, for toolbars. */
export function AttachButton({ onFiles, label = 'Attach files' }: { onFiles: (files: File[]) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <IconButton size="sm" icon={<Paperclip />} label={label} onClick={() => input.current?.click()} />
      <FileInput ref={input} onFiles={onFiles} />
    </>
  )
}

function FileInput({ ref, onFiles }: { ref: React.Ref<HTMLInputElement>; onFiles: (files: File[]) => void }) {
  return (
    <input
      ref={ref}
      type="file"
      multiple
      hidden
      onChange={(event) => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ''
        if (files.length) onFiles(files)
      }}
    />
  )
}

/** The overlay shown while files are dragged over a drop zone. */
export function DropOverlay({ visible, label = 'Drop to attach', fill }: { visible: boolean; label?: string; /** Covers its box edge to edge, for small zones like a composer. */ fill?: boolean }) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="board-drop-overlay"
          data-fill={fill || undefined}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
        >
          <Paperclip size={18} />
          {label}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
