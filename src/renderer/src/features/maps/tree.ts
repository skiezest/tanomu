import type { MapFile } from '@shared/types'
import { fileName, isSkillFile } from './links'

export interface TreeFolder {
  kind: 'folder'
  /** Full folder path, e.g. ".claude/skills". */
  path: string
  /** Shown name; chains of single folders are compacted: ".claude/skills". */
  name: string
  children: TreeNode[]
}

export interface TreeFile {
  kind: 'file'
  path: string
  name: string
  /** A SKILL.md alone in its folder is shown as the folder: one row per skill. */
  skill?: boolean
  updatedAt?: string
}

/** Obsidian's file explorer sort orders. Folders always come first, by name. */
export type TreeSort = 'name' | 'name-desc' | 'modified' | 'modified-asc'

export type TreeNode = TreeFolder | TreeFile

/** Builds a sorted tree (folders first) from "/"-separated file paths. */
export function buildTree(files: MapFile[], sort: TreeSort = 'name'): TreeNode[] {
  const compare = comparator(sort)
  const root: TreeFolder = { kind: 'folder', path: '', name: '', children: [] }
  for (const file of files) {
    const segments = file.path.split('/')
    let folder = root
    segments.slice(0, -1).forEach((segment, i) => {
      const path = segments.slice(0, i + 1).join('/')
      let next = folder.children.find((c): c is TreeFolder => c.kind === 'folder' && c.path === path)
      if (!next) {
        next = { kind: 'folder', path, name: segment, children: [] }
        folder.children.push(next)
      }
      folder = next
    })
    folder.children.push({ kind: 'file', path: file.path, name: fileName(file.path), updatedAt: file.updatedAt })
  }
  const simplify = (node: TreeNode): TreeNode => {
    if (node.kind === 'file') return node
    const children = node.children.map(simplify).sort(compare)
    const only = children.length === 1 ? children[0] : undefined
    if (only?.kind === 'file' && isSkillFile(only.path)) return { ...only, name: node.name, skill: true }
    if (only?.kind === 'folder') return { ...only, name: `${node.name}/${only.name}` }
    return { ...node, children }
  }
  return root.children.map(simplify).sort(compare)
}

function comparator(sort: TreeSort) {
  const byName = (a: TreeNode, b: TreeNode) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  const modified = (node: TreeNode) => (node.kind === 'file' && node.updatedAt) || ''
  return (a: TreeNode, b: TreeNode): number => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
    if (a.kind === 'folder') return byName(a, b)
    switch (sort) {
      case 'name-desc':
        return byName(b, a)
      case 'modified':
        return modified(b).localeCompare(modified(a)) || byName(a, b)
      case 'modified-asc':
        return modified(a).localeCompare(modified(b)) || byName(a, b)
      default:
        return byName(a, b)
    }
  }
}

/** Every folder path in the tree, for collapsing all of them. */
export function folderPaths(nodes: TreeNode[]): string[] {
  return nodes.flatMap((node) => (node.kind === 'folder' ? [node.path, ...folderPaths(node.children)] : []))
}

/** Rows in display order, honouring collapsed folders. Used for keyboard navigation. */
export function visibleRows(nodes: TreeNode[], collapsed: Set<string>, depth = 0): { node: TreeNode; depth: number }[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.kind === 'folder' && !collapsed.has(node.path) ? visibleRows(node.children, collapsed, depth + 1) : []),
  ])
}
