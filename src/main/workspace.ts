import { constants } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { normalizePermissionMode, type Project, type Settings, type Status, type Workspace } from '@shared/types'
import type { AddOns } from '@shared/lean-runs'
import type { AreaHandlers } from './ipc-contract'
import { JsonFile } from './json-file'
import { userDataPath } from './paths'

/** The settings the main process acts on itself, with fallbacks for a first run. */
export type MainSettings = Pick<Settings, 'permissionMode' | 'model' | 'codexModel' | 'codexEffort' | 'delegateModel' | 'effort' | 'delegateEffort' | 'subagentModel' | 'compactAt' | 'localModels' | 'accounts' | 'activeAccountId'> &
  Required<Pick<Settings, 'provider'>> & {
    /** The CLIs by name, never a path: Tanomu runs its own Claude Code, else the one on the login PATH (agent/claude-path.ts). */
    claudePath: string
    codexPath: string
  }

const FALLBACK_SETTINGS: MainSettings = { provider: 'claude', claudePath: 'claude', codexPath: 'codex', permissionMode: 'auto' }

/**
 * The workspace document (projects, tasks, settings) in userData/workspace.json.
 * The renderer owns the data; main keeps the last loaded/saved copy so agent runs
 * can read settings and project keys without asking the renderer.
 */
export function createWorkspaceStore() {
  const file = new JsonFile<Workspace>(userDataPath('workspace.json'))
  let current: Workspace | null = null
  const saved = new Set<() => void>()

  const handlers: AreaHandlers<'workspace'> = {
    async load() {
      current = await file.read()
      // The renderer gives conversations from before each project had its own Delegate a project on load; keep the file as it was, once.
      if (current?.delegate?.some((message) => !message.projectId) || current?.delegateHistory?.some((conversation) => !conversation.projectId)) {
        await copyFile(file.path, userDataPath('workspace.before-project-delegates.json'), constants.COPYFILE_EXCL).catch(() => undefined)
      }
      return current
    },
    async save(workspace) {
      current = workspace
      await file.write(workspace)
      for (const listener of saved) listener()
    },
  }

  return {
    handlers,
    /** Called after each save, once settings() and project() return what was saved. */
    onSave(listener: () => void): () => void {
      saved.add(listener)
      return () => saved.delete(listener)
    },
    settings(): MainSettings {
      const settings = current?.settings
      return {
        provider: settings?.provider ?? FALLBACK_SETTINGS.provider,
        claudePath: FALLBACK_SETTINGS.claudePath,
        codexPath: FALLBACK_SETTINGS.codexPath,
        codexModel: settings?.codexModel,
        codexEffort: settings?.codexEffort,
        permissionMode: normalizePermissionMode(settings?.permissionMode),
        model: settings?.model,
        delegateModel: settings?.delegateModel,
        effort: settings?.effort,
        delegateEffort: settings?.delegateEffort,
        subagentModel: settings?.subagentModel,
        compactAt: settings?.compactAt,
        accounts: settings?.accounts,
        activeAccountId: settings?.activeAccountId,
        localModels: settings?.localModels,
      }
    },
    /** The whole workspace as last loaded or saved: its tasks and their worktrees, for the disk clean-up. */
    snapshot(): Workspace | null {
      return current
    },
    /** A project as last saved (its Claude account, for runs). */
    project(projectId: string): Project | undefined {
      return current?.projects.find((project) => project.id === projectId)
    },
    projectKey(projectId: string): string | undefined {
      return current?.projects.find((project) => project.id === projectId)?.key
    },
    /** Which of the user's Claude Code add-ons the project's tasks load (see shared/lean-runs.ts). */
    addOns(projectId: string): AddOns | undefined {
      return current?.projects.find((project) => project.id === projectId)?.addOns
    },
    /** The project's columns as last saved, so a running agent follows steps edited after it started. */
    columns(projectId: string): Status[] | undefined {
      return current?.projects.find((project) => project.id === projectId)?.statuses
    },
  }
}

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>
