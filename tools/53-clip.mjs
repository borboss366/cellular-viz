// tools/53-clip.mjs: 53 Cyber Leaves' clipped pixels (docs/scenes/53-cyber-leaves.md, "The numbers of the port"), for the
// user's rule of 28 Dec (#662, answer 10: an approved look that clips gets its limit at the port's measured value, rounded
// up, with the clip map; the port clips no more than the prototype). 53's own tool: nothing else imports it.
// A pixel is clipped when any channel is >= 254, the box's rule (qa/runner/exp-run.mjs, every 2nd pixel).
//
//   node tools/53-clip.mjs compare <prototype-dir>
//     The port beside the prototype, the same arithmetic on both. The prototype is not in the repo (its page stays on
//     the Mac, docs/scenes/53-cyber-leaves.md): <prototype-dir> is its folder, the one with index.html (claude/cyber-leaves
//     at 00d9433, prototype/53-cyber-leaves/). Stepped time (1/60 s a frame, 120 bpm, a kick each beat), 1920x1080,
//     seed 1, every 10th frame sampled, 10 s warm first. Three cases:
//       fall .6    20 s of the normal fall; the port's music as energy at level .6 / bass .6, the prototype's level .6
//       fall .85   the same at level .85 (the port: bass .7)
//       drop       the breakdown 14 s (level .27 / bass .03), then 20 s loud again: the music's drop fires the glitch,
//                  the whirl and its fade. The prototype's still mode has no drop detector: it is given the port's own
//                  hang and storm, frame by frame (level .05 and no kicks in the breakdown, else .85)
//     Prints the worst and the mean frame per case; writes the clip maps (the worst frame at a third of its light, its
//     clipped pixels in red) to out/53-clip/<proto|port>-<case>.png.
//
//   node tools/53-clip.mjs box [--variant drop|g1] [--seconds 40]
//     The scene host as the box runs it (674.json's params plus clock=metronome&audio=clock), in real time at 1920x1080,
//     sampled as exp-run.mjs samples clip (a frame, then about 90 ms, the next), for --seconds from the page's load. Each
//     sample keeps the page's time and 53's sections (hang, storm, glitch). Prints the worst frame of the box's window
//     (warm-up 4 s + the run 8 s, then 8 s: 12 to 20 s after the load), of each of 53's sections (before, the
//     breakdown, the whirl, the whirl's fade, after) and of every 8 s window, a second apart.
//
// Its own muted headless Chrome (tools/headless-lib.mjs), pages served on an ephemeral 127.0.0.1 port, both closed on exit.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

// the share of clipped pixels in RGBA data, every `stride`-th pixel (the box: 2)
export function clipShare(d, stride = 1) {
  let k = 0, n = 0;
  for (let i = 0; i < d.length; i += 4 * stride) { if (d[i] >= 254 || d[i + 1] >= 254 || d[i + 2] >= 254) k++; n++; }
  return n ? k / n : 0;
}
// the worst sample in [from, from + len) of samples {t, clip}; null when none falls there
export function worstIn(samples, from, len) {
  let w = null; for (const s of samples) if (s.t >= from && s.t < from + len && (!w || s.clip > w.clip)) w = s;
  return w;
}
// every window of `len` seconds, `step` apart, from 0 while it still fits in the samples
export function windows(samples, len, step = 1) {
  const end = samples.length ? samples.at(-1).t : 0, out = [];
  for (let a = 0; a + len <= end + 1e-9; a += step) { const w = worstIn(samples, a, len); if (w) out.push({ from: +a.toFixed(3), worst: w.clip, at: w.t }); }
  return out;
}

