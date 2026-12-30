// 56 · The Night Shift (Photo Factory version A, #515): what node can check.
//   - the maths (experiments/56-night-shift-math.mjs): the photo belt steps on beats 1 and 3, the video belt on 2 and 4,
//     once a bar in the hold; a job reaches the press's mouth before its release and waits there; one job a belt at a
//     time, each riding as soon as its belt is free, so both belts are busy; the belts stand through the joiner's stop; the
//     press takes the list in its order; the centre print at most 60 % of the height and clear of the wall
//     and the press; the hold is 4 bars; the slicer cuts on the beat after the print stopped; the joiner first puts the
//     strips in the wrong order, then right; the wall shows each item once; the gain capped at 2; the print light at
//     0.88, capped per picture by its brightest 10-degree window; no state (the same beat, the same factory)
//   - three.js r187 running the scene in node against 47's GL stand-in (no pixels): init, a list through the seam, two
//     sections of frames, the centre item in the list's order, one video at most playing, a list that fails leaves an
//     empty factory running, dispose freeing every GL object
//   - the conventions: no Math.random or wall clock, three through the kit, the guest's line drawn as letters only, the
//     video muted, ?list= a name only, the HOST adapter valid
// What node cannot check: what three draws, the look, the frame time, a real video's playback. Those are the box's run
// (qa/experiments/<PR>.json) and the strip in the pull request.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../../../experiments/56-night-shift-math.mjs';
import { STATIONS } from '../../../experiments/56-night-shift-stations.mjs';
import { createScene, HOST, MACROS, CONTROLS, LIST_NAME, LIST_URL } from '../../../experiments/56-night-shift.mjs';
import { checkList } from '../../../experiments/photo-factory-list.mjs';
import { checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';
import { fakeGL, quiet } from './tiger47-gl.mjs';

const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('56-night-shift.mjs'), MATH = read('56-night-shift-math.mjs');
const LIST = checkList(JSON.parse(read('assets/photo-factory/list.json'))).items;
const tick = () => new Promise(r => setTimeout(r, 5));
const BPB = 4;

// ---------------------------------------------------------------- the belts
test('56 belts: the photo belt steps on beats 1 and 3, the video belt on 2 and 4; in the 4 hold bars once a bar', () => {
  for (const belt of M.BELTS) {
    const want = belt === 'photo' ? [0, 2] : [1, 3];
    for (let i = 0; i < 3 * M.stepsPerSection(belt); i++) {
      const s = M.stepStart(belt, i), bar = Math.floor(s / BPB), inBar = s - bar * BPB, sb = bar % M.SECTION;
      assert.ok(want.includes(inBar), `${belt} step ${i} on beat ${inBar}`);
      if (sb >= M.HOLD_BAR) assert.equal(inBar, want[0], `${belt}: the hold bar ${sb} steps on its first beat only`);
      assert.equal(M.stepsBefore(belt, s), i, 'stepsBefore is stepStart\'s inverse');
      assert.equal(M.stepsBefore(belt, s + 1e-6), i + 1);
    }
    assert.equal(M.stepsPerSection(belt), 12 * 2 + 4);
  }
});

test('56 belts: stepped they stand still between steps (the machines work then); with no beat they crawl at the same mean speed', () => {
  for (const belt of M.BELTS) {
    let prev = -Infinity;
    for (let B = 0; B < 64; B += 0.05) {
      const a = M.beltAt(belt, B, BPB, 1, 0), c = M.beltAt(belt, B, BPB, 0, 0);
      if (a.dwell > M.STEP_LEN) assert.ok(Math.abs(a.pos - Math.round(a.pos)) < 1e-9, `${belt} stands at ${B}`);
      assert.ok(c.pos >= prev - 1e-9, 'the crawl never goes back'); prev = c.pos;
      // the two agree at every step's start
      const s = M.stepStart(belt, M.stepsBefore(belt, B));
      if (Math.abs(B - s) < 1e-9) assert.ok(Math.abs(a.pos - c.pos) < 1e-9);
    }
  }
  // the overshoot comes from the beat only: none at gain 0, capped at gain 2
  assert.equal(M.beatTerms(0).overshoot, 0); assert.equal(M.beatTerms(3).g, 2); assert.equal(M.beatTerms(3).overshoot, M.beatTerms(2).overshoot);
  const peak = k => Math.max(...Array.from({ length: 200 }, (_, i) => M.stepEase(i / 200, k)));
  assert.equal(peak(0), M.stepEase(199 / 200, 0)); assert.ok(peak(M.beatTerms(1).overshoot) > 1.0 && peak(M.beatTerms(2).overshoot) < 1.25);
});

// ---------------------------------------------------------------- the jobs, the press, the centre, the wall
test('56 jobs: each reaches the press\'s mouth at least WAIT steps before its release and waits there, lamp lit; one job a belt at a time', () => {
  const items = LIST;
  for (let k = 0; k < 2 * items.length + 2; k++) {
    const belt = M.beltOf(M.itemOf(items, k)), rel = M.releaseBeat(k);
    const atRelease = M.factoryAt(rel - 0.01, items)[belt].jobs.find(j => j.k === k);
    assert.ok(atRelease && atRelease.waiting && atRelease.u === M.TRIP, `job ${k} waits in the mouth before its release`);
    const early = M.factoryAt(M.stepStart(belt, M.stepsBefore(belt, rel) - M.WAIT) - 0.01, items)[belt].jobs.find(j => j.k === k);
    assert.ok(early && early.waiting, `job ${k} is in the mouth ${M.WAIT} steps before`);
    assert.equal(M.factoryAt(rel - 0.01, items).press.lamps[belt], 1);
    // it rode in as soon as the job before it on its belt left the press
    const p = M.prevOnBelt(items, k, belt), left = M.releaseBeat(p) + M.LEAVE_AT;
    assert.equal(M.jobOnBelt(left + 0.01, items, belt), k, `job ${k} is next on the ${belt} belt once job ${p} left`);
    const tag = M.jobTag(k, belt, BPB, items), inAt = M.stepStart(belt, tag - 1) + M.STEP_LEN;   // step n - 1 brings the belt to n: here u 0
    assert.ok(inAt - left < 2 * BPB, `job ${k} rides in within two bars of job ${p} leaving`);
    assert.equal(M.factoryAt(inAt, items)[belt].jobs[0].u, 0);
  }
  for (let B = 0; B < 16 * BPB * 9; B += 0.25) {
    const F = M.factoryAt(B, items);
    assert.ok(F.photo.jobs.length <= 1 && F.video.jobs.length <= 1, `one job a belt at ${B}`);
    // a standing job's slot is where it stands (the stations time themselves by it)
    for (const belt of M.BELTS) for (const j of F[belt].jobs) if (F[belt].dwell > M.STEP_LEN && j.u >= 0) assert.equal(j.slot, Math.round(j.u), `${belt} job ${j.k} at ${B}`);
  }
});

test('56 jobs: both belts busy (the look: the other one waits in its mouth with its lamp lit while its belt goes on working)', () => {
  let both = 0, bothLit = 0, videoWaits = 0, n = 0;
  for (let B = 0; B < 16 * BPB * LIST.length; B += 0.5, n++) {
    const F = M.factoryAt(B, LIST);
    if (F.photo.jobs.length && F.video.jobs.length) both++;
    if (F.press.lamps.photo && F.press.lamps.video) bothLit++;
    if (F.video.jobs.length && F.video.jobs[0].waiting) videoWaits++;
  }
  assert.ok(both / n > 0.8, `both belts carry a job most of the time (${both} of ${n})`);
  assert.ok(bothLit > 0, 'both lamps are lit together at times');
  assert.ok(videoWaits / n > 0.5, `the one clip in seven waits in its mouth for most of the list's round (${videoWaits} of ${n})`);
  // a list of one kind: the other belt carries no job
  const photos = LIST.filter(i => i.kind === 'photo');
  for (let B = 0; B < 16 * BPB * 3; B += 1) assert.equal(M.factoryAt(B, photos).video.jobs.length, 0);
  assert.equal(M.jobOnBelt(10, [], 'photo'), null);
});

test('56 joiner stop: the belts stand still through the joiner\'s stopping beat (the video belt steps after it)', () => {
  const at = STATIONS.find(s => s.module.name === 'joiner').at;
  let seen = 0;
  for (let k = 0; k < 2 * LIST.length; k++) {
    if (M.beltOf(M.itemOf(LIST, k)) !== 'photo') continue;
    const tag = M.jobTag(k, 'photo', BPB, LIST), land = M.stepStart('photo', tag + at - 1);   // the step that takes it under the joiner
    for (const B of [land + M.STEP_LEN, land + 0.5, land + 1 - 1e-6]) {
      const F = M.factoryAt(B, LIST), F0 = M.factoryAt(land + M.STEP_LEN, LIST);
      assert.equal(F.photo.jobs[0].slot, at); assert.equal(F.video.pos, F0.video.pos, `video belt still at ${B}`); assert.equal(F.photo.pos, F0.photo.pos);
    }
    seen++;
  }
  assert.ok(seen >= 6);
});

test('56 the finished print\'s line stays clear of the press', () => {
  assert.ok(M.LAYOUT.centre.x + M.TEXT_MAX_W / 2 <= M.LAYOUT.press.x0 - 0.02);
});

test('56 press: it takes the list in its order (the approval order); the hold is 4 bars; the flight is in, hold, out', () => {
  const seen = [];
  for (let B = 0; B < 16 * BPB * 10; B += 0.5) {
    const f = M.flightAt(B);
    if (f && f.stage === 'hold' && f.held === 0) seen.push(f.k);
  }
  assert.deepEqual(seen, Array.from({ length: 10 }, (_, k) => k), 'every section holds its own job');
  for (let k = 0; k < 10; k++) assert.equal(M.itemOf(LIST, k).id, LIST[k % LIST.length].id);
  // never the same item twice in a row with two or more items
  for (let k = 1; k < 30; k++) assert.notEqual(M.itemOf(LIST, k).id, M.itemOf(LIST, k - 1).id);
  let holdBeats = 0;
  for (let B = 0; B < 16 * BPB; B += 0.125) if (M.flightAt(B)?.stage === 'hold') holdBeats += 0.125;
  assert.equal(holdBeats, M.HOLD_BARS * BPB, 'holds 4 bars');
  assert.equal(M.flightAt((M.RELEASE_BAR) * BPB + 0.25), null, 'the press opens first, the print leaves half a beat later');
  assert.equal(M.flightAt((M.RELEASE_BAR) * BPB + 1).stage, 'in');
  assert.equal(M.flightAt(16 * BPB + 1).stage, 'out'); assert.equal(M.flightAt(16 * BPB + 1).k, 0);
});

test('56 centre: the finished print with its border is at most 60 % of the height, never cropped, clear of the wall and the press', () => {
  const C = M.LAYOUT.centre, wallEnd = M.LAYOUT.wall.x0 + M.LAYOUT.wall.cellW * M.LAYOUT.wall.perRow;
  const shapes = [...LIST, { w: 1, h: 10 }, { w: 10, h: 1 }, { w: 1, h: 1 }, { w: 16384, h: 1 }, { w: 1, h: 16384 }];
  for (const it of shapes) {
    const s = M.centreSize(it), h = s.h + 2 * C.border, w = s.w + 2 * C.border;
    assert.ok(h <= 0.6 + 1e-9, `${it.id || it.w + 'x' + it.h}: ${h.toFixed(3)} of the height`);
    assert.ok(Math.abs(s.w / s.h - it.w / it.h) < 1e-9, 'the aspect kept');
    assert.ok(C.x - w / 2 >= wallEnd && C.x + w / 2 <= M.LAYOUT.press.x0, `${it.id || 'shape'}: between the wall and the press`);
    assert.ok(C.y + h / 2 < M.LAYOUT.photoY && C.y - h / 2 > M.LAYOUT.videoY + M.LAYOUT.film.h, 'between the belts');
  }
});

test('56 wall: the newest prints, each item once when the list is short, each job its own cell; full from the first second', () => {
  const at = B => M.factoryAt(B, LIST).wall;
  assert.equal(at(0).length, LIST.length, 'the wall is not bare at the start');
  for (let B = 0; B < 16 * BPB * 12; B += 2) {
    const w = at(B), ids = w.map(x => x.item.id), cells = w.map(x => x.cell);
    assert.equal(new Set(ids).size, ids.length, `no item twice at ${B}`);
    assert.equal(new Set(cells).size, cells.length, `no cell twice at ${B}`);
  }
  const long = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, kind: 'photo', w: 4, h: 3 }));
  assert.equal(M.factoryAt(16 * BPB * 30, long).wall.length, M.WALL_CELLS);
  assert.deepEqual(M.factoryAt(0, []).wall, []);
});

