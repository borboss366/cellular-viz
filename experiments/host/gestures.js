// Gestures, the controls brief's stage 4 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; #514): the host's inbox between a
// source (the monitor's mouse today, the pad or bodies later) and a scene that declares GESTURES and has
// gesture(name, ev). The brief's rules:
//   - a click is a start and an end at one point; a drag is a start, moves, an end; x, y 0..1 across the picture,
//     (0, 0) top left, clipped to it
//   - the scene gets at most one move per frame and stroke, the latest
//   - every start gets its end: a start on a held id ends the old stroke first; a move or end with no start is
//     dropped; releaseAll() (the scene switched away, the host disposed) ends every held stroke at once
// A source calls event(ev) whenever it likes; the loop calls flush(t) just before the scene's frame(), and the scene
// gets the events with that frame's t (seconds). Events go to the scene's first declared gesture, or to the one an
// event names (ev.name, one the scene declares; the pad's map line names its own).
//   gesturesOf(mod) -> [{ name, label }] the scene declares (GESTURES, data), [] for none or junk
//   createGestures({ mod, scene, onError? }) -> null when the scene takes none, else (onError(e): a throw from gesture())
//     { names, event(ev) -> true | false, flush(t), releaseAll(t), view }
//     ev = { phase: 'start' | 'move' | 'end', id (default 0), x, y, r?, name? }; view = { active, started, moves, ended, dropped }
// The pad (#653): createPad, below.
// Plain ASCII only.
import { parseMap, knobAt, KNOBS, BUTTONS } from './map.js';
import { CHANGED_MS } from './values.js';
const PHASES = new Set(['start', 'move', 'end']);
const clip01 = v => Math.max(0, Math.min(1, v));

export function gesturesOf(mod) {
  const g = mod && mod.GESTURES;
  if (!Array.isArray(g)) return [];
  return g.filter(x => x && typeof x.name === 'string' && x.name).map(x => ({ name: x.name, label: typeof x.label === 'string' ? x.label : x.name }));
}

export function createGestures({ mod, scene, onError = null }) {
  const names = gesturesOf(mod);
  if (!names.length || !scene || typeof scene.gesture !== 'function') return null;
  const name = names[0].name;
  // the strokes, in the order they started: held (the scene has had the start, no end yet), and what the next flush
  // owes the scene (start, the latest move, end). One open stroke per id; an ended one waits here for its flush
  let strokes = [];
  const view = { active: 0, started: 0, moves: 0, ended: 0, dropped: 0 };
  let lastT = 0;
  const give = (phase, s, p, t) => {
    try { scene.gesture(s.name, { phase, id: s.id, x: p.x, y: p.y, ...(p.r !== undefined ? { r: p.r } : {}), t }); }
    catch (e) { if (onError) try { onError(e); } catch (x) { /* the reporter's own fault */ } }   // the stroke still ends
    if (phase === 'start') view.started++; else if (phase === 'move') view.moves++; else view.ended++;
  };
  const open = id => strokes.find(s => s.id === id && !s.end);

  function event(ev) {
    if (!ev || !PHASES.has(ev.phase) || !Number.isFinite(ev.x) || !Number.isFinite(ev.y) || (ev.name !== undefined && !names.some(g => g.name === ev.name))) { view.dropped++; return false; }
    const id = ev.id === undefined ? 0 : ev.id, p = { x: clip01(ev.x), y: clip01(ev.y), ...(Number.isFinite(ev.r) ? { r: ev.r } : {}) };
    const s = open(id);
    if (ev.phase === 'start') {
      if (s) { s.end = s.move || s.last; s.move = null; }   // a start on a held id: the old stroke ends where it last was
      strokes.push({ id, name: ev.name === undefined ? name : ev.name, held: false, start: p, move: null, end: null, last: p });
      return true;
    }
    if (!s) { view.dropped++; return false; }
    if (ev.phase === 'move') { s.move = p; s.last = p; return true; }
    s.end = p; s.move = null; s.last = p;   // the end carries the latest point: a move held for this frame is not given
    return true;
  }
  function flush(t) {
    lastT = Number.isFinite(t) ? t : lastT;
    for (const s of strokes) {
      if (s.start) { give('start', s, s.start, lastT); s.start = null; s.held = true; }
      if (s.move) { give('move', s, s.move, lastT); s.move = null; }
      if (s.end) give('end', s, s.end, lastT);
    }
    strokes = strokes.filter(s => !s.end);
    view.active = strokes.length;
  }
  // the scene is going: every stroke the scene has seen start gets its end now; ones it never saw are forgotten
  function releaseAll(t) {
    const at = Number.isFinite(t) ? t : lastT;
    for (const s of strokes) if (s.held) give('end', s, s.end || s.move || s.last, at);
    strokes = [];
    view.active = 0;
  }
  return { names, name, event, flush, releaseAll, view };
}

