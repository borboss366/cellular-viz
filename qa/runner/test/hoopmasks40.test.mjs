// 40 · Hoop Masks: the maths on experiments/40-hoop-masks-math.mjs (the paints at one lightness, the palettes, the
// repaint's front, the paint knob, whose bar it is, the kick's spring, the beat terms and their caps, the masks in the
// frame through the widest swing), the scene module against a stand-in WebGL2 context, and the scene host's contract
// (bootHost with stand-ins, through the module's HOST).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/40-hoop-masks-math.mjs';
import * as S from '../../../experiments/40-hoop-masks.mjs';
import { createScene, MACROS, TRIGGERS, CONTROLS, DETAIL, HOST } from '../../../experiments/40-hoop-masks.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';
import { checkControls, resolveMap } from '../../../experiments/host/map.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('40-hoop-masks.mjs'), MATH = read('40-hoop-masks-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// ---------------------------------------------------------------- paint
test('40 paint: every hue at one Oklab lightness, in the gamut; a repaint changes the hue, not the light', () => {
  const Ys = [];
  for (let h = 0; h < 1; h += 1 / 64) {
    const c = M.paintOf(h), [L, a, b] = M.linearToOklab(c);
    assert.ok(c.every(v => v >= 0 && v <= 1), `hue ${h}: in the gamut`);
    assert.ok(close(L, M.PAINT.L, 2e-3), `hue ${h}: L ${L}`);
    assert.ok(Math.hypot(a, b) > 0.09, `hue ${h}: still a colour (chroma ${Math.hypot(a, b).toFixed(3)})`);
    Ys.push(lum(c));
  }
  // relative luminance (what the light gates measure) moves little round the wheel
  assert.ok(Math.max(...Ys) / Math.min(...Ys) < 1.6, `luminance ${Math.min(...Ys).toFixed(3)} … ${Math.max(...Ys).toFixed(3)}`);
  const acc = M.linearToOklab(M.paintOf(0.3, M.PAINT.ACCENT_L, M.PAINT.ACCENT_C));
  assert.ok(close(acc[0], M.PAINT.ACCENT_L, 2e-3), 'the accent is the pale clay');
});

test('40 palettes: four paints, the halves far apart on the wheel, seeded, a new one each repaint; the section moves the hue', () => {
  const hueOf = c => { const [, a, b] = M.linearToOklab(c); return (Math.atan2(b, a) / (2 * Math.PI) + 1) % 1; };
  for (let seed = 1; seed < 20; seed++) for (let mk = 0; mk < 3; mk++) for (let n = 0; n < 6; n++) {
    const p = M.paletteOf(seed, mk, n, 0.2);
    assert.equal(p.length, 4);
    const d = Math.abs(hueOf(p[0]) - hueOf(p[1])), dd = Math.min(d, 1 - d);
    assert.ok(dd > 0.3, `seed ${seed} mask ${mk} n ${n}: the halves only ${dd.toFixed(2)} apart`);
    assert.notDeepEqual(p, M.paletteOf(seed, mk, n + 1, 0.2), 'a repaint is a new colour');
  }
  assert.deepEqual(M.paletteOf(4, 1, 3, 0.5), M.paletteOf(4, 1, 3, 0.5));
  assert.equal(M.sectionOf(63.9, 4), 0); assert.equal(M.sectionOf(64, 4), 1);
  assert.ok(close(M.sectionHue(64, 4, 1), (M.sectionHue(0, 4, 1) + M.SECTION.STEP) % 1, 1e-12));
  assert.equal(M.sectionHue(10, 4, 1), M.sectionHue(50, 4, 1), 'one hue for the whole section');
});

test('40 repaint: the front runs out from the face in its time, the next waits for it; a kick front ends inside the beat', () => {
  const a = M.paletteOf(1, 0, 0, 0), b = M.paletteOf(1, 0, 1, 0), c = M.paletteOf(1, 0, 2, 0);
  const P = M.paintCreate(a);
  assert.ok(M.paintDone(P) && P.from === P.to);
  assert.equal(M.paintStart(P, b, 0.3), true); assert.equal(P.front, 0); assert.equal(P.from, a); assert.equal(P.to, b);
  assert.equal(M.paintStart(P, c, 0.3), false, 'a repaint waits for the last one');
  M.paintStep(P, 0.15); assert.ok(close(P.front, M.FRONT.MAX / 2, 1e-9));
  M.paintStep(P, 0.2); assert.ok(M.paintDone(P) && P.front === M.FRONT.MAX, 'done, and it stops at the hoops');
  assert.equal(M.paintStart(P, c, 0.3), true); assert.equal(P.from, b, 'from what it was'); assert.equal(P.n, 2);
  for (const bpm of [60, 120, 140, 180, 240]) assert.ok(M.kickDur(bpm) <= 0.7 * 60 / bpm + 1e-12 && M.kickDur(bpm) <= M.FRONT.KICK_S, `${bpm} bpm`);
  assert.ok(M.kickDur(120) <= 0.05, 'abrupt on the beat (the user, 17 Dec): three frames at most');
  assert.equal(M.kickDur(undefined), M.FRONT.KICK_S);
  assert.ok(M.FRONT.MAX > 0.54 + 0.03, 'the front passes the inner hoop');
});

test('40 paint knob and whose bar: once a bar … every other beat (the default, the user 17 Dec) … every beat; left, middle, right, middle', () => {
  assert.deepEqual(M.paintEvery(0), { every: 4, all: true });
  assert.deepEqual(M.paintEvery(0.5), { every: 2, all: true });
  assert.deepEqual(M.paintEvery(undefined), M.paintEvery(0.5));
  assert.deepEqual(M.paintEvery(1), { every: 1, all: true });
  assert.deepEqual([0, 4, 8, 12, 16, 19.9].map(b => M.activeMask(b, 4)), [0, 1, 2, 1, 0, 0]);
  assert.equal(M.activeMask(-3, 4), 0);
});


