import type { Status } from '@shared/types'

/** Keeps argv well under macOS's limit on repos with thousands of rule files. */
const MAX_LISTED_FILES = 400

/** The read-only scan's prompt: find the steps a change goes through after it's written, as board columns. */
export function buildProcessPrompt(paths: readonly string[], columns: readonly Pick<Status, 'name' | 'instructions'>[]): string {
  const listed = paths.slice(0, MAX_LISTED_FILES)
  const existing = columns.length
    ? columns.map((c) => `- ${c.name}${c.instructions?.trim() ? `: ${c.instructions.trim().replace(/\s+/g, ' ')}` : ''}`).join('\n')
    : '(none)'
  return [
    'You are reading this repository\'s own development process so a kanban board can enforce it. Do not change anything: only read.',
    '',
    'On the board, AI agents work on tasks. A "checkpoint column" is a column with instructions that every task passes through, in board order, after its agent says the work is done and before a person reviews it. The agent must do what the column says before the task can move on.',
    '',
    '## What to do',
    '1. Read the instruction files (AGENTS.md, CLAUDE.md) and the skills that describe how a change is finished: verification, review, quality gates, tests, screenshots or media, opening a pull request, linking tickets. Follow links between them where they matter.',
    '2. Find the steps the process requires of every change (or every change of a common kind, like any change a user can see) after the code is written. Skip setup, release, rare and emergency procedures, and steps a person must do.',
    '3. Turn them into 2 to 5 checkpoint columns, in the order the process runs them. Merge small steps that belong together. Leave out a step that one of the board\'s existing columns already covers.',
    '',
    '## Each column',
    '- name: one to three words, sentence case ("Quality pass", "PR media").',
    '- instructions: what the agent must do and how to tell it is done, as two to five short imperative lines. Name the skill to run the way this repo invokes it (for example `/create-pr`) and the concrete bar from the process, quoting its own rule where it is precise. Write for an agent that will follow it literally.',
    '- sources: the files the step comes from, as paths relative to the repository.',
    '- why: one short sentence a person reads to decide whether to add the column.',
    '',
    '## The board\'s existing columns',
    existing,
    '',
    '## Instruction and skill files found',
    ...listed.map((p) => `- ${p}`),
    paths.length > listed.length ? `(and ${paths.length - listed.length} more)` : '',
    '',
    'Answer with only a JSON object, no prose around it:',
    '{"columns":[{"name":"…","instructions":"…","sources":["…"],"why":"…"}]}',
  ].join('\n')
}
