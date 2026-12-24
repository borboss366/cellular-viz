// The conductor page's pure parts (#188 Task 1; experiments/clock-conductor.html): deck positions, the shadow tracker's
// beat records, the bar lamp, the calibrate steps and profiles, and the page's own keys. No DOM, no audio: the page
// imports it, node tests check it (qa/runner/test/conduct-page.test.mjs).
export const KICK_QUARTERS = 'x---x---x---x---', SILENT = '----------------';   // R2: a kick on every quarter = the output beats
export const XFADE_S = 8, PAIR_S = 5, SAMPLE_S = 0.1, START_LEAD_S = 0.05;
export const OFFSET_MIN = -100, OFFSET_MAX = 500, LAMP_MS = 120;
export const FIX_KIND = { tap: 'tap', half: 'half', x2: 'x2', flip: 'flip', nudge: 'nudge', setOne: 'set1', reset: 'reset', restart: 'restart' };   // clock.fix → schema v1
const num = x => typeof x === 'number' && Number.isFinite(x);

/** a deck started with start(at, offsetS): its track position (ms) at audio time t, and the audio time of a position */
export const deckPosMs = (deck, t) => (deck.offsetS + (t - deck.at)) * 1000;
export const deckCtxAt = (deck, posMs) => deck.at + posMs / 1000 - deck.offsetS;

/** the equal-power crossfade gains at x ∈ [0, 1] (out, in) */
export const xfadeGains = x => { const c = Math.min(1, Math.max(0, x)); return [Math.cos(c * Math.PI / 2), Math.sin(c * Math.PI / 2)]; };

/**
 * the shadow tracker's beats as records (R3): call with its beatsAt / timeOf at each frame's time; returns the audio times
 * of the whole beats crossed since the last call (none on the first call, at most 8 at once, none while it has no model)
 */
export function beatCounter() {
  let last = null;
  return (beatsAt, timeOf, t) => {
    const b = beatsAt(t);
    if (!num(b) || b < 0) { last = null; return []; }
    const k = Math.floor(b);
    if (last === null || k < last) { last = k; return []; }
    const out = [];
    for (let j = last + 1; j <= k && out.length < 8; j++) { const at = timeOf(j); if (num(at)) out.push(at); }
    last = k;
    return out;
  };
}

/** the bar lamp (A7b): on while the reference beat nearest posMs is a "1" (pos 1) within ±LAMP_MS; → { on, beat } */
export function barLamp(beats, posMs, winMs = LAMP_MS) {
  if (!Array.isArray(beats) || !beats.length || !num(posMs)) return { on: false, beat: -1 };
  let lo = 0, hi = beats.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (beats[m].ms <= posMs) lo = m; else hi = m; }
  const i = Math.abs(beats[lo].ms - posMs) <= Math.abs(beats[hi].ms - posMs) ? lo : hi;
  return { on: beats[i].pos === 1 && Math.abs(beats[i].ms - posMs) <= winMs, beat: i };
}

/** R10: Alt+, / Alt+. move the visual offset 1 ms, accelerating while held (1 1 2 2 4 4 8 8 10 …) */
export const calStep = run => Math.min(10, 2 ** Math.floor(Math.max(0, run - 1) / 2));
export const clampOffset = ms => Math.min(OFFSET_MAX, Math.max(OFFSET_MIN, Math.round(Number(ms) || 0)));

/** venue profiles { name: { offsetMs } } ↔ JSON (R10 Export / Import); import throws on anything else */
export const exportProfiles = p => JSON.stringify({ version: 1, profiles: p }, null, 2);
export function importProfiles(text) {
  const doc = JSON.parse(text);
  if (!doc || doc.version !== 1 || typeof doc.profiles !== 'object' || Array.isArray(doc.profiles)) throw new Error('not a conductor profiles file (version 1)');
  const out = {};
  for (const [name, v] of Object.entries(doc.profiles)) {
    if (!/^[\w .-]{1,40}$/.test(name) || !v || !num(v.offsetMs)) throw new Error(`profile ${name}`);
    out[name] = { offsetMs: clampOffset(v.offsetMs) };
  }
  return out;
}

/**
 * the page's own keys → an action, or null (Shift + the clock's keys stay the clock's hand fixes):
 *   M mark · [ / ] step bar1 · Shift+S confirm the bar (only with the bar lamp shown) · Alt+, / Alt+. offset ±
 *   Space play/pause · N next with a crossfade · K the answer-key lamp · ? the Help panel
 *   B blackout every scene · ` calm every scene (the apartment MVP: panic over the shared clock's channel; again: clear)
 */