// ---------------------------------------------------------------- the stations
// the stations as the scene runs them, maths only (no kit): the piece at u with the belt standing `dwell` beats
const ST = STATIONS.map(({ module, at }) => ({ station: module.createStation(null, at), at }));
const SL = STATIONS[0].at, J = STATIONS[1].at;
const pieceAt = (u, dwell, slot = Math.floor(u + 1e-6), w = 1) => M.runStations(ST, u, slot, { dwell, gap: 2, w, dust: 0, look: 0, strike: 1 });

test('56 stations: the list names the slicer then the joiner, each a module with the seam\'s four entries', () => {
  assert.deepEqual(STATIONS.map(s => s.module.name), ['slicer', 'joiner']);
  for (const { station } of ST) {
    assert.equal(typeof station.name, 'string'); assert.ok(station.bars > 0);
    assert.equal(typeof station.start, 'function'); assert.equal(typeof station.draw, 'function');
  }
  for (let i = 1; i < STATIONS.length; i++) assert.ok(STATIONS[i].at - STATIONS[i - 1].at >= 3, 'three steps between two');
  assert.ok(STATIONS.every(s => s.at > 0 && s.at < M.TRIP - 2), 'on the belt, clear of the press');
});

test('56 slicer: the blade comes down on the beat after the print stopped under it; then five strips that ride apart', () => {
  assert.equal(pieceAt(SL, 0.5).results[0].blade, 0); assert.equal(pieceAt(SL, 0.5).piece.cut, false);
  assert.equal(pieceAt(SL, 1).results[0].blade, 1); assert.equal(pieceAt(SL, 1).piece.cut, true);
  assert.equal(pieceAt(SL - 1, 0).piece.cut, false, 'whole before');
  const s = pieceAt(SL + 3, 1).piece;
  assert.ok(s.cut && s.gap > 0.01); assert.deepEqual(s.place, [0, 1, 2, 3, 4]);
  // no beat: the cut comes as it passes (half a step past)
  assert.equal(pieceAt(SL + 0.6, 0, SL, 0).piece.cut, true);
  assert.equal(pieceAt(null, 0).piece, null, 'no print: the machines idle');
});

