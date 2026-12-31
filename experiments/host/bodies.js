// Bodies (docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md, "The message"; docs/scenes/52-falling-leaves.md, PR 3 and "One
// input"): the `bodies` message, and the one adapter that turns bodies into the host's gesture events (host/gestures.js).
// A scene never reads a device: the fake walkers (experiments/bodies-fake.mjs) and, later, the lidar's bridge publish
// bodies; this adapter makes them strokes of the scene's first declared gesture (52's `wind`). Plain ASCII only.
//
// The message: { type: 'bodies', v: 1, id, t, bodies: [{ k, x, y, vx, vy, r, age }] }
//   id the producer ('fake', 'pad', 'replay', 'lidar'); t the measurement's time in ms; per body k stays with it while
//   tracked, x across the picture -1..1, y the distance from the wall 0..1, vx vy per second, r its size, age in s.
//   At most 32 bodies (more are cut and counted). An empty list is valid: "I am here and see nobody".
//   bodiesOf(m) -> { id, t, bodies, cut, bad } or null when it is not such a message; a bad body is skipped and counted
//
// The adapter: the sensor's limits, which 52's page moves out of the scene's makeStrokes into here. Speeds are across
// the picture, in metres of the picture (`wide`, its width in metres; default 52's picture at 16:9, PICTURE_WIDE):
//   - under SENSOR.STILL (0.7 m/s) a body is noise or standing: the stroke does not move. Above, the stroke's point
//     follows the body by smooth((v - STILL) / STILL) of each step, so the push eases in up to twice that
//   - over SENSOR.JUMP (14 m/s) is two bodies swapped or a new one: the stroke ends and the body starts afresh there,
//     never one long push
//   - a gap of over SENSOR.LOST (0.35 s) with no reading ends the stroke: in arrival (the frame clock) or in the
//     readings' own times (a sensor gap whose messages then arrive close together)
//   - in the easing band the stroke's point moves less than the body, so it falls behind; past SENSOR.LAG (0.5 m)
//     behind, the stroke ends and, if the body is still moving, a new one starts where it is (a lagging point never
//     pushes far from the body; a body that has slowed under STILL starts its next stroke when it moves again)
//   - a stroke that has given the scene nothing for SENSOR.HOLD (0.5 s) since its last start or move ends: a body
//     standing under STILL, or a short gap in the readings and then standing (review 3: counted from the last event
//     given, never from the first still reading, so the scene's 0.7 s guard, 52's GESTURE.GUARD, never drops a
//     stroke). The next move starts a new one where the body is, so a stroke's point never trails far behind its body
//   - an end for every start: releaseAll() (the scene switched away, the host disposed) ends every stroke at once
//   - one move per frame and id: readings are held and given in frame(now), the latest only
//   - a body never makes a click (the scene's puff: a start and an end under 400 ms and 1.2 % of the picture): a stroke
//     is started only by movement, and its end waits until the scene has had its start for SENSOR.MIN_AGE
// The gesture's point: x = (body x + 1) / 2; y = `row` (default 0.6, the prototype's walkers at chest height: a body's
// y is its distance from the wall, which the picture does not show); r = `r` (2, a person).
// The presence eddy (`eddy`, off unless a scene asks: 58 New Year Snow's HOST.bodies, the user's night of 31 Dec): while
// a body is in the picture, a stroke of its own circles the body's place, R of the picture's width round, one turn in T
// s, from AFTER s after it was first heard until it has not been heard for FRESH s; a still person keeps a slow swirl.
// Its point moves every frame, so the scene's own guards never take it for a standing body, and its end waits for
// MIN_AGE as every stroke's does. The body's own strokes are made as without it.
//   createBodiesAdapter({ event, wide?, row?, r?, eddy? }) -> { message(m, now), frame(now), releaseAll(), view }
//     event(ev): the inbox's (host/gestures.js event); now: the host's frame time in s; view: what it did
export const BODIES_MAX = 32;
export const SENSOR = { STILL: 0.7, JUMP: 14, LOST: 0.35, HOLD: 0.5, MIN_AGE: 0.45, LAG: 0.5 };   // m/s, s, m
// 52's picture, metres across at 16:9 (camera(16 / 9).wide in experiments/52-falling-leaves-math.mjs; a test pins it).
// The scene's own guards (STROKE) are in the same metres, so the two agree. A bridge that knows the room may pass its own.
export const PICTURE_WIDE = 11.682;
export const ROW = 0.6, BODY_R = 2;

