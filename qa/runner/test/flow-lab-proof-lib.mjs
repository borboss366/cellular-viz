// Flow Lab's node net (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "The proof, zero tolerance"; stage 1; on the scene
// host since stage 5): what frozen-flow-lab.test.mjs drives the hosted scene with: the cases, and the stepped time.
// Until stage 5 a browser net (flow-lab-proof-smoke.test.mjs, headless Chrome on the GPU) shared these; it retired with
// the old page (the user, 22 Dec: the frozen records replace it), and STEPPER's Chrome branch below is kept as it was,
// so the node net's time is stepped by the same text that made the old page's record.
//
// STEPPER is one source text, run as the first script of the page (node: in the page's vm context), so time, timers
// and frames are stepped by the same code:
//   - performance.now() and AudioContext.currentTime are a clock that moves only when the test steps it, 1000/60 ms a
//     frame from T0; Date.now() and performance.timeOrigin follow it from a fixed epoch;
//   - setTimeout / setInterval fire when a step passes their time (panic.js's Play press under ?capture=1 is a
//     setTimeout 0: it fires on the first step, before that step's frame);
//   - requestAnimationFrame callbacks run only on a step, after the timers, with the stepped time;
//   - AudioContext is a stand-in (clock.js's metronome and audio-in's analyser): nothing is heard, and the analyser
//     hears a kick-band pulse on each 120-bpm beat, as the December host proofs' stand-in did;
//   - the GPU timer extension (EXT_disjoint_timer_query_webgl2) is not offered: with it, the page's adaptive solver
//     follows measured GPU times (13-flow-lab-set.mjs GPU_BAND), which no two runs share. Without it the page takes its
//     own no-timer path (min(pressure iterations, 40)), the same on every machine.
//   - in Chrome, after every frame, the GPU is made to finish it: a 1x1 readPixels of the canvas (the cheapest call that
//     waits for completion), outside the page's own calls, the bound framebuffer put back. The box's debug run of 21 Dec
//     (fd8189a, AMD gfx1103 over ANGLE/GL): the call streams of six vortex renders were identical, every render read
//     back each frame was equal to every other, but one read only at frame 60 differed from them in the velocity and
//     the canvas: without a sync each frame, the result there depends on how far the GPU had got. Node's stand-in has
//     no such step (its record is the page's calls only).
// window.__flowStep.advance(ms) moves the clock one frame (1000/60 ms unless told; the hitch test's uneven frames) and
// fires the timers due; .frame() runs the frames requested and, in Chrome, syncs the GPU.
export const STEPPER = String.raw`(() => {
  const g = globalThis, T0 = 1000, EPOCH = 1765000000000, FPS_MS = 1000 / 60;
  let T = T0;
  Object.defineProperty(g.performance, 'now', { value: () => T, configurable: true, writable: true });
  Object.defineProperty(g.performance, 'timeOrigin', { value: EPOCH, configurable: true, writable: true });
  g.Date.now = () => EPOCH + T;
  let nextId = 1;
  const timers = new Map(), rafs = new Map();
  g.setTimeout = (f, ms, ...a) => { const id = nextId++; timers.set(id, { due: T + Math.max(0, +ms || 0), f, a, every: 0 }); return id; };
  g.setInterval = (f, ms, ...a) => { const id = nextId++, every = Math.max(1, +ms || 0); timers.set(id, { due: T + every, f, a, every }); return id; };
  g.clearTimeout = g.clearInterval = id => { timers.delete(id); };
  g.requestAnimationFrame = f => { const id = nextId++; rafs.set(id, f); return id; };
  g.cancelAnimationFrame = id => { rafs.delete(id); };
  function runTimers() {
    for (;;) {   // the earliest due first, then the oldest
      let best = null;
      for (const [id, t] of timers) if (t.due <= T && (!best || t.due < best[1].due)) best = [id, t];
      if (!best) return;
      const [id, t] = best;
      if (t.every) t.due += t.every; else timers.delete(id);
      if (typeof t.f === 'function') t.f(...t.a);
    }
  }
  const param = v => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = extra => Object.assign({ connect() {}, disconnect() {}, start() {}, stop() {}, gain: param(1), frequency: param(0), Q: param(1), playbackRate: param(1) }, extra);
  class AudioContext {
    constructor() { this.sampleRate = 48000; this.state = 'running'; this.destination = node(); this.baseLatency = 0; this.outputLatency = 0; }
    get currentTime() { return (T - T0) / 1000; }
    resume() { return Promise.resolve(); } suspend() { return Promise.resolve(); } close() { return Promise.resolve(); }
    createGain() { return node(); } createOscillator() { return node({ type: 'sine' }); } createBufferSource() { return node({ buffer: null, loop: false }); }
    createBiquadFilter() { return node({ type: '' }); } createDynamicsCompressor() { return node(); }
    createBuffer(ch, n) { const d = new Float32Array(n); return { length: n, numberOfChannels: ch, getChannelData: () => d }; }
    createMediaStreamSource(stream) { return node({ stream }); }
    createAnalyser() {
      const ctx = this;
      return node({ fftSize: 2048, get frequencyBinCount() { return this.fftSize / 2; }, smoothingTimeConstant: 0,
        getFloatFrequencyData(a) {
          const ph = (ctx.currentTime * 2) % 1, hz = ctx.sampleRate / 2 / a.length;
          for (let i = 0; i < a.length; i++) a[i] = i * hz < 120 ? -25 - 50 * ph : i * hz < 2000 ? -60 : -85;
        },
        getByteFrequencyData(a) { a.fill(0); }, getFloatTimeDomainData(a) { a.fill(0); }, getByteTimeDomainData(a) { a.fill(128); } });
    }
  }
  g.AudioContext = g.webkitAudioContext = AudioContext;
  const GL2 = g.WebGL2RenderingContext;
  let ctxs = [];   // the page's WebGL2 contexts, for the sync after each frame
  if (GL2) {   // Chrome; node's stand-in answers the same itself
    const P = GL2.prototype, getExtension = P.getExtension, bind = P.bindFramebuffer, read = P.readPixels, getParameter = P.getParameter;
    P.getExtension = function (name) { return name === 'EXT_disjoint_timer_query_webgl2' ? null : getExtension.call(this, name); };
    const getContext = g.HTMLCanvasElement.prototype.getContext;
    g.HTMLCanvasElement.prototype.getContext = function (kind, ...a) {
      const c = getContext.call(this, kind, ...a);
      if (c instanceof GL2 && !ctxs.includes(c)) ctxs.push(c);
      return c;
    };
    // the originals, so a wrapped prototype (a debug recorder) never sees the sync
    var syncGPU = () => {
      for (const c of ctxs) {
        if (c.isContextLost()) continue;
        const fb = getParameter.call(c, c.FRAMEBUFFER_BINDING), px = new Uint8Array(4);
        bind.call(c, c.FRAMEBUFFER, null); read.call(c, 0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, px); bind.call(c, c.FRAMEBUFFER, fb);
      }
    };
  }
  g.__flowStep = {
    advance(ms = FPS_MS) { T += ms; runTimers(); },
    frame() { const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(T); if (GL2) syncGPU(); },
    get T() { return T; }, get pending() { return rafs.size; },
  };
})();`;

