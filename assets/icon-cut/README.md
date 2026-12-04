# The "cut" icon

Scop's reticle as a glowing gradient rim, oversized and cut off by the squircle edge, in the style of Readout's icon. Made on 2026-11-24 (SCP-75) for the project page at cucos.zip/scop. It isn't the app icon (`build/icon.icon`) yet.

- `scop-cut.svg`: the source, a 1024×1024 viewBox. Uses masks and filters, so use PNG renders on the web.
- `scop-cut.cjs`: generates the SVG. `node scop-cut.cjs out.svg '{"palette":"flare"}'` gives the runner-up palette.
- `directions.png`: the directions tried and the chosen icon at 256 to 32 px.

Before it becomes the app icon, it needs the macOS grid (an 824 px squircle with margin and shadow) and a simpler drawing for 32 px and below.
