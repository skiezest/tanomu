import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { StateEffect, type Extension, RangeSetBuilder } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, keymap, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { isMac } from '@/ds'
import { parseFrontMatter, parseWikiTarget, WIKI_LINK } from '../links'

/**
 * CodeMirror pieces for Scop's markdown editor: the theme (all Scop tokens, so
 * themes switch for free), wiki link decorations, mod+click / mod+enter to follow
 * a link, and [[ autocompletion of note names.
 */

export interface WikiContext {
  /** Whether a link target exists in the map. Unresolved links are drawn dimmer. */
  resolves(target: string): boolean
  /** Note names offered after typing [[. */
  completions(): { label: string; detail?: string }[]
  /** Follows a link, creating the note when it does not exist yet. */
  open(target: string): void
}

/** Dispatch after the map's files change so link styling catches up. */
export const refreshWikiLinks = StateEffect.define<null>()

export function wikiExtensions(context: () => WikiContext): Extension[] {
  return [
    wikiDecorations(context),
    frontMatterLines,
    modifierTracking,
    EditorView.domEventHandlers({
      mousedown(event, view) {
        if (!(isMac ? event.metaKey : event.ctrlKey) || event.button !== 0) return false
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
        const target = pos == null ? undefined : linkAt(view, pos)
        if (!target) return false
        event.preventDefault()
        context().open(target)
        return true
      },
    }),
    keymap.of([
      {
        key: 'Mod-Enter',
        run(view) {
          const target = linkAt(view, view.state.selection.main.head)
          if (target) context().open(target)
          return !!target
        },
      },
    ]),
    autocompletion({ override: [wikiCompletions(context)], icons: false, closeOnBlur: true }),
  ]
}

/** The link target under a document position, if any. */
function linkAt(view: EditorView, pos: number): string | undefined {
  const line = view.state.doc.lineAt(pos)
  for (const match of line.text.matchAll(WIKI_LINK)) {
    const from = line.from + match.index
    if (pos >= from && pos <= from + match[0].length) return parseWikiTarget(match[1]).target || undefined
  }
  return undefined
}

/* ───────── Decorations ───────── */

const bracket = Decoration.mark({ class: 'cm-wl-bracket' })

function wikiDecorations(context: () => WikiContext) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = build(view, context())
      }
      update(update: ViewUpdate) {
        const refreshed = update.transactions.some((tr) => tr.effects.some((e) => e.is(refreshWikiLinks)))
        if (update.docChanged || update.viewportChanged || refreshed) this.decorations = build(update.view, context())
      }
    },
    { decorations: (plugin) => plugin.decorations },
  )
}

function build(view: EditorView, context: WikiContext): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.sliceDoc(from, to)
    for (const match of text.matchAll(WIKI_LINK)) {
      const start = from + match.index
      const end = start + match[0].length
      const { target } = parseWikiTarget(match[1])
      const link = Decoration.mark({
        class: context.resolves(target) ? 'cm-wl' : 'cm-wl cm-wl--missing',
        attributes: { 'data-target': target, title: `${isMac ? '⌘' : 'Ctrl'}-click to open` },
      })
      builder.add(start, start + 2, bracket)
      builder.add(start + 2, end - 2, link)
      builder.add(end - 2, end, bracket)
    }
  }
  return builder.finish()
}

/**
 * Front matter renders as quiet mono metadata. Without this, markdown reads its
 * closing `---` as a setext underline and turns the last key into a heading.
 */
const frontMatterLine = Decoration.line({ class: 'cm-frontmatter' })

const frontMatterLines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = this.build(view)
    }
    update(update: ViewUpdate) {
      if (update.docChanged) this.decorations = this.build(update.view)
    }
    build(view: EditorView): DecorationSet {
      const { length } = parseFrontMatter(view.state.sliceDoc(0, 4000))
      if (!length) return Decoration.none
      const builder = new RangeSetBuilder<Decoration>()
      const doc = view.state.doc
      for (let n = 1; n <= doc.lines; n++) {
        const line = doc.line(n)
        if (line.from >= length) break
        builder.add(line.from, line.from, frontMatterLine)
      }
      return builder.finish()
    }
  },
  { decorations: (plugin) => plugin.decorations },
)

