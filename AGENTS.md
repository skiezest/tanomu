# Tanomu: notes for agents

Tanomu (called Scop until SCP-83) is an Electron app for macOS. The repository and internal names still say scop: the `scop` MCP server and its `scop_*` tools, `~/.scop/worktrees`, the `scop/` branch prefix, `SCOP_*` variables, the `SCP` key and the skill names. Leave those as they are. Read [ARCHITECTURE.md](ARCHITECTURE.md) for the layout and its rules, and use the skills in `.claude/skills` (`scop-design` for any UI, `scop-knowledge` when Alex describes how Tanomu should work).

## You may be running inside Tanomu

Tanomu often develops itself: a Tanomu task's agent works on this repository while the installed Tanomu (`/Applications/Tanomu.app`) runs that agent. So:

- Never quit, replace or relaunch the installed Tanomu yourself, and never touch its data (`~/Library/Application Support/Tanomu`). Installing is its own step, done only by the install script and only when the user asks for it (below).
- Don't open a Tanomu window on the user's screen to check your work. Check it in the browser build (`npm run web`, which runs a simulated agent), in tests, or by reading the code. If you truly need Electron, start it with a throwaway data folder, `npx electron-vite preview -- --user-data-dir="$(mktemp -d)"`, keep it brief and close it yourself.
- A development build already keeps its data in `~/Library/Application Support/Tanomu Dev`, apart from the installed app (`src/main/data-dir.ts`). Keep it that way.

## It is a Mac app

Tanomu should behave the way a Mac user expects without being told. When you add a command, give it a place in the menu bar (`src/main/native/menu.ts`; the items are the commands in `src/renderer/src/app/commands.ts`). When you add a surface, check it against [knowledge/design/native-mac.md](knowledge/design/native-mac.md): right-click, full screen, reduced motion and transparency, VoiceOver labels, what happens with the window closed.

## Make it easy for the user

Never send the user to the terminal for a step you or Tanomu can do or open for them. If something needs signing in, open the sign-in page (for example `claude auth login --claudeai` or `gh auth login --web`) or the settings page that fixes it, instead of telling them to run a command. In Tanomu's own UI, an error that needs the user gets a button that does the fix, not a command to copy. When a step truly needs the user, propose doing it ("Want me to …?", one click or one "yes") instead of asking them to do it. See [knowledge/vision.md](knowledge/vision.md).

## Don't forget stageshow

Alex: "when working on anything please don't forget about stageshow". On every task, check whether stageshow applies. Use the stageshow skill (`npx skills add benjitaylor/skills --skill stageshow`) for any demo, empty state, onboarding or feature visual. When your change alters something the onboarding demo shows (`src/renderer/src/features/welcome/`, built on the stageshow kit), update the demo to match. See [knowledge/design/crafted-tools.md](knowledge/design/crafted-tools.md).

## Worktrees

Work in your own git worktree and branch, never on `main`. A fresh worktree has no `node_modules`. Tanomu links it for you when the project's **Worktree setup** (Settings → General) is `ln -s "$SCOP_REPO/node_modules" node_modules`; your prompt says whether that ran. If it's still missing and `package-lock.json` matches the main checkout's, link it yourself instead of installing:

```sh
[ -e node_modules ] || ln -s "$(git rev-parse --path-format=absolute --git-common-dir)/../node_modules" node_modules
```

Run `npm install` only when your branch changes dependencies, and say so in your report.

## Checks

- `npm run typecheck` and `npm test` before you report. New logic gets a test next to it (`*.test.ts`), added to the list in `package.json`'s `test` script.
- UI changes: run `npm run web` and screenshot the screen you changed, in light and dark.

## Finishing

Tanomu is a proof of concept, so there are no pull requests and no review from Alex. Commit on your branch, update it from `main`, and once typecheck and tests pass, merge it into `main` yourself and report what merged. Don't install: whoever installs runs

```sh
node scripts/install-tanomu.mjs
```

which typechecks, tests, builds, waits until no agent is mid-run, swaps `/Applications/Tanomu.app` (keeping the previous build next to it) and relaunches. Agents that were running resume after the restart.

### Publishing a release to users

Installs from source are for this Mac. To ship a version to everyone who downloaded Tanomu, `npm run release -- patch` from a checkout of `main`, only when the user asks; [RELEASING.md](RELEASING.md) has the routine.

### The public repo

The source is public at [github.com/skiezest/tanomu](https://github.com/skiezest/tanomu) under the PolyForm Noncommercial License 1.0.0 (`LICENSE.md`): source-available, no commercial use. It is not this repo: it has its own short history of snapshots (restarted on 2026-12-04, when the FSL-1.1-MIT snapshots were removed), without `knowledge/`, authored with the GitHub noreply address. The full history stays here. To publish the current `main`, only when the user asks: `npm run publish:public -- --push` (without `--push` it builds and checks the snapshot only). It stops if any file holds signing material, tokens, personal emails or internal company details (`scripts/publish-public-lib.mjs`), so keep those out of the repo: placeholders like `Example Corp (ABCDE12345)` and `acme` in tests.

### Installing from a Tanomu task

When the user asks a task's agent to install (for example a task "Install the latest main"), that agent is running inside the Tanomu it replaces. Run the same command from a checkout of `main`, never from an unmerged branch:

```sh
node scripts/install-tanomu.mjs
```

The script notices it runs inside Tanomu: it builds and checks as usual, then hands the swap to a helper process of its own and returns. Post your update on the task straight away (what is being installed, that Tanomu restarts in about twenty seconds once other agents are idle), because the helper then quits Tanomu, which stops you too; Tanomu resumes you after the restart. Add `--now` only when the user says not to wait for the other agents. The helper's progress is in `~/Library/Logs/Tanomu/install.log`; if the new build does not open, `/Applications/Tanomu (previous).app` is the build that was running. The first install after the rename replaces `/Applications/Scop.app`: it keeps it as `Scop (previous).app`, and Tanomu moves Scop's data folder to its own on first launch (`src/main/data-move.ts`), leaving a link at the old path.

Without a task, the user can install from Tanomu itself: Settings › About › Install from source (⌘⇧U) runs the same script with `--by-app`, for the checkout the running Tanomu was built from (each build records it in `Contents/Resources/build-source.json`), and shows the steps. A task that merges into that checkout's branch offers the same button in a toast.
