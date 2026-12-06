# The mark, flat

The Tanomu mark as flat shapes on the app icon's 1024 canvas: `note.svg` (the note) and `links.svg` (its three links
running off the right edge). The app icon (`build/icon.icon`) is this drawing machined in steel and rendered in
Blender (two layers, `bg.png` and `mark.png`, with no stock glass, since 2026-12-07). These flat shapes stay the
source for everything drawn rather than rendered: the menu bar icon (`src/main/native/tray-icon.ts`) and the in-app mark
(`src/renderer/src/ds/ScopMark.tsx`).
