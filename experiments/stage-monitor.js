// The stage monitor (docs/CELLULAR_VIZ_BRIEF_STAGE_WINDOW.md, "The monitor"; the user, 2 Dec: "how would I see the
// window with the second scene? I have to guess?"). stage-monitor.html is a second window on the laptop's screen,
// opened by the stage (W, or its button). It shows the SAME pixels as the stage's layers, not a second copy of the
// scenes: each scene canvas is handed over by canvas.captureStream(fps) into a <video> here. The other way the brief
// names (drawImage of the scene canvas from this window) gives black for the WebGL scenes, which keep no drawing
// buffer (preserveDrawingBuffer false); measured 2 Dec, report in the PR.
//   - slot A and slot B side by side, each BEFORE its fader (B is seen at full while its level is 0); under each the
//     scene's name, the level as a bar, LIVE when the level is above 0, and COVER / BLACKOUT while the slot's black
//     cover is up (a switch, the panic blackout): the stage shows black for that layer then
//   - a small third picture: the mix as the projector has it (both pictures with the stage's applied levels and
//     blend: 'plus' adds the light, as plus-lighter on the stage; 'over' is plain opacity)
// Everything comes from window.opener.__stage (the stage's interface: { levels: { a, b }, target, blend,
// layers: { A, B } }, each layer an iframe on slot.html), read every frame, so the stage never waits for the monitor
// and a reloaded stage or a slot switch (the slot replaces its scene iframe) is picked up on the next frame.
// The monitor must not cost the stage a frame: it watches the stage's own frame interval (a rAF on the opener) and
// drops from 30 to 15 frames a second when the stage misses frames; it does not come back up by itself (reopen the
// monitor). ?fps=15|30 fixes the rate.
//   MonitorLib.findStage(win) -> win.opener.__stage | null
//   MonitorLib.slotOf(layer) -> the layer's SlotLib instance (slot.html's window.__slot) | null
//   MonitorLib.findCanvas(layer) -> the scene's canvas (#c in the slot's scene iframe) | null
//   MonitorLib.slotState(layer) -> { scene, loading, coverOn, panicMode } | null
//   MonitorLib.level(x) -> 0..1 (anything else 0); isLive(x) -> level > LIVE_MIN
//   MonitorLib.label(slot, state, x) -> { slot, name, level, pct, live, tag }
//   MonitorLib.mixOp(blend) -> the 2D composite operation for layer B ('lighter' | 'source-over')
//   MonitorLib.parseFps(search) -> 15 | 30 | null (null: automatic)
//   MonitorLib.createRate({ fixed, high, low, slowMs, window, share, run }) -> { push(intervalMs, skip) -> fps, fps,
//     reason, seen }: the rate choice from the stage's frame intervals
// Plain ASCII only (#205).
(function (root) {
  'use strict';
  const FPS_HIGH = 30, FPS_LOW = 15;
  // a frame of the stage slower than this is a missed frame (the brief's p99 bar); over WINDOW frames, a share of
  // SLOW_SHARE missed or a run of SLOW_RUN in a row drops the monitor to 15. Intervals over GAP_MS are not frames
  // (a hidden window, a debugger) and are not counted.
  const SLOW_MS = 17.5, WINDOW = 120, SLOW_SHARE = 0.02, SLOW_RUN = 3, GAP_MS = 250;
  // the eased level comes down towards 0 without reaching it: below this the layer is not on the projector
  const LIVE_MIN = 0.005;
  const LAYERS = ['A', 'B'];

  function findStage(win) {
    try { const s = win && win.opener && win.opener.__stage; return s && s.layers ? s : null; } catch (e) { return null; }
  }
  function slotOf(layer) {
    try { const s = layer && layer.contentWindow && layer.contentWindow.__slot; return s || null; } catch (e) { return null; }
  }
  function findCanvas(layer) {
    try {
      const s = slotOf(layer), f = s && s.frame, d = f && f.contentDocument;
      const c = d && d.getElementById ? d.getElementById('c') : null;
      return c && typeof c.captureStream === 'function' ? c : null;
    } catch (e) { return null; }
  }
  function slotState(layer) {
    try {
      const s = slotOf(layer), q = s && s.qa;
      return q ? { scene: q.scene || null, loading: !!q.loading, coverOn: !!q.coverOn, panicMode: q.panicMode || 'off' } : null;
    } catch (e) { return null; }
  }
  const level = x => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
  const isLive = x => level(x) > LIVE_MIN;
  function label(slot, state, x) {
    const v = level(x);
    let tag = '';
    if (state && state.panicMode === 'blackout') tag = 'BLACKOUT';
    else if (state && state.coverOn) tag = 'COVER';
    return { slot, name: state ? (state.scene || '(loading)') : '(no slot)', level: v, pct: Math.round(v * 100), live: isLive(v), tag };
  }
  const mixOp = blend => (blend === 'over' ? 'source-over' : 'lighter');
  function parseFps(search) {
    const m = /[?&]fps=(\d+)(&|#|$)/.exec(String(search || ''));
    const n = m ? parseInt(m[1], 10) : NaN;
    return n === FPS_LOW || n === FPS_HIGH ? n : null;
  }

  function createRate(o) {
    o = o || {};
    const high = o.high || FPS_HIGH, low = o.low || FPS_LOW, slowMs = o.slowMs || SLOW_MS, win = o.window || WINDOW;
    const share = o.share || SLOW_SHARE, runMax = o.run || SLOW_RUN;
    const ring = [];
    let fps = o.fixed === low || o.fixed === high ? o.fixed : high, reason = o.fixed ? 'fixed' : 'auto', run = 0, seen = 0;
    const api = {
      // one stage frame interval; skip (a slot loading its scene) clears the window: a load is not the monitor's cost
      push(iv, skip) {
        if (o.fixed || fps === low) return fps;
        if (skip || !(iv > 0) || iv > GAP_MS) { ring.length = 0; run = 0; return fps; }
        seen++;
        const slow = iv > slowMs;
        ring.push(slow); if (ring.length > win) ring.shift();
        run = slow ? run + 1 : 0;
        if (run >= runMax) { fps = low; reason = `${run} stage frames missed in a row`; }
        else if (ring.length >= win) {
          const n = ring.reduce((k, s) => k + (s ? 1 : 0), 0);
          if (n / ring.length >= share) { fps = low; reason = `${n} of ${ring.length} stage frames missed`; }
        }
        return fps;
      },
      get fps() { return fps; },
      get reason() { return reason; },
      get seen() { return seen; },
    };
    return api;
  }

  const api = { FPS_HIGH, FPS_LOW, SLOW_MS, WINDOW, SLOW_SHARE, SLOW_RUN, GAP_MS, LIVE_MIN, LAYERS,
    findStage, slotOf, findCanvas, slotState, level, isLive, label, mixOp, parseFps, createRate };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MonitorLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
