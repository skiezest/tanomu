# Website

The landing page: a dark, two-column hero (pitch and Download for Mac on the left, a live preview of the app on the right) and a footer with Terms, Privacy and X. Plain HTML, CSS and a little JS, no build step, so the folder can be served by any static host as it is.

## Open it locally

Open `site/index.html` in a browser, or serve the folder:

```sh
python3 -m http.server -d site 8080   # then http://localhost:8080
```

## Changing the name, domain or download

Everything product-specific is in [`config.js`](config.js): name, tagline, description, domain, the download URL, and the footer links. Nothing else in `site/` names the product, except the mark (`#mark` in `index.html` and `favicon.svg`), which is the current app icon and should change with it.

`downloadUrl` is `null` until a signed, notarized `.dmg` is hosted (see `knowledge/concepts/shipping.md`; the release build names it `${productName}-${version}-arm64.dmg`). While it's null, the buttons say the download is coming soon and link nowhere.

## Design

Dark only. Tokens are copied from `src/renderer/src/ds/tokens.css`, with Inter from the app's bundled font.

The preview (`app.js`, `app.css`) is the app as it is now, a skills manager, rebuilt in plain HTML at its real sizes with the app's own icons: the top bar with the project switcher, the maps sidebar, the note editor and the graph panel. It works: notes open from the sidebar, from a `[[link]]`, from a linked mention or from a node; tabs switch and close; Back and Forward walk the history; the sidebar's `‹` lists the project's maps; the project switcher (or ⌘1, ⌘2 over the window) changes project; the panel buttons fold the sidebar and the graph away; and the graph turns from a tree into a force layout whose nodes you can pull around. Its three projects' worth of notes are in the `PROJECTS` table at the top of app.js. Nothing talks to a server.

The window is as wide as the stage allows, short of the page's edge, so all three panes are in view from about 1440px up; below that it keeps 820px and runs off the page. The graph lays itself out in whatever part of its pane is visible.

A few seconds after load, a demo cursor follows a link in the open note, opens a note from the tree, switches the panel to Graph and pulls a node across it; it stops the moment the visitor moves the mouse, scrolls or touches the window.

Behind the hero, `liquid.js` renders a WebGL shader (liquid chrome with a split-colour edge, after Paper's liquid metal) at half resolution; it flows slowly, bends toward the pointer, and pauses off screen. In the preview every node moves on a spring (the tree) or on the forces between notes (the graph), so a change of layout or a drag carries on from wherever the nodes are. Below the fold, a closing section repeats the download under a curved horizon, then the footer.

Motion follows Emil Kowalski's design-engineering notes: custom ease-out curves, UI transitions under 300ms, a slight scale on press, short staggers, and nothing animates when reduced motion is on.

Add `?still` to the URL to render the page without its entrance animation, for screenshots and social images.

When you change a file, bump the `?v=` on its tag in index.html so browsers don't mix old and new copies.

## Hosted copies

Alex's site hosts a copy at **cucos.zip/tanomu/** (repo `skiezest/me`, folder `tanomu/`, Vercel project `me`), linked first under Projects on the home page. It's this folder with its own `config.js` (footer links, copyright), static Open Graph tags for link previews (`og.jpg` is the hero at 1200×630 with `?still`) and, in that repo's `vercel.json`, `/tanomu` redirected to `/tanomu/` (the page uses relative paths) and the old `/scop` address to `/tanomu/`. When this folder changes, copy it again and keep that config. A link set to `null` in `config.js` is left out of the footer.
