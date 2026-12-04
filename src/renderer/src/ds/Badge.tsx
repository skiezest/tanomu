import type { ReactNode } from 'react'
import type { AccentName } from '@shared/types'
import { cx } from './cx'
import './Badge.css'

export const accent = (name: AccentName) => `var(--accent-${name})`

interface BadgeProps {
  color?: AccentName
  /** "dot": outlined pill with a color dot (labels). "solid": tinted fill (states). */
  variant?: 'dot' | 'solid' | 'plain'
  size?: 'sm' | 'md'
  icon?: ReactNode
  children: ReactNode
}

export function Badge({ color = 'gray', variant = 'dot', size = 'md', icon, children }: BadgeProps) {
  return (
    <span className={cx('ds-badge', `ds-badge--${size}`, variant === 'solid' && 'ds-badge--solid')} style={{ ['--badge-color' as string]: accent(color) }}>
      {variant === 'dot' && !icon && <span className="ds-badge__dot" />}
      {icon}
      <span className="ds-badge__text">{children}</span>
    </span>
  )
}
