// Gestures, the controls brief's stage 4 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; #514): the host's inbox between a
// source (the monitor's mouse today, the pad or bodies later) and a scene that declares GESTURES and has
// gesture(name, ev). The brief's rules:
//   - a click is a start and an end at one point; a drag is a start, moves, an end; x, y 0..1 across the picture,
//     (0, 0) top left, clipped to it
//   - the scene gets at most one move per frame and stroke, the latest
//   - every start gets its end: a start on a held id ends the old stroke first; a move or end with no start is
//     dropped; releaseAll() (the scene switched away, the host disposed) ends every held stroke at once
// A source calls event(ev) whenever it likes; the loop calls flush(t) just before the scene's frame(), and the scene
// gets the events with that frame's t (seconds). Events go to the scene's first declared gesture.
//   gesturesOf(mod) -> [{ name, label }] the scene declares (GESTURES, data), [] for none or junk
//   createGestures({ mod, scene, onError? }) -> null when the scene takes none, else (onError(e): a throw from gesture())
//     { names, event(ev) -> true | false, flush(t), releaseAll(t), view }
//     ev = { phase: 'start' | 'move' | 'end', id (default 0), x, y, r? }; view = { active, started, moves, ended, dropped }
// Plain ASCII only.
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
    try { scene.gesture(name, { phase, id: s.id, x: p.x, y: p.y, ...(p.r !== undefined ? { r: p.r } : {}), t }); }
    catch (e) { if (onError) try { onError(e); } catch (x) { /* the reporter's own fault */ } }   // the stroke still ends
    if (phase === 'start') view.started++; else if (phase === 'move') view.moves++; else view.ended++;
  };
  const open = id => strokes.find(s => s.id === id && !s.end);

  function event(ev) {
    if (!ev || !PHASES.has(ev.phase) || !Number.isFinite(ev.x) || !Number.isFinite(ev.y)) { view.dropped++; return false; }
    const id = ev.id === undefined ? 0 : ev.id, p = { x: clip01(ev.x), y: clip01(ev.y), ...(Number.isFinite(ev.r) ? { r: ev.r } : {}) };
    const s = open(id);
    if (ev.phase === 'start') {
      if (s) { s.end = s.move || s.last; s.move = null; }   // a start on a held id: the old stroke ends where it last was
      strokes.push({ id, held: false, start: p, move: null, end: null, last: p });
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
