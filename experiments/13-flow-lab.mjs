// 13 · Flow Lab on the scene host (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, stage 5): scene.html?s=13-flow-lab&recipe=ink.
// The script of 13-flow-lab.html, moved and not changed, the way the December ports moved theirs (Hodge, Lenia
// Effects): the page's state lives here, its URL options are read in HOST.setup, its draw() is this scene's frame(),
// its HUD text and its __qa rows are the adapter's. The page was deleted with this port (git show f71165b:
// experiments/13-flow-lab.html has it and its header); fixtures/frozen/flow-lab.json is its record, and
// qa/runner/test/frozen-flow-lab.test.mjs holds this scene to it call for call from frame 2.
//
//   reference  GPU stable fluids (Stam 1999, GPU Gems chapter 38) and curl noise (Bridson 2007), six recipes: vortex
//              (a Karman street locked to the beat by the Strouhal number), kh, plume, ink, rocks, curl
//
// The parts, each its own file: the recipes (13-flow-lab-recipes.mjs), the shaders (13-flow-lab-shaders.mjs), the
// solver (13-flow-lab-engine.mjs), what a beat does (13-flow-lab-music.mjs), the set scene's helpers and the GL tracker
// (13-flow-lab-set.mjs).
//
// What moved where (the user's rulings, 22 Dec):
//   - the recipe is ?recipe=<name> (vortex, kh, ink, plume, rocks, curl; default vortex), the host's detail choice; the
//     old ?preset=<name> is read the same when ?recipe is not given (OLD_OPTIONS, also for set files: experiments/set.js
//     and experiments/sets.mjs through the catalogue). ?recipe takes a name only: the old JSON recipe is gone.
//   - Play, Mute, Fullscreen and BPM are the host's. Morph -> next (Z) and 🎲 Randomise (X) are the host's two trigger
//     buttons. The recipe buttons, the sliders, Save, the saved looks and Copy setup are gone as UI: every slider's value
//     is still an address option (?curl=, ?dissipation=, ?viscosity=, ?pressureIters=, ?splatRadius=, ?wind=,
//     ?noiseScale=, ?morphBars= ...), and the knobs (?curlKnob, ?fadeKnob, ?windKnob) work as before. Drag to stir is
//     the gesture 'stir' since stage 7 (#526, 13-flow-lab-stir.mjs): GESTURES and gesture(name, ev), through the host's
//     inbox (host/gestures.js) from the monitor's mouse; the page's own pointer listener on the stage feeds the same
//     inbox (window.__gestures), so a drag on the page and one in the monitor are one path. ?stirDemo=1: a scripted
//     stroke through that inbox, for the box's runs (qa/experiments/702.json); the clips drive the monitor's drag code
//     instead (tools/flow-lab-stir-clips.mjs).
//   - The controls (stage 6, the user's rulings of 22 Dec): CONTROLS below, what each does per recipe in
//     13-flow-lab-controls.mjs. A range's value comes from clock.knob(n), n its ?<name>Knob: under the set's ?map the
//     host's held value at the range's place (host/values.js, beat = 1, up to 12), on an old line (no ?map: curlKnob,
//     fadeKnob, windKnob) the controller's knob through the page's own pick-up. Untouched, a value is null and nothing
//     changes; its middle is the recipe's own value. Buttons 1-3 press triggers 3-5 (splat, clear, palette), button 4
//     Z's morph; the recipe is also a declared choice (HOST.set morphs to it). ?qaControls=name:v,... and
//     __qa.flow.fakeControl(name, v) are QA's stand-ins for held values.
//
// QA (check-13.mjs reads these): __qa keeps the page's rows (divergenceRMS, dyeMass, probe, strouhal, sheddingHz,
// calibrate, sourcesOff, massLog, wake, events, beat, knobs (the controls' values), perf, noDrop, gl, dispose, qaLog ...). What check-13 hooked
// as the page's globals is __qa.flow: F, readTarget, obsU, obsN, st, settings, and aroundProject, a step-time observer
// of the pressure projection (null: the projection runs as it is; a function (iters, walls, openRight, run): it runs
// the projection by calling run()). morphTo(name) is the morph to a named recipe (what the page's applyPreset(R, true)
// did); morphNext() and randomise() are the two triggers.
import * as SET from './13-flow-lab-set.mjs';
import * as RECIPES from './13-flow-lab-recipes.mjs';
import * as ENGINE from './13-flow-lab-engine.mjs';
import * as MUSIC from './13-flow-lab-music.mjs';
import * as CTL from './13-flow-lab-controls.mjs';
import * as STIR from './13-flow-lab-stir.mjs';
import { createBody } from './13-flow-lab-body.mjs';

const { BASE, PRESETS, RANGES, RAND, clone, toHex } = RECIPES;
// the recipe's choices: the three show-set recipes first (the brief), then the others as the engine has them
export const RECIPE_NAMES = ['vortex', 'kh', 'ink', 'plume', 'rocks', 'curl'];
// the page's old option names, read under their new names (the host's map of old options)
export const OLD_OPTIONS = { preset: 'recipe' };
// the knobs an address with no ?map and no *Knob option puts swirl and fade on (the page's KNOB_DEFAULTS: curlKnob 2,
// fadeKnob 3; windKnob had no meaning for vortex and kh, so it has no default: an old vortex line lights no knob 4)
const KNOB_DEFAULTS = { curl: 2, fade: 3 };
const BEAT_LANES = ['kick', 'snare', 'hat'];   // every hit reaches onHit and the event log; kick and hat also drive the display pass
const ST = MUSIC.ST;   // Strouhal number of a cylinder wake (≈ 0.2 for Re ~ 300 … 2·10⁵)

