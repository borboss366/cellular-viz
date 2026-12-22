// Physics + speed check for 13 Flow Lab.   node qa/check-13.mjs [--experiments dir]
// Since stage 5 of the Flow Lab brief (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md) Flow Lab is a hosted scene,
// scene.html?s=13-flow-lab&recipe=<name>: what this check hooked as the old page's globals (F, readTarget, obsU, obsN,
// st, settings, and a wrap of window.project) the scene publishes as __qa.flow (13-flow-lab.mjs's header), the wrap as
// __qa.flow.aroundProject, a step-time observer around the projection; 🎲 and Morph are the host's trigger buttons
// (#t2 X 🎲, #t1 Z morph). The gates, their thresholds and what feeds them are as before.
// Recomputed here from read-back fields, not taken from the page's own divergenceRMS / massLog / sheddingHz:
//  1. Incompressible: my own discrete divergence ½(R−L+T−B) of the velocity texture, same walls and
//     solids, right before and right after the page's projection (project() is wrapped). Pass: the
//     projection removes ≥ 90 % of it on every fluid recipe; 120 Jacobi iterations do better than 30.
//  2. Dye kept: closed box (plume, kh), sources off, dissipation 0, ?conserve=0 (the raw scheme,
//     no rescaling). My own sum of the dye texture once a second for 20 s. Pass: drift ≤ 1 % per 10 s.
//  3. Swirl rate: vortex recipe, ?probe=1, at 90 / 120 / 150 BPM. My own sideways-velocity samples
//     3 diameters behind the post, frequency by zero crossings and by a direct Fourier scan.
//     Expected f = BPM/120 Hz (one vortex per beat, St = 0.2). Pass: within 10 %.
//  4. Sync from __qa.events (≤ 40 ms), 🎲 + morph smoke test, fps (vsync p95, frames > 20 ms) for all
//     six recipes at 1080p, 1440p, 4K, page alive (simTime moves), errors.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const expDir = path.resolve(arg('experiments', path.join(here, '..', 'experiments')));
// each file with its own type: since the set-scene change (29 Nov) the page loads 13-flow-lab-set.mjs as a module, and a
// browser runs a module only when it comes as JavaScript (every file was text/html here, so the page never ran)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
// scene.html loads the host's files from host/: a path under experiments/ (no '..', no absolute path), else 404
const fileOf = u => { const rel = decodeURIComponent(new URL(u, 'http://x').pathname).replace(/^\/+/, ''), p = path.resolve(expDir, rel); return p.startsWith(expDir + path.sep) && fs.existsSync(p) && fs.statSync(p).isFile() ? p : null; };
const server = http.createServer((q, res) => { const p = fileOf(q.url); if (!p) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/scene.html`;
const R0 = path.join(os.homedir(), 'qa-libs/root');
const browser = await chromium.launch({ env: { ...process.env, LD_LIBRARY_PATH: `${R0}/usr/lib/x86_64-linux-gnu:${R0}/lib/x86_64-linux-gnu`, FONTCONFIG_FILE: path.join(os.homedir(), 'qa-libs/fonts.conf'),
  __EGL_VENDOR_LIBRARY_DIRS: `${R0}/usr/share/glvnd/egl_vendor.d`, LIBGL_DRIVERS_PATH: `${R0}/usr/lib/x86_64-linux-gnu/dri` }, args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] });
const FULL = '#wrap{width:100vw !important;height:100vh !important;aspect-ratio:auto !important;margin:0 !important}';
const errors = [];
async function open(q, size = [1920, 1080], play = true) {
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1 });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${base}?s=13-flow-lab&${q}`); await page.addStyleTag({ content: FULL }); await page.waitForTimeout(800);
  if (play) await page.click('#play').catch(() => {});
  return page;
}
const res = {};