export function pageKey(e) {
  if (!e || e.ctrlKey || e.metaKey) return null;
  const tag = e.target && e.target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && e.target.type !== 'range')) return null;
  if (e.altKey) return e.code === 'Comma' ? { type: 'offset', dir: -1 } : e.code === 'Period' ? { type: 'offset', dir: 1 } : null;
  if (e.repeat) return null;
  if (e.key === '?') return { type: 'help' };   // the Help panel (Shift+/ on most layouts)
  // Shift+U: auto-hold (#239); Shift+O / Shift+P: the previous / next beat source (beat sources task 3, sources.mjs)
  if (e.shiftKey) {
    return e.code === 'KeyS' ? { type: 'barOk' } : e.code === 'KeyU' ? { type: 'autoHold' }
      : e.code === 'KeyO' ? { type: 'source', dir: -1 } : e.code === 'KeyP' ? { type: 'source', dir: 1 } : null;
  }
  return { KeyM: { type: 'mark' }, BracketLeft: { type: 'step', delta: -1 }, BracketRight: { type: 'step', delta: 1 },
    Space: { type: 'playPause' }, KeyN: { type: 'next' }, KeyK: { type: 'keyLamp' },
    KeyB: { type: 'panic', mode: 'blackout' }, Backquote: { type: 'panic', mode: 'calm' } }[e.code] || null;
}
// ---------- hand-held mode (#239, docs/CELLULAR_VIZ_BRIEF_HOLD.md) ----------
/** the page's auto-hold choice in localStorage ('on' / 'off'; anything else, or nothing, is off: the default) */
export const AUTO_HOLD_KEY = 'cellular-viz.conductor.autoHold';
export const autoHoldStored = v => v === 'on';
/** the hold lamps from trackerState and the clock's auto-hold: HOLD while held, SUSPECT while held and holdSuspect,
 *  and the mode line shown next to them (plain ASCII, #205) */
export function holdLamps(ts, autoHold) {
  const h = ts && ts.held, on = !!(h && h.on);
  return { hold: on, suspect: on && !!h.suspect, mode: autoHold ? 'auto-hold: on' : 'auto-hold: off' };
}
/** the panic message the conductor sends for a button or key: the same mode again clears (as B and ` do in a scene) */
export function panicNext(current, mode) {
  if (mode === 'clear') return 'clear';
  return current === mode ? 'clear' : mode;
}

// ---------- the clock-off banner and the band bars (9 Nov sitting: the LAN address is not a secure context) ----------
/** the banner text when the clock cannot listen, else null (plain ASCII, #205). AudioWorklet exists only in a secure
 *  context (https or localhost), so on http://<LAN address> the tracker never starts (clock.js attachInput → 'error'). */
export const CLOCK_OFF_TEXT = 'Clock is off: this address is not secure. Open http://localhost:8790/ from the pin of the show (sh tools/start-show.sh <pin>; the ssh tunnel is the fallback, see Help).';
export function clockWarning({ secure, status, error } = {}) {
  if (secure !== false && status !== 'error') return null;
  const why = error ? ` (${String(error).replace(/[^\x20-\x7e]/g, '?').slice(0, 160)})` : '';
  return (secure === false ? CLOCK_OFF_TEXT : 'Clock is off: the tracker did not start. Reload the page.') + why;
}
/** bar heights in px for the band levels (dB, about -80 ... 0): all empty without live tracker frames, and never full
 *  from a placeholder (all-zero bands, as the clock reports before any frame) or a non-number */
export const BAND_MAX_PX = 70;
export function bandHeights(bands, names, live) {
  const vals = names.map(b => (bands ? bands[b] : undefined));
  if (!live || !bands || vals.every(v => v === 0 || !Number.isFinite(v))) return names.map(() => 0);
  return vals.map(v => (Number.isFinite(v) ? Math.round(Math.max(0, Math.min(BAND_MAX_PX, (v + 80) * 0.9))) : 0));
}

// ---------- the monitor's text lines and the deck tags (9 Nov sitting fixes); plain ASCII (#205) ----------
/** the tracker's beat side (laneReport().side.offset: 0 or 0.5) → '0' | '1/2', or '-' without one */
export function sideText(side) {
  if (!side || typeof side.offset !== 'number' || !Number.isFinite(side.offset)) return '-';
  return Math.abs(side.offset - 0.5) < 1e-6 ? '1/2' : side.offset === 0 ? '0' : String(+side.offset.toFixed(2));
}
/** the octave hold (tracker octaveLock, a bpm) → { text, warn }: text only while a hold is on; warn when it is more
 *  than 1.5x or less than 0.67x the output tempo (a hold that no longer matches what the clock plays) */