// ---------------------------------------------------------------- a mask's life
test('40 life: a splash on a downbeat, the mask grows out of it in a beat, lives two bars, bursts in a beat; a splash every bar', () => {
  const mk = { ...M.masksOf(1)[1], x: 0.2, y: -0.1, s: 0.5 }, off = mk.off;
  const at = u => M.lifeOf(off + u, 4, mk);
  const seen = [];
  for (let u = 0; u < M.LIFE.BEATS; u += 0.05) { const p = at(u).phase; if (seen[seen.length - 1] !== p) seen.push(p); }
  assert.deepEqual(seen, ['splash', 'hold', 'live', 'burst', 'empty']);
  assert.equal(at(-1e-6).phase, 'empty'); assert.equal(at(0).phase, 'splash', 'the splash hits on the downbeat');
  assert.equal(off % 4, 0, 'on a downbeat');
  const hit = at(0);
  assert.ok(hit.splash.blob === 1 && hit.splash.mode === 1 && hit.splash.R > 0.5 * mk.s, 'all at once, a full blob');
  let prev = -1;
  for (let u = 0; u < M.LIFE.BLOOM_BEATS; u += 0.05) { const L = at(u); assert.ok(L.reveal >= prev && L.splash); prev = L.reveal; }
  assert.ok(at(M.LIFE.BLOOM_BEATS - 0.01).splash.blob < 0.01, 'the splash has soaked in within a beat');
  assert.equal(at(M.LIFE.BLOOM_BEATS).reveal, 1);
  assert.equal(at(M.LIFE.BLOOM_BEATS).live, false, 'a beat in its splash colour');
  assert.equal(at(M.LIFE.HOLD_BEATS).live, true);
  const e = M.LIFE.END_BEATS, b0 = at(e);
  assert.ok(b0.phase === 'burst' && b0.splash.mode === 2 && b0.splash.blob === 1, 'it bursts on its beat');
  assert.ok(at(e + 0.45).reveal === 0, 'the mask is gone in under half a beat');
  assert.equal(at(e + M.LIFE.BURST_BEATS).phase, 'empty');
  assert.equal(at(M.LIFE.BEATS - 0.01).g + 1, at(M.LIFE.BEATS + 0.01).g, 'then a new life');
  // across the seven masks a splash lands every beat or two, on the beat
  const ms = M.masksOf(1);
  for (let b = 0; b < 24; b += 2) assert.ok(ms.some(m => [b, b + 1].some(x => M.lifeOf(x + 0.01, 4, m).phase === 'splash' && M.lifeOf(x - 0.01, 4, m).phase !== 'splash')), `a splash at beat ${b} or ${b + 1}`);
  assert.ok(ms.every(m => Number.isInteger(m.off)), 'each on a beat');
});

test('40 lives: at every moment at least four of the seven masks are whole and one can be repainted', () => {
  const ms = M.masksOf(1);
  for (let b = 0; b < 3 * M.LIFE.BEATS; b += 0.1) {
    const L = ms.map(mk => M.lifeOf(b, 4, mk));
    assert.ok(L.filter(x => x.reveal === 1).length >= 4, `beat ${b.toFixed(1)}: ${L.map(x => x.phase)}`);
    assert.ok(L.some(x => x.live), `beat ${b.toFixed(1)}: none to repaint`);
  }
});

test('40 lives: each life its own mask and splash colour, any hue; the splash\'s paint is the mask\'s first paint', () => {
  const mk = M.masksOf(3)[0], styles = Array.from({ length: 40 }, (_, g) => M.styleOf(3, mk, g));
  assert.ok(new Set(styles.map(s_ => `${s_.spokes}${s_.eyes}${s_.mouth}`)).size >= 6, 'the masks differ from life to life');
  const hues = styles.map(s_ => s_.hue);
  for (const q of [0, 0.25, 0.5, 0.75]) assert.ok(hues.some(h => h >= q && h < q + 0.25), `a drop in each quarter of the wheel (${q})`);
  assert.deepEqual(M.styleOf(3, mk, 5), M.styleOf(3, mk, 5));
  const p = M.dropPalette(0.6);
  assert.deepEqual(p[0], p[1]); assert.deepEqual(p[0], p[2]); assert.deepEqual(p[0], M.paintOf(0.6));
});


test('40 flow: the colours turn all the time at their lightness, an eighth of the wheel a bar by default; the kick pushes them on, capped', () => {
  assert.deepEqual([0, 0.5, 1].map(M.flowRate), M.FLOW.RATE); assert.equal(M.flowRate(undefined), M.FLOW.RATE[1]);
  const F = M.flowCreate();
  for (let f = 0; f < 120; f++) M.flowStep(F, 1 / 60, 2, 4, M.flowRate(0.5), 0);
  assert.ok(close(F.turns, M.FLOW.RATE[1], 1e-9), `one bar at 120 bpm: ${F.turns}`);
  const K = M.flowCreate(); M.flowStep(K, 1 / 60, 2, 4, 0.25, 1);
  let t = 0; for (let f = 0; f < 180; f++) M.flowStep(K, 1 / 60, 2, 4, 0, 0), t++;
  assert.ok(K.turns > 0.03 && K.turns < M.FLOW.KICK_CAP + 0.01, `a kick turns it on by ${K.turns.toFixed(3)}`);
  assert.ok(K.kv < 1e-3, 'and the push dies away');
  const G = M.flowCreate(); M.flowStep(G, 1 / 60, 2, 4, 0, 99); assert.ok(G.kv * M.FLOW.DECAY_S <= M.FLOW.KICK_CAP + 1e-12, 'capped');
  for (let h = 0; h < 1; h += 0.1) for (const tr of [0.13, 0.5, 0.77]) {
    const c = M.paintOf(h), r = M.hueTurn(c, tr), [L] = M.linearToOklab(r);
    assert.ok(Math.abs(L - M.PAINT.L) < 0.03, `hue ${h.toFixed(1)} turned ${tr}: L ${L.toFixed(3)}`);
  }
});


test('40 pop: every repaint snaps the mask\'s size out and back (a spring), capped, settled within half a second', () => {
  const S_ = M.springCreate(); S_.v += M.POP.IMPULSE;
  let peak = 0, tPeak = 0;
  for (let f = 1; f <= 60; f++) { M.popStep(S_, 1 / 60); if (S_.x > peak) { peak = S_.x; tPeak = f / 60; } }
  assert.ok(peak > 0.06 && peak <= M.POP.CAP && tPeak < 0.08, `pop ${peak.toFixed(3)} at ${tPeak.toFixed(3)} s`);
  assert.ok(Math.abs(S_.x) < 0.01, 'settled');
  assert.ok(M.popScale({ x: M.POP.CAP }) <= 1.06 + 1e-12, 'at most 6 % larger');
});


