import type { DelegatePlacement, Settings } from '@shared/types'
import { useScop } from '@/state/store'

export const delegatePlacement = (settings: Settings): DelegatePlacement => settings.delegatePlacement ?? 'floating'

export const useDelegatePlacement = () => useScop((s) => delegatePlacement(s.settings))

/** Moves the Delegate between the floating window and the docked panel, and shows it where it lands. */
export function toggleDelegatePlacement() {
  const { settings, updateSettings, setUi } = useScop.getState()
  updateSettings({ delegatePlacement: delegatePlacement(settings) === 'docked' ? 'floating' : 'docked' })
  setUi({ delegateOpen: true })
}

/** The sidebar's Delegate row: opens the Delegate docked beside the view, or closes it when it is already there. */
export function toggleDockedDelegate() {
  const { settings, delegateOpen, updateSettings, setUi } = useScop.getState()
  if (delegateOpen && delegatePlacement(settings) === 'docked') return setUi({ delegateOpen: false })
  updateSettings({ delegatePlacement: 'docked' })
  setUi({ delegateOpen: true })
}

/** Opens the Delegate docked beside the view, and leaves it open when it already is. */
export function openDockedDelegate() {
  const { settings, delegateOpen, updateSettings, setUi } = useScop.getState()
  if (!delegateOpen) {
    if (delegatePlacement(settings) !== 'docked') updateSettings({ delegatePlacement: 'docked' })
    setUi({ delegateOpen: true })
  }
}
