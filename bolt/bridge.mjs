#!/usr/bin/env node
// The Femto Bolt's bridge: the joints the camera window sends (one line a picture, UDP, 127.0.0.1:8796) -> the
// `skeletons` message (experiments/host/skeletons.js), as server-sent events on this machine only. No packages.
//   node bolt/bridge.mjs [--replay joints.jsonl] [--height 1.2] [--port 8795]
//   /events                     the messages, for a scene (?skeleton=1 on the scene host)
//   /experiments/scene.html...  the scenes of this checkout, so that a try needs no other server
// --replay plays a saved session in a loop instead of the camera; --height the camera's height over the floor in m
// (else it is learnt from the ankles). It writes nothing.
import dgram from 'node:dgram'; import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { SKELETON_PORT } from '../experiments/host/skeletons.js';

export const UDP_PORT = 8796;
// the window's line { t, capture?, n, p: [[k, mm, then x, y, mm, confidence for each of 19 joints]] }: x, y in tenths of a
// pixel of the 640 x 576 picture, (0, 0) top left, not mirrored; k 0 is nobody sure; confidence 0..1000
export const LIMB_AT = { lh: 10, rh: 11, lf: 17, rf: 18 }, CONF = 300;
export const LENS = { CX: 320, CY: 288, F: 504 };   // the narrow mode's nominal lens, pixels
export const RANGE = [500, 6000];   // mm, a distance a person can have
export const FLOOR = { START: 0.9, FOOT: 0.08, N: 150, ASK: 0.9, FROM: 1.9, NEAR: 600 };   // m, NEAR mm: the ankle's own distance agrees with the body's (a dirty camera's does not); learnt only from FROM on (nearer, a tilted camera reads the floor wrong); an ankle is FOOT over the floor; N readings kept

// every limb is placed at its body's distance: a wrist's own depth jumps to what is behind it
export function createPlacer({ height = null } = {}) {
  const far = new Map(), low = []; let h = height === null ? FLOOR.START : height, learnt = 0;
  return { get height() { return h; }, line(d) {
    if (!d || !Number.isFinite(d.t) || !Array.isArray(d.p)) return null;
    const people = [], seen = new Set();
    for (const a of d.p) {
      if (!Array.isArray(a) || a.length < 78 || !(a[0] > 0)) continue;
      const k = a[0], was = far.get(k); seen.add(k);
      const ok = a[1] > RANGE[0] && a[1] < RANGE[1];   // a body measured at 5 cm or 15 m is a bad signal
      if (!ok && !was) continue;
      const z = ok ? (was ? was + 0.3 * (a[1] / 1000 - was) : a[1] / 1000) : was; far.set(k, z);
      const limbs = {};
      for (const [n, i] of Object.entries(LIMB_AT)) {
        const [u, v, own, c] = a.slice(2 + 4 * i, 6 + 4 * i);
        if (!(c > CONF)) continue;
        const down = (v / 10 - LENS.CY) / LENS.F * z;
        if (height === null && n[1] === 'f' && ok && z > FLOOR.FROM && Math.abs(own - a[1]) < FLOOR.NEAR) { low.push(down); if (low.length > FLOOR.N) low.shift();
          const s = [...low].sort((x, y) => x - y), to = s[Math.floor(FLOOR.ASK * (s.length - 1))] + FLOOR.FOOT; h += (learnt++ < 120 ? 0.05 : 0.02) * (to - h); }
        limbs[n] = [+((LENS.CX - u / 10) / LENS.F * z).toFixed(4), down];   // mirrored: the dancer's left is the picture's left
      }
      for (const l of Object.values(limbs)) l[1] = +(h - l[1]).toFixed(4);
      people.push({ k, limbs });
    }
    for (const k of far.keys()) if (!seen.has(k)) far.delete(k);
    return { type: 'skeletons', v: 1, id: 'bolt', t: Math.round(Number.isFinite(d.capture) ? d.capture : d.t * 1000), people };
  } };
}

