// Records real footage of Scop's browser build: CDP screencast frames with their timestamps, turned into a constant
// 60 fps clip by ffmpeg (each frame held until the next one arrived). The video then uses the clip frame by frame, so
// every frame of the film is still a pure function of the frame number.
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {extname, join} from 'node:path';
import {ROOT} from './capture-lib.mjs';

export async function startRecording(page, name, {width, height, quality = 92, format = 'jpeg', slow = 1} = {}) {
  const dir = join(ROOT, 'out/rec', name);
  rmSync(dir, {recursive: true, force: true});
  mkdirSync(dir, {recursive: true});
  const cdp = await page.createCDPSession();
  const frames = [];
  const marks = [];
  let t0 = null;
  cdp.on('Page.screencastFrame', async ({data, metadata, sessionId}) => {
    const t = metadata.timestamp;
    if (t0 === null) t0 = t;
    const file = join(dir, `${String(frames.length).padStart(5, '0')}.${format === 'png' ? 'png' : 'jpg'}`);
    writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({file, t: (t - t0) / slow});
    try { await cdp.send('Page.screencastFrameAck', {sessionId}); } catch { /* closed */ }
  });
  await cdp.send('Page.startScreencast', {format, quality, maxWidth: width, maxHeight: height, everyNthFrame: 1});
  return {
    /** A named moment in the clip, in seconds from its first frame. */
    mark(label) { const t = t0 === null ? 0 : (Date.now() / 1000 - t0) / slow; marks.push({label, t}); console.log(`mark ${label} at ${t.toFixed(3)} s`); },
    frames, marks, dir, cdp,
    async stop() {
      await cdp.send('Page.stopScreencast');
      return {frames, dir};
    },
  };
}

/** Frames with timestamps to a constant-rate clip: output frame k shows the newest frame captured by k / fps.
 * Not ffmpeg's concat demuxer with `duration`: it puts JPEG frames on a 1/25 s time base, so a 200 fps capture came
 * out stepping at 25 fps. Each output frame is a link to its source frame, read back at exactly `fps`. */
export function toClip({frames, dir}, out, {fps = 60, crf = 10} = {}) {
  // The capture's times, kept beside its frames so scripts/reclip.mjs can rebuild the clip without filming again.
  writeFileSync(join(dir, 'list.txt'), frames.map((f, j) => `file '${f.file}'\nduration ${((frames[j + 1]?.t ?? f.t + 1 / fps) - f.t).toFixed(6)}`).join('\n') + '\n');
  const seq = join(dir, 'seq');
  rmSync(seq, {recursive: true, force: true});
  mkdirSync(seq, {recursive: true});
  const n = Math.floor(frames.at(-1).t * fps) + 1;
  let i = 0;
  for (let k = 0; k < n; k++) {
    while (i + 1 < frames.length && frames[i + 1].t <= k / fps + 1e-9) i++;
    symlinkSync(frames[i].file, join(seq, `${String(k).padStart(6, '0')}${extname(frames[i].file)}`));
  }
  mkdirSync(join(out, '..'), {recursive: true});
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(fps), '-i', join(seq, `%06d${extname(frames[0].file)}`),
    '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf),
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', out]);
  const gaps = frames.slice(1).map((f, j) => f.t - frames[j].t);
  const dur = frames.at(-1).t;
  console.log(`clip ${out}: ${frames.length} frames over ${dur.toFixed(2)} s (${(frames.length / dur).toFixed(1)} fps avg, worst gap ${(Math.max(...gaps) * 1000).toFixed(0)} ms)`);
}

/** The frames of a past recording, read back from the times toClip kept (out/rec/<name>/list.txt). */
export function framesFromList(dir) {
  const text = readFileSync(join(dir, 'list.txt'), 'utf8');
  const frames = [];
  let t = 0;
  for (const m of text.matchAll(/file '([^']+)'\nduration ([\d.]+)/g)) { frames.push({file: m[1], t}); t += Number(m[2]); }
  return {frames, dir};
}
