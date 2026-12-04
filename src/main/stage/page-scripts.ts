/**
 * Scripts the browser driver evaluates in the page. Kept as plain JavaScript
 * strings, not functions, so bundler transforms can't leak helpers into them.
 * They return plain data; snapshot.ts turns it into what the agent reads.
 */

/** The elements an agent can act on. */
const INTERACTIVE =
  'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=switch],[role=option],[role=combobox],[role=textbox],[contenteditable=""],[contenteditable=true],[tabindex]:not([tabindex="-1"])'

/** Shared helpers, inlined at the top of the scripts that need them. */
const HELPERS = String.raw`
  const INTERACTIVE = ${JSON.stringify(INTERACTIVE)}
  const clean = (text) => (text || '').replace(/\s+/g, ' ').trim()
  const nameOf = (el) => {
    const labelled = el.getAttribute('aria-labelledby')
    const byId = labelled && labelled.split(/\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ')
    const label = el.labels && el.labels[0] && el.labels[0].innerText
    return clean(el.getAttribute('aria-label') || byId || (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ? label || el.getAttribute('placeholder') : el.innerText) || el.value || el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt') || el.getAttribute('name') || label).slice(0, 80)
  }
  const shown = (el) => {
    const rect = el.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) return null
    const style = getComputedStyle(el)
    if (style.visibility === 'hidden' || style.display === 'none') return null
    return rect
  }
  const centre = (rect) => ({ x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) })
`

/**
 * Everything the agent reads about the page: title, URL, viewport and scroll,
 * the interactive elements (each tagged with a ref like e12, which stays on the
 * element across reads) and the visible text.
 */
export const SNAPSHOT = String.raw`(() => {
  ${HELPERS}
  const MAX_ELEMENTS = 200
  const state = (window.__scopRefs ??= { next: 1 })
  const vw = innerWidth, vh = innerHeight
  const elements = []
  const listed = new Set()
  for (const el of document.querySelectorAll(INTERACTIVE)) {
    if (elements.length >= MAX_ELEMENTS) break
    const rect = shown(el)
    if (!rect) continue
    let ref = el.getAttribute('data-scop-ref')
    if (!ref) { ref = 'e' + state.next++; el.setAttribute('data-scop-ref', ref) }
    const role = el.getAttribute('role') || (el.tagName === 'INPUT' ? 'input[' + (el.type || 'text') + ']' : el.tagName.toLowerCase())
    const { x, y } = centre(rect)
    const where = y < 0 ? 'above, scroll up' : y > vh ? 'below, scroll down' : x < 0 || x > vw ? 'off to the side' : ''
    const value = (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.type !== 'password' && el.value && nameOf(el) !== clean(el.value) ? clean(el.value).slice(0, 60) : ''
    const flags = [el.disabled || el.getAttribute('aria-disabled') === 'true' ? 'disabled' : '', el.checked || el.getAttribute('aria-checked') === 'true' ? 'checked' : '', el.getAttribute('aria-expanded') === 'true' ? 'expanded' : '', el.getAttribute('aria-selected') === 'true' ? 'selected' : '', document.activeElement === el ? 'focused' : ''].filter(Boolean).join(' ')
    elements.push({ ref, role, name: nameOf(el), value, state: flags, where })
    listed.add(el)
  }
  // The text outside the listed elements (their names already say theirs), a line per block.
  const blocks = new Map()
  const blockOf = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      let block = blocks.get(e)
      if (block === undefined) {
        const display = getComputedStyle(e).display
        block = !display.startsWith('inline') && display !== 'contents'
        blocks.set(e, block)
      }
      if (block) return e
    }
    return document.body
  }
  const lines = []
  let line = '', lastBlock = null
  const walker = document.body ? document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT) : null
  for (let node = walker && walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement
    const piece = node.textContent.replace(/\s+/g, ' ')
    if (!parent || !piece.trim() || parent.closest('script,style,noscript,template')) continue
    const owner = parent.closest(INTERACTIVE)
    if (owner && listed.has(owner)) continue
    if (parent.checkVisibility ? !parent.checkVisibility({ visibilityProperty: true }) : !shown(parent)) continue
    const block = blockOf(parent)
    if (block !== lastBlock) { if (line.trim()) lines.push(line.trim()); line = ''; lastBlock = block }
    line += piece
  }
  if (line.trim()) lines.push(line.trim())
  return {
    title: document.title,
    url: location.href,
    viewport: { width: vw, height: vh },
    scroll: { x: Math.round(scrollX), y: Math.round(scrollY), width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
    elements,
    text: lines.join('\n'),
  }
})()`

