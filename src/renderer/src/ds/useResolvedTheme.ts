import { useSyncExternalStore } from 'react'

/** The app's resolved theme (html data-theme, set by app/useTheme), for a surface drawn in its own palette: a stageshow demo. */
export function useResolvedTheme(): 'light' | 'dark' {
  return useSyncExternalStore(
    (change) => {
      const observer = new MutationObserver(change)
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
      return () => observer.disconnect()
    },
    () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'),
  )
}