test('56 joiner: wrong order first, everybody stops a beat, it shakes, then right; whole after', () => {
  const wrong = pieceAt(J, 0.5);
  assert.deepEqual(wrong.piece.place.map(Math.round), [0, 1, 2, 3, 4].map(i => M.WRONG.indexOf(i)), 'glued in the wrong order');
  assert.ok(wrong.results[1].stop === 1 && wrong.piece.gap < 1e-9);
  assert.ok(Math.abs(pieceAt(J, 1.15).piece.shake) > 0.1, 'it shakes');
  const fixed = pieceAt(J, 2).piece;
  assert.ok(fixed.fixed); assert.deepEqual(fixed.place, [0, 1, 2, 3, 4]); assert.equal(fixed.stop, 0);
  assert.ok(pieceAt(J + 0.05, 0.1, J + 1).piece.fixed, 'leaving the joiner (the next step begins) it stays right');
  const after = pieceAt(J + 2, 0).piece;
  assert.ok(after.fixed && !after.cut && after.gap === 0);
  // a station's start(piece) is the piece as it leaves it
  assert.deepEqual(ST[1].station.start(pieceAt(J, 0.5).piece).place, [0, 1, 2, 3, 4]);
});

test('56 maths: no state (the same beat gives the same factory); fillers never touch a job', () => {
  for (const B of [0, 17.3, 44.75, 300.1, 1000]) assert.deepEqual(M.factoryAt(B, LIST, { over: 0.9 }), M.factoryAt(B, LIST, { over: 0.9 }));
  for (let pos = 0; pos < 200; pos += 0.5) {
    const tags = [Math.floor(pos) - 10];
    for (const f of M.fillerTags('photo', pos, 1, 1, tags)) assert.ok(Math.abs(f.m - tags[0]) >= 3);
  }
  assert.equal(M.fillerTags('video', 30, 0, 1, []).length, 0, 'load 0: an empty belt');
  assert.ok(M.fillerTags('video', 30, 1, 1, []).length > 3, 'load 1: a busy belt');
  assert.equal(M.neonOf(0.5), 1); assert.equal(M.intensityOf(0), 0.6); assert.equal(M.intensityOf(1), 1.4);
});