export function octaveText(lock, outBpm) {
  if (!(lock > 0)) return { text: '', warn: false };
  const r = outBpm > 0 ? lock / outBpm : 1;
  return { text: `octave hold ${Math.round(lock)} bpm`, warn: r > 1.5 || r < 0.67 };
}
/** the line under the state: "lane broad . side 1/2 . octave hold 136 bpm" (parts that are missing are left out) */
export function laneLine(ts, outBpm) {
  const parts = [];
  if (ts && ts.lane) parts.push(`lane ${ts.lane.lane || '-'}`, `side ${sideText(ts.lane.side)}`);
  const o = octaveText(ts && ts.octaveLock, outBpm);
  if (o.text) parts.push(o.text);
  return { text: parts.join(' . '), warn: o.warn };
}
/** a deck's tag: LIVE while it plays, or when it is the live deck and holds a track; NEXT when it holds a track;
 *  '-' when it is empty (an empty deck never shows LIVE) */
export function deckTag(d, liveIdx) {
  const has = !!(d && d.buffer && d.track);
  if (d && d.playing) return 'LIVE';
  if (has && d.n === liveIdx) return 'LIVE';
  return has ? 'NEXT' : '-';
}
/** the deck and message line text for a track that did not load */
export function loadErrorText(name, err) {
  const why = String((err && (err.message || err.name)) || err || 'unknown error').replace(/[^\x20-\x7e]/g, '?').slice(0, 160);
  return `could not load ${String(name).replace(/[^\x20-\x7e]/g, '?')}: ${why}`;
}

// ---------- the phase wheel (#188, the user 10 Nov 20:46; VIZ research's design) ----------
// A round dial: the clock beat at 12 o'clock, each kick at (its phase against the clock beat) x 360 degrees. Clockwise
// = the kick comes AFTER the clock beat (the clock is early). The kicks of the last 8 bars make a weighted ring (48
// angle bins, older kicks fade): a groove's syncopated kicks are extra lobes, not an error. The marker is the
// weighted median of the kicks within 1/4 beat of 12 o'clock, in ms. One hint names the key to push.
export const WHEEL_BINS = 48, WHEEL_BARS = 8, WHEEL_ON_MS = 15, WHEEL_NUDGE_MS = 10, WHEEL_MARK = 0.25, WHEEL_DRIFT_DEG = 30;
export const WHEEL_MIN_KICKS = 4;
const wrapPhase = x => x - Math.round(x);   // -1/2 .. 1/2 of a beat (+ = after the clock beat)
export const wheelBin = ph => (Math.round((((ph % 1) + 1) % 1) * WHEEL_BINS)) % WHEEL_BINS;   // bin 0 is centred on 12 o'clock
/** kicks: [{ b }] (or numbers): each kick's place on the clock's beat count when it was heard; opts: { bpm, bpb,
 *  nowBeats (the clock's beat count now), state (the tracker state) } →
 *  { bins, total, kicks, medianPhase, medianMs, twelve, six, sixShare, driftDegPerBar, driftBars, kind, hint, grey } */
