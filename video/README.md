# Launch video

Tanomu's launch film for X (14.25 s, 1350x1080, 60 fps), made in Remotion with the make-motion skill. The story,
scenes and words are in `src/scop/SCRIPT.md`; every moment is a frame in `src/scop/timing.ts`.

The footage is the real app: `scripts/record.mjs` drives the browser build (`npm run web` in the repo root, `?demo`)
in headless Chrome with a slowed clock and writes the clips to `public/scop/` and their marks to `src/scop/clips.ts`.
`scripts/reclip.mjs` rebuilds clips from a recording in `out/rec` without recording again.

```sh
npm install
npm run stills scop       # review stills in out/scop/stills
npm run review scop       # silent review cut, then: npm run jumps scop, npm run energy scop
npm run audio src/scop    # music and effects from src/scop/audio/cues.mjs; npm run audio:check src/scop
npm run master scop       # master at scale 2 with sound, and the thumbnail
npm run x scop            # out/scop/x.mp4, the file to post
```

Remotion is free for individuals and companies of up to 3 people; a larger company needs a Remotion company licence.

## Icon showcase

`src/icons` is a 5.25 s square (2000x2000, 60 fps) for X: every icon that has a `play` animation in the app
(`src/renderer/src/ds/icons.tsx`), on black, playing together three times with a second's hold between plays. It imports
the app's icons, `icons.css` and `tokens.css`, and pauses their CSS animations at the video's time, so a re-render
always matches the app. Timing is in `src/icons/timing.ts`.

```sh
npm run stills icons      # out/icons/stills
npm run master icons      # out/icons/master.mp4
npm run x icons           # out/icons/x.mp4, the file to post
```

## The landing demo, cut for X

`demo/` makes a square loop (1080x1080, 60 fps) from the landing page's demo (`site/demo`), the way Screen Studio
would, with no text: the demo plays at its quick pace (shorter holds), the camera follows the beats in springs, and
at the end the window shrinks into the app icon and opens back out of it onto the first frame. The camera goes close
on the graph as it lights up and grows, and on the Delegate's peek as the row leans toward it. The backdrop is a single
eased glow from the bottom, and every frame gets a little grain so it doesn't band. It records the real page, so after
changing `site/demo`, run `npm run site:build` in the repo root first. It needs Google Chrome, Python 3 with Pillow
and NumPy, and ffmpeg; nothing here uses Remotion.

```sh
node video/demo/record.mjs out/demo-rec 3150 1.3   # frames on the demo's virtual clock at 1.3x, and log.json (about 3 min)
node video/demo/cards.mjs out/demo-cards           # the backdrop and the icon (cards.html)
python3 video/demo/compose.py out/demo-rec out/demo-cards out/demo-x.mp4
python3 video/demo/compose.py out/demo-rec out/demo-cards out/stills 3.5,12.8   # those moments as PNGs
```

Shots are timed from the demo's beats (`a.mark` in `site/demo/Demo.tsx`), so they follow when the demo's
timing changes; the shots themselves are in `compose.py`. Record at least two runs and a bit: the cut uses the second,
which starts in the state the first ended in, so the loop is seamless.

## Link-preview covers

Covers for the landing page's `og.jpg` (1200×630, captured at 2x), on the brand's background: near-black, one eased
glow from the bottom, and the cut's grain (`cover.py`).

```sh
# The icon at the top left and the name lettered at the bottom left
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars --force-device-scale-factor=2 \
  --window-size=1200,630 --virtual-time-budget=3000 --allow-file-access-from-files --screenshot=$PWD/out/cover.png "file://$PWD/video/demo/cover.html"
# The line, and the landing demo's window rising out of the bottom edge, stepped to a beat ('dock' + 1.8 s)
node video/demo/og.mjs out/cover.png dock 1800
python3 video/demo/cover.py out/cover.png out/og.jpg   # adds the grain
```

## Peeking columns and windows

`peek/` makes square loops (1080x1080, 60 fps) showing off a way to switch between things without a handle: what
doesn't fit peeks in about 30px at an edge under a gradient mask. Rest the pointer on a peek and it leans 70px further
in, with a label saying where it goes; click and everything slides over on a spring, and what you left becomes the
peek at the other edge. It isn't Tanomu's UI, and there are three scenes, all light, in Tanomu's type and light tokens:

- `columns.html` (the default): one Mail window, too narrow for its four columns (mailboxes, list, message, details).
  The details column peeks in at the window's right edge under the title bar; after the switch the mailboxes peek at
  the left.
- `aqua.html`: the same Mail window as islands in a padded window, like Tanomu's, with a nod to Aqua rather than the
  whole look: SF Pro and SF Symbols, continuous corners, pinstripes in the translucent chrome over a blue swoosh on
  the desktop, one soft gel sheen on the default button, documents drawn as Aqua drew them, and the rest (the
  lights, the buttons, the search, what's selected) flat, as the Mac draws it today. The
  title bar shows which columns are in view: a bar for each, filled as far as it shows. 60px of the island that
  doesn't fit peeks in under a veil, like a closed drawer; point at it and the pointing hand comes up, the whole row
  slides 100px toward it, nothing overlapping, and a small glass button with an arrow fades in on the island; click
  and it slides in and the veil lifts. It needs SF Pro from developer.apple.com/fonts installed, which carries the SF
  Symbols as glyphs: the scene sets them as text and centres each on its ink, so the repo holds only their code
  points (`sf-codepoints.swift` finds one from a symbol's name). (Earlier Aqua cuts: the island sliding out over its
  neighbour at bb91765, the row sliding with a label beside it at 4e2f28d, Inter and drawn icons at b093d2a, gel
  avatars and a named gel pill at 945173d, gel lights at 49f39ae.)
- `windows.html`: four made-up apps (Notes, Mail, Calendar, Reminders) in a strip across a desktop, the current one in
  the middle and its neighbours peeking in at the screen's edges.

`columns.js`, `aqua.js` and `windows.js` drive them on springs from a scripted cursor, in a loop that ends where it
began; `peek.css` is their shared look and content styles. It needs Google Chrome, Python 3 with Pillow, and ffmpeg.

```sh
node video/peek/record.mjs out/peek-rec                            # one loop of the columns, and log.json (under a minute)
node video/peek/record.mjs out/peek-rec aqua                       # the same for the Aqua cut (or windows)
python3 video/peek/compose.py out/peek-rec out/peek-columns-x.mp4  # the cut, with its camera; prints how well the seam matches
node video/peek/record.mjs out/peek-stills columns --at 2.3,4.9    # the scene alone at those times, to check a layout
python3 video/peek/compose.py out/peek-rec out/stills 2.3          # frames of the cut at those times
```

The numbers (peek, lean, mask, widths) are at the top of each scene's script, with the cursor's script and
the loop's length just below them. The camera's shots are in `compose.py`, timed from the scene's beats and placed
from what the scene reports (its edges, its middle shot). A scene with no middle shot gets a camera that holds still
while things slide: a camera move that starts with a slide pans against it, and what slid seems to come back.

Now and then headless Chrome hands back a frame drawn wrong, every tile showing the same piece of the page: a cut of
a frame or two in the video (every cut up to b093d2a has one, near the middle). `cuts.py` finds them; the recorder
runs it and captures those frames again, and `compose.py` stops on any recording that still has one.
