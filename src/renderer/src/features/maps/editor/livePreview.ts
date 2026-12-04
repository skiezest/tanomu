import { syntaxTree } from '@codemirror/language'
import type { EditorState, Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { COPY_BUTTON_ATTRS, codeLanguage, codeLineTokens, copyButtonInner, copyFromButton } from '@/features/board/codeBlock'
import type { HighlightState, TokenKind } from '@/features/review/highlight'
import { WIKI_LINK } from '../links'

/**
 * Obsidian's live preview: markdown renders in place, and its syntax marks
 * (#, **, `, >, [[ ]], link URLs) are hidden on every line except the ones
 * the cursor is on, where they come back for editing.
 */
export const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = build(view)
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged) this.decorations = build(update.view)
    }
  },
  { decorations: (plugin) => plugin.decorations },
)

const hidden = Decoration.replace({})
const inlineCode = Decoration.mark({ class: 'cm-lp-code' })
const codeInfo = Decoration.mark({ class: 'cm-lp-codeinfo' })
const markdownLink = Decoration.mark({ class: 'cm-lp-link' })
const quoteLine = Decoration.line({ class: 'cm-lp-quote' })
const codeLine = Decoration.line({ class: 'cm-lp-codeblock' })
const codeFirst = Decoration.line({ class: 'cm-lp-codeblock cm-lp-code-first' })
const codeLast = Decoration.line({ class: 'cm-lp-codeblock cm-lp-code-last' })
const codeOnly = Decoration.line({ class: 'cm-lp-codeblock cm-lp-code-first cm-lp-code-last' })
const codeTokens = Object.fromEntries(
  (['keyword', 'string', 'comment', 'number', 'type', 'call'] satisfies TokenKind[]).map((kind) => [kind, Decoration.mark({ class: `code-tok--${kind}` })]),
)
const FENCE = /^\s*(`{3,}|~{3,})/

/** The lines between a block's fences, as they'd be pasted. */
function fencedText(state: EditorState, from: number, to: number): string {
  const first = state.doc.lineAt(from)
  const last = state.doc.lineAt(to)
  const closed = last.number > first.number && FENCE.test(last.text) && !last.text.replace(FENCE, '').trim()
  const end = closed ? last.number - 1 : last.number
  const lines: string[] = []
  for (let n = first.number + 1; n <= end; n++) lines.push(state.doc.line(n).text)
  return lines.join('\n')
}

/** Sits at the end of a block's opening fence; shown while the block is hovered (MarkdownEditor.css). */
class CopyCodeWidget extends WidgetType {
  eq() {
    return true
  }
  toDOM(view: EditorView) {
    const template = document.createElement('template')
    template.innerHTML = `<button ${COPY_BUTTON_ATTRS} tabindex="-1">${copyButtonInner()}</button>`
    const button = template.content.firstElementChild as HTMLButtonElement
    button.contentEditable = 'false'
    // Keep the selection where it is: moving it into the block would bring its fences back.
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', (event) => {
      event.preventDefault()
      const node = syntaxTree(view.state).resolveInner(view.posAtDOM(button), -1)
      for (let at: typeof node | null = node; at; at = at.parent) {
        if (at.name === 'FencedCode') return void copyFromButton(button, fencedText(view.state, at.from, at.to))
      }
    })
    return button
  }
  ignoreEvent() {
    return true
  }
}

const copyCode = Decoration.widget({ widget: new CopyCodeWidget(), side: 1 })
const headingLines = [1, 2, 3, 4, 5, 6].map((level) => Decoration.line({ class: `cm-lp-heading cm-lp-h${level}` }))

class BulletWidget extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const dot = document.createElement('span')
    dot.className = 'cm-lp-bullet'
    dot.setAttribute('aria-hidden', 'true')
    return dot
  }
}

class RuleWidget extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const rule = document.createElement('span')
    rule.className = 'cm-lp-rule'
    return rule
  }
}

const bullet = Decoration.replace({ widget: new BulletWidget() })
const rule = Decoration.replace({ widget: new RuleWidget() })

/** Line numbers the selection touches; their syntax stays visible. Nothing is "active" while unfocused. */
function activeLines(view: EditorView): Set<number> {
  const lines = new Set<number>()
  if (!view.hasFocus) return lines
  const { doc } = view.state
  for (const range of view.state.selection.ranges) {
    for (let n = doc.lineAt(range.from).number; n <= doc.lineAt(range.to).number; n++) lines.add(n)
  }
  return lines
}

function build(view: EditorView): DecorationSet {
  const { state } = view
  const active = activeLines(view)
  const isActive = (pos: number) => active.has(state.doc.lineAt(pos).number)
  const out: Range<Decoration>[] = []
  const hide = (from: number, to: number) => from < to && !isActive(from) && out.push(hidden.range(from, to))

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(node) {
        const name = node.name
        const heading = /^ATXHeading(\d)$/.exec(name)
        if (heading) {
          out.push(headingLines[Number(heading[1]) - 1].range(state.doc.lineAt(node.from).from))
        } else if (name === 'HeaderMark' && node.node.parent?.name.startsWith('ATX')) {
          // The mark and the space after it.
          hide(node.from, Math.min(node.to + 1, state.doc.lineAt(node.from).to))
        } else if (name === 'EmphasisMark' || name === 'StrikethroughMark') {
          hide(node.from, node.to)
        } else if (name === 'InlineCode') {
          out.push(inlineCode.range(node.from, node.to))
        } else if (name === 'CodeMark' && node.node.parent?.name === 'InlineCode') {
          hide(node.from, node.to)
        } else if (name === 'Link') {
          out.push(markdownLink.range(node.from, node.to))
        } else if ((name === 'LinkMark' || name === 'URL' || name === 'LinkTitle') && node.node.parent?.name === 'Link') {
          hide(node.from, node.to)
        } else if (name === 'ListMark' && node.node.parent?.parent?.name === 'BulletList') {
          if (!isActive(node.from)) out.push(bullet.range(node.from, node.to))
        } else if (name === 'QuoteMark') {
          out.push(quoteLine.range(state.doc.lineAt(node.from).from))
          hide(node.from, Math.min(node.to + 1, state.doc.lineAt(node.from).to))
        } else if (name === 'HorizontalRule') {
          if (!isActive(node.from)) out.push(rule.range(node.from, node.to))
        } else if (name === 'FencedCode') {
          const first = state.doc.lineAt(node.from)
          const last = state.doc.lineAt(node.to)
          const info = node.node.getChild('CodeInfo')
          const language = codeLanguage(info ? state.sliceDoc(info.from, info.to) : '')
          const closed = last.number > first.number && FENCE.test(last.text)
          const carry: HighlightState = {}
          for (let n = first.number; n <= last.number; n++) {
            const line = state.doc.line(n)
            const edge = n === first.number ? (n === last.number ? codeOnly : codeFirst) : n === last.number ? codeLast : codeLine
            out.push(edge.range(line.from))
            if (n === first.number || (closed && n === last.number) || language.family === 'plain') continue
            let at = line.from
            for (const token of codeLineTokens(line.text, language, carry)) {
              if (token.kind !== 'plain') out.push(codeTokens[token.kind].range(at, at + token.text.length))
              at += token.text.length
            }
          }
          out.push(copyCode.range(first.to))
        } else if (name === 'CodeMark' && node.node.parent?.name === 'FencedCode') {
          hide(node.from, node.to)
        } else if (name === 'CodeInfo') {
          out.push(codeInfo.range(node.from, node.to))
        }
      },
    })
    wikiLinks(state, from, to, hide)
  }
  return Decoration.set(out, true)
}

/** Hides [[ and ]], and the target of an aliased link so only its alias shows. */
function wikiLinks(state: EditorState, from: number, to: number, hide: (from: number, to: number) => void) {
  const text = state.sliceDoc(from, to)
  for (const match of text.matchAll(WIKI_LINK)) {
    const start = from + match.index
    const end = start + match[0].length
    const aliasStart = match[2] === undefined ? start + 2 : start + match[0].indexOf('|') + 1
    hide(start, aliasStart)
    hide(end - 2, end)
  }
}
