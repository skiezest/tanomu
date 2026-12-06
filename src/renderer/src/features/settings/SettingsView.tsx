import type { HTMLAttributes, ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import type { SETTINGS_SECTIONS } from '@shared/delegate-tools'
import { Blocks, Columns3, FolderKanban, Info, Keyboard, SlidersHorizontal, Sparkles, UserRound, useChanged } from '@/ds/icons'
import { accent, cx, spring } from '@/ds'
import { useActiveProject, useScop } from '@/state/store'
import { BOARD_ENABLED, SWITCHES, settingsSectionExists } from '@shared/product'
import { GeneralSettings } from './GeneralSettings'
import { AgentSettings } from './AgentSettings'
import { AccountSettings } from './AccountSettings'
import { ProjectSettings } from './ProjectSettings'
import { StatusSettings } from './StatusSettings'
import { DeviceSettings } from './DeviceSettings'
import { ShortcutSettings } from './ShortcutSettings'
import { DesignSystem } from './DesignSystem'
import { IntegrationSettings } from './IntegrationSettings'
import { AboutSettings } from './AboutSettings'
import './SettingsView.css'

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

interface NavEntry {
  id: SettingsSection
  label: string
  icon: ReactNode
}

/** Tanomu's own settings, then the active project's under its name. */
const allAppSections: NavEntry[] = [
  { id: 'general', label: 'General', icon: <SlidersHorizontal /> },
  { id: 'agents', label: 'Agents', icon: <Sparkles /> },
  { id: 'accounts', label: 'Accounts', icon: <UserRound /> },
  { id: 'integrations', label: 'Integrations', icon: <Blocks /> },
  { id: 'shortcuts', label: 'Shortcuts', icon: <Keyboard /> },
  { id: 'about', label: 'About', icon: <Info /> },
]
// How agents run only matters while there is a board for them, except the account the Delegate runs on (shared/product).
const appSections = allAppSections.filter((entry) => settingsSectionExists(entry.id, SWITCHES))
const projectSections: NavEntry[] = [
  { id: 'project', label: 'Project', icon: <FolderKanban /> },
  // The board's columns, while there is a board (shared/product).
  ...(BOARD_ENABLED ? [{ id: 'statuses' as const, label: 'Board statuses', icon: <Columns3 /> }] : []),
]

export function SettingsView({ section }: { section: SettingsSection }) {
  const project = useActiveProject()
  // Icons play when a section is chosen, not when Settings opens.
  const chosen = useChanged(section)
  return (
    <div className="settings">
      <nav className="settings__nav" aria-label="Settings">
        <div className="settings__nav-title">Settings</div>
        <NavGroup entries={appSections} section={section} chosen={chosen} />
        <div className="settings__nav-heading">
          <span className="settings__nav-swatch" style={{ background: accent(project.color) }} />
          <span className="settings__nav-heading-name">{project.name}</span>
        </div>
        <NavGroup entries={projectSections} section={section} chosen={chosen} />
      </nav>
      {/* Keyed by section, so each page opens at its top rather than where the last one was scrolled. */}
      <div className="settings__content" key={section}>
        {section === 'general' && <GeneralSettings />}
        {section === 'agents' && <AgentSettings />}
        {section === 'accounts' && <AccountSettings />}
        {section === 'project' && <ProjectSettings />}
        {section === 'statuses' && <StatusSettings />}
        {section === 'integrations' && <IntegrationSettings />}
        {section === 'devices' && <DeviceSettings />}
        {section === 'shortcuts' && <ShortcutSettings />}
        {section === 'design' && <DesignSystem />}
        {section === 'about' && <AboutSettings />}
      </div>
    </div>
  )
}

function NavGroup({ entries, section, chosen }: { entries: NavEntry[]; section: SettingsSection; chosen: boolean }) {
  const navigate = useScop((s) => s.navigate)
  // The pill slides to the page you picked; with reduced motion it just moves.
  const transition = useReducedMotion() ? { duration: 0 } : spring.layout
  return (
    <>
      {entries.map((s) => (
        <button
          key={s.id}
          className="settings__nav-item"
          aria-current={s.id === section ? 'page' : undefined}
          data-icon-play={chosen && s.id === section ? '' : undefined}
          onClick={() => navigate({ kind: 'settings', section: s.id })}
        >
          {s.id === section && <motion.span layoutId="settings-nav" className="settings__nav-pill" transition={transition} />}
          {s.icon}
          <span className="settings__nav-label">{s.label}</span>
        </button>
      ))}
    </>
  )
}

/* Layout pieces shared by the settings pages. */

export function Page({ title, lede, wide, children }: { title: string; lede?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <div className={`settings__page ${wide ? 'settings__page--wide' : ''}`}>
      <header className="settings__header">
        <h1 className="settings__title">{title}</h1>
        {lede && <p className="settings__lede">{lede}</p>}
      </header>
      {children}
    </div>
  )
}

export function Group({ title, id, footer, children }: { title?: string; id?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="settings__group" id={id}>
      {title && <h2 className="settings__group-title">{title}</h2>}
      <div className="settings__card">{children}</div>
      {footer && <p className="settings__group-footer">{footer}</p>}
    </section>
  )
}

/** `icon`: a mark before the label and hint (a connector's logo), centred on both lines. */
export function Row({ label, hint, icon, children, className, ...rest }: { label: ReactNode; hint?: ReactNode; icon?: ReactNode; children?: ReactNode } & Omit<HTMLAttributes<HTMLDivElement>, 'children'>) {
  return (
    <div className={cx('settings__row', className)} {...rest}>
      {icon}
      <div className="settings__row-text">
        <div className="settings__row-label">{label}</div>
        {hint && <div className="settings__row-hint">{hint}</div>}
      </div>
      {children && <div className="settings__row-control">{children}</div>}
    </div>
  )
}
