import type { ColumnSuggestion } from '@shared/process'

/** What the process scan finds in a typical app repo, for the browser demo (which can't read a folder). */
export const DEMO_PROCESS_COLUMNS: ColumnSuggestion[] = [
  {
    name: 'Tests',
    instructions:
      'If the diff adds logic with real branching (a parser, validator, state machine), add unit tests in the package that owns it.\nBreak the code each new test covers and watch it fail before you keep it.\nIf nothing here applies, say so in one line and move on.',
    sources: ['AGENTS.md', '.claude/skills/test-audit/SKILL.md'],
    why: 'Tests ship in the same PR as the logic they cover.',
  },
  {
    name: 'Run and capture',
    instructions:
      'For any change a user can see, copy included, run it on your simulator with `/run-ios` and go through the changed flow.\nSave a screenshot of each changed state and a short video of each changed flow, with a before shot when an existing screen changed.\nIf nothing visible changed, build with `/build-ios` and say that the build ran.',
    sources: ['.claude/skills/run-ios/SKILL.md', '.claude/skills/create-pr/SKILL.md'],
    why: 'UI work nobody has run doesn’t go to review, and the PR needs these captures.',
  },
  {
    name: 'Quality pass',
    instructions:
      'Run `/quality-pass` on the branch, rebasing on the base branch first if it’s behind.\nIt’s done when tests and build are green and the gate receipt verifies.\nIf a finding is escalated, move the task to Needs you instead of fixing it yourself.',
    sources: ['.claude/skills/quality-pass/SKILL.md'],
    why: 'The repo’s review gate, and the receipt `/create-pr` checks for.',
  },
  {
    name: 'Draft PR',
    instructions:
      'Run `/create-pr`: a draft PR against the base branch, with the ticket link first.\nFor a visible change, lead the body with a `## Visual` section of the captures, uploaded with the repo’s media script.\nNever mark it ready. It’s done when the draft PR’s link is on the task.',
    sources: ['.claude/skills/create-pr/SKILL.md', 'AGENTS.md'],
    why: 'Every change reaches review as a draft PR with screenshots, risk and a test plan.',
  },
]