test('40 spin: every mask turns, in turn each way, the small ones faster; the kick throws it on and it settles; its own knob', () => {
  const ms = M.masksOf(1), big = { ...ms[0], s: 0.8 }, small = { ...ms[2], s: 0.2 };
  assert.notEqual(M.spinDir(ms[0]), M.spinDir(ms[1]), 'neighbours turn opposite ways');
  const turn = (mk, mul, sec, kick = 0, dt = 1 / 60) => { const S_ = M.spinCreate(); M.spinStep(S_, dt, mk, mul, kick); for (let f = 1; f < sec / dt; f++) M.spinStep(S_, dt, mk, mul, 0); return S_; };
  const top = M.spinMul(1), a = turn(big, top, 8);
  // the knob's top is 17 Dec's speed (0.125 turns a second for a big mask), the default a third of it
  assert.ok(Math.abs(Math.abs(a.a) / (2 * Math.PI) - 0.125 * 8) < 0.01, `at the top a big mask turns ${(a.a / (2 * Math.PI)).toFixed(2)} in 8 s, as on 17 Dec`);
  const d = turn(big, M.spinMul(0.5), 8);
  assert.ok(Math.abs(Math.abs(d.a) / Math.abs(a.a) - 1 / 3) < 0.01, `the default a third as fast: ${(d.a / (2 * Math.PI)).toFixed(3)} turns in 8 s`);
  assert.ok(Math.abs(turn(small, 1, 4).a) > Math.abs(turn(big, 1, 4).a) * 2, 'the small ones faster');
  assert.equal(turn(big, M.spinMul(0), 4, 1).a, 0, 'spin 0: no turn at all, the kick neither');
  const k = turn(big, top, 3, 1), n = turn(big, top, 3, 0);
  assert.ok(Math.abs(k.a) - Math.abs(n.a) > 2 * Math.PI * 0.15, `at the top a kick throws it on by ${((Math.abs(k.a) - Math.abs(n.a)) / (2 * Math.PI)).toFixed(2)} of a turn, as on 17 Dec`);
  const kd = turn(big, 1, 3, 1), nd = turn(big, 1, 3, 0), push = (Math.abs(kd.a) - Math.abs(nd.a)) / (Math.abs(k.a) - Math.abs(n.a));
  assert.ok(Math.abs(push - 1 / 3) < 0.01, `at the default the kick's push a third too: ${push.toFixed(3)}`);
  assert.ok(Math.abs(k.v) < 0.01, 'and the push dies away');
  assert.ok(Math.abs(turn(big, 1, 4, 1, 1 / 30).a - turn(big, 1, 4, 1, 1 / 120).a) < 0.03, 'the same at 30 and 120 fps');
  assert.deepEqual([0, 0.25, 0.5, 0.75, 1, undefined].map(M.spinMul), [0, 0.5, 1, 2, 3, 1]);
});

test('40 drift: each life its own slow velocity, any way; the masks cross a good share of the frame in a few seconds', () => {
  const vs = [];
  for (let g = 0; g < 200; g++) { const s = 0.16 + 0.44 * ((g * 37) % 100) / 100, v = M.driftOf(1, g % 7, g, s); vs.push({ s, sp: Math.hypot(v.vx, v.vy), a: Math.atan2(v.vy, v.vx) }); }
  assert.ok(vs.every(v => v.sp >= 0.1 && v.sp <= 0.5), `speeds ${Math.min(...vs.map(v => v.sp)).toFixed(2)} … ${Math.max(...vs.map(v => v.sp)).toFixed(2)} units a second`);
  const q = [0, 1, 2, 3].map(k => vs.filter(v => Math.floor(((v.a / (2 * Math.PI)) + 1) % 1 * 4) === k).length);
  assert.ok(q.every(n => n > 25), `every way: ${q.join(' ')}`);
  const sm = vs.filter(v => v.s < 0.25), lg = vs.filter(v => v.s > 0.5), mean = a => a.reduce((x, v) => x + v.sp, 0) / a.length;
  assert.ok(mean(sm) > mean(lg) * 1.5, 'the small ones quicker');
  assert.deepEqual(M.driftOf(3, 2, 9, 0.3), M.driftOf(3, 2, 9, 0.3), 'seeded');
  assert.notDeepEqual(M.driftOf(3, 2, 9, 0.3), M.driftOf(3, 2, 10, 0.3), 'a new life, a new way');
  // a mask moves: in its two-bar life at 120 bpm (4 s) a typical one travels a fair share of the frame's height
  const pl = { x: 0, y: 0, s: 0.3 }, v = M.driftOf(1, 0, 0, 0.3), p = M.driftAt(pl, v, 4);
  assert.ok(Math.hypot(p.x, p.y) > 0.5, `moved ${Math.hypot(p.x, p.y).toFixed(2)} in 4 s`);
  const p0 = M.driftAt({ x: 0.4, y: -0.2, s: 0.3 }, v, 0);
  assert.ok(close(p0.x, 0.4, 1e-12) && close(p0.y, -0.2, 1e-12), 'it starts where placeLife put it');
});

