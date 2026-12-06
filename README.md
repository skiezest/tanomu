# Tanomu

**Teach your agents. See what they know.**

Tanomu is a Mac app for the skills your coding agents read. A mind map is a folder of plain markdown notes linked with `[[wiki links]]`: write them in a fast editor, see how they connect as a tree or a graph, and open your codebase's own skills (`.claude/skills`, `CLAUDE.md`, `AGENTS.md`) the same way. Everything stays as files on disk, so Claude Code, Obsidian and git read them as they are.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/readme-maps-dark.jpg">
  <img alt="A mind map of an iOS playbook: its notes on the left, the index note in the middle with links to the others, and the map as a tree on the right." src="screenshots/readme-maps-light.jpg">
</picture>

**[Download Tanomu for Mac](https://tanomu.cucos.zip/download)** · macOS 14 or later, Apple silicon or Intel · updates itself

The first time you open it, macOS says it can't verify Tanomu: it's signed with Tanomu's own certificate, not a paid Apple Developer ID. Open **System Settings › Privacy & Security**, scroll down and click **Open Anyway**. Updates after that install without asking.

## What it does

- **Mind maps.** Each project's maps in one sidebar: the open map's notes, new notes and folders, and every map one step back.
- **The editor.** Markdown with `[[link]]` autocomplete, links you can follow, and the notes that link back under each one.
- **Tree and graph.** The panel on the right (its button in the top bar, or `⌘⇧G`) shows the map from its entry note as a tree, or as a graph you can pull around. Hover a note to see what it touches; click it to open it.
- **Codebase skills.** Add a repository and its skills, `CLAUDE.md` and `AGENTS.md` become a map you can read and edit.
- **Projects.** Switch from the top bar (`⌘1`, `⌘2`, …). Each project keeps its own maps.
- **The Delegate.** `⌘J` opens an agent that looks after the project's skills, in a small window at the bottom right (`⌘⇧J` docks it beside your notes): ask it what's missing, to find a note, or to write one. It links new notes, proposes new branches of a map as a checklist, and points out gaps, orphans and duplicates. The graph shows it at work: what it reads lights up, the notes it proposes hang off the map as outlines, and the ones it writes grow in. Anything it changes can be undone.
- **Evals.** Compare two setups of a project's maps and skills (with and without a note, two versions of a skill) on the same tasks: both run in clean folders, a blind judge grades each against a checklist, and the results sit side by side with what each cost.

![The same map as a graph: the notes as nodes, their links as lines, the open note lit.](screenshots/readme-graph-dark.jpg)

**The board is switched off for now.** Tanomu started as a board for delegating tasks to coding agents, with task threads, review and worktrees. While it's a skills manager that part is off behind one switch, `BOARD_ENABLED` in `src/shared/product.ts`, and turning it on brings it back as it was. The Delegate stays, looking after skills instead of tasks.

## Requirements

- A Mac on macOS 14 or later. That's all: the maps are plain files, so your agents read them without Tanomu running.

## Build from source

You need Node 20 or later and git.

```sh
npm install
npm run web        # the UI in a browser, with sample maps
npm run dev        # the Electron app with hot reload
npm test           # unit tests
npm run typecheck
npm run dist:mac   # an unsigned dist/mac-arm64/Tanomu.app
```

A development build keeps its data in `~/Library/Application Support/Tanomu Dev`, apart from an installed Tanomu. Pass `--user-data-dir=<folder>` for a throwaway instance.

npm 11 can skip dependency install scripts, which leaves Electron without its binary. The `postinstall` script downloads it anyway; if `npm run dev` says Electron failed to install, run `node node_modules/electron/install.js`.

Voice input is transcribed on the Mac by Apple's speech frameworks, through a small Swift helper in `src/native/` that `npm run dev` and `npm run build` compile with `xcrun swiftc`.

## Find your way around

- [ARCHITECTURE.md](ARCHITECTURE.md): the layout and its rules.
- [AGENTS.md](AGENTS.md): how agents (and people) work on this repository. Tanomu is mostly built by its own agents.
- [RELEASING.md](RELEASING.md): how signed releases and the update feed are made.

Tanomu used to be called Scop. Internal names still say so (the `scop` MCP server and its `scop_*` tools, `SCOP_*` variables, the `scop/` branch prefix), and they stay that way.

## Licence

Tanomu is source-available, not open source, under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). You can read, run, change and share it for noncommercial purposes only: personal use, study, hobby projects and research, and use by charities, schools and public institutions. Any commercial use, including at or for a business, isn't allowed without Alex's written permission.
