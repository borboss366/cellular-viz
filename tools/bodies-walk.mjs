// tools/bodies-walk.mjs: the proof of 52's PR 3 (docs/scenes/52-falling-leaves.md, "Done means", PR 3): fake walkers
// through the bodies adapter (experiments/host/bodies.js) into 52 Falling Leaves on the scene host, in its own muted
// headless Chrome (tools/headless-lib.mjs), on a stepped clock (the STEPPER of qa/runner/test/flow-lab-proof-lib.mjs:
// 60 frames a second, nothing slept but the files loading). 960x540, seed 1, the metronome clock, no audio device.
// The clock is held still until the scene is ready, so every run starts its frames from the same moment.
//
//   node tools/bodies-walk.mjs same [--other <checkout>]
//     Walkers off: the frames at 2, 6, 12 and 20 s, as pixels, of scene.html with no ?walkers, with ?walkers=0, and
//     (--other) of another checkout's experiments/ (main, without the adapter). Prints each frame's hash and how many
//     pixels differ from the first run, and a control (the first address again). One page is loaded first and not
//     counted: the first page in a fresh Chrome draws a little differently. Exit 1 when any differs.
//   node tools/bodies-walk.mjs walk --people 1|2
//     The walkers' answer, against the same run with walkers off. At sample times while a walker crosses: the leaves in
//     the air inside the stretch it walked in the last 1.5 s, in bands by height over or under the stroke's line (BANDS):
//     their mean speed along the walker's way (m/s) and the share moving against it (along < -0.1 m/s). Then the
//     settling: the mean horizontal speed of the leaves in the air, both runs, every 0.5 s after the walker has left.
//   node tools/bodies-walk.mjs clip --people 1|2 --out <file.mp4> [--from 6] [--seconds 20]
//     A clip for the user: 30 frames a second of the stepped run (every 2nd frame), with a thin ring drawn by this
//     tool (not the scene) where each fake walker truly is. ffmpeg (on PATH) makes the mp4.
// Never the box, never the show's ports: its server takes an ephemeral 127.0.0.1 port.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { ROOT, launchChrome } from './headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';
import { pathOf } from '../experiments/bodies-fake.mjs';
import { ROW } from '../experiments/host/bodies.js';
import { camera } from '../experiments/52-falling-leaves-math.mjs';

const W = 960, H = 540, FPS = 60, T0 = 1;   // the STEPPER's clock starts at 1000 ms: the host's t is 1 s at the first frame
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.glb': 'model/gltf-binary' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function args(argv) {
  const o = { mode: argv[0], other: null, people: 1, out: null, from: 6, seconds: 20 };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i], v = argv[++i];
    if (a === '--other') o.other = path.resolve(v);
    else if (a === '--people') o.people = Number(v);
    else if (a === '--out') o.out = path.resolve(v);
    else if (a === '--from') o.from = Number(v);
    else if (a === '--seconds') o.seconds = Number(v);
    else throw new Error(`unknown option ${a}`);
  }
  if (!['same', 'walk', 'clip'].includes(o.mode)) throw new Error('usage: node tools/bodies-walk.mjs same [--other <checkout>] | walk --people 1|2 | clip --people 1|2 --out <file.mp4>');
  if (o.mode !== 'same' && ![1, 2].includes(o.people)) throw new Error('--people 1 or 2');
  if (o.mode === 'clip' && !o.out) throw new Error('clip needs --out <file.mp4>');
  return o;
}

