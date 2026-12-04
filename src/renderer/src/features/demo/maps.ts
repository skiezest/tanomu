import type { MapFile } from '@shared/types'

/**
 * The demo's mind maps. The skills map mirrors what a scanned codebase looks like
 * (CLAUDE.md, AGENTS.md files and .claude/skills/<name>/SKILL.md), and its skills
 * name each other so the graph shows a dense, believable web. Everything here is
 * about Kettle, a fictional recipe and meal-planning app.
 */

const skill = (name: string, description: string, body: string): MapFile => ({
  path: `.claude/skills/${name}/SKILL.md`,
  content: `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${body.trim()}\n`,
})

export function kettleSkillsFiles(): MapFile[] {
  return [
    {
      path: 'CLAUDE.md',
      content: `# Kettle for iOS\n\nRecipes, meal plans and groceries, with timers on the Lock Screen and the Watch.\n\nRead [[AGENTS.md]] first. Every change is built with build-ios and checked with run-simulator before it goes to review.\n\n- UI work: swiftui-style and design-tokens\n- Shipping: release-testflight, write-release-notes\n- When something crashes: crash-triage\n`,
    },
    {
      path: 'AGENTS.md',
      content: `# Working in this repo\n\n- Swift 6, SwiftUI, iOS 18+. Feature code lives in \`App/Features/<Feature>\`.\n- Never commit to \`main\`; work on \`kettle/<task>\` branches.\n- Build with build-ios. Tests with snapshot-tests.\n- New strings go through localization; nothing ships in English only.\n- Sync code is owned by cloudkit-sync; read it before touching \`SyncEngine\`.\n- Before review: review-pr, and attach screenshots from run-simulator.\n`,
    },
    {
      path: 'App/Features/Timers/AGENTS.md',
      content: `# Timers\n\nMulti-step cook timers. The Lock Screen and Dynamic Island views are in live-activities; the Watch app mirrors them.\n\nTimers must survive the app being killed: state lives in the App Group, never in memory. Add haptics on completion.\n`,
    },
    {
      path: 'App/Features/Import/AGENTS.md',
      content: `# Recipe import\n\nThe share extension hands a URL to the recipe-parser. Keep the extension under 40 MB: no image decoding in-process.\n\nFixtures for every new site go in \`Tests/ImportFixtures\`.\n`,
    },
    skill('build-ios', 'Build Kettle for the iOS Simulator with xcodebuild and report errors plainly.', `
Run \`xcodebuild -scheme Kettle -destination 'platform=iOS Simulator,name=iPhone 17 Pro' build\`.

Read the first error, not the last. After a green build, hand over to run-simulator. If a package resolve fails, clear DerivedData for this workspace only.`),
    skill('run-simulator', 'Install and drive Kettle on a simulator, then attach screenshots to the task.', `
Boot the simulator from build-ios, install, launch with \`-UITestSeed demo\` so the library has recipes.

Take a screenshot of every state you changed, in light and dark. Screens with text: also check German (see localization).`),
    skill('snapshot-tests', 'Record and verify snapshot tests for SwiftUI views.', `
Snapshots live next to the feature. Re-record only when the change is intended, and say so in the PR.

Uses the tokens from design-tokens, so a token change re-records many snapshots: run them all, not one.`),
    skill('swiftui-style', 'How Kettle writes SwiftUI: small views, observable models, previews for every state.', `
- One view per file, under 200 lines.
- State lives in \`@Observable\` models, never in views.
- Spacing, colour and type come from design-tokens.
- Every view has previews for empty, loading, full and error; snapshot-tests records them.
- Motion: springs from design-tokens, haptics from haptics.`),
    skill('design-tokens', 'The Kettle design system: colour, type, spacing and motion tokens.', `
Tokens are generated from \`Design/tokens.json\`. Never hard-code a colour or a number of points.

Paprika is the accent; use it once per screen. Dark mode is designed, not inverted. See also [[accessibility-check]].`),
    skill('localization', 'Add and translate strings; Kettle ships in English, German, Spanish and French.', `
Add keys to \`Localizable.xcstrings\` with a comment for translators. Quantities and units go through \`MeasurementFormatter\`, never string concatenation.

After translating, check the longest language (German) with run-simulator.`),
    skill('release-testflight', 'Cut a build and upload it to TestFlight with fastlane.', `
1. Green build-ios and snapshot-tests on \`main\`.
2. Bump the build number.
3. \`bundle exec fastlane beta\`. This uploads to App Store Connect, so ask first.
4. Post the notes from write-release-notes.`),
    skill('write-release-notes', 'Turn merged work into App Store release notes in Kettle’s voice.', `
Short, warm, specific. Lead with what people can cook or do now. No version numbers in the text. Bugs: "Fixed" plus what was broken, once.

Pairs with release-testflight.`),
    skill('cloudkit-sync', 'How recipes, plans and grocery lists sync through CloudKit, and how to change it safely.', `
The \`SyncEngine\` owns every write to CloudKit. Shared grocery lists use \`CKShare\`; conflicts merge by item, last writer wins per field.

Schema changes need a migration and a test with two simulators (run-simulator). Sync bugs: start with crash-triage logs.`),
    skill('recipe-parser', 'Parse recipes from web pages: JSON-LD first, then microdata, then the page text.', `
Prefer \`schema.org/Recipe\` JSON-LD, including \`HowToSection\`. Ingredient lines go through the quantity parser, which handles fractions (½, 1 ½) and ranges.

Every fix adds a fixture; snapshot-tests covers the share sheet UI.`),
    skill('live-activities', 'Lock Screen and Dynamic Island timers with ActivityKit.', `
One Live Activity per cooking session, not per timer: several timers show as rows. Updates come from the app, never pushed.

Check every size with run-simulator. Uses design-tokens for colour; haptics fire from the app on completion.`),
    skill('widgets', 'Home Screen and Lock Screen widgets with WidgetKit.', `
Widgets read from the App Group snapshot written by the app; they never hit CloudKit (cloudkit-sync). Small, medium and accessory sizes.

Previews for every family, recorded by snapshot-tests.`),
    skill('accessibility-check', 'Check VoiceOver labels, contrast and hit targets before review.', `
Every control has a label. Contrast passes for both themes in design-tokens. Timers announce the remaining time once a minute, not every second.`),
    skill('review-pr', 'Prepare a change for review: description, screenshots, risks.', `
Write what changed and why, attach the screenshots from run-simulator, list risks first. Link the release in write-release-notes if it is user facing.`),
    skill('performance-profiling', 'Profile launch time, scrolling and search with Instruments.', `
Cold launch budget: 400 ms on iPhone 12. Search must answer in under 50 ms on a 5,000 recipe library.

Record a trace before and after; put the numbers in the PR (review-pr).`),
    skill('crash-triage', 'Read crash reports and logs, reproduce, then fix.', `
Symbolicate first. Reproduce on run-simulator with the same launch arguments. Timer crashes are usually background-task expiry: see live-activities.`),
    skill('app-store-screenshots', 'Produce App Store screenshots for every device size.', `
Seeded library, German and English. Frames come from the marketing template; text uses design-tokens type.`),
    skill('haptics', 'Haptic feedback rules: when Kettle taps and when it stays quiet.', `
Success on timer completion and on checking off the last grocery item. Never on scroll. Respect Reduce Motion. Patterns live with design-tokens.`),
  ]
}

