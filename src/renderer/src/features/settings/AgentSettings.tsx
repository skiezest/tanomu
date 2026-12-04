import { useEffect } from 'react'
import { DEFAULT_CLAUDE_MODEL, SET_UP_LOCAL, modelChoices, resolveModel } from '@shared/models'
import { DEFAULT_EFFORT, EFFORTS, effortsFor, isAnyEffort, pickedEffort, runEffort } from '@shared/effort'
import { codexEffortLabel, codexEffortOptions, codexRunEffort, codexShownEffort } from '@shared/codex-effort'
import { DEFAULT_SUBAGENT_MODEL, INHERIT, TASK_COMPACT_WINDOW, type CompactSetting } from '@shared/lean-runs'
import { prReviewModeOf, type PrReviewMode } from '@shared/pull-requests'
import { runningModels } from '@shared/local-models'
import { normalizePermissionMode, type AgentProvider, type Settings } from '@shared/types'
import { Badge, Input, Segmented, Select, Spinner, type MenuItem } from '@/ds'
import { useScop } from '@/state/store'
import { useLocalModels } from '@/state/localModels'
import { refreshCodexCatalog, useCodexCatalog } from '@/features/board/codexCatalog'
import { ConnectActions, useAgentCheck } from '@/features/guide'
import { LocalModelsGroup } from './LocalModels'
import { openLocalModels } from './openLocalModels'
import { Group, Page, Row } from './SettingsView'

const permissionModes: MenuItem<Settings['permissionMode']>[] = [
  { value: 'ask', label: 'Ask for approval', description: 'Edits and commands wait for your OK' },
  { value: 'auto', label: 'Auto', description: 'Edits go through; commands ask first' },
  { value: 'full', label: 'Full autonomy', description: 'Never asks. For work you’d leave unattended' },
]

const prReviewModes: MenuItem<PrReviewMode>[] = [
  { value: 'auto', label: 'Fix automatically', description: 'The agent fixes, pushes and replies' },
  { value: 'ask', label: 'Ask me', description: 'Each comment waits for your Fix or Skip' },
  { value: 'off', label: 'Don’t watch', description: 'Tanomu leaves pull requests alone' },
]

const subagentModels: MenuItem<string>[] = [
  { value: DEFAULT_SUBAGENT_MODEL, label: 'Sonnet 5.5', description: 'Half of Opus 5.5’s cost. Strong at searching' },
  { value: 'claude-haiku-5-5', label: 'Haiku 5.5', description: 'The cheapest, for quick searches' },
  { value: INHERIT, label: 'Same as the task', description: 'Subagents run on the task’s own model' },
]
const subagentChoice = (setting: string | undefined) => (setting && subagentModels.some((m) => m.value === setting) ? setting : DEFAULT_SUBAGENT_MODEL)

const compactWindows: MenuItem<string>[] = [
  { value: '200000', label: '200K tokens', description: 'Goes furthest. Summarises twice as often' },
  { value: String(TASK_COMPACT_WINDOW), label: '250K tokens', description: 'About 13% less usage than at 400K' },
  { value: 'claude', label: 'Claude Code’s setting', description: 'Your own Claude Code’s, up to 400K' },
]
const compactChoice = (setting: CompactSetting | undefined) => (setting === 'claude' ? 'claude' : String(setting ?? TASK_COMPACT_WINDOW))

/** Which agent runs tasks, on what model, how much of your limit it spends, and how far it goes without asking. */
export function AgentSettings() {
  const settings = useScop((s) => s.settings)
  const update = useScop((s) => s.updateSettings)
  const provider = settings.provider ?? 'claude'

  return (
    <Page title="Agents" lede="Agents run on this Mac with your own sign-in.">
      <Group title="Runs on">
        <Row label="Agent">
          <Segmented
            id="agent-provider"
            value={provider}
            onChange={(next) => update({ provider: next })}
            options={[
              { value: 'claude', label: 'Claude Code' },
              { value: 'codex', label: 'OpenAI Codex' },
            ]}
          />
        </Row>
        <AgentStatus key={provider} provider={provider} />
        {provider === 'claude' ? (
          <>
            <ClaudeModelRow />
            <EffortRow model={resolveModel('claude', undefined, settings.model) ?? DEFAULT_CLAUDE_MODEL} />
          </>
        ) : (
          <>
            <Row label="Model" hint="Any model your Codex can use. Empty uses Codex’s default.">
              <Input data-keeps-text value={settings.codexModel ?? ''} placeholder="Codex’s default" onChange={(e) => update({ codexModel: e.target.value || undefined })} />
            </Row>
            <CodexEffortRow model={settings.codexModel?.trim() || undefined} />
          </>
        )}
      </Group>

      {provider === 'claude' && (
        <Group title="Usage">
          <Row label="Subagents" hint="What Explore and general-purpose subagents run on. A task can still ask for any model.">
            <Select label="Subagents" value={subagentChoice(settings.subagentModel)} options={subagentModels} onChange={(picked) => update({ subagentModel: picked === DEFAULT_SUBAGENT_MODEL ? undefined : picked })} />
          </Row>
          <Row label="Compact at" hint="How long a conversation grows before it’s summarised. Sooner makes your limit last longer.">
            <Select
              label="Compact at"
              value={compactChoice(settings.compactAt)}
              options={compactWindows}
              onChange={(picked) => update({ compactAt: picked === String(TASK_COMPACT_WINDOW) ? undefined : picked === 'claude' ? 'claude' : Number(picked) })}
            />
          </Row>
        </Group>
      )}

      <Group title="Autonomy">
        <Row
          label="Permissions"
          hint={
            provider === 'codex'
              ? 'Codex can’t ask, so Ask and Auto keep it in the task’s folder.'
              : 'Force-pushes, deletes and work outside its folder always ask.'
          }
        >
          <Select label="Permissions" value={normalizePermissionMode(settings.permissionMode)} options={permissionModes} onChange={(permissionMode) => update({ permissionMode })} />
        </Row>
        <Row label="Review comments" hint="New comments on a task’s PR, read with your gh sign-in.">
          <Select label="Review comments" value={prReviewModeOf(settings)} options={prReviewModes} onChange={(prReviewMode) => update({ prReviewMode })} />
        </Row>
      </Group>

      {provider === 'claude' && <LocalModelsGroup />}
    </Page>
  )
}

