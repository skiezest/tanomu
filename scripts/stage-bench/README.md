# Stage bench

Measures how efficiently an agent drives the Stage's browser (SCP-70). A
scripted agent runs one representative drive through the browser build:
onboarding, a sample project, a new task with a title and a description,
Create, then a screenshot for evidence. It drives a headless Electron page over
CDP, the way the Stage does, and records each tool call: how long it took and
how much text (and how many image pixels) it sent back to the model. The time
the model takes between calls is a fixed `TURN_MS` (2 s by default).

- `before.ts`: the drive against the original tools (copied in `original/`),
  which answered an action with only the point they clicked. The agent reads
  the page before each click and checks after each step.
- `bench.ts`: the drive against the current tools (`src/main/stage`).
  `VARIANT=steps` makes one call per action and reads only when a name it needs
  hasn't shown up in an answer yet. `VARIANT=batch` puts the clicks and typing
  in one `scop_browser_act`.
- `report.mjs`: turns the runs into a markdown table of medians. It estimates
  tokens as characters ÷ 4 plus pixels ÷ 750 for images.

## Run it

Start the browser build on port 5871 (`npm run web -- --port 5871`), then:

```sh
run() { # run <before|bench> <variant> <n>
  npx rolldown scripts/stage-bench/$1.ts -d out/bench --platform node --format esm --external electron >/dev/null &&
  VARIANT=$2 OUT=out/bench/$2-$3.json npx electron out/bench/$1.js --user-data-dir="$(mktemp -d)"
}
for n in 1 2 3; do run before before $n; run bench steps $n; run bench batch $n; done
node scripts/stage-bench/report.mjs out/bench
```

Each run uses a fresh data folder and browser partition, so onboarding starts
over every time. `DEBUG=1` prints every answer the agent gets back, and
`SHOT=path.png` saves the final page.
