/** One-line, human descriptions of Claude Code tool calls for thread rows and card activity. */

export interface ToolDescription {
  /** "Read ContentView.swift", "Ran xcodebuild test" */
  summary: string
  /** The full path, command or URL, shown when the row is expanded. */
  detail?: string
}

type Input = Record<string, unknown>

export function describeToolUse(name: string, input: Input): ToolDescription {
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : undefined)

  switch (name) {
    case 'Read':
      return onFile('Read', text('file_path'))
    case 'Write':
      return onFile('Wrote', text('file_path'))
    case 'Edit':
      return onFile('Edited', text('file_path'))
    case 'MultiEdit': {
      const edits = Array.isArray(input.edits) ? input.edits.length : 0
      const described = onFile('Edited', text('file_path'))
      return edits > 1 ? { ...described, summary: `${described.summary} (${edits} changes)` } : described
    }
    case 'NotebookEdit':
      return onFile('Edited', text('notebook_path'))
    case 'Bash': {
      const command = text('command') ?? ''
      return { summary: `Ran ${commandGist(command)}`, detail: command }
    }
    case 'Grep':
      return { summary: `Searched for “${clip(text('pattern') ?? '', 40)}”`, detail: text('path') }
    case 'Glob':
      return { summary: `Listed ${clip(text('pattern') ?? 'files', 50)}`, detail: text('path') }
    case 'WebFetch':
      return { summary: `Fetched ${hostOf(text('url'))}`, detail: text('url') }
    case 'WebSearch':
      return { summary: `Searched the web for “${clip(text('query') ?? '', 40)}”` }
    case 'TodoWrite':
      return { summary: 'Updated the plan' }
    case 'mcp__scop__scop_show_snippet':
      return { summary: 'Showed a snippet' }
    case 'mcp__scop__scop_restart_session':
      return { summary: 'Asked to restart its session', detail: text('reason') }
    default:
      return describeStageTool(name, input) ?? describeOther(name)
  }
}

/** The Stage tools read as what happened on the Stage. */
function describeStageTool(name: string, input: Input): ToolDescription | undefined {
  const value = (key: string) => input[key] as string | number | undefined
  const target = () => (value('name') ? `“${value('name')}”` : value('ref') ? `${value('ref')}` : value('selector') ? `${value('selector')}` : `${value('x')}, ${value('y')}`)
  switch (name) {
    case 'mcp__scop__scop_browser_open':
      return { summary: `Opened ${clip(String(value('url') ?? 'a page').replace(/^https?:\/\//, ''), 40)}`, detail: String(value('url') ?? '') }
    case 'mcp__scop__scop_browser_read':
      return { summary: 'Read the page' }
    case 'mcp__scop__scop_browser_click':
      return { summary: `Clicked ${clip(target(), 40)}` }
    case 'mcp__scop__scop_browser_type':
      return { summary: `Typed “${clip(String(value('text') ?? ''), 32)}”` }
    case 'mcp__scop__scop_browser_key':
      return { summary: `Pressed ${value('key')}` }
    case 'mcp__scop__scop_browser_scroll':
      return { summary: 'Scrolled the page' }
    case 'mcp__scop__scop_browser_act': {
      const steps = Array.isArray(input.steps) ? (input.steps as { action?: string }[]) : []
      return { summary: `Took ${steps.length} step${steps.length === 1 ? '' : 's'} in the page`, detail: steps.map((step) => step.action).join(', ') }
    }
    case 'mcp__scop__scop_browser_screenshot':
      return { summary: 'Took a screenshot of the page' }
    case 'mcp__scop__scop_simulator_tap':
      return { summary: `${Number(value('duration') ?? 0) >= 0.4 ? 'Long-pressed' : 'Tapped'} the simulator at ${value('x')}, ${value('y')}` }
    case 'mcp__scop__scop_simulator_swipe':
      return { summary: 'Swiped on the simulator' }
    case 'mcp__scop__scop_simulator_type':
      return { summary: `Typed “${clip(String(value('text') ?? ''), 32)}” in the simulator` }
    case 'mcp__scop__scop_mac_windows':
      return { summary: 'Listed the Mac’s windows' }
    case 'mcp__scop__scop_mac_open':
      return { summary: `Opened ${clip(String(value('app') ?? value('title') ?? `window ${value('window') ?? ''}`), 40)} on the Stage` }
    case 'mcp__scop__scop_mac_read':
      return { summary: 'Read the window' }
    case 'mcp__scop__scop_mac_screenshot':
      return { summary: 'Looked at the window' }
    case 'mcp__scop__scop_mac_click':
      return { summary: `Clicked ${value('element') !== undefined ? `element ${value('element')}` : `${value('x')}, ${value('y')}`} in the window` }
    case 'mcp__scop__scop_mac_drag':
      return { summary: 'Dragged in the window' }
    case 'mcp__scop__scop_mac_type':
      return { summary: `${input.paste ? 'Pasted' : 'Typed'} “${clip(String(value('text') ?? ''), 32)}” in the window` }
    case 'mcp__scop__scop_mac_key':
      return { summary: `Pressed ${value('key')} in the window` }
    case 'mcp__scop__scop_mac_scroll':
      return { summary: 'Scrolled the window' }
    default:
      return undefined
  }
}

function onFile(verb: string, path: string | undefined): ToolDescription {
  return { summary: `${verb} ${path ? basename(path) : 'a file'}`, detail: path }
}

/** MCP tools are named mcp__<server>__<tool>. */
function describeOther(name: string): ToolDescription {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(name)
  return { summary: mcp ? `Used ${mcp[2]} (${mcp[1]})` : `Used ${name}` }
}

/**
 * The recognisable head of a shell command: "cd App && xcodebuild test -scheme X"
 * becomes "xcodebuild test". The full command stays in the row's detail.
 */
function commandGist(command: string): string {
  const steps = command.split(/&&|\|\||;|\||\n/).map((step) => step.trim()).filter(Boolean)
  const main = steps.find((step) => !/^(cd|export|source)\s/.test(step)) ?? steps[0] ?? ''
  const words = main.split(/\s+/)
  const firstOption = words.findIndex((word, index) => index > 0 && /^[-'"$<>]/.test(word))
  return clip(words.slice(0, firstOption === -1 ? 4 : Math.min(firstOption, 4)).join(' '), 48)
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function hostOf(url: string | undefined): string {
  return url && URL.canParse(url) ? new URL(url).host : 'a page'
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}