export const PAGE = 'scene.html', SCENE = '13-flow-lab';
export const FRAMES = 600;
export const MORPH_AT = 60;             // the morph's case: Morph starts before this frame
export const RECIPES = ['vortex', 'kh', 'plume', 'ink', 'rocks', 'curl'];
// the frame the hosted scene is compared from (the scene host brief's ruling, "Stage 2: done": where the old page set
// up in another order, the proof compares from frame 2; frames 0 (init) and 1 are the hosted scene's own record's)
export const FROM_FRAME = 2;

// The cases, each named as its case in the old page's record (fixtures/frozen/flow-lab.json). query: the hosted scene's
// query; morph: a call made before frame MORPH_AT, the morph to a named recipe (__qa.flow.morphTo: what the old page's
// applyPreset(R, true) did; the Morph trigger itself only goes to the next recipe in order, and the brief's case is
// ink -> vortex). morphBars=4: the morph ends at frame MORPH_AT + 480, inside the 600 frames, so the case covers the
// blend and the arrival. The show-set entries' queries are read from set.json itself (the test adds them); old: an
// old address (the old page's options, ?preset= and the knobs) checked against the case it must equal.
const BASE = `?s=${SCENE}&capture=1&seed=7`;
export const CASES = [
  ...RECIPES.map(r => ({ name: r, query: `${BASE}&recipe=${r}` })),
  { name: 'morph ink->vortex', query: `${BASE}&recipe=ink&morphBars=4`, morph: "__qa.flow.morphTo('vortex')" },
];
export const ENTRIES = ['Flow Lab ink', 'Flow Lab vortex', 'Flow Lab kh'];
