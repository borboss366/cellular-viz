#!/usr/bin/env node
// experiments/46-traveller-video-check.mjs: what node cannot check about 46 Traveller Video, in this tool's own muted headless Chrome
// over this checkout's experiments/ (tools/headless-lib.mjs: never the show's port, never ?muted=1, closed on every exit
// path), on the stepped clock of qa/runner/test/flow-lab-proof-lib.mjs (STEPPER), 120 bpm, seed 1, 960x540 under
// ?capture=1. The plan OKed by the user 24 Dec, "Take care". Each check prints its numbers; exit 1 when one fails.
//   feedback   ?qaFx=feedback, hold on (one map, no cut), 2,000 frames at 60 fps and at 120 fps, four ways: the camera
//              still, at its default drift, at depth 1 with the drift, and at edges 1 with the drift (the most graph
//              lines). Once a bar, at the same place in it, and at frames 500 and 2,000, __qa.traveller.probe() reads
//              the route's and the feedback's targets (values / 4 in 8 bits; the route's target holds the graph's dim
//              edges too). The feedback is never below the route (its mean >= 0.99x the route's), never builds up (its
//              brightest <= the route's x 1.5), and settles: from frame 500 on, the drawn canvas's mean luma stays in
//              a band of 0.8x .. 1.25x its value at frame 500, widened by the drift's own swing where the camera moves
//              (measured on the same page with no effect: see the code)
//   rate       the same 8.25 s of clock (beat 16.5: between kicks) at 60 and at 120 fps, ?qaFx=streaks and ?qaFx=feedback: the canvases' mean luma
//              within 5 % and the mean of their difference (240x135, luma) under 3 of 255
//   jump       ?qaFx=feedback: a clock jump of 8 bars (__qaShift) clears the tunnel: the next frame's feedback target
//              holds no more than the route (its mean <= 1.05x the route's)
//   black      the share of the canvas at luma <= 8 of 255 (Rec. 709, the strip's black rule), for the four stills
//              (none / auto at bars 6, 11, 14, one beat in), and a PNG of each in out/traveller46/
//   ends       the knobs the strip cannot show (they act only when their effect leads): bend under ?qaFx=scan, depth
//              and colour under ?qaFx=feedback, and the graph's edges with no effect (?qaFx=none), each at 0 and 1, bar 6 one beat in; a PNG of each in out/traveller46/
//   buttons    the page's buttons clicked (no ?capture): Z tangle now, X new map, C next effect, V hold; each one's
//              result read back from __qa.traveller
//
//   node experiments/46-traveller-video-check.mjs [--port 0|8791..] [--only feedback,rate,jump,black,ends,buttons] [--chrome <path>]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome, checkPort } from '../tools/headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const PORT = checkPort(opt('--port', '0')), ONLY = (opt('--only', 'feedback,rate,jump,black,ends,buttons')).split(',');
const OUT = path.join(ROOT, 'out', 'traveller46');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [], fail = m => { problems.push(m); console.error(`  FAIL ${m}`); }, ok = (c, m) => (c ? console.log(`  ok   ${m}`) : fail(m));

