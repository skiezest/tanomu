import type { DelegateRequest, DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { currentStep } from '@shared/setup'

interface Script {
  say(text: string): void
  activity(text?: string): void
  pause(ms: number): Promise<unknown>
  callTool(call: DelegateToolCall): Promise<DelegateToolResult>
  cancelled(): boolean
}

type Option = { label: string; description: string }

/** What the scripted Delegate "finds" in the preview's stand-in folder. */
const FOLDER_TASKS: Option[] = [
  { label: 'Add an empty state to the Sessions list', description: 'SessionsView.swift has a TODO for it, and a new install opens on a blank screen.' },
  { label: 'Fix the flaky midnight rollover test', description: 'StreakTests.testMidnightRollover was retried in three of the last ten commits.' },
  { label: 'Document how to run the app locally', description: 'The README stops at cloning; nothing says which scheme or simulator to use.' },
]

const describedTasks = (name: string): Option[] => [
  { label: `Write a one-page plan for ${name}`, description: 'Goals, what is in and out, and the first three milestones.' },
  { label: `Research how others have built ${name}`, description: 'Five comparable products, what they do well, and what to borrow.' },
  { label: `List the open questions for ${name}`, description: 'What has to be decided before work starts, with a suggested answer for each.' },
]

const notes = (name: string, folder?: string) =>
  folder
    ? `# ${name}\n\nWhat an agent should know before it starts.\n\n## What it is\n\nAn iOS app for focus sessions, with a home-screen widget.\n\n## Stack\n\n- SwiftUI, Swift 6, iOS 18+\n- Tests in \`FocusTests\`, run with \`xcodebuild test -scheme Focus\`\n\n## Conventions\n\n- One view per file under \`App/Sources\`\n- Strings go through \`Localizable.strings\`\n`
    : `# ${name}\n\nWhat an agent should know before it starts.\n\n## What it is\n\n${name}.\n\n## How we work\n\n- Add conventions here as they come up; agents read this note first.\n`

/**
 * The scripted Delegate's side of getting started, for the browser preview. It makes the same
 * tool calls the real one is prompted to make, so the checklist ticks from the same changes.
 * Returns false when the turn is not about setup, and the ordinary script takes it.
 */
export async function runDemoSetup(request: DelegateRequest, script: Script): Promise<boolean> {
  const setup = request.setup!
  const step = currentStep(setup.steps)
  const text = request.text.trim()
  const { say, activity, pause, callTool } = script
  let project = request.projects.find((p) => p.id === request.projectId) ?? request.projects[0]
  if (!project) return false

  if (step === 'task' && text) {
    activity(`Creating “${text}”`)
    await pause(500)
    const offered = [...FOLDER_TASKS, ...describedTasks(project.name)].find((o) => o.label === text)
    await callTool({ tool: 'create_task', args: { title: text, projectKey: project.key, asked: text, description: offered?.description } })
    say('Filed and started. The card is under **Working** on the board, so you can walk away; I’ll tell you here when it’s ready for you or asks something.')
    return true
  }

  const opened = setup.event === 'project-opened'
  if (!opened && !(text && (step === 'project' || step === 'context'))) return false

  let name = project.name
  if (step === 'project' && !opened) {
    name = projectName(text)
    activity('Naming the project')
    await pause(400)
    await callTool({ tool: 'manage_project', args: { action: 'update', projectKey: project.key, name, key: keyOf(name) } })
    project = { ...project, name, key: keyOf(name) }
  }
  if (script.cancelled()) return true

  if (!project.maps.length) {
    for (const line of project.repoPath ? ['Reading README.md', 'Reading Focus.xcodeproj', 'Looking at the recent commits'] : ['Writing down what you told me']) {
      activity(line)
      await pause(650)
      if (script.cancelled()) return true
    }
    await callTool({ tool: 'manage_map', args: { action: 'create', projectKey: project.key, name: 'Project notes' } })
    await callTool({ tool: 'manage_map', args: { action: 'write_note', projectKey: project.key, name: 'Project notes', notePath: 'index.md', noteContent: notes(name, project.repoPath) } })
  }
  say(
    project.repoPath
      ? `**${name}** is a SwiftUI app with a widget extension and tests under FocusTests. I wrote what an agent should know into a **Project notes** map; agents read it before they start, and you can edit it under Maps.`
      : `Got it. I named the project **${name}** and started a **Project notes** map from what you said; agents read it before they start, and you can edit it under Maps.`,
  )
  await pause(300)
  await callTool({
    tool: 'ask_user',
    args: {
      question: project.repoPath ? 'Three good first tasks, from what I read. Which should I start?' : 'Which of these should I start first?',
      options: project.repoPath ? FOLDER_TASKS : describedTasks(name),
    },
  })
  return true
}

/** "an iOS app for focus sessions" → "Focus sessions": the last few words, without the filler. */
function projectName(text: string): string {
  const words = text
    .replace(/[.!?]+$/, '')
    .split(/\s+/)
    .filter((w) => !/^(i|i’m|i'm|am|we|we’re|are|working|on|building|making|a|an|the|my|our|it’s|its|is|for|app|project)$/i.test(w))
  const name = words.slice(0, 3).join(' ') || text.slice(0, 24)
  return name.charAt(0).toUpperCase() + name.slice(1)
}

const keyOf = (name: string) => name.replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase() || 'PRJ'
