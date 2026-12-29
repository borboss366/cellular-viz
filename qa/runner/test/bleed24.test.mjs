// 24 Paint Pour, paint that bleeds on a shaking surface (docs/done/CELLULAR_VIZ_BRIEF_PAINT_POUR_BLEED.md): the brief's maths
// tests (experiments/24-bleed.mjs), knob 4 and its pick-up, the beat gain's cap on the shake, the no-beat kicks, and the
// float64 trace the area and topology truths read, unchanged by any of it (the page run in node, paint24-run.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as B from '../../../experiments/24-bleed.mjs';
import * as K from '../../../experiments/24-marble.mjs';
import { runPage, BAR_MS, DT } from './paint24-run.mjs';

const { BLEED } = B;
const EXP = new URL('../../../experiments/', import.meta.url);
const SRC = fs.readFileSync(new URL('24-paint-pour.mjs', EXP), 'utf8'), PAGE = fs.readFileSync(new URL('24-paint-pour.html', EXP), 'utf8');
const BSRC = fs.readFileSync(new URL('24-bleed.mjs', EXP), 'utf8');

// kicks at 120 bpm for `bars` bars, 60 fps: a drop's agitation at distance d (screen heights) from the pour
function agitationAfter(bars, d, { knob = 1, g = 1, kicks = true } = {}) {
  let a = 0;
  for (let f = 0; f < bars * 4 * 30; f++) {
    const age = (f % 30) / 60;   // a kick every beat (30 frames)
    a = B.agitate(a, { dt: 1 / 60, knob, shake: kicks ? B.shakeGain(g) * B.kickEnv(age) : 0, d });
  }
  return a;
}

test('agitation rises with kicks and falls off with distance from the pour', () => {
  const near = agitationAfter(16, 0), mid = agitationAfter(16, 0.3), far = agitationAfter(16, 1.2), still = agitationAfter(16, 0, { kicks: false });
  assert.ok(near > mid && mid > far, `near ${near} > mid ${mid} > far ${far}`);
  assert.ok(far > 0 && Math.abs(far - still) < 1e-3, 'far away only age bleeds the paint');
  assert.ok(agitationAfter(24, 0) > near, 'more kicks, more agitation');
  assert.ok(near > 3 * still, `the kicks dominate near the pour (${near} vs ${still} from age alone)`);
  // the numbers: one kick at the pour adds KICK_RATE x KICK_TAU (+0.0068); at 120 bpm, 16 bars at the pour reach ~0.6
  // (age alone 0.16), 32 bars 1 (the cap)
  let one = 0; for (let f = 0; f < 120; f++) one = B.agitate(one, { dt: 1 / 60, knob: 1, shake: B.kickEnv(f / 60), d: 0 });
  assert.ok(Math.abs(one - 2 * BLEED.AGE_RATE - BLEED.KICK_RATE * BLEED.KICK_TAU) < 2e-3, `one kick: ${one}`);
  const a32 = agitationAfter(32, 0), s32 = agitationAfter(32, 0, { kicks: false });
  assert.ok(near > 0.5 && near < 0.7 && a32 > 0.95 && s32 > 0.3 && s32 < 0.34, `16 bars at the pour ${near}; 32 bars: ${a32}, age alone ${s32}`);
  assert.ok(agitationAfter(32, 0, { knob: 0.5 }) > 0.5 && agitationAfter(32, 0, { knob: 0.5 }) < 0.7, 'the knob\'s middle: about half after 32 bars');
  assert.ok(B.falloff(0) === 1 && B.falloff(BLEED.FALL) < 0.37 && B.falloff(BLEED.FALL) > 0.36 && B.falloff(Infinity) === 0);
  assert.equal(B.dropDistance(0.5, 0, 0.2, 0, 0, 1), 0.3, 'to the drop\'s disk'); assert.equal(B.dropDistance(0.1, 0, 0.2, 0, 0, 1), 0, 'inside: 0');
  assert.equal(B.dropDistance(1, 0, 0, 0, 0, 2), 0.5, 'in screen heights (zoom 2)');
});

