import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus, Smartphone, X } from '@/ds/icons'
import { create } from 'zustand'
import { DeviceFrame, IconButton, Tooltip, chordFromEvent } from '@/ds'
import { VideoPlayer, isVideoChord } from '@/features/video'
import { useDeviceScreen } from './deviceScreen'
import './Lightbox.css'

export interface LightboxImage {
  src: string
  alt: string
  caption?: string
  /** Comes from the simulator: frame it as a device even when its size is only a near match. */
  loose?: boolean
  /** A video: it plays in Scop's player instead of zooming. */
  video?: boolean
}

/** `bare` hides the device frame around simulator screens until the viewer closes. */
const useLightbox = create<{ images: LightboxImage[]; index: number; bare: boolean }>(() => ({ images: [], index: 0, bare: false }))

/**
 * Opens an image full-window, zoomable. Pass the images around it (a thread's
 * screenshots, a brief's gallery) and ←/→ step through them. Screenshots,
 * attachments, briefs and markdown images all use this one viewer. A video
 * (`video: true`) opens on its own and plays, ←/→ seeking it instead.
 */
export function openLightbox(image: LightboxImage, gallery?: LightboxImage[]): void {
  const images = gallery?.length ? gallery : [image]
  useLightbox.setState({ images, index: Math.max(0, images.findIndex((i) => i.src === image.src)) })
}

/** Opens a video attachment full-window, playing. */
export function openVideo(attachment: { url: string; name: string }, caption?: string): void {
  openLightbox({ src: attachment.url, alt: attachment.name, caption, video: true })
}

/** Opens a clicked image with every image under `root` as its gallery, in page order. */
export function openLightboxIn(img: HTMLImageElement, root: ParentNode, selector = 'img'): void {
  const toImage = (el: HTMLImageElement): LightboxImage => ({ src: el.currentSrc || el.src, alt: el.alt, caption: el.alt || undefined, loose: el.dataset.device === 'loose' })
  const all = [...root.querySelectorAll<HTMLImageElement>(selector)].filter((el) => el.src)
  openLightbox(toImage(img), all.map(toImage))
}

const close = () => useLightbox.setState({ images: [], index: 0, bare: false })

const MAX_SCALE = 8
const CLICK_ZOOM = 2.5

interface View {
  scale: number
  x: number
  y: number
}
const FIT: View = { scale: 1, x: 0, y: 0 }

/** Rendered once, by the app shell. */
export function Lightbox() {
  const { images, index } = useLightbox()
  const image = images[index]
  if (!image) return null
  if (image.video) return <VideoViewer key={image.src} video={image} />
  return <Viewer key={image.src} image={image} index={index} count={images.length} />
}

/** A video full-window: Scop's player, sized to fit, with its caption and Close under it. */
function VideoViewer({ video }: { video: LightboxImage }) {
  // Captured ahead of the app's shortcuts like the image viewer's, but the video's own keys go through to its commands.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation()
        event.preventDefault()
        if (!document.fullscreenElement) close()
        return
      }
      if (isVideoChord(chordFromEvent(event))) return
      // Leave the menu bar's own keys (⌘Q, ⌘W) and the player's sliders alone; nothing behind the viewer reacts.
      if (event.metaKey) return
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={video.alt}>
      <div
        className="lightbox__stage lightbox__stage--video"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) close()
        }}
      >
        <VideoPlayer src={video.src} name={video.alt} modal autoPlay className="lightbox__video" />
      </div>
      <div className="lightbox__chrome">
        {video.caption && video.caption !== video.alt && <p className="lightbox__caption">{video.caption}</p>}
        <div className="lightbox__bar">
          <span className="lightbox__name" title={video.alt}>
            {video.alt}
          </span>
          <span className="lightbox__divider" />
          <Tooltip label="Close" shortcut="escape">
            <IconButton size="sm" icon={<X />} label="Close" onClick={close} />
          </Tooltip>
        </div>
      </div>
    </div>
  )
}

