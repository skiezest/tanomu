import type { AgentEvent, AgentRunRequest, DelegateToolResult } from '@shared/bridge'
import { clipReply } from '@shared/delegate-peers'
import { isCheckpoint, nextCheckpoint } from '@shared/columns'
import { explainFailure } from '@shared/fixes'
import { resetPhrase } from '@shared/limits'
import type { AgentRef, Attachment, PermissionOption, QuestionChoices, Status, ThreadEntry } from '@shared/types'
import { newId, now } from '@/state/ids'
import { demoProposal, demoReads } from './demoContext'
import { batchItems, type BatchItem } from './demoReview'
import { isDemo } from '@/features/demo/mode'
import { CLEANUP_ANSWERED, cleansUp, cleanupDone, cleanupSnippet } from './demoSnippets'

type Emit = (event: AgentEvent) => void

/** A task titled like this fails its first run the way Claude Code does when it isn't signed in, so the Sign in button can be tried. */
const SIGNED_OUT = /\bsigned out\b/i
/** A task titled like this finds work outside its scope and asks the Delegate to file it (scop_message_delegate). */
const FOLLOW_UP = /\bfollow-?ups?\b/i
const failedSignedOut = new Set<string>()
const USAGE_LIMIT = /\busage limit\b/i
const failedLimit = new Set<string>()
type Step = { delay: number; run: () => void }

/**
 * A scripted agent for the browser build, so the board and threads can be tried
 * without Claude Code. It walks through the same events the real runner emits:
 * picks the task up, plans, fans out to subagents, posts a screenshot, and moves
 * the card to review. Design-flavoured tasks stop first to ask the user a question,
 * so the "Needs you" flow can be tried too. Returns a function that cancels the run.
 */
