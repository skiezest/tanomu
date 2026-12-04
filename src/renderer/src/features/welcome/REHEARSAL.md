# Rehearsal: WelcomeDemo

Gold: `dark-hero`. Kept: a window inset top-left on near-black and bled off the right and bottom, depth from surface steps instead of shadow, one lit color per state. Borrowed from the `linear` study: status circles and priority bars as content marks. Borrowed from the `controls` specimen: `Slot`, so the columns open and close as the card crosses them. Changed: the content is Scop's board (Todo, In Progress, In Review, a filler Done column cut by the right edge), the TaskCard anatomy, and a thread card over the foot of Todo.

Beats: 1. you click + on Todo and type "Onboarding screen for the iOS app". 2. The agent glyph lands on the card, and the card glides to In Progress with a live line ("Reading the codebase"). 3. The Activity card rises in with "UI subagent" and a spinner, and the live line rolls to "Spawned UI subagent". 4. A simulator screenshot drops into the thread and the subagent ticks done ("Captured the simulator"). 5. The card glides to In Review and the line rolls to "Ready for review" with a violet dot. The payoff holds 2.2s. Then the thread and the card leave, last first, and the next task is written. Loop is about 14.3s.

Poster: the payoff frame (the card in In Review with the thread and screenshot). Reduced motion shows it.

Captured:
- Width 720 (1:1) in the stageshow playground (system font).
- Width 720 in a harness that mounts `WelcomeDialog` with the app's `base.css` and tokens (Inter).
- Dark only, because the demo is always dark.
- `--states`, the reduced-motion poster, and stills.

Gate:
- Playground loop: `rehearsal passed`.
- App harness loop: `rehearsal passed`.
- `--states --gate`: `rehearsal passed`.

Film:
- Fixed `framing: rest target cut by the crop` by moving the rest target up.
- Fixed `uneven inset` on the live line. The words now sit in an inline row, and the dot sits in the chip column.
- Fixed `framing: satellite 36px where the gutter is 24`. The thread's left edge is now on the window edge at 24, and its right edge is on the Todo column line.
- Fixed `touching` and `near aligned`. The tag gap is now 6px, and the live words start on the tag's edge.
- Fixed `layout: card past window` by making the window taller.
- Fixed `lands on a transform` (thread, shot) with `will-change: transform`.
- Fixed `jump: scw-caret`, which is typing, by marking it `data-typing`.
- Still open: a `settle snap` candidate (5px on `.scw-live__row` / `.ss-roll`). It is not a gate line. A probe that logged the row's box every frame showed no hop after the glides, because the un-tilt now overlaps the last 330ms of each glide. The 5px is probably the Roll's own width settle as the words change. It needs a slowed look (`--slow 4`).
- Every film run reported sampling gaps of about 27–100ms in this headless container, so coverage is "inconclusive" even where the gate passed.

Review: no separate fresh-eye reviewer was available in this session. Self-review against verify.md:
- The eye lands on the SCP-7 card in In Review first, then on the screenshot.
- Real words sit only on the focal ticket, its thread, the crumbs and the column names.
- Every other card is placeholder.
- In the opening frame, Todo's foot holds a filler card, so no column has a void.

Assumptions:
- The column names, crumbs and counts stay as real words, because the story is the card crossing those columns.
- The live dot is green while the agent works, as in the app's AgentPulse. It turns violet in review.
- The screenshot is a drawn stand-in for an iOS onboarding screen.

Unresolved: the settle-snap candidate above.

Not checked:
- No `compact` design. This ships only inside a macOS dialog of 720px or more, and below that the Stage scales down.
- The 390 width was not filmed.
- Light app theme. The demo stays dark inside a light dialog.
- Pause, offscreen or hidden-tab behavior inside the real Electron window.
- Real rAF pacing on a Mac.