test('bleed is 0 for a new drop, never decreases, never over 1; knob 0 keeps it 0 (today\'s scene)', () => {
  const r = K.rng(5);
  for (let run = 0; run < 50; run++) {
    let a = 0, prev = 0;
    for (let f = 0; f < 2000; f++) {
      a = B.agitate(a, { dt: r() * 0.1, knob: r() * 1.5 - 0.2, shake: r() * 3 - 0.5, d: r() * 2 - 0.5 });
      assert.ok(a >= prev && a <= 1, `run ${run} frame ${f}: ${prev} -> ${a}`); prev = a;
    }
  }
  for (const shake of [0, 1, 1.5]) assert.equal(agitationAfter(64, 0, { knob: 0, g: shake }), 0, 'knob 0: no bleed ever');
  assert.equal(B.agitate(0, { dt: 0, knob: 1, shake: 1, d: 0 }), 0, 'a new drop (first frame, dt 0)');
  assert.equal(B.agitate(NaN, { dt: NaN, knob: NaN, shake: NaN, d: NaN }), 0, 'bad inputs: no bleed');
  assert.equal(B.bleedPx(1, 1440), BLEED.BLEED_PX); assert.equal(B.bleedPx(0.5, 540), BLEED.BLEED_PX * 0.5 * 540 / 1440); assert.equal(B.bleedPx(0, 2160), 0);
  assert.equal(B.bakeBlur(0), 0, 'knob 0: no blur in the bake'); assert.equal(B.bakeBlur(1), BLEED.BAKE_BLUR);
  // the scene: a new drop's entry starts at 0, its agitation sits in a WeakMap (never in the op, so the op log is as before)
  assert.match(SRC, /bl\.set\(op, \{ a: 0, under \}\)/);
  assert.match(SRC, /b\.a = B\.agitate\(b\.a, /);
});

test('the shake: zero mean over its decay (the paint ends where it was), no step, over in a fifth of a second', () => {
  const n = 200000; let sum = 0, abs = 0;
  for (let i = 0; i < n; i++) { const v = B.shakeWave(BLEED.SHAKE_T * (i + 0.5) / n); sum += v / n; abs += Math.abs(v) / n; }
  assert.ok(Math.abs(sum) < 1e-9 * abs + 1e-12, `integral ${sum} (mean |.| ${abs})`);
  // frame by frame at 60 and 144 fps, from any phase: the displacement the frames show averages out to a few % of its size
  for (const fps of [60, 144]) for (let ph = 0; ph < 1; ph += 0.1) {
    let s = 0, a = 0; for (let f = 0; f * 1 / fps < BLEED.SHAKE_T + 1 / fps; f++) { const v = B.shakeWave((f + ph) / fps); s += v; a += Math.abs(v); }
    assert.ok(Math.abs(s) < 0.06 * a, `${fps} fps phase ${ph.toFixed(1)}: sum ${s} of ${a}`);
  }
  assert.equal(B.shakeWave(0), 0); assert.ok(Math.abs(B.shakeWave(1e-4)) < 0.01, 'starts at 0: no step');
  assert.equal(B.shakeWave(BLEED.SHAKE_T), 0); assert.equal(B.shakeWave(1), 0); assert.equal(B.shakeWave(-0.1), 0);
  let peak = 0; for (let i = 0; i <= 2000; i++) peak = Math.max(peak, Math.abs(B.shakeWave(BLEED.SHAKE_T * i / 2000)));
  assert.ok(Math.abs(peak - 1) < 1e-3, 'peak 1');
  assert.ok(BLEED.SHAKE_T <= 0.25 && BLEED.SHAKE_T * 120 / 60 < 1, 'one decay per kick, over before the next even at 240 bpm');
  // a few px: the wobble at 1080p and the 540p capture; local: under 5 % of its size a screen height from the pour
  assert.ok(BLEED.SHAKE_DISP * 1080 * BLEED.SHAKE_CAP <= 8 && BLEED.SHAKE_DISP * 540 >= 2, 'a few px');
  assert.ok(Math.exp(-((0.35 / BLEED.SHAKE_FALL) ** 2)) < 0.05, 'local to the pour (5 % at 0.35 screen heights)');
  assert.ok(BLEED.SHAKE_RIPPLE_WAVE * 540 >= 8, 'the ripple wider than the 2 px shimmer floor at 540p');
});

test('the mixed colour stays between its two paints in Oklab, for every pair of every palette', () => {
  for (const name of K.PALETTE_NAMES) {
    const cols = K.palette(name).colours.map(h => K.rgb(h).map(K.linear));
    for (const a of cols) for (const b of cols) for (let t = 0; t <= 1.0001; t += 0.125) {
      const m = B.oklab(B.mixPaint(a, b, t)), A = B.oklab(a), C = B.oklab(b);
      for (let i = 0; i < 3; i++) assert.ok(m[i] >= Math.min(A[i], C[i]) - 2e-3 && m[i] <= Math.max(A[i], C[i]) + 2e-3, `${name} t ${t} channel ${i}: ${m[i]} not in [${A[i]}, ${C[i]}]`);
      // lightness moves monotonically from one paint to the other (no dip to mud)
      assert.ok(Math.abs(m[0] - (A[0] + (C[0] - A[0]) * t)) < 2e-3, 'L on the straight line');
    }
  }
  for (const c of [[0.2, 0.5, 0.9], [1, 0, 0], [0, 0, 0], [1, 1, 1]]) B.linearOf(B.oklab(c)).forEach((v, i) => assert.ok(Math.abs(v - c[i]) < 1e-6, 'Oklab round trip'));
  assert.equal(B.mixWeight(0, 10), 0.5, 'half and half on the boundary'); assert.equal(B.mixWeight(10, 10), 0); assert.equal(B.mixWeight(3, 0), 0, 'bleed 0: a crisp edge');
  // the shader's copy uses the same matrices as the JS
  for (const k of ['0.4122214708', '0.2104542553', '1.9779984951', '0.3963377774', '4.0767416621', '0.7034186147']) assert.ok(BSRC.split(k).length >= 3, `${k} in the JS and the GLSL`);
});

test('knob 4 and its pick-up: ?bleedKnob=N (default 4) through K.pulseAmount, ?bleed the fallback (default 0)', () => {
  assert.match(PAGE, /params\.bleedKnob = \(\(\) => \{ const v = q\('bleedKnob'\); if \(v === null\) return 4;/);
  assert.match(PAGE, /bleed: qaBleedK !== null \? qaBleedK : K\.pulseAmount\(clock, params\.bleedKnob, params\.bleed\)/);
  assert.match(SRC, /\{ name: 'bleed', type: 'float', default: 0, min: 0, max: 1 \}/, '?bleed through DETAIL, default 0');
  // the pick-up: a knob 4 left at 0.8 by the last scene does nothing until it moves; then it is the bleed
  const knobs = new Array(8).fill(null), clock = { knob: n => knobs[n - 1], get knobs() { return knobs; } };
  assert.equal(K.pulseAmount(clock, 4, 0), 0, 'no knob values yet: ?bleed');
  knobs[3] = 0.8; assert.equal(K.pulseAmount(clock, 4, 0.25), 0.25, 'the value found on arrival: not moved, ?bleed');
  knobs[3] = 0.81; assert.equal(K.pulseAmount(clock, 4, 0.25), 0.25, 'within PICK_EPS: still ?bleed');
  knobs[3] = 0.6; assert.equal(K.pulseAmount(clock, 4, 0.25), 0.6, 'moved: the knob');
  knobs[3] = 0.8; assert.equal(K.pulseAmount(clock, 4, 0.25), 0.8, 'live from then on');
  assert.equal(K.pulseAmount({ knob: () => 0.4 }, 4, 0), 0.4, 'a clock with knob() and no knobs list: the knob');
  assert.equal(K.pulseAmount({}, 4, 0.3), 0.3, 'no shared clock: ?bleed');
});

test('the beat gain scales the shake with its own cap: g 0 still, g 1 the default, g 3 at 1.5x', () => {
  assert.equal(B.shakeGain(0), 0); assert.equal(B.shakeGain(1), 1); assert.equal(B.shakeGain(3), BLEED.SHAKE_CAP); assert.equal(B.shakeGain(9), BLEED.SHAKE_CAP);
  assert.equal(B.shakeGain(undefined), 1, 'absent: 1'); assert.equal(B.shakeGain(0.5), 0.5);
  assert.equal(agitationAfter(16, 0, { g: 0 }), agitationAfter(16, 0, { kicks: false }), 'g 0: still, and only age bleeds the paint');
  assert.ok(agitationAfter(8, 0, { g: 3 }) > agitationAfter(8, 0, { g: 1 }) && agitationAfter(8, 0, { g: 9 }) === agitationAfter(8, 0, { g: 3 }), 'g 3 shakes harder, and no harder than the cap');
});

const frames = bars => Math.ceil(bars * BAR_MS / DT);
// the bleed's uniform values per frame in a run (normalised runs keep them apart from the stream)
const valuesOf = (r, name) => r.newValues.filter(v => v[0] === name).map(v => v[1]);

test('the page: the shake on the kicks, capped by g (0 still, 3 at 1.5x); its displacement local and a few px', async () => {
  const q = 'seed=1&capture=1&labels=0&beatFx=0&tilt=0&qaPour=1';
  const runs = {};
  for (const g of [0, 1, 3]) runs[g] = await runPage(EXP, `${q}&beatGain=${g}`, frames(4), `shake-g${g}`, { normalise: true });
  for (const r of Object.values(runs)) assert.deepEqual(r.errors, []);
  const peak = g => Math.max(...valuesOf(runs[g], 'uShake').map(v => Math.abs(v[2])));
  assert.equal(peak(0), 0, 'g 0: still'); assert.ok(valuesOf(runs[0], 'uShake').every(v => v.every(x => x === 0)), 'g 0: no ripple either');
  const zoom = K.cameraAt(0, 4, 1).zoom;
  assert.ok(peak(1) > 0.9 * BLEED.SHAKE_DISP * zoom * 0.9 && peak(1) <= BLEED.SHAKE_DISP * zoom * 1.05, `g 1: ${peak(1)}`);
  assert.ok(Math.abs(peak(3) / peak(1) - BLEED.SHAKE_CAP) < 1e-9, `g 3: ${peak(3) / peak(1)}x (the cap)`);
  assert.ok(runs[1].bleed.kicks >= 12, `the clock's kicks: ${runs[1].bleed.kicks}`);
  // shaking frames: about a fifth of a second a kick
  const shaking = valuesOf(runs[1], 'uShake').filter(v => v[2] !== 0).length, kicks = runs[1].bleed.kicks;
  assert.ok(shaking / kicks <= 0.25 * 60 && shaking / kicks >= 0.15 * 60, `${shaking / kicks} frames a kick`);
});

test('the page: with no beat (?qaConfidence=0) the music\'s own kicks shake the surface', async () => {
  const r = await runPage(EXP, 'seed=1&capture=1&labels=0&beatFx=0&tilt=0&qaPour=1&qaConfidence=0', frames(6), 'nobeat', { normalise: true });
  assert.deepEqual(r.errors, []);
  assert.ok(r.bleed.w < 0.05, `the beat weight ${r.bleed.w}`);
  assert.ok(r.bleed.energyKicks >= 8, `energy kicks ${r.bleed.energyKicks}`);
  const late = r.newValues.slice(Math.floor(r.newValues.length * 0.6)).filter(v => v[0] === 'uShake' && v[1][2] !== 0).length;
  assert.ok(late > 20, `frames shaking in the last bars, on the energy kicks alone: ${late}`);
});

test('the page: agitation rises with the knob up, and nothing of it reaches the float64 trace the truths read', async () => {
  const q = 'seed=3&capture=1&labels=0&qaPour=1&opsMax=32';
  let colOn = null, colOff = null;
  const grid = qa => { const c = qa.view.cam; return Array.from(qa.colourGrid(c.x - 0.8 * c.zoom, c.y - 0.45 * c.zoom, c.x + 0.8 * c.zoom, c.y + 0.45 * c.zoom, 48)); };
  const on = await runPage(EXP, `${q}&bleed=1&beatGain=3`, frames(14), 'trace-on', { each: (w, f) => { if (f === frames(14)) colOn = grid(w.__qa); } });
  // the same beat gain on both (g also breathes the tilt, which moves paint: that is the scene's, not the bleed's)
  const off = await runPage(EXP, `${q}&qaBleedOff=1&beatGain=3`, frames(14), 'trace-off', { each: (w, f) => { if (f === frames(14)) colOff = grid(w.__qa); } });
  assert.deepEqual(on.errors, []); assert.deepEqual(off.errors, []);
  assert.ok(on.bleed.agMean > 0.05 && on.bleed.agMax > on.bleed.agMean, `agitation ${on.bleed.agMean} mean, ${on.bleed.agMax} max`);
  assert.ok(on.bleed.nNear === 0 || on.bleed.nFar === 0 || on.bleed.agNear > on.bleed.agFar, `near ${on.bleed.agNear} > far ${on.bleed.agFar}`);
  assert.ok(on.bakes >= 1 && on.bleed.blurs >= 1, `the bake blurred (${on.bakes} bakes, ${on.bleed.blurs} blurred)`);
  assert.equal(off.bleed.agMax, 0, 'off: no agitation'); assert.equal(off.bleed.code, false);
  // the op log, the history the truths trace, its colours, fwd and inv: the same in float64
  const strip = l => l.map(o => ({ ...o, measured: undefined }));
  assert.deepEqual(strip(on.qa.opLog), strip(off.qa.opLog), 'the op log');
  assert.deepEqual(colOn, colOff, 'the colour grid (area and topology truths)');
  for (const [x, y] of [[0.1, 0.2], [-0.4, 0.05], [0.7, -0.3]]) {
    assert.deepEqual(on.qa.fwd(x, y), off.qa.fwd(x, y)); assert.deepEqual(on.qa.inv(x, y), off.qa.inv(x, y));
  }
  const cOn = on.qa.check(true), cOff = off.qa.check(true);
  for (const k of ['t1', 't4', 't5', 't9']) assert.deepEqual(cOn[k], cOff[k], `truth ${k}`);
  assert.ok(cOn.t1.ok && cOn.t4.ok && cOn.t9.ok !== false, 'and they pass');
});
