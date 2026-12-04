import { useEffect, useRef } from 'react'
import { bridge } from '@/bridge'
import { Toaster } from '@/ds'
import { Lightbox } from '@/features/board/Lightbox'
import { DelegateIsland, delegateSeen } from '@/features/delegate'
import { useScop } from '@/state/store'
import './DelegatePanel.css'

/**
 * The menu bar panel: the Delegate on its own, under Scop's icon in the Mac's menu bar.
 * It is a mirror of the main window (state/owner.ts), so it has no shell around it: no
 * sidebar, palette or app shortcuts, only the Delegate's own keys. Esc puts it away once
 * nothing inside has a use for it.
 */
export function DelegatePanel() {
  const root = useRef<HTMLDivElement>(null)
  usePanelTheme()

  useEffect(() => {
    // Each time it comes on screen: the message box has the keyboard, and what the Delegate posted counts as seen.
    const shown = () => {
      root.current?.querySelector<HTMLTextAreaElement>('.delegate-composer textarea')?.focus()
      delegateSeen()
    }
    shown()
    const stopListening = bridge.panel.onShow(shown)

    // Esc puts the panel away unless something inside used it (a menu, the history, a reply box). Fields stop the key
    // on its way up, so it is caught on the way down and judged once everything has had its turn.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      window.setTimeout(() => {
        if (!event.defaultPrevented) void bridge.panel.hide()
      })
    }
    // A file dialog takes the keyboard, which would put the panel away under it: hold it up until the dialog is done.
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof HTMLInputElement && event.target.type === 'file') void bridge.panel.hold()
    }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('click', onClick, true)
    return () => {
      stopListening()
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('click', onClick, true)
    }
  }, [])

  return (
    <div ref={root} className="delegate-panel">
      <DelegateIsland />
      <Toaster />
      <Lightbox />
    </div>
  )
}

/** The theme comes with the mirrored settings; the main window already keeps the Mac's own material in step with it. */
function usePanelTheme() {
  const theme = useScop((s) => s.settings.theme)
  useEffect(() => {
    document.documentElement.dataset.glass = ''
  }, [])
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
}