const srv = await serveExperiments({ port: PORT });
const chrome = await launchChrome({ path: opt('--chrome', DEFAULT_CHROME), prefix: 'trav46-', name: 'traveller46-check' });
const thrown = [];
chrome.on(m => { if (m.method === 'Runtime.exceptionThrown') thrown.push(String((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text).split('\n')[0]); });

// the canvas read in the same task as the last frame (its drawing buffer still holds it): mean luma, black share,
// and optionally the 240x135 luma for a difference
const READ = small => `(() => { const c = document.getElementById('c'), t = window.__t46 || (window.__t46 = document.createElement('canvas'));
  const w = ${small ? 240 : 'c.width'}, h = ${small ? 135 : 'c.height'}; if (t.width !== w || t.height !== h) { t.width = w; t.height = h; }
  const g = t.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, w, h); g.drawImage(c, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, n = d.length / 4; let sum = 0, black = 0; const lum = ${small ? 'new Array(n)' : 'null'};
  for (let i = 0, k = 0; i < d.length; i += 4, k++) { const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += y; if (y <= 8) black++; if (lum) lum[k] = y; }
  return { mean: sum / n, black: black / n, lum }; })()`;
const STEP = (n, ms, extra = 'null') => `(() => { for (let i = 0; i < ${n}; i++) { __flowStep.advance(${ms}); __flowStep.frame(); }
  return { beats: __qa.beats, errors: [].concat(__qa.errors || []).map(String), x: ${extra} }; })()`;

async function open(query, { capture = true } = {}) {
  const q = new URLSearchParams({ s: '46-traveller-video', clock: 'metronome', audio: 'clock', seed: '1', bpm: '120', ...(capture ? { capture: '1' } : {}), ...query });
  const page = await chrome.openPage({ url: `${srv.base}/scene.html?${q}`, width: 960, height: 540, init: STEPPER, domains: ['Runtime'] });
  for (let i = 0; i < 150; i++) { if (await page.evaluate(`!!(window.__flowStep && window.__qa && window.__qa.clock && window.__qa.traveller && document.readyState === 'complete')`).catch(() => false)) return page; await sleep(100); }
  throw new Error(`the page did not start: scene.html?${q} ${thrown.join(' | ')}`);
}
// step to a beat (at most stretch frames per evaluate) at a frame time of ms
async function stepTo(page, beat, ms, extra) {
  let r = await page.evaluate(STEP(0, ms, extra));
  for (let i = 0; i < 400 && r.beats < beat - 1e-6; i++) { const n = Math.max(1, Math.min(120, Math.ceil((beat - r.beats) / (ms / 500) - 1e-6))); r = await page.evaluate(STEP(n, ms, extra)); }
  if (r.errors.length) fail(`page errors: ${r.errors.join(' | ')}`);
  return r;
}

try {
  if (ONLY.includes('feedback')) {
    console.log('feedback: 2,000 frames, ?qaFx=feedback; the camera still, at its default drift, at depth 1 and at edges 1 with the drift');
    // one page, 2,000 frames, hold on (under ?capture=1, which presses Play by itself: the hold must survive Play's
    // reset, #593 review 1); a probe each bar, plus frame 500 and frame 2,000 exactly, at either rate
    const run = async (fps, query) => {
      const page = await open(query), ms = 1000 / fps, rows = [], bar = 2 * fps;   // frames a bar at 120 bpm
      await page.evaluate(`__qa.pressTrigger(4)`);   // the hold switch, through the host (under ?capture=1 there are no buttons)
      const at = [...new Set([...Array.from({ length: Math.floor(2000 / bar) }, (_, i) => (i + 1) * bar), 500, 2000])].sort((a, b) => a - b);
      for (let i = 0, done = 0; i < at.length; done = at[i++]) {
        const f = at[i], r = await page.evaluate(STEP(f - done, ms, `{ probe: __qa.traveller.probe(), canvas: ${READ(false)}, hold: __qa.traveller.hold }`));
        if (!r.x.hold) fail(`${fps} fps: hold did not take`);
        if (r.errors.length) fail(`${fps} fps: page errors ${r.errors.join(' | ')}`);
        rows.push({ f, ...r.x });
      }
      await page.close();
      if (rows[rows.length - 1].f !== 2000) fail(`${fps} fps: stopped at frame ${rows[rows.length - 1].f}`);
      return rows;
    };
    const span = rows => { const v = rows.filter(r => r.f >= 500).map(r => r.canvas.mean); return [Math.min(...v), Math.max(...v)]; };
    for (const fps of [60, 120]) {
      // the drift's own swing: the same page with no effect (?qaFx=none), the same seed, clock and camera. It sets the
      // band for the drift cases: floor = 0.8 x frame 500's canvas x (the plain route's lowest from frame 500 on / its
      // frame-500 value), ceiling = 1.25 x frame 500's canvas x (its highest / its frame-500 value). With the camera
      // still the plain factors are 1 and the band is 0.8x .. 1.25x frame 500, as before.
      const plain = await run(fps, { qaFx: 'none' }), p500 = plain.find(r => r.f === 500).canvas.mean, [plo, phi] = span(plain);
      console.log(`  ${fps} fps, no effect, default drift: canvas ${plo.toFixed(2)}..${phi.toFixed(2)} from frame 500 (frame 500: ${p500.toFixed(2)}): the drift swings it ${(plo / p500).toFixed(2)}x..${(phi / p500).toFixed(2)}x`);
      for (const [name, query, drift] of [['camera still', { camera: '0' }, false], ['default drift', {}, true], ['depth 1, default drift', { depth: '1' }, true], ['edges 1, default drift', { edges: '1' }, true]]) {
        const rows = await run(fps, { qaFx: 'feedback', ...query }), at500 = rows.find(r => r.f === 500).canvas.mean, [lo, hi] = span(rows);
        const floor = 0.8 * at500 * (drift ? plo / p500 : 1), ceil = 1.25 * at500 * (drift ? phi / p500 : 1);
        const under = rows.filter(r => r.probe.feedback.mean < r.probe.route.mean * 0.99), over = rows.filter(r => r.probe.feedback.max > r.probe.route.max * 1.5 + 4 / 255);
        const ratio = rows.map(r => r.probe.feedback.mean / r.probe.route.mean);
        console.log(`  ${fps} fps, ${name}, frame:mean luma ${rows.map(r => `${r.f}:${r.canvas.mean.toFixed(1)}`).join(' ')}`);
        console.log(`  ${fps} fps, ${name}: canvas ${lo.toFixed(2)}..${hi.toFixed(2)} from frame 500 to 2,000 (frame 500: ${at500.toFixed(2)}; band ${floor.toFixed(2)}..${ceil.toFixed(2)}); feedback mean / route mean ${Math.min(...ratio).toFixed(2)}..${Math.max(...ratio).toFixed(2)}; brightest feedback / route ${Math.max(...rows.map(r => r.probe.feedback.max / r.probe.route.max)).toFixed(2)}`);
        ok(!under.length, `${fps} fps, ${name}: never below the route (${under.length} of ${rows.length} probes under)`);
        ok(!over.length, `${fps} fps, ${name}: never builds up (${over.length} of ${rows.length} probes over 1.5x the route's brightest)`);
        ok(lo >= floor && hi <= ceil, `${fps} fps, ${name}: the canvas holds within the band`);
      }
    }
  }
  if (ONLY.includes('rate')) {
    console.log('rate: the same 8 s of clock at 60 and 120 fps');
    for (const fx of ['streaks', 'feedback']) {
      const shots = [];
      for (const fps of [60, 120]) { const page = await open({ qaFx: fx }); const r = await stepTo(page, 16.5, 1000 / fps, READ(true)); shots.push({ ...r.x, beats: r.beats });
        const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 960, height: 540, scale: 1 } }, page.sessionId);
        fs.writeFileSync(path.join(OUT, `rate-${fx}-${fps}.png`), Buffer.from(data, 'base64')); await page.close(); }
      let d = 0; for (let i = 0; i < shots[0].lum.length; i++) d += Math.abs(shots[0].lum[i] - shots[1].lum[i]);
      d /= shots[0].lum.length;
      const rel = Math.abs(shots[0].mean - shots[1].mean) / Math.max(1e-6, shots[0].mean);
      console.log(`  ${fx} (beats ${shots[0].beats.toFixed(4)} / ${shots[1].beats.toFixed(4)}): mean luma ${shots[0].mean.toFixed(2)} at 60, ${shots[1].mean.toFixed(2)} at 120 (${(rel * 100).toFixed(1)} %); mean difference ${d.toFixed(2)} of 255`);
      ok(rel < 0.05, `${fx}: mean luma within 5 %`); ok(d < 3, `${fx}: mean difference under 3 of 255`);
    }
  }
  if (ONLY.includes('jump')) {
    console.log('jump: __qaShift by 8 bars clears the tunnel');
    const page = await open({ qaFx: 'feedback' });
    const before = await page.evaluate(STEP(300, 1000 / 60, '__qa.traveller.probe()'));
    const after = await page.evaluate(`(() => { window.__qaShift = 8; return ${STEP(1, 1000 / 60, '{ p: __qa.traveller.probe(), clears: __qa.traveller.clears }')}; })()`);
    await page.close();
    const b = before.x, a = after.x.p;
    console.log(`  before: feedback mean ${b.feedback.mean.toFixed(4)}, route ${b.route.mean.toFixed(4)}; the frame after: feedback ${a.feedback.mean.toFixed(4)}, route ${a.route.mean.toFixed(4)}; clears ${after.x.clears}`);
    ok(b.feedback.mean > b.route.mean * 1.2, 'a tunnel before the jump');
    ok(a.feedback.mean <= a.route.mean * 1.05 + 1e-4, 'the tunnel is gone after it');
  }
  if (ONLY.includes('black')) {
    console.log('black: the share of the canvas at luma <= 8');
    for (const [name, q, bar] of [['1-plain', { qaFx: 'none' }, 6], ['2-streaks', {}, 6], ['3-scan', {}, 11], ['4-feedback', {}, 14]]) {
      const page = await open(q), r = await stepTo(page, bar * 4 + 1, 1000 / 60, READ(false));
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 960, height: 540, scale: 1 } }, page.sessionId);
      fs.writeFileSync(path.join(OUT, `still-${name}.png`), Buffer.from(data, 'base64'));
      await page.close();
      console.log(`  ${name} (bar ${bar}, beats ${r.beats.toFixed(2)}): black ${(r.x.black * 100).toFixed(1)} %, mean luma ${r.x.mean.toFixed(1)} -> out/traveller46/still-${name}.png`);
      ok(r.x.black < 1, `${name}: not a black frame`);
    }
  }
  if (ONLY.includes('ends')) {
    console.log('ends: bend (scan), depth and colour (feedback), edges (no effect) at 0 and 1');
    for (const [knob, fx] of [['bend', 'scan'], ['depth', 'feedback'], ['colour', 'feedback'], ['edges', 'none']]) for (const v of ['0', '1']) {
      const page = await open({ qaFx: fx, [knob]: v }), r = await stepTo(page, 6 * 4 + 1, 1000 / 60, READ(false));
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 960, height: 540, scale: 1 } }, page.sessionId);
      fs.writeFileSync(path.join(OUT, `end-${knob}-${v}.png`), Buffer.from(data, 'base64'));
      const c = await page.evaluate(`__qa.traveller.controls`); await page.close();
      console.log(`  ${knob} = ${v} (${fx}): black ${(r.x.black * 100).toFixed(1)} %, mean luma ${r.x.mean.toFixed(1)} -> out/traveller46/end-${knob}-${v}.png`);
      ok(c && c[knob] === +v, `${knob} took ${v}`); ok(r.x.black < 1, `${knob} = ${v}: not a black frame`);
    }
  }
  if (ONLY.includes('buttons')) {
    console.log('buttons: clicked on the page');
    const page = await open({}, { capture: false });
    const T = `__qa.traveller`, read = async () => (await page.evaluate(STEP(0, 1000 / 60, `(() => { const t = ${T}; return { tangles: t.tangles, untangling: t.untangling, maps: t.maps, override: t.override, hold: t.hold, lead: t.lead }; })()`))).x;
    const click = id => page.evaluate(`(() => { const b = document.getElementById('${id}'); if (!b) return false; b.click(); return b.textContent; })()`);
    await stepTo(page, 9, 1000 / 60);
    let m0 = await read(), label = await click('t1'), m;
    await page.evaluate(STEP(2, 1000 / 60));
    const m1 = await read();
    ok(label && m1.tangles === m0.tangles + 1 && m1.untangling, `${label}: a cut now (tangles ${m0.tangles} -> ${m1.tangles}, untangling ${m1.untangling})`);
    m0 = await read(); label = await click('t2'); await stepTo(page, 15, 1000 / 60); m = await read();
    ok(label && m.maps === m0.maps + 1, `${label}: a new map on the next beat (maps ${m0.maps} -> ${m.maps})`);
    m0 = await read(); label = await click('t3'); await page.evaluate(STEP(2, 1000 / 60)); m = await read();
    ok(label && m.override && m.lead !== m0.lead, `${label}: the next effect (${m0.lead} -> ${m.lead})`);
    label = await click('t4'); await page.evaluate(STEP(2, 1000 / 60)); m = await read();
    ok(label && m.hold === true, `${label}: hold on`);
    label = await click('t4'); await page.evaluate(STEP(2, 1000 / 60)); m = await read();
    ok(m.hold === false, `${label}: hold off again`);
    await page.close();
  }
} catch (e) { fail(String(e && e.stack || e)); }
if (thrown.length) fail(`thrown: ${thrown.slice(0, 5).join(' | ')}`);
await chrome.close(); srv.close();
console.log(problems.length ? `traveller46-check: ${problems.length} failed` : 'traveller46-check: all passed');
process.exit(problems.length ? 1 : 0);