/** Adds a class while the platform modifier is held, so links show they are clickable. */
const modifierTracking = ViewPlugin.fromClass(
  class {
    private readonly onKey: (event: KeyboardEvent) => void
    private readonly onBlur: () => void
    constructor(view: EditorView) {
      this.onKey = (event) => view.dom.classList.toggle('cm-mod-held', isMac ? event.metaKey : event.ctrlKey)
      this.onBlur = () => view.dom.classList.remove('cm-mod-held')
      window.addEventListener('keydown', this.onKey)
      window.addEventListener('keyup', this.onKey)
      window.addEventListener('blur', this.onBlur)
    }
    destroy() {
      window.removeEventListener('keydown', this.onKey)
      window.removeEventListener('keyup', this.onKey)
      window.removeEventListener('blur', this.onBlur)
    }
  },
)

/* ───────── Autocomplete ───────── */

function wikiCompletions(context: () => WikiContext) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const before = ctx.matchBefore(/\[\[[^[\]|#\n]*/)
    if (!before) return null
    const options: Completion[] = context()
      .completions()
      .map(({ label, detail }) => ({
        label,
        detail,
        type: 'text',
        apply(view, _completion, from, to) {
          const closed = view.state.sliceDoc(to, to + 2) === ']]'
          const insert = closed ? label : `${label}]]`
          view.dispatch({
            changes: { from, to, insert },
            selection: { anchor: from + label.length + 2 },
          })
        },
      }))
    return { from: before.from + 2, options, validFor: /^[^[\]|#\n]*$/ }
  }
}

/* ───────── Theme ───────── */

export const scopEditorTheme = EditorView.theme({
  '&': {
    color: 'var(--fg-primary)',
    backgroundColor: 'transparent',
    fontSize: 'var(--maps-prose-size, 15px)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-sans)', lineHeight: '1.7', overflow: 'visible' },
  '.cm-content': { padding: '0 0 24px', caretColor: 'var(--fg-primary)' },
  '.cm-line': { padding: '0' },
  '.cm-cursor, .cm-dropCursor': { borderLeft: '1.5px solid var(--fg-primary)' },
  '.cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in srgb, var(--fg-primary) 14%, transparent) !important' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--fg-primary) 20%, transparent) !important',
  },
  '.cm-placeholder': { color: 'var(--fg-quaternary)' },
  '.cm-frontmatter, .cm-frontmatter *': {
    fontFamily: 'var(--font-mono) !important',
    fontSize: '12.5px !important',
    fontWeight: 'var(--weight-normal) !important',
    fontStyle: 'normal !important',
    letterSpacing: '0 !important',
    lineHeight: '1.8 !important',
    color: 'var(--fg-tertiary) !important',
  },

  '.cm-wl': {
    color: 'var(--fg-link)',
    textDecoration: 'underline',
    textDecorationColor: 'color-mix(in srgb, var(--fg-link) 35%, transparent)',
    textUnderlineOffset: '3px',
    transition: 'text-decoration-color var(--duration-fast) var(--ease-out)',
  },
  '.cm-wl--missing': { color: 'var(--fg-tertiary)', textDecorationColor: 'var(--border-strong)' },
  '.cm-wl-bracket': { color: 'var(--fg-quaternary)' },
  '&.cm-mod-held .cm-wl': { cursor: 'pointer', textDecorationColor: 'currentColor' },

  /* Live preview (see livePreview.ts). */
  '.cm-lp-heading': { paddingTop: '0.5em' },
  '.cm-lp-h1': { paddingTop: '0.3em' },
  '.cm-lp-code': {
    fontSize: '0.86em',
    padding: '1px 5px',
    borderRadius: 'var(--radius-xs)',
    backgroundColor: 'var(--bg-active)',
  },
  '.cm-lp-link': {
    color: 'var(--fg-link)',
    textDecoration: 'underline',
    textDecorationColor: 'color-mix(in srgb, var(--fg-link) 35%, transparent)',
    textUnderlineOffset: '3px',
  },
  '.cm-lp-bullet': {
    display: 'inline-block',
    width: '5px',
    height: '5px',
    margin: '0 0.35em 0 0.2em',
    borderRadius: 'var(--radius-full)',
    backgroundColor: 'var(--fg-tertiary)',
    verticalAlign: 'middle',
  },
  '.cm-lp-quote': {
    paddingLeft: '14px !important',
    borderLeft: '2px solid var(--border-strong)',
    color: 'var(--fg-secondary)',
  },
  '.cm-lp-codeblock': {
    padding: '0 14px !important',
    backgroundColor: 'var(--bg-input)',
    fontFamily: 'var(--font-mono)',
    fontSize: '0.86em',
    color: 'var(--fg-primary)',
  },
  '.cm-lp-code-first': {
    position: 'relative',
    paddingTop: '6px !important',
    borderTopLeftRadius: 'var(--radius-md)',
    borderTopRightRadius: 'var(--radius-md)',
  },
  '.cm-lp-code-last': {
    paddingBottom: '6px !important',
    borderBottomLeftRadius: 'var(--radius-md)',
    borderBottomRightRadius: 'var(--radius-md)',
  },
  '.cm-lp-codeinfo': { color: 'var(--fg-quaternary)', fontFamily: 'var(--font-sans)', fontSize: 'var(--text-micro)', fontWeight: 'var(--weight-medium)' },
  '.cm-lp-rule': {
    display: 'inline-block',
    width: '100%',
    height: '1px',
    backgroundColor: 'var(--border-default)',
    verticalAlign: 'middle',
  },

  '.cm-tooltip': {
    border: 'none',
    borderRadius: 'var(--radius-menu)',
    backgroundColor: 'var(--bg-menu)',
    boxShadow: 'var(--shadow-menu)',
    backdropFilter: 'var(--blur-menu)',
    overflow: 'hidden',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': {
    fontFamily: 'var(--font-sans)',
    fontSize: 'var(--text-small)',
    maxHeight: '260px',
    minWidth: '220px',
    padding: 'var(--menu-padding)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    height: 'var(--control-height-md)',
    padding: '0 var(--space-4)',
    borderRadius: 'var(--radius-menu-item)',
    color: 'var(--fg-secondary)',
    lineHeight: 'var(--control-height-md)',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--bg-menu-highlight)', color: 'var(--fg-primary)' },
  '.cm-completionLabel': { flex: '1', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis' },
  '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--fg-primary)', fontWeight: 'var(--weight-semibold)' },
  '.cm-completionDetail': {
    marginLeft: 'auto',
    fontStyle: 'normal',
    color: 'var(--fg-quaternary)',
    fontSize: 'var(--text-micro)',
    fontFamily: 'var(--font-mono)',
  },
})

const prose = HighlightStyle.define([
  { tag: t.heading1, fontSize: '1.6em', fontWeight: '650', letterSpacing: 'var(--tracking-title)', lineHeight: '1.3' },
  { tag: t.heading2, fontSize: '1.3em', fontWeight: '620', letterSpacing: 'var(--tracking-title)' },
  { tag: t.heading3, fontSize: '1.1em', fontWeight: 'var(--weight-semibold)' },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: 'var(--weight-semibold)' },
  { tag: t.strong, fontWeight: '620' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through', color: 'var(--fg-tertiary)' },
  { tag: t.link, color: 'var(--fg-link)' },
  { tag: t.url, color: 'var(--fg-tertiary)' },
  { tag: t.quote, color: 'var(--fg-secondary)' },
  { tag: t.monospace, fontFamily: 'var(--font-mono)', color: 'var(--fg-secondary)' },
  { tag: [t.processingInstruction, t.contentSeparator, t.meta], color: 'var(--fg-quaternary)' },
])

export const scopHighlighting = syntaxHighlighting(prose)
