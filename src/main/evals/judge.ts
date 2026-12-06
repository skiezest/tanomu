import type { EvalTest, EvalVerdict } from '@shared/evals'

/**
 * The judge: a separate Claude Code run with no tools that checks one answer against its test's criteria. It never
 * learns which setup the answer came from, so it can't favour the one being tried. Each criterion is a pass or a
 * fail with its evidence, rather than one score out of ten: a checklist says what to fix, and it is steadier from one
 * grading to the next. See knowledge/explore/evals.md.
 */

export const JUDGE_SYSTEM_PROMPT = [
  'You grade the work of an AI agent against a checklist someone wrote for the task it was given.',
  '',
  'For each item on the checklist, in order, decide whether the agent’s answer (and any files it wrote) meets it. Judge only from what is in front of you: the answer and the files. Pass an item only when the work clearly meets it; when you can’t tell, fail it and say what was missing. A longer answer is not a better one.',
  '',
  'For each item give one short sentence of evidence: quote or point to the part of the answer that meets it, or say what is missing or wrong. Then, optionally, one line on the answer as a whole.',
  '',
  'Reply only with the JSON the schema asks for.',
].join('\n')

/** What the judge returns, for Claude Code's --json-schema. */
export const VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    checks: {
      type: 'array',
      description: 'One entry per checklist item, in the checklist’s order.',
      items: {
        type: 'object',
        properties: { pass: { type: 'boolean' }, why: { type: 'string', description: 'One short sentence of evidence.' } },
        required: ['pass', 'why'],
      },
    },
    note: { type: 'string', description: 'One optional line on the answer as a whole.' },
  },
  required: ['checks'],
} as const

/** The judge's prompt: the task as the agent got it, the checklist, then the work. No setup, skill or file of the setup. */
export function judgePrompt(test: Pick<EvalTest, 'prompt' | 'criteria'>, answer: string, wrote: readonly { path: string; content: string }[]): string {
  const sections = [
    '# The task the agent was given',
    test.prompt,
    '# Checklist',
    test.criteria.map((criterion, index) => `${index + 1}. ${criterion}`).join('\n'),
    '# The agent’s final answer',
    answer.trim() || '(The agent gave no answer.)',
  ]
  if (wrote.length) {
    sections.push('# Files the agent wrote', ...wrote.map((file) => `## ${file.path}\n\n\`\`\`\n${file.content}\n\`\`\``))
  }
  return sections.join('\n\n')
}

/** The parts of Claude Code's `--output-format json` result the judge's verdict comes from. */
interface JudgeOutput {
  type?: string
  is_error?: boolean
  subtype?: string
  result?: string
  structured_output?: unknown
  total_cost_usd?: number
  duration_ms?: number
}

/**
 * The verdict from the judge's output: its structured output, else JSON in its text. Items it skipped count as
 * failed, so a short reply never passes a criterion nobody checked. Undefined when there is no verdict to read.
 */
export function parseVerdict(stdout: string, criteria: number): EvalVerdict | undefined {
  const output = resultOf(stdout)
  if (!output || output.is_error) return undefined
  const raw = asVerdict(output.structured_output) ?? asVerdict(jsonIn(output.result ?? ''))
  if (!raw) return undefined
  const checks = Array.from({ length: criteria }, (_, index) => raw.checks[index] ?? { pass: false, why: 'The judge didn’t grade this one.' })
  return { checks, ...(raw.note ? { note: raw.note } : {}), costUsd: output.total_cost_usd, durationMs: output.duration_ms }
}

/** Why the judge failed, from its output, for the result card. */
export function judgeFailure(stdout: string): string | undefined {
  const output = resultOf(stdout)
  return output?.is_error ? output.result || 'The judge’s run failed.' : undefined
}

function asVerdict(value: unknown): { checks: { pass: boolean; why: string }[]; note?: string } | undefined {
  if (!isRecord(value) || !Array.isArray(value.checks)) return undefined
  const checks = value.checks.filter(isRecord).map((check) => ({ pass: check.pass === true, why: typeof check.why === 'string' ? check.why.trim() : '' }))
  const note = typeof value.note === 'string' && value.note.trim() ? value.note.trim() : undefined
  return { checks, note }
}

/** Claude Code's `--output-format json` result: the whole output, or its last result line when something printed before it. */
function resultOf(stdout: string): JudgeOutput | undefined {
  const whole = parse(stdout.trim())
  if (isRecord(whole)) return whole as JudgeOutput
  for (const line of stdout.trim().split('\n').reverse()) {
    const value = parse(line)
    if (isRecord(value) && value.type === 'result') return value as JudgeOutput
  }
  return undefined
}

/** JSON in a reply: all of it, or from its first brace to its last when prose or a fence wraps it. */
function jsonIn(text: string): unknown {
  const whole = parse(text.trim())
  if (whole !== undefined) return whole
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  return start >= 0 && end > start ? parse(text.slice(start, end + 1)) : undefined
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