// ---------------------------------------------------------------- the scene on the GL stand-in
// a document good enough for the scene: 2D canvases (the line, the signs, a clip's first frame), pictures that load at
// once, videos that load at once and count their plays
const BRIGHT_BYTE = 247, lin = b => ((b / 255 + 0.055) / 1.055) ** 2.4;
function fakeDoc({ failPictures = false, failRead = false } = {}) {
  const videos = [];
  // a picture read back: the bright card (bright.jpg) almost white (sRGB 247), any other picture mid grey (120)
  let drawn = null;
  const ctx = { font: '', textAlign: '', textBaseline: '', fillStyle: '', measureText: s => ({ width: 30 * String(s).length }), fillText() {}, fillRect() {},
    drawImage(src) { drawn = src; },
    getImageData(x, y, w, h) { if (failRead) throw new Error('the canvas is tainted'); return { data: new Uint8ClampedArray(w * h * 4).fill(drawn && /bright\.jpg$/.test(drawn.src || '') ? BRIGHT_BYTE : 120) }; } };
  const createElement = tag => {
    if (tag === 'canvas') return { width: 300, height: 150, getContext: () => ctx };
    if (tag === 'img') {
      const img = { width: 64, height: 48, naturalWidth: 64, naturalHeight: 48, onload: null, onerror: null };
      let src = '';
      Object.defineProperty(img, 'src', { get: () => src, set: v => { src = v; if (v) setTimeout(() => (failPictures ? img.onerror && img.onerror() : img.onload && img.onload()), 1); } });
      return img;
    }
    if (tag === 'video') {
      const ls = {};
      const v = { videoWidth: 64, videoHeight: 36, duration: 6, currentTime: 0, readyState: 4, seeking: false, paused: true, muted: false, plays: 0, attrs: {},
        setAttribute(k, x) { v.attrs[k] = x; }, removeAttribute(k) { delete v.attrs[k]; },
        addEventListener(t, f) { (ls[t] = ls[t] || []).push(f); }, load() { if (v.src) setTimeout(() => (ls.loadeddata || []).forEach(f => f()), 1); },
        play() { v.paused = false; v.plays++; return Promise.resolve(); }, pause() { v.paused = true; }, requestVideoFrameCallback() { return 0; } };
      videos.push(v);
      return v;
    }
    return {};
  };
  return { createElement, videos };
}
const listOf = items => async () => ({ items: items.map(i => ({ ...i })), skipped: [] });
function run(sc, from, beats, step = 0.25, bpm = 120, beatGain = 1) {
  for (let B = from; B < from + beats; B += step) sc.frame({ t: B * 60 / bpm, beats: B, bpb: BPB, bpm, now: B * 60000 / bpm, kicks: B % 1 === 0 ? [0] : [], beatWeight: 1, energy: 0, controls: { beatGain, intensity: 1, load: 0.5, neon: 0.5, opacity: 1 } });
}
async function start(opts = {}) {
  const F = fakeGL([1920, 1080]), doc = fakeDoc(opts), sc = createScene({ listFn: opts.listFn || listOf(LIST), doc });
  await quiet(async () => { sc.init(F.gl, { width: 1920, height: 1080, seed: 1 }); for (let i = 0; i < 40 && !sc.qa.compiled; i++) { run(sc, 0, 0.25); await tick(); } });
  return { F, doc, sc };
}

