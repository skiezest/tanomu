# Website

The landing page: a dark, two-column hero (pitch and Download for Mac on the left, the app playing a demo of itself on the right) and a footer with Terms, Privacy and X. Plain HTML, CSS and JS, so the folder can be served by any static host as it is. The demo is the one built part: its source is `demo/`, and `npm run site:build` writes it to `demo.js` and `demo.css`, which are committed.

## Open it locally

Open `site/index.html` in a browser, or serve the folder:

```sh
python3 -m http.server -d site 8080   # then http://localhost:8080
```

## Changing the name, domain or download

Everything product-specific is in [`config.js`](config.js): name, tagline, description, domain, the download URL, and the footer links. Nothing else in `site/` names the product, except the mark: `icon-64.png`, `icon-128.png` (the nav, the footer and the favicon) and `apple-touch-icon.png`, the app icon cropped to its squircle. Render them again when the icon changes, from `build/icon.icon` with Icon Composer's `ictool` (`--export-preview macOS Light 1024 1024 1`, then crop the 824px squircle at 100,100).

`downloadUrl` is `https://tanomu.cucos.zip/download`, which always redirects to the newest release's `.dmg` (RELEASING.md). Set it to `null` and the buttons link nowhere.

## Design

Dark only. Tokens are copied from `src/renderer/src/ds/tokens.css`, with Inter from the app's bundled font.

The demo (`demo/`) is built with the stageshow kit (`src/renderer/src/features/welcome/kit`, the same copy the onboarding uses) and plays on its own, on a loop, while it's on screen; nothing in it can be clicked. Its window is the app's at its real sizes, with the app's own icons, and its graph is the app's own (`GraphCanvas` and its engine: the same forces, tree layout and drawing), moved through the engine's scripted pointer. The beats, about half a minute:

1. The Delegate opens from its pill (⌘J), and the graph moves over beside its window.
2. Asked what's missing, it reads the map (what it reads lights up on the graph), finds nothing broken, only topics missing, and offers a branch.
3. Yes: it proposes three notes as a checklist, hanging off the index on the graph as dashed outlines.
4. Add branch: it writes them one by one and links them from the index; they grow onto the graph and into the note.
5. Hovering a new note lights its links.
6. The columns take turns, as the app's do (`knowledge/design/sliding-columns.md`): docked (⌘⇧J) with the maps sidebar open too (⌘\), there's no room for all four, so the sidebar comes in and the Delegate waits at the window's right edge, 60px of it showing under a veil. The pointer rests on it and the whole row leans toward it, a glass button on it; a click slides the columns over, and the sidebar waits at the left edge.
7. Undo on each change takes them away again.
8. A new conversation, then closing the Delegate and the sidebar: where it started.

Under 600px of column (a phone) there's no room for columns, so beat 6 is left out.

The notes are in `demo/notes.ts` (tested in `notes.test.ts`), the script and the window in `demo/Demo.tsx`, its styles in `demo/demo.css`. The stage scales the window (1000×720) to the hero's column, a little past its size on wide screens; under 600px of column it switches to a phone layout, the graph above the Delegate and no note. Reduced motion, or `?still`, shows the poster instead: the same notes as a graph, linked.

Behind the hero is the brand's background, as on the app icon and the cut for X: near-black, one soft glow rising from the bottom of the first screen, eased so it has no edge, and film grain over it so it doesn't band. Below the fold, a closing section repeats the download under a curved horizon, then the footer.

Motion follows Emil Kowalski's design-engineering notes: custom ease-out curves, UI transitions under 300ms, a slight scale on press, short staggers, and nothing animates when reduced motion is on.

Add `?still` to the URL to render the page without its entrance animation, for screenshots and social images.

When you change a file, bump the `?v=` on its tag in index.html so browsers don't mix old and new copies. After changing `demo/` or the app code it uses, run `npm run site:build` and commit `demo.js` and `demo.css` with it.

## Hosted copies

Alex's site hosts a copy at **cucos.zip/tanomu/** (repo `skiezest/me`, folder `tanomu/`, Vercel project `me`), linked first under Projects on the home page. It's this folder with its own `config.js` (footer links, copyright), static Open Graph tags for link previews (`og.jpg` is the hero at 1200×630 with `?still`) and, in that repo's `vercel.json`, `/tanomu` redirected to `/tanomu/` (the page uses relative paths) and the old `/scop` address to `/tanomu/`. When this folder changes, copy it again (without `demo/`, the source, and this README) and keep that config. A link set to `null` in `config.js` is left out of the footer.
