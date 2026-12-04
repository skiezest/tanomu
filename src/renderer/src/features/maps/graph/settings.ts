import type { GraphDisplay, GraphForces } from './engine'

/** Local: around the open note. Map: the whole map. Project: every map in the project. */
export type GraphScope = 'local' | 'map' | 'project'

/** Obsidian's graph settings: filters, display and forces, remembered per viewer. */
export interface GraphSettings {
  scope: GraphScope
  filters: GraphFilters
  display: GraphDisplay
  forces: GraphForces
  /** Which panel sections are expanded. */
  open: Record<GraphSection, boolean>
}

export interface GraphFilters {
  search: string
  showOrphans: boolean
  showUnresolved: boolean
  /** Local graph only: rings of links shown around the current note. */
  depth: number
}

export type GraphSection = 'filters' | 'display' | 'forces'

export const defaultGraphSettings: GraphSettings = {
  scope: 'map',
  filters: { search: '', showOrphans: true, showUnresolved: true, depth: 1 },
  display: { nodeSize: 1, linkThickness: 1, textFade: 0.7 },
  forces: { center: 0.5, repel: 10, link: 1, distance: 80 },
  open: { filters: true, display: false, forces: false },
}

/** Fills in fields a stored preference from an older version lacks. */
export function withDefaults(stored: Partial<GraphSettings>): GraphSettings {
  const d = defaultGraphSettings
  return {
    scope: stored.scope ?? d.scope,
    filters: { ...d.filters, ...stored.filters },
    display: { ...d.display, ...stored.display },
    forces: { ...d.forces, ...stored.forces },
    open: { ...d.open, ...stored.open },
  }
}
