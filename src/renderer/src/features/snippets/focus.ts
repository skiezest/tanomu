/**
 * The keyboard way into a snippet: U moves focus to the newest one still
 * waiting for an answer on screen (the open task's thread, or the Delegate),
 * on its first control, so Space ticks and ⌘↵ sends without the pointer.
 */

export const SNIPPET_FOCUS_BINDING = 'u'

/** The first thing to pick (a row or a card), else the first button. */
const ITEMS = '.snippet-row__input:not(:disabled), button.snippet-card:not(:disabled)'
const CONTROLS = 'input:not(:disabled), button:not(:disabled)'

function newestOpen(): HTMLElement | undefined {
  if (typeof document === 'undefined') return undefined
  // Shown and not part of a demo (demos are inert).
  const all = [...document.querySelectorAll<HTMLElement>('.snippet[data-live]')].filter((el) => el.getClientRects().length > 0 && !el.closest('[inert]'))
  // The Delegate first while you're in it, otherwise whatever is newest on the page.
  const inDelegate = all.filter((el) => el.closest('.delegate-island'))
  const focusInDelegate = !!document.activeElement?.closest('.delegate-island')
  return (focusInDelegate && inDelegate.length ? inDelegate : all).at(-1)
}

export const openSnippetShown = (): boolean => !!newestOpen()

export function focusOpenSnippet(): void {
  const snippet = newestOpen()
  if (!snippet) return
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  snippet.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
  const first = snippet.querySelector<HTMLElement>(ITEMS) ?? snippet.querySelector<HTMLElement>(CONTROLS) ?? snippet
  first.focus({ preventScroll: true })
}