test('40 drift: the bounce keeps every mask\'s whole reach (feathers, pop, stretch, bob, swing) in the frame, over a long run at any frame rate', () => {
  // the worst the pose can do to a mask's extent, from poseOf and the shader's squash
  const extent = (c, s, bob, ang, pop) => {
    const p = M.poseOf({ x: c.x, y: c.y, s }, ang, bob), r = M.MASK_R * s * pop;
    return { x0: p.x - r * (1 + p.squash), x1: p.x + r * (1 + p.squash), y0: p.y - r * (1 - p.squash), y1: p.y + r * (1 - p.squash) };
  };
  for (const dt of [1 / 30, 1 / 60, 1 / 144, 0.1]) {
    for (let g = 0; g < 60; g++) {
      const pl = M.placeLife(2, g % 7, g, []), v = M.driftOf(2, g % 7, g, pl.s);
      for (let t = 0; t < 60; t += dt) {
        const c = M.driftAt(pl, v, t);
        for (const bob of [-M.BOUNCE.CAP, 0, M.BOUNCE.CAP]) for (const ang of [-M.SWAY.TOP, M.SWAY.TOP]) {
          const e = extent(c, pl.s, bob, ang, M.POP_MAX);
          assert.ok(e.x0 >= -16 / 9 - 1e-9 && e.x1 <= 16 / 9 + 1e-9 && e.y0 >= -1 - 1e-9 && e.y1 <= 1 + 1e-9, `life ${g} at ${t.toFixed(2)} s (dt ${dt.toFixed(3)}): out of the frame ${JSON.stringify(e)}`);
        }
      }
    }
  }
  // it reflects: the velocity flips at the border and the mask comes back (no sticking at a wall)
  const pl = { x: 0, y: 0, s: 0.3 }, B = M.driftBox(0.3), v = { vx: 0.3, vy: 0 };
  const tHit = B.X / 0.3;
  assert.ok(Math.abs(M.driftAt(pl, v, tHit).x - B.X) < 1e-9, 'reaches the border');
  assert.ok(Math.abs(M.driftAt(pl, v, tHit + 1).x - (B.X - 0.3)) < 1e-9, 'and comes back at the same speed');
  assert.ok(Math.abs(M.driftAt(pl, v, tHit + 4 * B.X / 0.3).x - B.X) < 1e-9, 'back and forth, the same path every crossing');
  assert.ok(Math.abs(M.driftAt(pl, { vx: -0.3, vy: 0 }, tHit).x + B.X) < 1e-9, 'the other border too');
  // every size placeLife draws has room to move both ways
  for (const s of [M.PLACE.S[0], 0.3, M.PLACE.S[1]]) { const b = M.driftBox(s); assert.ok(b.X > 0.5 && b.Y > 0.05, `size ${s}: room ${b.X.toFixed(2)} × ${b.Y.toFixed(2)}`); }
});

test('40 bounce: way more bouncy: a kick drops and squashes the mask, it springs up and stretches, each mask its own rate', () => {
  const S_ = M.springCreate(); M.springKick(S_, 1);
  let hi = 0, lo = 0;
  for (let f = 0; f < 120; f++) { M.springStep(S_, 1 / 60); hi = Math.max(hi, S_.x); lo = Math.min(lo, S_.x); }
  assert.ok(hi > 0.25 && lo < -0.08, `down ${hi.toFixed(2)}, up ${lo.toFixed(2)}`);
  const mk = { ...M.masksOf(1)[1], s: 0.82 }, down = M.poseOf(mk, 0, hi), up = M.poseOf(mk, 0, lo);
  assert.ok(mk.y - down.y > 0.06 && up.y > mk.y + 0.02, `it travels: ${(mk.y - down.y).toFixed(3)} down, ${(up.y - mk.y).toFixed(3)} up`);
  assert.ok(down.squash > 0.1 && up.squash < 0, 'squashed going down, stretched going up');
  const hz = M.masksOf(1).map(M.bounceHz);
  assert.ok(new Set(hz.map(h => h.toFixed(3))).size === hz.length && hz.every(h => Math.abs(h - M.BOUNCE.FREQ_HZ) <= M.BOUNCE.SPREAD_HZ), 'out of step');
});

// ---------------------------------------------------------------- the kick
test('40 bob: a kick drops the masks and flings the feathers within 0.15 s, they rebound and settle; capped; a long frame is safe', () => {
  const S_ = M.springCreate(); M.springKick(S_, 1);
  let peak = 0, tPeak = 0, low = 0;
  for (let f = 1; f <= 150; f++) { M.springStep(S_, 1 / 60); if (S_.x > peak) { peak = S_.x; tPeak = f / 60; } low = Math.min(low, S_.x); }
  assert.ok(tPeak > 0.04 && tPeak < 0.15, `peaks at ${tPeak} s`);
  assert.ok(peak > 0.1 && peak <= M.BOUNCE.CAP, `bob ${peak}`);
  assert.ok(low < -0.02, `it rebounds (${-low})`);
  assert.ok(Math.abs(S_.x) < 0.01, `settled after 2.5 s: ${S_.x}`);
  const B = M.springCreate(); for (let i = 0; i < 20; i++) M.springKick(B, 3);
  M.springStep(B, 0.1); assert.ok(Math.abs(B.x) <= M.BOUNCE.CAP && Number.isFinite(B.v));
});

test('40 beat terms: g 1 as built, g 0 nothing, capped up to g 3; no-beat onsets', () => {
  assert.deepEqual(M.beatTerms(1), { g: 1, kick: M.BEAT.KICK });
  assert.deepEqual(M.beatTerms(0), { g: 0, kick: 0 });
  assert.equal(M.beatTerms(3).kick, M.BEAT.KICK_CAP); assert.deepEqual(M.beatTerms(99), M.beatTerms(3));
  assert.deepEqual(M.beatTerms(undefined), M.beatTerms(1));
  let on = 0; const O = M.onsetCreate();
  for (let f = 0; f < 600; f++) if (M.energyOnset(O, 0.9 * Math.exp(-(f % 30) / 9), f / 60)) on++;
  assert.equal(on, 20);
});

// ---------------------------------------------------------------- the masks
test('40 masks: seven, seeded styles, each on its own beat; no cords', () => {
  const ms = M.masksOf(1);
  assert.equal(ms.length, M.OFFSETS.length);
  for (const mk of ms) assert.ok([10, 12, 14].includes(mk.spokes) && [0, 1].includes(mk.eyes) && [0, 1].includes(mk.mouth));
  assert.equal(new Set(ms.map(m => m.off)).size, ms.length);
  assert.deepEqual(M.masksOf(7), M.masksOf(7));
  assert.equal('pivot' in M.poseOf(ms[0], 0.1, 0), false, 'no pivot, no cord');
  assert.ok(!/uCord|the cord comes down/.test(SCENE), 'the shader draws no cords');
});

