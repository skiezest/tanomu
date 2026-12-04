import { create } from 'zustand'
import { bridge } from '@/bridge'
import { EMPTY_CODEX_CATALOG, type CodexCatalog } from '@shared/codex-effort'

/** Codex's models and their effort levels, as last read from its files (see shared/codex-effort.ts). */
export const useCodexCatalog = create<CodexCatalog>(() => EMPTY_CODEX_CATALOG)

let reading: Promise<void> | undefined

/** Reads Codex's catalog again: when a Codex picker shows, and each time its menu opens, so a model Codex added since shows its levels. */
export function refreshCodexCatalog(): Promise<void> {
  reading ??= bridge.agent
    .codexCatalog()
    .then((catalog) => useCodexCatalog.setState(catalog, true))
    .catch(() => undefined)
    .finally(() => (reading = undefined))
  return reading
}
