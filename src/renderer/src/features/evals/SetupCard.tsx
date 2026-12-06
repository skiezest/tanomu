import { useEffect, useRef, useState } from 'react'
import { SETUP_LETTERS, fileKey, filesOfSetup, type Eval, type EvalSetup, type SetupIndex } from '@shared/evals'
import type { ID, MindMap } from '@shared/types'
import { ChevronDown, History } from '@/ds/icons'
import { Button, Menu, Tooltip, type MenuItem } from '@/ds'
import { useScop } from '@/state/store'
import { timeAgo, useNow } from '@/features/board/time'
import { FileIcon, MapIcon } from '@/features/maps/icons'
import { useProjectFiles } from '@/features/maps/useMapFiles'
import { freezeSetup, thawSetup, updateSetup } from './actions'

const NO_MAPS: MindMap[] = []

/**
 * One setup: its letter and name, what it holds (maps and files, picked from a menu), and whether it follows the maps
 * as they are now or was frozen as they were. Freezing is how a setup keeps "before" while you edit the maps.
 */
export function SetupCard({ projectId, evaluation, index }: { projectId: ID; evaluation: Eval; index: SetupIndex }) {
  const setup = evaluation.setups[index]
  const maps = useScop((s) => s.projects.find((p) => p.id === projectId)?.maps) ?? NO_MAPS
  const files = useProjectFiles(maps)
  const sources = maps.map((map) => ({ id: map.id, name: map.name, kind: map.kind, files: files[map.id] ?? [] }))
  const held = filesOfSetup(setup, sources)
  const update = (fn: (setup: EvalSetup) => EvalSetup) => updateSetup(projectId, evaluation.id, index, fn)
  const now = useNow()
  const [freezing, setFreezing] = useState(false)

  const mapsHeld = new Set(held.map((file) => file.mapId)).size
  const summary = held.length === 0 ? 'Nothing: plain Claude Code' : `${mapsHeld === 1 ? '1 map' : `${mapsHeld} maps`} · ${held.length === 1 ? '1 file' : `${held.length} files`}`

  return (
    <div className="eval-setup" data-setup={SETUP_LETTERS[index]}>
      <div className="eval-setup__top">
        <span className="eval-letter" data-setup={SETUP_LETTERS[index]} aria-hidden>
          {SETUP_LETTERS[index]}
        </span>
        <SetupName value={setup.name} letter={SETUP_LETTERS[index]} onChange={(name) => update((s) => ({ ...s, name }))} />
      </div>
      <div className="eval-setup__holds">
        <FilesPicker setup={setup} maps={maps} files={files} onChange={update} summary={summary} />
      </div>
      <div className="eval-setup__state">
        {setup.frozen ? (
          <>
            <span className="eval-setup__status" title={`Frozen ${new Date(setup.frozen.at).toLocaleString()}`}>
              <History className="eval-setup__status-icon" />
              Frozen {timeAgo(setup.frozen.at, now)}
            </span>
            <Tooltip label="Follow the maps as they are now again">
              <Button size="sm" variant="ghost" onClick={() => thawSetup(projectId, evaluation.id, index)}>
                Unfreeze
              </Button>
            </Tooltip>
          </>
        ) : (
          <>
            <span className="eval-setup__status">Follows the maps as they are now</span>
            <Tooltip label="Keep these files as they are, so editing the maps doesn’t change this setup">
              <Button
                size="sm"
                variant="secondary"
                icon={<History />}
                disabled={freezing}
                onClick={() => {
                  setFreezing(true)
                  void freezeSetup(projectId, evaluation.id, index).finally(() => setFreezing(false))
                }}
              >
                Freeze
              </Button>
            </Tooltip>
          </>
        )}
      </div>
    </div>
  )
}

function SetupName({ value, letter, onChange }: { value: string; letter: string; onChange: (name: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <input
      className="eval-setup__name"
      aria-label={`Setup ${letter} name`}
      value={draft}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const name = draft.trim()
        if (name && name !== value) onChange(name)
        else setDraft(value)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}

interface FilesPickerProps {
  setup: EvalSetup
  maps: MindMap[]
  files: Record<ID, { path: string }[]>
  summary: string
  onChange: (fn: (setup: EvalSetup) => EvalSetup) => void
}

/**
 * What a setup holds, in a menu: each map, and under each map it holds, its files. Unticking a map leaves all of it
 * out; unticking a file leaves only that file out. A frozen setup lists what it froze and can't change.
 */
function FilesPicker({ setup, maps, files, summary, onChange }: FilesPickerProps) {
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const frozen = setup.frozen

  const items: MenuItem[] = frozen
    ? frozen.files.map((file, i) => ({
        value: fileKey(file.mapId, file.path),
        label: file.path,
        icon: <FileIcon path={file.path} />,
        ...(i === 0 || frozen.files[i - 1].mapId !== file.mapId ? { section: file.mapName } : {}),
      }))
    : maps.flatMap((map, i): MenuItem[] => {
        const own = files[map.id] ?? []
        const mapRow: MenuItem = { value: `map:${map.id}`, label: map.name, icon: <MapIcon map={map} />, hint: `${own.length}`, ...(i > 0 && { divider: true }) }
        if (!setup.maps.includes(map.id)) return [mapRow]
        return [mapRow, ...own.map((file) => ({ value: fileKey(map.id, file.path), label: file.path, icon: <FileIcon path={file.path} /> }))]
      })
  const without = new Set(setup.without)
  const selected = frozen
    ? frozen.files.map((file) => fileKey(file.mapId, file.path))
    : maps.flatMap((map) => (setup.maps.includes(map.id) ? [`map:${map.id}`, ...(files[map.id] ?? []).map((f) => fileKey(map.id, f.path)).filter((key) => !without.has(key))] : []))

  const toggle = (value: string) => {
    if (frozen) return
    if (value.startsWith('map:')) {
      const id = value.slice('map:'.length)
      return onChange((s) => (s.maps.includes(id) ? { ...s, maps: s.maps.filter((m) => m !== id), without: s.without.filter((key) => !key.startsWith(`${id}/`)) } : { ...s, maps: [...s.maps, id] }))
    }
    onChange((s) => ({ ...s, without: s.without.includes(value) ? s.without.filter((key) => key !== value) : [...s.without, value] }))
  }

  return (
    <>
      <button ref={anchor} className="eval-setup__files" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(true)}>
        <span>{summary}</span>
        <ChevronDown className="eval-setup__files-chevron" aria-hidden />
      </button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-start"
        items={items}
        selected={selected}
        multiple
        placeholder={frozen ? 'Frozen files…' : 'Maps and files…'}
        onSelect={toggle}
      />
    </>
  )
}