export function createScene() {
  // ---------- the page's state (its globals) ----------
  const events = [];   // (errors: the host's, __qa.errors)
  // Strouhal lock by similarity: the vortex recipe always runs the same flow (inflow Uref cells per
  // sim-second), and the sim clock runs at (BPM/120)/fNat sim-seconds per real second, so its natural
  // shedding fNat (per sim-second) lands at BPM/120 Hz and St stays the same at every tempo. Its steps
  // are sized to the frame (stepPlan, #523), about 0.6 to 1.2 x dtSim from 90 to 174 BPM. fNat is calibrated with __qa.calibrate() (?probe=1&lock=0). lock: wake forcing
  // as a fraction of U (undefined = the recipe's, 0 = off, to see the natural shedding).
  const settings = { bpm: 120, bpb: 4, muted: false, res: 256, morphBars: 8, probe: false, conserve: true,
                     Uref: 219, fNat: 1.2081, dtSim: 1 / 60, maxSteps: 2, omega: 1.85, lock: undefined, adaptive: true,
                     kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' };
  let SS = null, QL = null, now0 = () => 0;
  let gl = null, glT = null, fluid = null, P = null, pass = null, target = null, F = null, timerExt = null, PERF = null, gpuTimer = null;
  let width = 1, height = 1, metronome = null, audio = null, clockStart = 0;
  let aroundProject = null;
  const st = { cur: clone(PRESETS.vortex), next: null, morphStart: 0, saved: [], simTime: 0, kickPulse: 0, curlBurst: 0, speedPulse: 0,
               C: CTL.NONE, palShift: 0, clear: 0, splatQ: 0, splats: 0,
               wake: [], massRef: null, massLog: [], sourcesOn: true, lastMass: 0, steps: 0, idleBeat: -1, nudgeWake: true, tuneFrames: 0, iters: 40 };
  let frames = 0, fps = 0, lastFpsTime = 0, lastHud = 0, lastNow = 0, curBars = 0, lastMassCheck = 0, hudText = 'loading…';
  let disposed = false, win = null;
  let body = null, stirIn = STIR.createStir(), demo = null;   // the stir gesture's strokes; ?stirDemo=1's stroke now ({ id, x, y })
  const listening = new AbortController();
  // errors are loud: the panic path (calm, with the page's reason) and a throw the host's error path takes (__qa.errors,
  // the HUD), not a black frame
  function fail(msg) { if (win && win.__panic) win.__panic.calm(msg.split('\n')[0]); throw new Error(msg); }

  // ---------- the URL options (the page's tail, :576-581), read by HOST.setup before init ----------
  function configure(q, now, w) {
    now0 = now; win = w;
    lastFpsTime = now();
    // the controls (stage 6): each range's *Knob number, as host/map.js writes it under ?map (its place among the ranges,
    // beat = 1) or as an old line gives it (the controller's knob, 1-8); ?qaControls= QA's stand-in values
    const knobOf = name => { const raw = q(name + 'Knob'), n = raw === null ? KNOB_DEFAULTS[name] : parseInt(raw, 10); return Number.isInteger(n) && n >= 1 && n <= 12 ? n : null; };
    SS = { beatKnob: (() => { const n = parseInt(q('beatKnob'), 10); return n >= 1 && n <= 12 ? n : 1; })(),
      beatGain: qNum(q, 'beatGain', 0, SET.BEAT.G_MAX), knobs: Object.fromEntries(CTL.RANGE_NAMES.filter(n => n !== 'beat').map(n => [n, knobOf(n)])), picks: SET.pickupCreate(),
      fakeG: null, fakeKnobs: CTL.parseQaControls(q('qaControls')), eKick: SET.onsetCreate(), eSnare: SET.onsetCreate(), fromEnergy: 0, beat: null, knobState: [], values: {} };
    QL = { every: SET.qaLogEvery(q('qaLog')), t0: null, last: 0, frames: 0, steps: 0, dropped: 0, log: [], frame: null, dye: null };
    const pick = q('recipe') !== null ? q('recipe') : q('preset');
    if (pick && PRESETS[pick]) st.cur = clone(PRESETS[pick]);
    for (const k of Object.keys(BASE)) { const v = parseFloat(q(k)); if (Number.isFinite(v)) st.cur.params[k] = v; }
    for (const k of ['bpm', 'res', 'morphBars', 'Uref', 'fNat', 'dtSim', 'maxSteps', 'omega', 'lock']) { const v = parseFloat(q(k)); if (Number.isFinite(v)) settings[k] = v; }
    settings.stirDemo = q('stirDemo') === '1';
    // the beat's own blobs, 0..1 of their strength: weak while a dancer stirs (?skeleton=), so the trails are the dancer's
    const blobs = qNum(q, 'blobs', 0, 1); if (blobs !== null) st.blobs = blobs; else if (q('skeleton') && q('skeleton') !== '0') st.blobs = 0.15;
    settings.probe = q('probe') === '1'; settings.conserve = q('conserve') !== '0'; settings.muted = q('muted') === '1'; settings.adaptive = q('adaptive') !== '0';
  }
  const qNum = (q, k, lo, hi) => { const v = parseFloat(q(k)); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null; };

  // ---------- the fluid, the timer: the page's set-up order ----------
  function init(g, o) {
    gl = g; width = o.width; height = o.height;
    glT = SET.trackGL(gl);   // every GL object the page makes, for dispose()
    // the fluid (13-flow-lab-engine.mjs): the programs, the targets, the step, the projection, the read-backs
    fluid = ENGINE.createFluid(gl, { fail });
    ({ P, pass, target } = fluid);
    F = fluid.F;
    // Solver budget (#366 hand-over, the user's (a): under the box's gate, GPU p95 ≤ 7 ms and p99 ≤ 9 ms at 1440p,
    // as a scene that shares a frame). With a GPU timer the iteration count rises while a frame's GPU time stays under
    // 5 ms and falls back above 6.5 ms, between 16 and 32 (13-flow-lab-set.mjs GPU_BAND, the numbers and why), and
    // never over the slider. Without a timer it stays at min(slider, 40); ?adaptive=0 uses exactly the slider.
    // The timer spans the whole of draw(): every sim step, the hits' splats, the mass fix and the display pass. Each
    // result also goes into __qa.perf (the box's GPU gate reads it). begin() skips a frame only while 7 queries wait.
    timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    PERF = SET.perfLog('13-flow-lab', 'timer-elapsed (page)');
    gpuTimer = { q: [], active: null, ms: null,
      begin() { if (!timerExt) return; this.poll(); if (this.active || this.q.length > 6) return; this.active = gl.createQuery(); gl.beginQuery(timerExt.TIME_ELAPSED_EXT, this.active); },
      end() { if (!this.active) return; gl.endQuery(timerExt.TIME_ELAPSED_EXT); this.q.push(this.active); this.active = null; },
      abort() { if (!this.active) return; try { gl.endQuery(timerExt.TIME_ELAPSED_EXT); gl.deleteQuery(this.active); } catch (e) {} this.active = null; },   // a frame that threw: not a time
      poll() {
        while (this.q.length) {
          const q = this.q[0];
          if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
          const bad = gl.getParameter(timerExt.GPU_DISJOINT_EXT), ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
          gl.deleteQuery(q); this.q.shift();
          if (!bad) { this.ms = this.ms == null ? ms : 0.9 * this.ms + 0.1 * ms; PERF.push(ms); }
        }
      },
    };
  }
  function resize(w, h) { width = w; height = h; }
  function allocate() { if (fluid.allocate(width, height, settings.res)) st.massRef = null; }
  function splat(field, x, y, value, radius) { fluid.splat(field, x, y, value, radius); }

  function effective(bars) { return RECIPES.effective(st, settings, bars); }   // the blended recipe for this frame
  // the shedding rate f = St·U/d with f = BPM/120, by Strouhal similarity (13-flow-lab-music.mjs)
  function strouhal() { return MUSIC.strouhal(st.cur, F.simH, settings); }
  // (wind on a Strouhal inflow: the flow k times as strong runs its sim clock 1/k as fast, so it still sheds on the beat)
  const simRate = () => SET.simRate(settings.bpm, settings.fNat, st.C.kU, st.cur.forces.some(f => f.U === 'strouhal'));

  function itersNow(params) {
    const cap = Math.max(4, Math.round(params.pressureIters));
    if (!settings.adaptive) return cap;          // ?adaptive=0: exactly the slider (for QA convergence runs)
    if (!timerExt) return Math.min(cap, 40);
    st.itersA = Math.min(cap, SET.GPU_BAND.CEIL, st.itersA || 40);
    return st.itersA;
  }
  function tuneIters() {   // once every 30 frames
    if (!timerExt || gpuTimer.ms == null || !settings.adaptive) return;
    st.itersA = SET.tuneStep(Math.min(SET.GPU_BAND.CEIL, st.itersA || 40), gpuTimer.ms);
  }

  // ---------- one simulation step ----------
  function step(dt, eff, L) {
    const { params } = eff;
    // the recipe's layers and the beat's pulses → the engine's numbers (13-flow-lab-music.mjs)
    const { inp, walls, openRight, curlEng } = MUSIC.stepInput(eff, st, { settings, F, dt, bars: curBars, strouhal });
    st.iters = ENGINE.isPureCurl(curlEng) ? 0 : itersNow(params);
    inp.iters = st.iters;
    // the engine: mask, sources, heat, forces → advect velocity → vorticity confinement → diffusion → projection → dye
    // and temperature; the projection through project(), where check-13's observer (__qa.flow.aroundProject) sits
    fluid.step(inp, (i, w, o) => project(i, w, o));
    st.walls = walls; st.openRight = openRight;
    st.simTime += dt; st.steps++;
  }
  function project(iters, walls, openRight) {
    const run = () => fluid.project(iters, walls, openRight, settings.omega);
    if (aroundProject) aroundProject(iters, walls, openRight, run); else run();
  }

  // ---------- music → flow ----------
  // what a hit does per recipe (13-flow-lab-music.mjs); rnd: the hit's own seeded stream (SET.rngAt)
  function onHit(h, eff, amp = 1, rnd = SET.rngAt(eff.params.seed, h.lane, Math.round(st.beats * 4))) { MUSIC.onHit(h, eff, amp, rnd, st, fluid); }

  // ---------- QA read-backs ----------
  function readTarget(t) { return fluid.readTarget(t); }
  // the display pass: onto the canvas (dst null), or into a target (the long-run log's small copy of the frame)
  function drawDisplay(dst, eff, uKick, uHat) {
    pass(P.display, dst, (u, tex) => { tex('uDye', F.dye.a); gl.uniform1f(u.uKick, uKick); gl.uniform1f(u.uHat, uHat);
      gl.uniform1f(u.uExposure, eff.params.exposure || 0); gl.uniform1f(u.uTone, eff.params.tone || 0); });
  }
  // the long-run log (?qaLog=N, 13-flow-lab-set.mjs QALOG): every N s of real time, the frame (the display pass again
  // into a small RGBA8 target, read back), the dye (a small float copy) and the velocity (the sim grid), into __qa.qaLog.
  // Nothing of it exists without ?qaLog: no target, no read, no draw.
  function qaLogFrame(now, eff, uKick, uHat) {
    QL.frames++;
    if (QL.t0 === null) { QL.t0 = QL.last = now; QL.steps = st.steps; return; }
    if (now - QL.last < QL.every * 1000) return;
    const W = SET.QALOG.W, H = SET.QALOG.H, span = (now - QL.last) / 1000;
    if (!QL.frame) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) fail(`Framebuffer incomplete (qaLog ${W}×${H})`);
      QL.frame = { t, fbo, w: W, h: H }; QL.dye = target(W, H); QL.px = new Uint8Array(W * H * 4);
    }
    drawDisplay(QL.frame, eff, uKick, uHat);
    gl.bindFramebuffer(gl.FRAMEBUFFER, QL.frame.fbo);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, QL.px);
    pass(P.clear, QL.dye, (u, tex) => { tex('uSrc', F.dye.a); gl.uniform1f(u.uK, 1); });
    const ob = st.cur.obstacles[0], d = ob ? 2 * ob.r * F.simH / F.simW : 0;   // a diameter in uv x
    const box = ob ? [ob.x + 2 * d, ob.x + 8 * d, ob.y - 3 * ob.r, ob.y + 3 * ob.r] : null;   // the wake, 2-8 diameters behind
    const e = { t: +((now - QL.t0) / 1000).toFixed(1), simT: +st.simTime.toFixed(2), stepsPerS: +((st.steps - QL.steps) / span).toFixed(1),
      fps: +(QL.frames / span).toFixed(1), iters: st.iters, gpuMs: gpuTimer.ms == null ? null : +gpuTimer.ms.toFixed(2),
      droppedS: +((st.dropped || 0) - QL.dropped).toFixed(2), preset: st.cur.name };
    for (const [k, v] of Object.entries({ ...SET.frameStats(QL.px), ...SET.dyeStats(readTarget(QL.dye)), ...SET.velStats(readTarget(F.vel.a), F.simW, F.simH, box) }))
      e[k] = v === null ? null : +v.toFixed(4);
    QL.log.push(e); if (QL.log.length > SET.QALOG.MAX) QL.log.shift();
    QL.last = now; QL.frames = 0; QL.steps = st.steps; QL.dropped = st.dropped || 0;
  }
  function divergenceRMS() { return fluid.divergenceRMS(st.walls, st.iters); }
  function dyeMass() { return fluid.dyeMass(); }
  function probe(x, y) { return fluid.probe(x, y); }
  function sheddingHz(clock = 't') {   // zero crossings of the wake's sideways velocity over the last 10 s (real time; 'ts' = sim time)
    const tEnd = st.wake.length ? st.wake[st.wake.length - 1].t : 0, w = st.wake.filter(p => p.t > tEnd - 10);
    if (w.length < 20) return null;
    const mean = w.reduce((s, p) => s + p.v, 0) / w.length;
    let ups = []; for (let i = 1; i < w.length; i++) if (w[i - 1].v < mean && w[i].v >= mean) ups.push(w[i][clock]);
    return ups.length > 2 ? (ups.length - 1) / (ups[ups.length - 1] - ups[0]) : null;
  }

  // ---------- the page's buttons that stayed: morph, 🎲 (the host's triggers), and its recipe hooks ----------
  function applyPreset(R, morph) {
    if (morph) { st.next = clone(R); st.morphStart = curBars; }
    else { st.cur = clone(R); st.next = null; st.wake = []; st.massRef = null; st.nudgeWake = true; }
  }
  function randomise() {   // 🎲 within safe ranges; keeps the recipe's forces, jitters its rocks (a trigger only)
    const R = clone(st.next || st.cur), r = (a, b) => a + (b - a) * Math.random();
    for (const [k, [a, b]] of Object.entries(RAND)) R.params[k] = +r(a, b).toFixed(2);
    R.params.seed = Math.floor(r(1, 999));
    R.palette = R.palette.map(() => { const h = Math.random(), s = 0.6 + 0.4 * Math.random(); return toHex([0, 1, 2].map(k => { const x = Math.abs(((h * 6 + [0, 4, 2][k]) % 6) - 3) - 1; return 1 - s + s * Math.max(0, Math.min(1, x)); })); });
    R.obstacles = R.obstacles.map(o => ({ ...o, x: +(o.x + r(-0.05, 0.05)).toFixed(3), y: +(o.y + r(-0.08, 0.08)).toFixed(3), r: +(o.r * r(0.7, 1.3)).toFixed(3), rot: +((o.rot || 0) + r(0, 6.28)).toFixed(2) }));
    R.name = `${(st.cur.name || 'flow').replace(/ 🎲.*/, '')} 🎲${R.params.seed}`;
    applyPreset(R, true);
  }
  function morphNext() {
    const keys = Object.keys(PRESETS), i = keys.indexOf(st.cur.name);
    applyPreset(PRESETS[keys[(i + 1 + keys.length) % keys.length]], true);
  }
  // this frame's blend with the controls' values on it (the last frame's values)
  function controlled(eff) { const A = CTL.apply(eff, st.cur, SS.values, st.palShift); eff.params = A.params; eff.palette = A.palette; eff.C = A.C; return eff; }
  // the controls' values: each range from its knob (the host's held value under ?map, else the controller's through the
  // pick-up), QA's stand-in first
  function readControls() {
    const out = {}, state = [];
    for (const [name, n] of Object.entries(SS.knobs)) {
      const v = CTL.readValue(metronome, n, SS.picks, SET.pickup, SS.fakeKnobs[name]);
      out[name] = v; state.push({ name, knob: n, value: v, live: v !== null });
    }
    SS.values = out; SS.knobState = state;
    return out;
  }
  // splat (button 1): one big splat now, at a seeded place; push by energy, radius by size, colour from the palette
  function buttonSplat(eff) {
    const rnd = SET.rngAt(eff.params.seed, 'button', ++st.splats), rr = eff.params.splatRadius * 0.002, E = st.C.E;
    const x = 0.15 + 0.7 * rnd(), y = 0.15 + 0.7 * rnd(), a = 2 * Math.PI * rnd(), sp = 900 * E;
    splat(F.vel, x, y, [Math.cos(a) * sp, Math.sin(a) * sp, 0], rr * 2);
    const c = eff.palette[Math.floor(rnd() * eff.palette.length)];
    splat(F.dye, x, y, c.map(v => v * 2.2), rr * 2.5);
  }
  // the stir gesture (stage 7, 13-flow-lab-stir.mjs): the strokes' drops and pushes, once a frame before the steps. A
  // push is the page's old drag move (velocity along it, dye laid on it, the same sizes); a start drops dye there.
  // The dye's colour turns through the palette by the frame's time (the page's 700 ms), not the wall clock.
  function stirOps(eff, now) {
    const ops = stirIn.take();
    if (!ops.length) return;
    const c = eff.palette[Math.floor(now / 700) % eff.palette.length], r = eff.params.splatRadius;
    for (const o of ops) {
      const x = o.x, y = 1 - o.y;
      if (o.kind === 'drop') { splat(F.dye, x, y, c.map(v => v * STIR_DROP.GAIN), r * STIR_DROP.R); continue; }
      splat(F.vel, x, y, [o.dx * F.simW * 40, -o.dy * F.simH * 40, 0], r * 0.001);
      splat(F.dye, x, y, c.map(v => v * 0.8), r * 0.0012);
    }
  }
  // after dispose only an end is taken: on pagehide Flow Lab's own listener (HOST.setup) disposes before the host's
  // releaseAll() sends the held strokes' ends; the end is counted and nothing is drawn (no frame comes)
  function gesture(name, ev) {
    if (name !== 'stir' || !ev) return false;
    if (!disposed) return stirIn.event(ev);
    if (ev.phase !== 'end') return false;
    const ok = stirIn.event(ev); stirIn.settle(); return ok;
  }
  // the dancers' shape, from the host just before a frame (?skeleton=); the smoke is made when the first one comes
  function silhouette(shape) { if (disposed || !fluid) return; body = body || createBody(gl, fluid); body.set(shape, now0()); }
  // ?stirDemo=1: one stroke on the beats (STIR.demoPoint), sent through the host's inbox like the monitor's mouse
  function demoStir(bars) {
    const inbox = win && win.__gestures;
    if (!settings.stirDemo || !inbox || typeof inbox.event !== 'function') return;
    const p = STIR.demoPoint(bars);
    if (demo && (!p || p.id !== demo.id)) { inbox.event({ phase: 'end', id: demo.id, x: demo.x, y: demo.y }); demo = null; }
    if (p) { inbox.event({ phase: demo ? 'move' : 'start', id: p.id, x: p.x, y: p.y }); demo = p; }
  }
  // drag to stir on the page: its own pointer listener on the stage, into the host's inbox (the same path as the
  // monitor's mouse: one move a frame, every start its end). Coordinates 0..1 across #wrap, (0, 0) top left
  function stir(wrap) {
    if (!wrap || typeof wrap.addEventListener !== 'function') return;
    if (wrap.style) wrap.style.touchAction = 'none';
    const listen = (ev, f) => wrap.addEventListener(ev, f, { signal: listening.signal });
    // the point under the pointer, 0..1 across #wrap; null when the event carries none
    const pointOf = e => { const w = wrap.clientWidth, h = wrap.clientHeight, x = e.offsetX / w, y = e.offsetY / h; return w > 0 && h > 0 && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null; };
    let held = null, last = null;   // the held pointer, and its stroke's last point sent
    const send = (phase, e, p) => {
      const inbox = win && win.__gestures;
      if (!inbox || typeof inbox.event !== 'function' || !p) return false;
      return inbox.event({ phase, id: `page${e.pointerId === undefined ? '' : e.pointerId}`, x: p.x, y: p.y });
    };
    // one pointer at a time, the primary button only (as stage-monitor.html): a second pointer while one is held is
    // ignored, so the held one's up still ends its stroke
    listen('pointerdown', e => {
      if (held !== null || (e.button !== undefined && e.button !== 0)) return;
      const p = pointOf(e);
      if (send('start', e, p)) { held = e.pointerId; last = p; try { if (wrap.setPointerCapture) wrap.setPointerCapture(e.pointerId); } catch (x) { /* capture refused: the drag still ends on up */ } }
    });
    listen('pointermove', e => { if (held === null || e.pointerId !== held) return; const p = pointOf(e); if (p && send('move', e, p)) last = p; });
    // up ends where the pointer is (or where it last was, if the event has no point); a cancel or a lost capture can carry
    // zeros or no numbers, so it ends at the last point sent (as stage-monitor.js cancel())
    const end = (e, p) => { if (held === null || e.pointerId !== held) return; send('end', e, p || last); held = null; last = null; };
    listen('pointerup', e => end(e, pointOf(e)));
    for (const k of ['pointercancel', 'lostpointercapture']) listen(k, e => end(e, null));
  }

  // ---------- the frame (the page's draw) ----------
  function logEvent(e, now) {
    e.tHeard = e.tBeat + metronome.latency();
    e.perfHeard = now0() + (e.tHeard - metronome.ctx.currentTime) * 1000;
    e.perfDrawn = now;
    events.push(e); if (events.length > 256) events.shift();
  }
  let qaOut = null;   // window.__qa: this frame's fields are written onto it, as the page did
  function frame(input) {
    if (disposed) return;
    metronome = input.clock; audio = input.audio; clockStart = input.clockStart;
    try { draw(input.now); } catch (e) { gpuTimer.abort(); hudText = `frame error: ${e && e.message}`; throw e; }
  }
  function draw(now) {
    gpuTimer.begin();   // the whole frame: the targets, the hits' splats, the steps, the display (gpuTimer.end() below)
    allocate();
    const timed = lastNow > 0, dt = Math.min(1 / 30, Math.max(1 / 240, (now - (lastNow || now - 16)) / 1000)); lastNow = now;
    const L = Object.assign(metronome.read(), audio.read());   // bars and bpm from the clock, kick/snare/hat from audio-in
    // (audio.due(lanes): the host's loop calls it each frame, before this, and logs the hits in __qa.beatLog)
    const beats = Math.max(0, metronome.playing && L.beats >= 0 ? L.beats : (now - clockStart) / 1000 * settings.bpm / 60);
    curBars = beats / settings.bpb; st.beats = beats;
    demoStir(curBars);
    const eff = effective(curBars);
    // the controls (stage 6, 13-flow-lab-controls.mjs) onto this frame's params and palette (copies), and the music's
    // factors; untouched, every value is null and nothing changes. Then the gain's terms (energy on the pushes), the
    // beat weight
    readControls(); controlled(eff);
    st.C = st.clear > CTL.CLEAR.OFF ? { ...eff.C, clear: CTL.CLEAR.DISS * st.clear } : eff.C;
    const g = SS.fakeG !== null ? SS.fakeG : SET.beatGainOf(metronome, SS.beatKnob, SS.beatGain);
    st.T = SET.beatTerms(g);
    if (st.C.E !== 1) for (const k of ['pulse', 'nudge', 'curl', 'splat', 'speed']) st.T[k] *= st.C.E;   // energy: the hits' pushes, not the display
    const w = SET.weightOf(Number.isFinite(L.beatWeight) ? L.beatWeight : audio.beatWeight(), metronome.playing, audio.bw ? audio.bw.forced : null);
    const energy = L.energy || audio.energy || { kick: 0, bands: {} };
    if (metronome.playing) {   // hits, on the frame they are heard (at the beat weight's share)
      const heard = metronome.ctx.currentTime - metronome.latency(), bps = settings.bpm / 60;
      for (const h of metronome.hits) {
        if (h.logged || h.time > heard) continue;
        h.logged = true; onHit(h, eff, w, SET.rngAt(eff.params.seed, h.lane, Math.round((L.beats - (heard - h.time) * bps) * 4)));
        logEvent({ type: h.lane, vel: h.vel, tBeat: h.time, act: h.lane === 'kick' ? st.cur.music.kick : st.cur.music.snare }, now);
      }
    } else {                   // no audio yet: the same pattern on the page clock, so it is alive before Play
      const b = Math.floor(beats);
      if (b !== st.idleBeat) {
        st.idleBeat = b;
        if (settings.kick[(b * 4) % 16] === 'x') onHit({ lane: 'kick', vel: b % settings.bpb === 0 ? 1 : 0.7 }, eff, w, SET.rngAt(eff.params.seed, 'kick', b * 4));
        if (settings.snare[(b * 4) % 16] === 'x') onHit({ lane: 'snare', vel: 0.7 }, eff, w, SET.rngAt(eff.params.seed, 'snare', b * 4));
      }
    }
    // no-beat mode: the music's own onsets act at 1 - w (nothing while the clock is trusted)
    const tS = now / 1000, eb = energy.bands || {};
    if (SET.onset(SS.eKick, energy.kick, tS) && 1 - w > 0.02) { SS.fromEnergy++; onHit({ lane: 'kick', vel: 0.7 }, eff, 1 - w, SET.rngAt(eff.params.seed, 'ekick', Math.round(beats * 4))); }
    if (SET.onset(SS.eSnare, eb.mid, tS) && 1 - w > 0.02) { SS.fromEnergy++; onHit({ lane: 'snare', vel: 0.7 }, eff, 1 - w, SET.rngAt(eff.params.seed, 'esnare', Math.round(beats * 4))); }
    // uHat: the display sets it and no longer draws it (25 Dec); __qa.beat reports it
    const uKick = st.T.kick * SET.envMix(w, L.kick, energy.kick), uHat = st.T.hat * SET.envMix(w, L.hat, eb.air);
    SS.beat = { g: st.T.g, w, kick: uKick, hat: uHat, kickPulse: st.kickPulse, curlBurst: st.curlBurst, terms: { ...st.T }, fromEnergy: SS.fromEnergy };
    if (st.nudgeWake) {   // break the symmetry once so the street starts shedding
      st.nudgeWake = false;
      for (const ob of st.cur.obstacles) splat(F.vel, ob.x + 1.5 * ob.r * F.simH / F.simW, ob.y + 0.3 * ob.r, [0, 60, 0], ob.r * ob.r * 0.5);
    }
    for (; st.splatQ > 0; st.splatQ--) buttonSplat(eff);   // the splat button's presses since the last frame
    if (body) body.draw(dt, now, eff.palette);   // the dancer's shape (?skeleton=), under the strokes
    stirOps(eff, now);   // the stir gesture's drops and pushes since the last frame
    // the sim clock runs at simRate(): this frame owes it dt x simRate(), paid in steps sized to the frame
    // (13-flow-lab-set.mjs stepPlan; whole fixed steps froze or doubled frames away from 120 BPM, #523): one step a
    // frame at 60 Hz, dtSim exactly at 120 BPM. At most maxSteps a frame, the rest dropped rather than caught up later
    // (QA box: catching up at 1/120 s steps spiralled kh down to 7.5 fps). Speed: each step is P times as long, up to
    // 2 x dtSim; a little more is carried, more than that takes a second step. The first frame has no time of its own
    // (its dt is a guess of 16 ms) and owes nothing: no step, as the fixed steps took none there.
    const plan = SET.stepPlan(st.simAcc || 0, timed ? dt * simRate() : 0, settings.dtSim, st.C.P, settings.maxSteps, dt >= SET.STEPS.FULL_DT);
    for (let i = 0; i < plan.n; i++) step(plan.h * st.C.P, eff, L);
    st.simAcc = plan.acc;
    if (plan.dropped > 0) st.dropped = (st.dropped || 0) + plan.dropped;
    st.stepsLast = plan.n;
    MUSIC.decay(st, dt);
    if (st.clear > 0) { st.clear *= Math.exp(-dt / CTL.CLEAR.TAU); if (st.clear <= CTL.CLEAR.OFF) st.clear = 0; }

    if (settings.probe && st.cur.forces.some(f => f.U === 'strouhal')) {   // wake probe: 3 diameters behind the cylinder
      const c = st.cur.obstacles[0], d = 2 * c.r * F.simH / F.simW;
      st.wake.push({ t: +(now / 1000).toFixed(4), ts: +st.simTime.toFixed(4), v: probe(c.x + 3 * d, c.y).v }); if (st.wake.length > 4096) st.wake.shift();
    }
    if (now - lastMassCheck > 1000) {   // dye mass: drift log, and the optional conservation fix
      lastMassCheck = now;
      if (!st.sourcesOn && eff.params.dissipation === 0) {
        const m = dyeMass();
        if (st.massRef === null) st.massRef = m;
        st.massLog.push({ t: +st.simTime.toFixed(2), mass: m, drift: (m - st.massRef) / st.massRef }); if (st.massLog.length > 120) st.massLog.shift();
        if (settings.conserve && m > 0) pass(P.clear, F.dye.b, (u, tex) => { tex('uSrc', F.dye.a); gl.uniform1f(u.uK, st.massRef / m); }), F.dye.swap();
      }
    }

    drawDisplay(null, eff, uKick, uHat);
    if (body) body.light(now, eff.palette, uKick);
    gpuTimer.end();
    if (QL.every) qaLogFrame(now, eff, uKick, uHat);   // QA only (?qaLog=N), after the timed span
    if (++st.tuneFrames >= 30) { st.tuneFrames = 0; tuneIters(); }

    const S = strouhal();
    if (qaOut) Object.assign(qaOut, { preset: st.cur.name, morphing: st.next ? st.next.name : null, m: eff.m, simTime: st.simTime, steps: st.steps,
      grid: [F.simW, F.simH], dye: [F.dyeW, F.dyeH], strouhal: S, params: eff.params, recipe: st.next || st.cur,
      iters: st.iters, gpuMs: gpuTimer.ms, timer: !!timerExt, stepsLast: st.stepsLast, droppedSimTime: st.dropped || 0 });
    frames++;
    if (now - lastFpsTime > 500) { fps = Math.round(frames * 1000 / (now - lastFpsTime)); frames = 0; lastFpsTime = now; }
    if (now - lastHud > 200) {
      lastHud = now;
      const state = metronome.playing ? '▶' : (metronome.ctx ? '■' : 'tap ▶ Play');
      const extra = st.cur.forces.some(f => f.U === 'strouhal') ? ` · St ${S.St.toFixed(3)} · U ${S.Ureal.toFixed(0)} cells/s · f ${S.f.toFixed(2)} Hz` : '';
      hudText = `Flow Lab · ${st.cur.name}${st.next ? ` → ${st.next.name} ${(eff.m * 100).toFixed(0)}%` : ''} · ${settings.bpm} bpm · ${state}${extra}\n` +
        `grid ${F.simW}×${F.simH} · dye ${F.dyeW}×${F.dyeH} · ${width}×${height} · ${fps} fps · ${st.iters} SOR iters${gpuTimer.ms != null ? ` · GPU ${gpuTimer.ms.toFixed(1)} ms` : ''}`;
    }
  }

  // a slot throws the scene away many times a night: stop the clock and audio-in, remove the listeners, and free every
  // GL object still alive (textures, framebuffers, programs, shaders, the vertex array, timer queries). Once; on pagehide
  // (the slot removes the frame), __qa.dispose() or the host's dispose.
  function dispose() {
    if (disposed) return glT ? glT.counts() : null;
    disposed = true;
    listening.abort();
    // nothing owed is drawn into a freed fluid; a held stroke stays held until the host's end (host.dispose sends it
    // before this, pagehide after: gesture() above)
    stirIn.settle(); demo = null;
    try { if (metronome && metronome.playing) metronome.stop(); } catch (e) {}
    try { if (audio) audio.stop(); } catch (e) {}
    if (!glT) return null;
    if (gpuTimer.active) { try { gl.endQuery(timerExt.TIME_ELAPSED_EXT); } catch (e) {} }
    gpuTimer.q = []; gpuTimer.active = null;
    try { fluid.dispose(); } catch (e) {}   // the engine frees its own GL objects first
    glT.disposeAll();                      // then whatever is left (qaLog's targets, timer queries)
    return glT.counts();
  }

  // the page's __qa rows (its expose), for HOST.qa
  function qaRows() {
    return {
      // #88 / #366 hand-over: the adaptive solver aims at 5–6.5 ms of GPU time with a ceiling of 32 iterations, under the
      // standard gate (p95 ≤ 7, p99 ≤ 9 ms), so 13 is gated like any scene (no soloOnly), on its own times in perf
      // (append only, bounded: 13-flow-lab-set.mjs perfLog). It has no sections, so no musical drop: noDrop (the boolean).
      noDrop: true, get perf() { return PERF ? PERF.perf : []; },
      divergenceRMS, dyeMass, probe, sheddingHz, St: ST,
      get wake() { return st.wake.slice(); }, get massLog() { return st.massLog.slice(); },
      set(p) { for (const [k, v] of Object.entries(p)) { if (k in BASE) { st.cur.params[k] = v; if (st.next) st.next.params[k] = v; } else if (k in settings) settings[k] = v; } },
      preset(name) { if (PRESETS[name]) applyPreset(PRESETS[name], false); },
      sourcesOff() { st.sourcesOn = false; st.massRef = null; st.massLog = []; },
      sourcesOn() { st.sourcesOn = true; },
      // with ?probe=1&lock=0 on the vortex recipe, after ~20 s: set fNat to the measured natural
      // shedding per sim-second, so the street then lands on the beat without forcing
      calibrate() { const ts = sheddingHz('ts'); if (!ts) return null; settings.fNat = +ts.toFixed(4); return { fNat: settings.fNat, St: strouhal().St }; },
      // the set scene: this frame's beat terms, a stand-in g (null: clock.beatGain(?beatKnob) again), the knobs, a
      // stand-in knob by name (0..1; null: the controller again), the GL objects, dispose
      get beat() { return { ...(SS.beat || {}), knob: SS.beatKnob, fixed: SS.beatGain, fake: SS.fakeG }; },
      fakeBeatGain: g => { SS.fakeG = g === null || g === undefined || !Number.isFinite(+g) ? null : Math.max(0, Math.min(SET.BEAT.G_MAX, +g)); return SS.fakeG; },
      get knobs() { return SS.knobState.map(k => ({ ...k })); },
      // a stand-in value by control name (0..1; null: the controller again); an old knob name (curlKnob) names its control
      fakeKnob: (name, v) => { const k = String(name).replace(/Knob$/, ''); SS.fakeKnobs[k] = v === null || v === undefined || !Number.isFinite(+v) ? null : Math.max(0, Math.min(1, +v)); return SS.fakeKnobs[k]; },
      get gl() { return glT ? glT.counts() : null; }, dispose, get disposed() { return disposed; },
      // the long-run log (?qaLog=N): every entry, a key summed up (13-flow-lab-set.mjs seriesStats), a key as one line
      get qaLog() { return QL.log.map(e => ({ ...e })); }, qaLogStats: (k = 'lum') => SET.seriesStats(QL.log, k), qaLogLine: (k = 'lum') => SET.seriesLine(QL.log, k),
      // what qa/check-13.mjs hooked as the page's globals (see the header)
      flow: {
        get F() { return F; }, readTarget, get obsU() { return fluid && fluid.obsU; }, get obsN() { return fluid && fluid.obsN; },
        get st() { return st; }, get settings() { return settings; },
        get aroundProject() { return aroundProject; }, set aroundProject(f) { aroundProject = typeof f === 'function' ? f : null; },
        morphTo(name) { if (!PRESETS[name]) return false; applyPreset(PRESETS[name], true); return true; }, morphNext, randomise,
        // the controls (stage 6): this frame's values and factors, a stand-in value, the buttons as pressed
        get values() { return { ...SS.values }; }, get factors() { return { ...st.C }; }, get palShift() { return st.palShift; },
        fakeControl: (name, v) => { SS.fakeKnobs[name] = v === null || v === undefined || !Number.isFinite(+v) ? null : Math.max(0, Math.min(1, +v)); return SS.fakeKnobs[name]; },
        // the stir gesture (stage 7): its strokes held, drops, pushes, ends and dropped events
        get stir() { return { ...stirIn.view, demo: !!settings.stirDemo }; },
      },
    };
  }

  return {
    init, resize, frame, dispose, configure, qaRows, stir, gesture, silhouette, settings, signal: listening.signal,
    // the host's triggers: 1 morph -> next, 2 🎲 (the page's two buttons); stage 6: 3 splat, 4 clear, 5 palette
    press(i) {
      if (i === 1) { morphNext(); return true; } if (i === 2) { randomise(); return true; }
      if (i === 3) { st.splatQ++; return true; } if (i === 4) { st.clear = 1; return true; } if (i === 5) { st.palShift++; return true; }
      return false;
    },
    morphTo: name => (PRESETS[name] ? (applyPreset(PRESETS[name], true), true) : false),
    // the page's sync log (perfHeard / perfDrawn, check-13's sync row) and then the clock's hits, as the page's events
    events: (Clock, clock) => [...events, ...(Clock && clock ? Clock.qaEvents(clock) : [])],
    setQa(o) { qaOut = o; },
    get hudText() { return hudText; },
    qa: { get metrics() { return { beat: SS && SS.beat }; }, get view() { return { render: [width, height], floatTargets: true }; } },
  };
}

