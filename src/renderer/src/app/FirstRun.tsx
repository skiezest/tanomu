import { useState } from 'react'
import { WelcomeDialog } from '@/features/welcome'
import { useScop } from '@/state/store'

const KEY = 'scop.welcomed'

/** Shows the welcome demo once per install, then hands over to the getting-started guide. */
export function FirstRun() {
  const [open, setOpen] = useState(() => !read())
  const close = () => {
    setOpen(false)
    const { settings, navigate } = useScop.getState()
    if (!settings.guide?.dismissed) navigate({ kind: 'guide' })
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      // Storage unavailable: the welcome shows again next time, which is harmless.
    }
  }
  return <WelcomeDialog open={open} onClose={close} />
}

function read() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return '1'
  }
}
