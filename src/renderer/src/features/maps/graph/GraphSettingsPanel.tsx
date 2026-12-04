import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight, RotateCcw, Search, Settings2, X } from '@/ds/icons'
import { cx, IconButton, Input, motionPresets, Segmented, Switch, Tooltip } from '@/ds'
import { Slider } from '../ui/Slider'
import type { GraphLayout } from './engine'
import { defaultGraphSettings, type GraphScope, type GraphSection, type GraphSettings } from './settings'
import './GraphSettingsPanel.css'

interface GraphSettingsPanelProps {
  settings: GraphSettings
  onChange: (settings: GraphSettings) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  layout: GraphLayout
  scopeOptions: { value: GraphScope; label: string }[]
}

/** Obsidian's graph settings, as a small overlay in the graph's top-right corner. */
export function GraphSettingsPanel({ settings, onChange, open, onOpenChange, layout, scopeOptions }: GraphSettingsPanelProps) {
  const { filters, display, forces } = settings
  const graph = layout === 'graph'
  const set = <S extends GraphSection>(section: S, patch: Partial<GraphSettings[S]>) =>
    onChange({ ...settings, [section]: { ...settings[section], ...patch } })
  const toggle = (section: GraphSection) =>
    onChange({
      ...settings,
      open: { ...settings.open, [section]: !settings.open[section] },
    })
  const fixed = (digits: number) => (value: number) => value.toFixed(digits)

  return (
    <div className="maps-graph-settings">
      <AnimatePresence initial={false} mode="popLayout">
        {open ? (
          <motion.div key="panel" className="maps-graph-settings__panel" variants={motionPresets.pop} initial="hidden" animate="visible" exit="exit">
            <header className="maps-graph-settings__header">
              <span>Graph settings</span>
              <Tooltip label="Restore defaults">
                <IconButton
                  size="sm"
                  label="Restore defaults"
                  icon={<RotateCcw />}
                  onClick={() =>
                    onChange({
                      ...defaultGraphSettings,
                      scope: settings.scope,
                      open: settings.open,
                    })
                  }
                />
              </Tooltip>
              <IconButton size="sm" label="Close graph settings" icon={<X />} onClick={() => onOpenChange(false)} />
            </header>
            <div className="maps-graph-settings__body">
              <div className="maps-graph-settings__scope">
                <Segmented
                  id="maps-graph-scope"
                  value={settings.scope}
                  onChange={(scope) => onChange({ ...settings, scope })}
                  options={scopeOptions}
                />
              </div>
              <Section title="Filters" open={settings.open.filters} onToggle={() => toggle('filters')}>
                <label className="maps-graph-settings__search">
                  <Search />
                  <Input
                    bare
                    placeholder="Search files…"
                    value={filters.search}
                    onChange={(event) => set('filters', { search: event.target.value })}
                  />
                </label>
                {settings.scope === 'local' && (
                  <Slider
                    label="Depth"
                    min={1}
                    max={3}
                    step={1}
                    value={filters.depth}
                    format={String}
                    onChange={(depth) => set('filters', { depth })}
                  />
                )}
                <Toggle label="Orphans" checked={filters.showOrphans} onChange={(showOrphans) => set('filters', { showOrphans })} />
                <Toggle label="Unresolved links" checked={filters.showUnresolved} onChange={(showUnresolved) => set('filters', { showUnresolved })} />
              </Section>
              <Section title="Display" open={settings.open.display} onToggle={() => toggle('display')}>
                <Slider
                  label="Node size"
                  min={0.5}
                  max={2.5}
                  value={display.nodeSize}
                  format={fixed(1)}
                  onChange={(nodeSize) => set('display', { nodeSize })}
                />
                <Slider
                  label="Link thickness"
                  min={0.3}
                  max={3}
                  value={display.linkThickness}
                  format={fixed(1)}
                  onChange={(linkThickness) => set('display', { linkThickness })}
                />
                {graph && (
                  <Slider
                    label="Text fade threshold"
                    min={0.2}
                    max={2}
                    value={display.textFade}
                    format={fixed(1)}
                    onChange={(textFade) => set('display', { textFade })}
                  />
                )}
              </Section>
              {graph && (
                <Section title="Forces" open={settings.open.forces} onToggle={() => toggle('forces')}>
                  <Slider
                    label="Center force"
                    min={0}
                    max={1}
                    value={forces.center}
                    format={fixed(2)}
                    onChange={(center) => set('forces', { center })}
                  />
                  <Slider
                    label="Repel force"
                    min={0}
                    max={20}
                    step={0.5}
                    value={forces.repel}
                    format={fixed(1)}
                    onChange={(repel) => set('forces', { repel })}
                  />
                  <Slider label="Link force" min={0} max={1} value={forces.link} format={fixed(2)} onChange={(link) => set('forces', { link })} />
                  <Slider
                    label="Link distance"
                    min={30}
                    max={300}
                    step={5}
                    value={forces.distance}
                    format={String}
                    onChange={(distance) => set('forces', { distance })}
                  />
                </Section>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div key="button" variants={motionPresets.fade} initial="hidden" animate="visible" exit="exit">
            <Tooltip label="Graph settings">
              <IconButton
                size="sm"
                className="maps-graph-settings__open"
                label="Graph settings"
                icon={<Settings2 />}
                onClick={() => onOpenChange(true)}
              />
            </Tooltip>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function Section({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="maps-graph-settings__section">
      <button className="maps-graph-settings__section-title" aria-expanded={open} onClick={onToggle}>
        <ChevronRight className={cx('maps-graph-settings__chevron', open && 'maps-graph-settings__chevron--open')} />
        {title}
      </button>
      {open && <div className="maps-graph-settings__section-body">{children}</div>}
    </section>
  )
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="maps-graph-settings__toggle">
      <span>{label}</span>
      <Switch label={label} checked={checked} onChange={onChange} />
    </div>
  )
}