export function phaseWheel(kicks, { bpm = 120, bpb = 4, nowBeats = null, state = null } = {}) {
  const span = WHEEL_BARS * bpb, P = bpm > 0 ? 60 / bpm : 0.5, bins = new Array(WHEEL_BINS).fill(0);
  const ks = [];
  let last = -Infinity;
  for (const k of kicks || []) { const b = typeof k === 'number' ? k : k && k.b; if (Number.isFinite(b) && b > last) last = b; }
  const now = Number.isFinite(nowBeats) ? nowBeats : last;
  for (const k of kicks || []) {
    const b = typeof k === 'number' ? k : k && k.b;
    if (!Number.isFinite(b)) continue;
    const age = now - b;
    if (age < -1 || age > span) continue;
    const w = 1 - 0.9 * Math.min(1, Math.max(0, age) / span);   // the newest 1, the oldest 0.1
    const ph = wrapPhase(b);
    ks.push({ b, ph, w });
    bins[wheelBin(ph)] += w;
  }
  let total = 0, twelve = 0, six = 0;
  for (const k of ks) { total += k.w; if (Math.abs(k.ph) <= 0.125) twelve += k.w; if (Math.abs(k.ph) >= 0.375) six += k.w; }
  // the marker: the weighted median of the kicks within 1/4 beat of 12 o'clock
  const near = ks.filter(k => Math.abs(k.ph) <= WHEEL_MARK).sort((a, b) => a.ph - b.ph);
  let medianPhase = null;
  if (near.length) {
    const half = near.reduce((s, k) => s + k.w, 0) / 2;
    let acc = 0;
    for (const k of near) { acc += k.w; if (acc >= half) { medianPhase = k.ph; break; } }
  }
  const medianMs = medianPhase === null ? null : Math.round(medianPhase * P * 1000);
  // the ring turning: one circular mean angle per bar (bars whose kicks point one way, R >= 0.5), unwrapped, and the
  // least-squares slope in degrees per bar. A 2-step bar (kicks at 12 and 6) has R near 0 and is left out
  const perBar = new Map();
  for (const k of ks) {
    const bar = Math.floor(k.b / bpb), a = 2 * Math.PI * k.ph, e = perBar.get(bar) || { c: 0, s: 0, w: 0, n: 0 };
    e.c += k.w * Math.cos(a); e.s += k.w * Math.sin(a); e.w += k.w; e.n++; perBar.set(bar, e);
  }
  const pts = [];
  for (const [bar, e] of [...perBar.entries()].sort((x, y) => x[0] - y[0])) {
    if (e.n < 2 || Math.hypot(e.c, e.s) / e.w < 0.5) continue;
    let deg = Math.atan2(e.s, e.c) * 180 / Math.PI;
    if (pts.length) { const prev = pts[pts.length - 1].deg; while (deg - prev > 180) deg -= 360; while (deg - prev < -180) deg += 360; }
    pts.push({ bar, deg });
  }
  let driftDegPerBar = null;
  if (pts.length >= 3) {
    const mx = pts.reduce((s, p) => s + p.bar, 0) / pts.length, my = pts.reduce((s, p) => s + p.deg, 0) / pts.length;
    let sxx = 0, sxy = 0;
    for (const p of pts) { sxx += (p.bar - mx) ** 2; sxy += (p.bar - mx) * (p.deg - my); }
    if (sxx > 0) driftDegPerBar = +(sxy / sxx).toFixed(1);
  }
  const out = { bins, total: +total.toFixed(3), kicks: ks.length, medianPhase: medianPhase === null ? null : +medianPhase.toFixed(4), medianMs,
    twelve: +twelve.toFixed(3), six: +six.toFixed(3), sixShare: total > 0 ? +(six / total).toFixed(3) : 0, driftDegPerBar, driftBars: pts.length,
    kind: 'none', hint: '', grey: false };
  if (state !== 'locked') { out.grey = true; out.kind = 'state'; out.hint = String(state || 'no clock').replace(/[^\x20-\x7e]/g, '?'); return out; }
  if (ks.length < WHEEL_MIN_KICKS) { out.hint = 'waiting for kicks'; return out; }
  if (driftDegPerBar !== null && Math.abs(driftDegPerBar) > WHEEL_DRIFT_DEG) { out.kind = 'tap'; out.hint = 'tempo wrong: tap 6 to 8 times (Shift+A)'; return out; }
  if (six > 0 && six > 2 * twelve && six / total >= 0.4) { out.kind = 'flip'; out.hint = 'half a beat off: flip (Shift+F)'; return out; }
  if (medianMs === null) { out.hint = 'no kicks near the beat'; return out; }
  if (Math.abs(medianMs) <= WHEEL_ON_MS) { out.kind = 'on'; out.hint = 'on the beat'; return out; }
  // nudge + = clock ahead: a kick BEFORE the clock beat (medianMs < 0, the clock is late) wants +10
  const n = Math.max(1, Math.round(Math.abs(medianMs) / WHEEL_NUDGE_MS));
  out.kind = 'nudge';
  out.hint = medianMs < 0 ? `+10 (Shift+.) about ${n} times` : `-10 (Shift+,) about ${n} times`;
  return out;
}

// ---------- the wheel hint in the session log (the user 10 Nov 22:27) ----------
export const WHEEL_HOLD_S = 0.5;
/** the hint kind as logged: on | nudge | flip | tap | grey (not locked) | none (waiting for kicks) */
export const wheelKind = w => (!w ? 'none' : w.grey ? 'grey' : w.kind || 'none');
/** a debounced logger: call it every frame with (ctx seconds, the wheel); it returns the record fields once a new hint
 *  (kind + text) has held for holdS (ctx = when that hint began), else null. A flicker shorter than holdS writes
 *  nothing, and the same hint never twice in a row. */
export function wheelHintLog(holdS = WHEEL_HOLD_S) {
  let logged = null, cand = null, since = 0;
  return (t, w) => {
    const kind = wheelKind(w), hint = (w && w.hint) || '', key = `${kind}|${hint}`;
    if (key === logged) { cand = null; return null; }
    if (key !== cand) { cand = key; since = t; return null; }
    if (t - since < holdS) return null;
    logged = key; cand = null;
    return { ctx: since, kind, hint, medianMs: w ? w.medianMs : null, sixShare: w ? w.sixShare : null, driftDegPerBar: w ? w.driftDegPerBar : null };
  };
}

