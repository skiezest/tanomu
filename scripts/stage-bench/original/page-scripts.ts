/**
 * Scripts the browser driver evaluates in the page. Kept as plain JavaScript
 * strings, not functions, so bundler transforms can't leak helpers into them.
 */

/**
 * A text snapshot for the agent: title, URL, viewport, the interactive elements
 * (each tagged with a ref like e12 for scop_browser_click {ref}) and visible text.
 */
export const READ_PAGE = String.raw`(() => {
  const MAX_ELEMENTS = 200, MAX_TEXT = 4000
  const state = (window.__scopRefs ??= { next: 1 })
  const vw = innerWidth, vh = innerHeight
  const selector = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=switch],[role=option],[contenteditable=""],[contenteditable=true],[tabindex]:not([tabindex="-1"])'
  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim().slice(0, 80)
  const lines = []
  for (const el of document.querySelectorAll(selector)) {
    if (lines.length >= MAX_ELEMENTS) break
    const style = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    if (style.visibility === 'hidden' || style.display === 'none' || rect.width < 1 || rect.height < 1) continue
    let ref = el.getAttribute('data-scop-ref')
    if (!ref) { ref = 'e' + state.next++; el.setAttribute('data-scop-ref', ref) }
    const role = el.getAttribute('role') || (el.tagName === 'INPUT' ? 'input[' + (el.type || 'text') + ']' : el.tagName.toLowerCase())
    const name = clean(el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('name'))
    const x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height / 2)
    const where = y < 0 ? 'above, scroll up' : y > vh ? 'below, scroll down' : x < 0 || x > vw ? 'off to the side' : x + ',' + y
    const extra = [el.disabled ? 'disabled' : '', el.checked ? 'checked' : '', document.activeElement === el ? 'focused' : ''].filter(Boolean).join(' ')
    lines.push('[' + ref + '] ' + role + (name ? ' "' + name + '"' : '') + ' @ ' + where + (extra ? ' (' + extra + ')' : ''))
  }
  const body = (document.body ? document.body.innerText : '').replace(/\n{3,}/g, '\n\n').trim()
  return [
    '# ' + (document.title || '(untitled)'),
    location.href,
    'Viewport ' + vw + 'x' + vh + ', scrolled to ' + Math.round(scrollX) + ',' + Math.round(scrollY) + ' of ' + document.documentElement.scrollWidth + 'x' + document.documentElement.scrollHeight,
    '',
    '## Interactive elements (ref, role, name @ x,y in the viewport)',
    lines.length ? lines.join('\n') : '(none)',
    '',
    '## Text',
    body.length > MAX_TEXT ? body.slice(0, MAX_TEXT) + '\n…(cut)' : body || '(empty)',
  ].join('\n')
})()`

/** Scrolls the element matching a selector into view and returns its center, or null. */
export function locate(selector: string): string {
  return `(() => {
  const el = document.querySelector(${JSON.stringify(selector)})
  if (!el) return null
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  const rect = el.getBoundingClientRect()
  return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
})()`
}

/** Center of the focused element, so a typing marker lands on the field. */
export const FOCUSED_POINT = `(() => {
  const el = document.activeElement
  if (!el || el === document.body) return null
  const rect = el.getBoundingClientRect()
  return { x: Math.round(rect.left + Math.min(rect.width / 2, 24)), y: Math.round(rect.top + rect.height / 2) }
})()`

export const PAGE_INFO = `({ url: location.href, title: document.title, ready: document.readyState, width: innerWidth, height: innerHeight })`
