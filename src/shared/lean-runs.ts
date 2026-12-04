import { claudeAiRunSettings, type ClaudeAiPick } from './connectors'
import { modelSubagents, normalizeModel, resolveModel, type SubagentDefinition } from './models'
import { isLocalModel } from './local-models'

/**
 * What a task's Claude Code run carries besides the work. Every call of a run re-reads its whole
 * context, so whatever Scop leaves out is saved on each of a task's ~140 calls. Measured in SCP-46
 * (knowledge/research/agent-token-usage.md):
 *
 * - **Add-ons.** The user's own Claude Code setup rides on every call of every session: the
 *   account's claude.ai connectors (~8K tokens), plugins turned on for the user (~5K, mostly
 *   Vercel's skills) and the skills claude.ai adds (~3K). A task gets only what its codebase sets
 *   up, unless its project keeps all of them (Settings › Project). A claude.ai connector
 *   the project uses (Settings › Integrations) loads, and only that one.
 * - **Compaction.** Claude Code may let Opus 5.5's conversation grow to 400K tokens before it
 *   summarises; task runs compact at 250K.
 * - **Subagents.** Claude Code's Explore and general-purpose subagents run on the task's own model;
 *   task runs give them Sonnet 5.5, half of Opus 5.5's price per token.
 */

/** Where a task run compacts its conversation unless Settings say otherwise. */
export const TASK_COMPACT_WINDOW = 250_000

/** Claude Code accepts no window under this. */
export const MIN_COMPACT_WINDOW = 100_000

/** Settings › Agents › Compact at: a window in tokens, or "claude" for Claude Code's own setting. */
export type CompactSetting = number | 'claude'

/** The --autocompact a run gets: Scop's window, unless the user's Claude Code already compacts sooner or they chose its setting. */
export function runCompactWindow(setting: CompactSetting | undefined, claudeWindow: number | undefined): number | undefined {
  if (setting === 'claude') return undefined
  const window = Math.max(MIN_COMPACT_WINDOW, setting ?? TASK_COMPACT_WINDOW)
  return claudeWindow && claudeWindow <= window ? undefined : window
}

/** Claude Code's own window for a model: `modelSettings[model].autoCompactWindow`, else `autoCompactWindow`. */
export function claudeCompactWindow(settings: unknown, model: string): number | undefined {
  if (!isRecord(settings)) return undefined
  const own = isRecord(settings.modelSettings) ? settings.modelSettings[normalizeModel(model)] : undefined
  const value = (isRecord(own) ? own.autoCompactWindow : undefined) ?? settings.autoCompactWindow
  return typeof value === 'number' && value > 0 ? value : undefined
}

/* ───────── Subagents ───────── */

/** What Explore and general-purpose subagents run on unless Settings › Agents › Subagents says otherwise. */
export const DEFAULT_SUBAGENT_MODEL = 'claude-sonnet-5-5'

/** Settings › Agents › Subagents: a model id, or "inherit" for the task's own model. */
export const INHERIT = 'inherit'

/** Input price per million tokens, to tell which model is cheaper. Unknown models count as the dearest. */
const PRICE: Record<string, number> = {
  'claude-haiku-5-5': 0.1,
  'claude-sonnet-5-5': 2,
  'claude-sonnet-5': 2,
  'claude-opus-5-5': 4,
  'claude-opus-5': 5,
  'claude-opus-4-8': 5,
  'claude-fable-5-2': 8,
}
const price = (model: string) => PRICE[normalizeModel(model)] ?? Infinity

/**
 * The model Claude Code's own subagents get in a task run, or undefined to leave them on the task's
 * model: the user chose that, or the task already runs on something as cheap (a Haiku task keeps
 * Haiku subagents).
 */
export function subagentModel(setting: string | undefined, taskModel: string): string | undefined {
  if (setting === INHERIT) return undefined
  const model = normalizeModel(setting || DEFAULT_SUBAGENT_MODEL)
  return price(model) < price(taskModel) ? model : undefined
}

/**
 * Claude Code's Explore agent asks for the task's own model by name, which CLAUDE_CODE_SUBAGENT_MODEL
 * doesn't change, so a task run defines its own: the same read-only search job on a cheaper model,
 * without the repository's CLAUDE.md, as Claude Code's own runs.
 */
export function exploreSubagent(model: string): SubagentDefinition {
  return {
    description:
      'Fast read-only search agent for locating code. Use it to find files by pattern (eg. "src/components/**/*.tsx"), grep for symbols or keywords (eg. "API endpoints"), or answer how something works across the codebase. Say how thorough it should be: "quick", "medium" or "very thorough".',
    prompt: [
      'You are a read-only search agent. Find what you are asked for in the codebase and report it.',
      '',
      'Never create, edit, move or delete files, not even in /tmp, and never run a command that changes anything (no redirects, installs, git add or commit). Use Glob and Grep to find files and text, Read for files you know, and Bash only for reading: ls, find, grep, cat, head, tail, git status, git log, git diff, git show.',
      '',
      'Search in parallel where you can, and match the thoroughness you were given. Stop once you can answer. Report concisely in a regular message: what you found, with file paths and line numbers, and what you could not find.',
    ].join('\n'),
    model,
    disallowedTools: ['Agent', 'Workflow', 'Edit', 'Write', 'NotebookEdit'],
    omitClaudeMd: true,
  }
}

/* ───────── Add-ons ───────── */

