#!/usr/bin/env node
// experiments/47-tiger-leaves-check.mjs: 47 Tiger in the Leaves' own headless check, beside the scene (so its pull
// request holds only new scene files). Held frames for its look loop, the numbers said about them, and two click
// checks that the box's test runs too. Each page is the scene host's in this tool's own muted headless Chrome over this
// checkout's experiments/ (tools/headless-lib.mjs: never the show's port, never ?muted=1, closed on every exit path),
// under ?capture=1, the metronome clock, seed 1, the state held with the scene's ?qaPhase=.
//
//   node experiments/47-tiger-leaves-check.mjs [--out <dir>] [--port 0|8791..] [--only <prefix>] [--jungle]   stills + stride sheet
//     (--jungle: the Blender jungle, ?jungle=glb, the stills named -glb, two more: its growl and shake_off held, and its load's state)
//     (--full: the stills on a 1920x1080 page, the show's size; without it the page's own size)
//   node experiments/47-tiger-leaves-check.mjs --gpu [--port …]                                      GPU time a frame
//   node experiments/47-tiger-leaves-check.mjs --gpu --placeholder [--rounds 3] [--port …]          the placeholder test
//   node experiments/47-tiger-leaves-check.mjs --values <qa/experiments/N.json> [--seconds 24] [--port …]   value gates
//   node experiments/47-tiger-leaves-check.mjs --hitch [--rounds 3] [--seconds 20] [--port …]       the load hitch
//   node experiments/47-tiger-leaves-check.mjs --click [--port …]                                    the click checks
//
// Out (default out/tiger47/, never committed): still-1-jungle, still-2-verse, still-3-drop, still-4-look (.png) and
// stride-sheet.png (8 poses of one stride, 1/8 apart, the tiger alone, black on grey, its far legs dark grey so the
// stride's two halves differ). For each still it prints the share of pixels at luma <= 8 and <= 20 of 255 (black),
// and the share in the tiger's orange (r > 150, 70 < g < 170, b < 90). Needs ffmpeg (the sheet, the counts).
// --gpu: EXT_disjoint_timer_query_webgl2 round each requestAnimationFrame callback (the scene's whole frame), the last
// 120 frames' p50 and p95 in ms, for 47 at its default, held on the drop, at density 1, and 42 Cake Three as the
// reference whose box number is known (scene skill, section 1a); canvas 1920x1080, render scale 0.5 (the default).
// --gpu --placeholder: the same timer for the placeholder test (?placeholder=, 47-tiger-placeholder.mjs) as the box
// times it: canvas 2560x1440 (?w=&h=&dpr=1, #wrap made fullscreen, as qa/check-shared.mjs), render scale 0.5, density
// 1. Cases: 47 today, 47 without its leaf cards (?qaLeaves=0, the base every part sits on), each part alone (the
// shadow over the set, since it needs casters), all, all but the shadow map, and 42 Cake Three. Each 8 s warm-up then
// 12 s timed, --rounds rounds taken in turns; per round and the median of the rounds' p50 and p95. A measure on this
// Mac, whose timer reads differently from the box's (42: about 4.3 ms here, 3.2 on the box): read the differences.
// --values: each variant of the experiment file on this Mac (metronome clock, 1920x1080 page, the file's own params),
// its value rows read after --seconds, and each value.* gate said pass or FAIL: a check before the box, not the box.
// --hitch: the load hitch #639's box run found (the placeholder built on its first drawn frame: one 375 ms frame, a
// click booked late). 47 today, ?placeholder=all and all but the shadow map, with qa/experiments/639.json's params at
// 2560x1440 as the box: the longest gap between two requestAnimationFrame callbacks over the whole run and from the
// first frame the placeholder is ready, the clock's own __qa.clockLate (the box's row: late must be 0), and the
// placeholder's warm (tasks, the longest task, its total). The Mac's numbers, not the box's: the box decides.
// --click: clickChecks below, the same code qa/runner/test/tiger47-click.test.mjs runs on the box through Playwright.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome } from '../tools/headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('--out', path.join(ROOT, 'out', 'tiger47'))), ONLY = opt('--only', null), GPU = args.includes('--gpu'), PLACEHOLDER = args.includes('--placeholder'), ROUNDS = Math.max(1, +opt('--rounds', '3') || 3), VALUES = opt('--values', null), SECS = Number(opt('--seconds', '24')), CLICK = args.includes('--click'), HITCH = args.includes('--hitch'), JUNGLE = args.includes('--jungle'), FULL_STILLS = args.includes('--full');
const PORT = +opt('--port', 0) || 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASEQ = 'clock=metronome&audio=clock&capture=1&seed=1&bpm=120';
// --jungle: the Blender jungle's load as __qa gives it, and its warm steps over 30 ms (each file's and the jungle's own)
const JUNGLE_STATE = `(() => { const j = window.__qa && window.__qa.tiger && window.__qa.tiger.jungle; if (!j) return null;
  const w = j.warm, steps = w ? Object.entries(w.files).flatMap(([f, s]) => s.steps.map((n, i) => [f + ' ' + n, s.stepMs[i]])).concat(w.steps.map((n, i) => ['jungle ' + n, w.stepMs[i]])) : [];
  return { state: j.state, error: j.error, ms: j.ms && Math.round(j.ms), longest: w && +w.longestMs.toFixed(1), tasks: w && w.tasks, tri: j.counts && j.counts.triangles, slow: steps.filter(x => x[1] > 30) }; })()`;

