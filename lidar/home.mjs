// The lidar's people for the home (docs/CELLULAR_VIZ_BRIEF_LIDAR_MQTT.md, stage 1): scans in, the messages of the brief's
// table out, as { topic, payload, retain } with the topic under cv/lidar/<name>/ left to whoever sends them (stage 2).
// Pure: it reads no device, opens no file and no socket; the clock is the scan's `wall` (ms since 1970) or tick(wall).
//
// Its own tracker (experiments/bodies-scan.mjs), beside the show's and on the same scans, with a saved empty room that
// it never learns again by itself: the show's learns all the time, so someone still fades into it after about 3 min.
// The room is kept as the lidar reads it (not turned) and turned here, so turning the lidar keeps it.
//   status   { v, t, state }  ready | no-room (no empty room saved) | no-scans (none for NO_SCANS s); stage 2 adds offline
//   people   { v, t, people: [{ k, x, y, vx, vy, r, age, moving }] }   metres and m/s, after "Turn"; at most every PEOPLE_EVERY s
//   count    { v, t, n, moving }                                       the whole view, settled
//   zones/<z> { v, t, occupied, n, moving, since }                      `all` always, the whole view; since: ms of the last change
// In any state but ready, occupied, n and moving are null: no data is never "nobody". After a start or a gap in the
// scans a value is sent only once it is settled (someone there for ON s, or nobody for OFF s), so the last one sent
// stays until then: someone sitting stays occupied across a restart.
// Settled: n_on(t) = the least raw n over the last ON s; n(t) = the most n_on over the last OFF s; moving the same way.
// A person is moving after over MOVE m/s for MOVE_FOR s, and still again after under it for MOVE_FOR s.
import { createScanTracker, learnRoom, STEP } from '../experiments/bodies-scan.mjs';

export const V = 1;
// FORGET: a person's moving and still are kept this long after the tracker last gave them, longer than it keeps an
// unseen track (bodies-scan.mjs LOST 0.6 s, HIDDEN 1.5 s), so a scan that misses them resets neither
export const HOME = { ON: 0.5, OFF: 10, MOVE: 0.3, MOVE_FOR: 1, NO_SCANS: 2, PEOPLE_EVERY: 0.1, CAPTURE: 30, CAPTURE_MIN: 50, FORGET: 2 };
const ALL = 'all', NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;

// the scan as if the lidar were turned by `deg`, counter-clockwise (the bridge's "Turn")
export const turned = (mm, deg) => { const n = mm.length, k = ((Math.round(deg / STEP) % n) + n) % n; return k ? [...mm.slice(n - k), ...mm.slice(0, n - k)] : mm; };

// a room as saved: { v, beams, mm: [per beam, 0 = open] }, the lidar's own beams (not turned); null if it is not one
export const roomOf = f => f && f.v === V && Array.isArray(f.mm) && f.mm.length >= 100 && f.mm.length === f.beams && f.mm.every(d => Number.isInteger(d) && d >= 0) ? { v: V, beams: f.beams, mm: f.mm } : null;
export const roomFile = metres => { const mm = Array.from(metres, d => Number.isFinite(d) ? Math.round(d * 1000) : 0); return { v: V, beams: mm.length, mm }; };
// zones as saved: [{ name, x0, x1, y0, y1, on?, off? }] in metres; `all` is not one of them (it is always there)
export function zonesOf(z) {
  if (!Array.isArray(z) || z.length > 32) return null;
  const out = [], seen = new Set();
  for (const a of z) {
    if (!a || !NAME.test(a.name) || a.name === ALL || seen.has(a.name) || ![a.x0, a.x1, a.y0, a.y1].every(Number.isFinite)) return null;
    if (Math.abs(a.x1 - a.x0) < 0.1 || Math.abs(a.y1 - a.y0) < 0.1) return null;
    for (const k of ['on', 'off']) if (a[k] !== undefined && !(Number.isFinite(a[k]) && a[k] >= 0 && a[k] <= 3600)) return null;
    seen.add(a.name);
    out.push({ name: a.name, x0: Math.min(a.x0, a.x1), x1: Math.max(a.x0, a.x1), y0: Math.min(a.y0, a.y1), y1: Math.max(a.y0, a.y1), ...(a.on !== undefined ? { on: a.on } : {}), ...(a.off !== undefined ? { off: a.off } : {}) });
  }
  return out;
}

