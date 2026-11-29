// The canvas size and the frame loop, as the three new-style pages run them: audio.frameStart at the top of each
// rAF callback, the next frame booked before drawing, the beat lanes through audio.due (logged in __qa.beatLog), the
// beat weight and energy from audio-in, the scene's frame(), the HUD; a frame that throws is logged and reported to
// panic.js (3 in a second → the calm fallback).
export function createLoop({ win, canvas, hud, mod, adapter, params, clock, audio, state, controls, errors, now }) {
  const scene = mod.default;
  const lanes = adapter.lanes;
  let rafId = null, stopped = false;
  let frames = 0, fps = 0, lastFpsTime = now(), lastHud = 0;

  // ?capture=1: panic.js reads devicePixelRatio as 1 and sets the stage to 1920x1080, so this gives 1920x1080
  function resize() {
    const dpr = Math.min(win.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.min(3840, Math.round(canvas.clientWidth * dpr))), h = Math.max(1, Math.min(2160, Math.round(canvas.clientHeight * dpr)));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; if (state.ready) scene.resize(w, h); }
  }
  // beats as the scene reads them: the clock's while it plays, else running on from the page's start (startBar and
  // __qaShift, #88's forceDrop, in bars on top)
  function beatsNow(t) {
    const shift = (params.startBar + (win.__qaShift || 0)) * params.bpb;
    if (clock.playing) { const r = clock.read(); if (r.beats >= 0) return r.beats + shift; return shift; }
    return (t - state.clockStart) / 1000 * params.bpm / 60 + shift;
  }
  // the lanes' hits as ages in s: one lane takes every hit (28, 18), more are split by lane (29: kicks and hats)
  function laneInputs(hits) {
    const at = Number.isFinite(audio.now) ? audio.now : null;
    const ageOf = h => (at !== null && Number.isFinite(h.time) ? Math.max(0, at - h.time) : 0);
    if (lanes.length === 1) return { [lanes[0] + 's']: hits.map(ageOf) };
    const out = {};
    for (const lane of lanes) out[lane + 's'] = hits.filter(h => h.lane === lane).map(ageOf);
    return out;
  }

  function frame(t) {
    if (stopped) return;
    audio.frameStart(t);   // __qa.frame, t, dt and the beat weight's step (audio-in)
    rafId = win.requestAnimationFrame(frame);
    try { draw(t); }
    catch (e) {
      if (errors.length < 20) { errors.push(String(e && e.stack || e)); if (win.console) win.console.error(e); }
      if (hud) hud.textContent = `frame error: ${e && e.message}`;
      if (win.__panicError) win.__panicError();
    }
  }
  function draw(t) {
    resize();
    const beats = beatsNow(t);
    const hits = audio.due(lanes);   // the hits this frame reached, logged in __qa.beatLog
    const ins = laneInputs(hits);
    const w = audio.bw && Number.isFinite(audio.bw.w) ? audio.bw.w : audio.beatWeight();   // the weight frameStart stepped
    const energy = audio.readEnergy();
    win.__qaNowBars = beats / params.bpb;
    scene.frame({ target: null, t: t / 1000, beats, bpb: params.bpb, bpm: params.bpm, controls: controls(t), now: t, ...ins, beatWeight: w, energy });
    frames++;
    if (t - lastFpsTime > 500) { fps = Math.round(frames * 1000 / (t - lastFpsTime)); frames = 0; lastFpsTime = t; }
    if (t - lastHud > 200 && params.labels && hud) {
      lastHud = t;
      const m = scene.qa.metrics, v = scene.qa.view, s = clock.playing ? '▶' : (clock.ctx ? '■' : 'tap ▶ Play');
      const bar = ((Math.floor(beats / params.bpb) % 16) + 16) % 16;
      hud.textContent = `${adapter.hudName} · bar ${bar}/16${adapter.hud(m, v)} · g ${m.beat.g.toFixed(2)} · ${params.bpm} bpm · ${s}\n` +
        `${canvas.width}×${canvas.height} (${adapter.surface} ${v.render[0]}×${v.render[1]}${v.floatTargets ? '' : ', 8-bit'}) · ${fps} fps`;
    }
  }

  return {
    resize, beatsNow, frame,
    start() { if (!stopped) rafId = win.requestAnimationFrame(frame); },
    stop() { stopped = true; if (rafId !== null && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(rafId); rafId = null; },
    get running() { return !stopped && rafId !== null; },
  };
}
