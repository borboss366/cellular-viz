// 06 · Lenia + effects, beat strength (the user, 20 Nov: "all scenes react too weakly to the beat"): the beat gain g
// (clock.beatGain(?beatKnob) or ?beatGain, at most 2 here) scales only the lanes' terms (experiments/06-beat.js). The key
// safety check: at g = 1 (and untouched, or before the clock has beatGain) every term is today's, bit for bit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const B = require('../../../experiments/06-beat.js');
// the page's script was lifted into 06-lenia-effects.mjs (stage 2, tier 3) and the page deleted (stage 2's clean-up):
// the code checks read the module
const SRC = fs.readFileSync(new URL('../../../experiments/06-lenia-effects.mjs', import.meta.url), 'utf8');
const grid = [0, 0.001, 0.02, 0.1, 0.25, 1 / 3, 0.5, 0.7, 0.9, 0.999, 1];

test('06 beat gain: g = 1, untouched or no beatGain() yet draws exactly as today', () => {
  const fxBulge = 0.5, fxBloom = 0.6, fxZoom = 1.006, now = 12345.678;
  for (const k of grid) for (const s of grid) for (const h of [0, 0.4, 1]) {
    const T = B.beatTerms(1, k, s, h);
    // the terms of the deleted 06-lenia-effects.html (now in 06-lenia-effects.mjs), verbatim
    assert.equal(fxBulge * k * 0.02 * T.bulge, fxBulge * k * 0.02, 'bulge');
    assert.equal(fxBloom * (1 + T.bloomKick), fxBloom * (1 + 1.5 * k), 'bloom pump');
    assert.equal(0.8 + T.light + 0.1 * now / 1000, 0.8 + 1.2 * s + 0.1 * now / 1000, 'light swing');
    assert.equal(1 + (fxZoom - 1) * (1 + T.zoomKick), 1 + (fxZoom - 1) * (1 + 2 * k), 'trail zoom');
    assert.equal(T.snare, s, 'uSnare'); assert.equal(T.hat, h, 'uHat');
  }
  assert.equal(B.beatGainOf({}, 1, null), 1, 'no clock.beatGain (before PR A)');
  assert.equal(B.beatGainOf({ beatGain: () => null }, 1, null), 1, 'the knob untouched');
  assert.equal(B.beatGainOf({ beatGain: n => (n === 2 ? 1.5 : null) }, 2, null), 1.5, 'the knob');
  assert.equal(B.beatGainOf({ beatGain: () => 3 }, 1, null), 2, 'at most 2 here');
  assert.equal(B.beatGainOf({ beatGain: () => 2 }, 1, 0), 0, '?beatGain wins');
  // the page: every lane term goes through beatTerms; μ, the blobs and the bases are untouched
  for (const old of ['1 + 1.5 * L.kick', '0.8 + 1.2 * L.snare', '(1 + 2 * L.kick)', 'mSnareFlash ? L.snare : 0', 'mHatShimmer ? L.hat : 0']) assert.ok(!SRC.includes(old), `old term gone: ${old}`);
  assert.match(SRC, /const BT = LeniaBeat\.beatTerms\(qaBeatG !== null \? qaBeatG : LeniaBeat\.beatGainOf\(metronome, params\.beatKnob \|\| 1, params\.beatGain\), L\.kick, L\.snare, L\.hat\);/);
  assert.match(SRC, /bulge\(params\.fxBulge \* L\.kick \* 0\.02 \* BT\.bulge\)/);
  assert.match(SRC, /const muEff = params\.mu \+ \(maps\.mKickMu \? 0\.005 \* L\.kick : 0\);/, 'μ as before');
  assert.match(SRC, /^import '\.\/06-beat\.js';$/m, 'the module loads 06-beat.js (the page had it as a <script src>)');
});

