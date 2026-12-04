import { useEffect, useState } from 'react'
import { X } from '@/ds/icons'
import { ruleLabel } from '@shared/permissions'
import { approveSettingOf, skipsReview, type ApproveAction } from '@shared/approval'
import type { AddOns } from '@shared/lean-runs'
import { ACCENTS, type AccentName } from '@shared/types'
import { Button, IconButton, Input, Select, Switch, TextArea, accent, type MenuItem } from '@/ds'
import { Markdown } from '@/features/board/Markdown'
import { ProjectConnectors } from '@/features/connectors'
import { bridge } from '@/bridge'
import { useActiveProject, useScop } from '@/state/store'
import { CommandKeys } from './CommandKeys'
import { ProjectImageField } from './ProjectImageField'
import { Group, Page, Row } from './SettingsView'
import { BOARD_ENABLED } from '@shared/product'

const approveActions: MenuItem<ApproveAction>[] = [
  { value: 'ready', label: 'Mark its PR ready', description: 'Takes the task’s draft PR out of draft' },
  { value: 'merge-pr', label: 'Merge its PR', description: 'Merges it on GitHub, squashed when allowed' },
  { value: 'merge-branch', label: 'Merge its branch', description: 'Merges locally into its base, never pushed' },
  { value: 'agent', label: 'Tell the agent', description: 'The agent follows instructions you write' },
  { value: 'done', label: 'Nothing else', description: 'Approving only moves the card to Done' },
]

const addOnChoices: MenuItem<AddOns>[] = [
  { value: 'codebase', label: 'Only the codebase’s', description: 'Its plugins and this project’s connectors' },
  { value: 'all', label: 'All of yours', description: 'Everything your Claude Code has' },
]

const accents: readonly AccentName[] = ACCENTS
const colorName = (color: AccentName) => color[0].toUpperCase() + color.slice(1)

const Swatch = ({ color }: { color: AccentName }) => <span className="settings__swatch" style={{ background: accent(color) }} />

