import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '@/ds'
import { bridge } from '@/bridge'
import './ErrorBoundary.css'

/**
 * The last line of defence for a rendering bug: a calm page with Reload instead of a blank
 * window. The workspace saves as it changes and agents run outside the page, so reloading
 * loses nothing but what was being typed.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Tanomu UI crashed', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="crash">
        <div className="crash__card">
          <h1 className="crash__title">Something went wrong</h1>
          <p className="crash__body">This window hit a bug. Your work is saved, and agents keep running. Reload to pick up where you were.</p>
          <pre className="crash__detail">{error.message}</pre>
          <div className="crash__actions">
            {bridge.platform === 'electron' && (
              <Button variant="secondary" onClick={() => void bridge.release.revealLogs()}>
                Show logs
              </Button>
            )}
            <Button variant="primary" onClick={() => location.reload()}>
              Reload
            </Button>
          </div>
        </div>
      </div>
    )
  }
}