// one server over each checkout's experiments/: /<n>/... is checkout n
function serve(roots) {
  const srv = http.createServer((q, r) => {
    const m = decodeURIComponent(new URL(q.url, 'http://x').pathname).match(/^\/(\d+)\/(.*)$/);
    const root = m && roots[+m[1]], f = root && path.normalize(path.join(root, 'experiments', m[2]));
    if (!f || !f.startsWith(path.join(root, 'experiments') + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  return new Promise(res => srv.listen(0, '127.0.0.1', () => res({ base: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } })));
}

// the leaves' state as the scene's own motion check reads it (52's flight read(): four RGBA32F textures): a tap on
// readPixels keeps the last four float reads of the state's size, and __qa.fallingLeavesMotion makes the scene read
const TAP = `(() => { const P = WebGL2RenderingContext.prototype, read = P.readPixels; window.__leafReads = [];
  P.readPixels = function (...a) { const r = read.apply(this, a), d = a[6]; if (d instanceof Float32Array && d.length === 8192 * 4) { window.__leafReads.push(d); if (window.__leafReads.length > 4) window.__leafReads.shift(); } return r; }; })();`;
const INIT = `${STEPPER}\n${TAP}`;

const PAGE_HELPERS = `(() => {
  window.__bw = {
    step(n) { for (let i = 0; i < n; i++) { __flowStep.advance(); __flowStep.frame(); } return __flowStep.T; },
    pixels() {
      const c = document.getElementById('c'), t = window.__bwT || (window.__bwT = document.createElement('canvas'));
      t.width = c.width; t.height = c.height; const g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0);
      return g.getImageData(0, 0, t.width, t.height).data;
    },
    hash(d) { let h = 2166136261; for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); },
    shot() { const d = this.pixels(); let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode.apply(null, d.subarray(i, i + 32768)); let L = 0; for (let i = 0; i < d.length; i += 4) L += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; return { hash: this.hash(d), mean: L / (d.length / 4), b64: btoa(s), w: document.getElementById('c').width, h: document.getElementById('c').height }; },
    leaves() {
      const m = __qa.fallingLeavesMotion, [A, B] = window.__leafReads, out = [];
      for (let i = 0; i < 8192; i++) { const y = A[i * 4 + 1], lie = A[i * 4 + 3]; if (!(lie < 0) || y < -5 || y > 13) continue; out.push([A[i * 4], y, B[i * 4], B[i * 4 + 1]]); }
      return { motion: m, leaves: out };
    },
  };
})()`;

async function open(C, url) {
  const page = await C.openPage({ url, width: W, height: H, init: INIT, domains: ['Runtime'] });
  for (let i = 0; i < 200; i++) {
    const up = await page.evaluate(`!!(window.__flowStep && window.__qa && window.__qa.clock && document.readyState === 'complete')`).catch(() => false);
    if (up) break; await sleep(100);
  }
  await page.evaluate(PAGE_HELPERS);
  // the clock held still until the scene is ready: frames at the same moment, the files loading on the wall clock
  let ready = false;
  for (let i = 0; i < 600 && !ready; i++) {
    ready = await page.evaluate(`(() => { __flowStep.frame(); const q = __qa.fallingLeaves; return !!(q && q.ready); })()`);
    if (!ready) await sleep(50);
  }
  if (!ready) throw new Error(`not ready: ${url} ${JSON.stringify(await page.evaluate('__qa.errors'))}`);
  return page;
}
// steps the page to host time t (s), then evaluates `then` in the same task (the canvas still holds the last frame:
// its drawing buffer is not preserved)
async function to(page, t, then = 'null') {
  const T = await page.evaluate('__flowStep.T') / 1000, n = Math.max(0, Math.round((t - T) * FPS));
  return page.evaluate(`(() => { __bw.step(${n}); return ${then}; })()`);
}
const query = extra => new URLSearchParams({ s: '52-falling-leaves', clock: 'metronome', audio: 'clock', capture: '1', seed: '1', labels: '0', ...extra }).toString();

async function same(C, srv, o) {
  const runs = [['this checkout, no ?walkers', `${srv.base}/0/scene.html?${query({})}`], ['this checkout, ?walkers=0', `${srv.base}/0/scene.html?${query({ walkers: '0' })}`]];
  if (o.other) runs.push([`--other (no adapter), no ?walkers`, `${srv.base}/1/scene.html?${query({})}`]);
  runs.push(['this checkout, no ?walkers, again (control)', runs[0][1]]);
  const AT = [2, 6, 12, 20], shots = [];
  // the first page in a fresh Chrome draws a little differently (measured: about 10,000 of 2,073,600 pixels at 2 s, the
  // same address loaded again matching every later run), so one page is loaded first and not counted
  { const w = await open(C, runs[0][1]); await to(w, AT[0], '__bw.shot().hash'); await w.close(); }
  for (const [name, url] of runs) {
    const page = await open(C, url), row = [];
    for (const t of AT) row.push(await to(page, t, '__bw.shot()'));
    shots.push([name, row]); await page.close();
  }
  let bad = 0;
  console.log(`walkers off, a 960x540 window, canvas ${shots[0][1][0].w}x${shots[0][1][0].h}, frames at ${AT.join(', ')} s (host time)`);
  for (const [name, row] of shots) {
    const diffs = row.map((s, i) => { const a = Buffer.from(shots[0][1][i].b64, 'base64'), b = Buffer.from(s.b64, 'base64'); let n = 0; for (let p = 0; p < a.length; p += 4) if (a[p] !== b[p] || a[p + 1] !== b[p + 1] || a[p + 2] !== b[p + 2]) n++; return n; });
    bad += diffs.reduce((x, y) => x + y, 0);
    console.log(`  ${name.padEnd(48)} ${row.map((s, i) => `${s.hash} luma ${s.mean.toFixed(2)} (${diffs[i]} px differ)`).join('  ')}`);
  }
  console.log(bad ? `DIFFERENT: ${bad} pixels` : 'identical: every frame of every run');
  return bad ? 1 : 0;
}

// the stroke's line in metres: y = 2.4 + (0.5 - ROW) * high (52's puffAt), x across from the body's x
const cam = camera(16 / 9), LINE_Y = 2.4 + (0.5 - ROW) * cam.high, xm = bx => (bx + 1) / 2 * cam.wide - cam.wide / 2;
// the bands, by height over (+) or under (-) the stroke's line, m: on it; over it; further over; under it
const BANDS = [['on the line', -0.6, 0.6], ['0.6-1.4 over', 0.6, 1.4], ['1.4-3 over', 1.4, 3], ['0.6-1.4 under', -1.4, -0.6]];
function groups(leaves, w, t) {
  const now = pathOf(w, t), back = pathOf(w, t - 1.5);
  if (!now || !back || now.i !== back.i) return null;
  const a = Math.min(xm(now.x), xm(back.x)), b = Math.max(xm(now.x), xm(back.x)), dir = Math.sign(now.x - back.x);
  const g = BANDS.map(([name, lo, hi]) => ({ name, lo, hi, n: 0, along: 0, against: 0 }));
  for (const [x, y, vx] of leaves) {
    if (x < a || x > b) continue;
    const d = y - LINE_Y;
    for (const G of g) if (d >= G.lo && d < G.hi) { G.n++; G.along += vx * dir; if (vx * dir < -0.1) G.against++; }
  }
  return { at: [xm(now.x), dir], g: g.map(q => ({ n: q.n, along: q.n ? q.along / q.n : 0, against: q.n ? q.against / q.n : 0 })) };
}
const meanVx = L => L.length ? L.reduce((s, l) => s + Math.abs(l[2]), 0) / L.length : 0;

async function walk(C, srv, o) {
  const on = await open(C, `${srv.base}/0/scene.html?${query({ walkers: String(o.people) })}`), off = await open(C, `${srv.base}/0/scene.html?${query({})}`);
  // sample times: the second crossing of walker 0 (9 to 14.6 s) and, with two, walker 1's (8.6 to 16.5 s)
  const SAMPLES = [10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14];
  console.log(`${o.people} walker${o.people > 1 ? 's' : ''} (bodies-fake, seed 1, faults on) vs walkers off; leaves in the air; the stroke's line at y ${LINE_Y.toFixed(2)} m`);
  console.log(`  per band: leaves n, mean speed along the walker's way m/s, share against it (along < -0.1 m/s); walkers on | off`);
  console.log(`  t s   walker  at x m  way  ${BANDS.map(([n]) => ('| ' + n).padEnd(31)).join('')}`);
  for (const t of SAMPLES) {
    await to(on, t); await to(off, t);
    const a = await on.evaluate('__bw.leaves()'), b = await off.evaluate('__bw.leaves()');
    for (let w = 0; w < o.people; w++) {
      const G = groups(a.leaves, w, t), B = groups(b.leaves, w, t);
      if (!G) continue;
      const f = (q, r) => `${String(q.n).padStart(3)} ${q.along.toFixed(2).padStart(5)} ${(100 * q.against).toFixed(0).padStart(2)}% | ${r.along.toFixed(2).padStart(5)} ${(100 * r.against).toFixed(0).padStart(2)}%`;
      console.log(`  ${t.toFixed(1).padStart(4)}  ${w}       ${G.at[0].toFixed(2).padStart(6)}  ${G.at[1] > 0 ? ' ->' : ' <-'}  ${G.g.map((q, i) => '| ' + f(q, B.g[i]) + '  ').join('')}`);
    }
  }
  console.log('  settling: mean |horizontal speed| of the leaves in the air, m/s (walkers on / off)');
  let line = '   ';
  for (let t = 14; t <= 18; t += 0.5) {
    await to(on, t); await to(off, t);
    const a = await on.evaluate('__bw.leaves()'), b = await off.evaluate('__bw.leaves()');
    const vis = [...Array(o.people).keys()].filter(w => { const p = pathOf(w, t); return p && Math.abs(p.x) <= 1; });
    line += ` ${t.toFixed(1)} s ${meanVx(a.leaves).toFixed(3)}/${meanVx(b.leaves).toFixed(3)}${vis.length ? '*' : ''}`;
  }
  console.log(line + '   (* a walker in the picture)');
  const q = await on.evaluate('({ bodies: __qa.bodies, gestures: __qa.gestures, m: __qa.fallingLeaves })');
  console.log(`  adapter: ${JSON.stringify(q.bodies)}`);
  console.log(`  inbox: ${JSON.stringify(q.gestures)}`);
  await on.close(); await off.close();
  return 0;
}

async function clip(C, srv, o) {
  const page = await open(C, `${srv.base}/0/scene.html?${query({ walkers: String(o.people) })}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bodies-clip-'));
  await to(page, o.from);
  const n = Math.round(o.seconds * 30);
  for (let i = 0; i < n; i++) {
    const t = o.from + i / 30;
    const rings = [...Array(o.people).keys()].map(w => pathOf(w, t)).filter(p => p && Math.abs(p.x) <= 1).map(p => (p.x + 1) / 2);
    const png = await to(page, t, `(() => { const c = document.createElement('canvas'), w = ${W}, h = ${H}; c.width = w; c.height = h;
      const g = c.getContext('2d'); g.drawImage(document.getElementById('c'), 0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 2; for (const x of ${JSON.stringify(rings)}) { g.beginPath(); g.arc(x * w, ${ROW} * h, h * 0.03, 0, 7); g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,0.8)'; g.font = '14px sans-serif'; g.fillText('52 + ${o.people} fake walker${o.people > 1 ? 's' : ''} (ring: where the walker is, drawn by the clip tool) t ' + ${t.toFixed(2)}.toFixed(1) + ' s', 10, h - 12);
      return c.toDataURL('image/png').split(',')[1]; })()`);
    fs.writeFileSync(path.join(dir, `f${String(i).padStart(4, '0')}.png`), Buffer.from(png, 'base64'));
  }
  await page.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(dir, 'f%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', o.out]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`${o.out}: ${n} frames, ${o.seconds} s from host time ${o.from} s, ${fs.statSync(o.out).size} bytes`);
  return 0;
}

const o = args(process.argv.slice(2));
const srv = await serve([ROOT, o.other].filter(Boolean));
const C = await launchChrome({ prefix: 'bodies-walk-', name: 'bodies-walk' });
let code = 1;
try { code = await ({ same, walk, clip })[o.mode](C, srv, o); }
catch (e) { console.error(e.stack || e); code = 1; }
finally { await C.close(); srv.close(); }
process.exit(code);