// ---------- the knobs per slot (the user, 20 Nov 15:34) ----------
// Each slot window (slot.js) sends { type: 'controls', v: 1, slot, scene, controls: [{ knob, name }] } on the shared
// clock's channel when its scene changes; the conductor keeps the latest per slot and shows one line (plain ASCII, #205).
export const CONTROL_SLOTS = ['A', 'B'];
// the controller's scene page (controls, stage 2): lower button n (1-8) -> the slot and its own button 1-4
export const sceneButton = n => (Number.isInteger(n) && n >= 1 && n <= 8 ? { slot: n <= 4 ? 'A' : 'B', n: ((n - 1) % 4) + 1 } : null);
export const CONTROLS_ASK = { type: 'controls-ask', v: 1 };
/** a channel message -> { slot, scene, controls, buttons, faders } when it is a well-formed controls message, else null;
 *  buttons (controls, stage 2): [{ button (1-8), name, kind, on }], the scene page's lights (midi-controller.js);
 *  controls (stage 3): [{ knob (column 1-8), row (1-3), name, control ('knob1'-'knob12', a hosted scene's), value }];
 *  faders: [{ fader (1-8), name, control, value }] (a hosted scene's values on its slot's faders 2-4) */
const text16 = x => String(x).replace(/[^ -~]/g, '').slice(0, 16);
/** a name as the controller's display shows it: plain ASCII, 16 characters (set-guide.mjs writes the sheet with it) */
export const displayName = text16;
const valueOf = v => (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean' ? v : typeof v === 'string' ? text16(v) : null;
const controlOf = c => (typeof c === 'string' && /^(knob|fader)([1-9]|1[0-2])$/.test(c) ? c : null);
export function controlsFrom(msg) {
  if (!msg || typeof msg !== 'object' || msg.type !== 'controls' || !CONTROL_SLOTS.includes(msg.slot) || !Array.isArray(msg.controls)) return null;
  const rowOf = c => (c.row === undefined ? 1 : c.row);
  const controls = msg.controls
    .filter(c => c && Number.isInteger(c.knob) && c.knob >= 1 && c.knob <= 8 && [1, 2, 3].includes(rowOf(c)) && typeof c.name === 'string')
    .map(c => ({ knob: c.knob, row: rowOf(c), name: text16(c.name), control: controlOf(c.control), value: valueOf(c.value) }))
    .sort((a, b) => a.row - b.row || a.knob - b.knob);
  const buttons = (Array.isArray(msg.buttons) ? msg.buttons : [])
    .filter(b => b && Number.isInteger(b.button) && b.button >= 1 && b.button <= 8 && typeof b.name === 'string')
    .map(b => ({ button: b.button, name: text16(b.name), kind: String(b.kind || ''), on: b.on === true }));
  const faders = (Array.isArray(msg.faders) ? msg.faders : [])
    .filter(f => f && Number.isInteger(f.fader) && f.fader >= 1 && f.fader <= 8 && typeof f.name === 'string')
    .map(f => ({ fader: f.fader, name: text16(f.name), control: controlOf(f.control), value: valueOf(f.value) }))
    .sort((a, b) => a.fader - b.fader);
  const of = Number.isInteger(msg.of) && msg.of >= 1 ? msg.of : null, at = of && Number.isInteger(msg.at) && msg.at >= 1 && msg.at <= of ? msg.at : null;
  const steps = Number.isInteger(msg.steps) && msg.steps >= 0 ? msg.steps : null, t = typeof msg.t === 'number' && Number.isFinite(msg.t) && msg.t >= 0 ? msg.t : null;
  const w = typeof msg.w === 'string' && /^[ -~]{1,40}$/.test(msg.w) ? msg.w : null, n = Number.isInteger(msg.n) && msg.n >= 1 ? msg.n : null;
  return { slot: msg.slot, scene: typeof msg.scene === 'string' ? msg.scene.replace(/[^ -~]/g, '') : '', at, of, steps, w, n, t, controls, buttons, faders, ...(msg.late === true ? { late: true } : {}) };
}
/** sets stage 6, the display names the scene when a slot steps to it: [`A 3/5`, the scene's title] when the slot's
 *  count of steps went up since its last message (prev), else null. #550 review: a step only, by the slot's count, not
 *  by a change of place: a knob turn after "use it now" changes the place without a step, a slot window's reload starts
 *  its count again at 0, and a step in a set of one lands on the same place */
/** #550 reviews 2-5: a slot's message the page should not take, dropped whole (scene, knobs, count). Under the page
 *  server every message comes twice (the channel, then the relay's live copy), so a fast double press may bring the 1st
 *  press's copy after the 2nd's: within one slot window (w) a lower number (n) is older, no clock. The relay's stored
 *  copy of a slot's last message (late: true, qa/beat-relay.mjs snapshot, for a page that joins) from another window
 *  (before a reload) is older when it was sent (t, the Mac's clock) before what the page has, however long before.
 *  A live message from another window (#550 review 6: the old window's delayed copy after a reload) is judged by its
 *  time too. Anything else is taken: a newer window, a slot with no w, n or t */
export function stale(prev, c) {
  if (!c || !prev || prev.slot !== c.slot) return false;
  if (c.w !== null && c.w === prev.w && c.n !== null && prev.n !== null) return c.n < prev.n;
  const otherWindow = c.w !== null && prev.w !== null && c.w !== prev.w;
  return !!((c.late || otherWindow) && c.t !== null && prev.t !== null && c.t < prev.t);
}
export function sceneShow(prev, c) {
  // the count is the window's (#550 review 6): another window's message is no step (a reload, two windows)
  if (!prev || !c || c.late || prev.slot !== c.slot || prev.w !== c.w || !c.scene || c.steps === null || prev.steps === null || !(c.steps > prev.steps)) return null;
  return [c.at ? `${c.slot} ${c.at}/${c.of}` : c.slot, text16(c.scene)];
}

// ---------- controls, stage 3: relative knobs, the faders as values, the device's display ----------
// A knob in relative mode (midi-controller.js onStep: row 1-3, column 1-8) belongs to slot A (columns 1-4) or B (5-8)
// and is that slot's knob1-4 (row 1), knob5-8 (row 2) or knob9-12 (row 3). The conductor sends each step on the shared
// channel with its change of value, steps / the knob turn (KNOB_TURN steps for the whole range of a value; the user sets
// it by feel: ?knobTurn= on the conductor's address, kept in localStorage).
export const KNOB_TURN = 96, KNOB_TURN_MIN = 8, KNOB_TURN_MAX = 512, KNOB_TURN_KEY = 'cellular-viz.conductor.knobTurn';
export const FADERS_KEY = 'cellular-viz.conductor.faders';
export function stepControl(row, column) {
  if (![1, 2, 3].includes(row) || !(Number.isInteger(column) && column >= 1 && column <= 8)) return null;
  return { slot: column <= 4 ? 'A' : 'B', control: 'knob' + ((row - 1) * 4 + ((column - 1) % 4) + 1) };
}
/** the knob turn: ?knobTurn= (search), else the stored one, else KNOB_TURN; clamped to KNOB_TURN_MIN..MAX */
export function knobTurnOf(search, stored) {
  const pick = x => { const n = Math.round(Number(x)); return x !== null && x !== undefined && x !== '' && Number.isFinite(n) ? Math.min(KNOB_TURN_MAX, Math.max(KNOB_TURN_MIN, n)) : null; };
  return pick(new URLSearchParams(search || '').get('knobTurn')) || pick(stored) || KNOB_TURN;
}
/** the faders the conductor remembers (8 positions 0..1 or null) <-> storage text; anything else: all unknown */
export function fadersFrom(text) {
  try { const a = JSON.parse(text); if (Array.isArray(a) && a.length === 8) return a.map(x => (typeof x === 'number' && x >= 0 && x <= 1 ? x : null)); } catch (e) { /* none kept */ }
  return new Array(8).fill(null);
}
const valueText = v => (typeof v === 'number' ? v.toFixed(2) : typeof v === 'boolean' ? (v ? 'on' : 'off') : v === null || v === undefined ? '-' : String(v));
/** the display for a knob touched: ["A speed", "0.62"]; nothing on it: ["A knob6", "nothing"]. A slot that names no
 *  controls (a scene not on the scene host) says only its row 1 knobs: found by their column; pos: the value to show
 *  when the slot sends none (row 1's position the controller builds) */
export function knobShow(slot, control, bySlot, pos = null) {
  const c = bySlot && bySlot[slot], n = /^knob([1-4])$/.exec(control), col = n ? +n[1] + (slot === 'B' ? 4 : 0) : 0;
  const x = c && (c.controls.find(k => k.control === control) || c.controls.find(k => !k.control && k.row === 1 && k.knob === col));
  return x ? [`${slot} ${x.name}`, valueText(x.value === null || x.value === undefined ? pos : x.value)] : [`${slot} ${control}`, 'nothing'];
}
/** the display for fader n (1-8) at raw 0..127: the slot's level (1st), its beat strength as a gain (2nd, gain(v)),
 *  else the value the scene has on it, or "nothing" */
export function faderShow(n, raw, bySlot, gain) {
  if (!(Number.isInteger(n) && n >= 1 && n <= 8)) return null;
  const slot = n <= 4 ? 'A' : 'B', k = ((n - 1) % 4) + 1, v = faderLevel(raw);
  if (k === 1) return [`${slot} level`, `${Math.round(v * 100)}%`];
  if (k === 2) return [`${slot} beat`, `${(typeof gain === 'function' ? gain(v) : v).toFixed(2)}x`];
  const c = bySlot && bySlot[slot], f = c && c.faders && c.faders.find(x => x.fader === n);
  return f ? [`${slot} ${f.name}`, v.toFixed(2)] : [`${slot} fader ${k}`, 'nothing'];
}
// one half of the controller per slot (the user, 20 Nov 15:47): the top-row knobs (slot.js adds 4 in slot B)
export const SLOT_KNOB_RANGE = { A: [1, 4], B: [5, 8] };
export const UPPER_FIRST_CC = 37;   // the upper row: button 1 = CC 37 ... button 8 = CC 44
/** the controller's slot buttons (MidiController.MAP.SLOT_CCS: { cc: [slot, dir] }) -> { A: { buttons: [prev, next], knobs: [1, 4] }, B } */
export function slotLayout(slotCcs) {
  const out = {};
  for (const s of CONTROL_SLOTS) {
    const mine = Object.entries(slotCcs || {}).filter(([, v]) => Array.isArray(v) && v[0] === s).sort((a, b) => a[1][1] - b[1][1]);
    out[s] = { buttons: mine.map(([cc]) => Number(cc) - UPPER_FIRST_CC + 1), knobs: SLOT_KNOB_RANGE[s] };
  }
  return out;
}
/** the line under the knobs: "A (btn 3/4, knobs 1-4): 1 beat . 2 dive . 3 glint | B (btn 7/8, knobs 5-8): 5 beat . 6 pulse"
 *  (a slot not heard from: "-"; without a layout just "A: ...") */
export function controlsLine(bySlot, layout) {
  return CONTROL_SLOTS.map(s => {
    const c = bySlot && bySlot[s], l = layout && layout[s];
    const head = l ? `${s} (${l.buttons.length ? `btn ${l.buttons.join('/')}, ` : ''}knobs ${l.knobs.join('-')})` : s;
    if (!c) return `${head}: -`;
    const knobs = c.controls.map(x => `${x.row > 1 ? `r${x.row}:` : ''}${x.knob} ${x.name}`), faders = (c.faders || []).map(x => `f${x.fader} ${x.name}`);
    const list = knobs.length || faders.length ? [...knobs, ...faders].join(' . ') : 'no knobs';
    return `${head}: ${list}`;
  }).join(' | ');
}

// ---------- the stage's mix (docs/CELLULAR_VIZ_BRIEF_STAGE_WINDOW.md) ----------
// Fader 1 is slot A's level and fader 5 slot B's (the faders under each slot's knobs). The conductor publishes
// { type: 'mix', v: 1, a, b } (0..1) on the shared clock's channel when either moves, and answers every
// { type: 'mix-ask', v: 1 } with the present values. The LCXL3 reports a fader only when it moves and no query for its
// position is known (lcxl3.map.json, notes/lcxl3-hardware-check.md: "fader pickup" not checked), so before any mix
// fader has moved the conductor knows nothing and says nothing: the stage keeps its own start values (A 1, B 0, or its
// ?a= / ?b=). Once one mix fader has moved, the other, not moved yet, stands at the stage's start value.
export const MIX_FADERS = { 1: 'a', 5: 'b' };
export const MIX_START = { a: 1, b: 0 };
export const MIX_ASK = { type: 'mix-ask', v: 1 };
export const MIX_MS = 16;   // at most one mix message per frame; the last value always goes out
/** a fader's raw value (0..127) -> its level 0..1 */
export const faderLevel = raw => Math.min(1, Math.max(0, (Number(raw) || 0) / 127));
export const mixMessage = ({ a, b }) => ({ type: 'mix', v: 1, a, b });
export const isMixAsk = msg => !!msg && typeof msg === 'object' && msg.type === 'mix-ask';
/** the levels the conductor knows: fader(n, raw) -> true when it changed the mix; message() -> the mix message, or null
 *  before any mix fader has moved; answer(msg) -> the message for a mix-ask, else null */
export function mixState() {
  const levels = { ...MIX_START };
  let moved = false;
  return {
    get moved() { return moved; },
    get levels() { return { ...levels }; },
    fader(n, raw) {
      const k = MIX_FADERS[n];
      if (!k) return false;
      const v = faderLevel(raw), changed = !moved || levels[k] !== v;
      levels[k] = v; moved = true;
      return changed;
    },
    message() { return moved ? mixMessage(levels) : null; },
    answer(msg) { return isMixAsk(msg) ? this.message() : null; },
  };
}
/** the mix's rate: send(m) at once when MIX_MS has passed since the last, else the newest is held and sent when it
 *  has; a held message is replaced, never dropped, so the stage eases to the fader's true end. post(m) sends.
 *  hidden() true (the conductor minimised or a background tab): every message goes at once. Chrome runs a hidden
 *  page's timers about once a second, so a held message waited up to 1 s (fades in steps, 9 Dec); the faders' own
 *  MIDI events are not slowed, so the rate is the controller's. */
export function mixSender({ post, now, setTimeout: setT, clearTimeout: clearT, ms = MIX_MS, hidden = () => false }) {
  let last = -Infinity, held = null, timer = null;
  const flush = () => { timer = null; if (!held) return; const m = held; held = null; last = now(); post(m); };
  return {
    send(m) {
      if (hidden()) {
        if (timer !== null) clearT(timer);
        timer = null; held = null; last = now(); post(m); return true;
      }
      const wait = last + ms - now();
      if (wait <= 0 && !held) { last = now(); post(m); return true; }
      held = m;
      if (timer === null) timer = setT(flush, Math.max(0, wait));
      return false;
    },
    stop() { if (timer !== null) clearT(timer); timer = null; held = null; },
    get pending() { return !!held; },
  };
}
/** the line on the conductor: "mix (faders 1 / 5): A 100 . B 0" or "... not moved yet (the stage starts A 100 . B 0)" */
export function mixLine(state) {
  const pct = x => String(Math.round(x * 100));
  if (!state || !state.moved) return `mix (faders 1 / 5): not moved yet (the stage starts A ${pct(MIX_START.a)} . B ${pct(MIX_START.b)})`;
  const l = state.levels;
  return `mix (faders 1 / 5): A ${pct(l.a)} . B ${pct(l.b)}`;
}
// ---------- open the stage from this server (#584) ----------
// Outside the show (a working copy or the box: a PR can't be pinned, so its rig demo never runs on 8790) the stage was
// typed by hand. The conductor's Stage button opens it from the same origin: a RELATIVE url, so any port opens its own
// stage. start-show (tools/start-show.mjs showUrls) opens the stage with no query; the stage passes every key but its
// own on to both slots, and the slots give in= to every scene. So the only thing the conductor carries is its own in=
// (the rig's input): never clock / rec / click / knobTurn (conductor keys) and no scene keys (the set's scenes as they
// are). A popup window, not a tab: a tab in the conductor's window would hide the conductor. The window name makes a
// second press reuse the same window, never a second stage on the channel.
// Shown only when /api/pin answers pinned: false (t10, 24 Dec): the show runs from a pin and start-show opens its stage,
// so on a pin (or a server with no /api/pin) the page is as it was and no second stage can be opened from it.
export const STAGE_WINDOW = { name: 'cv-stage', features: 'popup,width=1280,height=720' };
/** the conductor's query -> the stage's url, relative to experiments/: 'stage.html' or 'stage.html?in=<label>' */
export function stageUrl(search) {
  let label = '';
  try { label = (new URLSearchParams(search || '').get('in') || '').trim(); } catch (e) { label = ''; }
  return label ? `stage.html?in=${encodeURIComponent(label)}` : 'stage.html';
}
/** the Stage press: focus the stage this page opened while it is open; else find the cv-stage window by name with an
 *  EMPTY url (window.open with a url navigates a named window that exists: the stage would reload, its slots go back
 *  to the set's start scenes and the projector leaves fullscreen; review 1 of #587) and give the stage url only to a
 *  new, blank one. A cv-stage window that is already a page (this conductor was reloaded) is focused, never loaded
 *  again. -> the window, or null (a blocked popup) */
export function openStage(win, search, prev = null) {
  const focus = w => { try { w.focus(); } catch (e) { /* not ours to focus */ } return w; };
  if (prev && !prev.closed) return focus(prev);
  let w = null;
  try { w = win.open('', STAGE_WINDOW.name, STAGE_WINDOW.features); } catch (e) { w = null; }
  if (!w) return null;
  let blank = true;
  try { blank = !w.location || w.location.href === 'about:blank'; } catch (e) { blank = false; }   // another origin: leave it
  if (blank) { try { w.location.replace(stageUrl(search)); } catch (e) { return null; } }
  return focus(w);
}
// A stage the conductor did not open (opened by hand, or by another conductor tab): the conductor hears its mix-ask
// on load. Then the first press only warns on the button for STAGE_WARN_MS (no dialog: a dialog stops the page), and
// a press within that time opens it (#587 review 1, the user's word). A stage that loaded before this conductor sends
// no ask it hears: that one is not caught.
export const STAGE_TEXT = 'Stage', STAGE_WARN_TEXT = 'a stage is open: press again', STAGE_WARN_MS = 3000;
export const STAGE_BLOCKED_TEXT = 'the browser blocked the stage window: let this site open pop-ups';
/** the Stage button's state: win (the stage this page opened), heard(msg) on every channel message, press(t) ->
 *  'open' (open or focus it) | 'warn' (show STAGE_WARN_TEXT until t + STAGE_WARN_MS) */
export function stageButton() {
  let other = false, armedUntil = -Infinity;
  const b = {
    win: null,
    get ownOpen() { return !!(b.win && !b.win.closed); },
    get otherHeard() { return other; },
    heard(msg) { if (isMixAsk(msg) && !b.ownOpen) other = true; },
    press(t) {
      if (b.ownOpen || !other || t < armedUntil) { armedUntil = -Infinity; return 'open'; }
      armedUntil = t + STAGE_WARN_MS;
      return 'warn';
    },
  };
  return b;
}
/** an /api/pin answer -> true when the Stage button shows (a working copy or the box, never a pin) */
export const stageButtonShown = info => !!info && typeof info === 'object' && info.pinned === false;
