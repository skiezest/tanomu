import { useLayoutEffect, useState, type RefObject } from 'react'
import { create } from 'zustand'
import { isNarrow, paneMode, togglePeek, type PaneMode } from './narrow'

interface PanesState {
  /** The panes whose view is too narrow for them right now, by id. */
  narrow: Record<string, boolean>
  /** The one pane showing as a sheet over the content, if any. */
  peek?: string
}

/** Which side panes have stepped aside, and which one peeks. Commands read it so a toggle does the right thing at any width. */
export const usePanes = create<PanesState>(() => ({ narrow: {} }))

export const isPaneNarrow = (id: string) => !!usePanes.getState().narrow[id]
export const isPeeking = (id: string) => usePanes.getState().peek === id

/** Opens or closes a pane: as a peek while its view is narrow, else through `wide`, which flips the user's own choice. */
export function togglePane(id: string, wide: () => void) {
  if (isPaneNarrow(id)) usePanes.setState((s) => ({ peek: togglePeek(s.peek, id) }))
  else wide()
}

export function peekPane(id: string) {
  usePanes.setState({ peek: id })
}

/** Closes the peek: this pane's, or whichever is showing. */
export function closePeek(id?: string) {
  if (id === undefined || usePanes.getState().peek === id) usePanes.setState({ peek: undefined })
}

function setNarrow(id: string, narrow: boolean | undefined) {
  usePanes.setState((s) => {
    if (!!s.narrow[id] === !!narrow) return s
    const next = { ...s.narrow }
    if (narrow) next[id] = true
    else delete next[id]
    // A pane that has room again shows in place, so its peek ends.
    return { narrow: next, peek: !narrow && s.peek === id ? undefined : s.peek }
  })
}

/** The width of an element, kept current as it resizes. */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/**
 * A side pane of the view at `ref`: whether that view is too narrow to hold it beside the content
 * (`room` px), and how it shows given the user's choice `open`. Registers the pane so its commands
 * peek while narrow; unmounting forgets it and ends its peek.
 */
export function useNarrowPane(id: string, ref: RefObject<HTMLElement | null>, room: number, open: boolean): { narrow: boolean; mode: PaneMode } {
  return usePane(id, isNarrow(useWidth(ref), room), open)
}

/** The same for a pane whose narrowness is worked out another way. */
export function usePane(id: string, narrow: boolean, open: boolean): { narrow: boolean; mode: PaneMode } {
  const peeking = usePanes((s) => s.peek === id)
  useLayoutEffect(() => setNarrow(id, narrow), [id, narrow])
  useLayoutEffect(
    () => () => {
      setNarrow(id, undefined)
      closePeek(id)
    },
    [id],
  )
  return { narrow, mode: paneMode({ narrow, open, peeking }) }
}