test('56 scene: init, the list through the seam, two sections; the centre holds the list\'s items in order; one video at most plays; dispose frees all', async () => {
  const { F, doc, sc } = await start();
  assert.equal(sc.qa.compiled, true);
  run(sc, 0, 1); for (let i = 0; i < 5; i++) { await tick(); run(sc, 0, 0.25); }
  const held = [];
  for (let sec = 0; sec < LIST.length; sec++) {
    run(sc, sec * 64 + 52, 4, 0.25);
    await tick();
    run(sc, sec * 64 + 53, 1, 0.25);
    const m = sc.qa.metrics;
    assert.equal(m.stage, 'hold'); held.push(m.centre);
    assert.ok(m.centreH > 0 && m.centreH <= 0.6, `centre ${m.centreH}`);
    assert.ok(m.playing <= 1);
  }
  assert.deepEqual(held, LIST.map(i => i.id), 'the press takes the list in its order');
  assert.equal(sc.qa.metrics.firstHeld, LIST[0].id, 'the first item held is kept for the box (its values are read at the end of a run)');
  const m = sc.qa.metrics;
  assert.equal(m.list, 'loaded'); assert.equal(m.items, LIST.length); assert.equal(m.playingMax, 1, 'the clip played, alone');
  assert.ok(doc.videos.every(v => v.muted && v.attrs.muted === ''), 'muted');
  assert.equal(sc.qa.view.three, '187'); assert.deepEqual(sc.qa.view.render, [960, 540], 'half scale by default');
  assert.equal(m.beat.g, 1, 'metrics.beat.g: what host/qa.js gives as __qa.beat.g');
  // the joiner's stop: job 1 under the joiner, the floor stops a beat
  const land = M.stepStart('photo', M.jobTag(1, 'photo', BPB, LIST) + STATIONS.find(s => s.module.name === 'joiner').at - 1);
  let stopped = 0;
  for (let B = land; B < land + 2; B += 0.1) { run(sc, B, 0.1, 0.1); if (sc.qa.metrics.stop >= 1) stopped++; }
  assert.ok(stopped >= 5 && sc.qa.metrics.stops >= 1, `the floor stopped (${stopped} frames, ${sc.qa.metrics.stops} stops)`);
  sc.dispose();
  assert.equal(F.live.size, 0, `left after dispose: ${[...F.live].map(o => o.kind).join(', ')}`);
  assert.ok(doc.videos.every(v => v.paused));
});

