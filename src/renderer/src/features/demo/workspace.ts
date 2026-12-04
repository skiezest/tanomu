import type { ReviewBrief } from '@shared/review-brief'
import type { TaskPullRequest } from '@shared/pull-requests'
import type {
  AgentRef,
  AgentState,
  ContextRead,
  DelegateMessage,
  Device,
  Label,
  MapFile,
  MindMap,
  PermissionRequest,
  Priority,
  Project,
  QuestionChoices,
  Status,
  StatusCategory,
  Task,
  TaskKind,
  ThreadEntry,
  Workspace,
} from '@shared/types'
import { defaultSettings } from '@/state/defaults'
import { demoAttachments } from './attachments'
import { DEMO_CHANGES, type DemoChange } from './changes'
import { kettleSkillsFiles, productBrainFiles, webPlaybookFiles } from './maps'
import { demoScreenshot, type DemoScreen } from './screens'

/**
 * The demo workspace: Kettle, a fictional recipe and meal-planning app, with a
 * board in every state (agents mid-run, questions waiting, work in review, done),
 * a codebase skills map and a product notes map. Ids are fixed so a reload, the
 * review diffs and the live script all find the same tasks. Times are relative to
 * when the demo is built, so it always reads as "this morning".
 */

/** One step a running demo agent appears to take: who, which tool, what it says. */
export interface LiveStep {
  agent: 'lead' | string
  tool: string
  summary: string
}

/** A running task's live script and its subagents, by task id (see ambient.ts). */
export interface LiveScript {
  steps: LiveStep[]
  subagents: AgentRef[]
}

export interface DemoWorkspace {
  workspace: Workspace
  live: Record<string, LiveScript>
  /** Permission requests seeded as waiting, with what happens once answered. */
  permissions: { taskId: string; requestId: string }[]
}

const REPO = '/Users/you/Developer/kettle-ios'
const WEB_REPO = '/Users/you/Developer/kettle-web'
export const DEMO_RUN_ID = 'demo-live'

type ColumnKey = 'inbox' | 'working' | 'qa' | 'input' | 'review' | 'done' | 'canceled'

type MaterialSpec = { title: string; note?: string } & ({ kind: 'diff'; base: string; head: string } | { kind: 'link'; url: string })

interface Spec {
  n: number
  title: string
  column: ColumnKey
  priority: Priority
  labels: string[]
  kind: TaskKind
  description: string
  maps?: ('skills' | 'brain' | 'web')[]
  /** Minutes ago the task was created. */
  created: number
  agent?: Partial<AgentState>
  thread?: (t: ThreadKit) => ThreadEntry[]
  live?: LiveScript
  brief?: Omit<ReviewBrief, 'createdAt'>
  /** Review materials the agent added besides its own diff. */
  materials?: MaterialSpec[]
  pr?: Pick<TaskPullRequest, 'number' | 'title' | 'reviewDecision'>
  change?: keyof typeof DEMO_CHANGES
  reads?: string[]
  /** Comes with files and links: a Slack thread, a Linear issue, code (see attachments.ts). */
  attached?: true
}

export function demoWorkspace(at = Date.now()): DemoWorkspace {
  const ago = (minutes: number) => new Date(at - minutes * 60_000).toISOString()
  const live: Record<string, LiveScript> = {}
  const permissions: DemoWorkspace['permissions'] = []

  const kettle = project('kettle', 'KTL', 'Kettle iOS', 'orange', REPO, true, at)
  const web = project('web', 'WEB', 'Kettle Web', 'mono', WEB_REPO, false, at)
  const growth = project('growth', 'GRO', 'Growth', 'green', undefined, false, at)

  const skillsMap: MindMap = { id: 'demo-map-skills', name: 'kettle-ios skills', kind: 'skills', createdAt: ago(60 * 24 * 21) }
  const brainMap: MindMap = { id: 'demo-map-brain', name: 'Product brain', kind: 'notes', createdAt: ago(60 * 24 * 30) }
  const webMap: MindMap = { id: 'demo-map-web', name: 'Web playbook', kind: 'notes', createdAt: ago(60 * 24 * 12) }
  kettle.maps.push(skillsMap, brainMap)
  web.maps.push(webMap)
  const mapIds = { skills: skillsMap.id, brain: brainMap.id, web: webMap.id }
  const skillFiles = kettleSkillsFiles()
  const skillPaths = new Set(skillFiles.map((f) => f.path))

  const build = (p: Project, specs: Spec[]): Task[] =>
    specs.map((spec, i) => {
      const id = taskId(p, spec.n)
      const kit = threadKit(p, id, ago)
      const thread = spec.thread?.(kit) ?? []
      const permission = spec.agent?.permission
      if (permission) permissions.push({ taskId: id, requestId: permission.id })
      if (spec.live) live[id] = spec.live
      if (spec.change) CHANGE_BY_TASK[id] = spec.change
      const ranAt = thread.find((e) => e.kind !== 'status')?.createdAt
      return {
        id,
        projectId: p.id,
        number: spec.n,
        title: spec.title,
        description: spec.description,
        statusId: statusId(p, spec.column),
        priority: spec.priority,
        labelIds: spec.labels.map((name) => p.labels.find((l) => l.name === name)!.id),
        kind: spec.kind,
        attachments: spec.attached ? demoAttachments(ago) : [],
        mapIds: (spec.maps ?? []).map((m) => mapIds[m]),
        workspace: spec.kind === 'code' || spec.kind === 'ios' ? { cwd: p.repoPath } : {},
        agent: {
          state: 'idle',
          ...(ranAt && { sessionId: `demo-session-${id}`, provider: 'claude' as const, startedAt: ranAt }),
          ...(spec.column === 'done' || spec.column === 'review' ? { state: 'done' as const, finishedAt: thread.at(-1)?.createdAt, costUsd: costFor(spec.n) } : {}),
          ...spec.agent,
          ...(spec.live && { runId: DEMO_RUN_ID }),
        },
        thread,
        reads: spec.reads?.map((path, j): ContextRead => ({
          path: `${p.repoPath}/${path}`,
          // Files of the skills map count as notes the agent read, like a real run's Context.
          ...(skillPaths.has(path) && { note: { mapId: skillsMap.id, path } }),
          at: ago(20 - j),
        })),
        review:
          spec.brief || spec.materials
            ? {
                comments: [],
                counter: 0,
                ...(spec.brief && { brief: { ...spec.brief, createdAt: thread.at(-1)?.createdAt ?? ago(spec.created) } }),
                ...(spec.materials && { materials: spec.materials.map((m, j) => ({ ...m, id: `${p.key}-${spec.n}-material-${j}`, createdAt: thread.at(-1)?.createdAt ?? ago(spec.created) })) }),
              }
            : undefined,
        pr: spec.pr && {
          ...spec.pr,
          url: `https://github.com/kettle-app/${p.key === 'WEB' ? 'kettle-web' : 'kettle-ios'}/pull/${spec.pr.number}`,
          state: 'OPEN',
          trackedSince: ago(90),
          checkedAt: ago(2),
        },
        rank: (i + 1) * 1000,
        createdAt: ago(spec.created),
        updatedAt: thread.at(-1)?.createdAt ?? ago(spec.created),
      }
    })

  const tasks = [...build(kettle, kettleTasks()), ...build(web, webTasks()), ...build(growth, growthTasks())]
  kettle.taskCounter = 58
  web.taskCounter = 17
  growth.taskCounter = 9

  const mapFiles: Record<string, MapFile[]> = {
    [skillsMap.id]: skillFiles,
    [brainMap.id]: productBrainFiles(),
    [webMap.id]: webPlaybookFiles(),
  }

  const workspace: Workspace = {
    version: 1,
    projects: [kettle, web, growth],
    tasks,
    devices: devices(ago),
    mapFiles,
    // Each project has its own Delegate: the app's release in one, the website's in the other.
    delegate: [...delegateConversation(ago).map((m) => ({ ...m, projectId: kettle.id })), ...webDelegateConversation(ago).map((m) => ({ ...m, projectId: web.id }))],
    delegateHistory: [],
    settings: {
      ...defaultSettings,
      theme: 'dark',
      // Demo PRs are static; watching them would invent reviewer comments and start runs.
      prReviewMode: 'off',
      guide: { dismissed: true },
      // Three Claude accounts, so the usage dropdown shows each one's and picking the one new work runs on can be tried.
      accounts: [{ id: 'main', name: 'Personal' }, { id: 'work', name: 'Work' }, { id: 'client', name: 'Client' }],
    },
  }
  return { workspace, live, permissions }
}

