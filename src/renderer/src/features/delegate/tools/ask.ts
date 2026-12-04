import type { DelegateToolCall, DelegateToolResult } from '@shared/bridge'
import { isInteractive, parseSnippet } from '@shared/snippets'
import { updateReply } from '../reply'
import { fail, ok, type ToolContext } from './lookup'

/** Puts a question with answers to pick from under the Delegate's reply; the user's pick comes back as their next message. */
export function askUser(args: Extract<DelegateToolCall, { tool: 'ask_user' }>['args'], ctx: ToolContext): DelegateToolResult {
  const options = args.options.filter((o) => o.label.trim())
  if (options.length < 2) return fail('Give at least two answers to pick from.')
  updateReply(ctx.turnId, (m) => ({ ...m, ask: { question: args.question.trim(), options, multiple: args.multiple } }))
  return ok('The question is in front of the user with its answers. End your turn now without repeating it; their answer arrives as their next message.')
}

/** Draws a snippet under the Delegate's reply; pressing its button sends the user's answer as their next message. */
export function showSnippet(args: Extract<DelegateToolCall, { tool: 'show_snippet' }>['args'], ctx: ToolContext): DelegateToolResult {
  const parsed = parseSnippet(args.snippet)
  if (!parsed.ok) return fail(`The snippet was not shown: ${parsed.problem} Fix it and call scop_show_snippet again.`)
  const snippet = parsed.value
  updateReply(ctx.turnId, (m) => ({ ...m, snippet }))
  return ok(
    isInteractive(snippet)
      ? 'It is under your reply. End your turn now without repeating what it shows; the user\'s answer arrives as their next message.'
      : 'It is under your reply. Don\'t repeat what it shows in your text.',
  )
}
