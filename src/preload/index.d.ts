import type { ScopBridge } from '@shared/bridge'

declare global {
  interface Window {
    /** Set by the Electron preload script; absent in the web build. */
    scop?: ScopBridge
  }
}

export {}
