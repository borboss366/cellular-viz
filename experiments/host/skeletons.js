// Dancers' hands and feet (the Femto Bolt, bolt/bridge.mjs): the `skeletons` message, and the adapter that turns each
// wrist and ankle into a stroke of the scene's first gesture (host/gestures.js), as host/bodies.js does for bodies. A
// scene never reads the camera. Plain ASCII only.
//
// The message: { type: 'skeletons', v: 1, id, t, people: [{ k, limbs: { lh?, rh?, lf?, rf? } }] }
//   id the producer ('bolt', 'fake'); t the picture's time in ms; k stays with a person while tracked; a limb is [x, y],
//   metres on the picture from its middle bottom: x right, y up, as the dancer sees the wall (the producer mirrors and
//   places). A limb that was not seen is left out. An empty list is valid: "I am here and see nobody".
//
// The adapter, its numbers from the dance of 2 Jan (30 pictures a second; a hand shakes 1-2 cm, is missing in 11-19 %
// of the pictures, mostly for 3 or fewer; left and right flip for one picture):
//   - each limb goes through a one-euro filter (FILTER): steady when slow, quick when fast
//   - a reading over LIMB.OFF from where the limb was going is a flip or a fault and counts as missing; if the next one
//     agrees with it the limb really is there: its stroke ends and a new one starts, never one long push
//   - a missing limb goes on for LIMB.COAST, slowing down, then waits; after LIMB.LOST its stroke ends
//   - under LIMB.STILL the stroke does not move (no dye from a resting hand); it eases in up to twice that. A stroke
//     with nothing to give for LIMB.HOLD ends; one more than LIMB.LAG behind its limb starts again at the limb
//   - a person is nobody until seen in LIMB.SURE pictures running: furniture is taken for one now and then, for one
//     or two pictures at a time
//   - between two pictures the point glides (LIMB.GLIDE), so a 60 or 120 Hz screen gets a line and not beads
//   createSkeletonAdapter({ event, wide?, aspect? }) -> { message(m, now), frame(now), releaseAll(), view }
//     event(ev): the inbox's; now: the host's frame time in s; wide: the picture's width in metres of the dancer's room
export const SKELETON_PORT = 8795, PEOPLE_MAX = 8, LIMBS = ['lh', 'rh', 'lf', 'rf'], WIDE = 3.8;
export const LIMB = { OFF: 0.35, COAST: 0.1, LOST: 0.35, STILL: 0.3, HOLD: 0.5, LAG: 0.25, GLIDE: 0.02, MIN_AGE: 0.1, SURE: 4 };   // m, s, m/s, pictures
export const FILTER = { MIN: 1.5, BETA: 2, DV: 2 };   // Hz, Hz per m/s, Hz

const fin = Number.isFinite, clip01 = v => Math.max(0, Math.min(1, v));
const smooth = x => { const c = clip01(x); return c * c * (3 - 2 * c); };
const mix = (hz, dt) => 1 - Math.exp(-2 * Math.PI * hz * dt);

// '1' the bridge's own port, or a port number; null for anything else
export function skeletonPortOf(v) { if (v === '1') return SKELETON_PORT; const n = Number(v); return Number.isInteger(n) && n > 1023 && n < 65536 ? n : null; }

export function skeletonsOf(m) {
  if (!m || m.type !== 'skeletons' || m.v !== 1 || typeof m.id !== 'string' || !m.id || !fin(m.t) || !Array.isArray(m.people)) return null;
  const people = []; let bad = 0;
  for (const p of m.people.slice(0, PEOPLE_MAX)) {
    if (!p || !fin(p.k) || !p.limbs || typeof p.limbs !== 'object') { bad++; continue; }
    const limbs = {};
    for (const n of LIMBS) { const l = p.limbs[n]; if (l === undefined) continue; if (Array.isArray(l) && fin(l[0]) && fin(l[1])) limbs[n] = [l[0], l[1]]; else bad++; }
    people.push({ k: p.k, limbs });
  }
  return { id: m.id, t: m.t, people, bad };
}