function Viewer({ image, index, count }: { image: LightboxImage; index: number; count: number }) {
  const stage = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  /** What zooms and pans: the image, or the device it sits in. */
  const subject = useRef<HTMLElement>(null)
  const [deviceFound, onLoad] = useDeviceScreen(image.src, image.loose)
  const bare = useLightbox((s) => s.bare)
  const device = bare ? undefined : deviceFound
  const toggleFrames = useCallback(() => {
    setInstant(false)
    setView(FIT)
    useLightbox.setState({ bare: !bare })
  }, [bare])
  const [view, setView] = useState<View>(FIT)
  // Wheel and drag follow the hand; buttons and keys glide.
  const [instant, setInstant] = useState(false)
  const drag = useRef<{ startX: number; startY: number; from: View; moved: boolean } | undefined>(undefined)

  /** Keeps the image over the stage: no panning it out of sight. */
  const clamp = useCallback((next: View): View => {
    const el = subject.current
    const box = stage.current?.getBoundingClientRect()
    if (!el || !box || next.scale <= 1) return FIT
    const maxX = Math.max(0, (el.offsetWidth * next.scale - box.width) / 2 + 48)
    const maxY = Math.max(0, (el.offsetHeight * next.scale - box.height) / 2 + 48)
    return { scale: next.scale, x: Math.max(-maxX, Math.min(maxX, next.x)), y: Math.max(-maxY, Math.min(maxY, next.y)) }
  }, [])

  /** Zooms to `scale`, keeping the point under the pointer still; with no pointer, around the middle. */
  const zoomTo = useCallback(
    (scale: number, at?: { clientX: number; clientY: number }) => {
      setView((current) => {
        const box = stage.current?.getBoundingClientRect()
        const target = Math.min(MAX_SCALE, Math.max(1, scale))
        const ratio = target / current.scale
        if (!box || !at) return clamp({ scale: target, x: current.x * ratio, y: current.y * ratio })
        const px = at.clientX - (box.left + box.width / 2)
        const py = at.clientY - (box.top + box.height / 2)
        return clamp({ scale: target, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio })
      })
    },
    [clamp],
  )

  /** The image at its own pixels (a Retina screenshot shows at half its file's size). */
  const actualSize = useCallback(() => {
    const el = img.current
    if (!el?.naturalWidth || !el.offsetWidth) return
    setInstant(false)
    zoomTo(el.naturalWidth / window.devicePixelRatio / el.offsetWidth)
  }, [zoomTo])

  const step = (delta: number) => useLightbox.setState((s) => ({ index: (s.index + delta + s.images.length) % s.images.length }))

  // Captured ahead of the app's shortcuts, so Esc, 1 and ←/→ mean what they mean here.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const keys: Record<string, () => void> = {
        Escape: close,
        ArrowLeft: () => count > 1 && step(-1),
        ArrowRight: () => count > 1 && step(1),
        '+': () => zoomTo(view.scale * 1.5),
        '=': () => zoomTo(view.scale * 1.5),
        '-': () => zoomTo(view.scale / 1.5),
        '0': () => setView(FIT),
        '1': actualSize,
        f: () => deviceFound && toggleFrames(),
      }
      event.stopImmediatePropagation()
      event.preventDefault()
      const run = keys[event.key]
      if (!run) return
      setInstant(false)
      run()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [count, view.scale, zoomTo, actualSize, deviceFound, toggleFrames])

  // A trackpad pinch arrives as ctrl+wheel. A plain scroll pans a zoomed image and zooms one that fits.
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      setInstant(true)
      setView((current) => {
        if (!event.ctrlKey && current.scale > 1) return clamp({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY })
        const box = el.getBoundingClientRect()
        const target = Math.min(MAX_SCALE, Math.max(1, current.scale * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.003))))
        const px = event.clientX - (box.left + box.width / 2)
        const py = event.clientY - (box.top + box.height / 2)
        const ratio = target / current.scale
        return clamp({ scale: target, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio })
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [clamp])

  // A resize changes what "fits": start over rather than leave the image adrift.
  useLayoutEffect(() => {
    const reset = () => setView(FIT)
    window.addEventListener('resize', reset)
    return () => window.removeEventListener('resize', reset)
  }, [])

  const zoomed = view.scale > 1.001
  const glide = (fn: () => void) => () => {
    setInstant(false)
    fn()
  }

  const transform = { transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})` }
  const subjectProps = {
    'data-instant': instant || undefined,
    'data-zoomed': zoomed || undefined,
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { startX: event.clientX, startY: event.clientY, from: view, moved: false }
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const d = drag.current
      if (!d) return
      const dx = event.clientX - d.startX
      const dy = event.clientY - d.startY
      if (!d.moved && Math.hypot(dx, dy) < 4) return
      d.moved = true
      if (d.from.scale <= 1) return
      setInstant(true)
      setView(clamp({ ...d.from, x: d.from.x + dx, y: d.from.y + dy }))
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      const d = drag.current
      drag.current = undefined
      if (!d || d.moved) return
      // A click zooms in where you clicked, or back out to fit.
      setInstant(false)
      if (zoomed) setView(FIT)
      else zoomTo(CLICK_ZOOM, event)
    },
  }

  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={image.alt}>
      <div
        ref={stage}
        className="lightbox__stage"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) close()
        }}
      >
        {device ? (
          <DeviceFrame
            ref={(el) => {
              subject.current = el
            }}
            match={device.match}
            screen={device.screen}
            className="lightbox__subject lightbox__device"
            style={{ ['--device-fit' as string]: device.ratio, ...transform }}
            {...subjectProps}
          >
            <img ref={img} src={image.src} alt={image.alt} draggable={false} onLoad={onLoad} />
          </DeviceFrame>
        ) : (
          <img
            ref={(el) => {
              img.current = el
              subject.current = el
            }}
            src={image.src}
            alt={image.alt}
            draggable={false}
            className="lightbox__subject lightbox__image"
            style={transform}
            onLoad={onLoad}
            {...subjectProps}
          />
        )}
      </div>

      <div className="lightbox__chrome">
        {image.caption && <p className="lightbox__caption">{image.caption}</p>}
        <div className="lightbox__bar">
          {count > 1 && (
            <>
              <Tooltip label="Previous" shortcut="left">
                <IconButton size="sm" icon={<ChevronLeft />} label="Previous image" onClick={() => step(-1)} />
              </Tooltip>
              <span className="lightbox__count">
                {index + 1} / {count}
              </span>
              <Tooltip label="Next" shortcut="right">
                <IconButton size="sm" icon={<ChevronRight />} label="Next image" onClick={() => step(1)} />
              </Tooltip>
              <span className="lightbox__divider" />
            </>
          )}
          <Tooltip label="Zoom out" shortcut="-">
            <IconButton size="sm" icon={<Minus />} label="Zoom out" disabled={!zoomed} onClick={glide(() => zoomTo(view.scale / 1.5))} />
          </Tooltip>
          <button type="button" className="lightbox__zoom" title="Fit to window (0)" onClick={glide(() => setView(FIT))}>
            {zoomed ? `${Math.round(view.scale * 100)}%` : 'Fit'}
          </button>
          <Tooltip label="Zoom in" shortcut="+">
            <IconButton size="sm" icon={<Plus />} label="Zoom in" disabled={view.scale >= MAX_SCALE} onClick={glide(() => zoomTo(view.scale * 1.5))} />
          </Tooltip>
          <button type="button" className="lightbox__zoom" title="Actual size (1)" onClick={actualSize}>
            1:1
          </button>
          {deviceFound && (
            <Tooltip label={device ? 'Hide the device frame' : 'Show the device frame'} shortcut="f">
              <IconButton size="sm" icon={<Smartphone />} label="Device frame" active={!!device} onClick={toggleFrames} />
            </Tooltip>
          )}
          <span className="lightbox__divider" />
          <Tooltip label="Close" shortcut="escape">
            <IconButton size="sm" icon={<X />} label="Close" onClick={close} />
          </Tooltip>
        </div>
      </div>
    </div>
  )
}
