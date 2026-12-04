import { cx } from './cx'
import { ScopMark } from './ScopMark'
import './Avatar.css'

interface AvatarProps {
  name: string
  kind?: 'user' | 'agent' | 'subagent'
  size?: number
  /** Spinning ring while the agent is working. */
  live?: boolean
}

export function Avatar({ name, kind = 'user', size = 20, live }: AvatarProps) {
  return (
    <span
      className={cx('ds-avatar', `ds-avatar--${kind}`)}
      style={{ ['--avatar-size' as string]: `${size}px` }}
      data-live={live || undefined}
      title={name}
    >
      {kind === 'user' ? initials(name) : <ScopMark />}
    </span>
  )
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

