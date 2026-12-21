// The two nets of Flow Lab's split (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "The proof, zero tolerance"; stage 1):
// what frozen-flow-lab.test.mjs (node, a recording stand-in WebGL2) and flow-lab-proof-smoke.test.mjs (headless
// Chrome, the GPU) share, so both drive the page the same way: the cases, and the stepped time.
//
// STEPPER is one source text, run as the first script of the page in both nets (node: in the page's vm context;
// Chrome: Playwright's addInitScript), so the two nets step time, timers and frames by the same code:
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
// window.__flowStep.advance() moves the clock one frame and fires the timers due; .frame() runs the frames requested.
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
  if (GL2) {   // Chrome; node's stand-in answers the same itself
    const getExtension = GL2.prototype.getExtension;
    GL2.prototype.getExtension = function (name) { return name === 'EXT_disjoint_timer_query_webgl2' ? null : getExtension.call(this, name); };
  }
  g.__flowStep = {
    advance() { T += FPS_MS; runTimers(); },
    frame() { const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(T); },
    get T() { return T; }, get pending() { return rafs.size; },
  };
})();`;

export const PAGE = '13-flow-lab.html';
export const FRAMES = 600;
export const STILLS = [60, 300, 600];   // the browser net's stills (frame n: after the n-th frame)
export const MORPH_AT = 60;             // the morph's case: Morph starts before this frame
export const RECIPES = ['vortex', 'kh', 'plume', 'ink', 'rocks', 'curl'];

// The cases. query: the page's query; morph: a call made before frame MORPH_AT, through the page's own morph
// (applyPreset(R, true), what the Morph button calls; the button itself only goes to the next recipe in order, and the
// brief's case is ink -> vortex). morphBars=4: the morph ends at frame MORPH_AT + 480, inside the 600 frames, so the
// case covers the blend and the arrival. entry: the case is a show-set entry, its query read from set.json itself
// (the node net runs those; the browser net the recipes and the morph).
const BASE = '?capture=1&seed=7';
export const CASES = [
  ...RECIPES.map(r => ({ name: r, query: `${BASE}&preset=${r}` })),
  { name: 'morph ink->vortex', query: `${BASE}&preset=ink&morphBars=4`, morph: 'applyPreset(PRESETS.vortex, true)' },
];
export const ENTRIES = ['Flow Lab ink', 'Flow Lab vortex', 'Flow Lab kh'];