export function createSkeletonAdapter({ event, wide = WIDE, aspect = 16 / 9 }) {
  if (typeof event !== 'function') throw new Error('createSkeletonAdapter: event(ev) is needed');
  if (!(fin(wide) && wide > 0 && fin(aspect) && aspect > 0)) throw new Error('createSkeletonAdapter: wide and aspect must be above 0');
  const high = wide / aspect, limbs = new Map(), sure = new Map();   // `${producer}:${k}:${limb}` -> its state, metres and seconds
  let closing = [], n = 0;
  const view = { messages: 0, refused: 0, bad: 0, people: 0, active: 0, starts: 0, moves: 0, ends: 0, off: 0, moved: 0, lost: 0 };
  const send = (phase, g) => { if (event({ phase, id: g.id, x: clip01(0.5 + g.x / wide), y: clip01(1 - g.y / high) })) view[phase === 'start' ? 'starts' : phase === 'move' ? 'moves' : 'ends']++; };
  const close = s => { if (s.g) { closing.push(s.g); s.g = null; } };
  const fresh = (s, x, y, tm, now) => Object.assign(s, { x, y, rx: x, ry: y, vx: 0, vy: 0, tm, seen: tm, heard: now, odd: null });

  function step(s, key, p, tm, now) {
    const dt = tm - s.tm;
    if (!(dt > 0.004)) return;   // the same picture again, or one out of order
    if (dt > LIMB.LOST) { if (s.g) view.lost++; close(s); if (p) fresh(s, p[0], p[1], tm, now); return; }
    const gx = s.x + s.vx * dt, gy = s.y + s.vy * dt;   // where it was going
    if (p && Math.hypot(p[0] - gx, p[1] - gy) > LIMB.OFF) {
      view.off++;
      if (s.odd && Math.hypot(p[0] - s.odd[0], p[1] - s.odd[1]) < LIMB.OFF) { view.moved++; close(s); fresh(s, p[0], p[1], tm, now); return; }
      s.odd = p; p = null;
    } else if (p) s.odd = null;
    const ox = s.x, oy = s.y;
    if (p) {
      const a = mix(FILTER.MIN + FILTER.BETA * Math.hypot(s.vx, s.vy), dt), d = mix(FILTER.DV, dt);
      const since = Math.max(dt, tm - s.seen);   // the speed from the readings themselves
      s.vx += d * ((p[0] - s.rx) / since - s.vx); s.vy += d * ((p[1] - s.ry) / since - s.vy); s.rx = p[0]; s.ry = p[1];
      s.x += a * (p[0] - s.x); s.y += a * (p[1] - s.y);
      s.seen = tm; s.heard = now;
    } else if (tm - s.seen <= LIMB.COAST + 1e-6) { s.vx *= 0.7; s.vy *= 0.7; s.x += s.vx * dt; s.y += s.vy * dt; }
    else { s.vx = 0; s.vy = 0; }
    s.tm = tm;
    const dx = s.x - ox, dy = s.y - oy, k = smooth((Math.min(Math.hypot(dx, dy) / dt, Math.hypot(s.vx, s.vy)) - LIMB.STILL) / LIMB.STILL);
    if (k <= 0) return;
    if (s.g) { s.g.tx += k * dx; s.g.ty += k * dy; s.g.busy = now; if (Math.hypot(s.x - s.g.tx, s.y - s.g.ty) > LIMB.LAG) close(s); }
    if (!s.g) s.g = { id: `limb:${key}.${n++}`, x: ox, y: oy, tx: s.x, ty: s.y, busy: now, t0: null };
  }

  function message(m, now) {
    const b = skeletonsOf(m);
    if (!b || !fin(now)) { view.refused++; return false; }
    view.messages++; view.bad += b.bad; view.people = b.people.length;
    const tm = b.t / 1000, here = new Map(b.people.map(p => [`${b.id}:${p.k}`, p]));
    for (const who of sure.keys()) if (!here.has(who) && who.startsWith(b.id + ':') && ![...limbs.values()].some(s => s.who === who)) sure.delete(who);
    for (const [who, p] of here) {
      const c = (sure.get(who) || 0) + 1; sure.set(who, c);
      if (c < LIMB.SURE) { here.delete(who); continue; }
      for (const l of LIMBS) {
      const key = `${who}:${l}`;
      if (!limbs.has(key) && p.limbs[l]) { limbs.set(key, { who, l, g: null, ...fresh({}, p.limbs[l][0], p.limbs[l][1], tm, now) }); continue; }
      if (limbs.has(key)) step(limbs.get(key), key, p.limbs[l] || null, tm, now);
      }
    }
    for (const [key, s] of limbs) if (!here.has(s.who) && s.who.startsWith(b.id + ':')) step(s, key, null, tm, now);
    return true;
  }

  let last = null;
  function frame(now) {
    if (!fin(now)) return;
    const a = last === null ? 1 : 1 - Math.exp(-Math.max(0, now - last) / LIMB.GLIDE); last = now;
    for (const [key, s] of limbs) {
      if (now - s.heard > LIMB.LOST) { if (s.g) view.lost++; close(s); limbs.delete(key); continue; }
      const g = s.g;
      if (!g) continue;
      if (g.t0 === null) { g.t0 = now; send('start', g); continue; }
      if (now - g.busy > LIMB.HOLD) { close(s); continue; }
      const dx = g.tx - g.x, dy = g.ty - g.y;
      if (Math.hypot(dx, dy) < 0.002) continue;   // arrived
      g.x += a * dx; g.y += a * dy; send('move', g);
    }
    closing = closing.filter(g => { if (g.t0 === null) return false; if (now - g.t0 < LIMB.MIN_AGE) return true; send('end', g); return false; });
    view.active = [...limbs.values()].filter(s => s.g).length + closing.length;
  }
  function releaseAll() {
    for (const s of limbs.values()) close(s);
    for (const g of closing) if (g.t0 !== null) send('end', g);
    closing = []; limbs.clear(); sure.clear(); last = null; view.active = 0; view.people = 0;
  }
  return { message, frame, releaseAll, view };
}

