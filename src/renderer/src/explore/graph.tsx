// Drawn pieces shared by the explore demos: a map graph as SVG, laid out by
// hand so every frame is the same. Its look is the futuristic direction in
// knowledge/explore/futuristic-scop.md: hairlines on a dotted grid, grey by
// default, and light only on what the story is about.

import { ScopMark } from '@/ds/ScopMark'

export type NodeState = 'rest' | 'dim' | 'lit' | 'trail' | 'ghost' | 'new' | 'stale' | 'gone'

export type GraphNode = {
  id: string
  x: number
  y: number
  /** Shown beside the dot. Filler nodes have none. */
  label?: string
  hub?: boolean
}

export type GraphEdge = [from: string, to: string]

/** One map: nodes by id, and the edges between them. */
export function graph(nodes: GraphNode[], edges: GraphEdge[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  return { nodes, edges, at: (id: string) => byId.get(id)! }
}

export function Edge({ a, b, state = 'rest', i = 0 }: { a: GraphNode; b: GraphNode; state?: NodeState; i?: number }) {
  return <line className="xg-edge" data-state={state} x1={a.x} y1={a.y} x2={b.x} y2={b.y} style={{ ['--i' as string]: i }} />
}

export function Node({ n, state = 'rest', i = 0 }: { n: GraphNode; state?: NodeState; i?: number }) {
  const r = n.hub ? 5 : n.label ? 4 : 3
  return (
    <g className="xg-node" data-state={state} data-hub={n.hub || undefined} style={{ ['--i' as string]: i }}>
      <circle className="xg-node__halo" cx={n.x} cy={n.y} r={r + 9} />
      <circle className="xg-node__dot" cx={n.x} cy={n.y} r={r} />
      {n.label && (
        <text className="xg-node__label" x={n.x + r + 7} y={n.y} dominantBaseline="central">
          {n.label}
        </text>
      )}
    </g>
  )
}

/** A dot that runs along an edge while an agent follows that link. */
export function Pulse({ a, b, run }: { a: GraphNode; b: GraphNode; run: boolean }) {
  return (
    <line
      className="xg-pulse"
      data-run={run || undefined}
      x1={a.x}
      y1={a.y}
      x2={b.x}
      y2={b.y}
      pathLength={100}
    />
  )
}

/** Scop's agent mark: the app icon's note and links (ds/ScopMark). */
export function AgentMark({ size = 16 }: { size?: number }) {
  return <ScopMark className="xg-agent" size={size} />
}
