import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseCodexCatalog, type CodexCatalog } from '@shared/codex-effort'

/** Codex's home: $CODEX_HOME, else ~/.codex. */
const codexHome = () => process.env.CODEX_HOME || join(homedir(), '.codex')

const readText = (path: string) => readFile(path, 'utf8').catch(() => undefined)

/**
 * The models Codex knows with their effort levels, and the model and level its config.toml sets.
 * Read fresh each time (two small files), so a model Codex added since Scop opened shows up.
 */
export async function readCodexCatalog(): Promise<CodexCatalog> {
  const home = codexHome()
  const [models, config] = await Promise.all([readText(join(home, 'models_cache.json')), readText(join(home, 'config.toml'))])
  return parseCodexCatalog(models, config)
}
