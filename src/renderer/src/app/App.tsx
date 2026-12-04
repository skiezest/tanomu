import { Group, Panel } from 'react-resizable-panels'
import { Island, Splitter, Toaster } from '@/ds'
import { Lightbox } from '@/features/board/Lightbox'
import { AttachmentViewer } from '@/features/board/AttachmentViewer'
import { useScop } from '@/state/store'
import { shownView } from '@/state/home'
import { BOARD_ENABLED } from '@shared/product'
import { BoardView, CreateTaskDialog, TaskView } from '@/features/board'
import { ImportSessionsDialog } from '@/features/import/ImportSessionsDialog'
import { MapsView, useCodebaseSkillsMaps } from '@/features/maps'
import { useDelegatePlacement, useDelegateWatcher } from '@/features/delegate'
import { AgentsView } from '@/features/agents'
import { ReviewView } from '@/features/review'
import { GuideView, useSetupFlow } from '@/features/guide'
import { SettingsView } from '@/features/settings'
import { InstallPrompt, UpdatePrompt } from '@/features/shipping'
import { useLimitNotices } from '@/features/limits'
import { CleanupDialog, useDiskNotices } from '@/features/cleanup'
import { TopBar } from './TopBar'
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
 * docks as a panel on the right. Every split is resizable.
 */
export function App() {
  useShortcuts()
  useHistoryGestures()
  useTheme()
  useNative()
  useDelegateWatcher()
  useSetupFlow()
  useCodebaseSkillsMaps()
  useLimitNotices(BOARD_ENABLED)
  useDiskNotices()
  const delegateOpen = useScop((s) => s.delegateOpen)
  const placement = useDelegatePlacement()
  // The Delegate creates and routes tasks, so it is away while the board is (shared/product).
  const docked = BOARD_ENABLED && placement === 'docked' && delegateOpen

  return (
    <div className="app">
      <TopBar />
      <div className="app__body">
        <Group orientation="horizontal" className="app__group" id="scop-layout">
          <Panel id="main" minSize={420} className="app__panel app__main">
            <MainView />
          </Panel>
          {docked && (
            <>
              <Splitter />
              <Panel id="delegate" defaultSize={380} minSize={320} maxSize={560} className="app__panel">
                <DelegateDock />
              </Panel>
            </>
          )}
        </Group>
      </div>

      {BOARD_ENABLED && <DelegateWindow />}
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
      return <MapsView mapId={view.mapId} path={view.path} allMaps={view.allMaps} />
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
