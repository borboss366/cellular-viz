#!/usr/bin/env node
// tools/blender/42-cake-load.mjs: how long 42 takes to show its cake on a scene switch, the code-built cake against the
// Blender-made one (?cake=glb, #609), against the slot test's one second (qa/runner/test/slot-smoke.test.mjs: each new
// scene locked within 1 s of its load). A slot switch loads the scene in a fresh iframe, so each run here is a fresh
// page of scene.html in one warm headless Chrome (muted, tools/headless-lib.mjs), alternating the two cakes, real time
// (no stepped clock). Per run, from the page's navigation start (performance.now in the page):
//   clock     the host is up (__qa.clock)
//   drawn     the first animation frame after 42 reports compiled (__qa.cake.compiled): the cake is drawn from here;
//             before it the frame is black, for both cakes
//   file      ?cake=glb only: the file loaded and placed (model.loadMs, from 42's init) and compiled (model.readyMs)
//
//   node tools/blender/42-cake-load.mjs [--runs 10] [--port 8798] [--chrome <path>]
// Prints one line per run and the median and the worst per cake. Exit 0; 1 when a page never draws its cake.
import { DEFAULT_CHROME, serveExperiments, launchChrome } from '../headless-lib.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const RUNS = Number(opt('--runs', 10)), PORT = Number(opt('--port', 8798)), CHROME = opt('--chrome', DEFAULT_CHROME);
const sleep = ms => new Promise(r => setTimeout(r, ms));
// the page's own record: the first frame on which the host is up, and the first on which 42 has compiled
const INIT = `(() => { const t = window.__loadT = {}; const tick = () => {
  if (t.clock === undefined && window.__qa && window.__qa.clock) t.clock = performance.now();
  if (t.drawn === undefined && window.__qa && window.__qa.cake && window.__qa.cake.compiled) { t.drawn = performance.now(); t.model = window.__qa.cake.model || null; }
  if (t.drawn === undefined) requestAnimationFrame(tick); }; requestAnimationFrame(tick); })();`;

const srv = await serveExperiments({ port: PORT });
const chrome = await launchChrome({ path: CHROME, prefix: 'cake-load-', name: '42-cake-load' });
const rows = { code: [], glb: [] };
let bad = 0;
try {
  for (let i = 0; i < 2 * RUNS + 1; i++) {
    const cake = i % 2 ? 'glb' : 'code', warm = i === 0;   // the first page warms the browser and is not counted
    const url = `${srv.base}/scene.html?s=42-cake-three&clock=metronome&audio=clock&capture=1&seed=1&bpm=120&labels=0&cake=${cake}`;
    const page = await chrome.openPage({ url, width: 960, height: 540, init: INIT });
    let t = null;
    for (let k = 0; k < 200 && !(t && t.drawn !== undefined); k++) { await sleep(25); t = await page.evaluate('window.__loadT || null').catch(() => null); }
    await page.close();
    if (!t || t.drawn === undefined) { console.log(`${cake}: never drew its cake`); bad++; continue; }
    const r = { clock: Math.round(t.clock), drawn: Math.round(t.drawn), file: t.model ? `${t.model.state}, loaded ${t.model.loadMs} ms, compiled ${t.model.readyMs} ms from init` : '' };
    console.log(`${warm ? '(warm-up) ' : ''}${cake}: host up ${r.clock} ms, cake drawn ${r.drawn} ms${r.file ? ` · file ${r.file}` : ''}`);
    if (!warm) rows[cake].push(r);
  }
} finally { await chrome.close(); srv.close(); }
const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };
for (const [cake, rs] of Object.entries(rows)) {
  const d = rs.map(r => r.drawn), c = rs.map(r => r.clock);
  console.log(`${cake}: ${rs.length} runs · host up median ${med(c)} ms · cake drawn median ${med(d)} ms, worst ${Math.max(...d)} ms (the slot test's limit: 1000 ms)`);
}
process.exit(bad ? 1 : 0);
