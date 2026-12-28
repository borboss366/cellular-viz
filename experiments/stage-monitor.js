// The stage monitor (docs/CELLULAR_VIZ_BRIEF_STAGE_WINDOW.md, "The monitor"; the user, 2 Dec: "how would I see the
// window with the second scene? I have to guess?"). stage-monitor.html is a second window on the laptop's screen,
// opened by the stage (W, or its button). It shows the SAME pixels as the stage's layers, not a second copy of the
// scenes. How the pixels get here (3 Dec, the fade turned sluggish with the monitor open; measured in the PR):
//   - every copy out of a 1920x1080 scene canvas into a stream or a 2D canvas (captureStream, 2D drawImage) cost the
//     GPU process's main thread about 4.5 ms; 2 layers x 30 fps more than doubled its busy time, and the stage's own
//     frames wait on that thread. A WebGL texImage2D from the scene canvas into a small WebGL canvas here is a copy on
//     the GPU and costs about nothing. So each picture is a 480x270 WebGL2 canvas (createPicture), and the mix is one
//     more, composited in WebGL from the two pictures (no 2D canvas reads a WebGL one).
//   - the scenes keep no drawing buffer (preserveDrawingBuffer false): after a frame is shown the canvas reads black
//     (2 Dec). So the copy runs in the SCENE window's own rAF, armed from this window's task between two stage frames,
//     which puts it after the scene's own rAF callback (the scene re-arms inside its callback): the scene has drawn
//     and nothing is shown yet. The chain is re-armed every REARM_MS, so the order comes back if it ever slipped.
//   - slot A and slot B side by side, each BEFORE its fader (B is seen at full while its level is 0); under each the
//     scene's name, the level as a bar, LIVE when the level is above 0, and COVER / BLACKOUT while the slot's black
//     cover is up (a switch, the panic blackout): the stage shows black for that layer then
//   - a small third picture: the mix as the projector has it (both pictures with the stage's applied levels and
//     blend: 'plus' adds the light, as plus-lighter on the stage; 'over' is plain opacity)
// The pictures go black (nothing is copied) when the monitor is hidden or minimised, so then it costs nothing.
// Everything comes from window.opener.__stage (the stage's interface: { levels: { a, b }, target, blend,
// layers: { A, B } }, each layer an iframe on slot.html), read every frame, so the stage never waits for the monitor
// and a reloaded stage or a slot switch (the slot replaces its scene iframe) is picked up on the next frame.
// The monitor must not cost the stage a frame: it watches the stage's own frame interval (a rAF on the opener) and
// drops from 30 to 15 frames a second when the stage misses frames; it does not come back up by itself (reopen the
// monitor). ?fps=15|30 fixes the rate.
//   MonitorLib.findStage(win) -> win.opener.__stage | null
//   MonitorLib.slotOf(layer) -> the layer's SlotLib instance (slot.html's window.__slot) | null
//   MonitorLib.findCanvas(layer) -> the scene's canvas (#c in the slot's scene iframe) | null
//   MonitorLib.slotState(layer) -> { scene, loading, coverOn, panicMode, set, index, n } | null
//   MonitorLib.level(x) -> 0..1 (anything else 0); isLive(x) -> level > LIVE_MIN
//   MonitorLib.label(slot, state, x) -> { slot, name, level, pct, live, tag }
//   MonitorLib.sceneControls(layer) -> the scene's mapped controls (controls brief, stage 1): the scene host writes
//     window.__controls in the scene's window at most 4 times a second (host/map.js), read here through the slot as the
//     canvas is, in the labels' 4-a-second pass, never per frame | null (a page not on the host has none)
//   MonitorLib.controlRows(snapshot) -> [{ control, name, label, pct (0-100, null: no value yet), text (a choice's value,
//     else null) }] for the rows; controls, stage 3: knob1-12 and fader2-4
//   MonitorLib.NOT_HOSTED: the line under a scene not on the scene host (its beat strength stays on knob 1)
//   MonitorLib.buttonRows(snapshot) -> [{ control, name, label, mark, on }] (controls, stage 2): a switch 'on' / 'off',
//     a choice its value, an action a blink ('*' while held and just after a press, else '')
//   MonitorLib.mixBlend(blend) -> how layer B goes onto A in the mix: 'add' (plus) | 'over'
//   MonitorLib.due(last, t, fps) -> true when a picture is due at frame time t (last: the time of the last one)
//   MonitorLib.sceneWindow(canvas) -> the window the canvas lives in (the scene's) | null
//   MonitorLib.createPicture(canvas) -> { draw(src, alpha, mode), clear() } on a WebGL2 context of the canvas, or null:
//     draw uploads src (a canvas) as a texture (a copy on the GPU) and draws it over the whole picture times alpha;
//     mode null replaces, 'add' adds the light, 'over' is plain opacity
//   MonitorLib.parseFps(search) -> 15 | 30 | null (null: automatic)
//   MonitorLib.createRate({ fixed, high, low, slowMs, window, share, run }) -> { push(intervalMs, skip) -> fps, fps,
//     reason, seen }: the rate choice from the stage's frame intervals
// Gestures (controls brief, stage 4; #514): a press on slot A's or B's picture is a gesture for the scene in that slot.
//   MonitorLib.pointOn(rect, clientX, clientY) -> { x, y } 0..1 across the picture, (0, 0) top left, clipped to it
//   MonitorLib.gestureInbox(canvas) -> the scene window's window.__gestures ({ names, name, label, event }) | null: the
//     scene host makes it only for a scene that declares GESTURES
//   MonitorLib.createDrag({ id }) -> { down(inbox, p), move(p), up(p), cancel(), active, sent }: a drag sends start,
//     moves and end to the inbox found at the press, and nothing after that inbox is gone from its window (a slot
//     switch: that host ends the stroke itself); cancel() ends it at the last point (blur, a hidden window, a lost pointer)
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
  // the scene-window chain is started again this often from the monitor's own task (see the header)
  const REARM_MS = 2000;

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
      return c && typeof c.getContext === 'function' ? c : null;
    } catch (e) { return null; }
  }
  function slotState(layer) {
    try {
      const s = slotOf(layer), q = s && s.qa;
      return q ? { scene: q.scene || null, loading: !!q.loading, coverOn: !!q.coverOn, panicMode: q.panicMode || 'off',
        set: typeof q.set === 'string' ? q.set : 'show', index: Number.isInteger(q.index) ? q.index : null, n: Number.isInteger(q.n) ? q.n : null } : null;
    } catch (e) { return null; }
  }
  function sceneControls(layer) {
    try { const s = slotOf(layer), w = s && s.frame && s.frame.contentWindow, c = w && w.__controls; return c && Array.isArray(c.controls) ? c : null; } catch (e) { return null; }
  }
  const ascii = x => String(x == null ? '' : x).replace(/[^ -~]/g, '').slice(0, 24);
  function controlRows(snap) {
    if (!snap || !Array.isArray(snap.controls)) return [];
    return snap.controls.filter(c => c && typeof c.name === 'string').map(c => ({ control: ascii(c.control), name: ascii(c.name), label: ascii(c.label),
      // a choice shows the value it chose (0.5, 1, 2 are values, not a position), a range a bar
      pct: c.kind !== 'choice' && typeof c.value === 'number' && Number.isFinite(c.value) ? Math.round(Math.max(0, Math.min(1, c.value)) * 100) : null,
      text: c.kind === 'choice' ? (c.value == null ? null : ascii(c.value)) : typeof c.value === 'string' || typeof c.value === 'boolean' ? ascii(c.value) : null }));
  }
  const NOT_HOSTED = 'not on the scene host: beat strength on knob 1, its knobs as before';
  function buttonRows(snap) {
    if (!snap || !Array.isArray(snap.buttons)) return [];
    return snap.buttons.filter(b => b && typeof b.name === 'string').map(b => ({ control: ascii(b.control), name: ascii(b.name), label: ascii(b.label), on: b.lit === true,
      mark: b.kind === 'switch' ? (b.value === true ? 'on' : 'off') : b.kind === 'choice' ? ascii(b.value) : b.lit === true ? '*' : '' }));
  }
  const level = x => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
  const isLive = x => level(x) > LIVE_MIN;
  function label(slot, state, x) {
    const v = level(x);
    let tag = '';
    if (state && state.panicMode === 'blackout') tag = 'BLACKOUT';
    else if (state && state.coverOn) tag = 'COVER';
    // sets by name (stage 3): a user's set is named with the place in it ("home 3/6: Crab Walk"; "-" while the scene on
    // stage is not in the set the user said to use now); the show set as before, the scene's name alone
    const named = state && state.set && state.set !== 'show' && state.scene ? `${state.set} ${state.index === null || state.index === undefined ? '-' : state.index + 1}/${state.n || '?'}: ` : '';
    return { slot, name: state ? (state.scene ? named + state.scene : '(loading)') : '(no slot)', level: v, pct: Math.round(v * 100), live: isLive(v), tag };
  }
  const mixBlend = blend => (blend === 'over' ? 'over' : 'add');
  const due = (last, t, fps) => t - last >= 1000 / fps - 2;   // 2 ms early: a 60 Hz frame must not round 30 down to 20
  function sceneWindow(c) {
    try { const d = c && c.ownerDocument, w = d && d.defaultView; return w && typeof w.requestAnimationFrame === 'function' ? w : null; } catch (e) { return null; }
  }
  const VS = '#version 300 es\nout vec2 uv;\nvoid main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));\n' +
    '  uv = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }';
  const FS = '#version 300 es\nprecision mediump float;\nin vec2 uv; uniform sampler2D t; uniform float a; out vec4 o;\n' +
    'void main() { o = vec4(texture(t, uv).rgb * a, a); }';
  function createPicture(cv) {
    let gl = null;
    try { gl = cv && cv.getContext ? cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true }) : null; } catch (e) { gl = null; }
    if (!gl) return null;
    const shader = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (gl.getProgramParameter && !gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    const uA = gl.getUniformLocation(prog, 'a'), tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return {
      gl,
      clear() { gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); },
      draw(src, alpha, mode) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        if (!mode) gl.disable(gl.BLEND);
        else { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, mode === 'add' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA); }
        gl.uniform1f(uA, alpha);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
    };
  }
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

  const clip01 = v => (v > 0 ? (v < 1 ? v : 1) : 0);
  function pointOn(rect, cx, cy) {
    const w = rect && rect.width > 0 ? rect.width : 1, h = rect && rect.height > 0 ? rect.height : 1;
    const x = (cx - (rect ? rect.left : 0)) / w, y = (cy - (rect ? rect.top : 0)) / h;
    return { x: Number.isFinite(x) ? clip01(x) : 0, y: Number.isFinite(y) ? clip01(y) : 0 };
  }
  function gestureInbox(c) {
    try { const w = sceneWindow(c), g = w && w.__gestures; return g && typeof g.event === 'function' ? g : null; } catch (e) { return null; }
  }
  function createDrag(o) {
    const id = (o && o.id) || 'mouse';
    let inbox = null, last = null, sent = 0;
    const send = (phase, p) => {
      if (!inbox) return false;
      let ok = false;
      try { ok = inbox.event({ phase, id, x: p.x, y: p.y }) !== false; } catch (e) { ok = false; }
      if (ok) sent++;
      else if (phase !== 'start') inbox = null;   // the scene went (or refused): its host ends the stroke, so stop here
      return ok;
    };
    return {
      down(box, p) { if (inbox) this.cancel(); inbox = box || null; last = p; if (!send('start', p)) inbox = null; return !!inbox; },
      move(p) { if (!inbox) return false; last = p; return send('move', p); },
      up(p) { if (!inbox) return false; last = p || last; const ok = send('end', last); inbox = null; return ok; },
      cancel() { if (!inbox) return false; const ok = send('end', last); inbox = null; return ok; },
      get active() { return !!inbox; },
      get sent() { return sent; },
    };
  }

  const api = { FPS_HIGH, FPS_LOW, SLOW_MS, WINDOW, SLOW_SHARE, SLOW_RUN, GAP_MS, LIVE_MIN, LAYERS, REARM_MS,
    findStage, slotOf, findCanvas, slotState, sceneControls, controlRows, buttonRows, NOT_HOSTED, level, isLive, label, mixBlend, due, sceneWindow, createPicture, parseFps, createRate,
    pointOn, gestureInbox, createDrag };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MonitorLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
