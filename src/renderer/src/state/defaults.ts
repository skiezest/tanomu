import type { MapFile, Project, Settings, Status, Task, Workspace } from '@shared/types'
import type { ReviewBrief } from '@shared/review-brief'
import { fileKey, type Eval } from '@shared/evals'
import { newId, now } from './ids'

export const defaultSettings: Settings = {
  theme: 'dark',
  keybindings: {},
  permissionMode: 'auto',
}

/**
 * The default board: columns by whose move it is. Inbox and the two columns you
 * act on (Needs you, Review) are yours; Working is the agents'. Canceled is hidden
 * unless the view asks for it.
 */
export const DEFAULT_STATUSES: readonly Omit<Status, 'id'>[] = [
  { name: 'Inbox', category: 'backlog', color: 'gray' },
  { name: 'Working', category: 'active', color: 'yellow' },
  { name: 'Needs you', category: 'input', color: 'orange' },
  { name: 'Review', category: 'review', color: 'mono' },
  { name: 'Done', category: 'done', color: 'green' },
  { name: 'Canceled', category: 'canceled', color: 'gray' },
]

export function defaultStatuses(): Status[] {
  return DEFAULT_STATUSES.map((status) => ({ ...status, id: newId() }))
}

export function createProject(name: string, key: string, color: Project['color'] = 'mono'): Project {
  return {
    id: newId(),
    key: key.toUpperCase(),
    name,
    color,
    statuses: defaultStatuses(),
    labels: [
      { id: newId(), name: 'Feature', color: 'mono' },
      { id: newId(), name: 'Bug', color: 'red' },
      { id: newId(), name: 'Design', color: 'pink' },
      { id: newId(), name: 'iOS', color: 'gray' },
    ],
    maps: [],
    taskCounter: 0,
    createdAt: now(),
  }
}

export function createTask(project: Project, fields: Partial<Task> = {}): Task {
  const inbox = startingStatus(project)
  const at = now()
  return {
    id: newId(),
    projectId: project.id,
    number: project.taskCounter + 1,
    title: '',
    description: '',
    statusId: inbox.id,
    priority: 0,
    labelIds: [],
    kind: 'code',
    attachments: [],
    mapIds: [],
    workspace: {},
    agent: { state: 'idle' },
    thread: [],
    rank: Date.now(),
    createdAt: at,
    updatedAt: at,
    ...fields,
  }
}

/** Where a new task lands before anyone starts it: the Inbox, or Todo on boards that still have one. */
export const startingStatus = (project: Project): Status =>
  project.statuses.find((s) => s.category === 'backlog') ?? project.statuses.find((s) => s.category === 'todo') ?? project.statuses[0]

const FIRST_PROJECT = { name: 'My work', key: 'WRK' }

/** What the desktop app starts with: one empty project to make your own, nothing else. */
export function emptyWorkspace(): Workspace {
  return {
    version: 1,
    projects: [createProject(FIRST_PROJECT.name, FIRST_PROJECT.key)],
    tasks: [],
    devices: [thisMac()],
    mapFiles: {},
    delegate: [],
    delegateHistory: [],
    settings: defaultSettings,
  }
}

/** Whether the first project still has the name it was created with (the guide asks you to rename it). */
export const isFirstProjectUnnamed = (project: Project) => project.name === FIRST_PROJECT.name

const thisMac = () => ({ id: newId(), name: 'This Mac', kind: 'mac' as const, isLocal: true, status: 'online' as const })

/**
 * Whether a saved workspace is still exactly the sample one: earlier builds started
 * with it, and nobody has added a project, task, run or Delegate message since.
 */
export function isUntouchedSample(workspace: Workspace): boolean {
  const titles = new Set(SAMPLE_TASKS.map(([title]) => title))
  return (
    workspace.projects.length === 1 &&
    workspace.projects[0].key === SAMPLE_PROJECT.key &&
    workspace.delegate.length === 0 &&
    !workspace.delegateHistory?.length &&
    workspace.tasks.every((t) => titles.has(t.title) && t.thread.length === 0 && t.agent.state === 'idle')
  )
}

const SAMPLE_PROJECT = { name: 'Tanomu', key: 'SCP' }
/** The name earlier builds gave the sample project, before the rename. */
const LEGACY_SAMPLE_NAME = 'Scop'
/** Title, status category, priority, labels, kind. Nothing starts in Working: that column is for cards an agent is on. */
const SAMPLE_TASKS: [string, string, number, string[], Task['kind']][] = [
  ['Onboarding screen for the iOS app', 'backlog', 2, ['iOS', 'Design'], 'ios'],
  ['Fix crash when opening settings offline', 'backlog', 1, ['Bug', 'iOS'], 'ios'],
  ['Add widget for daily focus stats', 'backlog', 3, ['Feature', 'iOS'], 'ios'],
  ['Write release notes for 2.4', 'backlog', 4, [], 'research'],
  ['Migrate networking layer to async/await', 'backlog', 2, ['iOS'], 'code'],
  ['Paywall copy experiment', 'review', 3, ['Design'], 'research'],
  ['Set up CI for UI snapshot tests', 'done', 3, ['Feature'], 'code'],
]