// a start's drop of dye: 1.5 x the radius of the dye a push lays, at the same level (own: a drop that reads as the
// stroke's beginning and no brighter than its line)
const STIR_DROP = { GAIN: 0.8, R: 0.0018 };
export const MACROS = [];
// the gesture (the controls brief's stage 4; host/gestures.js reads it): data, readable without running the scene
export const GESTURES = [{ name: 'stir', label: 'stir' }];
const tap = { mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 };
export const TRIGGERS = [
  { slot: 'trigger1', name: 'morph', label: 'morph → next', key: 'Z', ...tap },
  { slot: 'trigger2', name: 'randomise', label: '🎲 randomise', key: 'X', ...tap },
  // stage 6: the controller's buttons 1-3 (and keys on the desk)
  { slot: 'trigger3', name: 'splat', label: 'splat', key: 'C', ...tap },
  { slot: 'trigger4', name: 'clear', label: 'clear', key: 'V', ...tap },
  { slot: 'trigger5', name: 'palette', label: 'palette', key: 'N', ...tap },
];
// controls (stage 6, docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md "Stage 6"; host/map.js reads it): what Flow Lab can be
// told, as data; 13-flow-lab-controls.mjs says what each does per recipe. The order is the scene's own layout: beat on
// fader2, energy (the amount) on fader3, fade (marked fader4, #579) on fader4, the other ranges on knob1-12 in order
// (swirl on knob1 ... speed on knob7), the first four actions on button1-4. The layout is the scene's alone: an entry
// from the show set and one added on the sets page put every control in the same place. Ids curl, fade and wind keep the old options curlKnob, fadeKnob and windKnob as their own. Labels
// fit the controller's display ("A exposure 0.62" in its 16 characters).
export const CONTROLS = [
  { name: 'beat', label: 'beat', kind: 'range', default: 0.5 },
  { name: 'energy', label: 'energy', kind: 'range', default: 0.5, amount: true },
  { name: 'fade', label: 'fade', kind: 'range', default: 0.5, fader4: true },
  { name: 'curl', label: 'swirl', kind: 'range', default: 0.5 },
  { name: 'wind', label: 'wind', kind: 'range', default: 0.5 },
  { name: 'size', label: 'size', kind: 'range', default: 0.5 },
  { name: 'colour', label: 'colour', kind: 'range', default: 0.5 },
  { name: 'thick', label: 'thick', kind: 'range', default: 0.5 },
  { name: 'exposure', label: 'exposure', kind: 'range', default: 0.5 },
  { name: 'speed', label: 'speed', kind: 'range', default: 0.5 },
  { name: 'splat', label: 'splat', kind: 'action' },
  { name: 'clear', label: 'clear', kind: 'action' },
  { name: 'palette', label: 'palette', kind: 'action' },
  // button 4: the next recipe by the morph, Z's own trigger (so the host keeps no second copy of the recipe)
  { name: 'nextRecipe', label: 'recipe', kind: 'action', trigger: 'morph' },
  { name: 'randomise', label: 'randomise', kind: 'action' },
  // the recipe as a choice: on no control unless a map puts it there (a knob's travel in six parts, or each press the
  // next); it morphs to the recipe it lands on. ?recipe= stays the address option the entry starts with.
  { name: 'recipe', label: 'recipes', kind: 'choice', values: RECIPE_NAMES, default: 'vortex' },
];
const scene = createScene();
// the page's ISF-style inputs (window.__modules), the recipe under its new name
const INPUTS = [
  { name: 'recipe', type: 'long', values: RECIPE_NAMES, default: 'vortex' },
  ...Object.entries(RANGES).map(([name, [min, max]]) => ({ name, type: 'float', default: BASE[name], min, max })),
  { name: 'morphBars', type: 'long', default: 8, min: 1, max: 32 },
];
export default { ...scene, inputs: INPUTS, get hudText() { return scene.hudText; }, qa: scene.qa };