// the window's shape { t, capture?, m: { w, h, z, b } } -> the `silhouette` message: cells over the whole 640 x 576
// picture, placed at z (mm, the farthest person's distance; the window scales the others to it) as the limbs are
export function shapeOf(d, height) {
  const m = d && d.m;
  if (!m || !(m.z > RANGE[0] && m.z < RANGE[1]) || typeof m.b !== 'string' || m.b.length > 8000) return null;
  const k = m.z / 1000 / LENS.F;
  return { type: 'silhouette', v: 1, id: 'bolt', t: Math.round(Number.isFinite(d.capture) ? d.capture : d.t * 1000), w: m.w, h: m.h,
    x0: LENS.CX * k, x1: (LENS.CX - 640) * k, y0: height + LENS.CY * k, y1: height - (576 - LENS.CY) * k, b: m.b };
}

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = fs.realpathSync(path.join(HERE, '..', 'experiments'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.wasm': 'application/wasm' };
export function serve(port = SKELETON_PORT) {
  const out = new Set();
  const srv = http.createServer((q, res) => {
    const no = c => { res.writeHead(c); res.end(); }, local = /^(http:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?$/, from = q.headers.origin || '';
    if (!local.test(q.headers.host || '') || (from && !local.test(from))) return no(403);   // this machine's pages only
    if (from) res.setHeader('access-control-allow-origin', from);
    let p; try { p = decodeURIComponent(new URL(q.url, 'http://localhost').pathname); } catch { return no(400); }
    if (p === '/events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(': here\n\n'); out.add(res); res.on('close', () => out.delete(res)); return; }
    if (!p.startsWith('/experiments/')) return no(404);
    fs.realpath(path.join(ROOT, p.slice(12)), (e, f) => {
      if (e || !f.startsWith(ROOT + path.sep)) return no(404);
      fs.readFile(f, (e2, d) => { if (e2) return no(404); res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(d); });
    });
  });
  const give = m => { const s = `data: ${JSON.stringify(m)}\n\n`; for (const c of out) if (c.writableLength < 65536) c.write(s); };   // a page that is stuck misses pictures
  return new Promise((ok, no) => { srv.on('error', no); srv.listen(port, '127.0.0.1', () => ok({ give, srv, port: srv.address().port })); });
}

async function main(argv) {
  const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; }, file = opt('replay'), h = opt('height');
  if (h !== undefined && !(+h > 0 && +h < 4)) { console.error('--height is metres over the floor, 0 to 4'); process.exit(2); }
  const placer = createPlacer({ height: h === undefined ? null : +h }), s = await serve(+opt('port', SKELETON_PORT)); let n = 0, people = 0, bad = 0, shapes = 0;
  const take = d => { if (d && d.m) { const w = shapeOf(d, placer.height); if (w) { shapes++; s.give(w); } else bad++; return; } const m = placer.line(d); if (!m) { bad++; return; } n++; people = m.people.length; s.give(m); };
  console.log(`the dancer in Flow Lab: http://localhost:${s.port}/experiments/scene.html?s=13-flow-lab&recipe=ink&clock=metronome&muted=1&capture=1&skeleton=${s.port === SKELETON_PORT ? 1 : s.port}`);
  setInterval(() => { console.log(`${(n / 5).toFixed(0)} pictures a second, ${people} people, ${(shapes / 5).toFixed(0)} shapes a second, camera ${placer.height.toFixed(2)} m over the floor${bad ? `, ${bad} bad lines` : ''}`); n = 0; shapes = 0; }, 5000);
  if (file) {
    const L = fs.readFileSync(file, 'utf8').split('\n').flatMap(l => { try { const d = JSON.parse(l); return Number.isFinite(d.t) && Array.isArray(d.p) ? [d] : []; } catch { return []; } });
    if (!L.length) { console.error('no joints in that file'); process.exit(2); }
    const len = L[L.length - 1].t - L[0].t + 1; let i = 0, t0 = Date.now() / 1000;
    setInterval(() => { const t = Date.now() / 1000; while (L[i].t - L[0].t <= t - t0) { take({ p: L[i].p, t: t0 + L[i].t - L[0].t }); if (++i === L.length) { i = 0; t0 += len; break; } } }, 5);
  } else {
    const u = dgram.createSocket('udp4');
    u.on('message', b => { let d = null; try { d = JSON.parse(b); } catch {} take(d); });
    u.on('error', e => { console.error(e.message); process.exit(1); }); u.bind(UDP_PORT, '127.0.0.1');
  }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