test('56 maths: the print light capped per picture by its brightest comfort window; every other picture at PRINT_LIGHT exactly', () => {
  assert.equal(M.PRINT_LIGHT, 0.88);
  for (const peak of [0, 0.1, 0.5, M.PRINT_WIN / M.PRINT_LIGHT]) assert.equal(M.printScale(peak), M.PRINT_LIGHT, `peak ${peak}: as before`);
  assert.equal(M.printScale(1), M.PRINT_WIN); assert.equal(M.printScale(null), M.PRINT_WIN, 'unread: counted as white');
  assert.ok(Math.abs(M.printScale(0.934) * 0.934 - M.PRINT_WIN) < 1e-12, 'a bright card: its brightest window lands on PRINT_WIN');
  assert.ok(M.PRINT_WIN < 0.80, 'under the box\'s 0.80');
  // the window: a uniform print gives its own value; a bright spot smaller than the window is averaged with its dark
  const gw = 80, gh = 60, flat = new Float32Array(gw * gh).fill(0.7);
  assert.ok(Math.abs(M.brightestWindow(flat, gw, gh, 0.72, 0.54) - 0.7) < 1e-6);
  const spot = new Float32Array(gw * gh); for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) spot[y * gw + x] = 1;
  const ww = Math.floor(M.COMFORT_WIN.w / 0.72 * gw), wh = Math.floor(M.COMFORT_WIN.h / 0.54 * gh);
  assert.ok(Math.abs(M.brightestWindow(spot, gw, gh, 0.72, 0.54) - 100 / (ww * wh)) < 1e-9, 'the spot averaged over one window');
  // a print smaller than the window: its own mean (never less than the screen's)
  const half = new Float32Array(gw * gh).map((_, i) => (i % gw < gw / 2 ? 1 : 0));
  assert.ok(Math.abs(M.brightestWindow(half, gw, gh, 0.2, 0.15) - 0.5) < 1e-9);
});