// 53's sections from the samples' own metrics: before the breakdown, the breakdown (hang > .5), the whirl (storm >= .99),
// the whirl's fade (after the whirl, storm still above 0), and after it; the worst sample of each (null when none)
export function sectionsOf(samples) {
  const out = { before: null, breakdown: null, whirl: null, fade: null, after: null }; let seen = 0;
  for (const s of samples) {
    const h = +s.hang || 0, st = +s.storm || 0;
    if (st >= .99) seen = 1; const k = h > .5 ? 'breakdown' : st >= .99 ? 'whirl' : seen && st > .005 ? 'fade' : seen ? 'after' : 'before';
    if (!out[k] || s.clip > out[k].clip) out[k] = s;
  }
  return out;
}

const SAMPLER = `window.__clipAcc = null;
window.__clipSample = () => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const t = window.__clipT || (window.__clipT = document.createElement('canvas'));
  if (t.width !== c.width || t.height !== c.height) { t.width = c.width; t.height = c.height; }
  const g = t.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, t.width, t.height); g.drawImage(c, 0, 0);
  const d = g.getImageData(0, 0, t.width, t.height).data; let k = 0, n = 0;
  for (let i = 0; i < d.length; i += 8) { if (d[i] >= 254 || d[i + 1] >= 254 || d[i + 2] >= 254) k++; n++; }
  const s = k / n, A = window.__clipAcc || (window.__clipAcc = { frames: 0, sum: 0, worst: -1, last: null, w: t.width, h: t.height });
  A.frames++; A.sum += s; if (s > A.worst) { A.worst = s; A.last = d.slice(); } return s; };
window.__clipMap = () => { const A = window.__clipAcc, o = new ImageData(A.w, A.h), d = o.data, f = A.last;
  for (let i = 0; i < f.length; i += 4) { if (f[i] >= 254 || f[i + 1] >= 254 || f[i + 2] >= 254) { d[i] = 255; d[i + 1] = 30; d[i + 2] = 30; }
    else { d[i] = f[i] / 3; d[i + 1] = f[i + 1] / 3; d[i + 2] = f[i + 2] / 3; } d[i + 3] = 255; }
  const t = document.createElement('canvas'); t.width = A.w; t.height = A.h; t.getContext('2d').putImageData(o, 0, 0);
  return { worst: A.worst, mean: A.sum / A.frames, frames: A.frames, png: t.toDataURL('image/png') }; };`;

// the port: 53's module alone on a canvas, driven a frame at a time
const PORT = `window.__setup = async (W, H) => {
  const { createScene } = await import('/53-cyber-leaves.mjs');
  const c = document.createElement('canvas'); c.width = W; c.height = H; document.body.style.margin = 0; document.body.appendChild(c);
  const gl = c.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true }), S = window.__scene = createScene();
  S.init(gl, { width: W, height: H, seed: 1 });
  for (let i = 0; i < 900 && !S.qa.ready; i++) { S.frame({ t: 0, beats: 0, energy: { level: 0 } }); await new Promise(r => setTimeout(r, 10)); }
  if (!S.qa.ready) throw new Error('not ready: ' + JSON.stringify(S.qa.view.model)); };
window.__D = { t: 0, beats: 0, run(n, o, sample) { const S = window.__scene, env = [];
  for (let i = 0; i < n; i++) { const was = Math.floor(this.beats + 1e-9); this.t += 1 / 60; this.beats += 2 / 60;
    const kicks = Math.floor(this.beats + 1e-9) > was ? [0] : [], w = 1 + .15 * Math.sin(this.beats * Math.PI * 2);
    S.frame({ t: this.t, beats: this.beats, bpb: 4, kicks, beatWeight: 1, energy: { level: o.level * w, bands: { sub: o.bass * w, kick: o.bass * w } }, controls: { beatGain: 1, intensity: 1, opacity: 1 } });
    if (sample && i === n - 1) window.__clipSample(); env.push([S.qa.metrics.hang, S.qa.metrics.storm]); } return env; } };`;
