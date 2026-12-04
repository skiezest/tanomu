/** Where a popover opens against its anchor. */
export type Placement = 'bottom-start' | 'bottom-end' | 'top-start' | 'right-start' | 'right-end'

export interface Size {
  width: number
  height: number
}

type Edges = Pick<DOMRect, 'top' | 'right' | 'bottom' | 'left'>

const GAP = 4
const MARGIN = 8

/**
 * Places a surface of `surface` size against `anchor` within `viewport`: below or
 * above it (flipping when there's no room), its start or end edge flush with the
 * anchor's, clamped inside the window. `surface` is the layout size, never a
 * bounding box taken mid-animation. Pure, so it can be tested.
 */
export function place(anchor: Edges, surface: Size, placement: Placement, viewport: Size) {
  let top: number
  let left: number
  let vertical: 'top' | 'bottom' = 'top'

  if (placement === 'right-start' || placement === 'right-end') {
    left = anchor.right + GAP
    // Right-end lines up the bottoms, for a menu opened from the foot of the window.
    top = placement === 'right-end' ? anchor.bottom - surface.height : anchor.top
    if (placement === 'right-end') vertical = 'bottom'
    if (left + surface.width > viewport.width - MARGIN) left = anchor.left - surface.width - GAP
  } else {
    const above = placement.startsWith('top')
    top = above ? anchor.top - surface.height - GAP : anchor.bottom + GAP
    if (!above && top + surface.height > viewport.height - MARGIN) top = anchor.top - surface.height - GAP
    if (above && top < MARGIN) top = anchor.bottom + GAP
    vertical = top < anchor.top ? 'bottom' : 'top'
    left = placement.endsWith('end') ? anchor.right - surface.width : anchor.left
  }

  left = clamp(left, MARGIN, viewport.width - surface.width - MARGIN)
  top = clamp(top, MARGIN, viewport.height - surface.height - MARGIN)
  const horizontal = placement === 'bottom-end' ? 'right' : 'left'
  return { top, left, origin: `${vertical} ${horizontal}` }
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