/** The review change a demo task opens with, if it has its own. Known once demoWorkspace() has run. */
export function demoChangeFor(taskId: string): DemoChange | undefined {
  const key = CHANGE_BY_TASK[taskId]
  return key ? DEMO_CHANGES[key] : undefined
}

const CHANGE_BY_TASK: Record<string, keyof typeof DEMO_CHANGES> = {}

/* ───────── Projects ───────── */

const taskId = (p: Project, n: number) => `demo-${p.key.toLowerCase()}-${n}`
const statusId = (p: Project, column: ColumnKey) => `${p.id}-${column}`

const COLUMNS: { key: ColumnKey; name: string; category: StatusCategory; color: Status['color']; instructions?: string }[] = [
  { key: 'inbox', name: 'Inbox', category: 'backlog', color: 'gray' },
  { key: 'working', name: 'Working', category: 'active', color: 'yellow' },
  {
    key: 'qa',
    name: 'Simulator QA',
    category: 'active',
    color: 'pink',
    instructions: '- Build for iPhone 17 Pro and iPhone SE\n- Screenshot every changed screen in light and dark\n- Run the snapshot tests',
  },
  { key: 'input', name: 'Needs you', category: 'input', color: 'orange' },
  { key: 'review', name: 'Review', category: 'review', color: 'mono' },
  { key: 'done', name: 'Done', category: 'done', color: 'green' },
  { key: 'canceled', name: 'Canceled', category: 'canceled', color: 'gray' },
]

function project(slug: string, key: string, name: string, color: Project['color'], repoPath: string | undefined, qa: boolean, at: number): Project {
  const id = `demo-project-${slug}`
  const labels: Label[] = [
    { id: `${id}-feature`, name: 'Feature', color: 'mono' },
    { id: `${id}-bug`, name: 'Bug', color: 'red' },
    { id: `${id}-design`, name: 'Design', color: 'pink' },
    { id: `${id}-ios`, name: 'iOS', color: 'gray' },
    { id: `${id}-watch`, name: 'watchOS', color: 'gray' },
    { id: `${id}-perf`, name: 'Performance', color: 'yellow' },
    { id: `${id}-release`, name: 'Release', color: 'green' },
  ]
  return {
    id,
    key,
    name,
    color,
    repoPath,
    statuses: COLUMNS.filter((c) => qa || c.key !== 'qa').map(({ key: column, ...status }) => ({ ...status, id: `${id}-${column}` })),
    labels,
    maps: [],
    taskCounter: 0,
    createdAt: new Date(at - 1000 * 60 * 60 * 24 * 40).toISOString(),
  }
}

function devices(ago: (m: number) => string): Device[] {
  return [
    { id: 'demo-device-mac', name: 'This Mac', kind: 'mac', isLocal: true, status: 'online' },
    { id: 'demo-device-mini', name: 'Studio Mac mini', kind: 'mac', url: 'wss://mac-mini.local:7420', isLocal: false, status: 'online', lastSeen: ago(0) },
    { id: 'demo-device-phone', name: 'iPhone', kind: 'phone', url: 'wss://iphone.local:7420', isLocal: false, status: 'online', lastSeen: ago(3) },
  ]
}

const costFor = (n: number) => Math.round((0.6 + ((n * 37) % 23) / 10) * 100) / 100

/* ───────── Threads ───────── */

interface ThreadKit {
  lead: AgentRef
  sub(slug: string, name: string): AgentRef
  you(minutes: number, text: string): ThreadEntry
  say(minutes: number, text: string, by?: AgentRef, choices?: QuestionChoices): ThreadEntry
  tool(minutes: number, by: AgentRef, tool: string, summary: string, state?: 'running' | 'done' | 'error'): ThreadEntry
  spawn(minutes: number, by: AgentRef, task: string, finished?: { after: number; result: string }): ThreadEntry
  shot(minutes: number, screen: DemoScreen, caption: string, by?: AgentRef, dark?: boolean): ThreadEntry
  move(minutes: number, from: ColumnKey, to: ColumnKey, by?: 'user' | 'agent'): ThreadEntry
  note(minutes: number, text: string, tone?: 'neutral' | 'success' | 'warning' | 'danger'): ThreadEntry
}