// the prototype: its page's own still mode (window.__still), driven a frame at a time
const PROTO = `window.__still = true;
window.__setup = async () => { for (let i = 0; i < 150 && !window.__scene; i++) await new Promise(r => setTimeout(r, 100));
  if (!window.__scene) throw new Error('the prototype did not start'); };
window.__D = { t: 0, beats: 0, run(n, o, sample) { const S = window.__scene;
  for (let i = 0; i < n; i++) { const was = Math.floor(this.beats + 1e-9); this.t += 1 / 60; this.beats += 2 / 60;
    const kicks = Math.floor(this.beats + 1e-9) > was && o.kicks !== false ? [0] : [];
    const h = o.env ? o.env[i][0] : o.hang || 0, st = o.env ? o.env[i][1] : o.storm || 0;
    S.frame({ t: this.t, beats: this.beats, kicks: h > .5 ? [] : kicks, energy: { level: o.env ? (h > .5 ? .05 : .85) : o.level }, hang: h, storm: st, controls: { beat: .5, intensity: 1 } });
    if (sample && i === n - 1) window.__clipSample(); } } };`;
const CASES = {
  'fall .6': { port: [[600, { level: .6, bass: .6 }, 0], [1200, { level: .6, bass: .6 }, 1]], proto: [[600, { level: .6 }, 0], [1200, { level: .6 }, 1]] },
  'fall .85': { port: [[600, { level: .85, bass: .7 }, 0], [1200, { level: .85, bass: .7 }, 1]], proto: [[600, { level: .85 }, 0], [1200, { level: .85 }, 1]] },
  // the prototype follows the port's own hang and storm, frame by frame (it has no drop detector in its still mode), so
  // both have the same breakdown, whirl and fade
  drop: { port: [[360, { level: .85, bass: .7 }, 0], [840, { level: .27, bass: .03 }, 1], [1200, { level: .85, bass: .7 }, 1]], proto: 'port' },
};