// one settled value pair (n, moving) from raw ones; null until it is settled since the last reset
export function createSettle(on = HOME.ON, off = HOME.OFF) {
  let raw = [], low = [], start = null; const ON = on * 1000, OFF = off * 1000;
  return {
    reset() { raw = []; low = []; start = null; },
    push(w, n, m) {
      if (start === null) start = w;
      raw.push([w, n, m]); while (raw.length && raw[0][0] < w - ON) raw.shift();
      if (w - start >= ON) { let a = Infinity, b = Infinity; for (const r of raw) { a = Math.min(a, r[1]); b = Math.min(b, r[2]); } low.push([w, a, b]); }
      while (low.length && low[0][0] < w - OFF) low.shift();
    },
    value(w) {
      if (!low.length) return null;
      let a = 0, b = 0; for (const r of low) { a = Math.max(a, r[1]); b = Math.max(b, r[2]); }
      return a > 0 || w - start >= OFF ? { n: a, moving: b } : null;
    },
  };
}

const r3 = v => Math.round(v * 1000) / 1000;
const inside = (z, p) => p.x >= z.x0 && p.x <= z.x1 && p.y >= z.y0 && p.y <= z.y1;

export function createHome({ room = null, zones = [], turn = 0, opts = {}, saveRoom = () => {} } = {}) {
  const P = { ...HOME, ...opts };
  let R = roomOf(room), Z = zonesOf(zones) || [], deg = Number.isFinite(turn) ? turn : 0, tracker = null, state = null;
  let lastScan = null, started = null, lastPeople = -Infinity, capture = null, people = [];
  const moves = new Map(), regions = new Map(), view = { scans: 0, messages: 0, captures: 0 };

  const trackerOf = () => R ? createScanTracker({ room: turned(R.mm, deg).map(d => d ? d / 1000 : Infinity) }) : null;
  tracker = trackerOf();
  // the regions: `all` and each zone, with its settling and the last value sent (undefined: none yet; null: no data;
  // else { n, moving })
  function region(name, z) { const r = { name, z, s: createSettle(z?.on ?? P.ON, z?.off ?? P.OFF), sent: undefined, since: null }; regions.set(name, r); return r; }
  const occupiedOf = v => v === undefined ? undefined : v === null ? null : v.n > 0;
  region(ALL, null); for (const z of Z) region(z.name, z);

  const msg = (topic, payload, retain) => { view.messages++; return { topic, payload, retain }; };
  function setState(s, w, out) {
    if (s === state) return;
    state = s; out.push(msg('status', { v: V, t: w, state: s }, true));
    if (s === 'ready') { for (const r of regions.values()) r.s.reset(); moves.clear(); return; }
    // no data is never "nobody"
    for (const r of regions.values()) sendRegion(r, w, null, out);
  }
  function sendRegion(r, w, v, out) {
    const now = v ? { n: v.n, moving: v.moving } : null, was = r.sent;
    if (was !== undefined && (now === null ? was === null : was !== null && was.n === now.n && was.moving === now.moving)) return;
    const occ = occupiedOf(now);
    if (occ !== (occupiedOf(was) ?? null) || r.since === null) r.since = w;
    r.sent = now;
    out.push(msg(`zones/${r.name}`, { v: V, t: w, occupied: occ, n: v ? v.n : null, moving: v ? v.moving : null, since: r.since }, true));
    if (r.name === ALL) out.push(msg('count', { v: V, t: w, n: v ? v.n : null, moving: v ? v.moving : null }, true));
  }
  // moving: over MOVE m/s for MOVE_FOR s; still: how long since it last went over MOVE
  function moving(T, w) {
    let m = moves.get(T.k); if (!m) moves.set(T.k, m = { fast: null, slow: null, on: false, last: w }); m.seen = w;
    if (Math.hypot(T.vx, T.vy) > P.MOVE) { m.slow = null; m.fast ??= w; m.last = w; if (w - m.fast >= P.MOVE_FOR * 1000) m.on = true; }
    else { m.fast = null; m.slow ??= w; if (w - m.slow >= P.MOVE_FOR * 1000) m.on = false; }
    return m;
  }

  function scan(s) {
    const out = [], w = s?.wall;
    if (!s || !Array.isArray(s.mm) || !Number.isFinite(w)) return out;
    lastScan = w; started ??= w; view.scans++;
    if (capture && (s.mm.length === capture.beams || !capture.scans.length)) { capture.beams = s.mm.length; capture.scans.push({ mm: s.mm }); }
    endCapture(w);
    if (!R || s.mm.length !== R.beams) { setState('no-room', w, out); people = []; return out; }
    setState('ready', w, out);
    const tracks = tracker.scan({ t: s.t, mm: turned(s.mm, deg) });
    people = tracks.map(T => { const m = moving(T, w); return { k: T.k, x: r3(T.x), y: r3(T.y), vx: r3(T.vx), vy: r3(T.vy), r: r3(T.r), age: r3(T.age), moving: m.on, still: r3((w - m.last) / 1000) }; });
    for (const [k, m] of moves) if (w - m.seen > P.FORGET * 1000) moves.delete(k);
    for (const r of regions.values()) {
      const inR = r.z ? people.filter(p => inside(r.z, p)) : people;
      r.s.push(w, inR.length, inR.filter(p => p.moving).length);
      const v = r.s.value(w); if (v) sendRegion(r, w, v, out);
    }
    if (w - lastPeople >= P.PEOPLE_EVERY * 1000) { lastPeople = w; out.push(msg('people', { v: V, t: w, people: people.map(({ still, ...p }) => p) }, false)); }
    return out;
  }
  // the room's capture ends after CAPTURE s, by a scan or by a tick (no scans: it ends with too few, and may be tried again)
  function endCapture(w) {
    if (!capture || w - capture.t0 < P.CAPTURE * 1000) return;
    const c = capture; capture = null;
    if (c.scans.length >= P.CAPTURE_MIN) { const f = roomFile(learnRoom(c.scans)); view.captures++; saveRoom(f); setRoomNow(f); c.done?.({ ok: true, scans: c.scans.length }); }
    else c.done?.({ ok: false, scans: c.scans.length });
  }
  function tick(w) {
    const out = [];
    if (!Number.isFinite(w)) return out;
    started ??= w; endCapture(w);
    if (!R) { setState('no-room', w, out); return out; }
    if (w - (lastScan ?? started) > P.NO_SCANS * 1000) { setState('no-scans', w, out); people = []; }
    return out;
  }
  // a new room: a new tracker, and every value settles again (the next scan makes the state ready if it was no-room)
  function setRoomNow(f) { R = roomOf(f); tracker = trackerOf(); for (const r of regions.values()) r.s.reset(); moves.clear(); }

  return {
    scan, tick, view,
    get state() { return state; }, get zones() { return Z; }, get room() { return R; },
    // the room is empty now: the next CAPTURE s of scans become the saved room (done({ ok, scans }) when it ends)
    startCapture(w, done) { if (capture) return false; capture = { t0: w, scans: [], beams: 0, done }; return true; },
    setRoom(f) { if (!roomOf(f)) return false; setRoomNow(f); return true; },
    setTurn(d) { if (!Number.isFinite(d) || d === deg) return; deg = d; tracker = trackerOf(); for (const r of regions.values()) r.s.reset(); moves.clear(); },
    // new zones: a zone taken away is cleared (payload null: an empty retained message, in stage 2)
    setZones(z, w) {
      const nz = zonesOf(z); if (!nz) return null;
      const out = [], names = new Set(nz.map(a => a.name));
      for (const [name] of regions) if (name !== ALL && !names.has(name)) { regions.delete(name); out.push(msg(`zones/${name}`, null, true)); }
      for (const a of nz) { const r = regions.get(a.name); if (!r || JSON.stringify(r.z) !== JSON.stringify(a)) { const n = region(a.name, a); if (state && state !== 'ready') sendRegion(n, w, null, out); } }
      Z = nz; return out;
    },
    // for the viewer: the state, the people with how long each has been still, the zones with their settled values
    look(w) {
      return { state, capture: capture ? Math.max(0, Math.ceil(P.CAPTURE - (w - capture.t0) / 1000)) : null, room: !!R,
        people: people.map(({ k, x, y, moving: m, still }) => ({ k, x, y, moving: m, still })),
        zones: [...regions.values()].map(r => ({ name: r.name, ...(r.z || {}), occupied: occupiedOf(r.sent), n: r.sent ? r.sent.n : null })) };
    },
  };
}
