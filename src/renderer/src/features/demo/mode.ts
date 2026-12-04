/**
 * Demo mode: the page was opened with `?demo`. It runs on the in-page bridge with
 * scripted agents and a fake workspace kept apart from the real one. The desktop
 * app opens it as `?demo=app` in a window of its own (main/demo-window.ts).
 */
const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search)

export const isDemo = params.has('demo')

/** Opened by the desktop app: leaving the demo closes its window. */
export const demoInAppWindow = params.get('demo') === 'app'

/** The window sits on macOS vibrancy, so the translucent surfaces can show it. */
export const demoGlass = isDemo && params.has('glass')

/** Where the demo keeps its workspace between reloads; never the real workspace's key. */
export const DEMO_STORAGE_KEY = 'scop.demo.workspace.v1'
