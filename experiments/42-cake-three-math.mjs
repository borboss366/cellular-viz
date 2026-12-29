// 42 · Cake Three: the frame-to-frame choreography, apart from the drawing (node runs it in qa/runner/test/cake42.test.mjs).
//
// The cycle, the cuts, the hops, the camera keys, the palettes and the beat terms are 35's: this file imports
// 35-strawberry-cake-math.mjs and adds only what one frame needs from the last (the kicks, the music's own kicks in
// no-beat mode, the jump trigger, the knobs' glide, the orbit's steady turn, the fade after a seek), so 42 moves as 35
// does and only the drawing differs. No GL, no three.js here.
import * as M from './35-strawberry-cake-math.mjs';
import { turnByBeats, orbitEye, shake, Y_UP } from './host/camera-kit.js';

export { M };

// where piece k of n sits round the cake: the first cut runs along x = 0, piece 0 is the right half (x > 0); angles
// are measured in the xz plane from +x towards +z (x = cos a, z = sin a)
export const PHI0 = -Math.PI / 2;
export const pieceSpan = (n, k) => { const w = 2 * Math.PI / n; return [PHI0 + k * w, PHI0 + (k + 1) * w]; };
// a decoration at 16th j belongs to piece floor(j n / 16): the 16 cuts nest, so it never sits on a seam
export const ownerOf = (j, n) => Math.floor((j * n) / 16);
// the halves open like a book about the back of the first cut (0, 0, -R); every other stage slides along its bisector
export const HINGE_Z = -1;

/**
 * One piece's placement from 35's piece vector [slide, turn, hop, y scale]:
 * { x, y, z (the group's position), ry (turn about y), sx, sy, sz (the squash keeps the volume) }.
 * three's Object3D applies scale, then rotation, then position, so a turn about the hinge h is
 * position = slide + hop + h - R(ry) h.
 */
export function placement(n, k, v) {
  const [a0, a1] = pieceSpan(n, k), mid = (a0 + a1) / 2;
  const [slide, turn, hop, sy] = v;
  let x = Math.cos(mid) * slide, z = Math.sin(mid) * slide;
  if (n === 2 && turn !== 0) {   // R(ry) about +y maps (0, 0, h) to (h sin ry, 0, h cos ry)
    x += -HINGE_Z * Math.sin(turn); z += HINGE_Z - HINGE_Z * Math.cos(turn);
  }
  const s = 1 / Math.sqrt(sy);
  return { x, y: hop, z, ry: turn, sx: s, sy, sz: s };
}

// the camera from 35's [azimuth, elevation, distance, target y]: the eye on a sphere round (0, ty, 0); azimuth 0 looks
// from +z, the azimuth turns towards +x
export const eyeOf = ([az, el, dist, ty]) => orbitEye([0, ty, 0], az, el, dist, Y_UP);

