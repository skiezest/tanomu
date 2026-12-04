import { useCallback, useMemo, useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { FilePlus2 } from '@/ds/icons'
import { Button, EmptyState, Island, motionPresets } from '@/ds'
import { dirName, isInstructionFile, isSkillFile } from '../links'
import type { MapModel } from '../useMapModel'
import type { WikiContext } from './wikiExtensions'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'
import { InlineTitle } from './InlineTitle'
import { NoteTabs } from './NoteTabs'
import type { NoteTabs as NoteTabsState } from './useNoteTabs'
import { Backlinks } from './Backlinks'
import { NoteReaders } from './NoteReaders'
import './MapEditor.css'

interface MapEditorProps {
  model: MapModel
  path?: string
  tabs: NoteTabsState
}

/** Center island: tabs of open notes, then the note itself (title, live preview body) and its linked mentions. */
export function MapEditor({ model, path, tabs }: MapEditorProps) {
  const file = model.files.find((f) => f.path === path)
  const { graph, files, openTarget, write } = model
  const editor = useRef<MarkdownEditorHandle>(null)

  const resolves = useCallback((target: string) => !!graph.index.resolve(target), [graph])
  const completions = useMemo(
    () =>
      files
        .filter((f) => f.path !== path)
        .map((f) => {
          const title = model.titles.get(f.path) ?? f.path
          const folder = dirName(f.path)
          return { label: title, detail: folder && !title.includes('/') ? folder : undefined }
        }),
    [files, path, model.titles],
  )
  const wiki = useMemo<WikiContext>(() => ({ resolves, completions: () => completions, open: openTarget }), [resolves, completions, openTarget])

  const onChange = useCallback((content: string) => path && write(path, content), [path, write])

  return (
    <Island as="main" className="maps-editor">
      <header className="maps-editor__header">
        <NoteTabs
          tabs={tabs.tabs}
          activePath={path}
          titles={model.titles}
          onSelect={model.open}
          onClose={tabs.close}
          onNew={() => void model.newFile()}
        />
      </header>

      <div className="maps-editor__scroll">
        <AnimatePresence mode="wait" initial={false}>
          {file ? (
            <motion.div key={file.path} className="maps-editor__page" variants={motionPresets.fade} initial="hidden" animate="visible" exit="exit">
              {dirName(file.path) && <div className="maps-editor__folder">{dirName(file.path)}</div>}
              {!startsWithTitle(file.content, model.titles.get(file.path) ?? file.path) && <InlineTitle
                title={model.titles.get(file.path) ?? file.path}
                editable={!isSkillFile(file.path) && !isInstructionFile(file.path)}
                onRename={(name) => void model.renameFile(file.path, name)}
                onDone={() => editor.current?.focusStart()}
              />}
              <MarkdownEditor ref={editor} value={file.content} onChange={onChange} wiki={wiki} linkVersion={graph} />
              <Backlinks
                backlinks={graph.backlinks.get(file.path) ?? []}
                mentions={graph.mentions.get(file.path) ?? []}
                titles={model.titles}
                onOpen={model.open}
              />
              <NoteReaders mapId={model.map.id} path={file.path} />
            </motion.div>
          ) : (
            <motion.div key="empty" className="maps-editor__empty" variants={motionPresets.fade} initial="hidden" animate="visible" exit="exit">
              <EmptyState
                icon={<FilePlus2 />}
                title={model.status === 'loading' ? 'Loading notes…' : path ? 'This note no longer exists' : 'No note open'}
                actions={
                  <Button variant="secondary" icon={<FilePlus2 />} onClick={() => void model.newFile()}>
                    New note
                  </Button>
                }
              >
                Pick a note on the left, or start a new one. Link notes with [[double brackets]].
              </EmptyState>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Island>
  )
}

/** A note that already opens with a matching H1 doesn't need the inline title above it. */
function startsWithTitle(content: string, title: string): boolean {
  const first = content.trimStart().split('\n', 1)[0] ?? ''
  const heading = /^#\s+(.+)$/.exec(first)?.[1]
  const norm = (s: string) => s.toLowerCase().replace(/[-_\s]+/g, ' ').trim()
  return heading !== undefined && norm(heading) === norm(title)
}