test('06 beat gain: g = 0 removes the beat terms (no bulge, bloom pump, zoom kick, light swing, snare flash, hat shimmer)', () => {
  for (const k of grid) for (const s of grid) {
    const T = B.beatTerms(0, k, s, 1);
    assert.deepEqual([T.bulge, T.bloomKick, T.light, T.zoomKick, T.snare, T.hat], [0, 0, 0, 0, 0, 0]);
  }
});

test('06 beat gain: the knob top (g 3, clamped to 2) stays under the caps; the hats never go above today', () => {
  for (const k of grid) for (const s of grid) for (const h of [0, 0.5, 1]) {
    const T = B.beatTerms(3, k, s, h), T2 = B.beatTerms(2, k, s, h);
    assert.deepEqual(T, T2, 'g clamps to 2');
    assert.equal(T.g, 2);
    assert.ok(T.snare <= 2 + 1e-12, 'snare flash at most ×2 (+1.0)');
    assert.ok(T.bloomKick <= B.C.BLOOM_CAP && T.bloomKick >= B.beatTerms(1, k, s, h).bloomKick, 'bloom pump stronger, capped');
    assert.equal(T.hat, h, 'hats (4 a second) stay as today');
  }
  // the snare flash at g = 2: one 10 % rise per snare (2 a bar), far under 3 a second at 120-180 bpm
  const fps = 60, rises = [];
  let env = 0, prev = 0;
  for (let f = 0; f < 6 * fps; f++) {
    const t = f / fps, beat = Math.floor(t * 3), was = Math.floor((t - 1 / fps) * 3);   // 180 bpm
    env = f && beat !== was && beat % 2 === 1 ? 1 : env * Math.exp(-1 / fps / 0.12);   // the snare on beats 2 and 4
    const lum = 1 + 0.5 * B.beatTerms(2, 0, env, 0).snare;
    if (prev && lum > prev * 1.1) rises.push(t);
    prev = lum;
  }
  const perSec = Math.max(...[...Array(6).keys()].map(s => rises.filter(t => t >= s && t < s + 1).length));
  assert.ok(perSec <= 3, `snare flashes of 10 % or more: ${perSec} a second`);
});

// the backbeat hold (docs/done/CELLULAR_VIZ_BRIEF_LENIA_RISE.md, stage 2; option C, the user's ruling of 24 Dec): a pixel
// as the display shader builds it (06-lenia-effects.mjs: mass colour, ring-glow bloom at its base and pumped, the hat's
// sparkle, the snare's flash), then the hold
const Y = c => B.Y709.reduce((a, w, i) => a + w * c[i], 0), lin = c => c.map(v => { v = Math.min(1, Math.max(0, v)); return v >= 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; });
const add = (a, b) => a.map((v, i) => v + b[i]), mul = (a, k) => a.map(v => v * k);
function pixel({ mass, bloomCol, glowCol, base, pumped, snare, sparkle, w }) {
  const noPump = mul(add(mass, mul(bloomCol, base)), sparkle), pump = mul(add(mass, mul(bloomCol, pumped)), sparkle);
  const flashOf = c => add(mul(c, 1 + 0.5 * snare), mul(glowCol, snare));
  const both = flashOf(pump), flash = flashOf(noPump);
  return { noPump, pump, flash, both, out: w === 1 && snare > 0 && pumped > base ? B.backbeatHold(noPump, pump, flash, both) : both };   // the shader's guard
}
const COLS = [[0, 0, 0], [0.05, 0.02, 0.08], [0.3, 0.1, 0.4], [0.6, 0.5, 0.2], [0.9, 0.95, 1]];
function* pixels() {
  for (const mass of COLS) for (const bloomCol of COLS.slice(0, 4)) for (const glowCol of [[0, 0, 0], [0.1, 0.05, 0.2], [0.4, 0.2, 0.35]])
    for (const pumped of [0.6, 0.6000001, 0.9, 1.113, 2.4]) for (const snare of [0, 1e-6, 0.3, 0.56, 1, 2]) for (const sparkle of [0.85, 1, 1.15]) for (const w of [0, 1])
      yield { mass, bloomCol, glowCol, base: 0.6, pumped, snare, sparkle, w };
}