// The dancers' shape: { type: 'silhouette', v: 1, id, t, w, h, x0, x1, y0, y1, b }, one message a picture beside the
// skeletons. b: base64, one bit a cell, rows from the top, left to right, the highest bit first; x0, x1 the picture's
// metres (as a limb's) at the left and right edge of the cells (x0 > x1 when the camera's picture is the other way
// round), y0, y1 at the top and bottom. A shape only, never a camera's picture.
//   silhouetteOf(m, wide?, aspect?) -> { w, h, cells (Uint8Array, 0 or 255), box: [x0, y0, x1, y1] 0..1 across the picture, (0, 0) top left } or null
const B64 = new Uint8Array(128); [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => { B64[c.charCodeAt(0)] = i; });
export function silhouetteOf(m, wide = WIDE, aspect = 16 / 9) {
  if (!m || m.type !== 'silhouette' || m.v !== 1 || typeof m.b !== 'string') return null;
  const { w, h } = m, int = n => Number.isInteger(n) && n > 7 && n <= 320 && n % 8 === 0;
  if (!int(w) || !int(h) || ![m.x0, m.x1, m.y0, m.y1].every(fin) || m.x0 === m.x1 || m.y0 === m.y1 || m.b.length < Math.ceil(w * h / 6)) return null;
  const cells = new Uint8Array(w * h), high = wide / aspect;
  for (let i = 0; i < cells.length; i++) if (B64[m.b.charCodeAt((i / 6) | 0) & 127] >> (5 - i % 6) & 1) cells[i] = 255;
  return { w, h, cells, box: [0.5 + m.x0 / wide, 1 - m.y0 / high, 0.5 + m.x1 / wide, 1 - m.y1 / high] };
}