test('40 places: every life its own size, from small to large, and its own place anywhere, its reach in the frame and clear of the others', () => {
  const sizes = [], xs = [];
  for (let g = 0; g < 300; g++) {
    const p = M.placeLife(3, g % 7, g, []);
    assert.ok(p.ok && p.s >= M.PLACE.S[0] && p.s <= M.PLACE.S[1]);
    const r = M.reachOf(p.s);
    assert.ok(Math.abs(p.x) + r.x <= 16 / 9 + 1e-9 && Math.abs(p.y) + r.y <= 1 + 1e-9, `life ${g}: its whole reach in the frame`);
    sizes.push(p.s); xs.push(p.x);
  }
  assert.ok(sizes.filter(x => x < 0.3).length > 60 && sizes.filter(x => x > 0.45).length > 15, 'small ones and large ones, more small');
  assert.ok(xs.filter(x => x < -0.8).length > 30 && xs.filter(x => x > 0.8).length > 30 && xs.filter(x => Math.abs(x) < 0.4).length > 30, 'anywhere across the frame');
  // clear of the masks already there
  const others = [{ x: -1, y: 0.2, s: 0.7 }, { x: 0.9, y: -0.3, s: 0.6 }, { x: 0.1, y: 0.6, s: 0.3 }];
  for (let g = 0; g < 100; g++) {
    const p = M.placeLife(5, 1, g, others);
    if (p.ok) for (const o of others) assert.ok(Math.hypot(p.x - o.x, p.y - o.y) > M.PLACE.REACH * (p.s + o.s) + M.PLACE.MARGIN - 1e-9);
  }
  assert.deepEqual(M.placeLife(4, 2, 9, others), M.placeLife(4, 2, 9, others), 'seeded');
  const full = [{ x: 0, y: 0, s: 3 }];
  assert.equal(M.placeLife(1, 0, 0, full).ok, false, 'no room: the life stays empty');
});

test('40 sway: the knob\'s ends (still … wide), one swing in two bars, half in silence, each mask out of step', () => {
  assert.equal(M.swayAmp(0), 0); assert.equal(M.swayAmp(0.5), M.SWAY.MID); assert.equal(M.swayAmp(1), M.SWAY.TOP); assert.equal(M.swayAmp(undefined), M.SWAY.MID);
  const [a, b] = M.masksOf(1);
  assert.ok(close(M.swingOf(1.3, 4, a, 0.1), M.swingOf(9.3, 4, a, 0.1), 1e-12), 'two bars a swing');
  assert.ok(close(M.swingOf(1.3, 4, a, 0.1, 0), M.SWAY.SILENT * M.swingOf(1.3, 4, a, 0.1, 1), 1e-12));
  assert.notEqual(M.swingOf(1.3, 4, a, 0.1), M.swingOf(1.3, 4, b, 0.1));
  const p = M.poseOf(a, 0, 0); assert.ok(close(p.x, a.x) && close(p.y, a.y), 'at rest it hangs where the layout puts it');
  assert.ok(M.poseOf(a, 0, 0.2).y < p.y, 'the bob drops it');
});

// ---------------------------------------------------------------- the scene module
function fakeGL() {
  const live = new Set(), calls = {};
  const C = { COMPILE_STATUS: 1, LINK_STATUS: 2, ACTIVE_UNIFORMS: 3, FRAMEBUFFER_COMPLETE: 36053, TEXTURE0: 33984 };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      if (k.startsWith('create')) return () => { const o = { kind: k.slice(6) }; live.add(o); return o; };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (p === C.ACTIVE_UNIFORMS ? 0 : true);
      if (k === 'checkFramebufferStatus') return () => C.FRAMEBUFFER_COMPLETE;
      if (k === 'getExtension') return () => ({});
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls };
}
// n frames at 120 bpm, 60 fps; the clock's kick on every beat, as the host passes them
function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, energy = () => ({ kick: 0, level: 0, bands: {} }), ctl = {}, kicks = true, each = null } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [(beats - Math.floor(beats)) * 0.5] : [];
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, paint: 0.5, sway: 0.5, intensity: 1, ...ctl } });
    if (each) each(f);
  }
  return sc.qa.metrics;
}

