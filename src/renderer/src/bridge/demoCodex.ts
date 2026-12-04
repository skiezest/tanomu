import type { CodexCatalog } from '@shared/codex-effort'

/** The preview's Codex: two models whose levels differ, and no config.toml of its own. */
export const DEMO_CODEX_CATALOG: CodexCatalog = {
  model: 'gpt-5.6-terra',
  models: [
    {
      slug: 'gpt-5.6-terra',
      label: 'GPT-5.6-Terra',
      defaultLevel: 'medium',
      levels: [
        { effort: 'low', description: 'Fast responses with lighter reasoning' },
        { effort: 'medium', description: 'Balances speed and reasoning depth for everyday tasks' },
        { effort: 'high', description: 'Greater reasoning depth for complex problems' },
        { effort: 'xhigh', description: 'Extra high reasoning depth for complex problems' },
        { effort: 'max', description: 'Maximum reasoning depth for the hardest problems' },
        { effort: 'ultra', description: 'Maximum reasoning with automatic task delegation' },
      ],
    },
    {
      slug: 'gpt-5.6-luna',
      label: 'GPT-5.6-Luna',
      defaultLevel: 'medium',
      levels: [
        { effort: 'low', description: 'Fast responses with lighter reasoning' },
        { effort: 'medium', description: 'Balances speed and reasoning depth for everyday tasks' },
        { effort: 'high', description: 'Greater reasoning depth for complex problems' },
        { effort: 'xhigh', description: 'Extra high reasoning depth for complex problems' },
      ],
    },
  ],
}