test('06 backbeat hold: off, no snare or no pump draws exactly as today; on, a backbeat adds no more light than its larger part', () => {
  let held = 0, n = 0;
  for (const p of pixels()) {
    const r = pixel(p); n++;
    if (p.w === 0 || p.snare === 0 || p.pumped === p.base) { assert.equal(r.out, r.both, 'w = 0, a kick alone or a snare alone: today\'s colour, the same object'); continue; }
    const y0 = Y(lin(r.noPump)), dF = Y(lin(r.flash)) - y0, dP = Y(lin(r.pump)) - y0, dFP = Y(lin(r.both)) - y0, m = Math.max(dF, dP);
    const yo = Y(lin(r.out)) - y0;
    if (r.out === r.both) { assert.ok(dFP <= m, 'untouched only when the pair adds no more than its larger part'); continue; }
    held++;
    assert.ok(Math.abs(yo - m) < 1e-9, `held to max(dF, dP): ${yo} against ${m}`);
    assert.ok(yo < dFP, 'never more light than today');
    assert.ok(yo >= Math.max(dF, dP) - 1e-9, 'never darker than either part alone');
    // the added light keeps its colour: in linear light it is today's added light, scaled by one factor in [0, 1]
    const l0 = lin(r.noPump), lb = lin(r.both), lo = lin(r.out), k = m / dFP;
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(lo[i] - (l0[i] + (lb[i] - l0[i]) * k)) < 1e-9, 'colour of the added light');
    assert.ok(r.out.every(v => v >= -1e-12 && v <= 1 + 1e-9), 'in range');
  }
  assert.ok(held > n / 6, `the hold acts on the backbeat pixels (${held} of ${n})`);
  // nothing else goes through it: the arguments are only true together
  const c = [[0, 0, 0], [0.5, 0.5, 0.5], [0.6, 0.6, 0.6], [0.9, 0.9, 0.9]];
  assert.ok(B.backbeatHold(...c)[0] < 0.9, 'a pair that adds more than its larger part is held');
  const d = [[0, 0, 0], [0.5, 0.5, 0.5], [0.6, 0.6, 0.6], [0.6, 0.6, 0.6]];
  assert.equal(B.backbeatHold(...d), d[3], 'a pair that adds no more than its larger part: today\'s colour');
});

test('06 backbeat hold: w is 1 from a frame where kick and snare land together until the next lone kick or snare', () => {
  const s = B.backbeatNew(), K = [{ lane: 'kick' }], S = [{ lane: 'snare' }], H = [{ lane: 'hat' }], KS = [{ lane: 'kick' }, { lane: 'hat' }, { lane: 'snare' }];
  assert.equal(B.backbeatStep(s, [], true), 0, 'no pair yet');
  assert.equal(B.backbeatStep(s, K, true), 0, 'a lone kick'); assert.equal(B.backbeatStep(s, S, true), 0, 'a lone snare');
  assert.equal(B.backbeatStep(s, KS, true), 1, 'the pair lands');
  for (let f = 0; f < 30; f++) assert.equal(B.backbeatStep(s, f % 8 ? [] : H, true), 1, 'held through the tails and the hats (no fade)');
  assert.equal(B.backbeatStep(s, K, true), 0, 'the next lone kick ends it'); assert.equal(B.backbeatStep(s, [], true), 0, 'and it stays 0');
  B.backbeatStep(s, KS, true); assert.equal(B.backbeatStep(s, S, true), 0, 'a lone snare ends it too');
  B.backbeatStep(s, [{ lane: 'kick' }], true); B.backbeatStep(s, [{ lane: 'snare' }], true); assert.equal(s.w, 0, 'a pair a frame apart is not a pair (same frame only)');
  assert.equal(B.backbeatStep(s, null, true), 0);
  assert.deepEqual(Object.keys(B.backbeatNew()).sort(), ['seen', 'w'], 'the state: the switch and the last onset seen, nothing else');
  // no beat (beat weight under ½, or the clock stopped): never held, whatever the hits; a pair is needed after it
  const n = B.backbeatNew();
  assert.equal(B.backbeatStep(n, KS, false), 0, 'a kick + snare in no-beat mode: not held');
  B.backbeatStep(n, KS, true); assert.equal(n.w, 1);
  assert.equal(B.backbeatStep(n, [], false), 0, 'no-beat mode starts: the hold ends at once');
  assert.equal(B.backbeatStep(n, [], true), 0, 'back on the beat side: still 0 until a new pair');
  assert.equal(B.backbeatStep(n, KS, true), 1);
});

