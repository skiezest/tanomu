/**
 * The Scop MCP server: a stdio MCP server that Claude Code starts for each run.
 * A task agent gets tools to update its own ticket; the Delegate (SCOP_MCP_MODE
 * "delegate") gets board tools instead. It holds no state; each call is relayed
 * to the Scop main process (see relay.ts).
 * Runs as plain Node (ELECTRON_RUN_AS_NODE), so it must not import Electron.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { DelegateToolCall } from '@shared/bridge'
import { AGENT_PHASES } from '@shared/types'
import { MATERIAL_KINDS } from '@shared/review-materials'
import { SNIPPET_SHAPES, SNIPPET_WHEN } from '@shared/snippets'
import { TASK_MESSAGE_LIMITS } from '@shared/delegate-tasks'
import { registerDelegateTools } from '../delegate/mcp-tools'
import { MCP_SERVER_NAME, PERMISSION_PENDING, RELAY_ENV, SCREENSHOT_SOURCES, STATUS_CATEGORIES, type McpMode, type RelayResponse, type ScopToolCall } from './scop-tools'

const relayUrl = process.env[RELAY_ENV.url]
const token = process.env[RELAY_ENV.token]
const mode: McpMode = process.env[RELAY_ENV.mode] === 'delegate' ? 'delegate' : 'ticket'

async function relay(call: ScopToolCall | DelegateToolCall): Promise<CallToolResult> {
  try {
    if (!relayUrl || !token) throw new Error('missing relay configuration')
    const response = await fetch(relayUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(call),
    })
    const { ok, text, image } = (await response.json()) as RelayResponse
    const content: CallToolResult['content'] = [{ type: 'text', text }]
    if (image) content.push({ type: 'image', data: image.data, mimeType: image.mimeType })
    return { content, isError: !ok }
  } catch (error) {
    return { content: [{ type: 'text', text: `Tanomu is not reachable (${(error as Error).message}).` }], isError: true }
  }
}

/** Answers offered with a question; the user can always type something else or skip. */
const questionChoices = z
  .object({
    options: z
      .array(
        z.object({
          label: z.string().min(1).describe('The answer in a few words, as the user would say it.'),
          description: z.string().optional().describe('One short line on what picking it means.'),
        }),
      )
      .min(2)
      .max(9)
      .describe('Most likely first. Do not add "other" or "skip": the user always has both.'),
    multiple: z.boolean().optional().describe('true when several can apply together ("which of these should I do?").'),
  })
  .describe('With "input": the answers to pick from.')

const server = new McpServer({ name: MCP_SERVER_NAME, version: '0.1.0' })

if (mode === 'delegate') registerDelegateTools(server, relay)
else registerTicketTools(server)

await server.connect(new StdioServerTransport())

