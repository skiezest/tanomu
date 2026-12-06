import type { ID } from '@shared/types'
import type { View } from './store'

type MapsView = Extract<View, { kind: 'maps' }>

/**
 * Where the mind maps open when nothing names a map (the top bar's Maps, G M, Go › Mind Maps): back on the
 * map you were on, else the first map in the project's list. There is no page of maps in between; the sidebar
 * lists them. With no maps at all it stays as it is, and the maps show their empty state. An eval opens as asked.
 */
export function landOnMaps(view: MapsView, maps: readonly { id: ID }[], last?: View): MapsView {
  if (view.mapId || view.evalId) return view
  const known = (id?: ID) => !!id && maps.some((m) => m.id === id)
  if (last?.kind === 'maps' && known(last.mapId)) return view.allMaps ? { ...last, allMaps: true } : last
  const first = maps[0]
  return first ? { ...view, mapId: first.id } : view
}