// ---------- the scene host's adapter (the shape host/adapters.js checks) ----------
// The clock's settings are the scene's (the page handed its settings to Clock.create): the host's params read and
// write these keys through to them, so the BPM slider, Mute and the clock see one object, as on the page.
const CLOCK_KEYS = ['bpm', 'bpb', 'muted', 'kick', 'snare', 'hat'];
export const HOST = {
  title: '13 · Flow Lab', hudName: '13 flow lab', surface: 'fluid',
  theme: { text: '#e8eef5', h3: '#9fb0c3', label: '#9fb0c3', border: '#2a3647', button: '#121a26', on: '#24496b', onBorder: '#4f86b8', link: '#7fb4e6' },
  drop: [16, 0], lanes: BEAT_LANES, knobs: KNOB_DEFAULTS, macroAliases: [],
  ownEnergy: true,   // the scene steps audio-in's energy itself (audio.read(), once a frame, as the page): the host does not
  detail: [['recipe', 'vortex', RECIPE_NAMES]],
  oldOptions: OLD_OPTIONS,
  setup({ q, now, win, doc, params, scene: S }) {
    // no musical drop (no sections): no drop hook, __qa.noDrop (the page's)
    delete win.__qaNextDrop; win.__qa = win.__qa || {}; delete win.__qa.forceDrop;
    scene.configure(q, now, win);
    for (const k of CLOCK_KEYS) Object.defineProperty(params, k, { get: () => scene.settings[k], set: v => { scene.settings[k] = v; }, enumerable: true, configurable: true });
    scene.setQa(win.__qa);
    scene.stir(doc && typeof doc.getElementById === 'function' ? doc.getElementById('wrap') : null);
    // the page's events row: its sync log, then the clock's hits. audio-in sets __qa.events after the adapter's rows, and
    // init runs after them, so it is put back there (Hodge's init wrapper)
    const init = S.init;
    S.init = (gl, o) => { init(gl, o); Object.defineProperty(win.__qa, 'events', { get: () => scene.events(win.Clock, page.clock), configurable: true, enumerable: true }); };
    // a slot throws the scene away: on pagehide (not when kept in the back-forward cache) it frees everything, as the page
    if (typeof win.addEventListener === 'function') win.addEventListener('pagehide', e => { if (!(e && e.persisted)) scene.dispose(); }, { signal: scene.signal });
    return null;
  },
  // the recipe choice (a map's knob or button): a morph to the recipe it lands on
  set(name, v) { if (name !== 'recipe') return false; scene.morphTo(v); return true; },
  beforeFrame(input, { clock, audio, state }) { page.clock = clock; return { t: input.t, now: input.now, clock, audio, clockStart: state.clockStart }; },
  hud: () => '',
  hudLine: () => scene.hudText,
  qa: () => scene.qaRows(),
};
// the clock the host made (for the events row before the first frame: the host's own, read through beforeFrame)
const page = { clock: null };
