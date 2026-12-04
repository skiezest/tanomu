import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { motion } from 'motion/react'
import { ArrowDownUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, FilePlus2, FolderGit2, FolderPlus, MoreHorizontal, Pencil, RefreshCw, Trash2 } from '@/ds/icons'
import { bridge } from '@/bridge'
import { cx, EmptyState, IconButton, Menu, Spinner, spring, Tooltip, type MenuItem } from '@/ds'
import { fileName, isInstructionFile, isSkillFile, stripExtension } from '../links'
import { requestEditorFocus } from '../editor/focusRequest'
import { buildTree, folderPaths, visibleRows, type TreeNode, type TreeSort } from '../tree'
import type { MapModel } from '../useMapModel'
import { usePreference } from '../usePreference'
import { useTreeDnd } from './useTreeDnd'
import './FileTree.css'

interface FileTreeProps {
  model: MapModel
  activePath?: string
}

const sortItems: MenuItem<TreeSort>[] = [
  { value: 'name', label: 'File name (A to Z)' },
  { value: 'name-desc', label: 'File name (Z to A)' },
  { value: 'modified', label: 'Modified time (new to old)' },
  { value: 'modified-asc', label: 'Modified time (old to new)' },
]

const rowKey = (node: TreeNode) => `${node.kind}:${node.path}`