/** the choreography's state across frames: reset, press (a trigger), step (one frame's input -> what to draw) */
export function createStepper() {
  const st = {
    seed: 1, az: 0, kickEnv: 0, kickAt: null, eKickAt: null, eAmp: 0, onset: M.onsetCreate(), jump: null, crumbAt: null, prevBeats: null, lastT: null, act: 0,
    kicks: 0, kicksFromEnergy: 0, jumps: 0, crumbs: 0, stages: {}, chops: 0, hopPeak: 0, squashMin: 1, maxMove: 0, maxMoveAt: null, prevPieces: null, prevN: 0,
    spreadS: null, hopKS: 0, fadeAt: null, pending: [],
  };
  function reset(seed = st.seed) {
    st.seed = Math.max(1, Math.round(+seed) || 1);
    st.az = (M.unit(st.seed, 11) - 0.5) * 0.8; st.kickEnv = 0; st.kickAt = null; st.eKickAt = null; st.eAmp = 0; st.onset = M.onsetCreate();
    st.jump = null; st.crumbAt = null; st.prevBeats = null; st.lastT = null; st.prevPieces = null; st.pending = []; st.spreadS = null; st.fadeAt = null;
  }
  // slot 1 "jump", 2 "crumbs"; e is the trigger log's entry, marked fired on the next frame
  function press(slot, e) { if (slot !== 1 && slot !== 2) return false; st.pending.push({ slot, e }); return true; }

  function step({ t, beats, bpm = 120, controls: ctl = {}, now = 0, kicks, beatWeight, energy }) {
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    const b = Number.isFinite(beats) ? beats : 0, cb = M.cycleBeat(b);
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);   // a seek, forceDrop or Stop: the picture follows at once
    if (jumped) { st.jump = null; st.eKickAt = null; st.crumbAt = null; }
    // after a seek the picture fades in from black (35's rule: a cut to the lit cake is a flash)
    if (jumped || st.fadeAt === null) st.fadeAt = tNow;
    const fadeIn = M.fadeInOf(tNow - st.fadeAt);
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} };
    const level = Number.isFinite(E.level) ? E.level : 0;
    st.act += (M.clamp01(w + (1 - w) * level * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    const BT = M.beatTerms(ctl.beatGain), tempo = bpm > 0 ? bpm : 120;
    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 1) { st.jump = { from: b, land: M.jumpLand(b) }; st.jumps++; }
      else { st.crumbAt = b; st.crumbs++; }
      if (e) { e.fired = true; e.firedAt = now; }
    }
    if (st.jump && b > st.jump.land + 3) st.jump = null;
    // the kicks: the clock's this frame, else the beat crossing; without a beat, the music's own
    let nk = 0;
    if (!jumped) {
      if (Array.isArray(kicks)) nk = kicks.length;
      else if (st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) nk = 1;
    }
    st.kicks += nk;
    if (nk > 0) st.kickAt = tNow;
    st.kickEnv = st.kickAt === null ? 0 : M.kickEnvOf(tNow - st.kickAt);
    const fromEnergy = M.energyOnset(st.onset, E.kick, tNow) && w < 0.98;
    if (fromEnergy) { st.kicksFromEnergy++; st.eKickAt = b; st.eAmp = M.clamp01(E.kick); }
    const eWob = st.eKickAt === null ? 0 : (1 - w) * st.eAmp * Math.min(1.5, BT.squash + 0.5) * M.kickWobble(b - st.eKickAt);
    const J = M.jumpAt(st.jump, b);
    // a knob turned fast or the beat knob flicked glides in, so only the music moves a piece within a frame
    const spreadT = M.spreadOf(ctl.spread ?? 0.5), hopT = BT.hop * w, glide = 1 - Math.exp(-dt / M.GLIDE_S);
    if (st.spreadS === null || jumped) { st.spreadS = spreadT; st.hopKS = hopT; }
    else { st.spreadS += (spreadT - st.spreadS) * glide; st.hopKS += (hopT - st.hopKS) * glide; }
    const S = M.stateAt(cb, { hopK: st.hopKS, sqK: BT.squash * w, spread: st.spreadS, wob: eWob + J.sq, jumpHop: J.hop });
    st.stages[S.n] = (st.stages[S.n] || 0) + 1;
    if (!jumped && st.prevBeats !== null) for (const c of M.CHOPS) if (M.cycleBeat(st.prevBeats) < c && cb >= c && cb - c < 1) st.chops++;
    for (let k = 0; k < S.n; k++) { st.hopPeak = Math.max(st.hopPeak, S.pieces[4 * k + 2]); st.squashMin = Math.min(st.squashMin, S.pieces[4 * k + 3]); }
    // the largest move of a piece in one frame, per 60 fps frame at 120 bpm (the box's comfort gate)
    if (st.prevPieces && st.prevN === S.n && !jumped && dB > 1e-4) for (let k = 0; k < S.n; k++) {
      const slide = Math.abs(S.pieces[4 * k] - st.prevPieces[4 * k]), hop = Math.abs(S.pieces[4 * k + 2] - st.prevPieces[4 * k + 2]);
      const mv = Math.max(slide, hop) / (dB * 30);
      if (mv > st.maxMove) { st.maxMove = mv; st.maxMoveAt = { cb: +cb.toFixed(3), n: S.n, k, what: slide >= hop ? 'slide' : 'hop' }; }
    }
    st.prevPieces = S.pieces; st.prevN = S.n;
    // the camera: the keys' sway, the orbit knob's steady turn, a small shake on each beat the cake cracks itself
    const orbit = M.orbitRate(ctl.orbit ?? 0.5);
    // the kit's turn with its hold on a seek (turnByBeats). It is given this frame's angle, worked out in 42's own order,
    // and a perBeat of 1, because the kit's dB x perBeat (perBeat = orbit x 2 pi / BEATS) rounds an ulp apart from it: the
    // heading moved up to 2.2e-16 rad and the eye 1.1e-15 units, on 1 to 9 frames in 5 of tools/camera-record-42.mjs's
    // 12 runs, the first at frame 4946. The angle is above 0 exactly when dB is (orbit >= 0), so the kit's hold is 42's
    st.az = turnByBeats(st.az, dB * orbit * 2 * Math.PI / M.BEATS, 1, jumped) % (2 * Math.PI);
    const cam = S.cam.slice();
    cam[0] += st.az;
    const chop = M.CHOPS.find(c => cb >= c && cb < c + 0.6);
    if (chop !== undefined) cam[0] += shake(cb - chop, BT.shake * w);
    // the light: the rim on each kick, the bokeh on the kick and the section's crash; without a beat, the music's own kick
    const eEnv = st.eKickAt === null ? 0 : st.eAmp * Math.exp(-Math.max(0, b - st.eKickAt) * 5);
    const rim = BT.rim * (w * st.kickEnv + (1 - w) * eEnv);
    const bokeh = BT.bokeh * (w * st.kickEnv + (1 - w) * eEnv) * 0.5 + M.BEAT.CRASH * M.crashAt(cb) * Math.min(1, BT.g) * w;
    const sinceDrop = M.sinceDrop(cb, tempo), sinceCrumb = st.crumbAt === null ? -1 : (b - st.crumbAt) * 60 / tempo;
    const crumbT = [sinceDrop, sinceCrumb].filter(x => x > 0 && x < M.CRUMB_S).reduce((a, x) => Math.min(a, x), Infinity);
    const pal = M.paletteAt(ctl.colour ?? 0);
    st.prevBeats = b;
    return {
      cb, S, cam, rim, bokeh, pal, fadeIn, crumbT: Number.isFinite(crumbT) ? crumbT : -1, crumbs: M.crumbsAt(st.seed, Number.isFinite(crumbT) ? crumbT : -1),
      metrics: { act: st.act, w, n: S.n, open: S.open, stages: { ...st.stages }, chops: st.chops, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy,
        hopPeak: st.hopPeak, squashMin: st.squashMin, maxMove: st.maxMove, maxMoveAt: st.maxMoveAt, orbit, spread: spreadT, jumps: st.jumps, crumbs: st.crumbs,
        crumbT: Number.isFinite(crumbT) ? crumbT : -1, rim, bokeh, beat: { g: BT.g, hop: BT.hop, squash: BT.squash, rim: BT.rim, now: rim } },
    };
  }
  return { reset, press, step, get seed() { return st.seed; } };
}
