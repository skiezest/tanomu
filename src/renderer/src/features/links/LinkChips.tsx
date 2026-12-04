import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { RotateCw, X } from '@/ds/icons'
import { SERVICE_NAMES, linkLabel } from '@shared/links'
import { Morph, Spinner, Tooltip, cx, spring } from '@/ds'
import { useScop } from '@/state/store'
import { cancelSignIn } from '@/features/connectors/connectors'
import { signInToNotion } from './integrations'
import { ServiceGlyph } from './ServiceGlyph'
import type { LinkChip, Links } from './useLinks'
import './LinkChips.css'

/** A chip per Linear, Slack or Notion link in the message: reading, read (with what), or what's needed to read it. */
export function LinkChips({ links }: { links: Links }) {
  if (!links.links.length) return null
  return (
    <div className="link-chips">
      <AnimatePresence initial={false}>
        {links.links.map((chip) => (
          <motion.div
            key={chip.key}
            layout
            className={cx('link-chip', `link-chip--${chip.state}`)}
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.12 } }}
            transition={spring.pop}
          >
            <ChipBody chip={chip} onRetry={() => links.retry(chip.key)} />
            <button type="button" className="link-chip__remove" aria-label="Don’t read this link" onClick={() => links.dismiss(chip.key)}>
              <X size={10} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

/** Why a Notion link needs a sign-in, and what the button says. */
const NOTION_SIGN_IN: Record<'connect' | 'expired' | 'restricted', { action: string; why: (error?: string) => string }> = {
  connect: { action: 'Sign in to Notion', why: () => 'Sign in on Notion’s page so Tanomu can read this page. Agents get the Notion connector with the same sign-in.' },
  expired: { action: 'Sign in again', why: () => 'Your Notion sign-in ran out. Sign in again to read this page.' },
  restricted: { action: 'Sign in again', why: (error) => `${error ?? 'Notion couldn’t open this page.'} Sign in again and pick the workspace it’s in.` },
}

function NotionSignIn({ chip }: { chip: LinkChip & { state: 'connect' | 'expired' | 'restricted' } }) {
  const [waiting, setWaiting] = useState(false)
  const copy = NOTION_SIGN_IN[chip.state]
  const signIn = async () => {
    if (waiting) return void cancelSignIn('notion')
    setWaiting(true)
    // A sign-in that fails leaves the chip as it was, ready to try again.
    await signInToNotion()
      .catch(() => undefined)
      .finally(() => setWaiting(false))
  }
  return (
    <Tooltip label={waiting ? 'Finish signing in on Notion’s page in your browser. Click to stop waiting.' : copy.why(chip.error)}>
      <button type="button" className="link-chip__body" onClick={() => void signIn()}>
        {waiting ? <Spinner size={11} /> : <ServiceGlyph service="notion" size={12} />}
        <span className="link-chip__label">{linkLabel(chip.ref)}</span>
        <span className="link-chip__action">{waiting ? 'Waiting for Notion…' : copy.action}</span>
      </button>
    </Tooltip>
  )
}

function ChipBody({ chip, onRetry }: { chip: LinkChip; onRetry: () => void }) {
  const service = SERVICE_NAMES[chip.ref.service]
  const navigate = useScop((s) => s.navigate)

  if (chip.ref.service === 'notion' && (chip.state === 'connect' || chip.state === 'expired' || chip.state === 'restricted')) {
    return <NotionSignIn chip={chip as LinkChip & { state: typeof chip.state }} />
  }
  if (chip.state === 'connect' || chip.state === 'expired') {
    return (
      <Tooltip label={`Add your ${service} token so Tanomu can read this link`}>
        <button type="button" className="link-chip__body" onClick={() => navigate({ kind: 'settings', section: 'integrations' })}>
          <ServiceGlyph service={chip.ref.service} size={12} />
          <span className="link-chip__label">{linkLabel(chip.ref)}</span>
          <span className="link-chip__action">Connect {service}</span>
        </button>
      </Tooltip>
    )
  }
  if (chip.state === 'error' || chip.state === 'restricted') {
    return (
      <Tooltip label={chip.error ?? 'Couldn’t read this link'}>
        <button type="button" className="link-chip__body" onClick={onRetry}>
          <ServiceGlyph service={chip.ref.service} size={12} />
          <span className="link-chip__label">{linkLabel(chip.ref)}</span>
          <span className="link-chip__action">
            <RotateCw size={11} /> Retry
          </span>
        </button>
      </Tooltip>
    )
  }

  const preview = chip.preview
  const images = preview ? preview.attachments.filter((a) => a.kind === 'image').length : 0
  const markdown = preview?.attachments[0]
  return (
    <a
      className="link-chip__body"
      href={markdown?.url}
      target="_blank"
      rel="noreferrer"
      title={preview ? `${preview.title}\nRead from ${service}: everything in it goes to the Delegate and on to the task.` : `Reading from ${service}…`}
      onClick={(event) => !markdown && event.preventDefault()}
    >
      {chip.state === 'loading' ? <Spinner size={11} /> : <ServiceGlyph service={chip.ref.service} size={12} />}
      <Morph className="link-chip__label">{preview?.title ?? `Reading ${linkLabel(chip.ref)}…`}</Morph>
      {images > 0 && <span className="link-chip__meta">{images === 1 ? '1 image' : `${images} images`}</span>}
    </a>
  )
}