function registerTicketTools(server: McpServer) {
  server.registerTool(
    'scop_update_status',
    {
      description:
        'Move your Tanomu task on the board, whose columns say whose move it is. "active" (Working): you are on it. "input" (Needs you): blocked on a question or decision for the user; put the question in the note and the likely answers in `choices`, so the user picks instead of typing, then end your turn. "review" (Review): finished, ready for the user to review. "done": finished and nothing to review. "backlog" (Inbox): put back without finishing. Pass `phase` with "active" when you move from planning to building to verifying.',
      inputSchema: {
        category: z.enum(STATUS_CATEGORIES),
        note: z.string().optional().describe('Markdown shown in the task thread: a summary, or your question for "input".'),
        phase: z.enum(AGENT_PHASES).optional().describe('Where you are in the work, shown on the card: "plan", "build" or "verify".'),
        choices: questionChoices.optional(),
      },
    },
    (args) => relay({ tool: 'scop_update_status', args }),
  )

  server.registerTool(
    'scop_post_update',
    {
      description: 'Post a short markdown progress note to your Tanomu task thread. Use it at milestones: plan, findings, finished parts.',
      inputSchema: { markdown: z.string().min(1) },
    },
    (args) => relay({ tool: 'scop_post_update', args }),
  )

  server.registerTool(
    'scop_show_snippet',
    {
      description: [
        "Show the user a small piece of UI inline in your task's thread, drawn with Tanomu's own components: a checklist with a button, options as cards, a table, a few numbers or a bar chart. You send data, not code. When they press a button (or pick a card), their answer arrives as their next message, listing what they picked.",
        SNIPPET_WHEN,
        SNIPPET_SHAPES,
        'A snippet with a button or options waits for the user: the task moves to Needs you (unless ask is false), so end your turn after showing it.',
      ].join('\n'),
      inputSchema: {
        snippet: z.record(z.string(), z.unknown()).describe('The snippet, as described above.'),
        note: z.string().optional().describe('A line of markdown shown above it: what it is for.'),
        ask: z.boolean().optional().describe('false to keep working while it waits for the user. Defaults to true for a snippet with a button or options.'),
      },
    },
    (args) => relay({ tool: 'scop_show_snippet', args }),
  )

  server.registerTool(
    'scop_attach_result',
    {
      description:
        "Attach your task's end result to its thread so the user can judge it without reading your work: a screen recording of a flow, a screenshot, or a file you produced (PDF, Markdown, text, CSV, JSON, HTML). It is shown at the top of the task while it is in Review.",
      inputSchema: {
        path: z.string().describe('Path to the file, absolute or relative to your working directory. Images, MP4/MOV/WebM videos, PDF, .md, .txt, .csv, .json, .html.'),
        caption: z.string().optional().describe('One line on what it shows.'),
      },
    },
    (args) => relay({ tool: 'scop_attach_result', args }),
  )

  server.registerTool(
    'scop_review_material',
    {
      description:
        "Add a review material to your task: something the user opens to judge the result, listed under it on the task page. A diff of a commit range (one PR of a stack, or one commit), a file you produced, or a link. Use it when the user asks to see part of the work on its own (\"show me the diff of #1809 only\"), and when your work spans several pieces (a stack of PRs: one diff per PR). Adding one with the same title replaces it.",
      inputSchema: {
        kind: z.enum(MATERIAL_KINDS),
        title: z.string().min(1).describe('A few words, shown as its name: "PR #1809 only", "Rebase onto staging".'),
        note: z.string().optional().describe('One line on what to look at in it.'),
        base: z.string().optional().describe('For a diff: the branch or commit it starts from, such as the PR\'s base branch (origin/staging, or the PR below it in a stack).'),
        head: z.string().optional().describe('For a diff: the branch or commit it ends at, such as the PR\'s head branch. The diff shows what head adds on top of where it forks from base.'),
        path: z.string().optional().describe('For a file: its path, absolute or relative to your working directory (the types scop_attach_result takes).'),
        url: z.string().optional().describe('For a link: the http(s) URL.'),
      },
    },
    (args) => relay({ tool: 'scop_review_material', args }),
  )

  server.registerTool(
    'scop_attach_screenshot',
    {
      description: 'Attach an image file (a screenshot of UI you changed) to your Tanomu task thread.',
      inputSchema: {
        path: z.string().describe('Path to a PNG/JPEG image, absolute or relative to your working directory.'),
        caption: z.string().optional(),
        source: z.enum(SCREENSHOT_SOURCES).optional().describe('Where the image comes from. Defaults to "app".'),
      },
    },
    (args) => relay({ tool: 'scop_attach_screenshot', args }),
  )

  server.registerTool(
    'scop_simulator_screenshot',
    {
      description:
        "Screenshot the iOS Simulator once its screen settles. You get it back at the screen's size in points, so its pixels are the x and y scop_simulator_tap takes, and it's attached to the task thread at full resolution (attach false to only look). Build and run the app first.",
      inputSchema: {
        udid: z.string().optional().describe("Simulator UDID. Defaults to the task's simulator, or the booted one."),
        caption: z.string().optional(),
        attach: z.boolean().optional(),
      },
    },
    (args) => relay({ tool: 'scop_simulator_screenshot', args }),
  )

  server.registerTool(
    'scop_review_brief',
    {
      description: [
        "Write the review brief for your change: a short page the user reads before the diff, drawn with Tanomu's own components. Call it once the work is done, right before moving to \"review\"; call it again to replace it.",
        'Be specific to this change. Lead with what the user should look at, not a file inventory. Point risks and checklist items at a path and line so the user can jump straight there.',
        'brief = { headline: one line, summary: 2-3 sentences, blocks: [...] }. Block types:',
        '{ type: "text", title?, markdown }',
        '{ type: "stats", items: [{ label, value, detail? }] } (up to 6, e.g. tests run, screens checked)',
        '{ type: "risks", title?, items: [{ title, detail?, level: "low"|"medium"|"high", path?, line? }] }',
        '{ type: "checklist", title?, items: [{ text, path?, line? }] } (what to check, in order)',
        "{ type: \"files\", title?, items: [{ path, what, risk?: \"low\"|\"medium\"|\"high\" }] } (what each file's change does)",
        '{ type: "bars", title?, unit?, items: [{ label, value: number, detail? }] } (a simple bar chart: timings, sizes, counts)',
        '{ type: "table", title?, columns: string[], rows: string[][] } (e.g. before/after values, states covered)',
        '{ type: "images", title?, items: [{ path, caption? }] } (PNG/JPEG files: screenshots of the result)',
      ].join('\n'),
      inputSchema: { brief: z.record(z.string(), z.unknown()).describe('The brief, as described above.') },
    },
    (args) => relay({ tool: 'scop_review_brief', args }),
  )

  server.registerTool(
    'scop_annotate_diff',
    {
      description: [
        'Annotate your diff so the user can read it quickly in the Changes tab. Call it when you finish (right after scop_review_brief) and whenever the user asks you to explain the change.',
        '`files`: one entry per changed file, in plain words: what this file\'s change does (one line), and its weight: "key" (the heart of the change, read carefully), "normal", or "skim" (mechanical: renames, generated, wiring).',
        '`notes`: short notes pinned to lines of the NEW file (side "old" for removed lines): explain non-obvious logic, say why something is done this way, flag a risk, or ask the user to check something. Annotate the hard parts only, never every line; 1-4 notes for a key file, none for a skim file. Each note is one to three sentences.',
        'A later call replaces the summaries of the files it names and all notes of the files it sends notes for; the rest is kept.',
      ].join('\n'),
      inputSchema: {
        files: z
          .array(z.object({ path: z.string(), summary: z.string(), weight: z.enum(['key', 'normal', 'skim']).optional() }))
          .optional()
          .describe('What each changed file does, with how closely to read it.'),
        notes: z
          .array(
            z.object({
              path: z.string(),
              line: z.number().int().positive(),
              endLine: z.number().int().positive().optional(),
              side: z.enum(['new', 'old']).optional(),
              kind: z.enum(['explain', 'why', 'risk', 'check']).optional(),
              title: z.string().optional(),
              text: z.string(),
            }),
          )
          .optional()
          .describe('Notes on the lines that need explaining.'),
      },
    },
    (args) => relay({ tool: 'scop_annotate_diff', args }),
  )

  server.registerTool(
    'scop_propose_note',
    {
      description:
        "Propose an update to a note in one of the task's linked mind maps, or a new note there, when you learned something durable that the next agent should know (a build quirk, a convention, where something lives). The user sees it as a diff and accepts or dismisses it with one key; nothing changes until they accept. Give either `content` (the whole note) or `edits` (find/replace pairs, each `find` exactly once in the note). Keep notes short and factual.",
      inputSchema: {
        map: z.string().optional().describe('Name of the linked map, as in the context index. Optional when only one map is linked or `path` is absolute.'),
        path: z.string().min(1).describe('The note\'s path inside the map (e.g. "build.md"), or its absolute path from the context index.'),
        content: z.string().optional().describe('The whole note after your change, for a new note or a rewrite.'),
        edits: z
          .array(z.object({ find: z.string().min(1), replace: z.string() }))
          .optional()
          .describe('Find/replace pairs applied in order, for a small change to an existing note.'),
        reason: z.string().min(1).describe('One sentence: what you learned and why it is worth keeping.'),
      },
    },
    (args) => relay({ tool: 'scop_propose_note', args }),
  )

  server.registerTool(
    'scop_pr_reply',
    {
      description:
        'Answer a reviewer\'s comment on your task\'s pull request (the R1, R2… comments Tanomu sends you). Posts your reply on GitHub, in the comment\'s review thread when it has one, and resolves the thread when `resolved` is true. Push your fix before you call it.',
      inputSchema: {
        comment: z.string().min(1).describe('The comment\'s number from the brief, like "R3".'),
        reply: z.string().min(1).describe('One or two sentences: what you changed, or why you didn\'t.'),
        resolved: z.boolean().describe('true when you fixed it (its thread is resolved); false to leave it open for the reviewer.'),
      },
    },
    (args) => relay({ tool: 'scop_pr_reply', args }),
  )

  // Claude Code's permission prompts (--permission-prompt-tool): wait for the user's answer in Scop.
  server.registerTool(
    'scop_restart_session',
    {
      description:
        "Restart your own session to load what only loads when it starts: connectors or MCP servers the user added or turned on after you started (in Tanomu or on claude.ai), or a Claude Code setting they changed. Tanomu ends your run once this turn is over and resumes the same conversation in a new run, which starts with a message telling you to carry on. Use it instead of asking the user to start a new task or restart Tanomu. End your turn right after calling it.",
      inputSchema: {
        reason: z.string().min(1).describe('What the restart is for, as a short phrase shown in the thread: "load the Slack and Notion connectors".'),
      },
    },
    (args) => relay({ tool: 'scop_restart_session', args }),
  )

  server.registerTool(
    'scop_message_delegate',
    {
      description:
        "Message your project's Delegate (the assistant the user talks to about the whole board) and get its reply back as this tool's result. Use it for what belongs on the board rather than in your task: file a follow-up task, ask what another task changed or whether one already covers something, or pass on something the Delegate should know. It can read the board and file, update or start tasks; it cannot answer, approve or allow anything for you, and it never decides for the user. At most two messages per run, one at a time: put everything in one message, and never message it just to say thanks. The user sees the exchange in your task's thread and the Delegate's conversation. Takes as long as the Delegate needs to answer, up to a few minutes.",
      inputSchema: {
        message: z.string().min(1).max(TASK_MESSAGE_LIMITS.messageChars).describe('What you ask or hand over, in a few sentences, with task keys. For a follow-up task: its title, why, and what done looks like. The Delegate sees only this and your task\'s title, not your work.'),
      },
    },
    (args) => relay({ tool: 'scop_message_delegate', args }),
  )

  server.registerTool(
    'scop_permission',
    {
      description: 'Internal: asks the user in Tanomu whether a gated action may run. Called by Claude Code, not by you.',
      inputSchema: { tool_name: z.string(), input: z.record(z.string(), z.unknown()), tool_use_id: z.string().optional() },
    },
    async (args) => {
      let requestId: string | undefined
      for (;;) {
        const result = await relay({ tool: 'scop_permission', args: { ...args, requestId } })
        const text = result.content[0]?.type === 'text' ? result.content[0].text : ''
        if (result.isError || !text.startsWith(PERMISSION_PENDING)) {
          // Scop gone or failed: deny rather than hang.
          return result.isError ? { content: [{ type: 'text', text: JSON.stringify({ behavior: 'deny', message: text || 'Tanomu could not ask the user.' }) }] } : result
        }
        requestId = text.slice(PERMISSION_PENDING.length)
      }
    },
  )

  registerStageTools(server)
}

