import { useMemo, useState, type ReactNode, type RefObject } from 'react'
import { Check } from '@/ds/icons'
import { Popover, type Placement } from './Popover'
import './Menu.css'

export interface MenuItem<T extends string = string> {
  value: T
  label: string
  icon?: ReactNode
  hint?: ReactNode
  /** A second, quieter line under the label (what the option means). */
  description?: string
  /** Single-key shortcut within the open menu, e.g. "1" for priorities. */
  key?: string
  /** Picking it leaves the menu open, for a row that reveals more rows ("More models"). */
  keepOpen?: boolean
  /** Starts a group: a hairline and this heading go above it ("Local" in the model menu). */
  section?: string
  /** Starts a group with only the hairline, no heading. */
  divider?: boolean
}

interface MenuProps<T extends string> {
  open: boolean
  onClose: () => void
  anchor: RefObject<HTMLElement | null>
  items: MenuItem<T>[]
  selected?: T | T[]
  onSelect: (value: T) => void
  placeholder?: string
  placement?: Placement
  /** Multi-select menus stay open after a pick. */
  multiple?: boolean
  /** Short lists (a select's few options) skip the filter field; arrows, Enter and keys still work. */
  searchable?: boolean
  /**
   * One line per option, as in a Mac menu: the check leads, the description follows the label in
   * a quieter tone, and the key or hint ends the row. For pickers whose options each say what they
   * are for (the model menu), where two-line rows would make a tall menu.
   */
  dense?: boolean
}

/**
 * Linear-style picker: type to filter, arrows to move, Enter to pick, or press an
 * item's key. Used for status, priority, labels, maps and every other property.
 */
export function Menu<T extends string>(props: MenuProps<T>) {
  return (
    <Popover open={props.open} onClose={props.onClose} anchor={props.anchor} placement={props.placement}>
      <MenuBody {...props} />
    </Popover>
  )
}

function MenuBody<T extends string>({ items, selected, onSelect, onClose, placeholder = 'Filter…', multiple, searchable = true, dense }: MenuProps<T>) {
  const [query, setQuery] = useState('')
  // Open on the current choice, so Enter keeps it and arrows move from it.
  const [highlight, setHighlight] = useState(() => Math.max(0, items.findIndex((item) => (Array.isArray(selected) ? selected.includes(item.value) : selected === item.value))))
  const filtered = useMemo(
    () => items.filter((item) => item.label.toLowerCase().includes(query.trim().toLowerCase())),
    [items, query],
  )
  const isSelected = (value: T) => (Array.isArray(selected) ? selected.includes(value) : selected === value)

  const pick = (item: MenuItem<T> | undefined) => {
    if (!item) return
    onSelect(item.value)
    if (!multiple && !item.keepOpen) onClose()
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlight((i) => (i + 1) % Math.max(filtered.length, 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlight((i) => (i - 1 + filtered.length) % Math.max(filtered.length, 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      pick(filtered[highlight])
    } else if (!query) {
      const byKey = items.find((item) => item.key === event.key)
      if (byKey) {
        event.preventDefault()
        pick(byKey)
      }
    }
  }

  return (
    <div className="ds-menu" data-dense={dense || undefined} onKeyDown={onKeyDown}>
      {searchable && (
        <input
          autoFocus
          className="ds-menu__search"
          placeholder={placeholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setHighlight(0)
          }}
        />
      )}
      <div className="ds-menu__list" role="listbox" tabIndex={searchable ? undefined : -1} ref={searchable ? undefined : (el) => el?.focus()}>
        {filtered.length === 0 && <div className="ds-menu__empty">No results</div>}
        {filtered.map((item, index) => [
          item.section && (
            <div key={`section-${item.section}`} className="ds-menu__section" role="presentation">
              {index > 0 && <div className="ds-menu__separator" />}
              <span className="ds-menu__section-label">{item.section}</span>
            </div>
          ),
          item.divider && !item.section && index > 0 && <div key={`divider-${item.value}`} className="ds-menu__separator" role="presentation" />,
          <button
            key={item.value}
            role="option"
            aria-selected={isSelected(item.value)}
            className="ds-menu__item"
            data-described={item.description && !dense ? true : undefined}
            data-highlighted={index === highlight}
            onPointerMove={() => setHighlight(index)}
            onClick={() => pick(item)}
          >
            {dense && <span className="ds-menu__lead">{isSelected(item.value) && <Check className="ds-menu__check" />}</span>}
            {item.icon}
            {dense ? (
              <span className="ds-menu__line">
                <span className="ds-menu__label">{item.label}</span>
                {item.description && <span className="ds-menu__description">{item.description}</span>}
              </span>
            ) : item.description ? (
              <span className="ds-menu__text">
                <span className="ds-menu__label">{item.label}</span>
                <span className="ds-menu__description">{item.description}</span>
              </span>
            ) : (
              <span className="ds-menu__label">{item.label}</span>
            )}
            {!dense && isSelected(item.value) && <Check className="ds-menu__check" />}
            {item.hint && <span className="ds-menu__hint">{item.hint}</span>}
            {item.key && !item.hint && <span className="ds-menu__hint">{item.key}</span>}
          </button>,
        ])}
      </div>
    </div>
  )
}
