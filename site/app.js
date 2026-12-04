// The live app preview in the hero: Tanomu as it is now, a skills manager. A project's mind map of
// linked .md notes in the sidebar, the open note in the middle, and the map as a tree or a graph on
// the right. Open a note from the sidebar, a link or a node; pull the graph's nodes around; switch
// projects from the top bar; go back and forward. Markup and sizes follow the app (TopBar,
// ProjectSwitcher, the maps sidebar and FileTree, the note editor, GraphIsland); nothing here talks
// to a server.
;(() => {
  const root = document.getElementById('app')
  if (!root) return
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const still = document.documentElement.classList.contains('still')
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const escape = (text) => text.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])

  // ── Icons: the app's own set (src/renderer/src/ds/icons.tsx), on its 24 grid ──
  const ICONS = {
    arrowLeft: 'M19.5 12h-15M10.5 6l-6 6 6 6',
    arrowRight: 'M4.5 12h15M13.5 6l6 6-6 6',
    chevronDown: 'M6 9.5l6 6 6-6',
    chevronLeft: 'M14.5 6l-6 6 6 6',
    panelLeft: 'M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-10a3 3 0 0 1 3 -3zM9 4v16',
    panelRight: 'M6 4h12a3 3 0 0 1 3 3v10a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-10a3 3 0 0 1 3 -3zM15 4v16',
    search: 'M4 10.5a6.5 6.5 0 0 1 6.5 -6.5a6.5 6.5 0 0 1 6.5 6.5a6.5 6.5 0 0 1 -6.5 6.5a6.5 6.5 0 0 1 -6.5 -6.5zM15.5 15.5L20 20',
    filePlus: 'M13.5 3h-5a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3V8zM13.5 3v3.5A1.5 1.5 0 0 0 15 8h3.5M12 11.5v6M9 14.5h6',
    folderPlus: 'M3.5 7a3 3 0 0 1 3-3h2.3a2 2 0 0 1 1.6.8l1 1.4a2 2 0 0 0 1.6.8h4.5a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3zM12 10.5v6M9 13.5h6',
    sort: 'M7.5 4.5v15M3.5 15.5l4 4 4-4M16.5 19.5v-15M12.5 8.5l4-4 4 4',
    collapse: 'M8 5l4 4 4-4M8 19l4-4 4 4',
    x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    focus: 'M9 12a3 3 0 0 1 3 -3a3 3 0 0 1 3 3a3 3 0 0 1 -3 3a3 3 0 0 1 -3 -3zM4 8.5V7a3 3 0 0 1 3-3h1.5M15.5 4H17a3 3 0 0 1 3 3v1.5M20 15.5V17a3 3 0 0 1-3 3h-1.5M8.5 20H7a3 3 0 0 1-3-3v-1.5',
    tree: 'M4.5 6a2.5 2.5 0 0 1 2.5 -2.5a2.5 2.5 0 0 1 2.5 2.5a2.5 2.5 0 0 1 -2.5 2.5a2.5 2.5 0 0 1 -2.5 -2.5zM14.5 6a2.5 2.5 0 0 1 2.5 -2.5a2.5 2.5 0 0 1 2.5 2.5a2.5 2.5 0 0 1 -2.5 2.5a2.5 2.5 0 0 1 -2.5 -2.5zM9.5 18a2.5 2.5 0 0 1 2.5 -2.5a2.5 2.5 0 0 1 2.5 2.5a2.5 2.5 0 0 1 -2.5 2.5a2.5 2.5 0 0 1 -2.5 -2.5zM7 8.5V9a3 3 0 0 0 3 3h4a3 3 0 0 0 3-3v-.5M12 12v3.5',
    waypoints: 'M3.5 6a2.5 2.5 0 0 1 2.5 -2.5a2.5 2.5 0 0 1 2.5 2.5a2.5 2.5 0 0 1 -2.5 2.5a2.5 2.5 0 0 1 -2.5 -2.5zM15.5 12a2.5 2.5 0 0 1 2.5 -2.5a2.5 2.5 0 0 1 2.5 2.5a2.5 2.5 0 0 1 -2.5 2.5a2.5 2.5 0 0 1 -2.5 -2.5zM5.5 18.5a2.5 2.5 0 0 1 2.5 -2.5a2.5 2.5 0 0 1 2.5 2.5a2.5 2.5 0 0 1 -2.5 2.5a2.5 2.5 0 0 1 -2.5 -2.5zM8.24 7.12l7.52 3.76M15.9 13.36l-5.8 3.78',
    graph: 'M9.5 11.5a2.5 2.5 0 0 1 2.5 -2.5a2.5 2.5 0 0 1 2.5 2.5a2.5 2.5 0 0 1 -2.5 2.5a2.5 2.5 0 0 1 -2.5 -2.5zM3.5 5.5a2 2 0 0 1 2 -2a2 2 0 0 1 2 2a2 2 0 0 1 -2 2a2 2 0 0 1 -2 -2zM16.5 5.5a2 2 0 0 1 2 -2a2 2 0 0 1 2 2a2 2 0 0 1 -2 2a2 2 0 0 1 -2 -2zM10 18.5a2 2 0 0 1 2 -2a2 2 0 0 1 2 2a2 2 0 0 1 -2 2a2 2 0 0 1 -2 -2zM10.23 9.73L6.91 6.91M13.77 9.73l3.32-2.82M12 14v2.5',
    settings: 'M4 7.5h9.5M18.5 7.5H20M4 16.5h1.5M10.5 16.5H20M13.5 7.5a2.5 2.5 0 0 1 2.5 -2.5a2.5 2.5 0 0 1 2.5 2.5a2.5 2.5 0 0 1 -2.5 2.5a2.5 2.5 0 0 1 -2.5 -2.5zM5.5 16.5a2.5 2.5 0 0 1 2.5 -2.5a2.5 2.5 0 0 1 2.5 2.5a2.5 2.5 0 0 1 -2.5 2.5a2.5 2.5 0 0 1 -2.5 -2.5z',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    link: 'M10 7.5H7.5a4.5 4.5 0 0 0 0 9H10M14 7.5h2.5a4.5 4.5 0 0 1 0 9H14M8.5 12h7',
    folderGit: 'M3.5 7a3 3 0 0 1 3-3h2.3a2 2 0 0 1 1.6.8l1 1.4a2 2 0 0 0 1.6.8h4.5a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3zM7.25 13.5a1.75 1.75 0 0 1 1.75 -1.75a1.75 1.75 0 0 1 1.75 1.75a1.75 1.75 0 0 1 -1.75 1.75a1.75 1.75 0 0 1 -1.75 -1.75zM13.25 13.5a1.75 1.75 0 0 1 1.75 -1.75a1.75 1.75 0 0 1 1.75 1.75a1.75 1.75 0 0 1 -1.75 1.75a1.75 1.75 0 0 1 -1.75 -1.75zM10.75 13.5h2.5',
  }
  const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`

  // ── Data: each project's mind maps, as the .md files they are ──
  const PROJECTS = [
    {
      name: 'Focus app',
      maps: {
        'iOS playbook': {
          entry: 'index',
          notes: {
            index: '# iOS playbook\nHow we build the app. Start with [[architecture]], then [[swiftui-style]].\n- Testing: [[snapshot-tests]]\n- Shipping: [[release-checklist]]',
            architecture:
              'Feature modules, each with its own `Store`. They never import each other; shared code lives in `Core`.\nData comes in through [[networking]]. Screens follow [[swiftui-style]].',
            networking: 'One `APIClient`, async/await all the way down. A request retries twice with backoff, then shows the error.\nOffline states are covered by [[snapshot-tests]].',
            'swiftui-style': 'Small views, one per file. Use the design system’s `Button` and tokens, never raw colors.\nEvery view has previews for its states, which [[snapshot-tests]] record.',
            'snapshot-tests': 'Run `make snapshots` on the iPhone 17 simulator. Record new references only when the PR says why.\nThey gate the [[release-checklist]].',
            'release-checklist': '1. [[snapshot-tests]] pass on CI.\n2. Bump the build number.\n3. Write the App Store notes.',
          },
        },
        'Codebase skills': {
          entry: 'AGENTS',
          notes: {
            AGENTS: '# AGENTS.md\nRead before any change. Build with [[build-ios]] and check it with [[run-ios]].\n- New screens: [[feature-work]]\n- Tests: [[testing]]\n- Pull requests: [[create-pr]]',
            'build-ios': 'Builds the app for the simulator and reports the first error, with the file and line.\nRun it before [[run-ios]].',
            'run-ios': 'Boots the iPhone 17 simulator, installs the build and takes a screenshot of the screen you changed.',
            'feature-work': 'Plan the screen, build it with [[build-ios]], look at it on [[run-ios]], then cover it in [[testing]].',
            testing: 'Swift Testing for logic, snapshots for every state of a view. Names follow [[swift-style]].',
            'swift-style': 'Naming, concurrency and SwiftUI rules for this codebase. **Main actor by default.**',
            'create-pr': 'Opens a draft PR with screenshots from [[run-ios]], then asks for a [[review]].',
            review: 'Checks a diff against [[swift-style]] and asks for a test where one is missing.',
          },
        },
      },
    },
    {
      name: 'Website',
      maps: {
        'Brand voice': {
          entry: 'index',
          notes: {
            index: '# Brand voice\nHow we sound. Start with [[tone]], then [[words]].\n- Headlines: [[headlines]]\n- Emails: [[emails]]',
            tone: 'Plain, warm and sure. Short sentences. We explain; we don’t sell. The words to use are in [[words]].',
            words: 'Say “focus”, not “productivity”. Say “you”, not “users”. Examples in [[headlines]].',
            headlines: 'One idea per headline, under eight words, verb first. Checked against [[tone]].',
            emails: 'One ask per email, in the first line. Sign off with a name, never “The team”. See [[tone]].',
          },
        },
      },
    },
  ]

  const LINK = /\[\[([^\]]+)\]\]/g
  const linksOf = (text) => [...text.matchAll(LINK)].map((m) => m[1])
  const sortNames = (names) => [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))

  // ── State ──────────────────────────────────────────────
  const state = {
    project: 0,
    map: 'iOS playbook',
    level: 'map', // the sidebar's level: one map's notes, or every map in the project
    tabs: ['index', 'swiftui-style'],
    active: 0,
    graphMode: 'tree',
    side: true,
    graphOpen: true,
  }
  const history = { back: [], forward: [] }
  const project = () => PROJECTS[state.project]
  const map = () => project().maps[state.map]
  const note = () => state.tabs[state.active]
  const here = () => ({ project: state.project, map: state.map, note: note() })

  // ── Shell: the top bar across the window; the sidebar on its glass; the note and the graph in islands ──
  root.innerHTML = `
    <header class="tb">
      <div class="tb-lights"><i></i><i></i><i></i></div>
      <div class="tb-history">
        <button class="tb-icon" data-back aria-label="Back">${icon('arrowLeft')}</button>
        <button class="tb-icon" data-forward aria-label="Forward">${icon('arrowRight')}</button>
      </div>
      <div class="switcher">
        <button class="switcher-button" data-switcher aria-haspopup="listbox" aria-expanded="false"></button>
        <div class="switcher-menu" role="listbox" aria-label="Switch project" hidden></div>
      </div>
      <button class="tb-icon" data-toggle-side aria-label="Hide sidebar" aria-pressed="true">${icon('panelLeft')}</button>
      <span class="tb-spacer"></span>
      <button class="tb-icon" tabindex="-1" aria-label="Search">${icon('search')}</button>
      <button class="tb-icon" data-toggle-graph aria-label="Hide graph" aria-pressed="true">${icon('panelRight')}</button>
    </header>
    <nav class="side" aria-label="Mind maps"></nav>
    <main class="island editor">
      <div class="tabs" role="tablist" aria-label="Open notes"></div>
      <div class="note"></div>
    </main>
    <aside class="island graph-pane" aria-label="Graph">
      <div class="graph-head">
        <div class="seg" role="group" aria-label="Show as">
          <span class="seg-pill"></span>
          <button class="seg-item" data-mode="tree" aria-pressed="true">${icon('tree')}Tree</button>
          <button class="seg-item" data-mode="graph" aria-pressed="false">${icon('waypoints')}Graph</button>
        </div>
        <span class="header-spacer"></span>
        <span class="crumb-meta" data-count></span>
      </div>
      <div class="graph">
        <svg><g class="zoom"><g class="edges"></g><g class="nodes"></g></g></svg>
        <span class="graph-tool graph-settings" aria-hidden="true">${icon('settings')}</span>
        <div class="graph-zoom">
          <button class="graph-tool" data-zoom="out" aria-label="Zoom out">${icon('minus')}</button>
          <button class="graph-tool" data-zoom="fit" aria-label="Fit to view">${icon('focus')}</button>
          <button class="graph-tool" data-zoom="in" aria-label="Zoom in">${icon('plus')}</button>
        </div>
      </div>
    </aside>`

  const $ = (sel, el = root) => el.querySelector(sel)
  const $$ = (sel, el = root) => [...el.querySelectorAll(sel)]
  const side = $('.side')
  const tabsEl = $('.tabs')
  const noteEl = $('.note')
  const graphEl = $('.graph')
  const svg = $('.graph svg')
  const zoomG = $('.zoom', svg)

  // ── Top bar ────────────────────────────────────────────
  const mark = (p) => `<span class="pmark">${escape(p.name[0])}</span>`
  function renderTopBar() {
    $('[data-switcher]').innerHTML = `${mark(project())}<span class="switcher-name">${escape(project().name)}</span>${icon('chevronDown')}`
    $('[data-switcher]').setAttribute('aria-label', `Project: ${project().name}`)
    $('[data-back]').disabled = history.back.length === 0
    $('[data-forward]').disabled = history.forward.length === 0
  }

  const menu = $('.switcher-menu')
  function openMenu(open) {
    menu.hidden = !open
    $('[data-switcher]').setAttribute('aria-expanded', open)
    if (!open) return
    menu.innerHTML = `
      <div class="menu-search">Switch project…</div>
      ${PROJECTS.map(
        (p, i) =>
          `<button class="menu-item" role="option" data-project="${i}" aria-selected="${i === state.project}">${mark(p)}<span>${escape(p.name)}</span><span class="menu-check">${
            i === state.project ? icon('check') : ''
          }</span><kbd>⌘</kbd><kbd>${i + 1}</kbd></button>`,
      ).join('')}
      <span class="menu-item menu-quiet">${icon('plus')}<span>New project…</span></span>
      <hr />
      <span class="menu-item menu-quiet">${icon('settings')}<span>Settings</span><span class="menu-check"></span><kbd>⌘</kbd><kbd>,</kbd></span>`
  }

  // ── Sidebar: the open map's notes, or every map in the project ──
  function renderSide() {
    if (state.level === 'all') {
      const maps = Object.entries(project().maps)
      side.innerHTML = `
        <div class="side-head"><span class="side-title">Mind maps</span></div>
        <div class="rows">
          ${maps
            .map(([name, m]) => `<button class="row row-map" data-map="${escape(name)}" aria-current="${name === state.map}">${icon('graph')}<span>${escape(name)}</span><span class="row-count">${Object.keys(m.notes).length}</span></button>`)
            .join('')}
          <span class="row row-quiet">${icon('plus')}<span>New map</span></span>
          <span class="row row-quiet">${icon('folderGit')}<span>Add codebase skills</span></span>
        </div>`
    } else {
      side.innerHTML = `
        <button class="side-head side-back" data-level="all" aria-label="All mind maps. Open: ${escape(state.map)}">${icon('chevronLeft')}${icon('graph')}<span class="side-title">${escape(state.map)}</span></button>
        <div class="notes-head">
          <span>Notes</span>
          <span class="notes-tools" aria-hidden="true">${icon('filePlus')}${icon('folderPlus')}${icon('sort')}${icon('collapse')}</span>
        </div>
        <div class="rows" role="tree" aria-label="${escape(state.map)} files">
          ${sortNames(Object.keys(map().notes))
            .map((name) => `<button class="row" role="treeitem" data-node="${escape(name)}" aria-current="${name === note()}">${escape(name)}</button>`)
            .join('')}
        </div>`
    }
    side.classList.remove('side-enter')
    void side.offsetWidth
    side.classList.add('side-enter')
  }
  function markSide() {
    for (const row of $$('.row[data-node]', side)) row.setAttribute('aria-current', row.dataset.node === note())
  }

  // ── The note: tabs, its title, the markdown read as the app shows it, and what links here ──
  function inline(text) {
    const notes = map().notes
    return escape(text)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[\[([^\]]+)\]\]/g, (_, name) =>
        notes[name] ? `<a class="wl" href="#" data-node="${name}">${name}</a>` : `<span class="wl wl-missing">${name}</span>`,
      )
  }
  function markdown(text) {
    let html = ''
    let list = null
    const close = () => {
      if (list) html += `</${list}>`
      list = null
    }
    for (const line of text.split('\n')) {
      let m
      if ((m = line.match(/^# (.*)/))) {
        close()
        html += `<h2>${inline(m[1])}</h2>`
      } else if ((m = line.match(/^(-|\d+\.) (.*)/))) {
        const kind = m[1] === '-' ? 'ul' : 'ol'
        if (list !== kind) {
          close()
          html += `<${kind}>`
          list = kind
        }
        html += `<li>${inline(m[2])}</li>`
      } else if (line.trim()) {
        close()
        html += `<p>${inline(line)}</p>`
      } else close()
    }
    close()
    return html
  }
  const plain = (line) => line.replace(/^(#|-|\d+\.) /, '').replace(/\[\[([^\]]+)\]\]/g, '$1').replace(/[`*]/g, '')

  function renderTabs() {
    tabsEl.innerHTML = `${state.tabs
      .map(
        (name, i) =>
          `<div class="tab" role="tab" data-tab="${i}" aria-selected="${i === state.active}"><span class="tab-name">${escape(name)}</span><button class="tab-close" data-close="${i}" aria-label="Close tab">${icon('x')}</button></div>`,
      )
      .join('')}<span class="tab-new" aria-hidden="true">${icon('plus')}</span>`
  }
  function renderNote() {
    const name = note()
    const text = map().notes[name] ?? ''
    const mentions = Object.entries(map().notes)
      .filter(([other, body]) => other !== name && linksOf(body).includes(name))
      .map(([other, body]) => [other, plain(body.split('\n').find((l) => l.includes(`[[${name}]]`)))])
    noteEl.innerHTML = `
      <div class="note-scroll">
        <h1 class="note-title">${escape(name)}</h1>
        <div class="note-body">${markdown(text)}</div>
      </div>
      <section class="mentions" aria-label="Linked mentions">
        <h3>${icon('link')}Linked mentions <span>${mentions.length}</span></h3>
        ${
          mentions.length
            ? mentions.map(([other, line]) => `<a class="mention" href="#" data-node="${escape(other)}"><b>${escape(other)}</b><span>${escape(line)}</span></a>`).join('')
            : '<p class="mentions-empty">No notes link here yet.</p>'
        }
      </section>`
    noteEl.classList.remove('note-enter')
    void noteEl.offsetWidth
    noteEl.classList.add('note-enter')
  }

  // ── Opening things ─────────────────────────────────────
  function remember() {
    history.back.push(here())
    history.forward.length = 0
  }
  function open(name, { push = true } = {}) {
    if (!map().notes[name] || name === note()) return
    if (push) remember()
    const at = state.tabs.indexOf(name)
    if (at >= 0) state.active = at
    else state.tabs[state.active] = name
    renderTabs()
    renderNote()
    markSide()
    renderTopBar()
    focusGraph()
    if (state.graphMode === 'tree') layout()
  }
  function openMap(mapName, { push = true, noteName } = {}) {
    if (push) remember()
    state.map = mapName
    state.level = 'map'
    const entry = noteName ?? map().entry
    state.tabs = [entry]
    state.active = 0
    renderAll()
  }
  function switchProject(i) {
    openMenu(false)
    if (i === state.project) return
    remember()
    state.project = i
    openMap(Object.keys(project().maps)[0], { push: false })
  }
  function go(entry) {
    state.project = entry.project
    if (entry.map !== state.map || state.level !== 'map') {
      openMap(entry.map, { push: false, noteName: entry.note })
    } else open(entry.note, { push: false })
    renderTopBar()
  }
  function back() {
    const to = history.back.pop()
    if (!to) return
    history.forward.push(here())
    go(to)
  }
  function forward() {
    const to = history.forward.pop()
    if (!to) return
    history.back.push(here())
    go(to)
  }

  // ── The graph: the same notes and links, as a tree from the map's entry note or as a graph you
  // can pull around. Every node moves on a spring (or, as a graph, on the forces between notes),
  // so a change of layout carries on from wherever the nodes are. ──
  let nodes = {} // name → { x, y, vx, vy, tx, ty, el, depth, kids }
  let edges = [] // { a, b, tree, el }
  let curve = { v: 1, goal: 1, vel: 0 } // 1 draws tree edges as curves, 0 as straight lines
  let scale = 1
  let held = null // the node being dragged
  let running = false

  // The part of the pane the visitor can see: the window runs off the right of the page.
  function viewport() {
    const pane = graphEl.getBoundingClientRect()
    const right = Math.min(pane.right, window.innerWidth - 24)
    const w = Math.max(200, right - pane.left)
    return { w, h: pane.height, cx: w / 2, cy: pane.height / 2 - 6 }
  }

  function buildGraph() {
    const m = map()
    const names = Object.keys(m.notes)
    const old = nodes
    nodes = {}
    const v = viewport()
    for (const name of names) {
      const was = old[name]
      nodes[name] = { x: was?.x ?? v.cx, y: was?.y ?? v.cy, vx: 0, vy: 0, tx: v.cx, ty: v.cy, depth: 0, kids: [] }
    }
    // The tree: breadth first from the entry note, each note under the first note that links to it.
    const seen = new Set([m.entry])
    const queue = [m.entry]
    while (queue.length) {
      const parent = queue.shift()
      for (const child of linksOf(m.notes[parent])) {
        if (!nodes[child] || seen.has(child)) continue
        seen.add(child)
        nodes[child].depth = nodes[parent].depth + 1
        nodes[parent].kids.push(child)
        queue.push(child)
      }
    }
    for (const name of names) if (!seen.has(name)) nodes[m.entry].kids.push(name), (nodes[name].depth = 1)
    const pairs = new Map()
    for (const [from, body] of Object.entries(m.notes)) {
      for (const to of linksOf(body)) {
        if (!nodes[to] || to === from) continue
        const k = [from, to].sort().join('\u0000')
        if (!pairs.has(k)) pairs.set(k, { a: from, b: to, tree: nodes[from].kids.includes(to) || nodes[to].kids.includes(from) })
      }
    }
    edges = [...pairs.values()]
    $('.edges', svg).innerHTML = edges.map((e, i) => `<path class="edge" data-edge="${i}" data-tree="${e.tree}"/>`).join('')
    $('.nodes', svg).innerHTML = names
      .map((name) => `<g class="node" data-node="${escape(name)}" tabindex="-1"><circle class="node-ring" r="8.5"/><circle class="node-dot" r="4.5"/><text class="node-label">${escape(name)}</text></g>`)
      .join('')
    for (const e of edges) e.el = $(`.edge[data-edge="${edges.indexOf(e)}"]`, svg)
    for (const g of $$('.node', svg)) nodes[g.dataset.node].el = g
    $('[data-count]').textContent = `This map · ${names.length} notes`
    focusGraph()
  }

  // Tree targets: leaves one row apart in reading order, parents centred on their children,
  // depths spread across the visible width.
  function treeTargets() {
    const m = map()
    const v = viewport()
    const depthMax = Math.max(1, ...Object.values(nodes).map((n) => n.depth))
    const gap = Math.max(70, Math.min(150, (v.w - 170) / depthMax))
    let row = 0
    const place = (name) => {
      const n = nodes[name]
      n.tx = n.depth * gap
      if (!n.kids.length) n.ty = row++ * 30
      else {
        for (const kid of n.kids) place(kid)
        n.ty = (nodes[n.kids[0]].ty + nodes[n.kids[n.kids.length - 1]].ty) / 2
      }
    }
    place(m.entry)
    // Centre the tree with its labels: a branching note's label hangs left of it, a leaf's right.
    let left = Infinity
    let right = -Infinity
    for (const n of Object.values(nodes)) {
      const w = labelWidth(n)
      left = Math.min(left, n.kids.length ? n.tx - w - 11 : n.tx - 9)
      right = Math.max(right, n.kids.length ? n.tx + 9 : n.tx + w + 11)
    }
    const dx = v.cx - (left + right) / 2
    const top = v.cy - ((row - 1) * 30) / 2
    for (const n of Object.values(nodes)) (n.tx += dx), (n.ty += top)
  }
  const labelWidth = (n) => {
    try {
      return $('.node-label', n.el).getComputedTextLength()
    } catch {
      return 60
    }
  }

  function layout() {
    if (state.graphMode === 'tree') treeTargets()
    labelSides()
    wake()
  }

  // Labels sit beside a tree's nodes (before a note that branches, after a leaf) and under a graph's.
  function labelSides() {
    for (const [name, n] of Object.entries(nodes)) {
      const text = $('.node-label', n.el)
      if (state.graphMode === 'tree') {
        const before = n.kids.length > 0
        text.setAttribute('text-anchor', before ? 'end' : 'start')
        text.setAttribute('x', before ? -11 : 11)
        text.setAttribute('y', 3.5)
      } else {
        text.setAttribute('text-anchor', 'middle')
        text.setAttribute('x', 0)
        text.setAttribute('y', 20)
      }
      n.el.dataset.root = name === map().entry
    }
  }

  function step(dt) {
    let energy = 0
    const list = Object.values(nodes)
    if (state.graphMode === 'tree') {
      for (const n of list) {
        if (n === held) continue
        // A slightly underdamped spring: settles in about half a second with a touch of overshoot.
        const ax = 180 * (n.tx - n.x) - 22 * n.vx
        const ay = 180 * (n.ty - n.y) - 22 * n.vy
        n.vx += ax * dt
        n.vy += ay * dt
        n.x += n.vx * dt
        n.y += n.vy * dt
        energy = Math.max(energy, Math.abs(n.tx - n.x) + Math.abs(n.ty - n.y), Math.abs(n.vx) + Math.abs(n.vy))
      }
    } else {
      const v = viewport()
      const fx = new Map(list.map((n) => [n, { x: 0, y: 0 }]))
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i]
          const b = list[j]
          let dx = a.x - b.x
          let dy = a.y - b.y
          let d2 = dx * dx + dy * dy
          if (d2 < 1) (dx = Math.random() - 0.5), (dy = Math.random() - 0.5), (d2 = 1)
          const d = Math.sqrt(d2)
          const f = Math.min(7000 / d2, 60)
          fx.get(a).x += (dx / d) * f
          fx.get(a).y += (dy / d) * f
          fx.get(b).x -= (dx / d) * f
          fx.get(b).y -= (dy / d) * f
        }
      }
      for (const e of edges) {
        const a = nodes[e.a]
        const b = nodes[e.b]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const d = Math.max(1, Math.hypot(dx, dy))
        const f = (d - 110) * 0.05
        fx.get(a).x += (dx / d) * f
        fx.get(a).y += (dy / d) * f
        fx.get(b).x -= (dx / d) * f
        fx.get(b).y -= (dy / d) * f
      }
      for (const n of list) {
        if (n === held) continue
        const f = fx.get(n)
        f.x += (v.cx - n.x) * 0.02
        f.y += (v.cy - n.y) * 0.03
        n.vx = (n.vx + f.x * dt * 60) * 0.82
        n.vy = (n.vy + f.y * dt * 60) * 0.82
        n.x += n.vx * dt * 6
        n.y += n.vy * dt * 6
        energy = Math.max(energy, Math.abs(n.vx) + Math.abs(n.vy))
      }
    }
    const a = 260 * (curve.goal - curve.v) - 30 * curve.vel
    curve.vel += a * dt
    curve.v += curve.vel * dt
    energy = Math.max(energy, Math.abs(curve.goal - curve.v) * 10)
    return energy
  }

  function draw() {
    for (const [, n] of Object.entries(nodes)) n.el.setAttribute('transform', `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`)
    const k = Math.max(0, Math.min(1, curve.v))
    for (const e of edges) {
      const a = nodes[e.a]
      const b = nodes[e.b]
      const [p, q] = a.x <= b.x ? [a, b] : [b, a]
      const mx = (p.x + q.x) / 2
      // From a straight line (k = 0) to the tree's S curve (k = 1).
      const c1x = p.x + (q.x - p.x) / 3 + (mx - (p.x + (q.x - p.x) / 3)) * k
      const c1y = p.y + (q.y - p.y) / 3 + (p.y - (p.y + (q.y - p.y) / 3)) * k
      const c2x = p.x + ((q.x - p.x) * 2) / 3 + (mx - (p.x + ((q.x - p.x) * 2) / 3)) * k
      const c2y = p.y + ((q.y - p.y) * 2) / 3 + (q.y - (p.y + ((q.y - p.y) * 2) / 3)) * k
      e.el.setAttribute('d', `M${p.x.toFixed(1)} ${p.y.toFixed(1)}C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}`)
    }
    const v = viewport()
    zoomG.setAttribute('transform', `translate(${v.cx} ${v.cy}) scale(${scale}) translate(${-v.cx} ${-v.cy})`)
  }

  // Runs while anything is still moving, then sleeps.
  function wake() {
    if (reduced || still) {
      for (let i = 0; i < 400; i++) step(1 / 60)
      for (const n of Object.values(nodes)) if (state.graphMode === 'tree') (n.x = n.tx), (n.y = n.ty)
      curve.v = curve.goal
      draw()
      return
    }
    if (running) return
    running = true
    let last = performance.now()
    let calm = 0
    const frame = (now) => {
      const dt = Math.min(1 / 30, (now - last) / 1000)
      last = now
      const energy = step(dt)
      draw()
      calm = energy < 0.05 && !held ? calm + 1 : 0
      if (calm > 20) return (running = false)
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }

  function setMode(mode) {
    if (mode === state.graphMode) return
    state.graphMode = mode
    for (const b of $$('.seg-item', $('.graph-head'))) b.setAttribute('aria-pressed', b.dataset.mode === mode)
    placePill()
    graphEl.dataset.mode = mode
    curve.goal = mode === 'tree' ? 1 : 0
    // In a graph the nodes start from the tree and spread out; give them a nudge apart.
    if (mode === 'graph') for (const n of Object.values(nodes)) (n.vx += (Math.random() - 0.5) * 2), (n.vy += (Math.random() - 0.5) * 2)
    graphEl.classList.add('relabel')
    setTimeout(() => {
      labelSides()
      graphEl.classList.remove('relabel')
    }, 140)
    layout()
  }
  function placePill() {
    const on = $('.graph-head .seg-item[aria-pressed="true"]')
    const pill = $('.graph-head .seg-pill')
    pill.style.width = `${on.offsetWidth}px`
    pill.style.transform = `translateX(${on.offsetLeft - 2}px)`
  }

  // The open note is lit; hovering a note (in the graph or the sidebar) lights its neighbours.
  function focusGraph(hover) {
    const current = note()
    for (const [name, n] of Object.entries(nodes)) n.el.dataset.current = name === current
    if (!hover) {
      delete graphEl.dataset.focus
      for (const el of $$('[data-lit]', root)) delete el.dataset.lit
      return
    }
    graphEl.dataset.focus = hover
    const near = new Set([hover])
    for (const e of edges) {
      const lit = e.a === hover || e.b === hover
      e.el.dataset.lit = lit
      if (lit) near.add(e.a).add(e.b)
    }
    for (const [name, n] of Object.entries(nodes)) n.el.dataset.lit = near.has(name)
    for (const row of $$('.row[data-node]', side)) row.dataset.lit = row.dataset.node === hover
  }

  // ── Pointer: clicks open, a node can be dragged ────────
  const toGraph = (ev) => {
    const r = svg.getBoundingClientRect()
    const v = viewport()
    return { x: (ev.clientX - r.left - v.cx) / scale + v.cx, y: (ev.clientY - r.top - v.cy) / scale + v.cy }
  }
  svg.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.node')
    if (!g) return
    const n = nodes[g.dataset.node]
    const start = { x: e.clientX, y: e.clientY }
    let moved = false
    held = n
    graphEl.dataset.dragging = 'true'
    try {
      svg.setPointerCapture(e.pointerId)
    } catch {}
    const move = (ev) => {
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 3) moved = true
      if (!moved) return
      const p = toGraph(ev)
      n.vx = (p.x - n.x) * 4
      n.vy = (p.y - n.y) * 4
      n.x = p.x
      n.y = p.y
      if (state.graphMode === 'tree') (n.tx = p.x), (n.ty = p.y)
      wake()
    }
    const up = () => {
      svg.removeEventListener('pointermove', move)
      svg.removeEventListener('pointerup', up)
      svg.removeEventListener('pointercancel', up)
      held = null
      delete graphEl.dataset.dragging
      // In the tree a dragged note springs back to its place; in the graph it stays where it's dropped.
      if (state.graphMode === 'tree') treeTargets()
      if (!moved) open(g.dataset.node)
      wake()
    }
    svg.addEventListener('pointermove', move)
    svg.addEventListener('pointerup', up)
    svg.addEventListener('pointercancel', up)
  })
  root.addEventListener('pointerover', (e) => {
    const el = e.target.closest('[data-node]')
    if (el && (el.closest('.graph') || el.closest('.side'))) focusGraph(el.dataset.node)
  })
  root.addEventListener('pointerout', (e) => {
    const el = e.target.closest('[data-node]')
    if (el && !el.contains(e.relatedTarget)) focusGraph()
  })

  root.addEventListener('click', (e) => {
    const t = e.target
    if (!t.closest('.switcher')) openMenu(false)
    const link = t.closest('.wl[data-node], .mention, .row[data-node]')
    if (link) {
      e.preventDefault()
      return open(link.dataset.node)
    }
    const close = t.closest('[data-close]')
    if (close) {
      const i = Number(close.dataset.close)
      if (state.tabs.length === 1) return
      remember()
      state.tabs.splice(i, 1)
      state.active = Math.min(state.active > i ? state.active - 1 : state.active, state.tabs.length - 1)
      renderTabs()
      renderNote()
      markSide()
      focusGraph()
      return
    }
    const tab = t.closest('.tab')
    if (tab) {
      const i = Number(tab.dataset.tab)
      if (i === state.active) return
      remember()
      state.active = i
      renderTabs()
      renderNote()
      markSide()
      renderTopBar()
      return focusGraph()
    }
    if (t.closest('[data-level]')) {
      state.level = 'all'
      return renderSide()
    }
    const mapRow = t.closest('[data-map]')
    if (mapRow) return mapRow.dataset.map === state.map ? ((state.level = 'map'), renderSide()) : openMap(mapRow.dataset.map)
    if (t.closest('[data-switcher]')) return openMenu(menu.hidden)
    const pick = t.closest('[data-project]')
    if (pick) return switchProject(Number(pick.dataset.project))
    if (t.closest('[data-back]')) return back()
    if (t.closest('[data-forward]')) return forward()
    const mode = t.closest('[data-mode]')
    if (mode) return setMode(mode.dataset.mode)
    const zoom = t.closest('[data-zoom]')
    if (zoom) {
      scale = zoom.dataset.zoom === 'fit' ? 1 : Math.max(0.6, Math.min(1.8, scale * (zoom.dataset.zoom === 'in' ? 1.2 : 1 / 1.2)))
      zoomG.style.transition = 'transform 220ms cubic-bezier(0.19, 1, 0.22, 1)'
      return draw()
    }
    if (t.closest('[data-toggle-side]')) return toggle('side')
    if (t.closest('[data-toggle-graph]')) return toggle('graphOpen')
  })

  // The sidebar and the graph fold away and back, as the top bar's panel buttons do in the app.
  function toggle(which) {
    state[which] = !state[which]
    root.dataset.side = state.side
    root.dataset.graph = state.graphOpen
    const sideBtn = $('[data-toggle-side]')
    sideBtn.setAttribute('aria-pressed', state.side)
    sideBtn.setAttribute('aria-label', state.side ? 'Hide sidebar' : 'Show sidebar')
    const graphBtn = $('[data-toggle-graph]')
    graphBtn.setAttribute('aria-pressed', state.graphOpen)
    graphBtn.setAttribute('aria-label', state.graphOpen ? 'Hide graph' : 'Show graph')
  }
  root.addEventListener('transitionend', (e) => {
    if (e.target === root && e.propertyName === 'grid-template-columns') layout()
  })
  let resizing = 0
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizing)
    resizing = requestAnimationFrame(() => {
      placePill()
      layout()
    })
  })

  function renderAll() {
    renderTopBar()
    renderSide()
    renderTabs()
    renderNote()
    buildGraph()
    layout()
  }

  // ── Demo cursor ────────────────────────────────────────
  // Follows a link, opens a note from the graph, turns the tree into a graph and pulls a node, so
  // it's clear the preview is live. It goes away the moment a real pointer moves over the window.
  const ghost = document.createElement('div')
  ghost.className = 'ghost'
  ghost.innerHTML =
    '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M4.5 2.5v17.2l4.6-4.4 2.9 6.6 2.7-1.2-2.8-6.4h6.4z" fill="#0b0b0b" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>'
  document.body.append(ghost)
  const demo = { off: reduced || still, x: 0, y: 0 }
  const place = (x, y) => {
    demo.x = x
    demo.y = y
    ghost.style.transform = `translate(${x - 4}px, ${y - 2}px)`
  }
  function stopDemo() {
    if (demo.off) return
    demo.off = true
    ghost.dataset.on = 'false'
    if (held) svg.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7 }))
  }
  for (const type of ['pointermove', 'pointerdown', 'wheel']) root.addEventListener(type, (e) => e.isTrusted && stopDemo(), { capture: true, passive: true })

  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
  function travel(x, y, ms, onFrame) {
    const x0 = demo.x
    const y0 = demo.y
    const t0 = performance.now()
    return new Promise((resolve) => {
      const frame = (now) => {
        if (demo.off) return resolve(false)
        const t = Math.min(1, (now - t0) / ms)
        const k = easeInOut(t)
        place(x0 + (x - x0) * k, y0 + (y - y0) * k)
        onFrame?.()
        if (t < 1) requestAnimationFrame(frame)
        else resolve(true)
      }
      requestAnimationFrame(frame)
    })
  }
  const centre = (el, dx = 0.5, dy = 0.5) => {
    const r = el.getBoundingClientRect()
    return [r.left + r.width * dx, r.top + r.height * dy]
  }
  const visible = (el) => {
    if (!el) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.right < window.innerWidth - 8 && r.bottom < window.innerHeight - 8 && r.top > 0
  }
  async function press(el) {
    if (!(await travel(...centre(el), 900))) return false
    ghost.dataset.pressed = 'true'
    await wait(130)
    ghost.dataset.pressed = 'false'
    if (demo.off) return false
    // A graph node opens on the pointer coming up without moving; anything else on a click.
    if (el.closest('.node')) {
      pointer('pointerdown', el)
      pointer('pointerup', svg)
    } else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    return true
  }

  const pointer = (type, el) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: demo.x, clientY: demo.y, button: 0, pointerId: 7 }))

  async function runDemo() {
    await wait(3800)
    const link = $('.note-body .wl[data-node="architecture"]')
    if (demo.off || !visible(link)) return stopDemo()
    const win = root.getBoundingClientRect()
    place(win.left + 360, win.bottom - 60)
    ghost.dataset.on = 'true'
    if (!(await press(link))) return

    await wait(1500)
    const node = nodes.networking?.el
    if (demo.off || !visible(node)) return stopDemo()
    if (!(await press($('.node-dot', node)))) return

    await wait(1500)
    const graphButton = $('.seg-item[data-mode="graph"]')
    if (demo.off || !visible(graphButton)) return stopDemo()
    if (!(await press(graphButton))) return

    // Pull a note across the graph and let it go; the rest follow it.
    await wait(1700)
    const pull = nodes['release-checklist']?.el
    if (demo.off || !visible(pull)) return stopDemo()
    if (!(await travel(...centre($('.node-dot', pull)), 900))) return
    ghost.dataset.pressed = 'true'
    pointer('pointerdown', $('.node-dot', pull))
    if (!(await travel(demo.x - 70, demo.y + 50, 900, () => pointer('pointermove', svg)))) return
    await wait(120)
    pointer('pointerup', svg)
    ghost.dataset.pressed = 'false'
    await wait(500)
    if (!demo.off) {
      await travel(demo.x + 60, demo.y + 110, 700)
      stopDemo()
    }
  }

  root.dataset.side = 'true'
  root.dataset.graph = 'true'
  graphEl.dataset.mode = state.graphMode
  renderAll()
  placePill()
  document.fonts?.ready.then(() => {
    placePill()
    layout()
  })
  // Keyboard: ⌘1 and ⌘2 switch projects while the pointer is over the preview, as in the app.
  let over = false
  root.addEventListener('pointerenter', () => (over = true))
  root.addEventListener('pointerleave', () => (over = false))
  window.addEventListener('keydown', (e) => {
    if (!over || !(e.metaKey || e.ctrlKey)) return
    const i = Number(e.key) - 1
    if (PROJECTS[i]) {
      e.preventDefault()
      switchProject(i)
    }
  })
  runDemo()
})()
