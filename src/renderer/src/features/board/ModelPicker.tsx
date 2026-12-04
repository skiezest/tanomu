import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { ChevronDown } from '@/ds/icons'
import { MORE_MODELS, SET_UP_LOCAL, labelOf, modelChoices, resolveModel } from '@shared/models'
import { isLocalModel, runningModels } from '@shared/local-models'
import { useLocalModels } from '@/state/localModels'
import { openLocalModels } from '@/features/settings/openLocalModels'
import { pickedEffort, type AnyEffort } from '@shared/effort'
import { codexModelOf } from '@shared/codex-effort'
import { effortMenu, effortOfRow, effortRowValue, effortRows, optionLabel } from '@shared/effort-menu'
import type { AgentProvider } from '@shared/types'
import { Button, Menu, Tooltip, type MenuItem } from '@/ds'
import { refreshCodexCatalog, useCodexCatalog } from './codexCatalog'
import './ModelPicker.css'

/** Opens the open task's model menu, where its effort is too (command `task.effort`). */
export const MODEL_MENU_BINDING = 'mod+shift+e'

const useModelMenu = create<{ requests: number }>(() => ({ requests: 0 }))

/** Opens the menu of the picker that listens for the command (the open task's composer). */
export function openModelMenu() {
  useModelMenu.setState((state) => ({ requests: state.requests + 1 }))
}

/** The menu row for a Codex run on whatever model Codex picks itself. */
const CODEX_OWN_MODEL = 'codex-own-model'

interface EffortProps {
  /** Its own pick, if any. */
  value?: AnyEffort
  /** Settings' level, if any. Without one Claude runs at High, and Codex at its own level. */
  fallback?: AnyEffort
  onChange: (effort: AnyEffort | undefined) => void
}

interface ModelPickerProps {
  provider: AgentProvider
  /** The model from Settings, used when there is no pick of its own. */
  fallback?: string
  /** Its own pick, if any. */
  value?: string
  onChange: (model: string | undefined) => void
  /** What the picker sets the model for, for its tooltip. */
  subject: string
  /** How hard the chosen model thinks, picked in the same menu, in the levels and names of the provider's CLI. */
  effort?: EffortProps
  /** Opens on the "Choose model and effort" command; only one picker on screen should. */
  listens?: boolean
}

/**
 * A quiet button in a message box's toolbar that picks the model and its effort, like Claude
 * Code's /model: the next turn runs on them. It always names the model that will run, with its
 * version, and the effort level. The menu lists the models, then the chosen model's levels as an
 * Effort group of the same rows: one click (or ↑/↓ and Enter) picks either. Claude Code's levels come
 * from shared/effort.ts, Codex's from its own catalog, per model. Picking what Settings
 * already gives clears the pick, so the task follows Settings again.
 */
export function ModelPicker({ provider, fallback, value, onChange, subject, effort, listens }: ModelPickerProps) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const catalog = useCodexCatalog()
  const codex = provider === 'codex'
  useEffect(() => {
    if (codex) void refreshCodexCatalog()
  }, [codex])
  const current = resolveModel(provider, value, fallback)
  // Without a model from Scop, Codex runs the one its config.toml names, when it names one.
  const codexOwn = codex && !current ? catalog.model : undefined
  const model = current ?? codexOwn
  const nameOf = (id: string) => (codex ? (codexModelOf(catalog, id)?.label ?? id) : labelOf(id))
  const shown = model ? nameOf(model) : 'Codex default'
  // Local models run through Claude Code, so only a Claude picker lists them; looked for each time the menu opens.
  const localStatus = useLocalModels((s) => s.status)
  const local = provider === 'claude' && localStatus ? runningModels(localStatus) : undefined
  const choices = modelChoices(provider, model, expanded, local)
  // A Codex task on Codex's own model still has a row, so its menu opens for the effort under it.
  if (codex && !model && effort) choices.push({ value: CODEX_OWN_MODEL, label: 'Codex default', description: 'The model Codex picks', key: '1' })
  const items: MenuItem[] = choices.map((choice) =>
    // More models opens below itself, in place, so its chevron points down rather than at a submenu.
    choice.value === MORE_MODELS ? { ...choice, keepOpen: true, hint: <ChevronDown size={12} /> } : codex ? { ...choice, label: nameOf(choice.value) } : choice,
  )
  // The levels the chosen model has, the one its next turn runs at, and the one it runs at without a pick.
  const menu = effort ? effortMenu(provider, model, catalog, effort.value, effort.fallback) : undefined
  const level = menu?.level
  if (menu) items.push(...effortRows(menu))
  const selected = [current, level && effortRowValue(level)].filter((value): value is string => !!value)

  const pick = (picked: string) => {
    const pickedLevel = effortOfRow(picked)
    if (pickedLevel) return effort?.onChange(pickedEffort(pickedLevel, menu?.defaultLevel))
    if (picked === MORE_MODELS) return setExpanded(true)
    if (picked === SET_UP_LOCAL) return openLocalModels()
    if (picked === CODEX_OWN_MODEL || (codexOwn && picked === codexOwn)) return onChange(undefined)
    onChange(picked === resolveModel(provider, undefined, fallback) ? undefined : picked)
  }

  const show = () => {
    if (!items.length) return
    if (codex) void refreshCodexCatalog()
    if (provider === 'claude') void useLocalModels.getState().refresh()
    setExpanded(false)
    setOpen(true)
  }
  const requests = useModelMenu((state) => state.requests)
  const seen = useRef(requests)
  useEffect(() => {
    if (requests === seen.current) return
    seen.current = requests
    // Only a new request opens it, with this render's items.
    if (listens) show()
  }, [requests, listens])

  const levelLabel = menu && optionLabel(menu)
  const label = levelLabel ? `${shown}, ${levelLabel} effort` : shown
  const tip =
    codex && !model
      ? 'Codex uses its own default model. Set one in Settings › Agents.'
      : model && isLocalModel(model)
        ? `Local model for ${subject}, running on this Mac`
        : `${level ? 'Model and effort' : 'Model'} for ${subject}`
  return (
    <>
      <Tooltip label={tip} shortcut={listens ? MODEL_MENU_BINDING : undefined}>
        <Button
          ref={anchor}
          size="sm"
          variant="ghost"
          className="model-picker"
          aria-label={`${level ? 'Model and effort' : 'Model'} for ${subject}: ${label}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={(event) => {
            event.stopPropagation()
            show()
          }}
        >
          {shown}
          {level && (
            <>
              <span className="model-picker__dot" aria-hidden>
                ·
              </span>
              {levelLabel}
            </>
          )}
          <ChevronDown className="model-picker__chevron" size={12} />
        </Button>
      </Tooltip>
      {/* Re-keyed when More models opens or local models arrive, so the taller menu is placed again and stays on screen. */}
      <Menu
        key={`${expanded ? 'more' : 'main'}-${local?.length ?? 'none'}`}
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="top-start"
        searchable={false}
        items={items}
        selected={selected}
        onSelect={pick}
        dense
      />
    </>
  )
}
