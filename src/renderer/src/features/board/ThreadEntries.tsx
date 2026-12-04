import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { AlertCircle, AlertTriangle, CheckCircle2, Circle, ImageIcon, Plus } from '@/ds/icons'
import type { Project, ThreadEntry } from '@shared/types'
import { Avatar, DeviceFrame, StatusIcon, cx, spring } from '@/ds'
import { useDeviceScreen } from './deviceScreen'
import { AttachmentStrip } from './Attachments'
import { openLightboxIn } from './Lightbox'
import { Markdown } from './Markdown'
import { FixButton } from '@/features/fixes'
import { statusById } from './taskMeta'
import { authorName, avatarKind } from './threadModel'
import { Time } from './ThreadParts'
import './ThreadEntries.css'

type Entry<K extends ThreadEntry['kind']> = Extract<ThreadEntry, { kind: K }>

/** A one-line activity row: an icon in the gutter, a sentence, a timestamp. */
/** `below`: a line under the sentence, lined up with it, such as the button that fixes a problem. */
export function ActivityRow({ icon, children, at, className, below }: { icon: ReactNode; children: ReactNode; at?: string; className?: string; below?: ReactNode }) {
  return (
    <div className={cx('task-activity', className)}>
      <span className="task-activity__icon">{icon}</span>
      <span className="task-activity__text">
        {children}
        {at && (
          <>
            <span className="task-activity__dot">·</span>
            <Time iso={at} />
          </>
        )}
        {below && <span className="task-activity__below">{below}</span>}
      </span>
    </div>
  )
}

export const Name = ({ children }: { children: ReactNode }) => <span className="task-activity__name">{children}</span>

export function CreatedEntry({ at }: { at: string }) {
  return (
    <ActivityRow icon={<Plus size={12} />} at={at}>
      <Name>You</Name> created the task
    </ActivityRow>
  )
}

/** A comment: avatar, name and time on one line, the text under it. No card, like Linear's activity. */
export function MessageEntry({ entry, replies, clamp }: { entry: Entry<'message'>; replies?: ReactNode; clamp?: boolean }) {
  const isUser = entry.author === 'user'
  const byDelegate = isUser && entry.via === 'delegate'
  const name = byDelegate ? 'Delegate' : isUser ? 'You' : authorName(entry.agent)
  return (
    <article className="task-message" data-author={byDelegate ? 'delegate' : entry.author}>
      <header className="task-message__head">
        <Avatar name={name} kind={byDelegate ? 'agent' : isUser ? 'user' : avatarKind(entry.agent)} size={20} />
        <span className="task-message__name">{name}</span>
        <Time iso={entry.createdAt} />
      </header>
      <div className="task-message__content">
        {entry.text && (clamp ? <ClampedText text={entry.text} /> : <Markdown text={entry.text} className="task-message__body" />)}
        {entry.attachments?.length ? <AttachmentStrip attachments={entry.attachments} size="sm" playVideos /> : null}
        {replies}
      </div>
    </article>
  )
}

/** Tallest an older report shows before "Show more"; match .task-message__clamp. */
const CLAMP_HEIGHT = 176