test('40 scene: every other beat a repaint of every living mask (once a second at 120 bpm), a bob, no-beat, silence repaints slowly, a seek is no kick; dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  // every frame: a new life lands clear of the masks where they are now (they may drift over each other later), every
  // mask's reach is in the frame, the masks move; over the run the sizes vary (no fixed big one in the middle)
  const seenS = new Set(), lastG = [], lastXY = [];
  let moved = 0, placed = 0;
  let m = run(sc, 64 * 30 + 1, { beats0: 0.5, each: f => {
    const ps = sc.qa.view.places;
    ps.forEach((p, i) => {
      if (p.g !== lastG[i]) {
        lastG[i] = p.g; placed++;
        // (the first frame lands mid-life, already drifted: only the lives that start in the run)
        if (f > 0 && p.on) for (const [j, o] of ps.entries()) if (j !== i && o.on) assert.ok(Math.hypot(p.x0 - o.x, p.y0 - o.y) > 0.68 * (p.s + o.s), `a new life lands on a mask at beat ${sc.qa.view.beats.toFixed(2)}`);
      } else if (p.on && lastXY[i]) moved = Math.max(moved, Math.hypot(p.x - lastXY[i][0], p.y - lastXY[i][1]) * 60);
      const r = M.reachOf(p.s);
      assert.ok(Math.abs(p.x) + r.x <= 16 / 9 + 1e-9 && Math.abs(p.y) + r.y <= 1 + 1e-9, `mask ${i} out of the frame at beat ${sc.qa.view.beats.toFixed(2)}`);
      lastXY[i] = [p.x, p.y];
      if (p.on) seenS.add(p.s.toFixed(2));
    });
  } });
  assert.ok(placed > 20, `lives placed: ${placed}`);
  assert.ok(moved > 0.1 && moved < 0.6, `the masks drift: up to ${moved.toFixed(2)} units a second`);
  assert.ok(seenS.size > 12 && Math.min(...[...seenS].map(Number)) < 0.3 && Math.max(...[...seenS].map(Number)) > 0.45, `sizes: ${[...seenS].join(' ')}`);
  assert.equal(calls.drawArrays, 2 * (64 * 30 + 1), 'the scene pass and the final pass');
  assert.equal(m.kicks, 64); assert.equal(m.masks, M.OFFSETS.length);
  assert.equal(m.kickRepaints, 32, 'every other beat at the default: 32 in 64 beats, once a second at 120 bpm');
  assert.ok(m.bobPeak > 0.1 && m.bobPeak <= M.BOUNCE.CAP, `bob ${m.bobPeak}`);
  assert.ok(m.popPeak > 0.05, `the repaints pop the masks: ${m.popPeak}`);
  assert.equal(m.hueTurns, 1, 'a new section at beat 64, a new hue');
  assert.ok(m.births >= 3 && m.deaths >= 3, `masks born from drops and gone again: ${m.births} births, ${m.deaths} deaths`);
  // no-beat: the music's own kicks repaint
  const r0 = m.repaints;
  m = run(sc, 300, { t0: 40, beats0: 100, w: 0, kicks: false, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  // (the seek into this run is no kick, and 8 s have passed, so a slow repaint holds that mask's paint for 1.6 s)
  assert.ok(m.kicksFromEnergy >= 9 && m.repaints - r0 >= 7, `energy kicks ${m.kicksFromEnergy}, repaints ${m.repaints - r0}`);
  // silence: one slow repaint every 8 s, the bob at rest
  const i0 = m.idleRepaints;
  m = run(sc, 60 * 30, { t0: 60, beats0: 120, w: 0, kicks: false });
  assert.ok(m.idleRepaints - i0 >= 3 && m.idleRepaints - i0 <= 4, `silence: ${m.idleRepaints - i0} slow repaints in 30 s`);
  assert.ok(Math.abs(m.bob) < 0.01 && m.act < 0.1);
  // a clock jump (forceDrop): no bob from it
  run(sc, 2, { t0: 100, beats0: 300, kicks: false }); m = run(sc, 2, { t0: 101, beats0: 4000 });
  assert.ok(Math.abs(m.bob) < 0.01, 'a seek is not a kick');
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('40 scene: the drift is the same at 30 and 120 fps, and ?qaLifeAt holds every mask still where it is (a still reproduces)', () => {
  const { gl } = fakeGL();
  const at = (fps, secs, ctl = {}, seed = 4, bpm = 120) => {
    const sc = createScene(); sc.init(gl, { width: 960, height: 540, seed });
    for (let f = 0; f <= secs * fps; f++) { const t = f / fps; sc.frame({ t, beats: 0.5 + bpm / 60 * t, bpb: 4, bpm, now: t * 1000, kicks: [], beatWeight: 1, energy: { kick: 0, level: 0, bands: {} }, controls: { paint: 0.5, sway: 0.5, spin: 0.5, ...ctl } }); }
    const v = sc.qa.view.places.map(p => [p.x, p.y, p.s]); sc.dispose(); return v;
  };
  // (review #576: the new lives' places once depended on the frame rate; every seed, two tempos, past several births)
  for (let seed = 1; seed <= 20; seed++) for (const [fa, fb, bpm, secs] of [[30, 120, 120, 12], [60, 144, 128, 14]]) {
    const a = at(fa, secs, {}, seed, bpm), b = at(fb, secs, {}, seed, bpm);
    a.forEach((p, i) => assert.ok(Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < 1e-6 && Math.abs(p[2] - b[i][2]) < 1e-12, `seed ${seed}, ${bpm} bpm, mask ${i}: ${p} at ${fa} fps, ${b[i]} at ${fb}`));
  }
  const h1 = at(60, 1, { qaLifeAt: 6 }), h2 = at(60, 5, { qaLifeAt: 6 });
  assert.deepEqual(h1, h2, 'held: the same picture after 1 s and after 5 s');
  // a seek inside a life (review #576): the drift lands where a run from the start of that life would be
  const seek = (beatsA, beatsB) => {
    const sc = createScene(); sc.init(gl, { width: 960, height: 540, seed: 4 });
    const fr = (t, beats) => sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: [], beatWeight: 1, energy: { kick: 0, level: 0, bands: {} }, controls: {} });
    fr(0, beatsA); fr(1 / 60, beatsA + 1 / 30); fr(2 / 60, beatsB);
    const v = sc.qa.view.places.map(p => [p.x, p.y]); sc.dispose(); return v;
  };
  // mask 0's life runs from beat 12 to 24: a jump from 13 to 19 and a straight start at 19 agree for it
  const j = seek(13, 19), d = seek(19 - 1 / 15, 19);
  assert.ok(Math.hypot(j[0][0] - d[0][0], j[0][1] - d[0][1]) < 1e-6, `after a 6-beat seek mask 0 is at ${j[0]}, from a fresh start ${d[0]}`);
  // a jump of several lives (forceDrop, beat 3 to 64; review #576 round 2): every mask as from a fresh start there, not
  // placed against the masks of before the jump
  for (let seed = 1; seed <= 10; seed++) {
    const go = pairs => {
      const sc = createScene(); sc.init(gl, { width: 960, height: 540, seed });
      pairs.forEach(([t, beats]) => sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: [], beatWeight: 1, energy: { kick: 0, level: 0, bands: {} }, controls: {} }));
      const v = sc.qa.view.places.map(p => [p.x, p.y, p.s]); sc.dispose(); return v;
    };
    const jumped = go([[0, 3], [1 / 60, 3 + 1 / 30], [2 / 60, 64]]), fresh = go([[2 / 60, 64]]);
    jumped.forEach((p, i) => assert.ok(Math.hypot(p[0] - fresh[i][0], p[1] - fresh[i][1]) < 1e-6 && p[2] === fresh[i][2], `seed ${seed} mask ${i}: ${p} after the jump, ${fresh[i]} fresh`));
  }
});

test('40 scene: every mask turns by its life\'s own size, the small ones faster (the user, 24 Dec)', () => {
  const { gl } = fakeGL(), sc = createScene(); sc.init(gl, { width: 960, height: 540, seed: 1 });
  const rates = new Map();
  let prev = null;
  // no kicks: only the base turn; per frame, each living mask's turn against its size
  run(sc, 40 * 30, { beats0: 0.5, kicks: false, w: 1, each: () => {
    const ps = sc.qa.view.places;
    if (prev) ps.forEach((p, i) => {
      if (!p.on || p.g !== prev[i].g || p.turn === 0 || prev[i].turn === 0) return;
      const d = Math.abs(p.turn - prev[i].turn) * 60 / (2 * Math.PI);
      if (d > 0 && d < 1) rates.set(p.s.toFixed(3), d);
    });
    prev = ps.map(p => ({ ...p }));
  } });
  const pts = [...rates].map(([s, r]) => [+s, r]).sort((a, b) => a[0] - b[0]);
  assert.ok(pts.length > 8, `sizes seen turning: ${pts.length}`);
  for (const [s, r] of pts) {
    const want = M.SPIN.SMALL + (M.SPIN.BIG - M.SPIN.SMALL) * Math.min(1, Math.max(0, (s - M.PLACE.S[0]) / (M.PLACE.S[1] - M.PLACE.S[0])));
    assert.ok(Math.abs(r - want) < 1e-3, `size ${s}: ${r.toFixed(4)} turns a second, want ${want.toFixed(4)}`);
  }
  assert.ok(pts[0][1] > pts[pts.length - 1][1] * 1.5, `the smallest (${pts[0][0]}) turns quicker than the largest (${pts[pts.length - 1][0]})`);
  sc.dispose();
});

