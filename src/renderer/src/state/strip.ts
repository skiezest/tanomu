import { create } from 'zustand'
import { useScop } from './store'
import { parkedEnd, type StripColumns, type StripEnd, type StripState } from './strip-rules'

export * from './strip-rules'

/** Whether the maps' two ends are taking turns, and which is in view (strip-rules.ts has the why). */
export const useStrip = create<StripState & { columns: StripColumns }>(() => ({
  active: false,
  end: 'delegate',
  columns: { sidebar: false, graph: false, delegate: false },
}))

export const isParked = (end: StripEnd) => parkedEnd(useStrip.getState()) === end

/** Slides to an end. Does nothing when there's no strip, so it's safe to call on every "show". */
export function slideTo(end: StripEnd) {
  if (useStrip.getState().end !== end) useStrip.setState({ end })
}

/** Opens the Delegate and brings it into view: from closed, or from waiting at the right edge. */
export function showDelegate() {
  slideTo('delegate')
  useScop.getState().setUi({ delegateOpen: true })
}

/**
 * ⌘J: the Delegate comes into view when it's closed or waiting at the edge, and closes when it's in view.
 * Returns what it did, for tests and the menu.
 */
export function toggleDelegate(): 'shown' | 'closed' {
  const { delegateOpen } = useScop.getState()
  if (delegateOpen && !isParked('delegate')) {
    useScop.getState().setUi({ delegateOpen: false })
    return 'closed'
  }
  showDelegate()
  return 'shown'
}
