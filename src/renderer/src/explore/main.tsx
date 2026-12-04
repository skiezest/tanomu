import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../ds/base.css'
import './explore.css'
import './page.css'
import { ExplorePage } from './ExplorePage'

// Mockups for knowledge/explore/skills-librarian.md and futuristic-scop.md, served by
// `npm run web` at /explore.html. Not part of the app: nothing imports this page.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ExplorePage />
  </StrictMode>,
)