test('40 scene: the drift control: 0 the masks hold where they land, the top three times the default, in the frame; sway is the swing only', () => {
  const { gl } = fakeGL();
  const speeds = (ctl, secs = 30) => {
    const sc = createScene(); sc.init(gl, { width: 960, height: 540, seed: 2 });
    const last = [], lastG = []; let top = 0, held = true, sum = 0, n = 0;
    run(sc, secs * 60, { beats0: 0.5, ctl, each: f => sc.qa.view.places.forEach((p, i) => {
      const r = M.reachOf(p.s);
      assert.ok(Math.abs(p.x) + r.x <= 16 / 9 + 1e-9 && Math.abs(p.y) + r.y <= 1 + 1e-9, `${JSON.stringify(ctl)}: mask ${i} out of the frame`);
      if (f > 0 && p.g === lastG[i] && p.on) { const v = Math.hypot(p.x - last[i][0], p.y - last[i][1]) * 60; top = Math.max(top, v); sum += v; n++; }
      if (f > 0 && p.g !== lastG[i] && p.on && (Math.abs(p.x - p.x0) > 1e-12 || Math.abs(p.y - p.y0) > 1e-12)) held = false;
      last[i] = [p.x, p.y]; lastG[i] = p.g;
    }) });
    sc.dispose(); return { top, mean: sum / n, held };
  };
  const still = speeds({ drift: 0 }), mid = speeds({}), quick = speeds({ drift: 1 }), noSway = speeds({ sway: 0 });
  assert.equal(still.top, 0, 'drift 0: no mask moves across the frame');
  assert.ok(still.held, 'drift 0: every life stays where placeLife put it');
  assert.ok(mid.mean > 0.05, `the default drifts: ${mid.mean.toFixed(3)} units a second on average`);
  // the bounces turn some frames' motion, not their speed, so the ratio of the means is the control's
  assert.ok(Math.abs(quick.mean / mid.mean - M.DRIFT.TOP) < 0.3, `the top ${(quick.mean / mid.mean).toFixed(2)} times the default`);
  assert.ok(quick.top < 1.6, `and still not a rush: at most ${quick.top.toFixed(2)} units a second`);
  assert.ok(Math.abs(noSway.mean - mid.mean) < 1e-9, 'sway 0 leaves the drift as it is');
  assert.deepEqual([0, 0.25, 0.5, 0.75, 1, undefined].map(M.driftMul), [0, 0.5, 1, 2, 3, 1]);
});

test('40 drift control: the map\'s own layout puts it on knob5, row 2; the old *Knob route has no pot for it', () => {
  const r = resolveMap({ search: '?s=40-hoop-masks&map=', mod: S, adapter: HOST });
  assert.deepEqual(r.problems, []);
  assert.equal(r.layout.knob1, 'paint'); assert.equal(r.layout.knob2, 'sway'); assert.equal(r.layout.knob3, 'spin'); assert.equal(r.layout.knob4, 'intensity');
  assert.equal(r.layout.knob5, 'drift');
  const d = r.list.find(c => c.name === 'drift');
  assert.equal(d.control, 'knob5'); assert.equal(d.row, 2);
  const old = resolveMap({ search: '?s=40-hoop-masks', mod: S, adapter: HOST });
  assert.equal(old.list.find(c => c.name === 'drift').knob, null, 'no *Knob default: its row of pots is the two slots\' four each');
  assert.equal(old.list.find(c => c.name === 'spin').knob, 4);
  assert.ok(!('drift' in HOST.knobs));
});

test('40 scene: the paint knob\'s ends, the repaint button, g 0 repaints without a bob, ?qaFront holds a front, another size', () => {
  const { gl } = fakeGL();
  let sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  let m = run(sc, 16 * 30, { beats0: 0.5, ctl: { paint: 0 } });
  assert.equal(m.every, 4); assert.equal(m.kickRepaints, 4, 'once a bar'); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  m = run(sc, 8 * 30, { beats0: 0.5, ctl: { paint: 1 } });
  // every living mask on every kick
  const living = [1, 2, 3, 4, 5, 6, 7, 8].reduce((n, b) => n + M.masksOf(1).filter(mk => M.lifeOf(b, 4, mk).live).length, 0);
  assert.ok(m.all && m.kickRepaints === 8 && m.repaints === living, `every living mask on every kick: ${m.repaints} of ${living}`);
  assert.equal(sc.press(1), true); assert.equal(sc.press(2), false);
  m = run(sc, 40, { kicks: false, t0: 20, beats0: 50 });
  assert.equal(m.triggerRepaints, 1); assert.equal(sc.trigger('repaint'), true); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  m = run(sc, 8 * 30, { g: 0, beats0: 0.5 });
  assert.equal(m.bobPeak, 0); assert.equal(m.beat.g, 0); assert.equal(m.kickRepaints, 4, 'g 0 still repaints, every other beat'); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  m = run(sc, 8 * 30, { g: 3, beats0: 0.5 }); assert.equal(m.beat.kick, M.BEAT.KICK_CAP); assert.ok(m.bobPeak <= M.BOUNCE.CAP + 1e-12); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 1920, height: 1080, seed: 3 });
  m = run(sc, 120, { ctl: { qaFront: 0.5 } });
  assert.ok(m.fronts >= 2, `every fully formed mask held mid-repaint: ${m.fronts}`);
  for (const [sway, a] of [[0, 0], [1, M.SWAY.TOP], [0.5, M.SWAY.MID]]) assert.equal(run(sc, 2, { ctl: { sway } }).swayAmp, a);
  for (const [spin, mul] of [[0, 0], [1, M.SPIN.TOP], [0.5, 1]]) assert.equal(run(sc, 2, { ctl: { spin } }).spinMul, mul);
  for (const [drift, mul] of [[0, 0], [1, M.DRIFT.TOP], [0.5, 1]]) assert.equal(run(sc, 2, { ctl: { drift } }).driftMul, mul);
  assert.deepEqual(sc.qa.view.render, [960, 540], 'drawn at the render scale');
  sc.setRenderScale(1); run(sc, 1); assert.deepEqual(sc.qa.view.render, [1920, 1080]);
  sc.dispose();
});

