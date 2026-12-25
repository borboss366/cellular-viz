// Flow Lab's controls at their ends (#526 stage 6, docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "Stage 6": "at every
// end, alone and all together, for two minutes, no NaN, divergenceRMS bounded, the frame time inside the gate").
//   node qa/check-13-ends.mjs [--experiments dir] [--seconds 120] [--recipes vortex,kh,...] [--only <case words>,...] [--mac] [--out dir]
// Needs a real GPU: the sim's clock is real time with at most 2 steps a frame, so software GL simulates less and
// misses a runaway. The box: the default launch line (check-13's, ANGLE on gl-egl). A Mac: --mac, ANGLE on Metal (its
// gl-egl falls back to SwiftShader) and Chrome's fake audio output (a headless Mac's audio clock stands still at 0, so
// the metronome never reaches a hit and the beat weight stays 0: no hit would act). --only: a case runs when
// "<recipe> <case>" contains any of the comma-separated words (the middle always runs: it bounds the rest).
//
// Per recipe (vortex, kh, ink, plume, rocks, curl), 24 cases, each `seconds` long at 1920x1080 on the metronome:
//   middle        nothing touched: judged on its own fixed bounds first, then the reference for the recipe's other cases
//   <range> 0|1   each of the 10 ranges alone at its bottom and its top (beat through ?beatGain 0 / 3: the fader's ends)
//   all 0, all 1  every range at once at its bottom, at its top
//   wild          swirl, energy, beat, wind, size, speed at the top, thick and fade at the bottom, splat pressed every 2 s
// Every case opens as the set entries do, with their ?map= (empty since #579; the host holds the values: the rig's path); the
// values are held through ?qaControls= (13-flow-lab.mjs: QA's stand-in for the host's held values, which wins over them).
// Samples at 1/4, 2/4, 3/4 and 4/4 of the run read all of the velocity, dye and temperature back and call
// __qa.divergenceRMS(). The middle case cannot bound itself (review #569), so it passes on fixed bounds alone:
//   finite     every value of vel, dye and temp is finite at every sample
//   ceiling    rel <= 0.5 (qa/experiments/569.json's divRel gate) and meanSpeed <= 1000 sim cells a second (today's
//              recipes run at about 30..130; 1000 is some 17 cells a frame at 60 fps, a runaway) at every sample
//   growing    the last sample's rel <= 2 x the half-way sample's (or 0.05, if more), its meanSpeed <= 2 x the half-way's
//              (half-way: 60 s of a 120 s run)
//   frames, errors, map  as below
// Every other case is bounded by its own recipe's middle case, measured first in the same run, and only when that middle
// passed; when it failed, the case is judged on the middle's fixed bounds and fails with "no passed middle". It passes when
//   finite     every value of vel, dye and temp is finite at every sample
//   div        divergenceRMS().rel (rms divergence after the projection / mean speed) <= 3 x the middle case's largest
//              (at least 0.05), at every sample
//   speed      meanSpeed <= 10 x the middle case's largest (no runaway), at every sample
//   growing    the last sample's rel and meanSpeed <= 2 x the half-way sample's (or the middle's largest, if more)
//   frames     check-13's gate over the whole run: p95 <= 16.8 ms, frames over 20 ms <= 0.6 % (3 in 8 s); the 3 frames
//              after each read-back sample are left out (the read-back itself is the check's, not the scene's)
//   errors     no page error, __qa.errors empty
// Written after every case (a 5 h run keeps what it has): qa/13-flow-lab/ends/<stamp>/ends.json and ends.md. Exit 1 when
// any case fails.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const expDir = path.resolve(arg('experiments', path.join(here, '..', 'experiments')));
const SECONDS = Math.max(8, parseFloat(arg('seconds', '120')) || 120);
const RECIPES = arg('recipes', 'vortex,kh,ink,plume,rocks,curl').split(',').filter(Boolean);
const ONLY = arg('only', null) ? arg('only').split(',').filter(Boolean) : null;
const MAC = process.argv.includes('--mac');
const GATE = { DIV_X: 3, DIV_FLOOR: 0.05, SPEED_X: 10, GROW_X: 2, P95_MS: 16.8, OVER20_PCT: 0.6, SKIP_AFTER_SAMPLE: 3, MID_REL_MAX: 0.5, MID_SPEED_MAX: 1000 };
// the ranges besides beat (13-flow-lab-controls.mjs RANGE_NAMES); beat is the host's, its ends through ?beatGain
const OWN = ['energy', 'fade', 'curl', 'wind', 'size', 'colour', 'thick', 'exposure', 'speed'];
const MAP = '';   // the show set's entries have no map since #579 (?map= empty: the scene's own layout, fade on fader4)

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const fileOf = u => { const rel = decodeURIComponent(new URL(u, 'http://x').pathname).replace(/^\/+/, ''), p = path.resolve(expDir, rel); return p.startsWith(expDir + path.sep) && fs.existsSync(p) && fs.statSync(p).isFile() ? p : null; };
const server = http.createServer((q, res) => { const p = fileOf(q.url); if (!p) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/scene.html`;
const R0 = path.join(os.homedir(), 'qa-libs/root');
const browser = await chromium.launch({ env: { ...process.env, LD_LIBRARY_PATH: `${R0}/usr/lib/x86_64-linux-gnu:${R0}/lib/x86_64-linux-gnu`, FONTCONFIG_FILE: path.join(os.homedir(), 'qa-libs/fonts.conf'),
  __EGL_VENDOR_LIBRARY_DIRS: `${R0}/usr/share/glvnd/egl_vendor.d`, LIBGL_DRIVERS_PATH: `${R0}/usr/lib/x86_64-linux-gnu/dri` }, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', ...(MAC ? ['--use-angle=metal', '--disable-audio-output'] : ['--use-angle=gl-egl']), '--ignore-gpu-blocklist'] });   // muted: docs/AGENT_MAC_BUILDERS.md, a Chrome we start
const FULL = '#wrap{width:100vw !important;height:100vh !important;aspect-ratio:auto !important;margin:0 !important}';

// the cases of one recipe: [name, query, splat every 2 s]
function casesOf() {
  const q = (values, beat) => [Object.keys(values).length ? `qaControls=${Object.entries(values).map(([k, v]) => `${k}:${v}`).join(',')}` : '', beat === undefined ? '' : `beatGain=${beat}`].filter(Boolean).join('&');
  const all = v => Object.fromEntries(OWN.map(n => [n, v]));
  return [
    ['middle', q({}), false],
    ...[0, 1].map(v => [`beat ${v}`, q({}, v ? 3 : 0), false]),
    ...OWN.flatMap(n => [0, 1].map(v => [`${n} ${v}`, q({ [n]: v }), false])),
    ['all 0', q(all(0), 0), false], ['all 1', q(all(1), 3), false],
    ['wild', q({ curl: 1, energy: 1, wind: 1, size: 1, speed: 1, thick: 0, fade: 0 }, 3), true],
  ];
}

async function runCase(recipe, query, splats) {
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on('pageerror', e => errors.push(e.message));
  // as the set entries open it: their map (the host holds the values, host/values.js: the rig's path), on the metronome
  await page.goto(`${base}?s=13-flow-lab&recipe=${recipe}&map=${MAP}&clock=metronome&audio=clock${query ? '&' + query : ''}`);
  await page.addStyleTag({ content: FULL }); await page.waitForTimeout(800);
  await page.click('#play').catch(e => errors.push('play: ' + e.message));
  await page.waitForTimeout(2000);
  const r = await page.evaluate(async ({ seconds, splats, skip }) => {
    const t = [], cut = new Set(), samples = [];
    let on = true;
    const f = n => { t.push(n); if (on) requestAnimationFrame(f); };
    requestAnimationFrame(f);
    const sample = () => {
      const { F, readTarget } = __qa.flow;
      let finite = true;
      for (const tex of [F.vel.a, F.dye.a, F.temp && F.temp.a].filter(Boolean)) { const a = readTarget(tex); for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) { finite = false; break; } if (!finite) break; }
      const d = __qa.divergenceRMS();
      for (let k = 0; k <= skip; k++) cut.add(t.length + k);   // the read-back's own hitch
      samples.push({ at: +(performance.now() / 1000).toFixed(1), finite, rel: d.rel, meanSpeed: d.meanSpeed, iters: d.iters });
    };
    const t0 = performance.now(), wait = ms => new Promise(res => setTimeout(res, ms));
    let next = 2000;
    for (let q = 1; q <= 4; q++) {
      const until = t0 + (seconds * 1000 * q) / 4;
      while (performance.now() < until) {
        await wait(Math.min(250, until - performance.now()));
        if (splats && performance.now() - t0 >= next) { __qa.pressTrigger(3); next += 2000; }
      }
      sample();
    }
    on = false;
    const dt = [];
    for (let i = 1; i < t.length; i++) if (!cut.has(i)) dt.push(t[i] - t[i - 1]);
    dt.sort((a, b) => a - b);
    return { frames: dt.length, p95: +dt[Math.floor(dt.length * 0.95)].toFixed(1), over20Pct: +(100 * dt.filter(x => x > 20).length / Math.max(1, dt.length)).toFixed(2),
      samples, caught: __qa.errors.slice(0, 3), iters: __qa.iters, gpuMs: __qa.gpuMs && +__qa.gpuMs.toFixed(1), values: __qa.flow.values, factors: __qa.flow.factors,
      mapped: !!(window.__controls && window.__controls.problems && !window.__controls.problems.length && window.__controls.controls.some(c => c.name === 'fade' && c.control === 'fader4')) };
  }, { seconds: SECONDS, splats, skip: GATE.SKIP_AFTER_SAMPLE });
  await page.close();
  return { ...r, errors };
}

// what every case is held to, middle or not: finite, the frame gate, the map, no errors
function common(r) {
  const why = [];
  if (!r.samples.every(x => x.finite)) why.push('not finite');
  if (!(r.p95 <= GATE.P95_MS)) why.push(`p95 ${r.p95} ms`);
  if (!(r.over20Pct <= GATE.OVER20_PCT)) why.push(`${r.over20Pct} % over 20 ms`);
  if (!r.mapped) why.push('the scene\'s own layout did not resolve (fade not on fader4, or problems)');
  if (r.errors.length || r.caught.length) why.push(`errors: ${[...r.errors, ...r.caught].join('; ').slice(0, 200)}`);
  return why;
}
// the bounds: rel and speed ceilings at every sample, and the growth from the half-way sample to the last
function bounded(r, relB, spB, growRel, growSp) {
  const s = r.samples, half = s[1], last = s[s.length - 1], why = [];
  if (!s.every(x => x.rel <= relB)) why.push(`rel ${Math.max(...s.map(x => x.rel)).toFixed(3)} > ${relB.toFixed(3)}`);
  if (!s.every(x => x.meanSpeed <= spB)) why.push(`speed ${Math.max(...s.map(x => x.meanSpeed)).toFixed(1)} > ${spB.toFixed(1)}`);
  if (!(last.rel <= growRel(half))) why.push(`rel growing ${half.rel.toFixed(3)} -> ${last.rel.toFixed(3)}`);
  if (!(last.meanSpeed <= growSp(half))) why.push(`speed growing ${half.meanSpeed.toFixed(1)} -> ${last.meanSpeed.toFixed(1)}`);
  return why;
}
// the middle: fixed bounds only, nothing measured from itself
function judgeMiddle(r) {
  return [...common(r), ...bounded(r, GATE.MID_REL_MAX, GATE.MID_SPEED_MAX,
    h => Math.max(GATE.GROW_X * h.rel, GATE.DIV_FLOOR), h => GATE.GROW_X * h.meanSpeed)];
}
// any other case: by its recipe's middle when that passed (mid: its maxima), else the middle's fixed bounds and a fail
function judge(r, mid) {
  if (!mid) return [...judgeMiddle(r), 'no passed middle to bound by'];
  return [...common(r), ...bounded(r, Math.max(GATE.DIV_FLOOR, GATE.DIV_X * mid.relMax), GATE.SPEED_X * mid.speedMax,
    h => Math.max(GATE.GROW_X * h.rel, mid.relMax, GATE.DIV_FLOOR), h => Math.max(GATE.GROW_X * h.meanSpeed, mid.speedMax))];
}

const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
const dir = arg('out', null) ? path.resolve(arg('out')) : path.join(here, '13-flow-lab', 'ends', stamp);
fs.mkdirSync(dir, { recursive: true });
const out = { about: 'qa/check-13-ends.mjs', seconds: SECONDS, gate: GATE, started: new Date().toISOString(), recipes: {} };
function write() {
  fs.writeFileSync(path.join(dir, 'ends.json'), JSON.stringify(out, null, 1));
  const rows = [];
  for (const [recipe, R] of Object.entries(out.recipes)) for (const [name, c] of Object.entries(R.cases))
    rows.push(`| ${recipe} | ${name} | ${c.pass ? '✅' : '❌'} | ${Math.max(...c.samples.map(x => x.rel)).toFixed(3)} | ${Math.max(...c.samples.map(x => x.meanSpeed)).toFixed(1)} | ${c.samples.every(x => x.finite) ? 'yes' : 'NO'} | ${c.p95} / ${c.over20Pct} % | ${c.iters} | ${c.gpuMs ?? '–'} | ${c.why.join('; ') || ''} |`);
  const n = rows.length, bad = rows.filter(r => r.includes('❌')).length;
  fs.writeFileSync(path.join(dir, 'ends.md'), `# 13 Flow Lab: the controls' ends · ${stamp}\n\n${SECONDS} s a case at 1920×1080; ${n} cases, ${n - bad} pass, ${bad} fail.\n` +
    `Middle: rel ≤ ${GATE.MID_REL_MAX}, mean speed ≤ ${GATE.MID_SPEED_MAX}, not growing (last ≤ ${GATE.GROW_X} × half-way). Others, once their middle passed: rel ≤ ${GATE.DIV_X} × the recipe's middle max (≥ ${GATE.DIV_FLOOR}), mean speed ≤ ${GATE.SPEED_X} × the middle max, not growing (last ≤ ${GATE.GROW_X} × half-way), p95 ≤ ${GATE.P95_MS} ms, ≤ ${GATE.OVER20_PCT} % over 20 ms.\n\n` +
    `| recipe | case | pass | rel max | mean speed max | finite | p95 ms / over 20 | SOR iters | GPU ms | why |\n|---|---|---|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`);
}

let failed = 0;
for (const recipe of RECIPES) {
  const R = out.recipes[recipe] = { middle: null, cases: {} };
  for (const [name, query, splats] of casesOf()) {
    if (ONLY && name !== 'middle' && !ONLY.some(w => `${recipe} ${name}`.includes(w))) continue;
    const r = await runCase(recipe, query, splats);
    const why = name === 'middle' ? judgeMiddle(r) : judge(r, R.middle);
    // the reference for the recipe's other cases, only once the middle passed its own fixed bounds
    if (name === 'middle' && !why.length) R.middle = { relMax: Math.max(...r.samples.map(x => x.rel)), speedMax: Math.max(...r.samples.map(x => x.meanSpeed)) };
    R.cases[name] = { query, ...r, why, pass: !why.length };
    if (why.length) failed++;
    console.log(`${recipe} ${name}: ${why.length ? 'FAIL ' + why.join('; ') : 'pass'} (p95 ${r.p95} ms, rel max ${Math.max(...r.samples.map(x => x.rel)).toFixed(3)})`);
    write();
  }
}
out.finished = new Date().toISOString(); write();
await browser.close(); server.close();
console.log(dir);
process.exit(failed ? 1 : 0);