/**
 * The Stage: the task's own browser (and simulator input), shown live to the
 * user with a marker for every click. Coordinates are CSS pixels of the page's
 * viewport (browser) or points (simulator).
 */
function registerStageTools(server: McpServer) {
  const point = { x: z.number().min(0).optional(), y: z.number().min(0).optional() }
  const element = {
    ref: z.string().optional().describe('Ref of the element from a read or a change report, like e12.'),
    name: z.string().optional().describe('Or the element\'s name as the page shows it: a button\'s label, a field\'s label or placeholder, a link\'s text.'),
    selector: z.string().optional().describe('Or a CSS selector.'),
  }
  const changes = 'Waits for the element to show up and for the page to settle, then answers with what changed on the page, so you rarely need scop_browser_read or a screenshot after it.'
  const typing = {
    text: z.string(),
    ...element,
    submit: z.boolean().optional().describe('Press Enter after typing.'),
    replace: z.boolean().optional().describe('Replace what the field holds instead of adding to it.'),
  }

  server.registerTool(
    'scop_browser_open',
    {
      description:
        "Open a URL in this task's own browser, which the user watches live on the task's Stage, and get the page back as text (elements with refs, then the text). Use it for web work: your dev server (http://localhost:<port>), docs, a deployed preview. Each task has its own browser with its own cookies.",
      inputSchema: {
        url: z.string().min(1).describe('http(s) URL, "localhost:5173", or an absolute path to an HTML file.'),
        viewport: z.enum(['desktop', 'tablet', 'mobile']).optional().describe('desktop 1280x800 (default), tablet 820x1180, mobile 390x844.'),
        width: z.number().int().optional(),
        height: z.number().int().optional(),
      },
    },
    (args) => relay({ tool: 'scop_browser_open', args }),
  )

  server.registerTool(
    'scop_browser_read',
    {
      description:
        'Read the whole page as text: title, URL, every visible interactive element with a ref (e12) and its center point, then the page text. Opening a page and every action already answer with the page or what changed, so you only need this to look again.',
      inputSchema: {},
    },
    () => relay({ tool: 'scop_browser_read', args: {} }),
  )

  server.registerTool(
    'scop_browser_click',
    {
      description: `Click in the browser: an element by ref, name or selector, or x and y in viewport CSS pixels. ${changes}`,
      inputSchema: { ...point, ...element, double: z.boolean().optional().describe('Double-click.') },
    },
    (args) => relay({ tool: 'scop_browser_click', args }),
  )

  server.registerTool(
    'scop_browser_type',
    {
      description: `Type text into a field: the one given by ref, name or selector (clicked first), or the focused one. ${changes}`,
      inputSchema: typing,
    },
    (args) => relay({ tool: 'scop_browser_type', args }),
  )

  server.registerTool(
    'scop_browser_key',
    {
      description: `Press a key or shortcut in the browser: "Enter", "Tab", "Escape", "ArrowDown", "Backspace", "Meta+A". Answers with what changed on the page.`,
      inputSchema: { key: z.string().min(1) },
    },
    (args) => relay({ tool: 'scop_browser_key', args }),
  )

  server.registerTool(
    'scop_browser_scroll',
    {
      description: 'Scroll the page with the mouse wheel. dy > 0 scrolls down (default: most of a screen), dx scrolls sideways; x and y pick the scrolled area (default: the center). Clicking by ref or name scrolls to the element by itself.',
      inputSchema: { dx: z.number().optional(), dy: z.number().optional(), ...point },
    },
    (args) => relay({ tool: 'scop_browser_scroll', args }),
  )

  const step = z.discriminatedUnion('action', [
    z.object({ action: z.literal('click'), ...point, ...element, double: z.boolean().optional() }),
    z.object({ action: z.literal('type'), ...typing }),
    z.object({ action: z.literal('key'), key: z.string().min(1) }),
    z.object({ action: z.literal('scroll'), dx: z.number().optional(), dy: z.number().optional(), ...point }),
    z.object({ action: z.literal('wait'), text: z.string().optional().describe('Wait until this text shows on the page.'), ms: z.number().optional().describe('Or wait this long (at most 10000).') }),
  ])
  server.registerTool(
    'scop_browser_act',
    {
      description:
        'Take several steps in the browser in one call, in order: fill a form and submit it, click through a flow you know. Each step waits for its element to show up and for the page to settle, so later steps can use names of things earlier steps reveal. Answers with a line per step, then what changed on the page; stops at the first step that fails.',
      inputSchema: { steps: z.array(step).min(1).max(20) },
    },
    (args) => relay({ tool: 'scop_browser_act', args }),
  )

  server.registerTool(
    'scop_browser_screenshot',
    {
      description:
        "Screenshot the browser's viewport, attached to the task thread as evidence (pass attach false to only look). Actions already say what changed, so take one for evidence or to check how something looks, not after every step.",
      inputSchema: { caption: z.string().optional(), attach: z.boolean().optional() },
    },
    (args) => relay({ tool: 'scop_browser_screenshot', args }),
  )

  const udid = z.string().optional().describe("Simulator UDID. Defaults to the task's simulator, or the booted one.")
  const simShot = z.boolean().optional().describe('Answer with the screen once it settles, instead of taking a screenshot next.')
  server.registerTool(
    'scop_simulator_tap',
    {
      description:
        "Tap the iOS Simulator at x, y in points: the pixels of the screenshots Tanomu's simulator tools give you. Pass duration (seconds, 0.4 or more) to long-press instead, e.g. for context menus. Pass screenshot true to see the result in the same call. Needs AXe or idb on the Mac.",
      inputSchema: { x: z.number().min(0), y: z.number().min(0), duration: z.number().min(0).max(5).optional(), udid, screenshot: simShot },
    },
    (args) => relay({ tool: 'scop_simulator_tap', args }),
  )

  server.registerTool(
    'scop_simulator_swipe',
    {
      description: 'Swipe on the iOS Simulator from one point to another, in points. duration in seconds (default 0.3). Needs AXe or idb.',
      inputSchema: { fromX: z.number().min(0), fromY: z.number().min(0), toX: z.number().min(0), toY: z.number().min(0), duration: z.number().optional(), udid, screenshot: simShot },
    },
    (args) => relay({ tool: 'scop_simulator_swipe', args }),
  )

  server.registerTool(
    'scop_simulator_type',
    {
      description: 'Type text into the focused field on the iOS Simulator. Needs AXe or idb.',
      inputSchema: { text: z.string().min(1), udid, screenshot: simShot },
    },
    (args) => relay({ tool: 'scop_simulator_type', args }),
  )

  registerMacTools(server)
}

