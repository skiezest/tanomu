// Records the film's footage from Scop's browser build (`npm run web`, demo workspace) in one session, so the board,
// the Stage and the review all follow from the same pasted list:
//   delegate  the Delegate, docked beside Working, files the list as tickets and their cards land
//   board     the agents work the board; the first card moves on to Simulator QA by itself
//   stage     the task's Stage: the agent's pointer drives a page live
//   review    the review overview of a finished task, approved
// Usage: node scripts/record.mjs [url]   (default http://localhost:5173/?demo)
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {open, ROOT, sleep} from './capture-lib.mjs';
import {startRecording, toClip} from './record-lib.mjs';

const URL = process.argv[2] ?? 'http://localhost:5173/?demo';
const DPR = 3;
// The page runs SLOW times slower while it is filmed (capture-lib.mjs, slowClock); every wait below is in page time.
const SLOW = Number(process.env.SLOW ?? 10);
const wait = ms => sleep(ms * SLOW);
const clips = {};

// Shot layout, never content: which columns are in frame, new cards above the seeded ones, no rate-limit toast.
const BASE_CSS = `
  .ds-toasts { display: none !important; }
  .board-column[aria-label="Working"] .task-card-slot[data-task-id^="demo-"] { order: 1; }
`;
const DELEGATE_CSS = `.board-column:not([aria-label="Working"]) { display: none !important; }`;
const BOARD_CSS = `.board-column[aria-label="Inbox"], .board-column[aria-label="Needs you"] { display: none !important; }`;

const {browser, page} = await open(URL, {width: 830, height: 660, dpr: DPR, slow: SLOW, storage: {'scop.delegate.inboxCollapsed': 'true'}});
await page.setViewport({width: 830, height: 660, deviceScaleFactor: DPR});
await page.addStyleTag({content: BASE_CSS});
const shotCss = await page.addStyleTag({content: DELEGATE_CSS});
const key = async (k, mods = []) => {
  for (const m of mods) await page.keyboard.down(m);
  await page.keyboard.press(k);
  for (const m of [...mods].reverse()) await page.keyboard.up(m);
};
async function record(name, w, h, run) {
  await page.setViewport({width: w, height: h, deviceScaleFactor: DPR});
  await wait(500);
  const rec = await startRecording(page, name, {width: w * DPR, height: h * DPR, slow: SLOW});
  await wait(300);
  await run(rec);
  const r = await rec.stop();
  toClip(r, join(ROOT, `public/scop/${name}.mp4`));
  clips[name] = {w, h, dpr: DPR, marks: Object.fromEntries(rec.marks.map(m => [m.label, +m.t.toFixed(3)]))};
}

// 1. The Delegate
await page.evaluate(() => {
  const s = window.__scop.getState();
  s.updateSettings({delegatePlacement: 'docked'});
  s.setUi({delegateOpen: true});
});
await wait(600);
const fresh = await page.$('button[aria-label="New conversation"]');
if (fresh) { await fresh.click(); await wait(400); }
await page.focus('textarea.delegate-composer__input');
const LINES = ['Fix the crash when a timer ends', 'Add search to the grocery list', 'Speed up cold launch', 'Support Dynamic Type in recipes'];
for (let i = 0; i < 3; i++) { await page.keyboard.type('- ' + LINES[i]); await key('Enter', ['Shift']); }
let sentAt = 0;
await record('delegate', 830, 660, async rec => {
  rec.mark('type');
  await page.keyboard.type('- ' + LINES[3], {delay: 24 * SLOW});
  await wait(200);
  rec.mark('send');
  sentAt = Date.now();
  await key('Enter');
  await wait(4200);
});

// 2. The board: Working, Simulator QA and Review, with the Delegate closed
await page.evaluate(() => window.__scop.getState().setUi({delegateOpen: false}));
await shotCss.evaluate(el => { el.textContent = ''; });
await page.addStyleTag({content: BOARD_CSS});
await sleep(Math.max(0, sentAt + 7000 * SLOW - Date.now()));
await record('board', 1180, 700, async rec => {
  rec.mark('start');
  await sleep(Math.max(0, sentAt + 15500 * SLOW - Date.now()));
});

// 3. The Stage of a task the Delegate filed
const taskId = await page.evaluate(() => Object.values(window.__scop.getState().tasks).find(t => t.title.startsWith('Add search')).id);
await page.evaluate(id => window.__scop.getState().navigate({kind: 'task', taskId: id}), taskId);
await wait(700);
await key('s', ['Meta', 'Shift']);
await wait(1200);
await record('stage', 1180, 700, async rec => {
  rec.mark('start');
  await wait(7000);
});

// 4. The review of a finished task, approved with its button
await page.evaluate(() => window.__scop.getState().navigate({kind: 'review', taskId: 'demo-ktl-43'}));
await wait(1200);
await record('review', 1180, 700, async rec => {
  rec.mark('start');
  await wait(1800);
  const approve = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith('Approve')));
  const box = await approve.asElement()?.boundingBox();
  clips.approveBox = box;
  rec.mark('approve');
  if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await wait(2500);
});

await browser.close();
// A .ts module, so timing.ts reads it both in the bundle and under node --experimental-strip-types
writeFileSync(join(ROOT, 'src/scop/clips.ts'), `// Written by scripts/record.mjs: each clip's size and its marks, in clip seconds.\nexport default ${JSON.stringify(clips, null, 1)} as const;\n`);
console.log(JSON.stringify(clips, null, 1));