function threadKit(p: Project, task: string, ago: (m: number) => string): ThreadKit {
  let counter = 0
  const id = () => `${task}-e${++counter}`
  const lead: AgentRef = { id: `${task}-lead`, name: 'Tanomu' }
  return {
    lead,
    sub: (slug, name) => ({ id: `${task}-${slug}`, name, parentId: lead.id }),
    you: (m, text) => ({ kind: 'message', id: id(), createdAt: ago(m), author: 'user', text }),
    say: (m, text, by = lead, choices) => ({ kind: 'message', id: id(), createdAt: ago(m), author: 'agent', agent: by, text, ...(choices && { choices }) }),
    tool: (m, by, tool, summary, state = 'done') => ({ kind: 'tool', id: id(), createdAt: ago(m), agent: by, tool, summary, state }),
    spawn: (m, by, work, finished) => ({
      kind: 'subagent',
      id: id(),
      createdAt: ago(m),
      agent: by,
      task: work,
      state: finished ? 'done' : 'running',
      ...(finished && { result: finished.result, finishedAt: ago(m - finished.after) }),
    }),
    shot: (m, screen, caption, by = lead, dark = false) => ({ kind: 'screenshot', id: id(), createdAt: ago(m), agent: by, source: 'simulator', caption, attachment: demoScreenshot(screen, dark, ago(m)) }),
    move: (m, from, to, by = 'agent') => ({ kind: 'status', id: id(), createdAt: ago(m), from: statusId(p, from), to: statusId(p, to), by }),
    note: (m, text, tone = 'neutral') => ({ kind: 'event', id: id(), createdAt: ago(m), text, tone }),
  }
}

/* ───────── Kettle iOS ───────── */

