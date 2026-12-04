import type { MapFile, MindMap } from '@shared/types'
import { buildMapGraph } from './links'

export interface GraphJob {
  id: number
  files: MapFile[]
  kind: MindMap['kind']
}

/** Builds a big map's graph off the window's thread. The link index holds a function, so the window rebuilds it. */
self.onmessage = (event: MessageEvent<GraphJob>) => {
  const { id, files, kind } = event.data
  const { ghosts, edges, backlinks, mentions } = buildMapGraph(files, kind)
  self.postMessage({ id, ghosts, edges, backlinks, mentions })
}