function serveDir(dir) {
  const root = path.resolve(dir), types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.bin': 'application/octet-stream' };
  const srv = http.createServer((req, res) => {
    const p = path.normalize(path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!p.startsWith(root + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
  });
  return new Promise((r, j) => { srv.once('error', j); srv.listen(0, '127.0.0.1', () => r({ base: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } })); });
}

async function main(argv) {
  const { serveExperiments, launchChrome, ROOT } = await import('./headless-lib.mjs');
  const mode = argv[0], arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  if (mode !== 'compare' && mode !== 'box') { console.error('usage: node tools/53-clip.mjs compare <prototype-dir> | box [--variant drop|g1] [--seconds 40]'); return 2; }
  if (mode === 'compare' && !(argv[1] && fs.existsSync(path.join(argv[1], 'index.html')))) { console.error('53-clip: compare needs the prototype folder, the one with index.html'); return 2; }
  const W = 1920, H = 1080, srv = await serveExperiments({ port: 0 }), psrv = mode === 'compare' ? await serveDir(argv[1]) : null;
  const C = await launchChrome({ prefix: 'cl53-clip-', name: '53-clip' });
  try {
    if (mode === 'compare') {
      const OUT = path.join(ROOT, 'out/53-clip'); fs.mkdirSync(OUT, { recursive: true });
      const res = {};
      for (const [name, c] of Object.entries(CASES)) for (const who of ['port', 'proto']) {
        const p = await C.openPage({ url: who === 'port' ? `${srv.base}/53-cyber-leaves.mjs` : `${psrv.base}/index.html`, width: W, height: H, init: SAMPLER + (who === 'port' ? PORT : PROTO) });
        try {
          await p.evaluate(`window.__setup(${W}, ${H})`);
          const env = [];
          if (c[who] === 'port') { let f = 0; for (const [n, , sample] of c.port) for (let k = 0; k < n; k += 10, f += 10) await p.evaluate(`window.__D.run(10, ${JSON.stringify({ env: c.env.slice(f, f + 10) })}, ${!!sample})`); }
          else for (const [n, o, sample] of c[who]) for (let k = 0; k < n; k += 10) env.push(...(await p.evaluate(`window.__D.run(10, ${JSON.stringify(o)}, ${!!sample})`) || []));
          if (who === 'port') c.env = env;
          const m = await p.evaluate('window.__clipMap()');
          fs.writeFileSync(path.join(OUT, `${who}-${name.replace(/[ .]+/g, '')}.png`), Buffer.from(m.png.split(',')[1], 'base64'));
          (res[name] ||= {})[who] = { worst: +(100 * m.worst).toFixed(3), mean: +(100 * m.mean).toFixed(3), frames: m.frames };
        } finally { await p.close(); }
      }
      console.log('| case | prototype, worst / mean frame | port, worst / mean frame |\n|---|---|---|');
      for (const [name, r] of Object.entries(res)) console.log(`| ${name} | ${r.proto.worst} % / ${r.proto.mean} % | ${r.port.worst} % / ${r.port.mean} % |`);
      console.log(`(${res.drop.port.frames} frames in the drop case, ${res['fall .6'].port.frames} in each fall; maps in out/53-clip/)`);
      return Object.values(res).every(r => r.port.worst <= r.proto.worst) ? 0 : 1;
    }
    const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'qa/experiments/674.json'), 'utf8')), variant = arg('--variant', 'drop'), secs = +arg('--seconds', 40);
    const v = spec.variants.find(x => x.name === variant); if (!v) throw new Error('no variant ' + variant);
    const q = new URLSearchParams({ ...spec.params, ...Object.fromEntries(Object.entries(v.params).map(([k, x]) => [k, String(x)])), clock: 'metronome', audio: 'clock' });
    const p = await C.openPage({ url: `${srv.base}/scene.html?${q}`, width: W, height: H, init: SAMPLER });
    try {
      const samples = await p.evaluate(`new Promise(done => { const out = []; const f = () => {
        const clip = window.__clipSample(), m = (window.__qa && window.__qa.cyberLeaves) || {};
        out.push({ t: performance.now() / 1000, clip, hang: m.hang, stormOn: m.stormOn, storm: m.storm, glitch: m.glitchNow });
        if (performance.now() < ${secs * 1000}) setTimeout(() => requestAnimationFrame(f), 90); else done(out); }; requestAnimationFrame(f); })`);
      const box = worstIn(samples, spec.warmup + spec.seconds, Math.min(spec.seconds, 16)), all = windows(samples, Math.min(spec.seconds, 16));
      const pct = x => (100 * x).toFixed(3) + ' %';
      console.log(`53 on the scene host, variant ${variant} (${q}), ${samples.length} samples in ${secs} s`);
      console.log(`the box's window, ${spec.warmup + spec.seconds} to ${spec.warmup + 2 * spec.seconds} s after the load: worst ${pct(box.clip)} at ${box.t.toFixed(2)} s (hang ${(+box.hang || 0).toFixed(2)}, storm ${(+box.storm || 0).toFixed(2)}, glitch ${(+box.glitch || 0).toFixed(2)})`);
      const sec = sectionsOf(samples);
      console.log('by section, worst frame: ' + Object.entries(sec).map(([k, x]) => `${k} ${x ? `${pct(x.clip)} at ${x.t.toFixed(2)} s` : '–'}`).join(' · '));
      console.log('every 8 s window: ' + all.map(w => `${w.from}s ${pct(w.worst)}`).join(' · '));
      console.log('samples (t s, clip %, hang, storm, glitch): ' + samples.map(s => `${s.t.toFixed(1)} ${(100 * s.clip).toFixed(2)} ${(+s.hang || 0).toFixed(2)} ${(+s.storm || 0).toFixed(2)} ${(+s.glitch || 0).toFixed(2)}`).join(' | '));
      return 0;
    } finally { await p.close(); }
  } finally { await C.close(); srv.close(); if (psrv) psrv.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