/** The open map's level of the maps sidebar, under its name and Graph: Obsidian's file explorer toolbar and the map's files. */
export function FileTree({ model, activePath }: FileTreeProps) {
  const { map, files, graph, status } = model
  const [sort, setSort] = usePreference<TreeSort>('sort', 'name')
  const tree = useMemo(() => buildTree(files, sort), [files, sort])
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const [renaming, setRenaming] = useState<string>()
  const [sortOpen, setSortOpen] = useState(false)
  const sortAnchor = useRef<HTMLButtonElement>(null)
  const rows = useMemo(() => visibleRows(tree, collapsed), [tree, collapsed])
  const folders = useMemo(() => folderPaths(tree), [tree])
  const allCollapsed = folders.length > 0 && folders.every((f) => collapsed.has(f))
  // Roving tab stop: Tab lands on the open file (or the first row), arrows move from there.
  const tabStop = Math.max(0, rows.findIndex(({ node }) => node.path === activePath))
  const listRef = useRef<HTMLDivElement>(null)

  const toggle = (path: string, open?: boolean) =>
    setCollapsed((current) => {
      const next = new Set(current)
      const shouldOpen = open ?? next.has(path)
      if (shouldOpen) next.delete(path)
      else next.add(path)
      return next
    })

  const dnd = useTreeDnd(model, (folder) => toggle(folder, true))

  const fresh = useRef<string>(undefined)
  const createFile = async (folder?: string) => {
    if (folder) toggle(folder, true)
    const path = await model.newFile(folder)
    fresh.current = path
    setRenaming(`file:${path}`)
  }
  const createFolder = async () => setRenaming(`folder:${await model.newFolder()}`)

  const focusRow = (index: number) => {
    const target = listRef.current?.querySelector<HTMLElement>(`[data-row="${Math.max(0, Math.min(rows.length - 1, index))}"]`)
    target?.focus()
  }

  const onKeyDown = (event: KeyboardEvent, index: number, node: TreeNode) => {
    if (renaming) return
    // ⌘← / ⌘→ are the app's back and forward, not folder collapse and expand.
    if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && (event.metaKey || event.ctrlKey)) return
    const handled = () => event.preventDefault()
    switch (event.key) {
      case 'ArrowDown':
        handled()
        return focusRow(index + 1)
      case 'ArrowUp':
        handled()
        return focusRow(index - 1)
      case 'ArrowRight':
        if (node.kind === 'folder') toggle(node.path, true)
        return handled()
      case 'ArrowLeft':
        if (node.kind === 'folder') toggle(node.path, false)
        return handled()
      case 'Enter':
      case ' ':
        handled()
        return node.kind === 'folder' ? toggle(node.path) : model.open(node.path)
      case 'F2':
        if (renamable(node)) setRenaming(rowKey(node))
        return handled()
      case 'Backspace':
      case 'Delete':
        if (node.kind === 'file' && (event.metaKey || event.ctrlKey)) {
          handled()
          void model.deleteFile(node.path)
        }
    }
  }

  const finishRename = (node: TreeNode, name: string | undefined) => {
    setRenaming(undefined)
    if (name !== undefined) void (node.kind === 'folder' ? model.renameFolder(node.path, name) : model.renameFile(node.path, name))
    // A fresh note goes straight to writing.
    if (node.path === fresh.current) {
      fresh.current = undefined
      requestEditorFocus()
    }
  }

  return (
    <div className="maps-tree">
      <div className="maps-tree__bar">
        <h2 className="maps-tree__heading">{map.kind === 'skills' ? 'Skills' : 'Notes'}</h2>
        <div className="maps-tree__toolbar" role="toolbar" aria-label="File actions">
          <Tooltip label="New note">
            <IconButton size="sm" label="New note" icon={<FilePlus2 />} onClick={() => void createFile()} />
          </Tooltip>
          <Tooltip label="New folder">
            <IconButton size="sm" label="New folder" icon={<FolderPlus />} onClick={() => void createFolder()} />
          </Tooltip>
          <Tooltip label="Change sort order">
            <IconButton ref={sortAnchor} size="sm" label="Change sort order" icon={<ArrowDownUp />} active={sortOpen} onClick={() => setSortOpen(true)} />
          </Tooltip>
          <Menu open={sortOpen} onClose={() => setSortOpen(false)} anchor={sortAnchor} items={sortItems} selected={sort} onSelect={setSort} placeholder="Sort by…" />
          <Tooltip label={allCollapsed ? 'Expand all' : 'Collapse all'}>
            <IconButton
              size="sm"
              label={allCollapsed ? 'Expand all' : 'Collapse all'}
              icon={allCollapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
              disabled={folders.length === 0}
              onClick={() => setCollapsed(new Set(allCollapsed ? [] : folders))}
            />
          </Tooltip>
          {map.kind === 'skills' && (
            <Tooltip label="Rescan codebase">
              <IconButton
                size="sm"
                label="Rescan codebase"
                icon={status === 'loading' ? <Spinner size={12} /> : <RefreshCw />}
                onClick={() => void model.reload()}
              />
            </Tooltip>
          )}
        </div>
      </div>

      <div className="maps-tree__list" ref={listRef} role="tree" aria-label={`${map.name} files`} {...dnd.list}>
        {status === 'loading' && files.length === 0 && (
          <div className="maps-tree__loading">
            <Spinner />
          </div>
        )}
        {status === 'error' && <EmptyState title="Couldn’t read the folder">{model.error}</EmptyState>}
        {status === 'ready' && files.length === 0 && (
          <EmptyState title={map.kind === 'skills' ? 'No skills found' : 'No notes yet'}>
            {map.kind === 'skills' ? 'Add skills under .claude/skills, or a CLAUDE.md, then rescan.' : 'Create a note to start this map.'}
          </EmptyState>
        )}
        {rows.map(({ node, depth }, index) => (
          <TreeRow
            key={rowKey(node)}
            node={node}
            depth={depth}
            index={index}
            tabbable={index === tabStop}
            title={rowTitle(node, model.titles)}
            active={node.kind === 'file' && node.path === activePath}
            expanded={node.kind === 'folder' && !collapsed.has(node.path)}
            backlinks={node.kind === 'file' ? (graph.backlinks.get(node.path)?.length ?? 0) : 0}
            renaming={renaming === rowKey(node)}
            drag={dnd.row(node, rowTitle(node, model.titles), renaming === rowKey(node))}
            onOpen={() => (node.kind === 'folder' ? toggle(node.path) : model.open(node.path))}
            onRename={(name) => finishRename(node, name)}
            onAction={(action) => {
              if (action === 'rename') setRenaming(rowKey(node))
              else if (action === 'new') void createFile(node.path)
              else void model.deleteFile(node.path)
            }}
            onKeyDown={(event) => onKeyDown(event, index, node)}
          />
        ))}
      </div>

      {map.rootPath && (
        <button className="maps-tree__root" title="Reveal in Finder" onClick={() => void bridge.files.reveal(map.rootPath!)}>
          <FolderGit2 />
          <span>{shortenPath(map.rootPath)}</span>
        </button>
      )}
    </div>
  )
}

type RowAction = 'new' | 'rename' | 'delete'
const fileActions: MenuItem<RowAction>[] = [
  { value: 'rename', label: 'Rename', icon: <Pencil />, hint: 'F2' },
  { value: 'delete', label: 'Delete', icon: <Trash2 />, hint: '⌘⌫' },
]
const folderActions: MenuItem<RowAction>[] = [
  { value: 'new', label: 'New note', icon: <FilePlus2 /> },
  { value: 'rename', label: 'Rename', icon: <Pencil />, hint: 'F2' },
]