function kettleTasks(): Spec[] {
  const permission: PermissionRequest = {
    id: 'demo-permission-testflight',
    tool: 'Bash',
    summary: 'bundle exec fastlane beta --build_number 418',
    options: [
      { label: 'Allow', decision: 'allow' },
      { label: 'Always allow `fastlane` in this project', decision: 'always' },
      { label: 'Deny', decision: 'deny' },
    ],
    risk: 'Uploads a build to App Store Connect',
  }

  return [
    /* Working */
    {
      n: 48,
      title: 'Live Activity for multi-step cook timers',
      column: 'working',
      priority: 2,
      labels: ['Feature', 'iOS'],
      kind: 'ios',
      maps: ['skills', 'brain'],
      created: 300,
      description:
        'When several timers run while cooking, show them as one Live Activity: the current step big, the others as rows. Dynamic Island compact shows the soonest timer.\n\n- One activity per cooking session\n- Ends when the last timer finishes\n- Haptic on each finish',
      agent: { state: 'running', activity: 'Building KettleWidgets for iPhone 17 Pro', phase: 'build' },
      reads: ['.claude/skills/live-activities/SKILL.md', 'App/Features/Timers/AGENTS.md', 'App/Features/Timers/TimerScheduler.swift', 'KettleWidgets/Timers/TimerLiveActivity.swift'],
      thread: (t) => {
        const ui = t.sub('ui', 'Activity UI subagent')
        const state = t.sub('state', 'Session state subagent')
        return [
          t.move(26, 'inbox', 'working', 'user'),
          t.say(25, 'Picking this up. Plan:\n\n1. Move timer state into a `CookingSession` the activity can render\n2. Build the Lock Screen and Dynamic Island views\n3. Check every size on the simulator\n\nI’ll split the views and the session model between two subagents.'),
          t.tool(24, t.lead, 'Skill', 'Loaded live-activities'),
          t.tool(23, t.lead, 'Grep', 'Found 6 places that start timers'),
          t.spawn(21, ui, 'Lock Screen and Dynamic Island views for a cooking session'),
          t.spawn(21, state, 'CookingSession model shared through the App Group'),
          t.tool(19, state, 'Edit', 'Created CookingSession.swift'),
          t.tool(17, ui, 'Edit', 'Created CookingSessionActivityView.swift'),
          t.tool(14, state, 'Bash', 'Ran TimerTests: 18 passed'),
          t.tool(11, ui, 'Edit', 'Edited DynamicIslandTimerView.swift'),
          t.shot(8, 'timer', 'Lock Screen, two timers running', ui),
          t.tool(4, ui, 'Bash', 'Building KettleWidgets for iPhone 17 Pro', 'running'),
        ]
      },
      live: {
        subagents: [
          { id: 'demo-ktl-48-ui', name: 'Activity UI subagent', parentId: 'demo-ktl-48-lead' },
          { id: 'demo-ktl-48-state', name: 'Session state subagent', parentId: 'demo-ktl-48-lead' },
        ],
        steps: [
          { agent: 'demo-ktl-48-ui', tool: 'Bash', summary: 'Built KettleWidgets for iPhone 17 Pro' },
          { agent: 'demo-ktl-48-state', tool: 'Edit', summary: 'Edited TimerScheduler.swift: start the activity with the session' },
          { agent: 'demo-ktl-48-ui', tool: 'Bash', summary: 'Launched Kettle on iPhone 17 Pro' },
          { agent: 'demo-ktl-48-ui', tool: 'Screenshot', summary: 'Captured the Dynamic Island, compact' },
          { agent: 'demo-ktl-48-state', tool: 'Bash', summary: 'Ran TimerTests: 21 passed' },
          { agent: 'demo-ktl-48-ui', tool: 'Edit', summary: 'Edited CookingSessionActivityView.swift: rows for other timers' },
          { agent: 'demo-ktl-48-ui', tool: 'Screenshot', summary: 'Captured the Lock Screen in dark mode' },
          { agent: 'lead', tool: 'Read', summary: 'Reviewing the subagents’ changes' },
        ],
      },
    },
    {
      n: 52,
      title: 'Import recipes from any website via the share sheet',
      column: 'working',
      priority: 2,
      labels: ['Feature', 'iOS'],
      kind: 'code',
      maps: ['skills'],
      created: 240,
      description:
        'Share a recipe page from Safari to Kettle and get a clean recipe: ingredients, steps, photo, servings.\n\nUse JSON-LD when the site has it, fall back to microdata, then to reading the page. Add a fixture for each site we fix.',
      agent: { state: 'running', activity: 'Parsing 24 fixture pages', phase: 'build' },
      reads: ['.claude/skills/recipe-parser/SKILL.md', 'App/Features/Import/AGENTS.md', 'App/Features/Import/RecipeParser.swift'],
      thread: (t) => {
        const parser = t.sub('parser', 'Parser subagent')
        const fixtures = t.sub('fixtures', 'Fixtures subagent')
        return [
          t.move(18, 'inbox', 'working', 'user'),
          t.say(17, 'On it. The share extension already hands URLs to `RecipeParser`; it only reads JSON-LD today, so most failures are sites that nest steps in `HowToSection`. I’ll fix that first, then add the microdata fallback.'),
          t.spawn(15, parser, 'Handle HowToSection and microdata in RecipeParser'),
          t.spawn(15, fixtures, 'Collect 20 recipe pages as test fixtures'),
          t.tool(12, fixtures, 'WebFetch', 'Saved 24 recipe pages to Tests/ImportFixtures'),
          t.tool(9, parser, 'Edit', 'Edited RecipeParser.swift: read HowToSection steps'),
          t.tool(6, parser, 'Bash', 'Ran ImportTests: 19 of 24 parse', 'done'),
          t.shot(5, 'import', 'Share sheet on iPhone 17 Pro', parser),
          t.tool(2, parser, 'Bash', 'Parsing 24 fixture pages', 'running'),
        ]
      },
      live: {
        subagents: [
          { id: 'demo-ktl-52-parser', name: 'Parser subagent', parentId: 'demo-ktl-52-lead' },
          { id: 'demo-ktl-52-fixtures', name: 'Fixtures subagent', parentId: 'demo-ktl-52-lead' },
        ],
        steps: [
          { agent: 'demo-ktl-52-parser', tool: 'Bash', summary: 'Ran ImportTests: 22 of 24 parse' },
          { agent: 'demo-ktl-52-fixtures', tool: 'Write', summary: 'Added expected output for 4 new sites' },
          { agent: 'demo-ktl-52-parser', tool: 'Edit', summary: 'Edited QuantityParser.swift: ranges like “2–3 cloves”' },
          { agent: 'demo-ktl-52-parser', tool: 'Bash', summary: 'Ran ImportTests: 24 of 24 parse' },
          { agent: 'demo-ktl-52-fixtures', tool: 'Grep', summary: 'Checked fixtures for tracking scripts' },
          { agent: 'lead', tool: 'Read', summary: 'Reading the parser diff' },
        ],
      },
    },
    {
      n: 45,
      title: 'Move shared grocery lists to CloudKit sharing',
      column: 'working',
      priority: 1,
      labels: ['Feature'],
      kind: 'code',
      maps: ['skills', 'brain'],
      created: 600,
      description:
        'Shared lists sync through our own server today. Move them to a CloudKit shared zone with `CKShare`, keep offline edits, and migrate existing shares on first launch.',
      agent: { state: 'running', activity: 'Writing the migration for existing shares', phase: 'build' },
      reads: ['.claude/skills/cloudkit-sync/SKILL.md', 'App/Core/Sync/SyncEngine.swift'],
      thread: (t) => {
        const migration = t.sub('migration', 'Migration subagent')
        return [
          t.move(40, 'inbox', 'working', 'user'),
          t.say(39, 'Plan:\n\n1. Add a shared zone and `CKShare` per list in `SyncEngine`\n2. Merge per item, last writer wins per field (as the cloudkit-sync skill says)\n3. Migrate existing server shares on first launch\n4. Test with two simulators signed into different accounts'),
          t.tool(37, t.lead, 'Skill', 'Loaded cloudkit-sync'),
          t.tool(33, t.lead, 'Edit', 'Edited SyncEngine.swift: shared zone per list'),
          t.tool(28, t.lead, 'Bash', 'Ran SyncTests: 31 passed'),
          t.spawn(22, migration, 'Migrate existing server shares into CKShare on first launch'),
          t.tool(16, migration, 'Edit', 'Created ShareMigration.swift'),
          t.tool(3, migration, 'Edit', 'Writing the migration for existing shares', 'running'),
        ]
      },
      live: {
        subagents: [{ id: 'demo-ktl-45-migration', name: 'Migration subagent', parentId: 'demo-ktl-45-lead' }],
        steps: [
          { agent: 'demo-ktl-45-migration', tool: 'Edit', summary: 'Edited ShareMigration.swift: keep participants' },
          { agent: 'demo-ktl-45-migration', tool: 'Bash', summary: 'Ran MigrationTests: 7 passed' },
          { agent: 'lead', tool: 'Bash', summary: 'Booted two simulators with different accounts' },
          { agent: 'lead', tool: 'Bash', summary: 'Checked an item added offline syncs to the other phone' },
          { agent: 'demo-ktl-45-migration', tool: 'Edit', summary: 'Edited SyncEngine.swift: retry after quota errors' },
        ],
      },
    },
    {
      n: 55,
      title: 'Speed up recipe search on large libraries',
      column: 'working',
      priority: 3,
      labels: ['Performance'],
      kind: 'code',
      maps: ['skills'],
      created: 120,
      description: 'Search takes ~400 ms on a 5,000 recipe library. Budget is 50 ms (see the performance-profiling skill).',
      agent: { state: 'running', activity: 'Profiling search with Instruments', phase: 'plan' },
      thread: (t) => [
        t.move(14, 'inbox', 'working', 'user'),
        t.say(13, 'I’d like to profile with what people really type. Amplitude was turned on for this project after I started, so this session doesn’t have its tools yet. Restarting my session to load them.'),
        t.tool(12, t.lead, 'mcp__scop__scop_restart_session', 'Asked to restart its session'),
        t.note(12, 'Restarted the agent’s session to load the Amplitude connector.'),
        t.tool(11, t.lead, 'mcp__amplitude__query_events', 'Read last month’s top searches'),
        t.say(8, 'Amplitude is loaded. Most searches are 4 to 6 letter prefixes (“chick”, “pasta”), so I’ll seed a 5,000 recipe library and record a Time Profiler trace of typing “chickp”.'),
        t.tool(7, t.lead, 'Skill', 'Loaded performance-profiling'),
        t.tool(5, t.lead, 'Bash', 'Seeded a 5,000 recipe library'),
        t.tool(2, t.lead, 'Bash', 'Profiling search with Instruments', 'running'),
      ],
      live: {
        subagents: [],
        steps: [
          { agent: 'lead', tool: 'Bash', summary: 'Recorded a trace: 412 ms, 71% in String.localizedStandardContains' },
          { agent: 'lead', tool: 'Read', summary: 'Read RecipeSearch.swift' },
          { agent: 'lead', tool: 'Edit', summary: 'Edited RecipeSearch.swift: prefix index on normalised titles' },
          { agent: 'lead', tool: 'Bash', summary: 'Recorded a trace: 38 ms' },
          { agent: 'lead', tool: 'Bash', summary: 'Ran SearchTests: 12 passed' },
        ],
      },
    },
    /* Simulator QA */
    {
      n: 41,
      title: 'Redesign the recipe detail header',
      column: 'qa',
      priority: 2,
      labels: ['Design', 'iOS'],
      kind: 'ios',
      maps: ['skills', 'brain'],
      created: 1440,
      description: 'Full-bleed photo, title over the image, time, servings and difficulty as chips. Follow design-tokens; one accent per screen.',
      agent: { state: 'running', activity: 'Checking Simulator QA: iPhone SE in dark mode', phase: 'verify' },
      thread: (t) => [
        t.move(80, 'inbox', 'working', 'user'),
        t.say(79, 'Building the new header with the hero image under the title and chips for time, servings and difficulty.'),
        t.tool(70, t.lead, 'Edit', 'Edited RecipeHeaderView.swift'),
        t.tool(62, t.lead, 'Bash', 'Built for iPhone 17 Pro'),
        t.shot(60, 'recipe', 'iPhone 17 Pro, light'),
        t.move(12, 'working', 'qa'),
        t.say(12, 'Working through **Simulator QA**:\n\n1. Build for iPhone 17 Pro and iPhone SE\n2. Screenshot every changed screen in light and dark\n3. Run the snapshot tests'),
        t.tool(10, t.lead, 'Bash', 'Built for iPhone SE (3rd generation)'),
        t.shot(7, 'recipe', 'iPhone 17 Pro, dark', t.lead, true),
        t.tool(3, t.lead, 'Bash', 'Checking Simulator QA: iPhone SE in dark mode', 'running'),
      ],
      live: {
        subagents: [],
        steps: [
          { agent: 'lead', tool: 'Screenshot', summary: 'Captured iPhone SE, dark' },
          { agent: 'lead', tool: 'Bash', summary: 'Ran RecipeSnapshotTests: 14 passed, 2 re-recorded' },
          { agent: 'lead', tool: 'Read', summary: 'Compared the re-recorded snapshots' },
          { agent: 'lead', tool: 'Screenshot', summary: 'Captured iPhone SE, light' },
        ],
      },
    },
    /* Needs you */
    {
      n: 50,
      title: 'Pick a layout for the weekly meal planner',
      column: 'input',
      priority: 2,
      labels: ['Design', 'iOS'],
      kind: 'ios',
      maps: ['brain'],
      created: 200,
      description: 'The planner is the Q4 headline feature. Prototype it and pick a layout with me before building it properly.',
      agent: { state: 'waiting', finishedAt: undefined },
      thread: (t) => [
        t.move(50, 'inbox', 'working', 'user'),
        t.say(49, 'I prototyped three layouts on the simulator. The list is the fastest to scan; the grid shows photos; the calendar fits households that plan two weeks.'),
        t.shot(44, 'planner', 'Option A: the list'),
        t.move(41, 'working', 'input'),
        t.say(41, 'Which layout should I build?', t.lead, {
          options: [
            { label: 'List', description: 'One row per day, photo on the right (screenshot above)' },
            { label: 'Photo grid', description: 'Two columns of big photos, day as a caption' },
            { label: 'Two-week calendar', description: 'For households that plan ahead' },
          ],
        }),
      ],
    },
    {
      n: 57,
      title: 'Upload 3.2 (418) to TestFlight',
      column: 'input',
      priority: 1,
      labels: ['Release'],
      kind: 'code',
      maps: ['skills'],
      created: 40,
      description: 'Cut build 418 from main and send it to the internal testers.',
      agent: { state: 'waiting', activity: 'Waiting for you', permission },
      thread: (t) => [
        t.move(14, 'inbox', 'working', 'user'),
        t.tool(13, t.lead, 'Skill', 'Loaded release-testflight'),
        t.tool(11, t.lead, 'Bash', 'Built Kettle for release: 0 warnings'),
        t.tool(8, t.lead, 'Bash', 'Ran the test plan: 312 passed'),
        t.tool(6, t.lead, 'Edit', 'Bumped the build number to 418'),
        t.move(5, 'working', 'input'),
        t.say(5, 'May I run this?\n\n```sh\nbundle exec fastlane beta --build_number 418\n```\n\nIt uploads the build to App Store Connect and notifies internal testers.\n\n1. Allow\n2. Always allow `fastlane` in this project\n3. Deny'),
      ],
    },
    {
      n: 53,
      title: 'Scaling servings rounds teaspoons oddly',
      attached: true,
      column: 'input',
      priority: 3,
      labels: ['Bug'],
      kind: 'code',
      created: 500,
      description: 'Scaling a recipe from 4 to 3 servings shows “0.375 tsp salt”. Should read like a person wrote it.',
      agent: { state: 'waiting' },
      thread: (t) => [
        t.move(30, 'inbox', 'working', 'user'),
        t.tool(29, t.lead, 'Grep', 'Found the formatter in IngredientRow.swift'),
        t.say(26, 'The quantity is formatted with `%.1f`, so ⅜ tsp becomes “0.4”. I can round to the nearest kitchen fraction (⅛, ¼, ⅓, ½), which is what most cookbooks do.'),
        t.move(25, 'working', 'input'),
        t.say(25, 'How should small amounts read?', t.lead, {
          options: [
            { label: 'Nearest fraction', description: '⅜ tsp → “⅜ tsp”, 0.33 cup → “⅓ cup”' },
            { label: 'Round to friendly amounts', description: '⅜ tsp → “a pinch more than ¼ tsp”' },
            { label: 'Switch units', description: '0.06 cup → “1 tbsp”' },
          ],
          multiple: true,
        }),
      ],
    },
    /* Review */
    {
      n: 38,
      title: 'Add a pantry widget for the Home Screen',
      column: 'review',
      priority: 2,
      labels: ['Feature', 'iOS'],
      kind: 'ios',
      maps: ['skills'],
      created: 2000,
      description: 'Small and medium widgets showing what is running low in the pantry, plus an accessory widget for the Lock Screen.',
      change: 'pantryWidget',
      pr: { number: 212, title: 'Pantry widget', reviewDecision: 'REVIEW_REQUIRED' },
      materials: [
        { kind: 'diff', title: 'Widget views only', note: 'The three families, without the store change', base: 'main', head: 'pantry-widget-views' },
        { kind: 'link', title: 'Pull request', note: 'Snapshots attached', url: 'https://github.com/kettle-app/kettle-ios/pull/212' },
      ],
      thread: (t) => {
        const ui = t.sub('ui', 'Widget UI subagent')
        const tests = t.sub('tests', 'Snapshot subagent')
        return [
          t.move(140, 'inbox', 'working', 'user'),
          t.say(139, 'Plan: the app writes a small snapshot to the App Group whenever stock changes, and the widget only reads that (widgets never open the database). Two subagents: one for the widget views, one for snapshots.'),
          t.spawn(130, ui, 'Small, medium and accessory widget views', { after: 34, result: 'Three families built and previewed.' }),
          t.spawn(130, tests, 'Snapshot tests for every widget family', { after: 40, result: '9 snapshots recorded, all pass.' }),
          t.tool(120, t.lead, 'Edit', 'Edited PantryStore.swift: publish low stock to the widget'),
          t.tool(104, ui, 'Bash', 'Built KettleWidgets for iPhone 17 Pro'),
          t.shot(100, 'widget', 'Home Screen, small and medium', ui),
          t.shot(98, 'widget', 'Home Screen, dark', ui, true),
          t.tool(92, tests, 'Bash', 'Ran WidgetSnapshotTests: 9 passed'),
          t.say(88, 'Ready for review. Widgets refresh within a second of a pantry change; the timeline only polls every 6 hours as a safety net. Opened https://github.com/kettle-app/kettle-ios/pull/212'),
          t.move(88, 'working', 'review'),
        ]
      },
      brief: {
        by: 'agent',
        headline: 'A pantry widget that updates the moment stock changes',
        summary:
          'PantryStore now writes a small snapshot of what is running low to the App Group and reloads the widget timeline. The new PantryWidget reads only that snapshot, in small, medium and Lock Screen sizes.',
        blocks: [
          {
            type: 'stats',
            items: [
              { label: 'Widget sizes', value: '3', detail: 'small, medium, accessory' },
              { label: 'Snapshots', value: '9 pass', detail: 'light, dark, German' },
              { label: 'Update delay', value: '< 1 s', detail: 'after a pantry change' },
              { label: 'New strings', value: '4', detail: 'translated' },
            ],
          },
          {
            type: 'risks',
            title: 'Look at these first',
            items: [
              { level: 'medium', title: 'Reloads on every quantity change', detail: 'Editing several items in a row reloads the timeline each time. WidgetKit budgets reloads; batching may be worth it.', path: 'App/Features/Pantry/PantryStore.swift', line: 32 },
              { level: 'low', title: 'Shows 3 items at most', detail: 'The medium widget could fit 4 on Pro Max.', path: 'App/Features/Pantry/PantryStore.swift', line: 31 },
            ],
          },
          {
            type: 'checklist',
            title: 'Review in this order',
            items: [
              { text: 'How the store publishes the snapshot', path: 'App/Features/Pantry/PantryStore.swift', line: 30 },
              { text: 'The widget views per family', path: 'KettleWidgets/Pantry/PantryWidget.swift' },
              { text: 'The timeline policy', path: 'KettleWidgets/Pantry/PantryEntry.swift', line: 17 },
            ],
          },
        ],
      },
    },
    {
      n: 43,
      title: 'Fix crash when a timer finishes in the background',
      column: 'review',
      priority: 1,
      labels: ['Bug', 'iOS'],
      kind: 'ios',
      maps: ['skills'],
      created: 2600,
      description: 'Crash reports: `EXC_BAD_ACCESS` in `TimerScheduler.finish` after the app was suspended with a timer running. ~1.2% of cooking sessions.',
      change: 'timerCrash',
      pr: { number: 209, title: 'Survive background timers', reviewDecision: 'APPROVED' },
      thread: (t) => [
        t.move(200, 'inbox', 'working', 'user'),
        t.tool(198, t.lead, 'Skill', 'Loaded crash-triage'),
        t.tool(194, t.lead, 'Read', 'Read 14 symbolicated crash reports'),
        t.say(190, 'Found it. The timer closure captures the scheduler `unowned`; when iOS suspends the app, the scheduler is freed and the timer fires into it on resume. Running timers also only live in memory, so a killed app forgets them.\n\nFix: capture `weak`, keep end times in the App Group, and finish expired timers once on launch. A local notification covers the case where the app never comes back.'),
        t.tool(170, t.lead, 'Edit', 'Edited TimerScheduler.swift'),
        t.tool(166, t.lead, 'Edit', 'Edited TimerStore.swift: persist end times'),
        t.tool(160, t.lead, 'Write', 'Created TimerSchedulerTests.swift'),
        t.tool(156, t.lead, 'Bash', 'Ran TimerTests: 20 passed'),
        t.tool(150, t.lead, 'Bash', 'Reproduced: suspended with a timer, relaunched after expiry: no crash'),
        t.say(146, 'Ready for review. The crash no longer reproduces, and timers that finish while the app is gone now notify. https://github.com/kettle-app/kettle-ios/pull/209'),
        t.move(146, 'working', 'review'),
      ],
      brief: {
        by: 'agent',
        headline: 'Timers survive suspension, and finish exactly once',
        summary: 'The crash was an unowned capture firing into a freed scheduler. Timers now capture weakly, keep their end times in the App Group, and are reconciled once on launch; a time-sensitive notification fires if the app is gone.',
        blocks: [
          { type: 'stats', items: [ { label: 'Crash rate', value: '1.2% → 0', detail: 'local repro, 20 runs' }, { label: 'Tests', value: '2 new', detail: '20 pass' }, { label: 'Files', value: '3' } ] },
          {
            type: 'risks',
            title: 'Look at these first',
            items: [
              { level: 'high', title: 'Notification permission', detail: 'If notifications are off, a timer that ends while the app is killed is silent. Same as before, but worth a line in onboarding.', path: 'App/Features/Timers/TimerScheduler.swift', line: 37 },
              { level: 'low', title: 'App Group storage', detail: 'End times are a small dictionary in UserDefaults; no migration needed.', path: 'App/Features/Timers/TimerStore.swift', line: 10 },
            ],
          },
        ],
      },
    },
    {
      n: 46,
      title: 'Unit conversion: metric and US customary',
      column: 'review',
      priority: 3,
      labels: ['Feature'],
      kind: 'code',
      created: 3000,
      description: 'A setting to show recipes in metric or US units, defaulting to the region. Convert at display time only.',
      change: 'units',
      pr: { number: 207, title: 'Unit conversion', reviewDecision: 'REVIEW_REQUIRED' },
      thread: (t) => [
        t.move(260, 'inbox', 'working', 'user'),
        t.say(258, 'Converting at display time only, as the recipe-data-model note says, so a recipe never drifts after a few round trips.'),
        t.tool(240, t.lead, 'Write', 'Created UnitConverter.swift'),
        t.tool(232, t.lead, 'Edit', 'Edited IngredientRow.swift'),
        t.tool(226, t.lead, 'Edit', 'Edited CookingSettings.swift: units picker'),
        t.tool(220, t.lead, 'Bash', 'Ran UnitConverterTests: 26 passed'),
        t.shot(214, 'recipe', 'Ingredients in US units'),
        t.say(210, 'Ready for review. Small volumes become spoons rather than fractions of a cup. https://github.com/kettle-app/kettle-ios/pull/207'),
        t.move(210, 'working', 'review'),
      ],
    },
    {
      n: 44,
      title: 'Localize onboarding into German and Spanish',
      column: 'review',
      priority: 3,
      labels: ['iOS'],
      kind: 'ios',
      maps: ['skills'],
      created: 3200,
      description: 'Onboarding is still hard-coded English. Move it to the string catalog and translate it.',
      change: 'onboardingStrings',
      thread: (t) => [
        t.move(320, 'inbox', 'working', 'user'),
        t.tool(318, t.lead, 'Skill', 'Loaded localization'),
        t.tool(310, t.lead, 'Edit', 'Edited OnboardingView.swift: catalog keys'),
        t.tool(300, t.lead, 'Edit', 'Edited Localizable.xcstrings: 3 keys, 2 languages'),
        t.tool(292, t.lead, 'Bash', 'Launched in German on iPhone SE'),
        t.say(288, 'The German title wrapped to three lines on iPhone SE, so it now scales down to 80% before wrapping. Ready for review.'),
        t.move(288, 'working', 'review'),
      ],
    },
    /* Inbox */
    { n: 58, title: 'Siri shortcut: “What’s for dinner?”', column: 'inbox', priority: 3, labels: ['Feature', 'iOS'], kind: 'ios', created: 30, description: 'Answer with tonight’s planned meal and offer to start cooking mode.' },
    { n: 56, title: 'Apple Watch: step-through cooking mode', column: 'inbox', priority: 2, labels: ['watchOS', 'Feature'], kind: 'ios', created: 90, maps: ['skills'], description: 'Next and previous step from the wrist, with the step’s timer.' },
    { n: 54, title: 'Nutrition panel from ingredient data', column: 'inbox', priority: 4, labels: ['Feature'], kind: 'research', created: 400, description: 'Research data sources (licence, coverage outside the US) before building anything.' },
    { n: 51, title: 'Cold launch is slow on iPhone 12', column: 'inbox', priority: 2, labels: ['Performance', 'Bug'], kind: 'ios', created: 700, maps: ['skills'], description: 'About 900 ms; budget is 400 ms.' },
    { n: 49, title: 'Dark mode polish for cooking mode', column: 'inbox', priority: 4, labels: ['Design'], kind: 'ios', created: 900, description: 'Step text is too bright at night; dim the photo.' },
    { n: 47, title: 'Write release notes for 3.2', column: 'inbox', priority: 3, labels: ['Release'], kind: 'research', created: 1000, maps: ['skills', 'brain'], description: 'From everything merged since 3.1. Kettle’s voice.' },
    { n: 42, title: 'Offline mode for saved recipes', column: 'inbox', priority: 3, labels: ['Feature'], kind: 'code', created: 1800, description: 'Photos and steps available without a connection, including on the Watch.' },
    { n: 40, title: 'VoiceOver pass on the grocery list', column: 'inbox', priority: 3, labels: ['iOS'], kind: 'ios', created: 2400, description: 'Swipe actions need custom actions; the aisle headers are not headings.' },
    /* Done */
    {
      n: 39,
      title: 'Group the grocery list by aisle',
      column: 'done',
      priority: 2,
      labels: ['Feature', 'iOS'],
      kind: 'ios',
      created: 5000,
      description: 'Produce, dairy, pantry… in store order.',
      thread: (t) => [
        t.move(1500, 'inbox', 'working', 'user'),
        t.tool(1480, t.lead, 'Edit', 'Edited GroceryListView.swift'),
        t.shot(1470, 'list', 'Grouped by aisle'),
        t.say(1468, 'Done. Items without an aisle go to “Other” at the end.'),
        t.move(1468, 'working', 'review'),
        t.move(1300, 'review', 'done', 'user'),
      ],
    },
    {
      n: 37,
      title: 'Fix duplicate items after a sync conflict',
      column: 'done',
      priority: 1,
      labels: ['Bug'],
      kind: 'code',
      created: 6000,
      description: 'Two people adding the same item offline end up with two rows.',
      thread: (t) => [
        t.move(1700, 'inbox', 'working', 'user'),
        t.say(1690, 'Merged by normalised name within a list. Test added for the two-device case.'),
        t.move(1690, 'working', 'review'),
        t.move(1600, 'review', 'done', 'user'),
      ],
    },
    {
      n: 36,
      title: 'Search results in 50 ms on 1,000 recipes',
      column: 'done',
      priority: 3,
      labels: ['Performance'],
      kind: 'code',
      created: 7000,
      description: 'First pass on search speed.',
      thread: (t) => [t.shot(2100, 'search', 'Search, 1,000 recipes'), t.say(2098, 'Down from 180 ms to 41 ms.'), t.move(2000, 'review', 'done', 'user')],
    },
    { n: 35, title: 'Haptics when a timer finishes', column: 'done', priority: 4, labels: ['iOS'], kind: 'ios', created: 8000, description: 'Success pattern, respects Reduce Motion.', thread: (t) => [t.say(2500, 'Added; see the haptics skill for the rules.'), t.move(2400, 'review', 'done', 'user')] },
    { n: 33, title: 'Onboarding: import your first recipe', column: 'done', priority: 2, labels: ['Feature', 'Design'], kind: 'ios', created: 9000, description: 'The first screen asks for a link instead of a tour.', thread: (t) => [t.say(3000, 'Shipped behind the onboarding flag, now on for everyone.'), t.move(2900, 'review', 'done', 'user')] },
    { n: 31, title: 'Snapshot tests in CI', column: 'done', priority: 3, labels: ['Release'], kind: 'code', created: 10000, description: 'Run them on every PR.', thread: (t) => [t.say(3500, 'CI runs 214 snapshots in 3m 40s.'), t.move(3400, 'review', 'done', 'user')] },
    /* Canceled */
    { n: 34, title: 'Recipe comments', column: 'canceled', priority: 4, labels: ['Feature'], kind: 'code', created: 9500, description: 'Dropped: not in the Q4 plan.' },
  ]
}

