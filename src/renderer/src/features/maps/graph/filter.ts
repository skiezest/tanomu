import type { GraphInput } from './engine'
import type { GraphFilters } from './settings'

/**
 * Applies Obsidian's graph filters to a graph: unresolved links, the local
 * neighbourhood of a note, the search query and orphans, in that order, so an
 * orphan is judged by the links that survive the other filters.
 */
export function filterGraph(input: GraphInput, filters: GraphFilters, center?: string): GraphInput {
  let nodes = filters.showUnresolved ? input.nodes : input.nodes.filter((n) => !n.ghost)
  if (center) {
    const near = neighbourhood(input, center, filters.depth)
    nodes = nodes.filter((n) => near.has(n.id))
  }
  const query = filters.search.trim().toLowerCase()
  if (query) nodes = nodes.filter((n) => n.id === center || n.label.toLowerCase().includes(query))

  const kept = new Set(nodes.map((n) => n.id))
  const links = input.links.filter((l) => kept.has(l.source) && kept.has(l.target))
  if (filters.showOrphans) return { nodes, links }

  const linked = new Set(links.flatMap((l) => [l.source, l.target]))
  return { nodes: nodes.filter((n) => n.id === center || linked.has(n.id)), links }
}

/** Ids within `depth` links of `center`, following links in both directions. */
function neighbourhood({ links }: GraphInput, center: string, depth: number): Set<string> {
  const adjacent = new Map<string, string[]>()
  for (const { source, target } of links) {
    const from = adjacent.get(source) ?? []
    const to = adjacent.get(target) ?? []
    from.push(target)
    to.push(source)
    adjacent.set(source, from)
    adjacent.set(target, to)
  }
  const seen = new Set([center])
  let ring = [center]
  for (let step = 0; step < depth && ring.length; step++) {
    ring = ring.flatMap((id) => adjacent.get(id) ?? []).filter((id) => !seen.has(id))
    ring.forEach((id) => seen.add(id))
  }
  return seen
}

/** Most notes a graph draws at once; past this a big map turns into an unreadable smear. */
export const GRAPH_NODE_LIMIT = 400

/**
 * Trims a big graph to its most-linked notes, always keeping `keep` (the open
 * note and the tree's roots). Returns the input untouched when it's small enough.
 */
export function limitGraph(input: GraphInput, keep: (string | undefined)[], limit = GRAPH_NODE_LIMIT): GraphInput {
  if (input.nodes.length <= limit) return input
  const degree = new Map<string, number>()
  for (const { source, target } of input.links) {
    degree.set(source, (degree.get(source) ?? 0) + 1)
    degree.set(target, (degree.get(target) ?? 0) + 1)
  }
  const kept = new Set(keep.filter((id): id is string => !!id && input.nodes.some((n) => n.id === id)))
  const ranked = [...input.nodes].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))
  for (const node of ranked) {
    if (kept.size >= limit) break
    kept.add(node.id)
  }
  return { nodes: input.nodes.filter((n) => kept.has(n.id)), links: input.links.filter((l) => kept.has(l.source) && kept.has(l.target)) }
}