test('56 scene: the bright card held at its capped light, every other picture at 0.88 exactly, as before', async () => {
  const { sc } = await start();
  run(sc, 0, 1); for (let i = 0; i < 5; i++) { await tick(); run(sc, 0, 0.25); }
  const seen = {};
  for (let sec = 0; sec < LIST.length; sec++) {
    run(sc, sec * 64 + 52, 4, 0.25); await tick(); run(sc, sec * 64 + 53, 1, 0.25);
    const m = sc.qa.metrics; assert.equal(m.stage, 'hold'); seen[m.centre] = m.centreScale;
  }
  assert.ok('bright' in seen, 'the list has the bright card');
  assert.ok(Math.abs(seen.bright - M.PRINT_WIN / lin(BRIGHT_BYTE)) < 1e-6 && seen.bright < M.PRINT_LIGHT, `bright: ${seen.bright}`);
  for (const [id, v] of Object.entries(seen)) if (id !== 'bright') assert.equal(v, M.PRINT_LIGHT, `${id}: as before`);
  // the gated firstScale: the first held item's light, kept once (the picture cache may drop it later)
  assert.equal(sc.qa.metrics.firstScale, seen[sc.qa.metrics.firstHeld], 'firstScale is the first held item\'s light');
  sc.dispose();
});

test('56 scene: a picture whose pixels cannot be read counts as white, so the cap holds for it (#724 short review)', async () => {
  const { sc } = await start({ failRead: true });
  run(sc, 0, 1); for (let i = 0; i < 5; i++) { await tick(); run(sc, 0, 0.25); }
  run(sc, 52, 4, 0.25); await tick(); run(sc, 53, 1, 0.25);
  const m = sc.qa.metrics; assert.equal(m.stage, 'hold');
  assert.ok(Math.abs(m.centreScale - M.PRINT_WIN) < 1e-9, `unread picture held at ${m.centreScale}, the cap for white`);
  sc.dispose();
});