export function runDemoAgent(
  request: AgentRunRequest,
  runId: string,
  emit: Emit,
  mode: 'start' | 'reply',
  resolvePrComments?: (keys: string[]) => void,
  /** Messages the task's project's Delegate, as scop_message_delegate does (web.ts names the task). */
  askDelegate?: (task: AgentRunRequest['task'], text: string) => Promise<DelegateToolResult>,
): () => void {
  const { task } = request
  const lead: AgentRef = { id: `lead-${task.id}`, name: 'Tanomu' }
  const entry = (e: ThreadEntry) => emit({ type: 'entry', taskId: task.id, runId, entry: e })
  const update = (entryId: string, patch: Partial<ThreadEntry>) => emit({ type: 'entry-update', taskId: task.id, runId, entryId, patch })
  const agent = (patch: Parameters<Emit>[0] extends never ? never : Extract<AgentEvent, { type: 'agent' }>['patch']) =>
    emit({ type: 'agent', taskId: task.id, runId, patch })
  const reads = (stage: 'explore' | 'verify') => emit({ type: 'reads', taskId: task.id, runId, reads: demoReads(request, stage) })
  const message = (text: string, by: AgentRef = lead, choices?: QuestionChoices) =>
    entry({ kind: 'message', id: newId(), createdAt: now(), author: 'agent', agent: by, text, ...(choices && { choices }) })

  const tool = (by: AgentRef, name: string, summary: string) => {
    const id = newId()
    return {
      start: () => {
        agent({ activity: summary })
        entry({ kind: 'tool', id, createdAt: now(), agent: by, tool: name, summary, state: 'running' })
      },
      finish: () => update(id, { state: 'done' }),
    }
  }

  const columns = request.columns ?? []
  const current = columns.find((s) => s.id === task.statusId)
  // Like main's ticket tools: finished work stops at each checkpoint to the right, starting with this one.
  const checkpoints: Checkpoints = { columns: [], message, entry }
  for (let next = current && isCheckpoint(current) ? current : nextCheckpoint(columns, task.statusId); next; next = nextCheckpoint(columns, next.id)) {
    checkpoints.columns.push(next)
  }

  const steps: Step[] = []
  const at = (delay: number, run: () => void) => steps.push({ delay, run })

  at(0, () => {
    agent({ state: 'running', runId, startedAt: now(), finishedAt: undefined, activity: 'Reading the task' })
    // Like the real runner, every run (a follow-up too) puts the card in Working; a turn of the review conversation doesn't.
    if (!request.inReview) emit({ type: 'status', taskId: task.id, runId, category: 'active' })
  })

  if (!request.inReview && SIGNED_OUT.test(task.title) && !failedSignedOut.has(task.id)) {
    // Like Claude Code signed out: the run fails at once, and the thread offers Sign in, then Start again.
    failedSignedOut.add(task.id)
    at(900, () => {
      entry({ kind: 'event', id: newId(), createdAt: now(), text: 'Claude Code isn’t signed in.', tone: 'danger', fix: { kind: 'claude-sign-in' } })
      agent({ state: 'error', activity: undefined, finishedAt: now() })
      emit({ type: 'status', taskId: task.id, runId, category: 'backlog' })
    })
  } else if (!request.inReview && USAGE_LIMIT.test(task.title) && !failedLimit.has(task.id)) {
    // Like Claude at its usage limit: the run stops, and the thread offers Switch account… (the user picks; Scop never switches by itself).
    failedLimit.add(task.id)
    at(900, () => {
      const { text } = explainFailure(`You’ve hit your limit · resets ${resetPhrase(Date.now() + 84 * 60_000, Date.now())}`)
      entry({ kind: 'event', id: newId(), createdAt: now(), text, tone: 'danger', fix: { kind: 'switch-account', task: task.id } })
      agent({ state: 'error', activity: undefined, finishedAt: now() })
      emit({ type: 'status', taskId: task.id, runId, category: 'backlog' })
    })
  } else if (request.inReview && /annotate|walk me through|explain/i.test(request.prompt) && !isQuestion(request.prompt)) {
    const read = tool(lead, 'Read', 'Read the diff')
    const annotate = tool(lead, 'scop_annotate_diff', 'Annotate the diff')
    at(400, read.start)
    at(1500, read.finish)
    at(1700, annotate.start)
    at(2500, annotate.finish)
    at(2800, () => message('Annotated the diff: a line on each file, and notes on the parts worth a closer look. The one to read first is the purchase in `PaywallViewModel.swift:16`: a failed purchase is still logged as a tap.'))
    at(3000, () => agent({ state: 'done', activity: undefined, finishedAt: now() }))
  } else if (request.inReview && batchItems(request.prompt).length) {
    // Comments from the diff: the demo changes the lines of each that asks for a change, answers each by number, and the threads fill in.
    const items = batchItems(request.prompt)
    const changing = items.some((c) => !c.question)
    const work = tool(lead, changing ? 'Edit' : 'Read', changing ? 'Edit the commented lines' : 'Read the commented lines')
    at(500, work.start)
    at(2600, work.finish)
    at(3000, () => message(`${changing ? 'Done, the diff shows it.' : 'Answers below.'}\n\n${items.map((c) => `${c.ref}: ${c.question ? commentQuestionAnswer(c) : `Changed \`${c.path.split('/').pop()}:${c.start}\` as you asked.`}`).join('\n')}`))
    at(3200, () => agent({ state: 'done', activity: undefined, finishedAt: now() }))
  } else if (request.inReview && isQuestion(request.prompt)) {
    const read = tool(lead, 'Read', 'Read the change')
    at(500, read.start)
    at(1600, read.finish)
    at(2100, () => message(questionAnswer(request.prompt)))
    at(2300, () => agent({ state: 'done', activity: undefined, finishedAt: now() }))
  } else if (request.inReview) {
    // Asked for a change while reviewing: it edits, the diff updates, and the card stays in Review.
    const edit = tool(lead, 'Edit', 'Edit the lines you pointed at')
    at(500, edit.start)
    at(2600, edit.finish)
    at(3000, () => message(`Done: ${changeSummary(request.prompt)} The diff shows it, and the brief is updated.`))
    at(3200, () => agent({ state: 'done', activity: undefined, finishedAt: now() }))
  } else if (mode === 'reply' && CLEANUP_ANSWERED.test(request.prompt)) {
    // The user answered the clean-up snippet: it deletes what they ticked and says what that freed.
    const remove = tool(lead, 'Bash', 'Deleted the folders you picked')
    at(600, remove.start)
    at(2200, remove.finish)
    at(2500, () => message(cleanupDone(request.prompt)))
    at(2700, () => {
      emit({ type: 'status', taskId: task.id, runId, category: 'done' })
      agent({ state: 'done', activity: undefined, finishedAt: now() })
    })
  } else if (mode === 'reply') {
    const read = tool(lead, 'Read', 'Read the latest changes')
    at(900, () => message(`On it. ${replyTo(request.prompt)}`))
    at(1600, read.start)
    at(3200, read.finish)
    at(3800, () => message(`Done. The change is in, and the build is green.${commentAnswers(request.prompt)}`))
    finish(at, emit, task.id, runId, checkpoints)
  } else if (needsPermission(task.title)) {
    // Shows the permission flow: the run pauses on a command until the user answers on the card.
    const explore = tool(lead, 'Bash', 'Ran the test suite')
    const id = newId()
    const command = `git add -A && git commit -m "${task.title.replace(/"/g, '')}"`
    at(700, explore.start)
    at(1900, explore.finish)
    at(2400, () => {
      const options: PermissionOption[] = [
        { label: 'Allow', decision: 'allow' },
        { label: 'Always allow `git` in this project', decision: 'always' },
        { label: 'Deny', decision: 'deny' },
      ]
      message(`May I run this?\n\n\`\`\`sh\n${command}\n\`\`\`\n\nCommit the change on the task's branch.\n\n${options.map((o, i) => `${i + 1}. ${o.label}`).join('\n')}`)
      agent({ state: 'waiting', permission: { id, tool: 'Bash', summary: command, options }, activity: 'Waiting for you' })
      emit({ type: 'status', taskId: task.id, runId, category: 'input' })
      pendingPermissions.set(id, (allowed) => {
        agent({ state: 'running', permission: undefined, activity: allowed ? 'Committing' : undefined })
        emit({ type: 'status', taskId: task.id, runId, category: 'active' })
        window.setTimeout(() => message(allowed ? 'Committed on the task branch. Ready for review.' : 'Okay, I left the change uncommitted. It is ready for review in the worktree.'), 800)
        finish((delay, run) => window.setTimeout(run, delay), emit, task.id, runId, checkpoints, 1600)
      })
    })
  } else if (cleansUp(task.title)) {
    // Shows a snippet: the agent measures what can go and asks which folders to delete, with a Clean up button.
    const measure = tool(lead, 'Bash', 'Measured caches and build folders')
    at(700, measure.start)
    at(2200, measure.finish)
    at(2600, () => entry({ kind: 'message', id: newId(), createdAt: now(), author: 'agent', agent: lead, text: 'Found about 23 GB that is safe to delete. Tick what should go:', snippet: cleanupSnippet() }))
    at(2700, () => {
      emit({ type: 'status', taskId: task.id, runId, category: 'input' })
      agent({ state: 'waiting', activity: undefined, finishedAt: now() })
    })
  } else if (asksFirst(task.title)) {
    const explore = tool(lead, 'Grep', 'Searched the codebase for related views')
    at(700, explore.start)
    at(1900, explore.finish)
    at(2600, () =>
      asksMany(task.title)
        ? message('Which of these team changes should I make? Agents can’t be deleted, so you’d remove the ones you drop.', lead, {
            multiple: true,
            options: [
              { label: 'Standing repo rules', description: 'One rules file every agent reads before it starts' },
              { label: 'Rename and refocus agents', description: 'Names that say what each agent owns' },
              { label: 'QA and screenshots agent', description: 'Checks each change on the simulator and attaches screenshots' },
              { label: 'Disk routine', description: 'A weekly cleanup of build caches and old worktrees' },
            ],
          })
        : message('Before I build this: should it follow the existing design system as is, or do you have a mock in mind?', lead, {
            options: [
              { label: 'Follow the design system', description: 'Reuse the existing components and tokens' },
              { label: 'I’ll send a mock', description: 'Wait for a design before building' },
            ],
          }),
    )
    at(2700, () => {
      emit({ type: 'status', taskId: task.id, runId, category: 'input' })
      agent({ state: 'waiting', activity: undefined, finishedAt: now() })
    })
  } else if (!request.inReview && askDelegate && FOLLOW_UP.test(task.title)) {
    // Finds work outside the task and hands it to the Delegate, as scop_message_delegate does: the exchange lands on the thread.
    const explore = tool(lead, 'Grep', 'Searched the codebase for related views')
    const edit = tool(lead, 'Edit', `Edited ${fileFor(task.title)}`)
    const text = `File a follow-up: Add a retry button to the sync error banner. While working on this task I saw the banner has no way to retry; done when tapping Retry syncs again and the banner hides on success.`
    at(600, () => message('Picking this up. The fix is small; I’ll hand anything outside it to the Delegate.'))
    at(1100, explore.start)
    at(2200, explore.finish)
    at(2500, edit.start)
    at(4200, edit.finish)
    at(4600, () => {
      const id = newId()
      entry({ kind: 'delegate', id, createdAt: now(), agent: lead, text, state: 'waiting' })
      agent({ activity: 'Messaging the Delegate' })
      void askDelegate(task, text).then((result) => {
        const reply = /<delegate-reply>\n([\s\S]*?)\n<\/delegate-reply>/.exec(result.text)?.[1] ?? result.text
        update(id, result.ok ? { state: 'answered', reply: clipReply(reply), ...(result.taskRefs?.length && { taskRefs: result.taskRefs }) } : { state: 'failed', error: result.text })
        message(result.ok ? 'Done. The fix is in, and the Delegate filed the retry button as a follow-up in the Inbox.' : 'Done. The fix is in. The Delegate couldn’t take the follow-up, so here it is: add a retry button to the sync error banner.')
        finish((delay, run) => window.setTimeout(run, delay), emit, task.id, runId, checkpoints, 600)
      })
    })
  } else {
    const ui: AgentRef = { id: newId(), name: 'UI subagent', parentId: lead.id }
    const tests: AgentRef = { id: newId(), name: 'Test subagent', parentId: lead.id }
    const uiSpawn = newId()
    const testSpawn = newId()
    const explore = tool(lead, 'Grep', 'Searched the codebase for related views')
    const edit = tool(ui, 'Edit', `Edited ${fileFor(task.title)}`)
    const build = tool(ui, 'Bash', 'Built the app for iPhone 17 Simulator')
    const testRun = tool(tests, 'Bash', 'Ran 42 snapshot tests')

    at(700, () =>
      message(
        `Picking this up. Plan:\n\n1. Find where this lives in the codebase\n2. Make the change in a worktree on \`scop/${slug(task.title)}\`\n3. Verify in the simulator and with tests\n\nI'll split the UI work and the test pass between two subagents.`,
      ),
    )
    at(1500, explore.start)
    at(2000, () => reads('explore'))
    at(2600, explore.finish)
    at(3000, () => entry({ kind: 'subagent', id: uiSpawn, createdAt: now(), agent: ui, task: `Implement "${task.title}"`, state: 'running' }))
    at(3300, () => entry({ kind: 'subagent', id: testSpawn, createdAt: now(), agent: tests, task: 'Update and run snapshot tests', state: 'running' }))
    at(3800, edit.start)
    at(4300, testRun.start)
    at(5600, edit.finish)
    at(5900, build.start)
    at(7600, build.finish)
    at(7900, () =>
      entry({ kind: 'screenshot', id: newId(), createdAt: now(), agent: ui, source: 'simulator', caption: 'iPhone 17 · after the change', attachment: phoneShot(task.title) }),
    )
    at(8200, () => update(uiSpawn, { state: 'done', result: 'View implemented and previewed on iPhone 17.' }))
    at(8800, testRun.finish)
    at(4600, () => reads('verify'))
    at(9000, () => update(testSpawn, { state: 'done', result: '42 passed, 2 snapshots re-recorded.' }))
    at(9300, () => {
      const proposal = demoProposal(request, lead)
      if (proposal) entry(proposal)
    })
    at(9600, () =>
      message(`Ready for review. The change builds, tests pass, and the screenshot above shows the new screen. Opened a pull request: https://github.com/${isDemo ? 'kettle-app/kettle-ios' : 'scop-demo/app'}/pull/${100 + task.number}`),
    )
    finish(at, emit, task.id, runId, checkpoints)
  }

  // PR comments sent to it are answered and resolved on "GitHub" before it hands back, like scop_pr_reply does.
  const prComments = task.thread.filter((e) => e.kind === 'pr-comment' && e.state === 'sent')
  if (prComments.length) {
    const end = Math.max(...steps.map((step) => step.delay))
    at(end - 200, () => {
      for (const comment of prComments) update(comment.id, { state: 'resolved', reply: 'Done, pushed the fix.' } as Partial<ThreadEntry>)
      resolvePrComments?.(prComments.flatMap((c) => (c.kind === 'pr-comment' ? [c.key] : [])))
    })
  }

  let elapsed = 0
  const timers = steps.map(({ delay, run }) => {
    elapsed = delay
    return window.setTimeout(run, elapsed)
  })
  return () => timers.forEach((timer) => window.clearTimeout(timer))
}

