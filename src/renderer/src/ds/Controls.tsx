import { useRef, useState, type ReactNode } from 'react'
import { ChevronsUpDown, useChanged } from '@/ds/icons'
import { Menu, type MenuItem } from './Menu'
import { motion, useReducedMotion } from 'motion/react'
import { spring } from './motion'
import { Tooltip } from './Tooltip'
import { cx } from './cx'
import './Controls.css'

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="ds-switch" onClick={() => onChange(!checked)}>
      <motion.span className="ds-switch__thumb" animate={{ x: checked ? 12 : 0 }} transition={spring.pop} />
    </button>
  )
}

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  icon?: ReactNode
  /** A count after the label, in tabular figures. Hidden when undefined. */
  count?: number
  /** "input": the count is something waiting on you, in the Needs-you orange. */
  tone?: 'input'
  /** A tooltip naming what the segment opens, with its shortcut. */
  tooltip?: string
  shortcut?: string
}

interface SegmentedProps<T extends string> {
  /** Undefined when none of the options is current (e.g. the window's switch while Settings is open). */
  value: T | undefined
  onChange: (value: T) => void
  options: SegmentedOption<T>[]
  /** Unique per instance so the sliding pill animates within its own control. */
  id: string
  /** Stretches to its container, options sharing the width equally. */
  block?: boolean
  /** Names the group for VoiceOver. */
  label?: string
  /** Icons only: each label moves to its button's accessible name (and its tooltip). */
  iconsOnly?: boolean
}

/** A segmented control whose selection pill slides between options. */
export function Segmented<T extends string>({ value, onChange, options, id, block, label, iconsOnly }: SegmentedProps<T>) {
  // Icons play when an option becomes current, not when the control first appears.
  const moved = useChanged(value)
  // With reduced motion the pill jumps to its option instead of sliding.
  const still = useReducedMotion() ?? false
  return (
    <div className={cx('ds-segmented', block && 'ds-segmented--block', iconsOnly && 'ds-segmented--icons')} role="group" aria-label={label}>
      {options.map((option) => {
        const item = (
          <button
            key={option.value}
            className="ds-segmented__item"
            aria-pressed={option.value === value}
            aria-label={option.count !== undefined ? `${option.label}, ${option.count}` : iconsOnly ? option.label : undefined}
            data-icon-play={moved && option.value === value ? '' : undefined}
            onClick={() => onChange(option.value)}
          >
            {option.value === value && <motion.span layoutId={`segmented-${id}`} className="ds-segmented__pill" transition={still ? { duration: 0 } : spring.layout} />}
            {option.icon}
            {!iconsOnly && <span className="ds-segmented__label">{option.label}</span>}
            {option.count !== undefined && (
              <span className="ds-segmented__count" data-tone={option.tone}>
                {option.count}
              </span>
            )}
          </button>
        )
        return option.tooltip ? (
          <Tooltip key={option.value} label={option.tooltip} shortcut={option.shortcut}>
            {item}
          </Tooltip>
        ) : (
          item
        )
      })}
    </div>
  )
}

export function Spinner({ size = 14 }: { size?: number }) {
  return <span className="ds-spinner" role="status" aria-label="Loading" style={{ ['--spinner-size' as string]: `${size}px` }} />
}

export function EmptyState({ icon, title, children, actions }: { icon?: ReactNode; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="ds-empty">
      {icon && <div className="ds-empty__icon">{icon}</div>}
      <div className="ds-empty__title">{title}</div>
      {children && <div className="ds-empty__body">{children}</div>}
      {actions && <div className="ds-empty__actions">{actions}</div>}
    </div>
  )
}

/** A dropdown: shows the current choice, opens a short list (with descriptions) to change it. */
export function Select<T extends string>({ value, onChange, options, label, disabled }: { value: T; onChange: (value: T) => void; options: MenuItem<T>[]; label?: string; disabled?: boolean }) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const current = options.find((option) => option.value === value)
  return (
    <>
      <button ref={anchor} type="button" className="ds-select" aria-label={label} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={() => setOpen(true)}>
        {current?.icon}
        <span className="ds-select__value">{current?.label ?? value}</span>
        <ChevronsUpDown className="ds-select__chevron" />
      </button>
      <Menu open={open} onClose={() => setOpen(false)} anchor={anchor} placement="bottom-end" items={options} selected={value} onSelect={onChange} searchable={false} />
    </>
  )
}
