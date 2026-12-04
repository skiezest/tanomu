import type { ReactNode } from 'react'
import { create } from 'zustand'
import { AnimatePresence, motion } from 'motion/react'
import { nanoid } from 'nanoid'
import { spring } from './motion'
import { Morph } from './Morph'
import './Toast.css'

interface Toast {
  id: string
  title: string
  body?: string
  icon?: ReactNode
  action?: ReactNode
}

const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }))

/** Shows a toast for a few seconds. Callable from anywhere, including outside React. Returns its id. */
export function toast(input: Omit<Toast, 'id'>, duration = 4000): string {
  const id = nanoid()
  useToasts.setState((s) => ({ toasts: [...s.toasts, { ...input, id }] }))
  window.setTimeout(() => dismissToast(id), duration)
  return id
}

/** Changes a toast on screen in place (a count going down), without taking it down and up again. */
export function updateToast(id: string, patch: Partial<Omit<Toast, 'id'>>): void {
  useToasts.setState((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
}

/** Takes a toast down early, e.g. once what it announced is on screen anyway. */
export function dismissToast(id: string): void {
  useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}

export function Toaster() {
  const toasts = useToasts((s) => s.toasts)
  return (
    <div className="ds-toasts" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            className="ds-toast"
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24, transition: { duration: 0.16 } }}
            transition={spring.panel}
          >
            {t.icon}
            <div className="ds-toast__text">
              <div className="ds-toast__title">
                <Morph>{t.title}</Morph>
              </div>
              {t.body && <div className="ds-toast__body">{t.body}</div>}
            </div>
            {t.action}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