interface Checkpoints {
  columns: Status[]
  message: (text: string) => void
  entry: (e: ThreadEntry) => void
}

function finish(at: (delay: number, run: () => void) => void, emit: Emit, taskId: string, runId: string, { columns, message, entry }: Checkpoints, start = 10_200) {
  let t = start
  for (const status of columns) {
    const points = status.instructions!.split('\n').map((line) => line.replace(/^[-*\d.)\s]+/, '').trim()).filter(Boolean)
    at(t, () => {
      emit({ type: 'status', taskId, runId, category: 'active', statusId: status.id })
      emit({ type: 'agent', taskId, runId, patch: { activity: `Checking ${status.name}`, phase: 'verify' } })
    })
    at(t + 600, () => message(`Working through **${status.name}**:\n\n${points.map((p, i) => `${i + 1}. ${p}`).join('\n')}`))
    at(t + 2600, () => message(`${points.map((p) => `- ✓ ${p}`).join('\n')}`))
    at(t + 3000, () => entry({ kind: 'event', id: newId(), createdAt: now(), text: `Passed ${status.name}`, tone: 'success' }))
    t += 3600
  }
  at(t, () => {
    emit({ type: 'agent', taskId, runId, patch: { state: 'done', activity: undefined, finishedAt: now(), costUsd: 0.42 } })
    emit({ type: 'status', taskId, runId, category: 'review' })
  })
}

