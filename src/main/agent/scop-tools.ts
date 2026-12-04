/**
 * The contract between the Scop MCP server (a child of Claude Code) and the main
 * process. The MCP server validates tool arguments and relays each call over a
 * localhost HTTP endpoint; main turns it into AgentEvents. No Electron imports:
 * this module is bundled into the MCP server, which runs as plain Node.
 */

import type { MaterialArgs } from '@shared/review-materials'
import type { AgentPhase, NoteEdit, QuestionChoices } from '@shared/types'
import type { BrowserStep } from '../stage/args'

/** Name of the MCP server in Claude Code's config; its tools appear as mcp__scop__<tool>. */
export const MCP_SERVER_NAME = 'scop'

/** Environment variables that tell the MCP server where to relay calls. */
export const RELAY_ENV = { url: 'SCOP_RELAY_URL', token: 'SCOP_RUN_TOKEN', mode: 'SCOP_MCP_MODE' } as const

/** Which toolset the MCP server offers: a task agent's ticket tools, or the Delegate's board tools. */
export type McpMode = 'ticket' | 'delegate'

/** "backlog" hands the task back unstarted; "todo" is its retired name, still accepted. */
export const STATUS_CATEGORIES = ['active', 'input', 'review', 'done', 'backlog', 'todo'] as const
export type TicketStatus = (typeof STATUS_CATEGORIES)[number]

export const SCREENSHOT_SOURCES = ['app', 'browser', 'screen', 'simulator'] as const

export type ScopToolCall =
  | { tool: 'scop_update_status'; args: { category: TicketStatus; note?: string; phase?: AgentPhase; choices?: QuestionChoices } }
  | { tool: 'scop_post_update'; args: { markdown: string } }
  | { tool: 'scop_show_snippet'; args: { snippet: unknown; note?: string; ask?: boolean } }
  | { tool: 'scop_attach_screenshot'; args: { path: string; caption?: string; source?: (typeof SCREENSHOT_SOURCES)[number] } }
  | { tool: 'scop_attach_result'; args: { path: string; caption?: string } }
  | { tool: 'scop_review_material'; args: MaterialArgs }
  | { tool: 'scop_simulator_screenshot'; args: { udid?: string; caption?: string; attach?: boolean } }
  | { tool: 'scop_review_brief'; args: { brief: unknown } }
  | { tool: 'scop_annotate_diff'; args: { files?: unknown; notes?: unknown } }
  | { tool: 'scop_propose_note'; args: { map?: string; path: string; content?: string; edits?: NoteEdit[]; reason: string } }
  | { tool: 'scop_pr_reply'; args: { comment: string; reply: string; resolved: boolean } }
  | { tool: 'scop_restart_session'; args: { reason: string } }
  | { tool: 'scop_message_delegate'; args: { message: string } }
  | PermissionToolCall
  | StageToolCall

/** Claude Code's permission prompt, relayed in polls: the first opens the request, later ones pass its id. */
export interface PermissionToolCall {
  tool: 'scop_permission'
  args: { tool_name: string; input: Record<string, unknown>; tool_use_id?: string; requestId?: string }
}

/** The relay's answer to a permission poll that is still waiting on the user. */
export const PERMISSION_PENDING = 'scop:pending:'

/** Claude Code's name for the permission prompt tool. */
export const PERMISSION_TOOL = `mcp__${'scop'}__scop_permission`

/** Tools that drive the task's Stage: its browser, its simulator and a Mac window (see src/main/stage). */
export type StageToolCall =
  | { tool: 'scop_browser_open'; args: { url: string; viewport?: 'desktop' | 'tablet' | 'mobile'; width?: number; height?: number } }
  | { tool: 'scop_browser_click'; args: { x?: number; y?: number; selector?: string; ref?: string; name?: string; double?: boolean } }
  | { tool: 'scop_browser_type'; args: { text: string; selector?: string; ref?: string; name?: string; submit?: boolean; replace?: boolean } }
  | { tool: 'scop_browser_act'; args: { steps: BrowserStep[] } }
  | { tool: 'scop_browser_key'; args: { key: string } }
  | { tool: 'scop_browser_scroll'; args: { dx?: number; dy?: number; x?: number; y?: number } }
  | { tool: 'scop_browser_screenshot'; args: { caption?: string; attach?: boolean } }
  | { tool: 'scop_browser_read'; args: Record<string, never> }
  | { tool: 'scop_simulator_tap'; args: { x: number; y: number; duration?: number; udid?: string; screenshot?: boolean } }
  | { tool: 'scop_simulator_swipe'; args: { fromX: number; fromY: number; toX: number; toY: number; duration?: number; udid?: string; screenshot?: boolean } }
  | { tool: 'scop_simulator_type'; args: { text: string; udid?: string; screenshot?: boolean } }
  | { tool: 'scop_mac_windows'; args: Record<string, never> }
  | { tool: 'scop_mac_open'; args: { window?: number; app?: string; title?: string; requestId?: string } }
  | { tool: 'scop_mac_read'; args: Record<string, never> }
  | { tool: 'scop_mac_screenshot'; args: { caption?: string; attach?: boolean } }
  | { tool: 'scop_mac_click'; args: { x?: number; y?: number; element?: number; button?: 'left' | 'right'; double?: boolean; foreground?: boolean; screenshot?: boolean } }
  | { tool: 'scop_mac_drag'; args: { x: number; y: number; toX: number; toY: number; foreground?: boolean; screenshot?: boolean } }
  | { tool: 'scop_mac_type'; args: { text: string; element?: number; paste?: boolean; foreground?: boolean; screenshot?: boolean } }
  | { tool: 'scop_mac_key'; args: { key: string; foreground?: boolean; screenshot?: boolean } }
  | { tool: 'scop_mac_scroll'; args: { x?: number; y?: number; dx?: number; dy?: number; foreground?: boolean; screenshot?: boolean } }

export type ScopToolName = ScopToolCall['tool']

/** What a tool hands back to the agent: text, and optionally an image it should look at. */
export interface ToolReply {
  text: string
  image?: { data: string; mimeType: 'image/png' | 'image/jpeg' }
}

export interface RelayResponse extends ToolReply {
  ok: boolean
}
