---
name: scop-product
description: Understand what Tanomu is (a Mac app for delegating tasks to agents through a Linear-like board, with Obsidian-like mind maps as agent context) before making any product, architecture or code decision in this repo. Use when planning features, naming things, or deciding scope.
---

# Tanomu product

Tanomu was called Scop until 2026-11-24 (SCP-83). The repo, the `scop` MCP server, the `SCOP_*` variables, the `SCP` project key and the skill names still say scop; only the product name changed.

Tanomu's knowledge base lives in `knowledge/` at the repo root (this folder was written as that knowledge base). Read it before deciding anything about product shape.

## Read in this order

1. `knowledge/vision.md`: the one-page picture and the principles.
2. `knowledge/source/brief.md`: Alex's own words. This beats any other doc when they disagree.
3. The concept doc for the area you're touching, under `knowledge/concepts/`.
4. `knowledge/open-questions.md`: don't silently decide anything listed there. Pick the most likely answer, say so, and leave the question open.

## Rules

- **For now Tanomu is a skills manager** (Alex, 2026-12-01): the board and tasks are switched off by `BOARD_ENABLED` in `src/shared/product.ts`, and Tanomu opens on the mind maps. Build on the maps; keep board code compiling but don't surface it while the switch is off. The Delegate stays on (`DELEGATE_ENABLED`, Alex, 2026-12-04: "i think it's great for managing skills") and, without the board, looks after the project's maps and skills: never give it task tools or talk about tickets while the board is off.

- The two fundamentals are the **board** (tasks delegated to agents, statuses moved by the agent) and **mind maps** (linked .md files as agent context). New features should strengthen one of them, not add a third.
- The **Delegate** is the single agent the user talks to; it creates and routes tasks and relays questions. Task agents do the work. Keep those roles separate.
- The headline use case is **iOS app work**: simulator control, worktrees, screenshots attached to updates. When in doubt, optimise for that loop.
- Agents run on the user's own **Claude Code** (Agent SDK or headless CLI), behind a swappable runtime interface.
- Every flow must still work when the user walks away and comes back on their phone.
- Separate what Alex asked for from what you propose. Never present a suggestion as a requirement.
- Write clean code: small modules, clear names, no dead code, types at the boundaries.