/** Demo runs paused on a permission request, by request id. */
const pendingPermissions = new Map<string, (allowed: boolean) => void>()

/** Lets a demo run that was seeded already waiting (the demo workspace) hear the answer too. */
export function awaitDemoPermission(requestId: string, resume: (allowed: boolean) => void) {
  pendingPermissions.set(requestId, resume)
}

export function demoAnswerPermission(_taskId: string, requestId: string, answer: { decision: 'allow' | 'always' | 'deny' }) {
  const resume = pendingPermissions.get(requestId)
  pendingPermissions.delete(requestId)
  resume?.(answer.decision !== 'deny')
}

const needsPermission = (title: string) => /\b(commit|release|deploy|publish)\b/i.test(title)

const asksFirst = (title: string) => /\b(design|copy|icon|widget|paywall|team)\b/i.test(title)
const asksMany = (title: string) => /\bteam\b/i.test(title)

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32)

const fileFor = (title: string) => `${title.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() + w.slice(1)).join('')}View.swift`

/** Answers to review comments (C1, C2…) in the prompt, one line each, the way the Review screen reads them back. */
const commentAnswers = (prompt: string) => {
  const refs = [...prompt.matchAll(/\*\*(C\d+) · `([^`]+)`/g)]
  return refs.length ? `\n\n${refs.map(([, ref, where]) => `${ref}: Done, updated \`${where.split('/').pop()}\`.`).join('\n')}` : ''
}

const replyTo = (prompt: string) => (prompt.length > 80 ? 'Applying your notes now.' : `“${prompt.trim()}” — applying that now.`)

/** A stand-in simulator screenshot: a phone screen drawn as SVG, at an iPhone's 3x pixel size. */
function phoneShot(title: string): Attachment {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1206" height="2622" viewBox="-6 -15 402 874">
  <rect x="-6" y="-15" width="402" height="874" fill="#0b0b0b"/>
  <text x="24" y="120" fill="#f7f7f7" font-family="Inter, system-ui" font-size="30" font-weight="600">${escapeXml(title.split(' ').slice(0, 3).join(' '))}</text>
  <text x="24" y="156" fill="#8e8e8e" font-family="Inter, system-ui" font-size="16">Built by Tanomu · Simulator</text>
  <rect x="24" y="200" width="342" height="220" rx="20" fill="#1b1b1b"/>
  <rect x="44" y="224" width="140" height="12" rx="6" fill="#474747"/>
  <rect x="44" y="248" width="220" height="12" rx="6" fill="#2b2b2b"/>
  <circle cx="195" cy="340" r="44" fill="none" stroke="#4cb782" stroke-width="10" stroke-dasharray="200 80"/>
  <rect x="24" y="444" width="164" height="120" rx="18" fill="#1b1b1b"/>
  <rect x="202" y="444" width="164" height="120" rx="18" fill="#1b1b1b"/>
  <rect x="24" y="740" width="342" height="54" rx="27" fill="#f7f7f7"/>
  <text x="195" y="774" text-anchor="middle" fill="#0b0b0b" font-family="Inter, system-ui" font-size="17" font-weight="600">Continue</text>
</svg>`
  return {
    id: newId(),
    name: 'simulator.png',
    mime: 'image/svg+xml',
    size: svg.length,
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    kind: 'screenshot',
    createdAt: now(),
  }
}

