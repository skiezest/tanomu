import type { ReactNode } from 'react'
import { formatShortcut } from './keys'
import './Kbd.css'

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="ds-kbd">{children}</kbd>
}

/**
 * Renders a binding like "mod+shift+k" or a sequence "g b" as key caps:
 * ⌘ ⇧ K, or G then B.
 */
export function Shortcut({ binding }: { binding: string }) {
  const steps = binding.split(' ')
  return (
    <span className="ds-kbd-group">
      {steps.map((step, i) => (
        <span key={i} className="ds-kbd-group">
          {i > 0 && <span>then</span>}
          {formatShortcut(step).map((key) => (
            <Kbd key={key}>{key}</Kbd>
          ))}
        </span>
      ))}
    </span>
  )
}
