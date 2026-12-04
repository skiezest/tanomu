// Drives Scop's browser build (`npm run web`) in Remotion's headless Chrome and lifts real UI out of it: the page's
// CSS once, and named HTML fragments of each state. The video renders those fragments with Scop's own CSS, so what
// is on screen is the app's markup and tokens, not a redraw, and stays sharp under any camera push.
import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import puppeteer from 'puppeteer-core';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, '..');
const SHELL = join(ROOT, 'node_modules/.remotion/chrome-headless-shell/mac-arm64/chrome-headless-shell-mac-arm64/chrome-headless-shell');

// Slows the page's clock by `slow`: timers, Date, performance.now and requestAnimationFrame here, CSS and Web
// Animations through CDP's playback rate. The screencast then catches `slow` times as many frames of every move, and
// the clip divides the timestamps back (record-lib.mjs), so motion plays at its real speed, smooth at 60 fps.
function slowClock(slow) {
  if (slow === 1) return;
  const perf = performance.now.bind(performance), dateNow = Date.now, RealDate = Date;
  const p0 = perf(), d0 = dateNow();
  const vPerf = () => p0 + (perf() - p0) / slow;
  const vDate = () => d0 + (dateNow() - d0) / slow;
  performance.now = vPerf;
  class SlowDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(vDate()); else super(...a); }
    static now() { return vDate(); }
  }
  globalThis.Date = SlowDate;
  const st = globalThis.setTimeout, si = globalThis.setInterval, raf = globalThis.requestAnimationFrame;
  globalThis.setTimeout = (fn, ms = 0, ...a) => st(fn, ms * slow, ...a);
  globalThis.setInterval = (fn, ms = 0, ...a) => si(fn, ms * slow, ...a);
  globalThis.requestAnimationFrame = cb => raf(() => cb(vPerf()));
}

export async function open(url, {width = 1280, height = 820, dpr = 2, slow = 1, theme = 'dark', storage = {}} = {}) {
  // The screencast only sends frames at the device scale when the browser itself runs at it
  const browser = await puppeteer.launch({executablePath: SHELL, headless: true, args: ['--hide-scrollbars', '--force-color-profile=srgb', `--force-device-scale-factor=${dpr}`]});
  const page = await browser.newPage();
  await page.setViewport({width, height, deviceScaleFactor: dpr});
  await page.emulateMediaFeatures([{name: 'prefers-color-scheme', value: theme}, {name: 'prefers-reduced-motion', value: 'no-preference'}]);
  // Seed storage before the app boots
  await page.evaluateOnNewDocument(entries => {
    if (sessionStorage.getItem('__seeded')) return;
    for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
    sessionStorage.setItem('__seeded', '1');
  }, storage);
  page.on('pageerror', e => console.warn('page error:', e.message));
  await page.evaluateOnNewDocument(slowClock, slow);
  const cdp = await page.createCDPSession();
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', {playbackRate: 1 / slow});
  await page.goto(url, {waitUntil: 'networkidle0'});
  await cdp.send('Animation.setPlaybackRate', {playbackRate: 1 / slow});
  await page.evaluate(() => document.fonts.ready);
  return {browser, page};
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Every CSS rule the page has loaded, as one string, with the html element's attributes. */
export async function css(page) {
  return page.evaluate(() => {
    const out = [];
    for (const sheet of document.styleSheets) {
      try { for (const r of sheet.cssRules) out.push(r.cssText); } catch { /* cross-origin */ }
    }
    const attrs = {};
    for (const a of document.documentElement.attributes) attrs[a.name] = a.value;
    return {css: out.join('\n'), html: attrs};
  });
}

/** A fragment: the element's outerHTML and its box in the page. Inline images are kept as data URLs. */
export async function fragment(page, selector, {all = false} = {}) {
  return page.evaluate(async ({selector, all}) => {
    const els = all ? [...document.querySelectorAll(selector)] : [document.querySelector(selector)].filter(Boolean);
    const toData = async img => {
      if (!img.src || img.src.startsWith('data:')) return;
      try {
        const blob = await (await fetch(img.src)).blob();
        img.src = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      } catch { /* leave it */ }
    };
    const res = [];
    for (const el of els) {
      for (const img of el.querySelectorAll('img')) await toData(img);
      const b = el.getBoundingClientRect();
      res.push({html: el.outerHTML, box: {x: b.x, y: b.y, w: b.width, h: b.height}});
    }
    return all ? res : res[0] ?? null;
  }, {selector, all});
}

export function save(name, data) {
  const file = join(ROOT, 'src/scop/captured', `${name}.json`);
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, JSON.stringify(data, null, 1));
  console.log('wrote', file);
}

export async function shot(page, name) {
  const file = join(ROOT, 'out/capture', `${name}.png`);
  mkdirSync(dirname(file), {recursive: true});
  await page.screenshot({path: file});
  console.log('shot', file);
}
