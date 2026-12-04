import { useEffect, useState, type RefObject } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowDown } from '@/ds/icons'
import { spring } from '@/ds'
import { prefersReducedMotion, scrollToEnd } from './stickToBottom'
import './JumpToLatest.css'

/** How far above the end of the page the reader must be before the pill offers a way back. */
const SHOW_AFTER = 480

/**
 * A pill over the reply box that takes you to the latest activity, shown once you've
 * scrolled away from it. It rides on the sticky composer, so it never covers the feed's end.
 */
export function JumpToLatest({ scrollRef }: { scrollRef: RefObject<HTMLElement | null> }) {
  const [away, setAway] = useState(false)
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const update = () => {
      setAway(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > SHOW_AFTER)
      const composer = scroller.querySelector<HTMLElement>('.task-composer')
      if (composer) scroller.style.setProperty('--composer-height', `${composer.offsetHeight}px`)
    }
    update()
    scroller.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    for (const child of scroller.children) observer.observe(child)
    const composer = scroller.querySelector('.task-composer')
    if (composer) observer.observe(composer)
    return () => {
      scroller.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [scrollRef])

  return (
    <div className="task-jump">
      <AnimatePresence>
        {away && (
          <motion.button
            type="button"
            className="task-jump__pill"
            initial={{ opacity: 0, y: 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.96 }}
            transition={spring.pop}
            onClick={() => scrollToEnd(scrollRef.current, prefersReducedMotion())}
          >
            <ArrowDown size={12} />
            Latest activity
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  )
}
