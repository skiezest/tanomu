import { useRef, useState, type ReactNode } from 'react'
import { Menu, Tooltip, cx, type MenuItem, type Placement } from '@/ds'
import './PropertyPill.css'

interface PropertyPillProps<T extends string> {
  /** Accessible name and tooltip, e.g. "Change status". */
  label: string
  shortcut?: string
  items: MenuItem<T>[]
  selected?: T | T[]
  onSelect: (value: T) => void
  multiple?: boolean
  placeholder?: string
  placement?: Placement
  /** "pill": outlined chip (create dialog). "row": full-width sidebar value. */
  variant?: 'pill' | 'row'
  /** Controlled open state, for opening from a keyboard shortcut. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Called before opening, e.g. to load items lazily. */
  onOpen?: () => void
  children: ReactNode
}

/** A task property shown as a button that opens its picker. */
export function PropertyPill<T extends string>({
  label,
  shortcut,
  items,
  selected,
  onSelect,
  multiple,
  placeholder,
  placement = 'bottom-start',
  variant = 'pill',
  open: controlled,
  onOpenChange,
  onOpen,
  children,
}: PropertyPillProps<T>) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [local, setLocal] = useState(false)
  const open = controlled ?? local
  const setOpen = (next: boolean) => {
    if (next) onOpen?.()
    setLocal(next)
    onOpenChange?.(next)
  }

  return (
    <>
      <Tooltip label={label} shortcut={shortcut}>
        <button
          ref={anchor}
          type="button"
          aria-label={label}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={cx('board-pill', `board-pill--${variant}`)}
          onClick={() => setOpen(!open)}
        >
          {children}
        </button>
      </Tooltip>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        items={items}
        selected={selected}
        onSelect={onSelect}
        multiple={multiple}
        placeholder={placeholder}
        placement={placement}
      />
    </>
  )
}