test('56 scene: a clip that has not played flies out as its first-frame still, never a black VideoTexture; live once it showed a frame; each round from its start', async () => {
  const { sc, doc } = await start();
  run(sc, 0, 1); for (let i = 0; i < 5; i++) { await tick(); run(sc, 0, 0.25); }
  run(sc, 0.5, 0.25);
  let m = sc.qa.metrics;
  assert.equal(m.stage, 'out'); assert.equal(m.centreKind, 'video', 'bar 0: the clip (job -1) flies out');
  assert.equal(m.centreLive, false, 'not played here yet: its still');
  const hold = 6 * 64 + 48;   // job 6, the clip: its hold from bar 12
  run(sc, hold, 2, 0.25);
  m = sc.qa.metrics;
  assert.equal(m.stage, 'hold'); assert.equal(m.centre, 'clip'); assert.equal(m.centreLive, true, 'played in the hold: its own frame');
  // the next round of the clip (job 13): its flight in rewinds it and its hold starts on the still, never last round's end frame
  const v = doc.videos[0];
  run(sc, hold + 4, 12, 0.5);   // to the hold's end: the clip at its end
  assert.ok(v.currentTime > 5, `the clip ran to its end (${v.currentTime})`);
  const r2 = 13 * 64 + 44 + 1;   // job 13's flight in (bar 11 of its section)
  run(sc, r2, 0.25);
  m = sc.qa.metrics;
  assert.equal(m.stage, 'in'); assert.equal(m.centre, 'clip'); assert.equal(m.centreLive, false); assert.equal(v.currentTime, 0, 'rewound in its flight in');
  run(sc, 13 * 64 + 48, 0.25);
  assert.equal(sc.qa.metrics.stage, 'hold'); assert.equal(sc.qa.metrics.centreLive, false, 'the hold\'s first frame: the still, not last round\'s end frame');
  sc.dispose();
});

test('56 scene: beat.g is the knob\'s gain (0..3) for host/qa.js; the scene\'s terms cap at 2', async () => {
  const { sc } = await start();
  run(sc, 0, 1, 0.25, 120, 3);
  assert.equal(sc.qa.metrics.beat.g, 3); assert.equal(sc.qa.metrics.g, 2); assert.equal(sc.qa.metrics.beat.capped, 2);
  run(sc, 1, 1, 0.25, 120, 0);
  assert.equal(sc.qa.metrics.beat.g, 0); assert.equal(sc.qa.metrics.g, 0);
  sc.dispose();
});

test('56 scene: a list that fails, or pictures that fail, leave an empty factory running (no throw, never a black frame from it)', async () => {
  const a = await start({ listFn: async () => { throw new Error('the list answered 404'); } });
  await tick(); run(a.sc, 0, 80, 0.5);
  assert.equal(a.sc.qa.metrics.list, 'error'); assert.equal(a.sc.qa.metrics.items, 0); assert.ok(a.sc.qa.metrics.photoSteps > 0);
  a.sc.dispose(); assert.equal(a.F.live.size, 0);
  const b = await start({ failPictures: true });
  run(b.sc, 0, 1); await tick(); await tick(); run(b.sc, 0, 80, 0.5);
  assert.ok(b.sc.qa.metrics.fails > 0); assert.equal(b.sc.qa.metrics.list, 'loaded');
  b.sc.dispose(); assert.equal(b.F.live.size, 0);
});

// ---------------------------------------------------------------- conventions
test('56 conventions: clock time and seeded, three through the kit, the line drawn as letters, ?list= a name only, the adapter', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.doesNotMatch(src, /Math\.random\(|Date\.now\(|setAnimationLoop/, name);
    assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|outerHTML/, `${name}: no HTML from the list`);
  }
  assert.match(SCENE, /from '\.\/host\/three-kit\.js'/); assert.match(SCENE, /from '\.\/photo-factory-list\.mjs'/);
  assert.doesNotMatch(SCENE, /fetch\(/, 'the list only through the seam\'s module');
  assert.match(SCENE, /fillText\(/);
  for (const bad of ['../list.json', 'http://x/list.json', '/etc/list.json', 'list', 'a/b.json', '']) assert.doesNotMatch(bad, LIST_NAME, bad);
  assert.match('list.json', LIST_NAME); assert.ok(LIST_URL.endsWith('/assets/photo-factory/list.json'));
  assert.equal(checkAdapter(HOST), null); assert.ok(!('56-night-shift' in ADAPTERS));
  assert.deepEqual(MACROS.map(m => m.name), ['load', 'neon', 'intensity']);
  assert.equal(CONTROLS.filter(c => c.amount).length, 1);
});
