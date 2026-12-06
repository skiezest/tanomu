import type { DelegateEvent, DelegateRequest, DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { plainUpdates } from '@shared/delegate-updates'
import { explainFailure } from '@shared/fixes'
import { resetPhrase } from '@shared/limits'
import { toolRefusal } from '@shared/delegate-tools'
import { DELEGATE_SCOPE } from '@shared/product'
import { readCommands, runningKeys, type DemoStep } from './demoCommands'
import { LIBRARIAN_HELP, runDemoLibrarian } from './demoLibrarian'
import { readIntent, type TaskDraft } from './intake'
import { runDemoSetup } from './demoSetup'
import { readPeerAsk, taskAnswer, taskKeyIn } from './demoPeers'
import { setupChoiceSnippet, weekSnippet } from './demoSnippets'

type Emit = (event: DelegateEvent) => void

let failedSignedOut = false
let failedLimit = false
type CallTool = (call: DelegateToolCall) => Promise<DelegateToolResult>

/**
 * A scripted Delegate for the browser build. It reads the message with simple
 * heuristics (see intake.ts) and drives the board through the same tool calls
 * the real Delegate makes, so the UI path is identical; without the board it
 * looks after maps and skills instead (demoLibrarian.ts). Returns a cancel function.
 */
export function runDemoDelegate(request: DelegateRequest, emit: Emit, callTool: CallTool): () => void {
  const { turnId, projectId } = request
  let cancelled = false
  const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))
  const say = (text: string) => emit({ type: 'text', turnId, projectId, text })
  const activity = (text?: string) => emit({ type: 'activity', turnId, projectId, activity: text })

  async function createTasks(drafts: TaskDraft[]) {
    const project = request.projects.find((p) => p.id === request.projectId) ?? request.projects[0]
    let count = 0
    let previous: string | undefined
    const waits: string[] = []
    for (const draft of drafts) {
      activity(`Creating “${draft.title}”`)
      await pause(450)
      if (cancelled) return
      // Asked for "then": it builds on the task before, so it waits for that one to merge.
      const blockedBy = draft.after && previous ? [previous] : undefined
      const result = await callTool({
        tool: 'create_task',
        args: {
          title: draft.title,
          projectKey: project?.key,
          description: brief(draft, request.peer?.text ?? request.text, request.peer && `the ${request.peer.projectName} Delegate’s message`),
          priority: draft.priority,
          labels: draft.labels.filter((label) => project?.labels.includes(label)),
          kind: draft.kind,
          attachments: request.attachments?.map((a) => a.name),
          blockedBy,
        },
      })
      if (!result.ok) continue
      count += 1
      const key = /^Created (\S+)/.exec(result.text)?.[1]
      if (key && blockedBy) waits.push(`${key} waits for ${blockedBy[0]} and starts once it’s merged.`)
      previous = key
    }
    const started = count - waits.length
    say(
      count === 0
        ? 'I couldn’t create those tasks. Is there a project to put them in?'
        : waits.length
          ? `Created ${count} tasks and started ${started === 1 ? 'the first' : `${started} of them`}. ${waits.join(' ')}`
          : `Created ${count === 1 ? 'a task' : `${count} tasks`} and started ${count === 1 ? 'its agent' : 'their agents'}. I’ll bring any questions back here.`,
    )
  }

  async function reportStatus() {
    activity('Looking at the board')
    await pause(500)
    const result = await callTool({ tool: 'get_state', args: { focus: 'board', projectKey: request.projects.find((p) => p.id === request.projectId)?.key } })
    say(result.text)
  }

  /** Commands run one tool call each; what they changed shows as rows under the reply. */
  async function runCommands(steps: DemoStep[]) {
    const notes: string[] = []
    let changed = false
    for (const step of steps) {
      if (cancelled) return
      if ('stopMatching' in step) {
        activity(step.stopMatching ? `Finding agents on “${step.stopMatching}”` : 'Finding running agents')
        await pause(350)
        const listing = await callTool({ tool: 'get_state', args: { focus: 'board', search: step.stopMatching || undefined } })
        const keys = runningKeys(listing.text)
        if (!keys.length) {
          notes.push(`Nothing is running${step.stopMatching ? ` on ${step.stopMatching}` : ''}.`)
          continue
        }
        activity(`Stopping ${keys.join(', ')}`)
        await pause(350)
        await callTool({ tool: 'task_action', args: { taskKeys: keys, action: 'stop' } })
        changed = true
        continue
      }
      activity(describe(step.call))
      await pause(380)
      const result = await callTool(step.call)
      if (step.call.tool === 'get_state') notes.push(result.text)
      else if (!result.ok) notes.push(result.text)
      else if (/confirm/i.test(result.text)) notes.push('That needs your confirmation below.')
      else changed = true
    }
    say([changed ? 'Done.' : '', ...notes].filter(Boolean).join(' ') || 'Done.')
  }

  /** Another project's Delegate asked something: answer about a task it names, or file the work it hands over. */
  async function answerPeer(text: string) {
    const key = taskKeyIn(text)
    const intent = readIntent(text)
    if (key) {
      activity(`Reading ${key}`)
      await pause(500)
      const result = await callTool({ tool: 'get_state', args: { focus: 'task', taskKey: key } })
      return say(result.ok ? taskAnswer(result.text) : `There’s no ${key} here.`)
    }
    if (intent.kind === 'tasks') return createTasks(intent.tasks.slice(0, 1))
    await reportStatus()
  }

  /** A task's agent asked: file the follow-up it names, parked in the Inbox, or answer about the board. */
  async function answerTask(message: NonNullable<DelegateRequest['task']>) {
    const title = followUpTitle(message.text)
    if (!title) return reportStatus()
    activity(`Creating “${title}”`)
    await pause(600)
    if (cancelled) return
    const project = request.projects.find((p) => p.id === request.projectId)
    const result = await callTool({
      tool: 'create_task',
      args: { title, projectKey: project?.key, description: `${message.taskKey}’s agent asked for this follow-up:\n\n> ${message.text}`, start: false },
    })
    const key = /^Created (\S+)/.exec(result.text)?.[1]
    say(result.ok && key ? `Filed ${key} “${title}” for ${message.taskKey}, parked in the Inbox until you start it.` : result.text)
  }

  /** Messages another project's Delegate, as the real one does with scop_message_delegate. */
  async function askPeer(ask: { projectKey: string; message: string }) {
    const name = request.projects.find((p) => p.key === ask.projectKey)?.name ?? ask.projectKey
    activity(`Asking the ${name} Delegate`)
    const result = await callTool({ tool: 'message_delegate', args: ask })
    say(result.ok ? `Here’s what the ${name} Delegate says.` : result.text)
  }

  void (async () => {
    activity('Thinking')
    await pause(700)
    if (cancelled) return
    if (request.task) {
      await answerTask(request.task)
      if (!cancelled) emit({ type: 'done', turnId, projectId })
      return
    }
    if (request.peer) {
      await answerPeer(request.peer.text)
      if (!cancelled) emit({ type: 'done', turnId, projectId })
      return
    }
    const updates = request.updates ?? []
    // Woken by Scop for task updates alone: say what happened, as the real Delegate would.
    if (updates.length && !request.text.trim()) {
      const review = request.setup && updates.some((u) => u.kind === 'review')
      say(plainUpdates(updates) + (review ? ' Open the review from the card below and press A to approve it, or reply there to ask for changes.' : ''))
      emit({ type: 'done', turnId, projectId })
      return
    }
    // "…signed out…" once: the turn fails the way it does when Claude Code isn't signed in, so its Sign in and Ask again can be tried.
    if (/\bsigned out\b/i.test(request.text) && !failedSignedOut) {
      failedSignedOut = true
      emit({ type: 'done', turnId, projectId, error: 'Claude Code isn’t signed in.', fix: { kind: 'claude-sign-in' } })
      return
    }
    // "…limit…" once: the turn stops on a usage limit, as Claude Code's does, so its Switch account… can be tried.
    if (/\blimits?\b/i.test(request.text) && !failedLimit) {
      failedLimit = true
      const { text, fix } = explainFailure(`You’ve hit your limit · resets ${resetPhrase(Date.now() + 84 * 60_000, Date.now())}`)
      emit({ type: 'done', turnId, projectId, error: text, ...(fix && { fix }) })
      return
    }
    // Without the board it looks after the project's maps and skills, and changes the settings it may.
    if (DELEGATE_SCOPE === 'maps') {
      const kit = { say, activity, pause, callTool, cancelled: () => cancelled }
      if (!(await runDemoLibrarian(request, kit)) && !cancelled) {
        const commands = readCommands(request.text)
        const allowed = commands?.every((step) => 'call' in step && !toolRefusal(step.call, 'maps'))
        if (commands && allowed) await runCommands(commands)
        else say(LIBRARIAN_HELP)
      }
      if (!cancelled) emit({ type: 'done', turnId, projectId })
      return
    }
    if (updates.length) say(`Also: ${plainUpdates(updates)}`)
    if (request.setup && (await runDemoSetup(request, { say, activity, pause, callTool, cancelled: () => cancelled }))) {
      if (!cancelled) emit({ type: 'done', turnId, projectId })
      return
    }
    const commands = readCommands(request.text)
    const intent = readIntent(request.text)
    const peerAsk = readPeerAsk(request.text, request.projects, projectId)
    if (peerAsk) await askPeer(peerAsk)
    else if (/\bask me\b/i.test(request.text)) {
      say('A couple of ways to take this.')
      await callTool({
        tool: 'ask_user',
        args: {
          question: 'Which should I set up first?',
          options: [
            { label: 'Board columns', description: 'Statuses and their agent instructions' },
            { label: 'Mind maps', description: 'Link the codebase skills as context' },
            { label: 'Machines', description: 'Pair the Mac mini so tasks can run there' },
          ],
        },
      })
    } else if (/\b(this week|my week|stats)\b/i.test(request.text)) {
      // A snippet that only shows something: numbers and bars under the reply.
      activity('Looking at the board')
      await pause(500)
      say('Here’s how the week went.')
      await callTool({ tool: 'show_snippet', args: { snippet: weekSnippet() } })
    } else if (/\b(snippet|how should agents work)\b/i.test(request.text)) {
      // A snippet that asks: options as cards; clicking one is the answer.
      say('One setting decides how tasks run here.')
      await callTool({ tool: 'show_snippet', args: { snippet: setupChoiceSnippet(request.projects.find((p) => p.id === projectId)?.name) } })
    } else if (/^(Worktree per task|Shared checkout|Ask each time)\b/.test(request.text)) {
      say(`Done: new tasks in this project use “${request.text.trim()}”.`)
    } else if (commands) await runCommands(commands)
    else if (intent.kind === 'tasks') await createTasks(intent.tasks)
    else if (intent.kind === 'status') await reportStatus()
    else say('Tell me what needs doing (“Fix the onboarding crash”) or what to change (“Switch to light mode”), and I’ll take it from there.')
    if (!cancelled) emit({ type: 'done', turnId, projectId })
  })()

  return () => {
    cancelled = true
  }
}

function describe(call: DelegateToolCall): string {
  switch (call.tool) {
    case 'update_settings':
      return 'Changing settings'
    case 'manage_project':
      return call.args.action === 'create' ? 'Creating the project' : 'Updating the project'
    case 'get_state':
      return 'Looking at the board'
    default:
      return 'Working'
  }
}

function brief(draft: TaskDraft, message: string, source = 'your message'): string {
  const quote = message
    .trim()
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
  return `${draft.title}.\n\nFiled by the Delegate from ${source}:\n\n${quote}`
}

/** "File a follow-up: Add a retry button. Why…" → "Add a retry button". */
export function followUpTitle(text: string): string | undefined {
  const title = /follow-?up(?: task)?\s*:\s*([^.\n]+)/i.exec(text)?.[1]?.trim()
  return title ? title[0].toUpperCase() + title.slice(1) : undefined
}
