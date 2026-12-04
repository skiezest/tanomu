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