/* ───────── Kettle Web ───────── */

function webTasks(): Spec[] {
  return [
    {
      n: 16,
      title: 'Import API: read recipes split into sections',
      column: 'working',
      priority: 2,
      labels: ['Feature'],
      kind: 'code',
      maps: ['web'],
      created: 150,
      description: 'Some sites group steps under “For the sauce”, “For the pasta”. Return sections instead of flattening them.',
      agent: { state: 'running', activity: 'Running the API tests', phase: 'verify' },
      thread: (t) => [
        t.move(20, 'inbox', 'working', 'user'),
        t.tool(18, t.lead, 'Edit', 'Edited parse.ts: keep HowToSection names'),
        t.tool(12, t.lead, 'Edit', 'Edited schema.ts: sections in the response'),
        t.tool(2, t.lead, 'Bash', 'Running the API tests', 'running'),
      ],
      live: {
        subagents: [],
        steps: [
          { agent: 'lead', tool: 'Bash', summary: 'API tests: 48 passed' },
          { agent: 'lead', tool: 'Bash', summary: 'Deployed a preview for this branch' },
          { agent: 'lead', tool: 'WebFetch', summary: 'Checked 5 sites against the preview' },
        ],
      },
    },
    {
      n: 14,
      title: 'New landing page hero with app screenshots',
      column: 'review',
      priority: 2,
      labels: ['Design'],
      kind: 'code',
      maps: ['web'],
      created: 1500,
      description: 'Lead with the planner and the Lock Screen timers.',
      change: 'landingHero',
      pr: { number: 58, title: 'New hero', reviewDecision: 'REVIEW_REQUIRED' },
      thread: (t) => [
        t.move(180, 'inbox', 'working', 'user'),
        t.tool(170, t.lead, 'Edit', 'Edited index.astro'),
        t.say(160, 'Two phones, the second tilted. Lighthouse stays at 100. Preview link is on the PR: https://github.com/kettle-app/kettle-web/pull/58'),
        t.move(160, 'working', 'review'),
      ],
    },
    { n: 17, title: 'Press kit page', column: 'inbox', priority: 4, labels: ['Design'], kind: 'code', created: 60, description: 'Logos, screenshots, one paragraph.' },
    { n: 15, title: 'Rate limit the import API per device', column: 'inbox', priority: 2, labels: ['Feature'], kind: 'code', created: 800, description: '60 requests a minute per device id.' },
    { n: 12, title: 'Move the site to the new domain', column: 'done', priority: 3, labels: ['Release'], kind: 'code', created: 6000, description: 'Redirects for every old URL.', thread: (t) => [t.say(2000, 'Redirects in place; 0 broken links in the crawl.'), t.move(1900, 'review', 'done', 'user')] },
  ]
}

