import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// The menu surface is pure CSS, so these read the stylesheets (tests run from the repo root).
const tokens = readFileSync('src/renderer/src/ds/tokens.css', 'utf8')
const popover = readFileSync('src/renderer/src/ds/Popover.css', 'utf8')

/** The value a custom property is given inside the first block that `selector` opens, after `from`. */
function declared(css: string, selector: string, name: string, from = 0): string | undefined {
  const start = css.indexOf(`${selector} {`, from)
  if (start < 0) return undefined
  const body = css.slice(start, css.indexOf('}', start))
  return body.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim()
}

const px = (value: string | undefined) => Number(value?.match(/^(\d+)px$/)?.[1])

test('a menu is rounder than a control, and its rows sit concentric inside it', () => {
  const padding = px(declared(tokens, ':root', '--menu-padding'))
  const item = px(declared(tokens, ':root', '--radius-menu-item'))
  const control = px(declared(tokens, ':root', '--radius-sm'))
  assert.ok(item > control, 'rows are rounder than buttons')
  assert.equal(declared(tokens, ':root', '--radius-menu'), 'calc(var(--radius-menu-item) + var(--menu-padding))')
  assert.equal(item + padding, 14)
})

test('menus and popovers draw the translucent, blurred menu surface', () => {
  assert.equal(declared(popover, '.ds-popover', 'background'), 'var(--bg-menu)')
  assert.equal(declared(popover, '.ds-popover', 'backdrop-filter'), 'var(--blur-menu)')
  assert.equal(declared(popover, '.ds-popover', 'border-radius'), 'var(--radius-menu)')
  assert.match(declared(tokens, ':root', '--bg-menu') ?? '', /color-mix\(.*var\(--bg-menu-solid\) var\(--menu-alpha\)/)
  const alpha = Number(declared(tokens, ':root', '--menu-alpha')?.replace('%', ''))
  assert.ok(alpha < 100, 'translucent by default')
})

test('the menu blur ends opaque, so the sharp page under a see-through window does not show through it', () => {
  const blur = declared(tokens, ':root', '--blur-menu') ?? ''
  assert.match(blur, /^blur\(\d+px\).* url\(#ds-opaque-backdrop\)$/, 'the opaque filter comes last, after the blur')
  for (const page of ['src/renderer/index.html', 'src/renderer/explore.html']) {
    const html = readFileSync(page, 'utf8')
    const filter = html.match(/<filter id="ds-opaque-backdrop"[\s\S]*?<\/filter>/)?.[0]
    assert.ok(filter, `${page} defines #ds-opaque-backdrop`)
    // Colour unchanged, alpha set to 1.
    assert.match(filter, /values="1 0 0 0 0\s+0 1 0 0 0\s+0 0 1 0 0\s+0 0 0 0 1"/)
  }
})

test('Reduce Transparency makes menus solid in both themes, with nothing blurred', () => {
  const media = tokens.indexOf('@media (prefers-reduced-transparency: reduce)')
  assert.ok(media > tokens.indexOf(":root[data-theme='light'] {"), 'comes after the light theme, so it wins')
  // The light theme sets its own alpha at :root[data-theme='light'], so the override needs that weight too.
  const block = tokens.slice(media, tokens.indexOf('}\n}', media))
  assert.match(block, /:root,\s*:root\[data-theme\] \{/)
  assert.match(block, /--menu-alpha:\s*100%;/)
  assert.match(block, /--blur-menu:\s*none;/)
})