/** Project › Add-ons in tasks: only what the codebase sets up (default), or everything the user's Claude Code has. */
export type AddOns = 'codebase' | 'all'

/**
 * The skills claude.ai gives every Claude Code session of the account (Anthropic's document and
 * browser skills), as Claude Code 2.1.327 lists them. Task runs list them by name only: an agent
 * that needs one still sees it, without its long description on every call.
 */
export const CLAUDE_AI_SKILLS = [
  'built-in-browser',
  'chrome-browser',
  'computer-use',
  'deep-research',
  'docs',
  'docx',
  'google-workspace',
  'import-memory',
  'morning',
  'pdf',
  'pptx',
  'skill-creator',
  'xlsx',
].map((name) => `anthropic-skills:${name}`)

/** The plugins a Claude Code settings file turns on (`enabledPlugins`). */
export function enabledPlugins(settings: unknown): string[] {
  if (!isRecord(settings) || !isRecord(settings.enabledPlugins)) return []
  return Object.entries(settings.enabledPlugins)
    .filter(([, on]) => on === true)
    .map(([id]) => id)
}

export interface FoundAddOns {
  /** Plugins the user's own settings turn on, for every session. */
  userPlugins: string[]
  /** Plugins the codebase's own `.claude/settings.json` or `.claude/settings.local.json` turn on. */
  codebasePlugins: string[]
}

/**
 * Claude Code's --settings for a task run: the account's claude.ai connectors off except the ones
 * the project uses, the user's own plugins off unless the codebase turns them on too, claude.ai's
 * skills by name only. Undefined when the project keeps every add-on.
 */
export function taskRunSettings(found: FoundAddOns, keep: AddOns | undefined, claudeAi?: ClaudeAiPick): Record<string, unknown> | undefined {
  if (keep === 'all') return undefined
  const off = found.userPlugins.filter((plugin) => !found.codebasePlugins.includes(plugin))
  return {
    ...claudeAiRunSettings(claudeAi),
    ...(off.length ? { enabledPlugins: Object.fromEntries(off.map((plugin) => [plugin, false])) } : {}),
    skillOverrides: Object.fromEntries(CLAUDE_AI_SKILLS.map((skill) => [skill, 'name-only'])),
  }
}

/**
 * Claude Code's --settings for a Delegate turn. The Delegate files tickets and acts on the board;
 * it never runs a build, a review skill or a workflow. So, measured in SCP-87, it leaves out what
 * a task leaves out (the user's plugins, unless its codebase turns them on; claude.ai's connectors
 * but the project's; claude.ai's skills by name only) and Claude Code's bundled skills too (loop,
 * schedule, claude-api, code-review…). Its codebase's own skills stay, so "use scop-design" still
 * means something when it writes a task. Before: 85 skills listed on every call of every turn.
 */
export function delegateRunSettings(found: FoundAddOns, claudeAi?: ClaudeAiPick): Record<string, unknown> {
  return { ...taskRunSettings(found, 'codebase', claudeAi), disableBundledSkills: true }
}

/* ───────── The Delegate's model ───────── */

/**
 * What the Delegate runs on unless its own model menu says otherwise. It files tickets, reads the
 * board and routes work, which Sonnet 5.5 does well at half of Opus 5.5's price per token (SCP-87).
 */
export const DEFAULT_DELEGATE_MODEL = 'claude-sonnet-5-5'

/** The Delegate's model with none picked for it: Sonnet 5.5, unless Settings' model is already cheaper, or local. */
export function delegateFallbackModel(setting: string | undefined): string {
  const model = resolveModel('claude', undefined, setting) ?? DEFAULT_DELEGATE_MODEL
  return isLocalModel(model) || price(model) < price(DEFAULT_DELEGATE_MODEL) ? model : DEFAULT_DELEGATE_MODEL
}

/* ───────── A task run ───────── */

export interface LeanRun {
  /** --agents: Scop's model subagents, and Explore on the cheaper model. */
  agents: Record<string, SubagentDefinition>
  /** --settings, when add-ons are left out. */
  settings?: Record<string, unknown>
  /** --autocompact. */
  compactWindow?: number
  /** CLAUDE_CODE_SUBAGENT_MODEL, which general-purpose subagents and workflow agents follow. */
  env: Record<string, string>
  /** The model Claude Code's own subagents run on, when it isn't the task's (for the agent's instructions). */
  subagentModel?: string
}

/** Everything Scop adds to a Claude task run to keep it lean, from the user's choices and what their setup already does. */
export function leanRun(
  found: FoundAddOns & { compactWindow?: number },
  choices: { subagentModel?: string; compactAt?: CompactSetting; addOns?: AddOns; claudeAi?: ClaudeAiPick },
  taskModel: string,
): LeanRun {
  // A local run has no Claude to hand work to: its subagents run on the same local model (see localRunEnv), which also sets its window.
  if (isLocalModel(taskModel)) return { agents: {}, settings: taskRunSettings(found, choices.addOns, choices.claudeAi), env: {} }
  const cheaper = subagentModel(choices.subagentModel, taskModel)
  return {
    agents: { ...modelSubagents(), ...(cheaper ? { Explore: exploreSubagent(cheaper) } : {}) },
    settings: taskRunSettings(found, choices.addOns, choices.claudeAi),
    compactWindow: runCompactWindow(choices.compactAt, found.compactWindow),
    env: cheaper ? { CLAUDE_CODE_SUBAGENT_MODEL: cheaper } : {},
    subagentModel: cheaper,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
