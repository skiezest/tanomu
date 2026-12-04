import { useLayoutEffect, type RefObject } from 'react'

/**
 * Under glass a sticky bar can't cover what scrolls beneath it: a fill doubles the pane's tint and
 * a backdrop blur renders solid in a vibrant window. So the content fades out where the bar sits
 * instead. This keeps `--cover-y` on the scroller current: the y, in the faded element's own box,
 * of the bar's edge, as `measure` reports it. The CSS mask that uses it applies only under glass.
 */
export function useScrollCover(scrollRef: RefObject<HTMLElement | null>, measure: (scroller: HTMLElement) => number | undefined) {
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    let frame = 0
    const update = () => {
      frame = 0
      const y = measure(scroller)
      if (y !== undefined) scroller.style.setProperty('--cover-y', `${Math.round(y)}px`)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    scroller.addEventListener('scroll', schedule, { passive: true })
    const resize = new ResizeObserver(schedule)
    resize.observe(scroller)
    for (const child of scroller.children) resize.observe(child)
    return () => {
      cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', schedule)
      resize.disconnect()
    }
  })
}