/** An older report folded to its first lines, so the feed reads as a list of updates. */
function ClampedText({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setOverflows(el.scrollHeight > CLAMP_HEIGHT + 24)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [text])
  const folded = overflows && !open
  return (
    <div className="task-message__clamp" data-folded={folded || undefined}>
      <div ref={ref} className="task-message__clamp-inner">
        <Markdown text={text} className="task-message__body" />
      </div>
      {overflows && (
        <button type="button" className="task-message__more" onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}

export function StatusEntry({ entry, project }: { entry: Entry<'status'>; project: Project }) {
  const from = statusById(project, entry.from)
  const to = statusById(project, entry.to)
  const actor = entry.by === 'user' ? 'You' : entry.by === 'delegate' ? 'Delegate' : 'Tanomu'
  return (
    <ActivityRow icon={to ? <Pop><StatusIcon category={to.category} color={to.color} size={12} /></Pop> : <Circle size={12} />} at={entry.createdAt}>
      <Name>{actor}</Name> moved from <StatusName status={from} /> to <StatusName status={to} arriving />
    </ActivityRow>
  )
}

/** The new status settles in with a small spring: the row reads as the status changing, not just appearing. */
function Pop({ children }: { children: ReactNode }) {
  return (
    <motion.span className="task-pop" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.pop}>
      {children}
    </motion.span>
  )
}

function StatusName({ status, arriving }: { status?: Project['statuses'][number]; arriving?: boolean }) {
  if (!status) return <span className="task-activity__strong">a removed status</span>
  const icon = <StatusIcon category={status.category} color={status.color} size={12} />
  return (
    <span className="task-activity__status">
      {arriving ? <Pop>{icon}</Pop> : icon}
      <span className="task-activity__strong">{status.name}</span>
    </span>
  )
}

const toneIcon: Record<NonNullable<Entry<'event'>['tone']>, ReactNode> = {
  neutral: <Circle size={5} fill="currentColor" strokeWidth={0} />,
  success: <CheckCircle2 size={12} />,
  warning: <AlertTriangle size={12} />,
  danger: <AlertCircle size={12} />,
}

/** `retry`: what to run again once the entry's fix worked (start the agent again after signing in). */
export function EventEntry({ entry, retry }: { entry: Entry<'event'>; retry?: { label: string; run: () => void } }) {
  const tone = entry.tone ?? 'neutral'
  return (
    <ActivityRow
      icon={toneIcon[tone]}
      at={entry.createdAt}
      className={`task-activity--${tone}`}
      below={entry.fix && <FixButton fix={entry.fix} since={entry.createdAt} retry={retry} />}
    >
      <Markdown text={entry.text} inline />
    </ActivityRow>
  )
}

const sourceLabel: Record<Entry<'screenshot'>['source'], string> = {
  simulator: 'the simulator',
  app: 'the app',
  browser: 'the browser',
  screen: 'the screen',
}

/** Tallest a screenshot shows in the thread; match .task-screenshot__image img. */
const SCREENSHOT_HEIGHT = 420

export function ScreenshotEntry({ entry }: { entry: Entry<'screenshot'> }) {
  const { attachment, caption } = entry
  // Only screenshots that arrive while the thread is open get the arrival flash.
  const [fresh] = useState(() => Date.now() - Date.parse(entry.createdAt) < 4000)
  const loose = entry.source === 'simulator'
  const [device, onLoad] = useDeviceScreen(attachment.url, loose)
  const image = <img src={attachment.url} alt={caption ?? attachment.name} draggable={false} data-device={loose ? 'loose' : undefined} onLoad={onLoad} />
  return (
    <div className="task-screenshot">
      <ActivityRow icon={<ImageIcon size={12} />} at={entry.createdAt}>
        <Name>{authorName(entry.agent)}</Name> attached a screenshot of {sourceLabel[entry.source]}
      </ActivityRow>
      <figure className="task-screenshot__figure" data-fresh={fresh || undefined}>
        <button
          type="button"
          className={cx('task-screenshot__image', device && 'task-screenshot__image--device')}
          style={device ? { width: `min(100%, ${Math.round(SCREENSHOT_HEIGHT * device.ratio)}px)` } : undefined}
          onClick={(event) => openLightboxIn(event.currentTarget.querySelector('img')!, document, '.task-screenshot__image img')}
          aria-label="Open screenshot"
        >
          {device ? (
            <DeviceFrame match={device.match} screen={device.screen}>
              {image}
            </DeviceFrame>
          ) : (
            image
          )}
        </button>
        {caption && <figcaption>{caption}</figcaption>}
      </figure>
    </div>
  )
}