/**
 * Finds an element by CSS selector or by name (its accessible name, label,
 * placeholder or visible text), scrolls it into view and returns its centre,
 * or null while it isn't on the page.
 */
export function find(target: { selector: string } | { name: string }): string {
  return String.raw`(() => {
  ${HELPERS}
  const target = ${JSON.stringify(target)}
  let el = null
  if (target.selector) el = [...document.querySelectorAll(target.selector)].find(shown) || null
  else {
    const wanted = clean(target.name).toLowerCase()
    const candidates = [...document.querySelectorAll(INTERACTIVE)].filter(shown)
    const named = candidates.map((el) => [el, nameOf(el).toLowerCase()])
    el = (named.find(([, name]) => name === wanted) || named.find(([, name]) => name.startsWith(wanted)) || named.find(([, name]) => name.includes(wanted)) || [])[0] || null
    if (!el) {
      // Visible text outside the interactive elements: the smallest element that holds it.
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!clean(node.textContent).toLowerCase().includes(wanted)) continue
        const parent = node.parentElement
        if (parent && shown(parent)) { el = parent.closest(INTERACTIVE) || parent; break }
      }
    }
  }
  if (!el) return null
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  const rect = el.getBoundingClientRect()
  const ref = el.getAttribute('data-scop-ref')
  return { ...centre(rect), ref, name: nameOf(el), disabled: !!(el.disabled || el.getAttribute('aria-disabled') === 'true') }
})()`
}

/**
 * Resolves once the page has gone quiet: no change to its elements or text, and
 * no scrolling, for \`quietMs\`; or after \`maxMs\` whatever happens. Inline style
 * changes don't count, so animations driven from script don't hold it up.
 */
export function settle(quietMs: number, maxMs: number): string {
  return `new Promise((resolve) => {
  const start = performance.now()
  let last = start, sx = scrollX, sy = scrollY
  const observer = new MutationObserver((records) => {
    if (records.some((r) => r.type !== 'attributes' || r.attributeName !== 'style')) last = performance.now()
  })
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true })
  const tick = () => {
    const now = performance.now()
    if (scrollX !== sx || scrollY !== sy) { sx = scrollX; sy = scrollY; last = now }
    if (now - last >= ${quietMs} || now - start >= ${maxMs}) { observer.disconnect(); resolve(Math.round(now - start)) }
    else setTimeout(tick, 16)
  }
  setTimeout(tick, ${quietMs})
})`
}

/** Whether some visible text on the page contains this (case-insensitive). */
export function hasText(text: string): string {
  return `(document.body ? document.body.innerText : '').toLowerCase().replace(/\\s+/g, ' ').includes(${JSON.stringify(text.toLowerCase().replace(/\s+/g, ' ').trim())})`
}

/** Selects everything in the focused field, so the next text replaces it. */
export const SELECT_FOCUSED = `(() => {
  const el = document.activeElement
  if (!el || el === document.body) return false
  if (typeof el.select === 'function') el.select()
  else document.execCommand('selectAll')
  return true
})()`

/** Center of the focused element, so a typing marker lands on the field. */
export const FOCUSED_POINT = `(() => {
  const el = document.activeElement
  if (!el || el === document.body) return null
  const rect = el.getBoundingClientRect()
  return { x: Math.round(rect.left + Math.min(rect.width / 2, 24)), y: Math.round(rect.top + rect.height / 2) }
})()`

export const PAGE_INFO = `({ url: location.href, title: document.title, ready: document.readyState, width: innerWidth, height: innerHeight })`
