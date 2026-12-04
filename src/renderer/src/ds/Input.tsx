import { forwardRef, useEffect, useLayoutEffect, useRef, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { cx } from './cx'
import './Input.css'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  bare?: boolean
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ bare, className, ...rest }, ref) {
  return <input ref={ref} className={cx('ds-input', bare && 'ds-input--bare', className)} {...rest} />
})

interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  bare?: boolean
  /** Grows with its content instead of scrolling. */
  autoGrow?: boolean
}

function fit(el: HTMLTextAreaElement) {
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { bare, autoGrow = true, className, value, ...rest },
  forwarded,
) {
  const local = useRef<HTMLTextAreaElement | null>(null)
  useLayoutEffect(() => {
    const el = local.current
    if (!autoGrow || !el) return
    fit(el)
  }, [value, autoGrow])
  // A width change rewraps the text: a field mounted in a panel still opening would otherwise keep the height it measured at its first, narrow width.
  useEffect(() => {
    const el = local.current
    if (!autoGrow || !el) return
    let width = -1
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      fit(el)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [autoGrow])

  return (
    <textarea
      ref={(el) => {
        local.current = el
        if (typeof forwarded === 'function') forwarded(el)
        else if (forwarded) forwarded.current = el
      }}
      value={value}
      className={cx('ds-input', 'ds-textarea', bare && 'ds-input--bare', className)}
      {...rest}
    />
  )
})

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="ds-field">
      <span className="ds-field__label">{label}</span>
      {children}
      {hint && <span className="ds-field__hint">{hint}</span>}
    </label>
  )
}