/* ───────── Growth ───────── */

function growthTasks(): Spec[] {
  return [
    {
      n: 9,
      title: 'Draft replies to this week’s App Store reviews',
      column: 'working',
      priority: 3,
      labels: ['Release'],
      kind: 'research',
      created: 100,
      description: '32 new reviews. Draft replies for the ones that ask something or report a bug.',
      agent: { state: 'running', activity: 'Drafting replies: 11 of 17', phase: 'build' },
      thread: (t) => [
        t.move(15, 'inbox', 'working', 'user'),
        t.say(14, '32 new reviews; 17 ask something or report a bug. Drafting those, grouped by theme.'),
        t.tool(10, t.lead, 'WebFetch', 'Read 32 reviews from App Store Connect'),
        t.tool(1, t.lead, 'Write', 'Drafting replies: 11 of 17', 'running'),
      ],
      live: {
        subagents: [],
        steps: [
          { agent: 'lead', tool: 'Write', summary: 'Drafting replies: 13 of 17' },
          { agent: 'lead', tool: 'Write', summary: 'Drafting replies: 15 of 17' },
          { agent: 'lead', tool: 'Write', summary: 'Drafting replies: 17 of 17' },
          { agent: 'lead', tool: 'Read', summary: 'Checking the drafts for tone' },
        ],
      },
    },
    {
      n: 8,
      title: 'Choose screenshots for the App Store listing',
      column: 'input',
      priority: 2,
      labels: ['Design'],
      kind: 'research',
      created: 300,
      description: 'Five screenshots; lead with the planner or the timers?',
      agent: { state: 'waiting' },
      thread: (t) => [
        t.shot(40, 'planner', 'Candidate 1: planner'),
        t.shot(40, 'timer', 'Candidate 2: Lock Screen timers'),
        t.move(38, 'working', 'input'),
        t.say(38, 'Which should be the first screenshot?', t.lead, {
          options: [
            { label: 'The planner', description: 'Matches the Q4 headline' },
            { label: 'Lock Screen timers', description: 'Most distinctive; nobody else has it' },
          ],
        }),
      ],
    },
    { n: 7, title: 'Teardown: how three planner apps onboard', column: 'inbox', priority: 4, labels: [], kind: 'research', created: 900, description: 'Screens, steps to first value, paywall placement.' },
    { n: 5, title: 'Summarise the churn survey', column: 'done', priority: 3, labels: [], kind: 'research', created: 5000, description: '412 answers.', thread: (t) => [t.say(2200, 'Top reason: “forgot to plan”. A Sunday reminder is the cheapest fix.'), t.move(2100, 'review', 'done', 'user')] },
  ]
}

