// tools/lenia-split-shared.mjs: a copy of qa/check-shared.mjs that also writes, to check.json, what the backbeat
// split needs (#590; written in #510's stage 1 as a scratch patch, committed unchanged but for the port check's wording):
// every frame's largest window rise with that window's level before it (flash.riseAll), the failing frames, the worst
// rise window's mean ±1 s, and the clock's beat log (flash.beatLog). The gate's arithmetic and rows are untouched: the
// rows in check.md are the gate's own. Also adds --port (0 or 8791 and up), --angle, --mute-audio and --seed (a seeded
// Math.random before the page's scripts; not used for the box runs).
//   node tools/lenia-split-shared.mjs qa/check-shared.mjs qa/lenia-split-shared.mjs    (the copy is gitignored)
//   node qa/lenia-split-shared.mjs <check-shared's own arguments>
//   node tools/lenia-box-split.mjs <out dir> …                                           (the split, per hit kind)
// #590's three box runs: tools/lenia-box-run.sh.
import fs from 'node:fs';
const [src, dst] = process.argv.slice(2); let s = fs.readFileSync(src, 'utf8');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('not unique: ' + a); s = s.replace(a, b); };
rep(`import { WORKER } from './flash-worker.mjs';`, `import { WORKER as WORKER0 } from './flash-worker.mjs';
const wrep = (w, a, b) => { if (w.split(a).length !== 2) throw new Error('worker: not unique: ' + a); return w.replace(a, b); };
let WORKER = WORKER0;
WORKER = wrep(WORKER, 'let rise = 0, riseAt = null;', 'let rise = 0, riseAt = null, riseW = -1, riseLo = 0;');
WORKER = wrep(WORKER, 'riseAt = [(w % nx) * st, Math.floor(w / nx) * st]; } }', 'riseAt = [(w % nx) * st, Math.floor(w / nx) * st]; riseW = w; riseLo = lo; } }');
WORKER = wrep(WORKER, "note('rise', rise, { at: at(riseAt) });", \`note('rise', rise, { at: at(riseAt) });
  (R.riseAll ||= []).push([+t.toFixed(1), +rise.toFixed(4), +riseLo.toFixed(4)]);
  if (rise > 0.25) (R.riseLog ||= []).push([+t.toFixed(1), ts, +rise.toFixed(4), at(riseAt)]);
  if (rise > (R.riseTr ? R.riseTr.v : 0)) R.riseTr = { v: +rise.toFixed(4), t: ts, tAbs: +t.toFixed(1), at: at(riseAt), w: riseW, end: ts + 1, pts: trHist.map(h => [+(h[0] - ts).toFixed(3), +h[1][riseW].toFixed(4)]) };
  else if (R.riseTr && ts <= R.riseTr.end) R.riseTr.pts.push([+(ts - R.riseTr.t).toFixed(3), +means[R.riseTr.w].toFixed(4)]);\`);`);
rep(`await new Promise(r => server.listen(0, '127.0.0.1', r));`, `{ const p = +arg('port', 0); if (p && p < 8791) throw new Error('--port: 0 or 8791 and up'); }
await new Promise(r => server.listen(+arg('port', 0), '127.0.0.1', r));`);
rep(`'--use-angle=gl-egl', '--ignore-gpu-blocklist'] });`, `'--use-angle=' + arg('angle', 'gl-egl'), '--ignore-gpu-blocklist', '--mute-audio'] });
process.on('exit', () => { try { browser.close(); } catch {} });`);
rep('const INIT = `(() => {', 'const SEED = arg(\'seed\', \'\');\nconst INIT = `(() => {\n  ${SEED ? `{ let a = ${+SEED} >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }` : \'\'}');
rep(`return { ...r, drops, mash,`, `return { ...r, lenia1: window.__lenia1 || null, beatLog: (qa.beatLog || []).map(e => ({ time: e.time, lane: e.lane, now: e.now, t: e.t })), drops, mash,`);
fs.writeFileSync(dst, s);
