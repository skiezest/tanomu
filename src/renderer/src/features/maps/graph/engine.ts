import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force'
import type { EdgeKind } from '../links'
import { STAGGER_MS, arrivals, twins } from './arrivals'
import { treeLayout } from './treeLayout'

/**
 * The graph view's engine: the same nodes laid out either by a d3-force
 * simulation (Obsidian's graph) or as a tidy tree, drawn on a canvas, with an
 * eased transition between the two. Plain TypeScript with no React, so the
 * per-frame work never touches component state. Colors come from CSS custom
 * properties on the canvas, read with getComputedStyle, so themes apply
 * without code here knowing them.
 */

export interface GraphNodeInput {
  id: string
  label: string
  /** An unresolved [[link]]: drawn as a faint hollow dot. */
  ghost?: boolean
  /** Belongs to another map (project-wide view): drawn quieter. */
  muted?: boolean
  /** A note the Delegate proposes and hasn't written: a dashed outline until it exists (shared/proposals.ts). */
  proposed?: boolean
}

/** What the Delegate did to some notes: `read` lights them in turn; `new` (added or changed) lights them while the rest of the map steps back. */
export type GraphSignal = 'read' | 'new'

export interface GraphLinkInput {
  source: string
  target: string
  kind: EdgeKind
}

export interface GraphInput {
  nodes: GraphNodeInput[]
  links: GraphLinkInput[]
}

export type GraphLayout = 'tree' | 'graph'

/** Obsidian's "Forces" settings, each on the scale its slider shows. */
export interface GraphForces {
  /** 0..1: pull toward the middle. */
  center: number
  /** 0..20: how hard nodes push each other away. */
  repel: number
  /** 0..1: how hard links pull their ends together. */
  link: number
  /** 30..300: the resting length of a link, in world pixels. */
  distance: number
}

/** Obsidian's "Display" settings. */
export interface GraphDisplay {
  /** Multiplier on node radius. */
  nodeSize: number
  /** Multiplier on link width. */
  linkThickness: number
  /** Zoom level at which labels have faded in. */
  textFade: number
}

interface Node extends SimulationNodeDatum, GraphNodeInput {
  degree: number
  radius: number
  /** Animated emphasis, 0..1, eased toward its target every frame. */
  emphasis: number
  /** Animated light from the Delegate, 0..1: a brighter dot with a soft halo. */
  glow: number
  /** What lit it and when, in performance.now() time; cleared once it's over. */
  light?: { kind: GraphSignal; from: number; until: number }
  /** Arrived after the first data: grows in from this time (staggered, so it can be in the future). */
  born?: number
  /** Was a proposed ghost and now exists: turns solid from this time. */
  solidified?: number
  /** Measured once, for fitting the view around labels. */
  labelWidth?: number
}

interface Link extends SimulationLinkDatum<Node> {
  source: Node
  target: Node
  kind: EdgeKind
  /** A link that arrived after the first data draws in from this time, starting at the end that was there first. */
  born?: number
  /** Draw it in from the target end (the source is the newer note). */
  fromTarget?: boolean
}

/** A note that was removed (undone, deleted, filtered out): it shrinks away where it was. */
interface Leaving {
  node: Node
  at: number
  /** It carried its label on the left in the tree (it was a parent), so the label doesn't jump as it goes. */
  parent: boolean
}

/** A link that was removed: it draws back into the note that stays. */
interface LeavingLink {
  link: Link
  at: number
  /** It was a tree edge, parent first, so it keeps its curve as it goes. */
  edge?: [string, string]
}

interface Palette {
  node: string
  nodeMuted: string
  nodeStrong: string
  link: string
  linkStrong: string
  label: string
  labelStrong: string
  halo: string
  font: string
}

interface Transform {
  x: number
  y: number
  k: number
}

const MIN_ZOOM = 0.15
const MAX_ZOOM = 4
const HIT_SLOP = 5
const EASE = 0.18
/** How far nodes travel toward their tree position each frame. */
const TREE_EASE = 0.14
/** Labels go from invisible to fully shown over this much zoom below the fade threshold. */
const LABEL_FADE_RANGE = 0.35
const LABEL_FONT = '500 11px'
const LABEL_GAP = 6

/** A new note's dot grows in over this long, and a new link draws over the same. */
const GROW_MS = 240
/** Notes the Delegate reads light this far apart, and stay lit this long. */
const READ_STAGGER_MS = 200
const READ_MS = 1400
/** Notes the Delegate added or changed stay lit this long, with the rest of the map stepped back. */
const NEW_MS = 2600
/** How far the rest of the map steps back (in opacity) while new notes are lit. */
const STEP_BACK = 0.45
/** A signal for a note that hasn't arrived yet (its write is still on the way) waits this long for it. */
const PENDING_MS = 4000
/** The soft halo around a lit note: the foreground, this faint, this far out (screen pixels). */
const HALO_ALPHA = 0.16
const HALO_SPREAD = 8

export interface GraphCallbacks {
  onOpen(id: string): void
}

export class GraphEngine {
  private readonly ctx: CanvasRenderingContext2D
  private readonly simulation: Simulation<Node, Link>
  private nodes: Node[] = []
  private signature = ''
  private links: Link[] = []
  private neighbors = new Map<string, Set<string>>()
  private palette!: Palette
  private width = 0
  private height = 0
  private dpr = 1