/** A skill is named by its folder and CLAUDE.md by convention, so neither renames from here. */
const renamable = (node: TreeNode) => node.kind === 'folder' || (!isSkillFile(node.path) && !isInstructionFile(node.path))

interface TreeRowProps {
  node: TreeNode
  depth: number
  index: number
  tabbable: boolean
  title: string
  active: boolean
  expanded: boolean
  backlinks: number
  renaming: boolean
  /** Drag and drop props from useTreeDnd. */
  drag: ReturnType<ReturnType<typeof useTreeDnd>['row']>
  onOpen: () => void
  onRename: (name: string | undefined) => void
  onAction: (action: RowAction) => void
  onKeyDown: (event: KeyboardEvent) => void
}

function TreeRow({ node, depth, index, tabbable, title, active, expanded, backlinks, renaming, drag, onOpen, onRename, onAction, onKeyDown }: TreeRowProps) {
  const rowRef = useRef<HTMLDivElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const isFile = node.kind === 'file'
  const actions = (isFile ? fileActions : folderActions).filter((a) => a.value !== 'rename' || renamable(node))

  useEffect(() => {
    if (active && document.activeElement?.closest('.maps-tree') == null) rowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return (
    <div
      ref={rowRef}
      role="treeitem"
      aria-selected={active}
      aria-expanded={isFile ? undefined : expanded}
      tabIndex={tabbable ? 0 : -1}
      data-row={index}
      className={cx('maps-tree__row', active && 'maps-tree__row--active', menuOpen && 'maps-tree__row--menu')}
      style={{ ['--depth' as string]: depth }}
      {...drag}
      onClick={onOpen}
      onDoubleClick={(event) => {
        if (!renamable(node)) return
        event.preventDefault()
        onAction('rename')
      }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => {
        event.preventDefault()
        setMenuOpen(true)
      }}
    >
      {depth > 0 && <span className="maps-tree__guides" aria-hidden />}
      {active && <motion.span layoutId="maps-tree-selection" className="maps-tree__selection" transition={spring.layout} />}
      {!isFile && <ChevronRight className={cx('maps-tree__chevron', expanded && 'maps-tree__chevron--open')} />}

      {renaming ? (
        <RenameInput initial={isFile ? title : fileName(node.path)} onDone={onRename} />
      ) : (
        <span className={cx('maps-tree__label', !isFile && 'maps-tree__label--folder')}>{title}</span>
      )}

      {!renaming && (
        <>
          {backlinks > 0 && (
            <span className="maps-tree__count" title={`${backlinks} linked mention${backlinks === 1 ? '' : 's'}`}>
              {backlinks}
            </span>
          )}
          <button
            className="maps-tree__more"
            aria-label={isFile ? 'File actions' : 'Folder actions'}
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation()
              setMenuOpen(true)
            }}
          >
            <MoreHorizontal />
          </button>
          <Menu
            open={menuOpen}
            onClose={() => setMenuOpen(false)}
            anchor={rowRef}
            placement="bottom-end"
            items={actions}
            placeholder="Actions…"
            onSelect={onAction}
          />
        </>
      )}
    </div>
  )
}

function RenameInput({ initial, onDone }: { initial: string; onDone: (name: string | undefined) => void }) {
  const [value, setValue] = useState(initial.replace(/\.md$/, ''))
  const done = useRef(false)
  const finish = (name: string | undefined) => {
    if (done.current) return
    done.current = true
    onDone(name)
  }
  return (
    <input
      autoFocus
      className="maps-tree__rename"
      data-keeps-text
      value={value}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onBlur={() => finish(value)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') finish(value)
        if (event.key === 'Escape') finish(undefined)
      }}
    />
  )
}

/** Skills show their folder (or front-matter) name, instruction files their file name, notes drop ".md". */
function rowTitle(node: TreeNode, titles: Map<string, string>): string {
  if (node.kind === 'folder' || node.skill || isInstructionFile(node.path)) return node.name
  if (isSkillFile(node.path)) return titles.get(node.path) ?? node.name
  return stripExtension(node.name)
}

function shortenPath(path: string): string {
  return path.replace(/^\/(Users|home)\/[^/]+/, '~')
}
