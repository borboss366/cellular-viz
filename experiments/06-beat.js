// 06 · Lenia + effects: beat strength (the user, 20 Nov: "all scenes react too weakly to the beat"; VIZ research's shared
// beat gain). Pure arithmetic, no GL calls (one GLSL string: the backbeat hold, which the display shader runs): the
// scene (06-lenia-effects.mjs, on the scene host) and node (qa/runner/test/beat06.test.mjs) run the same code. The
// module imports it for its side effect, which gives window.LeniaBeat; node: require('./06-beat.js').
//
// g comes from clock.beatGain(?beatKnob, default 1) (null/untouched or no getter = 1, today), or ?beatGain fixed
// (stills); here g is at most 2. It scales only the lanes' terms where they are used: the kick's bulge (fxBulge·kick·0.02),
// bloom pump (1.5·kick), trail zoom (2·kick), the snare's light swing (1.2·snare) and flash (uSnare: ×(1 + 0.5·snare) and
// its glow), the hat's shimmer and sheen (uHat) with g at most 1 there (hats come 4 a second, so never above today).
// Not the fxBloom base, fxZoom/fxDecay, μ (kick → μ), the blobs and cuts, the pad or the sim rate. At g = 1 every term
// is bit-for-bit today's (each is today's product with g in it, and no cap binds at g <= 1).
(function (root) {
  'use strict';
  const C = { G_MAX: 2, HAT_G_MAX: 1, BULGE: 0.02, BLOOM: 1.5, LIGHT: 1.2, ZOOM: 2, BLOOM_CAP: 3.0, SNARE_CAP: 2.0 };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // g: fixed (?beatGain, a number) wins, else clock.beatGain(n) (VIZ dev's PR A), else 1
  function beatGainOf(clock, n, fixed) {
    if (fixed !== null && fixed !== undefined && fixed !== '' && Number.isFinite(+fixed)) return clamp(+fixed, 0, C.G_MAX);
    if (!clock || typeof clock.beatGain !== 'function') return 1;
    let g = null; try { g = clock.beatGain(n); } catch (e) { g = null; }
    return g === null || g === undefined || !Number.isFinite(+g) ? 1 : clamp(+g, 0, C.G_MAX);
  }
  // the beat terms at gain g for this frame's lane levels (0..1)
  function beatTerms(g, kick, snare, hat) {
    const gg = Number.isFinite(g) ? clamp(g, 0, C.G_MAX) : 1, hg = Math.min(C.HAT_G_MAX, gg);
    const k = Number.isFinite(kick) ? kick : 0, s = Number.isFinite(snare) ? snare : 0, h = Number.isFinite(hat) ? hat : 0;
    return {
      g: gg,
      bulge: gg,                                           // the bulge: fxBulge * kick * 0.02 * bulge
      bloomKick: Math.min(C.BLOOM_CAP, C.BLOOM * gg * k),  // bloom × (1 + bloomKick) when fxBloomBeat
      light: C.LIGHT * gg * s,                             // light angle 0.8 + light + drift
      zoomKick: C.ZOOM * gg * k,                           // trail zoom 1 + (fxZoom − 1)(1 + zoomKick)
      snare: Math.min(C.SNARE_CAP, s * gg),                // uSnare: col × (1 + 0.5 uSnare) + glow, so at most 2× (+1.0)
      hat: h * hg,                                         // uHat: shimmer and sheen, never above today
    };
  }
  // Beat lights (?lights=1 or the page's switch; off in the set): on each kick onset a soft neon spot lights the mass.
  // Flash safety is here, not in the shader: at most one flash per 334 ms (3 a second), and each flash's brightness
  // jump (the spot colour's luma × its peak) at most JUMP_MAX. The spot lights only the mass, never the dark ground, so
  // the frame never goes white. g (the beat knob) scales the peak, g = 0 gives no light.
  const LIGHTS = {
    MIN_GAP_MS: 334, ATTACK_MS: 25, DECAY_MS: 170, PEAK: 0.7, JUMP_MAX: 0.35,
    COLS: [[1.0, 0.1, 0.8], [0.1, 0.9, 1.0], [0.6, 1.0, 0.1], [1.0, 0.5, 0.05]],   // magenta, cyan, lime, orange
    SPOTS: [[0.3, 0.35], [0.7, 0.65], [0.7, 0.35], [0.3, 0.65]],
  };
  const luma = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  function lightsNew(on) { return { on: !!on, last: -1e9, t0: -1e9, peak: 0, k: -1, fired: 0, skipped: 0, times: [], maxPerSec: 0, maxJump: 0, amp: 0 }; }
  // one frame: onset = a fresh kick this frame; returns { amp, x, y, col } (amp 0 when off or between flashes)
  function lightsStep(s, now, onset, g) {
    const gg = Number.isFinite(g) ? clamp(g, 0, C.G_MAX) : 1;
    if (s.on && onset && gg > 0) {
      if (now - s.last >= LIGHTS.MIN_GAP_MS) {
        s.last = now; s.t0 = now; s.k = (s.k + 1) % LIGHTS.COLS.length; s.fired++;
        s.peak = Math.min(LIGHTS.PEAK * gg / 2, LIGHTS.JUMP_MAX / luma(LIGHTS.COLS[s.k]));
        s.maxJump = Math.max(s.maxJump, s.peak * luma(LIGHTS.COLS[s.k]));
        s.times.push(now); while (s.times.length && now - s.times[0] >= 1000) s.times.shift();
        s.maxPerSec = Math.max(s.maxPerSec, s.times.length);
      } else s.skipped++;
    }
    const t = now - s.t0, e = !s.on || s.k < 0 || t < 0 ? 0 : t < LIGHTS.ATTACK_MS ? t / LIGHTS.ATTACK_MS : Math.exp(-(t - LIGHTS.ATTACK_MS) / LIGHTS.DECAY_MS);
    const k = Math.max(0, s.k), amp = e < 1e-3 ? 0 : s.peak * e;
    s.amp = amp;
    return { amp, x: LIGHTS.SPOTS[k][0], y: LIGHTS.SPOTS[k][1], col: LIGHTS.COLS[k] };
  }
  // The backbeat hold (docs/done/CELLULAR_VIZ_BRIEF_LENIA_RISE.md, stage 2; the user's ruling of 24 Dec, option C): where a
  // kick and a snare land together, the snare's flash multiplied the kick's pumped bloom and both rose in one frame:
  // the comfort row's window rose 0.46-0.49 in 100 ms (limit 0.25) and the frame mean reached 0.6245 (limit 0.60).
  // The rule, per pixel, on the gate's own luminance (sRGB decoded, Rec. 709 weights, as qa/check-shared.mjs reads
  // the canvas): the light flash and pump add together (dFP) is held to the larger of what each adds alone,
  // max(dF, dP). The added light keeps its colour (scaled in linear light); only its luminance is held. No constant:
  // the hold is a max, with no time, tempo or track in it. Stage 1's runs (hc-tasks lenia1) give its arithmetic:
  //   the backbeat with the pump off, i.e. the flash alone, rose at most 0.229 (box) and 0.215-0.237 (Mac): < 0.25;
  //   a kick alone, which the hold never touches, rose 0.218 (box) and up to 0.237 (Mac): the backbeat is no worse;
  //   the frame mean with the pump off reached 0.405 on the box: < 0.60.
  // Only on the coincidence itself (the user, 24 Dec): at 120 bpm neither lane's envelope reaches 0 before the next hit,
  // so a plain max would also take a tail's share from every lone kick and lone snare (the A/B harness: up to 0.042 and
  // 0.019 off their peaks). So the hold is switched on and off (backbeatStep): on from a frame whose hits hold a kick
  // and a snare together, off from the next kick or snare that lands alone (the user, 24 Dec). Held, not faded: a
  // weight that decayed with the envelopes let the light back while the window was still climbing (its peak lands
  // ~66 ms after the hit) and the rise row failed again (0.28). The hits are those behind the lanes the glow follows
  // (backbeatHits): the clock's (audio.due) when the lanes are the clock's, audio-in's onsets with a live source
  // (mic, line, file), so a live lone snare is not held and a live backbeat is (review #590). Same frame only, no
  // tolerance: on the metronome the two land in one frame; live, a pair heard a frame apart is left as today (#588).
  // When a lone hit ends the hold, the little still held comes back with that hit: its rise grew by ~0.01 in the A/B
  // runs (0.202 to 0.213).
  // Off (a lone hit and what follows it, no beat), a snare with no pump or a pump with no snare: the output is today's,
  // bit for bit. The beat lights are drawn after it, out of the hold (the user, 24 Dec). The display shader
  // runs BACKBEAT_GLSL (06-lenia-effects.mjs injects it); backbeatHold is the same rule for node
  // (qa/runner/test/beat06.test.mjs checks the two against each other's constants and lines).
  const SRGB = { A: 0.055, PHI: 12.92, GAMMA: 2.4, CUT: 0.04045, CUT_LIN: 0.0031308 }, Y709 = [0.2126, 0.7152, 0.0722];
  const toLin = c => { c = clamp(c, 0, 1); return c >= SRGB.CUT ? Math.pow((c + SRGB.A) / (1 + SRGB.A), SRGB.GAMMA) : c / SRGB.PHI; };
  const toSrgb = c => (c >= SRGB.CUT_LIN ? (1 + SRGB.A) * Math.pow(c, 1 / SRGB.GAMMA) - SRGB.A : c * SRGB.PHI);
  const yLin = l => Y709[0] * l[0] + Y709[1] * l[1] + Y709[2] * l[2];
  // colours (display values, 0..1+) with neither term, with the pump only, with the flash only, with both (today's).
  // Called only while the hold is on with a snare and a pump (the shader's guard). Returns the colour to draw: the
  // added light, scaled so that its luminance is max(dF, dP).
  function backbeatHold(none, pump, flash, both) {
    const l0 = none.map(toLin), lb = both.map(toLin), y0 = yLin(l0);
    const dF = yLin(flash.map(toLin)) - y0, dP = yLin(pump.map(toLin)) - y0, dFP = yLin(lb) - y0, m = Math.max(dF, dP);
    if (!(dFP > m)) return both;
    return l0.map((v, i) => toSrgb(v + (lb[i] - v) * (m / dFP)));
  }
  // the switch, once a frame: hits = this frame's hits (audio.due); beatOn = the scene is on its beat side (beat
  // weight L.w at least ½, the scene's own no-beat threshold) and the clock plays. 1 from a kick and a snare in one
  // frame, 0 from a kick or a snare alone, and 0 whenever beatOn is false: in no-beat mode the lanes follow the
  // music's energy, not the clock's hits, so nothing is held there (review #590: no beat = today, bit for bit). After
  // no-beat mode a new kick + snare frame is needed. The shader's own guard (uSnare > 0, a pump) does the rest.
  function backbeatNew() { return { w: 0, seen: { kick: -Infinity, snare: -Infinity } }; }
  function backbeatStep(s, hits, beatOn) {
    if (!beatOn) return (s.w = 0);
    const lanes = (hits || []).map(h => h && h.lane), k = lanes.includes('kick'), sn = lanes.includes('snare');
    if (k && sn) s.w = 1; else if (k || sn) s.w = 0;
    return s.w;
  }
  // this frame's hits for the switch, from the source the lanes come from: source = audio-in's source ('clock', 'shared',
  // 'mic', 'line', 'file:…'); events() = audio-in's onsets (its lanes' hits, each { lane, time }); due = the clock's hits
  // this frame. Live (mic, line, file): each lane's kick and snare onsets newer than that lane's last one seen, so a
  // kick and a snare heard in one reading land together. Per lane, not one time for all (review #590): onsets carry
  // the audio clock's time, which can stand still across two frames, so an onset of one lane (a hat) must not hide
  // another lane's with the same time; within a lane, audio-in keeps onsets at least its min gap apart. Hats are not
  // the switch's business and are left out. Otherwise the lanes are the clock's (the 'clock' and 'shared' sources).
  const LIVE = /^(mic|line|file:)/;
  function backbeatHits(s, source, events, due) {
    if (!LIVE.test(String(source || ''))) return due || [];
    const fresh = (events() || []).filter(h => h && (h.lane === 'kick' || h.lane === 'snare') && h.time > s.seen[h.lane]);
    for (const h of fresh) s.seen[h.lane] = Math.max(s.seen[h.lane], h.time);
    return fresh;
  }
  const BACKBEAT_GLSL = `
// the backbeat hold (06-beat.js: the rule, its arithmetic and its node twin backbeatHold)
vec3 bbLin(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 bbSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
float bbY(vec3 l) { return dot(l, vec3(0.2126, 0.7152, 0.0722)); }
vec3 backbeatHold(vec3 none, vec3 pump, vec3 flash, vec3 both) {
  vec3 l0 = bbLin(none), lb = bbLin(both);
  float y0 = bbY(l0), dF = bbY(bbLin(flash)) - y0, dP = bbY(bbLin(pump)) - y0, dFP = bbY(lb) - y0, m = max(dF, dP);
  if (!(dFP > m)) return both;
  return bbSrgb(l0 + (lb - l0) * (m / dFP));
}
`;
  const api = { C, beatGainOf, beatTerms, LIGHTS, luma, lightsNew, lightsStep, SRGB, Y709, backbeatHold, backbeatNew, backbeatStep, backbeatHits, BACKBEAT_GLSL };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LeniaBeat = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