/** Whether this is the sample project (added to look around in), by the name and key it is created with. */
export const isSampleProject = (project: Project) => (project.name === SAMPLE_PROJECT.name || project.name === LEGACY_SAMPLE_NAME) && project.key === SAMPLE_PROJECT.key

/** A sample project with tasks and a linked map: the browser preview starts here, and the app can add it on request. */
export function sampleProject(): Pick<Workspace, 'projects' | 'tasks' | 'mapFiles'> {
  const project = createProject(SAMPLE_PROJECT.name, SAMPLE_PROJECT.key)
  const map = { id: newId(), name: 'iOS playbook', kind: 'notes' as const, createdAt: now() }
  project.maps.push(map)
  const status = (category: string) => project.statuses.find((s) => s.category === category)!.id
  const label = (name: string) => project.labels.find((l) => l.name === name)!.id

  const tasks = SAMPLE_TASKS.map(([title, category, priority, labels, kind], i) => {
    project.taskCounter += 1
    return createTask(project, {
      number: project.taskCounter,
      title,
      statusId: status(category),
      priority: priority as Task['priority'],
      labelIds: labels.map(label),
      kind,
      mapIds: kind === 'ios' ? [map.id] : [],
      rank: (i + 1) * 1000,
    })
  })
  const inReview = tasks.find((t) => t.statusId === status('review'))
  if (inReview) inReview.review = { comments: [], counter: 0, brief: sampleBrief() }
  project.evals = [sampleEval(map.id)]
  return { projects: [project], tasks, mapFiles: { [map.id]: seedMapFiles() } }
}

/**
 * The sample eval: does the playbook's release checklist make release notes better? A leaves that one note out, B has
 * the whole map; one test leans on the checklist and one doesn't. The browser preview answers both (bridge/demoEvals.ts).
 */
function sampleEval(mapId: string): Eval {
  return {
    id: newId(),
    name: 'Release notes',
    setups: [
      { name: 'Without the checklist', maps: [mapId], without: [fileKey(mapId, 'release-checklist.md')] },
      { name: 'With the checklist', maps: [mapId], without: [] },
    ],
    tests: [
      {
        id: newId(),
        prompt: 'Write the release notes for Focus 2.4: the daily focus widget, the fix for the crash when Settings opens offline, and the new onboarding.',
        criteria: ['Opens with a one-line summary of the release', 'Gives each change its own bullet', 'Says CI and the snapshot tests passed', 'Names the TestFlight build'],
      },
      {
        id: newId(),
        prompt: 'How should I check a SwiftUI view change before I merge it?',
        criteria: ['Asks for a preview of every state', 'Gives the command that runs the snapshot tests', 'Says to attach the simulator screenshot to the task'],
      },
    ],
    repeats: 1,
    runs: [],
    createdAt: now(),
  }
}