/** The active project: its name, look and codebase, what approving does, and what its agents may load and do. */
export function ProjectSettings() {
  const project = useActiveProject()
  const updateProject = useScop((s) => s.updateProject)
  const provider = useScop((s) => s.settings.provider ?? 'claude')
  const approve = approveSettingOf(project)

  const chooseFolder = async () => {
    const folder = await bridge.files.pickFolder()
    if (folder) updateProject(project.id, { repoPath: folder })
  }

  return (
    <Page title="Project">
      <Group title="Details">
        <Row label="Name">
          <Input data-keeps-text value={project.name} onChange={(e) => updateProject(project.id, { name: e.target.value })} />
        </Row>
        {BOARD_ENABLED && (
          <Row label="Identifier" hint={`Prefix for task numbers, like ${project.key || 'SCP'}-12.`}>
            <Input data-keeps-text className="mono" value={project.key} maxLength={5} onChange={(e) => updateProject(project.id, { key: e.target.value.toUpperCase() })} />
          </Row>
        )}
        <Row label="Color">
          <Select
            label="Color"
            value={project.color}
            options={accents.map((c) => ({ value: c, label: colorName(c), icon: <Swatch color={c} /> }))}
            onChange={(color) => updateProject(project.id, { color })}
          />
        </Row>
        <Row
          label="Image"
          hint={
            <>
              Cropped to a square. Drop a picture here or on the project’s tile.
              <CommandKeys id="project.image" />
            </>
          }
        >
          <ProjectImageField project={project} />
        </Row>
      </Group>

      <Group title="Codebase">
        <Row label="Folder" hint={project.repoPath ?? (BOARD_ENABLED ? 'Agents work here, and its skills become a mind map.' : 'Its skills become a mind map.')}>
          <Button variant="secondary" onClick={chooseFolder} disabled={bridge.platform !== 'electron'}>
            {project.repoPath ? 'Change…' : 'Choose folder…'}
          </Button>
        </Row>
        {/* Worktrees are where task agents work, so this waits for the board (shared/product). */}
        {BOARD_ENABLED && project.repoPath && (
          <>
            <Row
              label="Worktree setup"
              hint={<Markdown inline text="Runs in each new worktree before its agent starts, for what git doesn’t copy, like dependencies and `.env` files. `$SCOP_REPO` is the main checkout." />}
            />
            <div className="settings__row-extra">
              <TextArea
                data-keeps-text
                rows={3}
                className="mono"
                spellCheck={false}
                value={project.worktreeSetup ?? ''}
                placeholder={'A shell command, run in the new worktree. For example:\nnpm install\ncp "$SCOP_REPO/.env" .env'}
                onChange={(e) => updateProject(project.id, { worktreeSetup: e.target.value || undefined })}
              />
            </div>
          </>
        )}
      </Group>

      {/* Approving is the end of a task on the board (shared/product). */}
      {BOARD_ENABLED && (
        <Group title="Approvals">
          <Row label="When you approve" hint="The task moves to Done, plus this step. The button names it.">
            <Select label="When you approve" value={approve.action} options={approveActions} onChange={(action) => updateProject(project.id, { onApprove: { ...approve, action } })} />
          </Row>
          {approve.action === 'agent' && (
            <div className="settings__row-extra">
              <TextArea
                data-keeps-text
                rows={3}
                value={approve.instructions ?? ''}
                placeholder={'What the agent does once you approve. For example:\n- Mark the PR ready for review and request a review from @maya\n- Post the PR link in #ios-reviews'}
                onChange={(e) => updateProject(project.id, { onApprove: { ...approve, action: 'agent', instructions: e.target.value } })}
              />
            </div>
          )}
          <Row
            label="Skip review"
            hint={
              <>
                Tanomu approves finished tasks itself. If that fails, the agent gets the task back.
                <CommandKeys id="project.skipReview" />
              </>
            }
          >
            <Switch label="Skip review" checked={skipsReview(project)} onChange={(skipReview) => updateProject(project.id, { onApprove: { ...approve, skipReview } })} />
          </Row>
        </Group>
      )}

      {/* What agents may use and do here, while there is a board for them (shared/product). */}
      {BOARD_ENABLED && (
        <>
        <Group title="Agents here">
          {provider === 'claude' && (
            <Row label="Your add-ons" hint="Your plugins and claude.ai’s skills add about 16K tokens to every call. This project’s connectors always stay.">
              <Select label="Your add-ons" value={project.addOns ?? 'codebase'} options={addOnChoices} onChange={(addOns) => updateProject(project.id, { addOns: addOns === 'codebase' ? undefined : addOns })} />
            </Row>
          )}
          <AlwaysAllowed projectId={project.id} />
        </Group>

        <ProjectConnectors projectId={project.id} />
        </>
      )}
    </Page>
  )
}

/** The standing rules "Always allow" made for this project, each removable. */
function AlwaysAllowed({ projectId }: { projectId: string }) {
  const [rules, setRules] = useState<string[] | undefined>()
  useEffect(() => {
    let live = true
    bridge.agent
      .permissionRules()
      .then((all) => live && setRules(all[projectId] ?? []))
      .catch(() => live && setRules([]))
    return () => {
      live = false
    }
  }, [projectId])
  const remove = async (key: string) => {
    setRules((current) => current?.filter((k) => k !== key))
    await bridge.agent.removePermissionRule(projectId, key).catch(() => undefined)
  }
  return (
    <Row label="Always allowed" hint={rules?.length ? 'Agents here do these without asking. Risky commands still ask.' : 'Nothing yet. “Always allow” on a request adds it here.'}>
      {!!rules?.length && (
        <ul className="settings__rules">
          {rules.map((key) => (
            <li key={key} className="settings__rule">
              <Markdown inline text={ruleLabel(key)} />
              <IconButton size="sm" variant="ghost" icon={<X />} label={`Stop allowing ${key}`} onClick={() => void remove(key)} />
            </li>
          ))}
        </ul>
      )}
    </Row>
  )
}
