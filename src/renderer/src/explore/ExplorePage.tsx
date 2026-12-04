import { useEffect, useState, type ComponentType } from 'react'
import { GrowBranch } from './GrowBranch'
import { LibraryReview } from './LibraryReview'
import { WorldView } from './WorldView'

type Theme = 'light' | 'dark'
type Demo = { id: string; title: string; caption: string; Component: ComponentType<{ theme: Theme; still?: boolean }> }

const DEMOS: Demo[] = [
  {
    id: 'grow',
    title: 'The Delegate grows a branch',
    caption: 'It reads the map, finds a gap, and proposes new notes as ghosts on the graph. Accept, and they become notes.',
    Component: GrowBranch,
  },
  {
    id: 'review',
    title: 'The morning review',
    caption: "The Delegate's proposals for the whole library in one list: merge, refresh, prune, write. Worked through from the keyboard.",
    Component: LibraryReview,
  },
  {
    id: 'world',
    title: 'The map as a world view',
    caption: "Like the Roadster's wireframe on a dotted floor: the map stays grey, a running agent lights the notes it reads, and a stale one is the only colour.",
    Component: WorldView,
  },
]

const params = new URLSearchParams(location.search)
const still = params.has('still')

/**
 * ?capture=<id> shows one demo alone (for filming); ?theme=light|dark picks the theme, and `T` toggles it.
 * ?still shows each demo's poster, the frame reduced motion shows.
 */
export function ExplorePage() {
  const [theme, setTheme] = useState<Theme>(params.get('theme') === 'light' ? 'light' : 'dark')
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 't' && !e.metaKey && !e.ctrlKey && !e.altKey) setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const capture = DEMOS.find((d) => d.id === params.get('capture'))
  if (capture)
    return (
      <div id="example" className="xp-capture">
        <capture.Component theme={theme} still={still} />
      </div>
    )

  return (
    <main className="xp-page">
      <header className="xp-page__head">
        <div>
          <div className="xp-page__title">The skills librarian and a more futuristic Tanomu</div>
          <div className="xp-page__sub">Mockups for knowledge/explore/skills-librarian.md and futuristic-scop.md. Not built yet.</div>
        </div>
        <button className="xp-page__theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? 'Light' : 'Dark'} <kbd>T</kbd>
        </button>
      </header>
      {DEMOS.map(({ id, title, caption, Component }) => (
        <section key={id} className="xp-page__demo">
          <div className="xp-page__demo-title">{title}</div>
          <div className="xp-page__demo-caption">{caption}</div>
          <Component theme={theme} still={still} />
        </section>
      ))}
    </main>
  )
}