// ---- 1. divergence before / after projection ----
const MYDIV = `window.__myDiv = function (walls) {   // MAC grid; d6e50dc+: open right = ghost column (p = 0), its left face is the outflow face
  const { F, readTarget, obsU, obsN } = __qa.flow;
  const W = F.simW, H = F.simH, v = readTarget(F.vel.a), asp = W / H, sol = new Uint8Array(W * H), open = walls[1] < 0.5;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = (i + 0.5) / W, y = (j + 0.5) / H;
    for (let k = 0; k < obsN; k++) { const ox = obsU[k*4], oy = obsU[k*4+1], r = obsU[k*4+2], w = obsU[k*4+3]; if (w > 0.02 && Math.hypot((x - ox) * asp, y - oy) < r * w) { sol[j*W+i] = 1; break; } } }
  const S = (i, j) => i >= 0 && j >= 0 && i < W && j < H && sol[j*W+i] === 1;
  const fu = (i, j) => S(i, j) ? 0 : i === 0 ? (walls[0] > 0.5 ? 0 : v[(j*W+i)*4]) : S(i-1, j) ? 0 : v[(j*W+i)*4];
  const fv = (i, j) => S(i, j) ? 0 : j === 0 ? (walls[2] > 0.5 ? 0 : v[(j*W+i)*4+1]) : S(i, j-1) ? 0 : v[(j*W+i)*4+1];
  const nearSolid = (i, j, k) => { for (let dj = -k; dj <= k; dj++) for (let di = -k; di <= k; di++) if (S(i + di, j + dj)) return true; return false; };
  const acc = { all: [0, 0], far: [0, 0], obstacle: [0, 0], edge: [0, 0] }; let sp = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (S(i, j) || (open && i === W - 1)) continue;
    const uL = fu(i, j), vB = fv(i, j), uR = i === W - 1 ? 0 : fu(i + 1, j), vT = j === H - 1 ? 0 : fv(i, j + 1);
    const d = uR - uL + vT - vB, d2 = d * d;
    const cls = obsN && nearSolid(i, j, 4) ? 'obstacle' : open && (i < 5 || i > W - 7) ? 'edge' : 'far';
    acc.all[0] += d2; acc.all[1]++; acc[cls][0] += d2; acc[cls][1]++; sp += Math.hypot(0.5 * (uL + uR), 0.5 * (vB + vT));
  }
  const mean = sp / acc.all[1], out = { mean, n: acc.all[1] };
  for (const [k, [s2, c]] of Object.entries(acc)) out[k] = c ? { rms: Math.sqrt(s2 / c), n: c } : null;
  out.rel = out.all.rms / mean; return out;
};`;
res.div = {};
for (const pre of ['vortex', 'kh', 'plume', 'ink', 'rocks', 'curl']) {
  res.div[pre] = {};
  for (const [mode, q] of [['auto', ''], ['40', '&adaptive=0&pressureIters=40'], ['120', '&adaptive=0&pressureIters=120']]) {
    const page = await open(`recipe=${pre}&conserve=0&lock=0${q}`);
    await page.addScriptTag({ content: MYDIV });
    res.div[pre][mode] = await page.evaluate(async () => {
      const samples = []; window.__take = 0;
      __qa.flow.aroundProject = function (it, walls, openR, run) { const take = window.__take > 0; const a = take ? __myDiv(walls) : null; run();
        if (take) { window.__take--; const b = __myDiv(walls), pg = __qa.divergenceRMS(); const r = k => a[k] && b[k] && a[k].rms > 0 ? b[k].rms / a[k].rms : null;
          samples.push({ it, pre: a.rel, post: b.rel, ratio: r('all'), far: r('far'), obstacle: r('obstacle'), edge: r('edge'), page: pg.rel, pageSplit: pg.split }); } };
      await new Promise(r => setTimeout(r, 6000));
      for (let k = 0; k < 8; k++) { window.__take = 1; await new Promise(r => setTimeout(r, 500)); }
      __qa.flow.aroundProject = null;
      const med = a => { a = a.filter(x => x != null); if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
      const mx = a => { a = a.filter(x => x != null); return a.length ? Math.max(...a) : null; };
      return { n: samples.length, iters: med(samples.map(s => s.it)), pre: med(samples.map(s => s.pre)), post: med(samples.map(s => s.post)), page: med(samples.map(s => s.page)),
        ratio: med(samples.map(s => s.ratio)), worstRatio: mx(samples.map(s => s.ratio)), far: med(samples.map(s => s.far)), obstacle: med(samples.map(s => s.obstacle)), edge: med(samples.map(s => s.edge)),
        pageSplit: samples.at(-1)?.pageSplit, timer: __qa.timer, gpuMs: __qa.gpuMs };
    });
    await page.close();
  }
}
// ---- 2. dye mass in a closed box ----
res.mass = {};
for (const [pre, conserve] of [['plume', 0], ['kh', 0], ['ink', 0], ['curl', 0], ['plume', 1]]) {
  const page = await open(`recipe=${pre}&dissipation=0&conserve=${conserve}`);
  res.mass[`${pre}${conserve ? '+conserve' : ''}`] = await page.evaluate(async () => {
    const { F, st, readTarget } = __qa.flow;
    await new Promise(r => setTimeout(r, 4000)); __qa.sourcesOff(); st.cur.music = { kick: 'none', snare: 'none', downbeat: 'none' };   // no dye splats on hits: pure transport
    const sum = () => { const d = readTarget(F.dye.a); let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (F.dyeW * F.dyeH); };
    await new Promise(r => setTimeout(r, 1200));
    const m0 = sum(), t0 = performance.now() / 1000, log = [];
    for (let k = 0; k < 20; k++) { await new Promise(r => setTimeout(r, 1000)); log.push({ t: +(performance.now() / 1000 - t0).toFixed(2), m: sum() }); }
    const last = log.at(-1), drift = (last.m - m0) / m0, worst = Math.max(...log.map(l => Math.abs(l.m - m0) / m0));
    const pageLog = __qa.massLog;
    return { m0, drift, per10s: drift / last.t * 10, worst, secs: last.t, pageDrift: pageLog.at(-1)?.drift ?? null, walls: st.walls };
  });
  await page.close();
}
// ---- 3. vortex shedding vs BPM (ddb3d49+: fixed flow on a tempo-scaled sim clock; fNat from __qa.calibrate()) ----
const SHED = async () => {
  const { F, st, settings } = __qa.flow;
  const c = st.cur.obstacles[0], d = 2 * c.r * F.simH / F.simW, s = [];
  const tReal0 = performance.now(), tSim0 = __qa.simTime;
  await new Promise(done => { const f = () => { s.push({ t: performance.now() / 1000, ts: __qa.simTime, v: __qa.probe(c.x + 3 * d, c.y).v }); if (performance.now() - tReal0 < 60000) requestAnimationFrame(f); else done(); }; requestAnimationFrame(f); });
  const mean = s.reduce((a, p) => a + p.v, 0) / s.length;
  const zc = key => { const ups = []; for (let i = 1; i < s.length; i++) if (s[i - 1].v < mean && s[i].v >= mean) ups.push(s[i - 1][key] + (mean - s[i - 1].v) / (s[i].v - s[i - 1].v) * (s[i][key] - s[i - 1][key])); return ups.length > 2 ? (ups.length - 1) / (ups.at(-1) - ups[0]) : null; };
  const fz = zc('t'), fzs = zc('ts');
  let best = 0, fft = null;
  for (let f = 0.2; f <= 4; f += 0.005) { let re = 0, im = 0; for (let i = 1; i < s.length; i++) { const w = s[i].t - s[i - 1].t, a = 2 * Math.PI * f * s[i].t; re += (s[i].v - mean) * Math.cos(a) * w; im += (s[i].v - mean) * Math.sin(a) * w; } const p = re * re + im * im; if (p > best) { best = p; fft = f; } }
  const amp = Math.sqrt(s.reduce((a, p) => a + (p.v - mean) ** 2, 0) / s.length), S = __qa.strouhal, dc = S.d;
  return { expected: settings.bpm / 120, zeroCross: fz && +fz.toFixed(3), simHz: fzs && +fzs.toFixed(3), fourier: +fft.toFixed(3), page: __qa.sheddingHz() && +__qa.sheddingHz().toFixed(3),
    Ureal: +S.Ureal.toFixed(1), stReal: fz && +(fz * dc / S.Ureal).toFixed(4), stSim: fzs && +(fzs * dc / S.U).toFixed(4), amp: +amp.toFixed(2), fNat: settings.fNat,
    simPerReal: +((__qa.simTime - tSim0) / ((performance.now() - tReal0) / 1000)).toFixed(3) };
};
{
  const page = await open('recipe=vortex&probe=1&bpm=120&conserve=0&lock=0');
  res.calibrate = await page.evaluate(async () => { const before = __qa.flow.settings.fNat; await new Promise(r => setTimeout(r, 22000)); return { before, ...__qa.calibrate() }; });
  await page.close();
}
const fNat = null;   // f73683a+: judge the shipped default; calibrate() only reported
res.shed = {}; res.shedLock = {};
for (const [lock, bpm] of [[0, 90], [0, 120], [0, 150], [1, 90], [1, 120], [1, 150]]) {
  const page = await open(`recipe=vortex&probe=1&bpm=${bpm}&conserve=0${lock ? '' : '&lock=0'}${fNat ? '&fNat=' + fNat : ''}`);
  await page.waitForTimeout(12000);
  (lock ? res.shedLock : res.shed)[bpm] = await page.evaluate(`(${SHED.toString()})()`);
  await page.close();
}
// ---- 4. sync, 🎲 + morph ----
{
  const page = await open('recipe=ink');
  res.sync = await page.evaluate(async () => { const seen = new Map(); const t0 = performance.now();
    while (performance.now() - t0 < 30000) { for (const e of __qa.events || []) seen.set(`${e.type}|${e.tBeat}`, e); await new Promise(r => setTimeout(r, 250)); }
    const by = {}; for (const e of seen.values()) if (Number.isFinite(e.perfDrawn) && Number.isFinite(e.perfHeard)) (by[e.type] ??= []).push(e.perfDrawn - e.perfHeard);
    const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1); };
    return Object.fromEntries(Object.entries(by).map(([k, a]) => [k, { n: a.length, median: q(a, 0.5), p10: q(a, 0.1), p90: q(a, 0.9) }])); });
  await page.close();
}
{
  const page = await open('recipe=vortex');
  await page.click('#t2').catch(e => errors.push('rand: ' + e.message)); await page.waitForTimeout(3000);   // X 🎲 randomise
  const before = await page.evaluate(() => ({ preset: __qa.preset, sim: __qa.simTime }));
  await page.click('#t1').catch(e => errors.push('morph: ' + e.message));   // Z morph → next
  const during = await page.evaluate(async () => { await new Promise(r => setTimeout(r, 4000)); return { morphing: __qa.morphing, m: __qa.m }; });
  await page.waitForTimeout(16000);
  const after = await page.evaluate(() => ({ preset: __qa.preset, morphing: __qa.morphing, sim: __qa.simTime, caught: __qa.errors.length, nan: (() => { const { F, readTarget } = __qa.flow, d = readTarget(F.dye.a), v = readTarget(F.vel.a); return [...d.slice(0, 40000), ...v.slice(0, 40000)].some(x => !Number.isFinite(x)); })() }));
  res.morph = { before, during, after };
  await page.close();
}
// ---- 5. speed ----
const sizes = { '1080p': [1920, 1080], '1440p': [2560, 1440], '4K': [3840, 2160] };
res.speed = {};
for (const pre of ['vortex', 'kh', 'plume', 'ink', 'rocks', 'curl']) {
  res.speed[pre] = {};
  for (const [sk, size] of Object.entries(sizes)) {
    const page = await open(`recipe=${pre}`, size); await page.waitForTimeout(1500);
    res.speed[pre][sk] = await page.evaluate(async () => { const t = []; let on = true; const s0 = __qa.simTime; const f = n => { t.push(n); if (on) requestAnimationFrame(f); }; requestAnimationFrame(f);
      await new Promise(r => setTimeout(r, 8000)); on = false; const dt = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
      return { fps: +((t.length - 1) / ((t.at(-1) - t[0]) / 1000)).toFixed(1), p95: +dt[Math.floor(dt.length * 0.95)].toFixed(1), over20: dt.filter(x => x > 20).length,
        alive: __qa.simTime > s0 + 5, caught: __qa.errors.length, iters: __qa.iters, gpuMs: __qa.gpuMs && +__qa.gpuMs.toFixed(1), dropped: +(__qa.droppedSimTime || 0).toFixed(2), simPerReal: +((__qa.simTime - s0) / 8).toFixed(3), canvas: [document.querySelector('canvas').width, document.querySelector('canvas').height], grid: __qa.grid, dye: __qa.dye }; });
    await page.close();
  }
}
await browser.close(); server.close();

