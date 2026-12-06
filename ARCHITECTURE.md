# Tanomu architecture

Tanomu is a Mac app for delegating work to agents. Two ideas drive everything:

- **Board.** Linear-like tasks. You write a task and give it context; an agent (Claude Code, on the user's own subscription) picks it up, works, spawns subagents, posts updates and screenshots into the task thread, and moves the card between columns on its own.
- **Mind maps.** Obsidian-like folders of markdown files joined by `[[wiki links]]`. They hold the context agents need. A codebase's own skills (`.claude/skills`, `.agents/skills`, `CLAUDE.md`, `AGENTS.md`) show up as a mind map too.

**For now the board is off** (`BOARD_ENABLED` in `src/shared/product.ts`, 2026-12-01): Tanomu is a skills manager that opens on the mind maps. Views that need the board fall back home (`src/renderer/src/state/home.ts`), and board commands leave the palette, shortcuts and menu bar (`isBoardCommand`). Board code stays in place. The Delegate has its own switch, `DELEGATE_ENABLED` (2026-12-04): with the board off its scope is `maps` (`DELEGATE_SCOPE`). The MCP server then offers only the tools for notes and skills (`registerDelegateTools`), the renderer refuses the rest (`toolRefusal`), and its prompt is `MAPS_DELEGATE_PROMPT`. Its commands and settings come back through `commandExists` and `settingsSectionExists`.

A **project** groups boards and maps. **Devices** (this Mac, a Mac mini, a phone) are where agents run and where you control them from.

## Layout

```
src/
  shared/        Plain-JSON data model and the bridge contract. No runtime deps.
    types.ts       Project, Task, ThreadEntry, MindMap, Device, Workspace
    bridge.ts      ScopBridge: everything the UI asks of the machine
  main/          Electron main process. Implements ScopBridge for the desktop.
    agent/         Claude Code runner (stream-json) and the Tanomu MCP server
    git/           Worktrees
    simulator/     xcrun simctl: devices, boot, screenshots
  preload/       Exposes the bridge to the renderer over IPC (window.scop)
  renderer/src/
    ds/            Design system: tokens, primitives, motion. Feature code only uses ds.
    app/           Shell: top bar, islands layout, command palette, shortcuts
    state/         zustand store; the only place that talks to the bridge
    bridge/        Picks the Electron bridge or the in-browser one (web + demo agent)
    features/
      board/       Kanban, task view, thread, composer
      maps/        File tree, markdown editor, graph
      settings/    Settings, devices, design system gallery
      welcome/     Onboarding demo (stageshow)
```

## Rules

- The renderer never touches Node. Everything machine-side goes through `ScopBridge`.
- One page owns the workspace: the main window. Any other page showing it (the menu bar Delegate) is a mirror, and what it does goes through `owned()` actions (`src/renderer/src/state/owner.ts`) that the main window runs.
- `src/shared` stays plain JSON so the same model can travel to a phone client.
- Feature code styles itself with design-system tokens (`var(--…)`) and `ds` components, never raw colors.
- Agent output becomes thread entries; status changes come from `AgentEvent`s with a status *category*, so users can rename columns freely.
