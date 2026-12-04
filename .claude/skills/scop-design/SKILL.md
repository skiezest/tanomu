---
name: scop-design
description: Build or review Tanomu UI so it matches the design system (Inter, Linear-like density, black accents, islands) and the motion rules. Use for any component, screen, animation, keyboard shortcut or marketing visual in Tanomu.
---

# Tanomu design

Read `knowledge/design/design-system.md`, `knowledge/design/motion-and-interaction.md` and `knowledge/design/keyboard-and-islands.md` first.

## Rules

- Use tokens only. No raw colours, sizes, durations or easings in components.
- Inter for UI, a mono for code and IDs. 13px base, 4px grid.
- Greys for structure, black/white accent for the one primary action, colour only for status.
- Every action has a shortcut registered in the shared keyboard registry and listed in the command palette.
- Motion explains a change, stays under 200ms for most transitions, is interruptible, and respects reduced motion.
- Use `torph` for any text that changes in place (live step text, counts, renamed titles).
- For demos, empty states, onboarding, README or landing visuals, use the **stageshow** skill (`npx skills add benjitaylor/skills --skill stageshow`). It is mandatory for those.
- Before calling UI done, take a screenshot and compare it against Linear's level of polish: alignment, spacing, contrast in both themes, focus states.