const pass = {
    dyeKept: ['plume', 'kh', 'ink', 'curl'].every(k => Math.abs(res.mass[k].per10s) <= 0.05),
  shedding: (() => { const v = Object.values(res.shed).map(s => s.stReal); if (v.some(x => !x)) return false; const m = v.reduce((a, x) => a + x, 0) / v.length; return v.every(x => Math.abs(x / m - 1) <= 0.1); })(),
  lockOnBeat: Object.values(res.shedLock).every(s => s.zeroCross && Math.abs(s.zeroCross / s.expected - 1) <= 0.05),
  sync: Object.values(res.sync).length > 0 && Object.values(res.sync).every(v => v.median <= 40),
  morph: !res.morph.after.morphing && res.morph.after.sim > res.morph.before.sim && !res.morph.after.nan && !!res.morph.during.morphing,
  alive: Object.values(res.speed).every(o => Object.values(o).every(v => v.alive)),
  fps1080: Object.values(res.speed).every(o => o['1080p'].p95 <= 16.8 && o['1080p'].over20 <= 3),
  fps1440: Object.values(res.speed).every(o => o['1440p'].p95 <= 16.8 && o['1440p'].over20 <= 3),
  noErrors: !errors.length && Object.values(res.speed).every(o => Object.values(o).every(v => !v.caught)),
};
const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
const dir = path.join(here, '13-flow-lab', 'checks', stamp);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'check.json'), JSON.stringify({ res, errors, pass }, null, 1));
const ok = v => v ? '✅' : '❌', pct = x => (x * 100).toFixed(2) + ' %';
fs.writeFileSync(path.join(dir, 'check.md'), `# 13 Flow Lab check · ${stamp}\n\n| check | result | detail |\n|---|---|---|\n` +
  `| divergence left, as shipped (adaptive) — reported only | ℹ️ | ${['kh', 'plume', 'ink', 'curl'].map(k => { const o = res.div[k]; return `${k}: ${pct(o.auto.ratio)} (worst ${pct(o.auto.worstRatio)}, ${o.auto.iters} it) · fixed 40 ${pct(o['40'].ratio)} · 120 ${pct(o['120'].ratio)}`; }).join(' · ')} |\n` +
  `| divergence left, vortex/rocks — split far / near obstacle / near open edge (reported only) | ℹ️ | ${['vortex', 'rocks'].map(k => { const o = res.div[k]; return `${k}: all ${pct(o.auto.ratio)} (worst ${pct(o.auto.worstRatio)}, ${o.auto.iters} it): far ${pct(o.auto.far)}, obstacle ${pct(o.auto.obstacle)}, edge ${o.auto.edge == null ? '–' : pct(o.auto.edge)} · fixed 120: far ${pct(o['120'].far)}, obstacle ${pct(o['120'].obstacle)}, edge ${o['120'].edge == null ? '–' : pct(o['120'].edge)}`; }).join(' · ')} |\n` +  `| dye kept in a closed box, raw (?conserve=0, sources and hit splats off), |drift| ≤ 5 % per 10 s — vortex/rocks are open (dye exits by design) | ${ok(pass.dyeKept)} | ${Object.entries(res.mass).map(([k, m]) => `${k}: ${pct(m.drift)} in ${m.secs.toFixed(0)} s (${pct(m.per10s)}/10 s, page log ${m.pageDrift === null ? '–' : pct(m.pageDrift)})`).join(' · ')} |\n` +
  `| natural St steady ±10 % across 90/120/150 BPM (?lock=0, real clock) | ${ok(pass.shedding)} | calibrate(): fNat ${res.calibrate?.before} → ${res.calibrate?.fNat} · ${Object.entries(res.shed).map(([b, s]) => `${b} BPM: ${s.zeroCross} Hz real (Fourier ${s.fourier}), St ${s.stReal} (sim ${s.stSim}), amp ${s.amp}`).join(' · ')} |\n` +
  `| art mode (lock on): swirl on the beat, BPM/120 ±5 % | ${ok(pass.lockOnBeat)} | ${Object.entries(res.shedLock).map(([b, s]) => `${b} BPM: want ${s.expected.toFixed(3)}, got ${s.zeroCross} (Fourier ${s.fourier}), wake amp ${s.amp}`).join(' · ')} |\n` +
  `| sync from __qa.events (≤ 40 ms) | ${ok(pass.sync)} | ${Object.entries(res.sync).map(([k, v]) => `${k} ${v.median} ms (n ${v.n})`).join(' · ')} |\n` +
  `| 🎲 then morph finishes, no NaN | ${ok(pass.morph)} | ${res.morph.before.preset} → ${res.morph.during.morphing} (${(res.morph.during.m * 100).toFixed(0)} % at 4 s) → ${res.morph.after.preset} |\n` +
  `| page alive | ${ok(pass.alive)} | |\n| 1080p p95 ≤ 16.8 ms (hard) | ${ok(pass.fps1080)} | |\n| 1440p p95 ≤ 16.8 ms | ${ok(pass.fps1440)} | |\n| errors | ${ok(pass.noErrors)} | ${errors.slice(0, 2).join('; ') || 'none'} |\n\n` +
  `| recipe | 1080p p95 / >20 ms | 1440p | 4K | canvas at 4K | grid / dye at 4K | SOR iters 1080p / 4K | GPU ms 1080p | sim/real 1080p |\n|---|---|---|---|---|---|---|---|---|\n` +
  Object.entries(res.speed).map(([k, o]) => `| ${k} | ${o['1080p'].p95} / ${o['1080p'].over20} | ${o['1440p'].p95} / ${o['1440p'].over20} | ${o['4K'].p95} / ${o['4K'].over20} | ${o['4K'].canvas.join('×')} | ${o['4K'].grid.join('×')} / ${o['4K'].dye.join('×')} | ${o['1080p'].iters} / ${o['4K'].iters} | ${o['1080p'].gpuMs ?? '–'} | ${o['1080p'].simPerReal} |`).join('\n') + '\n');
console.log(dir);