export function productBrainFiles(): MapFile[] {
  return [
    {
      path: 'index.md',
      content: `# Product brain\n\nWhat Kettle is and how we decide. Start with [[vision]], then [[personas]].\n\n- What we are building now: [[roadmap-q4]]\n- How it should feel: [[design-principles]], [[tone-of-voice]]\n- Money: [[pricing]]\n- How it works: [[recipe-data-model]], [[sync-architecture]]\n- Shipping: [[release-process]]\n`,
    },
    {
      path: 'vision.md',
      content: `# Vision\n\nCooking at home should feel like the easy option on a Tuesday. Kettle keeps your recipes, plans the week and walks you through the cooking, hands free.\n\nWho for: [[personas]]. How we measure it: [[metrics]].\n`,
    },
    {
      path: 'personas.md',
      content: `# Personas\n\n- **Weeknight planner**: cooks 4 nights a week, plans on Sunday. Lives in the [[roadmap-q4]] planner work.\n- **Recipe collector**: saves from the web, cooks a few. Import is everything to them ([[recipe-data-model]]).\n- **Shared household**: two people, one grocery list ([[sync-architecture]]).\n`,
    },
    {
      path: 'roadmap-q4.md',
      content: `# Roadmap, Q4\n\n1. Weekly meal planner (see [[design-principles]])\n2. Live Activity timers\n3. Import from any website\n4. Shared grocery lists on CloudKit ([[sync-architecture]])\n5. Kettle Plus trial ([[pricing]])\n\nSuccess is in [[metrics]].\n`,
    },
    {
      path: 'design-principles.md',
      content: `# Design principles\n\n1. Hands are messy: big targets, voice where it helps.\n2. One accent per screen.\n3. Show the next step, not the whole recipe.\n4. Calm by default; motion only to explain.\n\nWords follow [[tone-of-voice]].\n`,
    },
    {
      path: 'tone-of-voice.md',
      content: `# Tone of voice\n\nA friend who cooks well. Warm, short, specific. "Simmer until tender" beats "Proceed to the next step".\n\nNo exclamation marks in errors. See [[design-principles]].\n`,
    },
    {
      path: 'pricing.md',
      content: `# Pricing\n\nKettle is free for 50 recipes. **Kettle Plus** ($4.99/month, $34.99/year) unlocks unlimited recipes, the planner and shared lists.\n\nTrial experiment running; results feed [[metrics]].\n`,
    },
    {
      path: 'metrics.md',
      content: `# Metrics\n\n- Weekly cooks: recipes started in cooking mode per active user\n- Plan completion: planned dinners actually cooked\n- Import success rate (target 95%, see [[recipe-data-model]])\n- Plus conversion from trial ([[pricing]])\n`,
    },
    {
      path: 'recipe-data-model.md',
      content: `# Recipe data model\n\nA recipe is ingredients (quantity, unit, item, note), steps (text, optional timer) and sections. Units convert between metric and US customary at display time only.\n\nSynced as described in [[sync-architecture]].\n`,
    },
    {
      path: 'sync-architecture.md',
      content: `# Sync architecture\n\nCloudKit private database for recipes and plans; shared zones for grocery lists. One SyncEngine, offline first, merges per item.\n\nShips through [[release-process]] with a two-device test.\n`,
    },
    {
      path: 'release-process.md',
      content: `# Release process\n\nEvery second Thursday. TestFlight on Monday, phased rollout over 7 days. Notes in [[tone-of-voice]].\n`,
    },
    {
      path: 'competitors.md',
      content: `# Competitors\n\nWhere others stop: import breaks on half the web, planners feel like spreadsheets. Our answer is in [[roadmap-q4]] and [[design-principles]].\n`,
    },
  ]
}

export function webPlaybookFiles(): MapFile[] {
  return [
    { path: 'index.md', content: `# Web playbook\n\nThe marketing site and the import API.\n\n- [[site-structure]]\n- [[import-api]]\n- [[deploys]]\n` },
    { path: 'site-structure.md', content: `# Site structure\n\nAstro, static, one page per feature. Screenshots come from the app's App Store set. Deployed as in [[deploys]].\n` },
    { path: 'import-api.md', content: `# Import API\n\nA small service that fetches a page and returns the recipe as JSON for the share extension. Rate limited per device. See [[deploys]].\n` },
    { path: 'deploys.md', content: `# Deploys\n\nPreview on every branch, production from \`main\`. Back to [[index]].\n` },
  ]
}
