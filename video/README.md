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
at the end the window shrinks into the app icon and opens back out of it onto the first frame. It records the real
page, so after changing `site/demo`, run `npm run site:build` in the repo root first. It needs Google Chrome, Python 3 with Pillow, and ffmpeg; nothing here
uses Remotion.

```sh
node video/demo/record.mjs out/demo-rec 2700 1.3   # frames on the demo's virtual clock at 1.3x, and log.json (about 3 min)
node video/demo/cards.mjs out/demo-cards           # the backdrop and the icon (cards.html)
python3 video/demo/compose.py out/demo-rec out/demo-cards out/demo-x.mp4
python3 video/demo/compose.py out/demo-rec out/demo-cards out/stills 3.5,12.8   # those moments as PNGs
```

Shots are timed from the demo's beats (`a.mark` in `site/demo/Demo.tsx`), so they follow when the demo's
timing changes; the shots themselves are in `compose.py`. Record at least two runs and a bit: the cut uses the second,
which starts in the state the first ended in, so the loop is seamless.
