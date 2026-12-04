import type { ExternalSession } from '@shared/sessions'

/** Sessions the browser preview offers to import, standing in for the Mac's Claude Code and Codex history. */
export function demoSessions(): ExternalSession[] {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
  return [
    {
      tool: 'claude',
      id: 'demo-claude-1',
      title: 'Streak widget shows yesterday after midnight',
      cwd: '~/Developer/kettle-ios/.claude/worktrees/streak-widget',
      branch: 'alex/streak-widget-midnight',
      inWorktree: true,
      startedAt: ago(190),
      updatedAt: ago(42),
      prompts: [
        'The streak widget still shows yesterday’s count for a few minutes after midnight. Find out why and fix it.',
        'Good find. Reload the timeline at midnight instead of polling, and add a test for the date math.',
      ],
      lastReply: 'The timeline now reloads at the next midnight. Tests pass; I haven’t checked the widget on the simulator yet.',
      resumable: true,
      live: false,
    },
    {
      tool: 'codex',
      id: 'demo-codex-1',
      title: 'Translate the new paywall strings',
      cwd: '~/Developer/kettle-ios',
      branch: 'alex/paywall-copy',
      startedAt: ago(60 * 26),
      updatedAt: ago(60 * 25),
      prompts: ['Translate the strings added for the new paywall into every supported language.'],
      lastReply: 'French, German and Spanish are done. Japanese and Korean are left.',
      resumable: true,
      live: false,
    },
  ]
}
