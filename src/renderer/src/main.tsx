import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './ds/base.css'
// Here, not in icons.tsx: tests bundle the icons, and their bundler does not take CSS.
import './ds/icons.css'
import { bridge } from './bridge'
import { App } from './app/App'
import { DelegatePanel } from './app/DelegatePanel'
import { ErrorBoundary } from './features/shipping'
import { startPersistence } from './state/persistence'
import { isPanel } from './state/owner'
import { isDemo } from './features/demo'
import { startPanelMirror, startPanelOwner } from './features/delegate'
import { resumeInterruptedAgents } from './features/board/agentActions'
import { startQueueWatching } from './features/board/queue'
import { startPrWatching } from './features/board/prReview'
import { startBlockerWatching } from './features/board/blockers'

const render = (page: ReactNode) =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>{page}</ErrorBoundary>
    </StrictMode>,
  )

// The menu bar panel mirrors the main window: it loads no workspace, saves none and resumes no agents (state/owner.ts).
if (isPanel) void startPanelMirror().then(() => render(<DelegatePanel />))
else
  void startPersistence().then(() => {
    render(<App />)
    // Queues wait for agents cut off by a restart to be resumed, so they go after the resumed turn.
    void resumeInterruptedAgents().finally(startQueueWatching)
    startPrWatching()
    startBlockerWatching()
    if (bridge.platform === 'electron' && !isDemo) startPanelOwner()
  })