test('06 backbeat hold: its hits come from the source the lanes follow (the clock, or audio-in\'s onsets live)', () => {
  const due = [{ lane: 'kick' }, { lane: 'snare' }];
  for (const src of ['clock', 'shared', undefined]) { const s = B.backbeatNew(); assert.equal(B.backbeatHits(s, src, () => [{ lane: 'snare', time: 9 }], due), due, `${src}: the clock's hits`); }
  // line: the onsets; each counts once, in the frame that first sees it
  const s = B.backbeatNew(), ev = [];
  const frame = () => B.backbeatHits(s, 'line', () => ev, due).map(h => h.lane).join('+');
  assert.equal(frame(), '', 'line, nothing heard: no hits, whatever the clock plays');
  ev.push({ lane: 'snare', time: 1.0 }); assert.equal(frame(), 'snare', 'a live lone snare');
  assert.equal(B.backbeatStep(B.backbeatNew(), [{ lane: 'snare' }], true), 0, 'is not held');
  assert.equal(frame(), '', 'seen once');
  ev.push({ lane: 'kick', time: 1.5 }, { lane: 'snare', time: 1.5 }); const both = frame();
  assert.equal(both, 'kick+snare', 'a live backbeat: kick and snare heard in one reading');
  const st = B.backbeatNew(); assert.equal(B.backbeatStep(st, [{ lane: 'kick' }, { lane: 'snare' }], true), 1, 'is held');
  ev.push({ lane: 'kick', time: 2.0 }); assert.equal(frame(), 'kick');
  ev.push({ lane: 'snare', time: 2.02 }); assert.equal(frame(), 'snare', 'heard a reading apart: two lone hits (same frame only, #588)');
  for (const src of ['mic', 'file:x.wav']) assert.deepEqual(B.backbeatHits(B.backbeatNew(), src, () => [{ lane: 'kick', time: 1 }], due).map(h => h.lane), ['kick'], `${src} is live`);
  // the audio clock's time can stand still across two frames (review #590): a hat heard in one frame and a kick + snare
  // with the same time stamp in the next; the hat must not hide them (each lane keeps its own last onset; hats left out)
  const h2 = B.backbeatNew(), ev2 = [], sw = B.backbeatNew();
  const step2 = () => { const hits = B.backbeatHits(h2, 'line', () => ev2, due); B.backbeatStep(sw, hits, true); return hits.map(h => h.lane).join('+'); };
  ev2.push({ lane: 'hat', time: 3.0 }); assert.equal(step2(), '', 'frame N: a hat only (not the switch\'s business)');
  ev2.push({ lane: 'kick', time: 3.0 }, { lane: 'snare', time: 3.0 }); assert.equal(step2(), 'kick+snare', 'frame N+1, same time stamp: the backbeat is found');
  assert.equal(sw.w, 1, 'and held');
  ev2.push({ lane: 'kick', time: 3.5 }); assert.equal(step2(), 'kick', 'the next lone kick'); assert.equal(sw.w, 0);
  // and a kick heard in frame N, a snare with the same time in frame N+1: two lone hits (one reading apart), not masked
  ev2.push({ lane: 'kick', time: 4.0 }); assert.equal(step2(), 'kick');
  ev2.push({ lane: 'snare', time: 4.0 }); assert.equal(step2(), 'snare', 'the snare is not hidden by the kick\'s time');
});

