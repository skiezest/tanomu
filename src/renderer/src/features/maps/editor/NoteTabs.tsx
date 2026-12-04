import { useEffect, useRef } from 'react'
import { Plus, X } from '@/ds/icons'
import { cx, IconButton, Tooltip } from '@/ds'
import './NoteTabs.css'

interface NoteTabsProps {
  tabs: string[]
  activePath?: string
  titles: Map<string, string>
  onSelect: (path: string) => void
  onClose: (path: string) => void
  onNew: () => void
}

/** The tab strip of open notes. Click to switch; middle-click, × or ⌘W to close. */
export function NoteTabs({ tabs, activePath, titles, onSelect, onClose, onNew }: NoteTabsProps) {
  const strip = useRef<HTMLDivElement>(null)

  useEffect(() => {
    strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activePath])

  return (
    <div className="maps-tabs" role="tablist" aria-label="Open notes" ref={strip}>
      {tabs.map((path) => {
        const active = path === activePath
        return (
          <div
            key={path}
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            title={path}
            className={cx('maps-tabs__tab', active && 'maps-tabs__tab--active')}
            onClick={() => onSelect(path)}
            onAuxClick={(event) => event.button === 1 && onClose(path)}
            onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && onSelect(path)}
          >
            <span className="maps-tabs__title">{titles.get(path) ?? path}</span>
            <button
              className="maps-tabs__close"
              aria-label="Close tab"
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation()
                onClose(path)
              }}
            >
              <X />
            </button>
          </div>
        )
      })}
      <Tooltip label="New note">
        <IconButton size="sm" className="maps-tabs__new" label="New note" icon={<Plus />} onClick={onNew} />
      </Tooltip>
    </div>
  )
}
