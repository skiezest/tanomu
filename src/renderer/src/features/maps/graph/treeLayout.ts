/**
 * A tidy left-to-right tree over a link graph: breadth-first from the root
 * notes, so every note sits at its shortest link distance from a root. Leaves
 * take one row each and parents centre on their children. Links that are not
 * part of the tree (cross links) are left for the caller to draw quieter.
 */

export interface TreeNodeInput {
  id: string
  label: string
}

export interface TreeLayout {
  /** World position per node id. */
  positions: Map<string, { x: number; y: number }>
  /** Child id → parent id, for the edges the tree is made of. */
  parent: Map<string, string>
}

export const TREE_COLUMN = 170
export const TREE_ROW = 30

export function treeLayout(nodes: TreeNodeInput[], links: { source: string; target: string }[], roots: string[]): TreeLayout {
  const label = new Map(nodes.map((n) => [n.id, n.label]))
  const adjacent = new Map<string, Set<string>>(nodes.map((n) => [n.id, new Set()]))
  for (const { source, target } of links) {
    adjacent.get(source)?.add(target)
    adjacent.get(target)?.add(source)
  }
  const byLabel = (a: string, b: string) => label.get(a)!.localeCompare(label.get(b)!, undefined, { numeric: true, sensitivity: 'base' })

  // Named roots first, then whatever is left, best-connected first, so every component gets a tree.
  const rest = nodes.map((n) => n.id).sort((a, b) => adjacent.get(b)!.size - adjacent.get(a)!.size || byLabel(a, b))
  const starts = [...roots.filter((id) => adjacent.has(id)), ...rest]

  const parent = new Map<string, string>()
  const children = new Map<string, string[]>()
  const seen = new Set<string>()
  const trees: string[] = []
  for (const start of starts) {
    if (seen.has(start)) continue
    seen.add(start)
    trees.push(start)
    let ring = [start]
    while (ring.length) {
      const next: string[] = []
      for (const id of ring) {
        const kids = [...adjacent.get(id)!].filter((k) => !seen.has(k)).sort(byLabel)
        kids.forEach((k) => {
          seen.add(k)
          parent.set(k, id)
        })
        children.set(id, kids)
        next.push(...kids)
      }
      ring = next
    }
  }

  const positions = new Map<string, { x: number; y: number }>()
  let row = 0
  const place = (id: string, depth: number): number => {
    const kids = children.get(id) ?? []
    const ys = kids.map((k) => place(k, depth + 1))
    const y = ys.length ? (ys[0] + ys[ys.length - 1]) / 2 : row++ * TREE_ROW
    positions.set(id, { x: depth * TREE_COLUMN, y })
    return y
  }
  for (const root of trees) {
    place(root, 0)
    row += 0.5 // a little air between separate trees
  }

  // Centre on the origin, where the graph layout is centred too.
  const ys = [...positions.values()].map((p) => p.y)
  const xs = [...positions.values()].map((p) => p.x)
  const dy = (Math.min(...ys) + Math.max(...ys)) / 2
  const dx = (Math.min(...xs) + Math.max(...xs)) / 2
  for (const p of positions.values()) {
    p.x -= dx
    p.y -= dy
  }
  return { positions, parent }
}