test('40 conventions: clock time, seeded, nothing downloaded, loud errors, #85 manifest, CONTROLS, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|url\(|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin hash');
  // GLSL ES 3.00 leaves smoothstep undefined when edge0 >= edge1 (review #547, round 2): every literal pair rises
  for (const [, a, b] of SCENE.matchAll(/smoothstep\((-?[0-9.]+), (-?[0-9.]+),/g)) assert.ok(+a < +b, `smoothstep(${a}, ${b}, …) has its edges reversed`);
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.deepEqual(MACROS.map(m => m.name), ['paint', 'sway', 'spin', 'drift', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => t.name), ['repaint']);
  assert.equal(checkControls(CONTROLS), null);
  assert.deepEqual(CONTROLS.map(c => c.name), ['beat', 'paint', 'sway', 'spin', 'intensity', 'drift', 'repaint']);
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(S.intensityOf(0.5), 1);
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('40-hoop-masks' in ADAPTERS));
  assert.deepEqual(HOST.knobs, { paint: 2, sway: 3, spin: 4 }); assert.deepEqual(HOST.macroAliases, ['paint', 'sway', 'spin', 'drift']);
  assert.deepEqual(HOST.drop, [16, 0]); assert.deepEqual(HOST.lanes, ['kick']);
});

// ---------------------------------------------------------------- the scene host's contract
function fakeEl(id, all) {
  const listeners = {};
  const el = { id, tagName: 'DIV', children: [], textContent: '', value: '', className: '', style: {}, classList: { toggle() {}, contains() { return false; } },
    appendChild(c) { el.children.push(c); return c; }, addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); }, click() { for (const f of [...(listeners.click || [])]) f({ target: el }); },
    count: t => (listeners[t] || []).length };
  if (all && id) all.set(id, el);
  return el;
}
function fakeDoc(gl, client = [1920, 1080]) {
  const els = new Map();
  for (const id of ['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut']) fakeEl(id, els);
  const canvas = fakeEl('c', els); canvas.clientWidth = client[0]; canvas.clientHeight = client[1]; canvas.width = 300; canvas.height = 150; canvas.getContext = () => gl;
  const createElement = () => { const e = fakeEl('', null); let id = ''; Object.defineProperty(e, 'id', { get: () => id, set: v => { id = v; if (v) els.set(v, e); } }); return e; };
  return { title: '', documentElement: { style: { props: {}, setProperty(k, v) { this.props[k] = v; } } }, getElementById: id => els.get(id) || null, createElement, els };
}
function fakeWin(search) {
  let T = 1000, id = 0;
  const rafs = new Map(), listeners = {}, calm = [];
  return { performance: { now: () => T }, location: { search }, devicePixelRatio: 1, console: { error() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    count: t => (listeners[t] || []).length, __panic: { calm: r => calm.push(r) }, __panicError() {},
    __qaSectionDrop: (b, S_, d) => { const k = Math.floor(b / S_); return b - k * S_ < d ? k * S_ + d : (k + 1) * S_ + d; },
    tick(dt = 1000 / 60) { T += dt; const fs_ = [...rafs.values()]; rafs.clear(); for (const f of fs_) f(T); }, get pending() { return rafs.size; }, get calm() { return calm; } };
}
const QA_COMMON = ['errors', 'setMacro', 'pressTrigger', 'releaseTrigger', 'triggers', 'clock', 'beats', 'bars', 'bpm', 'beat', 'fakeBeatGain',
  'view', 'metrics', 'macros', 'triggerLog', 'triggerEnv', 'setRenderScale', 'frame', 'forceConfidence'];
async function boot(search) {
  const { gl, live, calls } = fakeGL();
  const win = fakeWin(`?s=40-hoop-masks${search}`), doc = fakeDoc(gl);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('40 host: scene.html?s=40-hoop-masks starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '40 · Hoop Masks'); assert.equal(doc.documentElement.style.props['--h3'], '#d9822b');
  for (const k of [...QA_COMMON, 'masks', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  const q = win.__qa.masks;
  assert.deepEqual(q.knobs, { beat: 1, paint: 2, sway: 3, spin: 4 }); assert.equal(q.masks, M.OFFSETS.length); assert.equal(q.every, 2); assert.equal(q.swayAmp, M.SWAY.MID);
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act) && Number.isFinite(q.bob));
  assert.equal(win.__qa.beat.g, 1);
  assert.match(doc.els.get('hud').textContent, /^40 hoop masks · bar \d+\/16 · mask (left|middle|right) · repaints /);
  assert.equal(win.__qaNextDrop(3), 16);
  win.__qa.pressTrigger(1); win.tick();
  assert.equal(win.__qa.masks.triggerRepaints, 1, 'the page\'s button 1 repaints every mask');
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('40 host: ?paint / ?sway / ?spin aliases, ?beatGain, ?qaFront holds the fronts, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&paint=1&sway=0&spin=0&drift=1&beatGain=0&qaFront=0.5');
  assert.deepEqual(a.host.params.macro, [1, 0, 0, 1, 0.5]);
  for (let i = 0; i < 20; i++) a.win.tick();
  const q = a.win.__qa.masks;
  assert.equal(q.every, 1); assert.equal(q.all, true); assert.equal(q.swayAmp, 0); assert.equal(q.spinMul, 0); assert.equal(q.driftMul, M.DRIFT.TOP); assert.equal(a.win.__qa.beat.g, 0);
  assert.ok(q.fronts >= 2, `the fully formed masks held mid-repaint: ${q.fronts}`);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.masks.w < 0.05, `no-beat: w ${n.win.__qa.masks.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});
