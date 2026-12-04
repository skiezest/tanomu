import { parseSnippet, type Snippet } from '@shared/snippets'

/**
 * The snippets the browser build's simulated agents show, so the flow can be
 * tried without Claude Code. They go through the same parser as a real agent's.
 */

/** A task titled like this gets the disk clean-up snippet. */
export const cleansUp = (title: string) => /\b(disk|clean[\s-]?up|free up)\b/i.test(title)

/** The user's answer to it, as their message starts. */
export const CLEANUP_ANSWERED = /^\*\*(Clean up|Not now)\*\*/

const FOLDERS = [
  { label: 'Xcode DerivedData', id: '~/Library/Developer/Xcode/DerivedData', meta: '12.4 GB', gb: 12.4, checked: true },
  { label: 'Old iOS simulators', id: '~/Library/Developer/CoreSimulator/Devices', detail: '6 unavailable runtimes', meta: '6.1 GB', gb: 6.1 },
  { label: 'npm cache', id: '~/.npm/_cacache', meta: '2.9 GB', gb: 2.9, checked: true },
  { label: 'Merged Tanomu worktrees', id: '~/.scop/worktrees (4 merged)', meta: '1.3 GB', gb: 1.3 },
]

function parsed(input: unknown): Snippet {
  const result = parseSnippet(input)
  if (!result.ok) throw new Error(`Demo snippet: ${result.problem}`)
  return result.value
}

export function cleanupSnippet(): Snippet {
  return parsed({
    title: 'Free up disk space',
    blocks: [
      { type: 'stats', items: [{ label: 'Free now', value: '18 GB', detail: 'of 494 GB' }, { label: 'Can free', value: '22.7 GB' }, { label: 'Folders', value: FOLDERS.length }] },
      { type: 'checklist', title: 'Folders to delete', items: FOLDERS.map(({ gb: _gb, ...folder }) => ({ ...folder, detail: folder.detail ?? folder.id })) },
      { type: 'callout', tone: 'warning', markdown: 'Deleting can’t be undone. Xcode rebuilds DerivedData on the next build.' },
    ],
    actions: [{ label: 'Clean up', style: 'danger' }, { label: 'Not now' }],
  })
}

/** What the agent says once it deleted what the answer lists. */
export function cleanupDone(answer: string): string {
  if (answer.startsWith('**Not now**')) return 'Okay, I left everything in place.'
  const picked = FOLDERS.filter((f) => answer.includes(f.label))
  const freed = picked.reduce((sum, f) => sum + f.gb, 0)
  if (!picked.length) return 'Nothing was ticked, so I left everything in place.'
  return `Done: deleted ${picked.map((f) => f.label).join(', ')}. That freed ${freed.toFixed(1)} GB.`
}

/** The Delegate's own snippet: a few ways to set up a project, as cards that answer on click. */
export function setupChoiceSnippet(project = 'this project'): Snippet {
  return parsed({
    title: `How should agents work in ${project}?`,
    blocks: [
      {
        type: 'options',
        items: [
          { label: 'Worktree per task', description: 'Each agent gets its own branch and folder. Safe to run many at once.', meta: 'Recommended' },
          { label: 'Shared checkout', description: 'Agents work in the project folder itself. One at a time.' },
          { label: 'Ask each time', description: 'Pick when you create the task.' },
        ],
      },
    ],
  })
}

/** A snippet that only shows something: this week's runs, as a table and bars. */
export function weekSnippet(): Snippet {
  return parsed({
    title: 'This week',
    blocks: [
      { type: 'stats', items: [{ label: 'Tasks done', value: 14 }, { label: 'Waiting on you', value: 2 }, { label: 'Agent time', value: '6h 40m' }] },
      { type: 'bars', title: 'Tasks done per project', items: [{ label: 'iOS app', value: 8 }, { label: 'Website', value: 4 }, { label: 'Backend', value: 2 }] },
    ],
  })
}
