import type { AgentRunRequest } from '@shared/bridge'
import type { AgentRef, ContextRead, ThreadEntry } from '@shared/types'
import { applyEdits } from '@shared/note-proposal'
import { newId, now } from '@/state/ids'

/**
 * What the demo agent reads and learns, so the browser build shows a task's
 * Context and an agent proposing a note update like real runs do.
 */

/** Where the demo pretends the notes and the code are. */
const NOTES_DIR = '/Users/you/Library/Application Support/Tanomu/context'
const REPO = '/Users/you/Developer/kettle-ios'

/** Linked notes the agent opens first (the entry note and what it links to), then a few source files. */
export function demoReads(request: AgentRunRequest, stage: 'explore' | 'verify'): ContextRead[] {
  const at = now()
  const notes = request.context.flatMap((map) =>
    map.mapId ? map.files.map((file) => ({ mapId: map.mapId!, mapName: map.map, path: file.path })) : [],
  )
  const wanted = stage === 'explore' ? ['index.md', 'architecture.md', 'networking.md'] : ['snapshot-tests.md']
  const picked = notes.filter((note) => wanted.includes(note.path))
  const fromNotes = (picked.length ? picked : notes.slice(0, stage === 'explore' ? 2 : 0)).map((note) => ({
    path: `${NOTES_DIR}/${note.mapName}/${note.path}`,
    note: { mapId: note.mapId, path: note.path },
    at,
  }))
  const code =
    stage === 'explore'
      ? ['Sources/Settings/SettingsView.swift', 'Sources/Settings/SettingsModel.swift', 'Sources/Networking/APIClient.swift', 'Package.swift']
      : ['Tests/SnapshotTests/SettingsSnapshotTests.swift', '.github/workflows/ci.yml']
  return [...fromNotes, ...code.map((path) => ({ path: `${REPO}/${path}`, at }))]
}

/** A proposed update to the linked testing note, or undefined when the task has no such note. */
export function demoProposal(request: AgentRunRequest, agent: AgentRef): ThreadEntry | undefined {
  for (const map of request.context) {
    const note = map.mapId && (map.files.find((f) => f.path === 'snapshot-tests.md') ?? map.files[0])
    if (!map.mapId || !note) continue
    const lastLine = note.content.trimEnd().split('\n').at(-1) ?? ''
    const edits = [
      {
        find: lastLine,
        replace: `${lastLine}\nBoot the simulator before the run (\`xcrun simctl boot\`): a cold boot can time out the first snapshot.\nOffline states need the \`--offline\` launch argument; without it the settings screen hangs on the reachability check.`,
      },
    ]
    const applied = applyEdits(note.content, edits)
    if (!applied.ok) continue
    return {
      kind: 'proposal',
      id: newId(),
      createdAt: now(),
      agent,
      mapId: map.mapId,
      mapName: map.map,
      path: note.path,
      before: note.content,
      after: applied.content,
      edits,
      reason: 'The first snapshot timed out on a cold simulator, and the offline crash only reproduces with the --offline launch argument. Worth knowing for the next run.',
      state: 'pending',
    }
  }
  return undefined
}