// The pad (the brief's stage 4, #653): the map line "pad": "<gesture>" puts two of the slot's knobs (x and y) and one of
// its scene buttons on that gesture. The press is a start at the knobs' point, a knob turned while it is held is a move
// (the inbox gives the scene at most one a frame, the last), the release is an end; releaseAll() (the scene switched
// away, the slot reloaded, the host disposed) ends a held press, so a gesture always ends.
//   - The point: x, y 0..1 as the monitor's mouse gives them, (0, 0) top left, clipped to the picture; it starts in the
//     middle. A knob's step moves it by the step's delta (a full knob turn crosses the picture), held or not; x turned
//     right goes right, y turned right goes up.
//   - Which controls: the last two knobs (knob12 down) and the last button (button4 down) the scene's layout leaves
//     free; with none free, the last ones no map line names, and what the scene's layout had there goes to no control
//     (pad.moved): not on the controller or the monitor's list, only its key on the stage, or a map line that puts it on
//     another control (Flow Lab's recipe: Z, or "button3": "nextRecipe"). No pad line: nothing here runs, nothing changes.
//   - A name the scene does not declare as a gesture, a scene that takes none, or no knob or button left is reported
//     (console, __controls.problems) and ignored, as any bad map line.
//   createPad({ search, mod, resolved, gestures, slot, report, now, changed, live }) -> null, or (before createValues and
//     createButtons: it takes its controls out of resolved.list and puts its two knob rows in, kind 'gesture')
//     { name, x, y, button (the controls' names), moved: [{ control, name }], message(m) -> true when it was the pad's, row(): its button's row
//       for the buttons' view (kind 'gesture', lit while held),
//       releaseAll(), dispose(), view: { x, y, down, starts, moves, ends } }
export const PAD_ID = 'pad';
export function createPad({ search, mod, resolved, gestures, slot = null, report = () => {}, now = () => 0, changed = () => {}, live = () => true }) {
  if (!resolved || !resolved.map) return null;
  const all = parseMap(new URLSearchParams(search || '').get('map')).lines, mine = all.filter(([c]) => c === 'pad');
  if (!mine.length) return null;
  const say = m => { resolved.problems.push(m); report(m); };
  if (mine.length > 1) say('map: pad twice; the first line holds');
  const name = mine[0][1], decl = gesturesOf(mod).find(g => g.name === name);
  if (name === null) return null;
  if (!decl) { say(`map: pad -> "${name}": the scene declares no such gesture (${gesturesOf(mod).map(g => g.name).join(', ') || 'none'}); ignored`); return null; }
  if (!gestures) { say(`map: pad -> "${name}": the scene takes no gestures (no gesture()); ignored`); return null; }
  const named = new Set(all.map(([c]) => c)), on = c => resolved.list.find(x => x.control === c);
  const pick = (list, n) => { const open = list.filter(c => !named.has(c)).reverse(); return [...open.filter(c => !on(c)), ...open.filter(c => on(c))].slice(0, n); };
  const knobs = pick(KNOBS, 2).sort((a, b) => KNOBS.indexOf(a) - KNOBS.indexOf(b)), [button] = pick(BUTTONS, 1);
  if (knobs.length < 2 || !button) { say(`map: pad -> "${name}": every knob or every button is on a map line; ignored`); return null; }
  const moved = [];
  for (const c of [...knobs, button]) {
    const x = on(c);
    if (!x) continue;
    moved.push({ control: c, name: x.name });
    for (const k of ['control', 'knob', 'row', 'fader', 'virt', 'button']) delete x[k];
    if (resolved.layout) resolved.layout[c] = null;
  }
  const off = slot === 'B' ? 4 : 0, at = c => knobAt(c, slot);
  const view = { x: 0.5, y: 0.5, down: false, starts: 0, moves: 0, ends: 0 };
  resolved.list.push({ name: name + ' x', label: decl.label + ' x (pad)', kind: 'gesture', control: knobs[0], ...at(knobs[0]), get: () => view.x },
    { name: name + ' y', label: decl.label + ' y (pad)', kind: 'gesture', control: knobs[1], ...at(knobs[1]), get: () => view.y });
  const n = BUTTONS.indexOf(button) + 1;
  let last = -Infinity, pending = null;
  const send = phase => { if (gestures.event({ phase, id: PAD_ID, name, x: view.x, y: view.y })) view[phase === 'start' ? 'starts' : phase === 'move' ? 'moves' : 'ends']++; };
  // the monitor and the display hear of a turn at most every CHANGED_MS, as of a value's (host/values.js); a press at once
  const tell = soon => {
    if (soon) { last = now(); changed(); return; }
    if (now() - last >= CHANGED_MS) { last = now(); changed(); return; }
    if (pending === null) pending = setTimeout(() => { pending = null; last = now(); changed(); }, CHANGED_MS);
  };
  function press(down) {
    if (down === view.down || (down && !live())) return;   // a second press, a release with no press; a scene not running
    view.down = down;
    send(down ? 'start' : 'end');
    tell(true);
  }
  function message(m) {
    if (!m || m.slot !== (slot || 'A')) return false;
    if (m.type === 'button' && m.n === n) { press(!!m.down); return true; }
    if (m.type !== 'step' || (m.control !== knobs[0] && m.control !== knobs[1])) return false;
    const d = Number(m.delta);
    if (!Number.isFinite(d)) return true;
    const k = m.control === knobs[0] ? 'x' : 'y', step = Math.max(-1, Math.min(1, d)) * (k === 'y' ? -1 : 1);
    view[k] = clip01(view[k] + step);
    if (view.down) send('move');
    tell(false);
    return true;
  }
  return { name, x: knobs[0], y: knobs[1], button, moved, message, view,
    row: () => ({ control: button, button: n + off, name, label: decl.label + ' (pad)', kind: 'gesture', value: view.down, lit: view.down }),
    releaseAll() { if (view.down) { view.down = false; send('end'); } },
    dispose() { if (pending !== null) { clearTimeout(pending); pending = null; } } };
}
