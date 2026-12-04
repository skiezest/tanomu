import { useState } from 'react'
import { Play } from '@/ds/icons'
import { cx } from '@/ds'
import { formatTime, posterSource } from './playback'
import './VideoThumb.css'

/**
 * A video as a tile in a row of attachments: its first frame, a play mark and
 * its length. Clicking opens it in the full-window player.
 */
export function VideoThumb({ src, name, onOpen, className }: { src: string; name: string; onOpen: () => void; className?: string }) {
  const [duration, setDuration] = useState<number>()
  return (
    <button type="button" className={cx('video-thumb', className)} title={name} aria-label={`Play ${name}${duration ? `, ${formatTime(duration)}` : ''}`} onClick={onOpen}>
      <video src={posterSource(src)} preload="metadata" muted playsInline tabIndex={-1} aria-hidden onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} />
      <span className="video-thumb__play" aria-hidden>
        <Play size={12} fill="currentColor" />
      </span>
      {duration !== undefined && Number.isFinite(duration) && (
        <span className="video-thumb__length" aria-hidden>
          {formatTime(duration)}
        </span>
      )}
    </button>
  )
}