/** What tasks run on unless they pick their own: a Claude model, or a local one that's running. The Delegate runs on Sonnet 5.5 unless this is cheaper (delegateFallbackModel). */
function ClaudeModelRow() {
  const model = useScop((s) => s.settings.model)
  const update = useScop((s) => s.updateSettings)
  const local = useLocalModels((s) => s.status)
  const current = resolveModel('claude', undefined, model) ?? DEFAULT_CLAUDE_MODEL
  return (
    <Row label="Model" hint="What tasks run on unless they pick their own. The Delegate uses Sonnet 5.5, or this if it costs less.">
      <Select
        label="Model"
        value={current}
        options={modelChoices('claude', current, true, local && runningModels(local))}
        onChange={(picked) => (picked === SET_UP_LOCAL ? openLocalModels() : update({ model: picked === DEFAULT_CLAUDE_MODEL ? undefined : picked }))}
      />
    </Row>
  )
}

/**
 * How hard tasks and the Delegate think unless they pick their own (in the model menu), offering
 * the levels of the model above. High until it is changed; picking High again clears it.
 */
function EffortRow({ model }: { model: string }) {
  const effort = useScop((s) => s.settings.effort)
  const update = useScop((s) => s.updateSettings)
  const current = runEffort(model, effort)
  if (!current) return null
  const options = EFFORTS.filter((choice) => effortsFor(model).includes(choice.value))
  return (
    <Row label="Effort" hint="How hard tasks think unless they pick their own. Higher levels use your Claude limit faster.">
      <Select label="Effort" value={current} options={options} onChange={(picked) => update({ effort: pickedEffort(picked, DEFAULT_EFFORT) })} />
    </Row>
  )
}

/** Settings' row for "Codex's own level" rather than one of Tanomu's. */
const CODEX_OWN_EFFORT = 'codex-own'

/**
 * How hard Codex tasks think unless they pick their own, in the levels the Codex model above
 * takes. Codex's own level (config.toml's, else the model's default) until it is changed.
 */
function CodexEffortRow({ model }: { model: string | undefined }) {
  const effort = useScop((s) => s.settings.codexEffort)
  const update = useScop((s) => s.updateSettings)
  const catalog = useCodexCatalog()
  useEffect(() => void refreshCodexCatalog(), [])
  const picked = codexRunEffort(catalog, model, effort)
  const own = codexEffortLabel(codexShownEffort(catalog, model))
  const options = [
    { value: CODEX_OWN_EFFORT, label: `Codex’s own (${own})`, description: catalog.effort ? 'The level in your Codex config.' : 'The model’s own default.' },
    ...codexEffortOptions(catalog, model).map(({ value, label, description }) => ({ value, label, description })),
  ]
  return (
    <Row label="Effort" hint="How hard Codex tasks reason unless they pick their own. Higher levels use your OpenAI limit faster.">
      <Select label="Effort" value={picked ?? CODEX_OWN_EFFORT} options={options} onChange={(value) => update({ codexEffort: isAnyEffort(value) ? value : undefined })} />
    </Row>
  )
}

function AgentStatus({ provider }: { provider: AgentProvider }) {
  const { result: check, settle } = useAgentCheck(provider)
  const name = provider === 'codex' ? 'Codex' : 'Claude Code'
  const source = check?.managed ? ', installed by Tanomu' : ''
  return (
    <Row label="Connection" hint={check?.problem ?? (check?.version ? `${name} ${check.version}${source}` : 'Checking…')}>
      {!check && <Spinner />}
      <ConnectActions provider={provider} check={check} onResult={settle} />
      {check && !check.action && (check.ready ? <Badge variant="solid" color="green">Connected</Badge> : <Badge variant="solid" color="orange">Not connected</Badge>)}
    </Row>
  )
}
