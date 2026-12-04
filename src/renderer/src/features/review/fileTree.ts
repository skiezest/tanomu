/**
 * The changed files as folders, the way a pull request's file tree shows them:
 * folders before files at each level, both alphabetical, and a chain of
 * folders holding nothing but one folder collapsed into a single row
 * (`App/Sources/Paywall`). The diff follows the same order, so the list and
 * the scroll always agree.
 */

export interface FolderNode<F> {
  kind: 'folder'
  /** The row's label: one folder, or a collapsed chain of them. */
  name: string
  /** The full folder path, which is also its key. */
  path: string
  depth: number
  children: TreeNode<F>[]
  /** Every file under it, in tree order. */
  files: F[]
}

export interface FileNode<F> {
  kind: 'file'
  file: F
  depth: number
}

export type TreeNode<F> = FolderNode<F> | FileNode<F>

interface Draft<F> {
  dirs: Map<string, Draft<F>>
  files: F[]
}

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true })
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

export function fileTree<F extends { path: string }>(files: readonly F[]): TreeNode<F>[] {
  const root: Draft<F> = { dirs: new Map(), files: [] }
  for (const file of files) {
    const parts = file.path.split('/')
    let node = root
    for (const part of parts.slice(0, -1)) {
      let next = node.dirs.get(part)
      if (!next) node.dirs.set(part, (next = { dirs: new Map(), files: [] }))
      node = next
    }
    node.files.push(file)
  }
  return build(root, '', 0)
}

function build<F extends { path: string }>(draft: Draft<F>, prefix: string, depth: number): TreeNode<F>[] {
  const folders = [...draft.dirs.entries()].sort(([a], [b]) => byName(a, b)).map(([name, dir]): FolderNode<F> => {
    let label = name
    let path = prefix ? `${prefix}/${name}` : name
    while (!dir.files.length && dir.dirs.size === 1) {
      const [[only, next]] = dir.dirs
      label += `/${only}`
      path += `/${only}`
      dir = next
    }
    const children = build(dir, path, depth + 1)
    return { kind: 'folder', name: label, path, depth, children, files: children.flatMap((c) => (c.kind === 'folder' ? c.files : [c.file])) }
  })
  const files = [...draft.files].sort((a, b) => byName(baseName(a.path), baseName(b.path))).map((file): FileNode<F> => ({ kind: 'file', file, depth }))
  return [...folders, ...files]
}

/** The files in the order the tree shows them. */
export const treeOrder = <F extends { path: string }>(files: readonly F[]): F[] => fileTree(files).flatMap((n) => (n.kind === 'folder' ? n.files : [n.file]))

/** The rows to draw: every node, minus what sits inside a closed folder. */
export function visibleRows<F>(nodes: TreeNode<F>[], closed: Record<string, boolean>): TreeNode<F>[] {
  return nodes.flatMap((node) => (node.kind === 'folder' && !closed[node.path] ? [node, ...visibleRows(node.children, closed)] : [node]))
}
