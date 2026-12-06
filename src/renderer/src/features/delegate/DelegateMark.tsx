import { cx } from '@/ds'
import './DelegateMark.css'

/** The Delegate's mark: a dot where an avatar would be, green and pulsing while it works. It has no icon:
 *  it's the one agent you talk to, so its name is enough. */
export function DelegateMark({ live, className }: { live?: boolean; className?: string }) {
  return <span className={cx('delegate-mark', className)} data-live={live || undefined} aria-hidden />
}
