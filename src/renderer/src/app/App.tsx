import { useRef } from 'react'
import { Group, Panel } from 'react-resizable-panels'
import { Island, Splitter, Toaster } from '@/ds'
import { Lightbox } from '@/features/board/Lightbox'
import { AttachmentViewer } from '@/features/board/AttachmentViewer'
import { useScop } from '@/state/store'
import { parkedEnd, useStrip } from '@/state/strip'
import { shownView } from '@/state/home'
import { BOARD_ENABLED, DELEGATE_ENABLED } from '@shared/product'
import { BoardView, CreateTaskDialog, TaskView } from '@/features/board'
import { ImportSessionsDialog } from '@/features/import/ImportSessionsDialog'
import { MapsView, useCodebaseSkillsMaps } from '@/features/maps'
import { useDelegatePlacement, useDelegateWatcher } from '@/features/delegate'
import { useEvalEvents } from '@/features/evals'
import { AgentsView } from '@/features/agents'
import { ReviewView } from '@/features/review'
import { GuideView, useSetupFlow } from '@/features/guide'
import { SettingsView } from '@/features/settings'
import { InstallPrompt, UpdatePrompt } from '@/features/shipping'
import { useLimitNotices } from '@/features/limits'
import { CleanupDialog, useDiskNotices } from '@/features/cleanup'
import { TopBar } from './TopBar'
import { StripEdges } from './StripEdge'
import { useStripLayout } from './useStripLayout'
import { DelegateDock, DelegateWindow } from './DelegateWindow'
import { CommandPalette } from './CommandPalette'
import { NewProjectDialog } from './NewProjectDialog'
import { ShortcutsDialog } from './ShortcutsDialog'
import { FirstRun } from './FirstRun'
import { isDemo } from '@/features/demo'
import { FolderDrop } from './FolderDrop'
import { useHistoryGestures } from './useHistoryGestures'
import { useShortcuts } from './useShortcuts'
import { useTheme } from './useTheme'
import { useNative } from './useNative'
import './App.css'

/**
 * The window: a top bar with the project dropdown (which also holds the machine and Settings), the Board / Maps switch
 * (only Maps while the board is off, shared/product) and search (no sidebar; mind maps keep their own), then islands.
 * The main island follows the current view; the Delegate floats at the bottom right, like Linear's agent, or
 * docks as a panel on the right. Every split is resizable. On the maps, the sidebar and a docked Delegate take turns
 * when the window has no room for both beside the note and the graph (state/strip.ts): the columns slide, and the
 * one out of view peeks in at its edge (StripEdge).
 */
export function App() {
  useShortcuts()
  useHistoryGestures()
  useTheme()
  useNative()
  useDelegateWatcher()
  useEvalEvents()
  useSetupFlow()
  useCodebaseSkillsMaps()
  useLimitNotices(BOARD_ENABLED)
  useDiskNotices()
  const delegateOpen = useScop((s) => s.delegateOpen)
  const placement = useDelegatePlacement()
  // The Delegate has its own switch: with the board off it looks after the maps and skills (shared/product).
  const delegate = BOARD_ENABLED || DELEGATE_ENABLED
  const docked = delegate && placement === 'docked' && delegateOpen
  const body = useRef<HTMLDivElement>(null)
  const strip = useStripLayout(body, docked)
  const parked = useStrip(parkedEnd)

  return (
    <div className="app">
      <TopBar />
      {/* The frame stays put and fades the columns out at the window's sides; the body is the row of columns, which
          leans toward a waiting end under the pointer (App.css, StripEdge). */}
      <div className="app__frame" data-parked={parked}>
        <div ref={body} className="app__body" data-parked={parked}>
          <Group orientation="horizontal" className="app__group" id="scop-layout">
            <Panel id="main" minSize={420} className="app__panel app__main">
              <MainView />
            </Panel>
            {docked && (
              <>
                <Splitter disabled={strip.dock.parked} />
                <Panel
                  id="delegate"
                  panelRef={strip.dock.panelRef}
                  defaultSize={380}
                  minSize={320}
                  maxSize={560}
                  collapsible
                  collapsedSize={0}
                  // Keeps its width as the window or the strip's lanes change, as an inspector does; the main view takes the difference.
                  groupResizeBehavior="preserve-pixel-size"
                  onResize={strip.dock.onResize}
                  inert={strip.dock.parked || undefined}
                  className="app__panel app__dock"
                >
                  <DelegateDock />
                </Panel>
              </>
            )}
          </Group>
        </div>
        <StripEdges />
      </div>

      {delegate && <DelegateWindow />}
      <CommandPalette />
      {BOARD_ENABLED && <CreateTaskDialog />}
      {BOARD_ENABLED && <ImportSessionsDialog />}
      <NewProjectDialog />
      <ShortcutsDialog />
      <CleanupDialog />
      {/* The welcome demo tells the board's story, so it waits for the board to come back (shared/product). */}
      {!isDemo && BOARD_ENABLED && <FirstRun />}
      <FolderDrop />
      <Toaster />
      <UpdatePrompt />
      <InstallPrompt />
      <Lightbox />
      <AttachmentViewer />
    </div>
  )
}

function MainView() {
  const view = useScop((s) => shownView(s.view))
  switch (view.kind) {
    case 'board':
      return (
        <Island as="main">
          <BoardView />
        </Island>
      )
    case 'task':
      return (
        <Island as="main">
          <TaskView key={view.taskId} taskId={view.taskId} />
        </Island>
      )
    case 'review':
      return (
        <Island as="main">
          <ReviewView key={view.taskId} taskId={view.taskId} material={view.material} />
        </Island>
      )
    case 'maps':
      return <MapsView mapId={view.mapId} path={view.path} allMaps={view.allMaps} evalId={view.evalId} />
    case 'agents':
      return (
        <Island as="main">
          <AgentsView key={view.filter} filter={view.filter} />
        </Island>
      )
    case 'guide':
      return (
        <Island as="main">
          <GuideView />
        </Island>
      )
    case 'settings':
      return (
        <Island as="main">
          <SettingsView section={view.section ?? 'general'} />
        </Island>
      )
  }
}
