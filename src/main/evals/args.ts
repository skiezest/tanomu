import type { Effort } from '@shared/effort'
import { taskRunSettings } from '@shared/lean-runs'
import { JUDGE_SYSTEM_PROMPT, VERDICT_SCHEMA } from './judge'

/**
 * Claude Code's arguments for an eval's two kinds of run. Both are kept apart from the user's own setup, so the
 * setup is the only thing that differs between A and B: no settings but the folder's (there are none), no MCP
 * servers, no claude.ai connectors, no bundled skills, and nothing saved to resume. The prompt goes in on stdin.
 */

/**
 * What an eval's agent may use: reading and searching its folder, writing in it, its skills and a to-do list. No
 * shell, no web and no subagents, so it answers from its setup alone and can't reach beyond its folder; anything that
 * would need a permission is refused, since nobody is there to give it.
 */
export const AGENT_TOOLS = ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Skill', 'TodoWrite']

/** The user's Claude Code add-ons left out, as a task run leaves them out, and Claude Code's bundled skills too. */
export const EVAL_RUN_SETTINGS: Record<string, unknown> = {
  ...taskRunSettings({ userPlugins: [], codebasePlugins: [] }, 'codebase'),
  disableBundledSkills: true,
}

const ISOLATED = ['--strict-mcp-config', '--setting-sources', 'project', '--no-session-persistence', '--settings', JSON.stringify(EVAL_RUN_SETTINGS)]

export function agentArgs({ model, effort, notes }: { model: string; effort?: Effort; notes?: string }): string[] {
  return [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--model', model,
    ...(effort ? ['--effort', effort] : []),
    // Writes inside its folder go through without asking; nothing else can be asked for.
    '--permission-mode', 'acceptEdits',
    '--tools', AGENT_TOOLS.join(','),
    ...ISOLATED,
    ...(notes ? ['--append-system-prompt', notes] : []),
  ]
}

/** The judge: its own short system prompt instead of Claude Code's, no tools, and its reply held to VERDICT_SCHEMA. */
export function judgeArgs({ model, effort }: { model: string; effort?: Effort }): string[] {
  return [
    '-p',
    '--output-format', 'json',
    '--model', model,
    ...(effort ? ['--effort', effort] : []),
    '--tools', '',
    '--system-prompt', JUDGE_SYSTEM_PROMPT,
    '--json-schema', JSON.stringify(VERDICT_SCHEMA),
    ...ISOLATED,
  ]
}
