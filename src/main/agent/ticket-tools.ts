import type { AgentEvent } from '@shared/bridge'
import { parseGuide } from '@shared/diff-guide'
import { parseMaterial, type ReviewMaterial } from '@shared/review-materials'
import { parseBrief, type BriefBlock, type ReviewBrief } from '@shared/review-brief'
import type { PrCommentRef } from '@shared/pull-requests'
import type { Task } from '@shared/types'
import { isInteractive, parseSnippet } from '@shared/snippets'
import { replyToPrComment } from '../git/pull-requests'
import { checkpointBrief, isCheckpoint, nextCheckpoint } from '@shared/columns'
import { isAbsolute, resolve } from 'node:path'
import { nanoid } from 'nanoid'
import { copyAttachment, copyResult, attachmentPath } from '../files/attachments'
import { captureScreenshot } from '../simulator'
import { reviewChanges } from '../git/review'
import { createEntry, type NewThreadEntry } from './entries'
import { buildNoteProposal } from './note-proposals'
import { readRunNote } from './note-files'
import type { RunContext } from './relay'
import type { ScopToolCall, ToolReply } from './scop-tools'
import { handleStageTool, isStageTool } from '../stage/tools'
import { stage } from '../stage/service'

type Emit = (event: AgentEvent) => void

/** What an agent of a project that skips review hears when it reports the work finished. */
export const FINISHING_REPLY =
  'Noted. This project skips review: when you end your turn, Tanomu runs its approval step and moves the card to Done. If that fails, you get the task back with the reason. Nothing else is needed from you; end your turn now.'