test('06 backbeat hold: the shader runs the rule 06-beat.js states (source check)', () => {
  const G = B.BACKBEAT_GLSL;
  // the scene injects the GLSL from 06-beat.js (one copy) and calls it only on a snare over a pumped bloom
  assert.match(SRC, /\n\/\/ @BACKBEAT_GLSL\n/, 'the display shader has the place for the GLSL');
  assert.match(SRC, /drawProg = program\(DRAW\.replace\('\/\/ @BACKBEAT_GLSL\\n', LeniaBeat\.BACKBEAT_GLSL \+ '\\n'\)\);/, 'and takes it from 06-beat.js at init');
  assert.match(SRC, /uniform float uBloomBase;/);
  assert.match(SRC, /vec3 noPump = col \+ baseColour\(0\.85\) \* smoothstep\(0\.03, 0\.35, v\.b\) \* uBloomBase \* 0\.6;\n  col \+= baseColour\(0\.85\) \* smoothstep\(0\.03, 0\.35, v\.b\) \* uBloom \* 0\.6;/,
    'the no-pump colour is today\'s bloom line at the base strength');
  assert.match(SRC, /col \*= sparkle;\n  noPump \*= sparkle;/, 'both take the hat\'s sparkle');
  assert.match(SRC, /vec3 pumpOnly = col;\n  col = col \* \(1\.0 \+ 0\.5 \* uSnare\) \+ palette\(0\.8\) \* glow \* 0\.7 \* uSnare;\n/, 'today\'s flash line, unchanged');
  assert.match(SRC, /if \(uBackbeat > 0\.0 && uSnare > 0\.0 && uBloom > uBloomBase\)\n    col = backbeatHold\(noPump, pumpOnly, noPump \* \(1\.0 \+ 0\.5 \* uSnare\) \+ palette\(0\.8\) \* glow \* 0\.7 \* uSnare, col\);/,
    'the flash alone is today\'s flash on the no-pump colour');
  assert.match(SRC, /gl\.uniform1f\(drawProg\.u\.uBloomBase, sentBloomBase\)/);
  assert.match(SRC, /const due = audio\.due\(BEAT_LANES\);/, 'this frame\'s hits');
  assert.match(SRC, /const bbHits = LeniaBeat\.backbeatHits\(backbeat, audio\.source, \(\) => audio\.events, due\);\n    const bbW = LeniaBeat\.backbeatStep\(backbeat, bbHits, beatSide && metronome\.playing\);/, 'the hits from the lanes\' source');
  assert.match(SRC, /get source\(\) \{ return audio\.source; \}, get events\(\) \{ return audio\.events; \}/, 'the adapter hands audio-in\'s source and onsets to the scene');
  assert.match(SRC, /const beatSide = L\.w >= 0\.5;[\s\S]{0,900}const bbW = LeniaBeat\.backbeatStep\(backbeat, bbHits, beatSide && metronome\.playing\);/,
    'w from this frame\'s hits, only on the beat side (the scene\'s own threshold) with the clock playing');
  assert.ok(SRC.indexOf('const bbW =') < SRC.indexOf('drawProg.u.uBackbeat, bbW'), 'w is ready before it is sent');
  assert.match(SRC, /if \(bbW !== sentBackbeat\) \{ sentBackbeat = bbW; gl\.uniform1f\(drawProg\.u\.uBackbeat, bbW\); \}/, 'w sent only when it changes');
  assert.match(SRC, /const bloomEff = params\.fxBloom \* \(params\.fxBloomBeat \? 1 \+ BT\.bloomKick : 1\);/, 'the pump as before; its base is fxBloom');
  // the beat lights are drawn after the hold (out of it: the user, 24 Dec)
  assert.ok(SRC.indexOf('col = backbeatHold(') < SRC.indexOf('if (uSpot.z > 0.0)'), 'the spot after the hold');
  // the GLSL and the JS: the same constants (clamp's 0 and 1, 1 / 2.4), the same guard, the same scale
  const nums = [...G.matchAll(/(?<![\w.])\d+\.\d+/g)].map(m => +m[0]).sort((a, b) => a - b);
  const want = [0, 1, 1, 1 + B.SRGB.A, 1 + B.SRGB.A, B.SRGB.A, B.SRGB.A, B.SRGB.PHI, B.SRGB.PHI, B.SRGB.GAMMA, B.SRGB.GAMMA, B.SRGB.CUT, B.SRGB.CUT_LIN, ...B.Y709].sort((a, b) => a - b);
  assert.deepEqual(nums, want, 'the GLSL\'s numbers are 06-beat.js\'s sRGB and Rec. 709 constants');
  assert.deepEqual(B.Y709, [0.2126, 0.7152, 0.0722], 'the gate\'s weights (qa/check-shared.mjs)');
  const QS = fs.readFileSync(new URL('../../../qa/check-shared.mjs', import.meta.url), 'utf8');
  assert.ok(QS.includes('mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(vec3(.04045), c))') && QS.includes('vec3(.2126,.7152,.0722)'), 'the gate decodes sRGB and weighs as the hold does');
  const JS = B.backbeatHold.toString();
  for (const [g, j] of [['if (!(dFP > m)) return both;', 'if (!(dFP > m)) return both;'], ['m = max(dF, dP)', 'm = Math.max(dF, dP)'],
    ['l0 + (lb - l0) * (m / dFP)', 'v + (lb[i] - v) * (m / dFP)'], ['dF = bbY(bbLin(flash)) - y0, dP = bbY(bbLin(pump)) - y0, dFP = bbY(lb) - y0', 'dF = yLin(flash.map(toLin)) - y0, dP = yLin(pump.map(toLin)) - y0, dFP = yLin(lb) - y0']]) {
    assert.ok(G.includes(g), `GLSL: ${g}`); assert.ok(JS.includes(j), `JS: ${j}`);
  }
});