const escapeXml = (text: string) => text.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** A review message that reads as a question gets an answer; anything else is a change to make. */
const isQuestion = (prompt: string) => /\?\s*$/.test(prompt.trim()) || /^(why|what|how|where|when|which|who|is|are|does|do|can|could|should|would)\b/i.test(prompt.trim().split('\n').at(-1) ?? '')

function changeSummary(prompt: string): string {
  const where = prompt.match(/`([^`]+\.[a-z]+)(?::(\d+)(?:-(\d+))?)?`/)
  return where ? `changed \`${where[1].split('/').pop()}${where[2] ? `:${where[2]}` : ''}\` as you asked.` : 'made the change you asked for.'
}

/** The demo's one-line answer to a question asked on a line. */
const commentQuestionAnswer = (c: BatchItem) =>
  `\`${c.path.split('/').pop()}:${c.start}\` is there so the copy is picked once per install; nothing else reads it. Say if you want it changed.`

/** The demo's answer to a review question: points at the file the question names, if it names one. */
function questionAnswer(prompt: string): string {
  const where = prompt.match(/`([^`]+\.[a-z]+)(?::(\d+))?`/)
  const file = where ? `\`${where[1].split('/').pop()}${where[2] ? `:${where[2]}` : ''}\`` : 'the paywall view'
  return `Good question. In ${file} the variant comes from \`PaywallCopy.current\`, which reads the experiment flag once per install, so a user keeps the same copy across launches.\n\nNothing else depends on it. Say if you want it different and I'll change it here.`
}
