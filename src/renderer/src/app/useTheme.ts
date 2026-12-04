import { useEffect } from 'react'
import { bridge } from '@/bridge'
import { useScop } from '@/state/store'

/**
 * Applies the theme setting to <html data-theme>, following the OS when set to "system", and
 * marks <html data-glass> when the window has a native translucent material behind it.
 */
export function useTheme() {
  const theme = useScop((s) => s.settings.theme)
  useEffect(() => {
    if (bridge.appearance.glass) document.documentElement.dataset.glass = ''
  }, [])
  useEffect(() => {
    void bridge.appearance.setTheme(theme)
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const resolved = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
      document.documentElement.dataset.theme = resolved
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [theme])
}