/* ───────── Delegate ───────── */

function delegateConversation(ago: (m: number) => string): DelegateMessage[] {
  return [
    { id: 'demo-d1', author: 'user', text: 'What’s left before we can ship 3.2?', createdAt: ago(35) },
    {
      id: 'demo-d2',
      author: 'delegate',
      text: 'Three things:\n\n- **KTL-43** (background timer crash) is approved on GitHub and waiting for your review here.\n- **KTL-48** (Live Activity timers) is building; its subagents are on the Dynamic Island views.\n- **KTL-57** needs your OK to upload build 418 to TestFlight.',
      taskRefs: ['demo-ktl-43', 'demo-ktl-48', 'demo-ktl-57'],
      createdAt: ago(35),
    },
    { id: 'demo-d3', author: 'user', text: 'Make the release notes a task and link the product notes', createdAt: ago(31) },
    { id: 'demo-d4', author: 'delegate', text: 'Filed **KTL-47 Write release notes for 3.2** in Inbox with the skills map and Product brain linked. It’ll pick up the write-release-notes skill.', taskRefs: ['demo-ktl-47'], changes: [{ id: 'demo-c1', summary: 'Created KTL-47 in Kettle iOS', state: 'applied' }], createdAt: ago(31) },
    { id: 'demo-d5', author: 'delegate', text: 'KTL-50 is waiting on you: the agent prototyped three planner layouts and wants you to pick one.', taskRefs: ['demo-ktl-50'], update: true, createdAt: ago(12) },
  ]
}

function webDelegateConversation(ago: (m: number) => string): DelegateMessage[] {
  return [
    { id: 'demo-w1', author: 'user', text: 'Make the landing page hero use the new app screenshots', createdAt: ago(140) },
    { id: 'demo-w2', author: 'delegate', text: 'Filed **WEB-14** and started it; it’ll take the screenshots from the 3.2 build.', taskRefs: ['demo-web-14'], createdAt: ago(140) },
    { id: 'demo-w3', author: 'delegate', text: 'WEB-14 is ready for your review: new hero with three app screenshots, and a preview link on the card.', taskRefs: ['demo-web-14'], update: true, createdAt: ago(25) },
  ]
}
