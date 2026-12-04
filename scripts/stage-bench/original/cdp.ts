/**
 * The slice of the Chrome DevTools Protocol the Stage's browser driver needs.
 * Electron's webContents.debugger and Playwright's CDPSession both fit it, so
 * the driver runs the same against the app's browser and a test Chromium.
 */
export interface Cdp {
  send<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>
}

/** CDP modifier bits for Input.dispatch*Event. */
export const MODIFIER = { alt: 1, ctrl: 2, meta: 4, shift: 8 } as const
