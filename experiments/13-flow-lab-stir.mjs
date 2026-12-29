// 13 - Flow Lab's stir (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "Stage 7, with controls stage 4: stir"; #526, #514):
// the gesture 'stir' as plain numbers, so node can check it without GL. 13-flow-lab.mjs turns what take() gives into
// splats on the fluid, at the start of its frame.
//   - start: a drop of dye at the point, and the stroke is held (the push starts)
//   - move: the flow is pushed along the drag, from where the stroke was last pushed to the move's point, with dye
//     laid along it (what the page's drag did on every pointermove); at most one push a frame and stroke: moves that
//     arrive in one frame are one push, to the latest point (the host's inbox gives one already)
//   - end: the last bit of the drag is pushed (its point is the latest one, host/gestures.js), then nothing more
//   - settle(): the scene is going (dispose): what is owed (drops, pushes) is dropped, a stroke already ended counts as
//     ended and goes; a held stroke stays held, so the host's end, which can come after the scene's dispose (pagehide:
//     Flow Lab's own listener runs before the host's), still finds it
//   - clear(): every stroke goes, an ended one counted as ended
// Points are the gesture's: x, y 0..1 across the picture, (0, 0) top left. A push's d is in the same units.
//
//   createStir() -> { event(ev) -> true | false, take() -> ops, settle(), clear(), view }
//     ev = { phase: 'start' | 'move' | 'end', id?, x, y }; ops = [{ kind: 'drop', x, y } | { kind: 'push', x, y, dx, dy }]
//     view = { active, drops, pushes, ended, dropped }
//   demoPoint(bars) -> null | { id, x, y }: ?stirDemo=1's scripted stroke (qa/experiments/702.json, the box's runs; the
//     clips drive the monitor's drag instead, tools/flow-lab-stir-clips.mjs): one bar of
//     1.25 turns round the middle of the picture every DEMO.EVERY bars, from bar DEMO.FROM; in beats, so it is the same
//     stroke on every run
// Plain ASCII only.
const PHASES = new Set(['start', 'move', 'end']);
const clip01 = v => Math.max(0, Math.min(1, v));

export function createStir() {
  let strokes = [];   // in the order they started: { id, at (last pushed point), to (owed push), drop, ending }
  const view = { active: 0, drops: 0, pushes: 0, ended: 0, dropped: 0 };
  const open = id => { for (let i = strokes.length - 1; i >= 0; i--) if (strokes[i].id === id && !strokes[i].ending) return strokes[i]; return null; };
  function event(ev) {
    if (!ev || !PHASES.has(ev.phase) || !Number.isFinite(ev.x) || !Number.isFinite(ev.y)) { view.dropped++; return false; }
    const id = ev.id === undefined ? 0 : ev.id, p = { x: clip01(ev.x), y: clip01(ev.y) };
    const s = open(id);
    if (ev.phase === 'start') {
      if (s) s.ending = true;   // a start on a held id ends the old stroke where it was
      strokes.push({ id, at: p, to: null, drop: true, ending: false });
      view.active = strokes.filter(x => !x.ending).length;
      return true;
    }
    if (!s) { view.dropped++; return false; }
    s.to = p;
    if (ev.phase === 'end') s.ending = true;
    view.active = strokes.filter(x => !x.ending).length;
    return true;
  }
  function take() {
    const ops = [];
    for (const s of strokes) {
      if (s.drop) { ops.push({ kind: 'drop', x: s.at.x, y: s.at.y }); s.drop = false; view.drops++; }
      if (s.to && (s.to.x !== s.at.x || s.to.y !== s.at.y)) { ops.push({ kind: 'push', x: s.to.x, y: s.to.y, dx: s.to.x - s.at.x, dy: s.to.y - s.at.y }); view.pushes++; s.at = s.to; }
      s.to = null;
      if (s.ending) view.ended++;
    }
    strokes = strokes.filter(s => !s.ending);
    view.active = strokes.length;
    return ops;
  }
  function settle() {
    for (const s of strokes) { s.drop = false; s.to = null; if (s.ending) view.ended++; }
    strokes = strokes.filter(s => !s.ending);
    view.active = strokes.length;
  }
  function clear() { for (const s of strokes) if (s.ending) view.ended++; strokes = []; view.active = 0; }
  return { event, take, settle, clear, view };
}

// every other bar from bar 1, so any window of the box's passes (4 s and up at 120 bpm) holds a stroke
export const DEMO = { FROM: 1, EVERY: 2, TURNS: 1.25, R: 0.22, ASPECT: 16 / 9 };
export function demoPoint(bars) {
  if (!Number.isFinite(bars) || bars < DEMO.FROM) return null;
  const k = Math.floor((bars - DEMO.FROM) / DEMO.EVERY), u = bars - DEMO.FROM - k * DEMO.EVERY;
  if (u >= 1) return null;
  const a = 2 * Math.PI * DEMO.TURNS * u;
  return { id: `demo${k}`, x: 0.5 + DEMO.R / DEMO.ASPECT * Math.cos(a), y: 0.5 - DEMO.R * Math.sin(a) };
}