/**
 * A window of another app on this Mac (Screen Sharing to another Mac, an app you
 * built, a native settings window), on the task's Stage with a ghost cursor for
 * every action. Coordinates are pixels of your latest scop_mac_screenshot.
 */
function registerMacTools(server: McpServer) {
  const point = {
    x: z.number().min(0).optional().describe('Pixels from the left of your latest scop_mac_screenshot.'),
    y: z.number().min(0).optional().describe('Pixels from the top of your latest scop_mac_screenshot.'),
  }
  const foreground = z
    .boolean()
    .optional()
    .describe('Act with real input: Tanomu waits for the user to pause, brings the window forward for a moment, then gives them back their app and pointer. Use it when background input had no effect (most often keys).')
  const screenshot = z.boolean().optional().describe('Answer with the window once it settles, instead of taking a screenshot next.')

  server.registerTool(
    'scop_mac_windows',
    {
      description: 'List the windows open on this Mac (id, app, title, size), to pick one for scop_mac_open. Some apps are off limits: terminals, password managers, System Settings, Tanomu and other agents.',
      inputSchema: {},
    },
    () => relay({ tool: 'scop_mac_windows', args: {} }),
  )

  server.registerTool(
    'scop_mac_open',
    {
      description:
        "Put a Mac window on the task's Stage and take control of it: by id from scop_mac_windows, or by app and/or title. The user watches it live. The first time in a project, the user is asked to allow that app. Open the app first if it isn't running (`open -a \"Screen Sharing\"`).",
      inputSchema: {
        window: z.number().int().optional().describe('Window id from scop_mac_windows.'),
        app: z.string().optional().describe('App name, or part of it: "Screen Sharing".'),
        title: z.string().optional().describe('Window title, or part of it.'),
      },
    },
    async (args) => {
      let requestId: string | undefined
      for (;;) {
        const result = await relay({ tool: 'scop_mac_open', args: { ...args, requestId } })
        const text = result.content[0]?.type === 'text' ? result.content[0].text : ''
        if (result.isError || !text.startsWith(PERMISSION_PENDING)) return result
        requestId = text.slice(PERMISSION_PENDING.length)
      }
    },
  )

  server.registerTool(
    'scop_mac_screenshot',
    {
      description:
        "Screenshot the Mac window on your Stage and look at it. Coordinates for the other scop_mac tools are this image's pixels. Pass attach true to also post it to the task thread.",
      inputSchema: { caption: z.string().optional(), attach: z.boolean().optional() },
    },
    (args) => relay({ tool: 'scop_mac_screenshot', args }),
  )

  server.registerTool(
    'scop_mac_read',
    {
      description:
        "List the window's buttons, fields, menus and rows from macOS accessibility, numbered, with their centre in screenshot pixels. Pressing or filling one by number works without moving anything. Remote screens (Screen Sharing) and canvas apps show little: use x and y there.",
      inputSchema: {},
    },
    () => relay({ tool: 'scop_mac_read', args: {} }),
  )

  server.registerTool(
    'scop_mac_click',
    {
      description: 'Click in the Mac window: an element number from scop_mac_read (pressed directly), or x and y from your latest screenshot. Pass screenshot true to see the result in the same call.',
      inputSchema: {
        ...point,
        element: z.number().int().optional().describe('Element number from scop_mac_read.'),
        button: z.enum(['left', 'right']).optional(),
        double: z.boolean().optional().describe('Double-click.'),
        foreground,
        screenshot,
      },
    },
    (args) => relay({ tool: 'scop_mac_click', args }),
  )

  server.registerTool(
    'scop_mac_drag',
    {
      description: 'Drag in the Mac window from x, y to toX, toY (screenshot pixels).',
      inputSchema: { x: z.number().min(0), y: z.number().min(0), toX: z.number().min(0), toY: z.number().min(0), foreground, screenshot },
    },
    (args) => relay({ tool: 'scop_mac_drag', args }),
  )

  server.registerTool(
    'scop_mac_type',
    {
      description:
        "Type text into the Mac window's focused field (click it first), or set an element's value by number from scop_mac_read. paste true puts the text on the clipboard and presses ⌘V instead: best for long text, and for Screen Sharing, which sends the clipboard to the other Mac. The user's clipboard is put back afterwards.",
      inputSchema: {
        text: z.string(),
        element: z.number().int().optional().describe('Element number from scop_mac_read: sets its value directly.'),
        paste: z.boolean().optional(),
        foreground,
        screenshot,
      },
    },
    (args) => relay({ tool: 'scop_mac_type', args }),
  )

  server.registerTool(
    'scop_mac_key',
    {
      description: 'Press a key or shortcut in the Mac window: "Return", "Tab", "Escape", "Down", "cmd+v", "cmd+shift+4", "ctrl+c".',
      inputSchema: { key: z.string().min(1), foreground, screenshot },
    },
    (args) => relay({ tool: 'scop_mac_key', args }),
  )

  server.registerTool(
    'scop_mac_scroll',
    {
      description: 'Scroll the Mac window. dy > 0 scrolls down (default: most of the window), dx sideways, in screenshot pixels; x and y pick the area (default: the centre).',
      inputSchema: { ...point, dx: z.number().optional(), dy: z.number().optional(), foreground, screenshot },
    },
    (args) => relay({ tool: 'scop_mac_scroll', args }),
  )
}