  private view: Transform = { x: 0, y: 0, k: 1 }
  /** While set, the view eases toward fitting the graph (until the user takes over). */
  private autoFit = true
  private hovered?: Node
  private activeId?: string
  /** 0..1: how much non-highlighted nodes are dimmed. */
  private dim = 0
  /** 0..1: how far the map has stepped back behind notes the Delegate just added. */
  private spot = 0
  /** Signals for notes that haven't arrived yet, by id. */
  private pending = new Map<string, { kind: GraphSignal; at: number }>()
  private byId = new Map<string, Node>()
  private leaving = new Map<string, Leaving>()
  private leavingLinks: LeavingLink[] = []
  /** Under reduced motion nothing grows, draws or eases: notes light and dim at once. */
  private reduced = false
  private display: GraphDisplay = { nodeSize: 1, linkThickness: 1, textFade: 0.7 }
  private forces: GraphForces = { center: 0.5, repel: 10, link: 1, distance: 80 }

  private layout: GraphLayout
  private roots: string[] = []
  private tree = treeLayout([], [], [])
  /** 0 = graph, 1 = tree; eased, so labels and edges morph between the two. */
  private treeness: number

  private drag?: { node?: Node; startX: number; startY: number; lastX: number; lastY: number; moved: boolean }
  private frame = 0
  private readonly cleanup: (() => void)[] = []

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: GraphCallbacks,
    layout: GraphLayout,
  ) {
    this.ctx = canvas.getContext('2d')!
    this.layout = layout
    this.treeness = layout === 'tree' ? 1 : 0
    // Low decay and soft damping make nodes drift into place, like Obsidian.
    this.simulation = forceSimulation<Node, Link>().velocityDecay(0.45).alphaDecay(0.012).alphaMin(0.004).stop()
    this.applyForces()
    this.readPalette()
    this.listen()
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (motion) {
      this.reduced = motion.matches
      const onMotion = () => (this.reduced = motion.matches)
      motion.addEventListener('change', onMotion)
      this.cleanup.push(() => motion.removeEventListener('change', onMotion))
    }
  }

  /* ───────── Public API ───────── */

  setData(inputs: GraphNodeInput[], linkInputs: GraphLinkInput[]) {
    // Typing changes file contents constantly; only a change in shape moves the layout.
    const signature = inputs.map((n) => `${n.id}|${n.label}|${n.ghost ? 1 : 0}|${n.muted ? 1 : 0}|${n.proposed ? 1 : 0}`).join('\n') + '\n\n' + linkInputs.map((l) => `${l.source}>${l.target}`).join('\n')
    if (signature === this.signature) return
    this.signature = signature

    const previous = new Map(this.nodes.map((n) => [n.id, n]))
    const previousLinks = new Map(this.links.map((l) => [linkKey(l.source.id, l.target.id), l]))
    const isFirst = this.nodes.length === 0
    const t = performance.now()
    const ids = new Set(inputs.map((n) => n.id))
    // A note that turned into an unresolved link, or back, is the same dot: it changes in place (arrivals.ts).
    const twinOf = twins(this.nodes, inputs)
    const twinned = new Set(twinOf.values())
    const was = (id: string) => twinOf.get(id) ?? id
    // What arrived since the last data grows in, one note after another: a branch one link at a time, a
    // filter turned off all within a second. Another map is a new picture: nothing grows, the notes just move.
    const { swap, stagger } = arrivals(previous, inputs)
    const animated = !isFirst && !swap && !this.reduced
    let arrived = 0

    // What was removed shrinks away where it was, and its links draw back into the notes that stay.
    if (animated) {
      const parents = new Set(this.tree.parent.values())
      for (const node of this.nodes) if (!ids.has(node.id) && !twinned.has(node.id)) this.leaving.set(node.id, { node, at: t, parent: parents.has(node.id) })
      const keys = new Set(linkInputs.map((l) => linkKey(was(l.source), was(l.target))))
      for (const link of this.links) {
        if (keys.has(linkKey(link.source.id, link.target.id))) continue
        const [from, to] = this.treeEdge(link)
        this.leavingLinks.push({ link, at: t, edge: from && to ? [from.id, to.id] : undefined })
      }
    } else {
      this.leaving.clear()
      this.leavingLinks = []
    }
    if (this.leavingLinks.length) {
      const keys = new Set(linkInputs.map((l) => linkKey(was(l.source), was(l.target))))
      this.leavingLinks = this.leavingLinks.filter(({ link }) => !keys.has(linkKey(link.source.id, link.target.id)))
    }

    const degree = new Map<string, number>()
    for (const link of linkInputs) {
      degree.set(link.source, (degree.get(link.source) ?? 0) + 1)
      degree.set(link.target, (degree.get(link.target) ?? 0) + 1)
    }

    this.nodes = inputs.map((input, i) => {
      const old = previous.get(was(input.id))
      // Something that comes back while it's leaving (undone, then redone) grows in again from where it is.
      const returning = this.leaving.get(input.id)?.node
      this.leaving.delete(input.id)
      const d = degree.get(input.id) ?? 0
      const node: Node = {
        ...input,
        degree: d,
        radius: nodeRadius(d, input.ghost),
        emphasis: old?.emphasis ?? 0,
        glow: old?.glow ?? 0,
        light: old?.light,
        born: old?.born,
        solidified: old?.solidified,
        x: old?.x ?? returning?.x,
        y: old?.y ?? returning?.y,
        vx: old?.vx,
        vy: old?.vy,
      }
      if (!isFirst && !swap && !old) node.born = t + arrived++ * stagger
      else if (old?.proposed && !input.proposed) node.solidified = t + arrived++ * stagger
      if (node.x === undefined) Object.assign(node, this.spawnPoint(input.id, i, linkInputs, previous))
      return node
    })

    const byId = new Map(this.nodes.map((n) => [n.id, n]))
    this.byId = byId
    this.links = linkInputs.flatMap((l) => {
      const source = byId.get(l.source)
      const target = byId.get(l.target)
      if (!source || !target) return []
      const old = previousLinks.get(linkKey(was(l.source), was(l.target)))
      const link: Link = { source, target, kind: l.kind, born: old?.born, fromTarget: old?.fromTarget }
      if (!isFirst && !swap && !old) {
        // It draws once its newer end starts growing, from the end that was there first.
        link.born = Math.max(t, source.born ?? 0, target.born ?? 0)
        link.fromTarget = (source.born ?? 0) > (target.born ?? 0)
      }
      return [link]
    })
    for (const [id, signal] of this.pending) {
      const node = byId.get(id)
      if (node) this.light(node, signal.kind, t)
      if (node || t - signal.at > PENDING_MS) this.pending.delete(id)
    }
    this.neighbors = new Map(this.nodes.map((n) => [n.id, new Set<string>()]))
    for (const link of this.links) {
      this.neighbors.get(link.source.id)!.add(link.target.id)
      this.neighbors.get(link.target.id)!.add(link.source.id)
    }
    if (this.hovered && !byId.has(this.hovered.id)) this.hovered = undefined

    this.simulation.nodes(this.nodes)
    this.applyForces()
    this.relayoutTree()
    // The first tree appears in place; later changes animate.
    if (isFirst && this.layout === 'tree') for (const node of this.nodes) Object.assign(node, this.tree.positions.get(node.id))
    const added = this.nodes.some((n) => !previous.has(n.id))
    if (this.layout === 'graph') this.simulation.alpha(isFirst ? 1 : Math.max(this.simulation.alpha(), added ? 0.5 : 0.2))
    if (isFirst || added) this.autoFit = true
    this.requestFrame()
  }

  /** Switches between the force graph and the tree; `roots` are where the tree starts. */
  setLayout(layout: GraphLayout, roots: string[]) {
    const changed = layout !== this.layout
    this.layout = layout
    this.roots = roots
    this.relayoutTree()
    if (changed && layout === 'graph') {
      for (const node of this.nodes) node.vx = node.vy = 0
      this.simulation.alpha(0.6)
    }
    this.autoFit = true
    this.requestFrame()
  }

  setForces(forces: GraphForces) {
    this.forces = forces
    this.applyForces()
    this.reheat(0.3)
  }

  setDisplay(display: GraphDisplay) {
    const resized = display.nodeSize !== this.display.nodeSize
    this.display = display
    if (resized) {
      // Collision radii are cached by the force, so bigger dots need it rebuilt.
      this.applyForces()
      this.reheat(0.1)
    }
    this.requestFrame()
  }

  /**
   * The Delegate read (`read`) or added or changed (`new`) these notes. They light one after another;
   * while `new` ones are lit the rest of the map steps back. A note that hasn't arrived yet (its write
   * is still on the way) lights when it does.
   */
  signal(kind: GraphSignal, ids: string[]) {
    const t = performance.now()
    ids.forEach((id, i) => {
      const node = this.byId.get(id)
      const at = t + i * (kind === 'read' ? READ_STAGGER_MS : STAGGER_MS)
      if (node) this.light(node, kind, at)
      else this.pending.set(id, { kind, at })
    })
    this.requestFrame()
  }

  setActive(id: string | undefined) {
    this.activeId = id
    this.requestFrame()
  }

  resize(width: number, height: number) {
    const firstSize = this.width === 0
    this.width = width
    this.height = height
    this.dpr = window.devicePixelRatio || 1
    this.canvas.width = Math.round(width * this.dpr)
    this.canvas.height = Math.round(height * this.dpr)
    this.canvas.style.width = `${width}px`
    this.canvas.style.height = `${height}px`
    if (firstSize) this.view = { x: width / 2, y: height / 2, k: 1 }
    this.autoFit ||= firstSize
    // Sizing a canvas clears it: draw it again now, before the browser paints, or it shows empty on every frame its
    // pane is resizing (the window, the maps' columns sliding).
    if (!firstSize) this.draw(performance.now())
    this.requestFrame()
  }

  /** Eases the view to show the whole graph. */
  fit() {
    this.autoFit = true
    this.requestFrame()
  }

  zoomBy(factor: number) {
    this.autoFit = false
    this.zoomAt(this.width / 2, this.height / 2, factor)
  }

  readPalette() {
    const style = getComputedStyle(this.canvas)
    const read = (name: string) => style.getPropertyValue(name).trim()
    this.palette = {
      node: read('--maps-graph-node'),
      nodeMuted: read('--maps-graph-node-muted'),
      nodeStrong: read('--maps-graph-node-strong'),
      link: read('--maps-graph-link'),
      linkStrong: read('--maps-graph-link-strong'),
      label: read('--maps-graph-label'),
      labelStrong: read('--maps-graph-label-strong'),
      halo: read('--maps-graph-halo'),
      font: read('--font-sans') || 'sans-serif',
    }
    this.requestFrame()
  }

  /** Where a node is drawn, in canvas pixels, for a scripted pointer to aim at (the landing page's demo). */
  pointOf(id: string): { x: number; y: number } | undefined {
    const node = this.nodes.find((n) => n.id === id)
    return node && { x: node.x! * this.view.k + this.view.x, y: node.y! * this.view.k + this.view.y }
  }

  /** A scripted pointer, in canvas pixels: handled exactly as the real pointer events are. */
  pointer(type: 'down' | 'move' | 'up' | 'leave', sx: number, sy: number) {
    if (type === 'down') this.press(sx, sy)
    else if (type === 'move') this.move(sx, sy)
    else if (type === 'up') this.release(true)
    else if (!this.drag) this.setHovered(undefined)
  }

  destroy() {
    cancelAnimationFrame(this.frame)
    this.simulation.stop()
    this.cleanup.forEach((fn) => fn())
  }

  /* ───────── Layout ───────── */

  private applyForces() {
    const { center, repel, link, distance } = this.forces
    // Orphans have nothing holding them, so the centre pulls them harder.
    const pull = (n: Node) => center * (n.degree ? 0.06 : 0.16)
    this.simulation
      .force('charge', forceManyBody<Node>().strength(-repel * 28).distanceMax(420))
      .force('x', forceX<Node>(0).strength(pull))
      .force('y', forceY<Node>(0).strength(pull))
      .force('collide', forceCollide<Node>((n) => n.radius * this.display.nodeSize + 6))
      .force(
        'link',
        forceLink<Node, Link>(this.links)
          .id((n) => n.id)
          .distance((l) => (l.kind === 'link' ? distance : distance * 1.3))
          .strength((l) => (link * (l.kind === 'link' ? 0.8 : 0.3)) / Math.min(l.source.degree, l.target.degree, 4)),
      )
  }

  private relayoutTree() {
    if (this.layout !== 'tree') return
    this.tree = treeLayout(this.nodes, this.links.map((l) => ({ source: l.source.id, target: l.target.id })), this.roots)
  }

  private light(node: Node, kind: GraphSignal, at: number) {
    // A note lights as it grows in, not before.
    const from = Math.max(at, node.born ?? 0, node.solidified ?? 0)
    const until = from + (kind === 'new' ? NEW_MS : READ_MS)
    // Reading a note it just changed doesn't turn it down to a plain read.
    if (kind === 'read' && node.light?.kind === 'new' && node.light.until > until) return
    node.light = { kind, from, until }
  }

  /** 0..1: how far a note has grown in; 0 before its turn comes. */
  private growth(node: Node, t: number): number {
    if (node.born === undefined || this.reduced) return 1
    return clamp((t - node.born) / GROW_MS, 0, 1)
  }

  /** 0..1: how far a proposed note has turned into a real one. */
  private solidity(node: Node, t: number): number {
    if (node.solidified === undefined || this.reduced) return 1
    return clamp((t - node.solidified) / GROW_MS, 0, 1)
  }

  /** 0..1: how much of a new link is drawn. */
  private drawn(link: Link, t: number): number {
    if (link.born === undefined || this.reduced) return 1
    return clamp((t - link.born) / GROW_MS, 0, 1)
  }

  /** 0..1: how far a removed note or link has gone. */
  private gone(at: number, t: number): number {
    return this.reduced ? 1 : clamp((t - at) / GROW_MS, 0, 1)
  }

  private ease(value: number, target: number): number {
    return this.reduced ? target : approach(value, target)
  }

  private reheat(alpha: number) {
    if (this.layout !== 'graph') return
    this.simulation.alpha(Math.max(this.simulation.alpha(), alpha))
    this.requestFrame()
  }

  /** Moves every node a step toward its tree position. Returns true while any is still travelling. */
  private stepTree(): boolean {
    let moving = false
    for (const node of this.nodes) {
      const goal = this.tree.positions.get(node.id)
      if (!goal) continue
      node.x = approachBy(node.x!, goal.x, TREE_EASE, 0.2)
      node.y = approachBy(node.y!, goal.y, TREE_EASE, 0.2)
      if (node.x !== goal.x || node.y !== goal.y) moving = true
    }
    return moving
  }

  /* ───────── Frame loop ───────── */

  private requestFrame() {
    if (!this.frame) this.frame = requestAnimationFrame(this.tick)
  }

  private readonly tick = () => {
    this.frame = 0
    const t = performance.now()
    const settling = this.layout === 'graph' ? this.simulation.alpha() > this.simulation.alphaMin() : this.stepTree()
    if (settling && this.layout === 'graph') this.simulation.tick()
    const animating = this.animate(t)
    this.draw(t)
    if (settling || animating || this.drag?.node) this.requestFrame()
  }

  /** Eases emphasis, light, dimming, growth, the layout blend and the view. Returns true while anything is still moving. */
  private animate(t: number): boolean {
    let moving = false
    const focus = this.hovered?.id
    const focusNeighbors = focus ? this.neighbors.get(focus) : undefined

    const dimTarget = focus ? 1 : 0
    this.dim = this.ease(this.dim, dimTarget)
    const treeTarget = this.layout === 'tree' ? 1 : 0
    this.treeness = approach(this.treeness, treeTarget)
    if (this.dim !== dimTarget || this.treeness !== treeTarget) moving = true

    let anyNew = false
    for (const node of this.nodes) {
      const target = node.id === focus ? 1 : focusNeighbors?.has(node.id) ? 0.7 : 0
      node.emphasis = this.ease(node.emphasis, target)
      if (node.emphasis !== target) moving = true

      if (node.light && t >= node.light.until) node.light = undefined
      // Keep the frames coming until a light that's waiting its turn has come and gone.
      if (node.light) moving = true
      const lit = !!node.light && t >= node.light.from
      if (lit && node.light!.kind === 'new') anyNew = true
      const glow = lit ? 1 : 0
      node.glow = this.ease(node.glow, glow)
      if (node.glow !== glow) moving = true

      if (node.born !== undefined && this.growth(node, t) >= 1) node.born = undefined
      if (node.solidified !== undefined && this.solidity(node, t) >= 1) node.solidified = undefined
      if (node.born !== undefined || node.solidified !== undefined) moving = true
    }
    for (const link of this.links) {
      if (link.born !== undefined && this.drawn(link, t) >= 1) link.born = undefined
      if (link.born !== undefined) moving = true
    }
    for (const [id, gone] of this.leaving) if (this.gone(gone.at, t) >= 1) this.leaving.delete(id)
    this.leavingLinks = this.leavingLinks.filter((gone) => this.gone(gone.at, t) < 1)
    if (this.leaving.size || this.leavingLinks.length) moving = true
    const spot = anyNew ? 1 : 0
    this.spot = this.ease(this.spot, spot)
    if (this.spot !== spot) moving = true

    if (this.autoFit && this.nodes.length && this.width) {
      const goal = this.fitTransform()
      const next = {
        x: this.view.x + (goal.x - this.view.x) * 0.12,
        y: this.view.y + (goal.y - this.view.y) * 0.12,
        k: this.view.k + (goal.k - this.view.k) * 0.12,
      }
      const done = Math.abs(next.x - goal.x) < 0.3 && Math.abs(next.y - goal.y) < 0.3 && Math.abs(next.k - goal.k) < 0.002
      this.view = done ? goal : next
      const settled = this.layout === 'tree' ? !moving : this.simulation.alpha() <= this.simulation.alphaMin()
      if (!done) moving = true
      else if (settled) this.autoFit = false
    }
    return moving
  }

  /** The view that fits every node with room for labels: below nodes in the graph, to their right in the tree. */
  private fitTransform(): Transform {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const tree = this.layout === 'tree'
    for (const n of this.nodes) {
      const { x, y } = (tree && this.tree.positions.get(n.id)) || { x: n.x!, y: n.y! }
      minX = Math.min(minX, x - n.radius)
      minY = Math.min(minY, y - n.radius)
      maxX = Math.max(maxX, x + n.radius)
      maxY = Math.max(maxY, y + n.radius)
    }
    this.ctx.font = `${LABEL_FONT} ${this.palette.font}`
    let labelMax = 0
    for (const n of this.nodes) labelMax = Math.max(labelMax, (n.labelWidth ??= this.ctx.measureText(n.label).width))
    const padLeft = tree ? 32 + this.labelExtent(true) : 32 + labelMax / 2
    const padRight = tree ? 32 + this.labelExtent(false) : padLeft
    const padY = 48
    const k = clamp(
      Math.min((this.width - padLeft - padRight) / (maxX - minX || 1), (this.height - padY * 2) / (maxY - minY || 1)),
      MIN_ZOOM,
      tree ? 2 : 1.5,
    )
    const spare = this.width - padLeft - padRight - (maxX - minX) * k
    return { k, x: padLeft + spare / 2 - minX * k, y: this.height / 2 - ((minY + maxY) / 2) * k }
  }

  private draw(t: number) {
    const { ctx, palette: p, view, dpr, treeness } = this
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, this.width, this.height)
    if (!this.nodes.length && !this.leaving.size) return

    ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.x, dpr * view.y)
    const { nodeSize, linkThickness, textFade } = this.display
    const focus = this.hovered?.id
    const fadedAlpha = 1 - this.dim * 0.85
    const hairline = linkThickness / Math.sqrt(view.k)
    // While the Delegate's new notes are lit, everything else steps back a little.
    const back = (glow: number) => 1 - this.spot * STEP_BACK * (1 - glow)

    // Links: quiet hairlines; links touching the hovered node, or a note the Delegate
    // just lit, come forward. In the tree, its own edges bend into curves and cross
    // links fade out. Links to proposed notes are dashed; new links draw in from the
    // note that was there first, and removed ones draw back into the note that stays.
    const stroke = (link: Link, source: Node, target: Node, drawn: number, fromTarget: boolean | undefined, [from, to]: [Node?, Node?]) => {
      const glow = Math.max(source.glow, target.glow)
      const hovered = !!focus && (source.id === focus || target.id === focus)
      const lit = hovered || glow > 0.5
      const proposed = !!(source.proposed || target.proposed)
      const dashed = link.kind !== 'link' || proposed
      const base = link.kind === 'link' && !proposed ? fadedAlpha : fadedAlpha * 0.55
      // Hovered links come fully forward; links of a note the Delegate lit, a little less, so an index full of links doesn't turn heavy.
      ctx.globalAlpha = (hovered ? 1 : lit ? Math.max(base, glow * 0.7) : from ? base : base * (1 - treeness * 0.8)) * back(glow) * (dashed ? drawn : 1)
      ctx.strokeStyle = lit ? p.linkStrong : p.link
      ctx.lineWidth = hovered ? hairline * 1.4 : lit ? hairline * 1.2 : hairline
      ctx.setLineDash(dashed ? [3, 3] : [])
      ctx.beginPath()
      if (from && to) {
        const bend = ((to.x! - from.x!) / 2) * treeness
        // Drawn from the parent unless the child is the end it grows from (or shrinks into).
        const reverse = drawn < 1 && (from === source) === !!fromTarget
        const [a, b] = reverse ? [to, from] : [from, to]
        const c1 = { x: from.x! + bend, y: from.y! }
        const c2 = { x: to.x! - bend, y: to.y! }
        const [k1, k2] = reverse ? [c2, c1] : [c1, c2]
        if (!dashed && drawn < 1) {
          const length = curveLength(a, k1, k2, b)
          ctx.setLineDash([length * drawn, length])
        }
        ctx.moveTo(a.x!, a.y!)
        ctx.bezierCurveTo(k1.x, k1.y, k2.x, k2.y, b.x!, b.y!)
      } else {
        const [a, b] = fromTarget ? [target, source] : [source, target]
        const reach = dashed ? 1 : drawn
        ctx.moveTo(a.x!, a.y!)
        ctx.lineTo(lerp(a.x!, b.x!, reach), lerp(a.y!, b.y!, reach))
      }
      ctx.stroke()
    }
    for (const link of this.links) {
      const grown = Math.min(this.growth(link.source, t), this.growth(link.target, t))
      const drawn = this.drawn(link, t)
      if (drawn > 0 && grown > 0) stroke(link, link.source, link.target, drawn, link.fromTarget, this.treeEdge(link))
    }
    for (const { link, at, edge } of this.leavingLinks) {
      // Its ends as they are now: a note that stays may have moved since; one that's leaving stays put.
      const source = this.byId.get(link.source.id) ?? this.leaving.get(link.source.id)?.node
      const target = this.byId.get(link.target.id) ?? this.leaving.get(link.target.id)?.node
      if (!source || !target) continue
      const fromTarget = this.byId.has(target.id) && !this.byId.has(source.id)
      const curve: [Node?, Node?] = !edge ? [] : edge[0] === source.id ? [source, target] : [target, source]
      stroke(link, source, target, 1 - this.gone(at, t), fromTarget, curve)
    }
    ctx.setLineDash([])

    // Nodes: grey dots; the current note and the hovered neighbourhood in the foreground
    // colour. A note the Delegate lit gets the foreground colour and a soft halo; a note
    // it proposes is a dashed outline until it's written, then turns solid in place. A removed
    // note shrinks away where it was, under the rest: growing in, played backwards.
    const dots: { node: Node; size: number; fade: number; label: number; parent?: boolean }[] = []
    for (const { node, at, parent } of this.leaving.values()) {
      const left = 1 - this.gone(at, t)
      if (left > 0) dots.push({ node, size: easeOutBack(left), fade: left, label: left, parent })
    }
    for (const node of this.nodes) {
      const growth = this.growth(node, t)
      if (growth > 0) dots.push({ node, size: easeOutBack(growth), fade: 1, label: growth })
    }
    for (const { node, size, fade } of dots) {
      const active = node.id === this.activeId
      const strong = active || node.emphasis > 0.5 || node.glow > 0.5
      const radius = (node.radius + node.emphasis * 1.2 + node.glow * 0.8) * nodeSize * size
      const alpha = Math.max(fadedAlpha, node.emphasis, node.glow, active ? 0.9 : 0) * back(node.glow) * fade
      if (node.glow > 0) {
        ctx.globalAlpha = HALO_ALPHA * node.glow
        ctx.fillStyle = p.nodeStrong
        circle(ctx, node.x!, node.y!, radius + HALO_SPREAD / view.k)
        ctx.fill()
      }
      ctx.globalAlpha = alpha
      if (active) {
        // A thin ring a little outside the dot marks the open note without colour.
        ctx.strokeStyle = p.nodeStrong
        ctx.lineWidth = 1.25 / view.k
        ctx.globalAlpha *= 0.5
        circle(ctx, node.x!, node.y!, radius + 3.5 / view.k)
        ctx.stroke()
        ctx.globalAlpha = alpha
      }
      if (node.ghost) {
        ctx.strokeStyle = node.emphasis > 0.5 ? p.nodeStrong : p.nodeMuted
        ctx.lineWidth = 1.25 / Math.sqrt(view.k)
        circle(ctx, node.x!, node.y!, radius)
        ctx.stroke()
        continue
      }
      const solid = node.proposed ? 0 : this.solidity(node, t)
      if (solid < 1) {
        // The dashed outline, filled with the background so links don't show through it.
        ctx.globalAlpha = alpha * (1 - solid)
        ctx.fillStyle = p.halo
        ctx.strokeStyle = strong ? p.nodeStrong : p.nodeMuted
        ctx.lineWidth = 1.25 / Math.sqrt(view.k)
        ctx.setLineDash([2.5 / Math.sqrt(view.k), 2 / Math.sqrt(view.k)])
        circle(ctx, node.x!, node.y!, radius)
        ctx.fill()
        ctx.stroke()
        ctx.setLineDash([])
        if (solid <= 0) continue
        ctx.globalAlpha = alpha
      }
      ctx.fillStyle = strong || solid < 1 ? p.nodeStrong : node.muted ? p.nodeMuted : p.node
      circle(ctx, node.x!, node.y!, radius * easeOutBack(solid))
      ctx.fill()
    }

    // Labels, in screen space so they stay crisp at any zoom. In the graph they
    // hang below their dot and fade in with zoom; in the tree they sit to the right.
    // Lit and proposed notes keep their label at any zoom.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.font = `${LABEL_FONT} ${p.font}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    const zoomAlpha = clamp((view.k - textFade) / LABEL_FADE_RANGE + 1, 0, 1)
    const shownAlpha = zoomAlpha + (1 - zoomAlpha) * treeness
    // In the tree, parents carry their label on the left so their edges leave cleanly to the right.
    const parents = new Set(this.tree.parent.values())
    for (const { node, label, parent } of dots) {
      const active = node.id === this.activeId
      const shown = shownAlpha * fadedAlpha * (node.ghost ? 0.6 : 1)
      const alpha = Math.max(shown, node.proposed ? fadedAlpha * 0.7 : 0, node.emphasis, node.glow, active ? fadedAlpha : 0) * back(node.glow) * label
      if (alpha < 0.02) continue
      const width = (node.labelWidth ??= ctx.measureText(node.label).width)
      const r = node.radius * nodeSize * view.k
      const sx = node.x! * view.k + view.x
      const sy = node.y! * view.k + view.y
      const treeX = parent || parents.has(node.id) ? sx - r - LABEL_GAP - width : sx + r + LABEL_GAP
      const x = lerp(sx - width / 2, treeX, treeness)
      const y = lerp(sy + r + LABEL_GAP + 5, sy, treeness)
      ctx.globalAlpha = alpha
      ctx.lineWidth = 3
      ctx.strokeStyle = p.halo
      ctx.strokeText(node.label, x, y)
      ctx.fillStyle = active || node.emphasis > 0.5 || node.glow > 0.5 ? p.labelStrong : p.label
      ctx.fillText(node.label, x, y)
    }
    ctx.globalAlpha = 1
  }

  /** The widest tree label hanging off the left edge (roots, the first column) or the right (leaves, the last column). */
  private labelExtent(left: boolean): number {
    let edge = left ? Infinity : -Infinity
    for (const p of this.tree.positions.values()) edge = left ? Math.min(edge, p.x) : Math.max(edge, p.x)
    const parents = new Set(this.tree.parent.values())
    let widest = 0
    for (const n of this.nodes) {
      const p = this.tree.positions.get(n.id)
      if (p?.x === edge && parents.has(n.id) === left) widest = Math.max(widest, n.labelWidth ?? 0)
    }
    return widest + LABEL_GAP
  }

  /** For a link that is a tree edge, its [parent, child]; otherwise empty. */
  private treeEdge(link: Link): [Node?, Node?] {
    if (this.treeness === 0) return []
    const { parent } = this.tree
    if (parent.get(link.target.id) === link.source.id) return [link.source, link.target]
    if (parent.get(link.source.id) === link.target.id) return [link.target, link.source]
    return []
  }

  /* ───────── Input ───────── */

  private listen() {
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      this.canvas.addEventListener(type, fn as EventListener, opts)
      this.cleanup.push(() => this.canvas.removeEventListener(type, fn as EventListener, opts))
    }

    on('pointerdown', (e) => {
      if (e.button !== 0) return
      this.canvas.setPointerCapture(e.pointerId)
      this.press(e.offsetX, e.offsetY)
    })
    on('pointermove', (e) => this.move(e.offsetX, e.offsetY))
    const end = (e: PointerEvent) => {
      if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId)
      this.release(e.type === 'pointerup')
    }
    on('pointerup', end)
    on('pointercancel', end)
    on('pointerleave', () => !this.drag && this.setHovered(undefined))

    on(
      'wheel',
      (e) => {
        e.preventDefault()
        this.autoFit = false
        // Pinch gestures arrive as ctrl+wheel with small deltas; scale them up.
        const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
        this.zoomAt(e.offsetX, e.offsetY, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0018)))
      },
      { passive: false },
    )

    on('dblclick', (e) => {
      if (!this.hit(e.offsetX, e.offsetY)) this.fit()
    })
  }

  /** A press at (sx, sy), in canvas pixels: on a node it grabs it (in the graph), elsewhere it starts a pan. */
  private press(sx: number, sy: number) {
    const node = this.hit(sx, sy)
    this.drag = { node, startX: sx, startY: sy, lastX: sx, lastY: sy, moved: false }
    if (node && this.layout === 'graph') {
      node.fx = node.x
      node.fy = node.y
    }
  }

  /** The pointer at (sx, sy): hovers, or carries on a press as a drag once it has moved. */
  private move(sx: number, sy: number) {
    const drag = this.drag
    if (!drag) return this.setHovered(this.hit(sx, sy))
    // The tree places every node itself, so dragging there pans instead.
    const pullsNode = !!drag.node && this.layout === 'graph'
    if (!drag.moved && Math.hypot(sx - drag.startX, sy - drag.startY) > 3) {
      drag.moved = true
      this.autoFit = false
      // Keep the simulation warm while dragging so linked notes follow along.
      if (pullsNode) this.simulation.alphaTarget(0.3).alpha(Math.max(this.simulation.alpha(), 0.3))
    }
    if (!drag.moved) return
    if (pullsNode) {
      const [x, y] = this.toWorld(sx, sy)
      drag.node!.fx = x
      drag.node!.fy = y
    } else {
      this.view = { ...this.view, x: this.view.x + sx - drag.lastX, y: this.view.y + sy - drag.lastY }
      this.canvas.dataset.panning = 'true'
    }
    drag.lastX = sx
    drag.lastY = sy
    this.requestFrame()
  }

  /** The press ends: a dragged node is let go; a click on a node (`open`, and no drag) opens it. */
  private release(open: boolean) {
    const drag = this.drag
    if (!drag) return
    this.drag = undefined
    delete this.canvas.dataset.panning
    if (drag.node) {
      drag.node.fx = null
      drag.node.fy = null
      this.simulation.alphaTarget(0)
      if (!drag.moved && open) this.callbacks.onOpen(drag.node.id)
    }
    this.requestFrame()
  }

  private zoomAt(sx: number, sy: number, factor: number) {
    const k = clamp(this.view.k * factor, MIN_ZOOM, MAX_ZOOM)
    const [wx, wy] = this.toWorld(sx, sy)
    this.view = { k, x: sx - wx * k, y: sy - wy * k }
    this.requestFrame()
  }

  private setHovered(node: Node | undefined) {
    if (node === this.hovered) return
    this.hovered = node
    this.canvas.style.cursor = node ? 'pointer' : ''
    this.requestFrame()
  }

  private toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.view.x) / this.view.k, (sy - this.view.y) / this.view.k]
  }

  private hit(sx: number, sy: number): Node | undefined {
    const [x, y] = this.toWorld(sx, sy)
    let best: Node | undefined
    let bestDistance = Infinity
    for (const node of this.nodes) {
      const distance = Math.hypot(node.x! - x, node.y! - y)
      if (distance < node.radius * this.display.nodeSize + HIT_SLOP / this.view.k && distance < bestDistance) {
        best = node
        bestDistance = distance
      }
    }
    return best
  }

  /** New nodes appear next to a node they link to, so the graph grows instead of jumping. */
  private spawnPoint(id: string, index: number, links: GraphLinkInput[], previous: Map<string, Node>) {
    const link = links.find((l) => (l.source === id && previous.has(l.target)) || (l.target === id && previous.has(l.source)))
    const anchor = link && previous.get(link.source === id ? link.target : link.source)
    if (anchor) return { x: anchor.x! + (Math.random() - 0.5) * 20, y: anchor.y! + (Math.random() - 0.5) * 20 }
    // Phyllotaxis, like d3's default, but tighter so the first frame isn't a burst.
    const r = 9 * Math.sqrt(0.5 + index)
    const a = index * Math.PI * (3 - Math.sqrt(5))
    return { x: r * Math.cos(a), y: r * Math.sin(a) }
  }
}

function nodeRadius(degree: number, ghost?: boolean): number {
  return ghost ? 2.5 : Math.min(3 + Math.sqrt(degree) * 1.6, 11)
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
}

function approachBy(value: number, target: number, rate: number, snap: number): number {
  const next = value + (target - value) * rate
  return Math.abs(next - target) < snap ? target : next
}

const approach = (value: number, target: number) => approachBy(value, target, EASE, 0.01)
const linkKey = (source: string, target: string) => `${source}\u0001${target}`

/** Grows past its size a touch and settles back, for a dot that appears. */
function easeOutBack(x: number): number {
  if (x >= 1) return 1
  const c1 = 1.4
  return 1 + (c1 + 1) * (x - 1) ** 3 + c1 * (x - 1) ** 2
}

/** About how long a cubic curve is: between its chord and its control polygon. */
function curveLength(a: Point, c1: Point, c2: Point, b: Point): number {
  const d = (p: Point, q: Point) => Math.hypot(q.x! - p.x!, q.y! - p.y!)
  return (d(a, b) + d(a, c1) + d(c1, c2) + d(c2, b)) / 2
}

type Point = { x?: number; y?: number }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
