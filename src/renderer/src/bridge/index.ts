import type { ScopBridge } from '@shared/bridge'
import { createWebBridge } from './web'

declare global {
  interface Window {
    scop?: ScopBridge
  }
}

/** The desktop app injects `window.scop` from the preload script; a browser gets the in-page bridge. */
export const bridge: ScopBridge = window.scop ?? createWebBridge()