// luma and orange shares of a PNG, from ffmpeg's raw RGB
function shares(png) {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 << 20 });
  let k8 = 0, k20 = 0, or = 0; const n = b.length / 3, hist = new Float64Array(256), sum = new Float64Array(256);
  for (let i = 0; i < b.length; i += 3) {
    const r = b[i], g = b[i + 1], bl = b[i + 2], y = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    hist[Math.min(255, Math.floor(y))]++; sum[Math.min(255, Math.floor(y))] += y;
    if (y <= 8) k8++; if (y <= 20) k20++;
    if (r > 150 && g > 70 && g < 170 && bl < 90) or++;
  }
  // the mean luma of the darkest tenth (the brief's stage 2, the backdrop: the blacks not lifted)
  let need = n / 10, tot = 0;
  for (let v = 0; v < 256 && need > 0; v++) { const take = Math.min(need, hist[v]); tot += hist[v] ? sum[v] * take / hist[v] : 0; need -= take; }
  return { black8: 100 * k8 / n, black20: 100 * k20 / n, orange: 100 * or / n, dark10: tot / (n / 10) };
}

// ---- the click checks: a page is { goto(url), key(k), evaluate(expr), wait(ms) }, a Playwright page or a DevTools one,
// with CLICK_INIT run as the first script of every document it loads.
// The page runs on stepped time: CLICK_INIT is the STEPPER of qa/runner/test/flow-lab-proof-lib.mjs (the one
// tools/scene-strip.mjs uses), so the page's clock, timers and frames move only when the checks step them, 1000/60 ms a
// frame. A read of the canvas waits for Chrome's GPU queue, every frame queued before it: on the box's software WebGL
// that held the page more than 2 s, which on the wall clock the scene took as a seek, and it reset (#595, #600). On
// stepped time a read takes no time in the page, however long it takes on the machine. The wall clock is waited on
// only while the page loads and its programs compile.
export const CLICK_INIT = STEPPER;
const FRAME_MS = 1000 / 60;
// The pixels are read inside the page, in the same task as the frame just stepped (the drawing buffer still holds it),
// every 4th pixel each way, each one a letter: o the tiger's orange, t any other warm colour (orange mixed with
// something), and the rest by luma (. under 12, : under 40, - under 80, + above), so a leaf moving over a darker one
// changes letters too. ms: how long the read took on the machine (not in the page).
const SAMPLE = `(() => {
  __flowStep.advance(); __flowStep.frame();
  const c = document.getElementById('c'), g = c.getContext('webgl2'), w = g.drawingBufferWidth, h = g.drawingBufferHeight;
  const fb = g.getParameter(g.FRAMEBUFFER_BINDING); g.bindFramebuffer(g.FRAMEBUFFER, null);
  const px = new Uint8Array(w * h * 4); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, px); g.bindFramebuffer(g.FRAMEBUFFER, fb);
  let s = '', amber = 0;
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
    const i = 4 * (y * w + x), r = px[i], gg = px[i + 1], b = px[i + 2];
    const l = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    s += r > 150 && gg > 70 && gg < 170 && b < 90 ? 'o' : r > gg + 25 && r > 90 && b < 0.6 * r ? 't' : l < 12 ? '.' : l < 40 ? ':' : l < 80 ? '-' : '+';
    if (r > 200 && gg > 150 && gg < 215 && b < 110) amber++;
  }
  return { s, amber, n: s.length, part: window.__qa.tiger.part, q: window.__qa.tiger };
})()`;
const share = (s, ch) => [...s].filter(c => c === ch).length / s.length;
// what the checks found: { name, ok, line } each; the caller prints or asserts them
export async function clickChecks(page, base) {
  const out = [], say = (name, ok, line) => out.push({ name, ok, line });
  // time moves only here: ms of stepped frames, in stretches of a second (one evaluate each)
  const step = async ms => {
    for (let n = Math.round(ms / FRAME_MS); n > 0; n -= 60) await page.evaluate(`(() => { for (let i = 0; i < ${Math.min(60, n)}; i++) { __flowStep.advance(); __flowStep.frame(); } })()`);
  };
  // every read goes through sample() (it steps one frame first): the clock jumps each page's scene counted from its
  // first read to its last (a jump at load, before the first read, is the clock's own start), and the slowest read on
  // the machine; on stepped time no read can make a jump, so the run must count none
  const pages = []; let slowest = 0;
  const sample = async () => {
    const t0 = Date.now(), r = await page.evaluate(SAMPLE), p = pages[pages.length - 1];
    slowest = Math.max(slowest, Date.now() - t0);
    if (p.first === null) p.first = r.q.jumps;
    p.last = r.q.jumps;
    return r;
  };
  // a page is ready when three's programs have compiled (software WebGL on the box takes seconds; the compile's own
  // polling runs on the page's timers and frames, so they are stepped while the wall clock waits), then 3 s more
  const open = async url => {
    await page.goto(url); pages.push({ first: null, last: null });
    const until = async (what, cond, tick) => {
      for (let i = 0; i < what.tries; i++) { if (await page.evaluate(cond)) return; await tick(); }
      throw new Error(`47 click check: ${url} did not load: ${what.name} after ${what.tries} tries`);
    };
    await until({ name: 'no __flowStep or __qa.tiger', tries: 300 }, '!!(window.__flowStep && window.__qa && window.__qa.tiger)', () => page.wait(100));
    await until({ name: "three's programs not compiled", tries: 600 }, '!!window.__qa.tiger.compiled', async () => { await step(FRAME_MS * 2); await page.wait(100); });
    await step(3000);
  };
  const BASE = `${base}/scene.html?s=47-tiger-leaves&clock=metronome&audio=clock&capture=1&seed=1&bpm=120`;
  // 1. hidden by layer order: the crossing held on the drop, the tiger alone (?qaLeaves=0) and among the leaves held
  // closed (?qaClosed=1); no wind, no beat, no rain, no eyes. Where the tiger alone is orange, the leaves' frame is the
  // same orange (the tiger in a gap) or no warm colour at all (a front leaf over it): never a mix, which a see-through
  // tiger or leaf would make. Some of it hidden, some of it seen.
  const held = '&qaPhase=drop&wind=0&beatGain=0&rain=0&eyes=0';
  await open(`${BASE}${held}&qaLeaves=0`);
  const A = await sample();
  await open(`${BASE}${held}&qaClosed=1`);
  const B = await sample();
  let tiger = 0, seen = 0, hidden = 0, mixed = 0;
  for (let i = 0; i < A.s.length; i++) if (A.s[i] === 'o') { tiger++; if (B.s[i] === 'o') seen++; else if (B.s[i] === 't') mixed++; else hidden++; }
  say('the tiger alone is drawn', tiger > 0.01 * A.n, `tiger alone: ${(100 * tiger / A.n).toFixed(1)} % of the frame orange`);
  say('leaves in front hide part of it', hidden > 0.1 * tiger && seen > 0.1 * tiger,
    `among the leaves: ${(100 * seen / tiger).toFixed(1)} % of it seen, ${(100 * hidden / tiger).toFixed(1)} % hidden`);
  say('no see-through mix', mixed < 0.06 * tiger, `mixed (warm but not its orange, edges included): ${(100 * mixed / tiger).toFixed(1)} %`);
  say('no orange where the tiger is not', [...B.s].filter((c, i) => c === 'o' && A.s[i] !== 'o').length < 0.02 * tiger, 'orange only on the tiger');
  // 2. each button's visible result, pressed on the keyboard on the live page (no flank, eyes, rain, wind or push)
  await open(`${BASE}&tiger=0&eyes=0&rain=0&wind=0&beatGain=0`);
  const e0 = await sample();
  await page.key('x'); await step(900);
  const e1 = await sample();
  say('X opens eyes', e0.amber === 0 && e1.amber > 20 && e1.q.triggerEyes === 1, `X: amber pixels ${e0.amber} -> ${e1.amber}`);
  // the share of samples whose letter changes over 1.5 s, with no press (no wind, no push; the leaves still close in
  // slowly as the metronome's level builds) and then with C pressed: parting moves a fifth of the frame more at least
  const diff = (a, b) => { let n = 0; for (let i = 0; i < a.s.length; i++) if (a.s[i] !== b.s[i]) n++; return n / a.s.length; };
  await step(3000);
  const k0 = await sample(); await step(1500);
  const c0 = await sample();
  await page.key('c'); await step(1500);
  const c1 = await sample();
  const still = diff(k0, c0), moved = diff(c0, c1);
  say('C parts the leaves', c1.part > 0.9 && c1.q.triggerParts === 1 && moved > still + 0.2,
    `C: part ${c0.part.toFixed(2)} -> ${c1.part.toFixed(2)}; ${(100 * moved).toFixed(1)} % of the frame changed (${(100 * still).toFixed(1)} % with no press)`);
  await step(5000);
  const z0 = await sample();
  await page.key('z');
  const xy = q => `${q.heroX === null ? '-' : q.heroX.toFixed(1)}/${q.verseX === null ? '-' : q.verseX.toFixed(1)}`;
  let zMax = 0, zq = z0.q; const zTrail = [xy(z0.q)];
  for (let k = 0; k < 8; k++) {
    await step(1000); const z = await sample();
    zMax = Math.max(zMax, share(z.s, 'o')); zq = z.q; zTrail.push(xy(zq));
  }
  // the box's failing Z (#595, #600): the test's own pixel read held the page more than 2 s, past the clock's jump
  // limit, so the scene took each read as a seek and its reset undid the crossing. The checks now run on stepped time.
  // The line keeps what tells such causes apart: the press's count, the clock jumps, where the crossing and the flank
  // are (at the press, then each second), and the scene's presses logged and frames
  say('Z sends the tiger across', share(z0.s, 'o') === 0 && zMax > 0.01 && zq.triggerCrossings === z0.q.triggerCrossings + 1,
    `Z: orange ${(100 * share(z0.s, 'o')).toFixed(1)} % -> up to ${(100 * zMax).toFixed(1)} %; crossings by the button ${z0.q.triggerCrossings} -> ${zq.triggerCrossings}, clock jumps ${z0.q.jumps} -> ${zq.jumps}; crossing/flank x at the press, then each second ${zTrail.join(' ')}; starts ${z0.q.crossStarts} -> ${zq.crossStarts}, flanks ${z0.q.passes} -> ${zq.passes}; presses logged ${z0.q.logged} -> ${zq.logged}, frames ${z0.q.frames} -> ${zq.frames}`);
  // a clock jump resets the scene as if seeked: any check after one reads a scene that started again. On stepped time
  // the checks' frames are 1000/60 ms apart, so there must be none
  const jumps = pages.reduce((n, p) => n + (p.first === null ? 0 : p.last - p.first), 0);
  say('no clock jump while the checks read the scene', jumps === 0,
    `clock jumps while reading: ${pages.map(p => p.first === null ? '-' : p.last - p.first).join(', ')} (one count a page); the slowest read ${slowest.toFixed(0)} ms on the machine, none in the page`);
  return out;
}