const fin = Number.isFinite;
const smooth = x => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };

export function bodiesOf(m) {
  if (!m || m.type !== 'bodies' || m.v !== 1 || typeof m.id !== 'string' || !m.id || !fin(m.t) || !Array.isArray(m.bodies)) return null;
  const bodies = []; let bad = 0;
  for (const b of m.bodies.slice(0, BODIES_MAX)) {
    const ok = b && fin(b.k) && fin(b.x) && b.x >= -1 && b.x <= 1 && fin(b.y) && b.y >= 0 && b.y <= 1
      && fin(b.vx) && fin(b.vy) && fin(b.r) && b.r >= 0 && fin(b.age) && b.age >= 0;
    if (ok) bodies.push({ k: b.k, x: b.x, y: b.y, vx: b.vx, vy: b.vy, r: b.r, age: b.age }); else bad++;
  }
  return { id: m.id, t: m.t, bodies, cut: Math.max(0, m.bodies.length - BODIES_MAX), bad };
}

export function createBodiesAdapter({ event, wide = PICTURE_WIDE, row = ROW, r = BODY_R, eddy = null }) {
  if (typeof event !== 'function') throw new Error('createBodiesAdapter: event(ev) is needed');
  if (!(fin(wide) && wide > 0)) throw new Error(`createBodiesAdapter: wide must be metres across the picture (got ${wide})`);
  if (!(fin(row) && row >= 0 && row <= 1)) throw new Error(`createBodiesAdapter: row must be 0..1 down the picture (got ${row})`);
  if (!(fin(r) && r > 0)) throw new Error(`createBodiesAdapter: r must be a size above 0 (got ${r})`);
  if (eddy !== null && !(eddy && ['R', 'T', 'AFTER', 'FRESH'].every(k => fin(eddy[k]) && eddy[k] >= 0) && eddy.T > 0)) throw new Error('createBodiesAdapter: eddy must be { R, T, AFTER, FRESH }, numbers (T above 0), or null');
  const here = new Map();     // eddy: `${producer}:${k}` -> { k, x, since, at (s, arrived), g }
  const tracks = new Map();   // `${producer}:${k}` -> { x, tm (s, measured), seen (s, arrived), g }
  let closing = [];           // strokes asked to end, waiting for MIN_AGE
  let n = 0, en = 0;   // stroke numbers: the bodies', the eddies' (apart, so a body's ids are the same with or without eddies)
  const view = { messages: 0, refused: 0, bad: 0, cut: 0, bodies: 0, active: 0, starts: 0, moves: 0, ends: 0, jumps: 0, lost: 0, still: 0, lag: 0, ...(eddy ? { eddies: 0 } : {}) };
  const send = (phase, g, now) => { if (phase !== 'end') g.last = now; if (event({ phase, id: g.id, x: g.x, y: g.y === undefined ? row : g.y, r })) view[phase === 'start' ? 'starts' : phase === 'move' ? 'moves' : 'ends']++; };
  const close = tr => { if (tr.g) { closing.push(tr.g); tr.g = null; } };

  function message(m, now) {
    const b = bodiesOf(m);
    if (!b || !fin(now)) { view.refused++; return false; }
    view.messages++; view.bad += b.bad; view.cut += b.cut;
    const tm = b.t / 1000;
    for (const body of b.bodies) {
      const key = `${b.id}:${body.k}`, x = (body.x + 1) / 2, tr = tracks.get(key);
      if (eddy) { const o = here.get(key); if (o) Object.assign(o, { x, at: now }); else here.set(key, { k: body.k, x, since: now, at: now, g: null }); }
      if (!tr) { tracks.set(key, { x, tm, seen: now, g: null }); continue; }
      const dt = tm - tr.tm;
      if (!(dt > 0.004)) continue;   // the same reading again, or one out of order
      if (now - tr.seen > SENSOR.LOST || dt > SENSOR.LOST) { if (tr.g) view.lost++; close(tr); Object.assign(tr, { x, tm, seen: now }); continue; }
      const dx = x - tr.x, v = Math.abs(dx) * wide / dt;
      if (v > SENSOR.JUMP) { view.jumps++; close(tr); Object.assign(tr, { x, tm, seen: now }); continue; }
      const k = smooth((v - SENSOR.STILL) / SENSOR.STILL);
      if (!tr.g) {
        if (k > 0) tr.g = { id: `body:${key}.${n++}`, x: Math.max(0, Math.min(1, tr.x + k * dx)), t0: null, last: null, started: false, moved: false };
      } else {
        if (k > 0) { tr.g.x = Math.max(0, Math.min(1, tr.g.x + k * dx)); tr.g.moved = true; }
        // fallen too far behind (the easing band, or held at an edge): a new stroke where the body is
        if (Math.abs(x - tr.g.x) * wide > SENSOR.LAG) { view.lag++; close(tr); if (k > 0) tr.g = { id: `body:${key}.${n++}`, x, t0: null, last: null, started: false, moved: false }; }
      }
      Object.assign(tr, { x, tm, seen: now });
    }
    return true;
  }

  function frame(now) {
    if (!fin(now)) return;
    for (const [key, tr] of tracks) {
      if (now - tr.seen > SENSOR.LOST) { if (tr.g) view.lost++; close(tr); tracks.delete(key); continue; }
      if (tr.g && tr.g.started && !tr.g.moved && now - tr.g.last > SENSOR.HOLD) { view.still++; close(tr); continue; }
      const g = tr.g;
      if (!g) continue;
      if (!g.started) { send('start', g, now); g.started = true; g.moved = false; g.t0 = now; }
      else if (g.moved) { send('move', g, now); g.moved = false; }
    }
    if (eddy) for (const [key, o] of here) {
      if (now - o.at > eddy.FRESH) { if (o.g) closing.push(o.g); here.delete(key); continue; }
      if (now - o.since < eddy.AFTER) continue;
      const a = (now - o.since) * 2 * Math.PI / eddy.T + (o.k % 7), x = o.x + eddy.R * Math.cos(a), y = row + eddy.R * 16 / 9 * Math.sin(a);
      if (!o.g) { o.g = { id: `eddy:${key}.${en++}`, x, y, t0: now, last: null, started: true }; send('start', o.g, now); view.eddies++; }
      else { o.g.x = x; o.g.y = y; send('move', o.g, now); }
    }
    const wait = [];
    for (const g of closing) {
      if (!g.started) continue;   // asked to end before the scene saw it start: nothing was given, nothing to end
      if (now - g.t0 >= SENSOR.MIN_AGE) send('end', g, now); else wait.push(g);
    }
    closing = wait;
    view.bodies = tracks.size;
    view.active = [...tracks.values()].filter(tr => tr.g && tr.g.started).length + [...here.values()].filter(o => o.g).length + closing.length;
  }

  function releaseAll() {
    for (const tr of tracks.values()) close(tr);
    for (const o of here.values()) if (o.g) closing.push(o.g);
    for (const g of closing) if (g.started) send('end', g, null);
    closing = []; tracks.clear(); here.clear();
    view.bodies = 0; view.active = 0;
  }
  return { message, frame, releaseAll, view };
}