/** The review brief the sample task's agent "wrote", so the preview shows one (the diff is bridge/demoReview.ts). */
function sampleBrief(): ReviewBrief {
  return {
    by: 'agent',
    createdAt: now(),
    headline: 'Three paywall variants, picked once per install',
    summary:
      'The paywall now reads its headline, subheadline and button from a PaywallCopy variant (control, outcome or trial), so the experiment can run without another release. PlanRow became PlanCard with a "Save 40%" badge on the yearly plan, and purchases are tracked.',
    blocks: [
      {
        type: 'stats',
        items: [
          { label: 'Variants', value: '3', detail: 'control, outcome, trial' },
          { label: 'Tests', value: '4 pass', detail: 'PaywallCopyTests' },
          { label: 'Screens checked', value: '3', detail: 'iPhone 17, light' },
          { label: 'New strings', value: '5', detail: 'English only' },
        ],
      },
      {
        type: 'risks',
        title: 'Look at these first',
        items: [
          { level: 'high', title: 'A failed purchase is silent', detail: 'purchase() uses try?, so a declined card shows nothing and still logs purchaseTapped. This was already true before the change, but the new tracking makes it look like a conversion.', path: 'App/Sources/Paywall/PaywallViewModel.swift', line: 16 },
          { level: 'high', title: 'The trial price is hard-coded', detail: '"Then $29.99/year" is a literal, not the StoreKit price, so it is wrong in every other currency.', path: 'App/Sources/Paywall/PaywallCopy.swift', line: 19 },
          { level: 'medium', title: 'New strings are not translated', detail: 'Five keys were added to the English catalog only.', path: 'App/Resources/en.lproj/Localizable.strings', line: 5 },
          { level: 'low', title: 'Yearly is preselected', detail: 'Unchanged behaviour, now more visible with the badge.', path: 'App/Sources/Paywall/PaywallViewModel.swift', line: 11 },
        ],
      },
      {
        type: 'checklist',
        title: 'Review in this order',
        items: [
          { text: 'Decide whether the trial price should come from StoreKit before this ships', path: 'App/Sources/Paywall/PaywallCopy.swift', line: 19 },
          { text: 'Check the copy for each variant in the table below', path: 'App/Sources/Paywall/PaywallCopy.swift', line: 13 },
          { text: 'Skim the view: only the text sources and the hero image changed', path: 'App/Sources/Paywall/PaywallView.swift' },
          { text: 'The rename PlanRow → PlanCard is mechanical', path: 'App/Sources/Paywall/PlanCard.swift' },
        ],
      },
      {
        type: 'table',
        title: 'The three variants',
        columns: ['Variant', 'Headline', 'Subheadline', 'Button'],
        rows: [
          ['control', 'Go Pro', 'Unlock every feature.', 'Continue'],
          ['outcome', 'Build habits that stick', 'People on Pro keep a streak 2× longer.', 'Start my streak'],
          ['trial', 'Try Pro free for 7 days', 'Then $29.99/year. Cancel anytime.', 'Start free trial'],
        ],
      },
      {
        type: 'bars',
        title: 'Paywall first render, before and after',
        unit: 'ms',
        items: [
          { label: 'Before', value: 182, detail: 'median of 20 launches' },
          { label: 'After, control', value: 188 },
          { label: 'After, outcome', value: 191, detail: 'adds the hero image' },
        ],
      },
      {
        type: 'files',
        title: 'What each file does now',
        items: [
          { path: 'App/Sources/Paywall/PaywallCopy.swift', what: 'New: the three variants and the badge text.', risk: 'high' },
          { path: 'App/Sources/Paywall/PaywallViewModel.swift', what: 'Tracks purchases; default plan unchanged.', risk: 'medium' },
          { path: 'App/Sources/Paywall/PaywallView.swift', what: 'Reads its text from the variant and shows the hero image.' },
          { path: 'App/Sources/Paywall/PlanCard.swift', what: 'PlanRow renamed, with an optional badge.' },
          { path: 'App/Resources/en.lproj/Localizable.strings', what: 'Five new keys for the variants.', risk: 'medium' },
          { path: 'App/Tests/PaywallTests/PaywallCopyTests.swift', what: 'Every variant has non-empty copy; control is unchanged.' },
        ],
      },
    ],
  }
}

/** The browser preview's workspace: the sample project, so there is something to look at. */
export function seedWorkspace(): Workspace {
  return { ...emptyWorkspace(), ...sampleProject() }
}

function seedMapFiles(): MapFile[] {
  return [
    {
      path: 'index.md',
      content: `# iOS playbook\n\nHow we build the app. Start with [[architecture]], then [[swiftui-style]].\n\n- Testing: [[snapshot-tests]]\n- Shipping: [[release-checklist]]\n`,
    },
    {
      path: 'architecture.md',
      content: `# Architecture\n\nFeature modules in Swift packages. Views stay dumb; state lives in observable models.\n\nSee [[swiftui-style]] for view rules and [[networking]] for the API layer.\n`,
    },
    {
      path: 'swiftui-style.md',
      content: `# SwiftUI style\n\n- One view per file, under 200 lines.\n- Use the design tokens from the DesignSystem package.\n- Previews for every state, checked by [[snapshot-tests]].\n`,
    },
    {
      path: 'networking.md',
      content: `# Networking\n\nAsync/await clients generated from the OpenAPI spec. Errors are typed. Retries live in one place.\n\nBack to [[architecture]].\n`,
    },
    {
      path: 'snapshot-tests.md',
      content: `# Snapshot tests\n\nRun \`xcodebuild test -scheme App -destination 'platform=iOS Simulator,name=iPhone 17'\`.\nAttach the simulator screenshot to the task when UI changes.\n`,
    },
    {
      path: 'release-checklist.md',
      content: `# Release checklist\n\n1. Green CI and [[snapshot-tests]]\n2. Release notes\n3. TestFlight build\n`,
    },
  ]
}