async function main() {
const srv = await serveExperiments({ port: PORT });
const chrome = await launchChrome({ path: opt('--chrome', DEFAULT_CHROME), prefix: 'tiger47-check-', name: '47-tiger-leaves-check' });
const errs = [];
chrome.on(m => {
  if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errs.push(m.params.args.map(a => a.value || a.description).join(' '));
});
let code = 0;
try {
  if (CLICK) {
    const page = await chrome.openPage({ url: 'about:blank', width: 1280, height: 720, init: CLICK_INIT, domains: ['Runtime'] });
    const P = { goto: url => chrome.send('Page.navigate', { url }, page.sessionId), wait: sleep, evaluate: page.evaluate,
      key: async k => { for (const type of ['keyDown', 'keyUp']) await chrome.send('Input.dispatchKeyEvent', { type, key: k, code: 'Key' + k.toUpperCase(), text: type === 'keyDown' ? k : undefined }, page.sessionId); } };
    const res = await clickChecks(P, srv.base);
    for (const r of res) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}: ${r.line}`);
    if (res.some(r => !r.ok)) code = 1;
    await page.close();
  } else if (HITCH) {
    const X = JSON.parse(fs.readFileSync(path.join(ROOT, 'qa', 'experiments', '639.json'), 'utf8'));
    const INIT = `(() => { let last = null; const raf = window.requestAnimationFrame.bind(window); window.__gap = { all: 0, shown: 0, frames: 0 };
      window.requestAnimationFrame = cb => raf(t => { const g = window.__gap, now = performance.now(); if (last !== null) { const d = now - last; g.all = Math.max(g.all, d);
        const v = window.__qa && __qa.tiger, p = v && v.placeholder; if (p ? p.ready : v && v.compiled) g.shown = Math.max(g.shown, d); } last = now; g.frames++; cb(t); });
      document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '#wrap{width:100vw !important;height:100vh !important;aspect-ratio:auto !important;margin:0 !important}'; document.head.appendChild(s); }); })();`;
    const sec = Number(opt('--seconds', '20'));
    for (let r = 1; r <= ROUNDS; r++) for (const [label, extra] of [['47 today', {}], ['all', { placeholder: 'all' }], ['all but the shadow map', { placeholder: 'leaves,skin,set,backdrop' }]]) {
      const q = new URLSearchParams({ ...X.params, ...extra, clock: 'metronome', audio: 'clock', bpm: '120', w: '2560', h: '1440', dpr: '1' });
      const page = await chrome.openPage({ url: `${srv.base}/scene.html?${q}`, width: 2560, height: 1440, init: INIT, domains: ['Runtime'] });
      await sleep(sec * 1000);
      const res = await page.evaluate(`(() => { const v = window.__qa && __qa.tiger, p = v && v.placeholder; return { gap: window.__gap, late: window.__qa && __qa.clockLate, ph: p ? { ready: p.ready, triangles: p.triangles, warm: p.warm } : null }; })()`);
      await page.close();
      const L = res.late || {}, w = res.ph && res.ph.warm;
      if (!Number.isFinite(L.late) || L.late !== 0 || (extra.placeholder && !(res.ph && res.ph.ready !== false))) code = 1;   // a placeholder case with no placeholder fails too (review 4)
      console.log(`round ${r} ${label}: longest frame gap ${res.gap.all.toFixed(1)} ms (from the first shown frame ${res.gap.shown.toFixed(1)} ms, ${res.gap.frames} frames) · clockLate late ${L.late} (worst ${L.lateMaxMs} ms, max gap ${L.maxGapMs} ms, look-ahead ${L.lookAheadMs} ms)`
        + (extra.placeholder && !res.ph ? ' · placeholder MISSING (not built)' : '') + (res.ph ? ` · placeholder ${res.ph.ready !== false ? 'ready' : 'NOT ready'}, ${res.ph.triangles} triangles, ${w ? `warmed in ${w.tasks} tasks, longest ${w.longestMs.toFixed(1)} ms, ${w.ms.toFixed(0)} ms in all` : 'no warm (built on its first frame)'}` : ''));
    }
  } else if (VALUES) {
    const X = JSON.parse(fs.readFileSync(path.resolve(VALUES), 'utf8')), rows = Object.entries(X.values);
    const inV = (g, n) => !g.variant || (Array.isArray(g.variant) ? g.variant.includes(n) : g.variant === n);
    let fails = 0;
    for (const v of X.variants) {
      const q = new URLSearchParams({ ...X.params, ...v.params, clock: 'metronome', audio: 'clock', bpm: '120' });
      const page = await chrome.openPage({ url: `${srv.base}/scene.html?${q}`, width: 1920, height: 1080, domains: ['Runtime'] });
      await sleep(SECS * 1000);
      const got = await page.evaluate(`(() => { const __qa = window.__qa || {}; const o = {}; ${rows.map(([k, e]) => `try { o[${JSON.stringify(k)}] = (${e}); } catch (e) { o[${JSON.stringify(k)}] = 'error'; }`).join(' ')} return o; })()`);
      await page.close();
      const out = [];
      for (const g of X.gates.filter(g => g.metric.startsWith('value.') && inV(g, v.name))) {
        const k = g.metric.slice(6), x = got[k];
        const ok = ('equals' in g ? x === g.equals : true) && ('min' in g ? x >= g.min : true) && ('max' in g ? x <= g.max : true);
        if (!ok) { out.push(`  ${g.report ? 'report' : 'FAIL'} ${k} = ${x}: ${g.name}`); if (!g.report) fails++; }
      }
      console.log(`${v.name}: ${rows.map(([k]) => `${k} ${typeof got[k] === 'number' ? +got[k].toFixed(4) : got[k]}`).join(', ')}`);
      for (const l of out) console.log(l);
    }
    console.log(fails ? `${fails} value gate(s) failed` : 'every value gate passed');
    if (fails) code = 1;
  } else if (GPU) {
    const INIT = `(() => { const gp = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, o) { const g = gp.call(this, k, o);
      if (k === 'webgl2' && g && !window.__tq) { const ext = g.getExtension('EXT_disjoint_timer_query_webgl2'); window.__tq = { ext, ms: [] };
        const raf = window.requestAnimationFrame.bind(window), pend = [];
        window.requestAnimationFrame = cb => raf(t => { if (!ext) return cb(t);
          for (const p of pend.slice()) if (g.getQueryParameter(p, g.QUERY_RESULT_AVAILABLE)) { if (!g.getParameter(ext.GPU_DISJOINT_EXT)) window.__tq.ms.push(g.getQueryParameter(p, g.QUERY_RESULT) / 1e6); g.deleteQuery(p); pend.splice(pend.indexOf(p), 1); }
          const q = g.createQuery(); g.beginQuery(ext.TIME_ELAPSED_EXT, q); try { cb(t); } finally { g.endQuery(ext.TIME_ELAPSED_EXT); pend.push(q); } }); }
      return g; }; })();`;
    if (PLACEHOLDER) {
      const FULL = `document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '#wrap{width:100vw !important;height:100vh !important;aspect-ratio:auto !important;margin:0 !important}'; document.head.appendChild(s); });`;
      const T = 's=47-tiger-leaves&density=1', CASES = [['47 today', T], ['47 without its leaf cards', `${T}&qaLeaves=0`],
        ...['leaves', 'skin', 'set', 'set,shadow', 'backdrop', 'all', 'leaves,skin,set,backdrop'].map(p => [p === 'all' ? 'all' : p === 'leaves,skin,set,backdrop' ? 'all but the shadow map' : p.replace(',', ' + ') + ' alone', `${T}&placeholder=${p}`]),
        ['42 cake (reference)', 's=42-cake-three']];
      const got = new Map(CASES.map(([l]) => [l, []])), med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
      for (let r = 1; r <= ROUNDS; r++) for (const [label, q] of CASES) {
        const page = await chrome.openPage({ url: `${srv.base}/scene.html?${q}&${BASEQ}&w=2560&h=1440&dpr=1`, width: 2560, height: 1440, init: INIT.replace(/\}\)\(\);$/, `${FULL} })();`), domains: ['Runtime'] });
        await sleep(8000);
        const n0 = await page.evaluate('window.__tq ? window.__tq.ms.length : 0');
        await sleep(12000);
        const res = await page.evaluate(`(() => { const t = window.__tq; if (!t || !t.ext) return null; const m = t.ms.slice(${n0}).sort((a, b) => a - b); const c = document.querySelector('canvas');
          const v = window.__qa && __qa.tiger; return { n: m.length, p50: m[m.length >> 1], p95: m[Math.floor(m.length * 0.95)], canvas: [c.width, c.height], ph: v && v.placeholder ? v.placeholder.triangles : null }; })()`);
        await page.close();
        if (!res || !res.n) { console.log(`${label}: no timer query on this GPU`); code = 1; continue; }
        got.get(label).push(res);
        console.log(`round ${r} ${label}: p50 ${res.p50.toFixed(2)} ms, p95 ${res.p95.toFixed(2)} ms (${res.n} frames, canvas ${res.canvas.join('x')}${res.ph != null ? `, ${res.ph} placeholder triangles` : ''})`);
      }
      for (const [label, rs] of got) if (rs.length)
        console.log(`median of ${rs.length} ${label}: p50 ${med(rs.map(x => x.p50)).toFixed(2)} ms, p95 ${med(rs.map(x => x.p95)).toFixed(2)} ms (rounds' p50 ${rs.map(x => x.p50.toFixed(2)).join(' / ')})`);
    } else
    for (const [label, q] of [['47 default', 's=47-tiger-leaves'], ['47 held drop', 's=47-tiger-leaves&qaPhase=drop'], ['47 density 1', 's=47-tiger-leaves&density=1'], ['42 cake (reference)', 's=42-cake-three']]) {
      const page = await chrome.openPage({ url: `${srv.base}/scene.html?${q}&${BASEQ}`, width: 1920, height: 1080, init: INIT, domains: ['Runtime'] });
      await sleep(7000);
      const r = await page.evaluate(`(() => { const t = window.__tq; if (!t || !t.ext) return null; const m = t.ms.slice(-120).sort((a, b) => a - b);
        const c = document.querySelector('canvas'); return { n: m.length, p50: m[m.length >> 1], p95: m[Math.floor(m.length * 0.95)], canvas: [c.width, c.height] }; })()`);
      if (!r) { console.log(`${label}: no timer query on this GPU`); code = 1; }
      else console.log(`${label}: p50 ${r.p50.toFixed(2)} ms, p95 ${r.p95.toFixed(2)} ms (${r.n} frames, canvas ${r.canvas.join('x')})`);
      await page.close();
    }
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    const shots = [['still-1-jungle', 'jungle'], ['still-2-verse', 'verse'], ['still-3-drop', 'drop'], ['still-4-look', 'look'],
      ...(JUNGLE ? [['still-5-growl', 'growl', '&qaK=4'], ['still-6-shake', 'shake', '&qaK=3']] : []),
      // the stride sheet is the code-built tiger's (the jungle hides it): not with --jungle
      ...(JUNGLE ? [] : Array.from({ length: 8 }, (_, k) => [`stride-${k}`, 'stride', `&qaK=${k}`]))].filter(s => !ONLY || s[0].startsWith(ONLY));
    const tmp = fs.mkdtempSync(path.join(chrome.prof, 'f-'));
    for (const [name, ph, extra = ''] of shots) {
      // --full: the show's 1920x1080 (render scale 0.5: 540 rows drawn), for a crop at the projector's own pixels
      const page = await chrome.openPage({ url: `${srv.base}/scene.html?s=47-tiger-leaves&${BASEQ}&qaPhase=${ph}${extra}${JUNGLE ? '&jungle=glb' : ''}`, ...(FULL_STILLS ? { width: 1920, height: 1080 } : {}), domains: ['Runtime'] });
      await sleep(JUNGLE ? 9000 : 4500);
      if (JUNGLE) console.log(`${name}: jungle ${JSON.stringify(await page.evaluate(JUNGLE_STATE))}`);
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.sessionId);
      const file = path.join(name.startsWith('stride') ? tmp : OUT, `${name}${JUNGLE ? '-glb' : ''}.png`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      await page.close();
      if (!name.startsWith('stride')) {
        const s = shares(file);
        console.log(`${name}: black ${s.black8.toFixed(1)} % (luma <= 8), ${s.black20.toFixed(1)} % (<= 20); orange ${s.orange.toFixed(1)} %; the darkest tenth's mean luma ${s.dark10.toFixed(2)}`);
      }
    }
    if (!JUNGLE && (!ONLY || ONLY.startsWith('stride'))) {
      const ins = [], f = [];
      for (let k = 0; k < 8; k++) { ins.push('-i', path.join(tmp, `stride-${k}.png`)); f.push(`[${k}]crop=560:300:200:230[c${k}]`); }
      execFileSync('ffmpeg', ['-v', 'error', '-y', ...ins, '-filter_complex', `${f.join(';')};[c0][c1][c2][c3]hstack=4[r0];[c4][c5][c6][c7]hstack=4[r1];[r0][r1]vstack`, path.join(OUT, 'stride-sheet.png')]);
      console.log(`stride-sheet: ${path.join(OUT, 'stride-sheet.png')}`);
    }
  }
} finally { await chrome.close(); srv.close(); }
if (errs.length) { console.error('page errors:\n' + [...new Set(errs)].slice(0, 10).join('\n')); code = 1; }
process.exit(code);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