/** Carries out a Scop MCP tool call for a run and returns what the agent sees: text, sometimes with an image. */
export async function handleTicketTool(call: ScopToolCall, run: RunContext, emit: Emit): Promise<string | ToolReply> {
  const addEntry = (fields: NewThreadEntry) => {
    const entry = createEntry(fields, nanoid(), new Date().toISOString())
    emit({ type: 'entry', taskId: run.taskId, runId: run.runId, entry })
  }

  if (isStageTool(call)) {
    return handleStageTool(call, run, (attachment, caption, source) => addEntry({ kind: 'screenshot', agent: run.agent, attachment, caption, source }))
  }

  switch (call.tool) {
    case 'scop_update_status': {
      const { category, note, phase, choices } = call.args
      // The user is reviewing with the agent: its turn happens in Review, and the card waits there for their Approve.
      if (run.inReview) return 'Noted. The card stays in Review while the user reviews it with you; reply in the conversation.'
      const columns = run.columns ?? []
      const current = columns.find((s) => s.id === run.statusId)
      const finishing = category === 'review' || category === 'done'
      const checkpoint = finishing ? nextCheckpoint(columns, run.statusId) : undefined
      // Every task that lands in Review opens on its brief, so the run that finishes writes (or refreshes) it. Asked once, never stuck.
      if (category === 'review' && !checkpoint && !run.skipReview && !run.briefWritten && !run.briefAsked) {
        run.briefAsked = true
        return 'Not yet: write the review brief with scop_review_brief first (what changed, what is risky, what the user should check, with screenshots or tables where they help; refresh it if you changed things since the last one). Then call scop_update_status with "review" and your note again.'
      }
      const asking = category === 'input' && choices?.options.length ? choices : undefined
      if (note?.trim() || asking) addEntry({ kind: 'message', author: 'agent', agent: run.agent, text: note?.trim() || 'Which should I do?', ...(asking && { choices: asking }) })
      if (phase) emit({ type: 'agent', taskId: run.taskId, runId: run.runId, patch: { phase } })
      if (finishing && current && isCheckpoint(current)) addEntry({ kind: 'event', text: `Passed ${current.name}`, tone: 'success' })
      if (checkpoint) {
        run.statusId = checkpoint.id
        emit({ type: 'status', taskId: run.taskId, runId: run.runId, category: 'active', statusId: checkpoint.id })
        return `Not finished yet. ${checkpointBrief(checkpoint)}`
      }
      // Asking stays in the column; anything else leaves the checkpoints behind.
      if (category !== 'active' && category !== 'input') run.statusId = undefined
      emit({ type: 'status', taskId: run.taskId, runId: run.runId, category })
      if (category === 'review' && run.skipReview) return FINISHING_REPLY
      return `The task is now in "${category}".`
    }
    case 'scop_post_update':
      addEntry({ kind: 'message', author: 'agent', agent: run.agent, text: call.args.markdown })
      return 'Posted to the task thread.'
    case 'scop_show_snippet': {
      const parsed = parseSnippet(call.args.snippet)
      if (!parsed.ok) return `The snippet was not shown: ${parsed.problem} Fix it and call scop_show_snippet again.`
      const snippet = parsed.value
      const asks = isInteractive(snippet)
      addEntry({ kind: 'message', author: 'agent', agent: run.agent, text: call.args.note?.trim() ?? '', snippet })
      if (!asks) return 'Shown in the task thread.'
      // Waiting on the answer is a question: the card moves to Needs you, unless the user is reviewing with the agent.
      if (call.args.ask !== false && !run.inReview) {
        emit({ type: 'status', taskId: run.taskId, runId: run.runId, category: 'input' })
        return 'Shown in the task thread, and the task is in Needs you. End your turn now without repeating it; the user\'s answer arrives as their next message.'
      }
      return 'Shown in the task thread. When the user answers it, the answer arrives as their next message.'
    }
    case 'scop_attach_screenshot': {
      const { path, caption, source = 'app' } = call.args
      const file = isAbsolute(path) ? path : resolve(run.cwd, path)
      const attachment = await copyAttachment(run.projectId, file, 'screenshot')
      addEntry({ kind: 'screenshot', agent: run.agent, attachment, caption, source })
      return 'Screenshot attached to the task.'
    }
    case 'scop_attach_result': {
      const { path, caption } = call.args
      const file = isAbsolute(path) ? path : resolve(run.cwd, path)
      const attachment = await copyResult(run.projectId, file)
      if (attachment.kind === 'screenshot') addEntry({ kind: 'screenshot', agent: run.agent, attachment, caption, source: 'app' })
      else addEntry({ kind: 'message', author: 'agent', agent: run.agent, text: caption?.trim() || attachment.name, attachments: [attachment] })
      return 'Attached to the task as part of its result.'
    }
    case 'scop_review_material': {
      const parsed = parseMaterial(call.args)
      if (!parsed.ok) return `Not added: ${parsed.problem}`
      const draft = parsed.value
      const base = { id: nanoid(), title: draft.title, ...(draft.note && { note: draft.note }), createdAt: new Date().toISOString() }
      let material: ReviewMaterial
      switch (draft.kind) {
        case 'diff': {
          const changes = await reviewChanges({ taskId: run.taskId, path: run.cwd, base: draft.base, head: draft.head }).catch((error: unknown) => error as Error)
          if (changes instanceof Error) return `Not added: ${changes.message} Run git fetch if it is a remote branch, or pass a commit id.`
          if (!changes.files.length) return `Not added: ${draft.head} changes nothing on top of ${draft.base}. Check the range.`
          material = { ...base, kind: 'diff', base: draft.base, head: draft.head, repo: run.cwd }
          emit({ type: 'material', taskId: run.taskId, runId: run.runId, material })
          return `Added "${draft.title}": ${changes.files.length} ${changes.files.length === 1 ? 'file' : 'files'} changed. The user opens it from the task page.`
        }
        case 'file': {
          const file = isAbsolute(draft.path) ? draft.path : resolve(run.cwd, draft.path)
          material = { ...base, kind: 'file', attachment: await copyResult(run.projectId, file) }
          break
        }
        case 'link':
          material = { ...base, kind: 'link', url: draft.url }
          break
      }
      emit({ type: 'material', taskId: run.taskId, runId: run.runId, material })
      return `Added "${draft.title}" to the task's review materials.`
    }
    case 'scop_simulator_screenshot': {
      // "booted" lets simctl pick the running simulator when the task has none assigned.
      const udid = call.args.udid || run.simulatorUdid || 'booted'
      stage.action(run.taskId, 'simulator', { kind: 'screenshot' })
      // The agent sees it at point size (its pixels are tap coordinates, and it
      // costs a ninth of the full image); the thread gets the full resolution.
      const shot = await stage.simulators.agentShot(udid)
      const image = { data: shot.data, mimeType: 'image/jpeg' as const }
      const size = `${shot.size.width}×${shot.size.height} points; this image's pixels are what scop_simulator_tap takes`
      if (call.args.attach === false) return { text: `Here is the screen, at ${size}.`, image }
      const attachment = await captureScreenshot(udid, run.projectId)
      addEntry({ kind: 'screenshot', agent: run.agent, attachment, caption: call.args.caption, source: 'simulator' })
      return { text: `Attached to the task (full resolution at ${attachmentPath(attachment.url)}). Here it is at ${size}.`, image }
    }
    case 'scop_review_brief': {
      const parsed = parseBrief(call.args.brief)
      if (!parsed.ok) return `The brief was not saved: ${parsed.problem} Fix it and call scop_review_brief again.`
      const blocks: BriefBlock[] = []
      for (const block of parsed.value.blocks) {
        if (block.type !== 'images') {
          blocks.push(block)
          continue
        }
        const items = []
        for (const item of block.items) {
          const file = isAbsolute(item.path) ? item.path : resolve(run.cwd, item.path)
          items.push({ attachment: await copyAttachment(run.projectId, file, 'screenshot'), ...(item.caption && { caption: item.caption }) })
        }
        blocks.push({ ...block, items })
      }
      const brief: ReviewBrief = { ...parsed.value, blocks, by: 'agent', createdAt: new Date().toISOString() }
      emit({ type: 'brief', taskId: run.taskId, runId: run.runId, brief })
      run.briefWritten = true
      addEntry({ kind: 'event', text: 'Wrote the review brief', tone: 'neutral' })
      return 'Saved. The user sees it first when they open the review.'
    }
    case 'scop_annotate_diff': {
      const parsed = parseGuide(call.args)
      if (!parsed.ok) return `The notes were not saved: ${parsed.problem} Fix it and call scop_annotate_diff again.`
      emit({ type: 'guide', taskId: run.taskId, runId: run.runId, guide: { ...parsed.value, createdAt: new Date().toISOString() } })
      const { files, notes } = parsed.value
      return `Saved ${files.length} file ${files.length === 1 ? 'summary' : 'summaries'} and ${notes.length} ${notes.length === 1 ? 'note' : 'notes'}. They show in the Changes tab, next to the lines.`
    }
    case 'scop_propose_note': {
      const proposal = await buildNoteProposal(call.args, run.maps ?? [], readRunNote)
      addEntry({ kind: 'proposal', agent: run.agent, ...proposal })
      return `Proposed ${proposal.before ? 'an update to' : 'a new note'} ${proposal.mapName}/${proposal.path}. The user accepts or dismisses it in the task; you don't need to wait.`
    }
    case 'scop_pr_reply': {
      const { comment, reply, resolved } = call.args
      const number = Number(comment.replace(/^R/i, ''))
      const ref = run.prComments?.find((c) => c.ref === number)
      if (!ref) throw new Error(`There is no PR comment ${comment} on this task. Use the numbers from the brief (R1, R2…).`)
      await replyToPrComment(ref, reply, resolved)
      const resolvedThread = resolved && ref.source === 'thread'
      emit({ type: 'entry-update', taskId: run.taskId, runId: run.runId, entryId: ref.entryId, patch: { state: resolved ? 'resolved' : 'replied', reply: reply.trim() } })
      return resolvedThread ? `Replied to R${number} and resolved its thread.` : `Replied to R${number} on the pull request.`
    }
    default:
      throw new Error(`Unknown Tanomu tool: ${(call as { tool: string }).tool}`)
  }
}

/** The task's PR comments that went to its agent, for scop_pr_reply. */
export function prCommentRefs(task: Task): PrCommentRef[] {
  const prUrl = task.pr?.url
  if (!prUrl) return []
  return task.thread.flatMap((entry) =>
    entry.kind === 'pr-comment' && entry.state !== 'skipped'
      ? [{ ref: entry.ref, entryId: entry.id, source: entry.source, threadId: entry.threadId, url: entry.url, prUrl }]
      : [],
  )
}