// tools/lenia-ab.mjs (the A/B harness that measured the hold, #590) patches the scene in memory: each of its
// replacements must still find its place once, or its numbers would be from a scene that no longer exists
test('06 backbeat hold: the A/B harness still patches the scene (tools/lenia-ab.mjs)', async () => {
  const { patchScene, summarise } = await import('../../../tools/lenia-ab.mjs');
  const p = patchScene(SRC);
  assert.match(p, /uniform int uAB;/); assert.match(p, /if \(uAB == 0 && uBackbeat > 0\.0/); assert.match(p, /abFrame\(fbNext, /);
  // its sums on a made-up record: a backbeat at 11 s held, a lone kick at 11.5 s exact
  const fr = []; for (let t = 0; t <= 12000; t += 1000 / 60) { const bb = Math.abs(t - 11000) < 8, lk = Math.abs(t - 11500) < 8, held = t > 10990 && t < 11490;
    fr.push([t, 0, 0, held ? 1 : 0, bb ? 'kick+snare' : lk ? 'kick' : '', held ? 10 : 0, 0.3, held ? 0.25 : 0.3, 0.1, 0.1, 0.4, held ? 0.35 : 0.4, held ? 0.05 : 0]); }
  const out = summarise(fr).join('\n');
  assert.match(out, /differ with w = 0: 0/); assert.match(out, /lone kick: 1 hits .* peak A−B max 0\.0000 · window A−B max 0\.0000 · pixels that differ, max 0 /); assert.match(out, /backbeat: 1 hits .* peak A−B max 0\.0500/);
});
