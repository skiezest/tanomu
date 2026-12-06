import { useEffect, useMemo, useState } from 'react'
import { DELEGATE_SCOPE } from '@shared/product'
import { ArrowUpRight } from '@/ds/icons'
import { checkMapHealth, readMapFiles } from '@/features/maps'
import { useActiveProject, useScop } from '@/state/store'
import { delegateIntro } from './copy'
import { emptyStateRows, healthSuggestions, type Suggestion } from './suggestions'
import './DelegateEmpty.css'

/**
 * First open: what the Delegate is for (work on the board, or the skills and notes without it), and a few
 * things to say to it. Without the board, the first of them come from the open map's check: its real gaps.
 */
export function DelegateEmpty({ onPick }: { onPick: (prompt: string) => void }) {
  const { title, body, examples } = delegateIntro(DELEGATE_SCOPE)
  const fromMap = useMapSuggestions()
  const rows = useMemo(() => emptyStateRows(fromMap, examples), [fromMap, examples])
  return (
    <div className="delegate-empty">
      <h2 className="delegate-empty__title">{title}</h2>
      <p className="delegate-empty__body">{body}</p>
      <div className="delegate-empty__examples">
        {rows.map((row) => (
          <button key={row.label} type="button" className="delegate-empty__example" onClick={() => onPick(row.prompt)}>
            <span>{row.label}</span>
            <ArrowUpRight size={13} />
          </button>
        ))}
      </div>
    </div>
  )
}

/** The check of the map you're on, else the project's skills map, else its first, as things to ask. */
function useMapSuggestions(): Suggestion[] {
  const project = useActiveProject()
  const viewMapId = useScop((s) => (s.view.kind === 'maps' ? s.view.mapId : undefined))
  const map = project.maps.find((m) => m.id === viewMapId) ?? project.maps.find((m) => m.kind === 'skills') ?? project.maps[0]
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  useEffect(() => {
    if (DELEGATE_SCOPE !== 'maps' || !map) return setSuggestions([])
    let live = true
    readMapFiles(map)
      .then((files) => live && setSuggestions(healthSuggestions(map.name, checkMapHealth(files, map.kind))))
      .catch(() => live && setSuggestions([]))
    return () => {
      live = false
    }
    // The map's files are read once per map: the empty state is gone after the first message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map?.id])
  return suggestions
}
