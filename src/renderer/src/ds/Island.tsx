import type { HTMLAttributes, ReactNode } from 'react'
import { Separator } from 'react-resizable-panels'
import { cx } from './cx'
import './Island.css'

interface IslandProps extends HTMLAttributes<HTMLElement> {
  flat?: boolean
  as?: 'section' | 'aside' | 'main'
}

export function Island({ flat, as: Tag = 'section', className, children, ...rest }: IslandProps) {
  return (
    <Tag className={cx('ds-island', flat && 'ds-island--flat', className)} {...rest}>
      {children}
    </Tag>
  )
}

export function IslandHeader({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <header className={cx('ds-island__header', className)}>
      {title && <div className="ds-island__title">{title}</div>}
      {children}
      {actions && <div className="ds-island__actions">{actions}</div>}
    </header>
  )
}

export function IslandBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('ds-island__body', className)}>{children}</div>
}

/** Drag handle between two resizable islands. */
/** Resizes the islands on either side; disabled while one of them has stepped aside for a narrow window. */
export function Splitter({ disabled }: { disabled?: boolean } = {}) {
  return <Separator className="ds-splitter" disabled={disabled} />
}
