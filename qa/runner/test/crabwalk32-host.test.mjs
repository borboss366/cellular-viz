// 32 Crab Walk, the host side (experiments/32-crab-walk-host.mjs; docs/CELLULAR_VIZ_BRIEF_CRAB_WALK.md, "Controls"):
// the #85 manifest and the HOST adapter have the shape the scene host reads, its HUD and __qa rows work on a metrics
// object with every METRICS name of the maths' interface, and the experiment file validates and opts into the test set
// with the knobs HOST names. A stand-in scene module carries the four exports through bootHost, so this runs before
// the scene (32-crab-walk.mjs, built beside it) exists; crabwalk32.test.mjs checks the maths and the real scene.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MACROS, TRIGGERS, DETAIL, HOST } from '../../../experiments/32-crab-walk-host.mjs';
import { METRICS } from '../../../experiments/32-crab-walk-math.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';
import { validate, knobEnds } from '../experiment.mjs';

const SRC = fs.readFileSync(new URL('../../../experiments/32-crab-walk-host.mjs', import.meta.url), 'utf8');
const EXP_RAW = JSON.parse(fs.readFileSync(new URL('../../experiments/433.json', import.meta.url), 'utf8'));

// a metrics object as the maths fills it: every METRICS name, plus the beat terms the host's HUD and __qa.beat read
const metricsOf = (over = {}) => ({ ...Object.fromEntries(METRICS.map((k, i) => [k, i + 1])), share: 0.5, hue: 0.25, turning: 0, wave: 0, w: 1, beat: { g: 1 }, ...over });

test('32 host: MACROS, TRIGGERS and DETAIL are well formed (#85 manifest)', () => {
  assert.deepEqual(MACROS.map(m => m.name), ['speed', 'crowd', 'colour']);
  MACROS.forEach((m, i) => {
    assert.equal(m.slot, `macro${i + 1}`); assert.ok(m.label, `${m.name} label`);
    assert.ok(m.default >= 0 && m.default <= 1, `${m.name} default`); assert.ok(['none', 'beat'].includes(m.quantise), `${m.name} quantise`);
  });
  assert.deepEqual(MACROS.map(m => m.default), [0.5, 0.5, 1], 'speed and crowd in their middle, colour at its top (by section)');
  assert.ok(!MACROS.some(m => m.name === 'intensity'), 'no intensity macro: the host would need intensityOf from the scene');
  assert.deepEqual(TRIGGERS.map(t => t.name), ['turn', 'wave', 'everybody']);
  assert.deepEqual(TRIGGERS.map(t => t.key), ['Z', 'X', 'C'], 'not B or ` (panic.js)');
  const ev = TRIGGERS[2];
  assert.deepEqual([ev.slot, ev.mode, ev.timing, ev.repeats], ['trigger3', 'tap', 'beat', 'ignore'], 'everybody: a tap on the beat; a press during it is ignored');
  TRIGGERS.forEach((t, i) => {
    assert.equal(t.slot, `trigger${i + 1}`); assert.ok(t.label);
    assert.ok(['tap', 'hold'].includes(t.mode)); assert.ok(['now', 'beat', 'bar'].includes(t.timing)); assert.ok(['ignore', 'restart'].includes(t.repeats));
    assert.ok(Number.isFinite(t.attackMs) && Number.isFinite(t.decayMs));
  });
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale', 'twerk']);
  assert.deepEqual(DETAIL.map(d => d.default), [1, 0.5, 1]);
  assert.deepEqual(DETAIL[2], { name: 'twerk', type: 'float', default: 1, min: 0, max: 2 }, 'the twerk\'s rate, the maths\' knobs.twerk');
  assert.ok(DETAIL.every(d => d.min <= d.default && d.default <= d.max));
});

test('32 host: HOST has every field the host reads, and its knobs are distinct, 2..4 and match MACROS', () => {
  assert.equal(checkAdapter(HOST), null, 'checkAdapter passes');
  assert.ok(!('32-crab-walk' in ADAPTERS), 'not in the host\'s table: it brings its own');
  // scene-host.js applyLook / startHost, host/options.js readOptions, host/controls.js, host/loop.js, host/qa.js
  for (const k of ['title', 'hudName', 'surface', 'theme', 'drop', 'lanes', 'knobs', 'macroAliases', 'detail', 'hud', 'qa']) assert.ok(k in HOST, k);
  assert.equal(HOST.title, '32 · Crab Walk'); assert.equal(HOST.hudName, '32 crab walk');
  for (const k of ['text', 'h3', 'label', 'border', 'button', 'on', 'onBorder', 'link']) assert.match(HOST.theme[k], /^#[0-9a-f]{6}$/, `theme.${k}`);
  assert.equal(HOST.theme.h3, '#ff5a4d'); assert.equal(HOST.theme.link, '#3fe0ff'); assert.equal(HOST.theme.button, '#05070f'); assert.equal(HOST.theme.text, '#f4fbff');
  assert.deepEqual(HOST.drop, [16, 0]); assert.deepEqual(HOST.lanes, ['kick']);
  assert.deepEqual(HOST.knobs, { speed: 2, crowd: 3, colour: 4 });
  const nums = Object.values(HOST.knobs);
  assert.equal(new Set(nums).size, nums.length, 'distinct'); assert.ok(nums.every(n => n >= 2 && n <= 4), '2..4: 1 is the beat knob');
  assert.deepEqual(Object.keys(HOST.knobs), MACROS.map(m => m.name), 'every macro has its knob');
  assert.deepEqual(HOST.macroAliases, MACROS.map(m => m.name));
  assert.deepEqual(HOST.detail, [['twerk', 0, 2, 1]], 'the twerk\'s rate reaches init, as DETAIL\'s');
  const tw = DETAIL.find(d => d.name === 'twerk');
  assert.deepEqual(HOST.detail[0].slice(1), [tw.min, tw.max, tw.default]);
  assert.equal(HOST.setup, undefined); assert.equal(HOST.qaTail, undefined);
});

test('32 host: hud() and the __qa rows work on a metrics object with every METRICS name, and before the first frame', () => {
  const line = HOST.hud(metricsOf(), {});
  assert.match(line, /^ · \d+ crabs in \d+ rows · \d+ snap \(0\.50\) · step \d+ · hue 0\.25 · section \d+ · beat 1\.00$/);
  assert.match(HOST.hud(metricsOf({ turning: 1, wave: 0.4 }), {}), /^ · turn · wave · /);
  assert.doesNotThrow(() => HOST.hud({}, {})); assert.doesNotThrow(() => HOST.hud(undefined, undefined));
  const params = { beatKnob: 1, speedKnob: 2, crowdKnob: 3, colourKnob: 4 }, state = { ctlNow: { speed: 0.5 } };
  const S = { metrics: metricsOf() };
  const rows = HOST.qa({ S, params, state });
  const crab = rows.crab;
  for (const k of METRICS) assert.equal(crab[k], S.metrics[k], k);
  assert.deepEqual(crab.knobs, { beat: 1, speed: 2, crowd: 3, colour: 4 }); assert.equal(crab.controls, state.ctlNow);
  S.metrics = metricsOf({ crabs: 80 });
  assert.equal(rows.crab.crabs, 80, 'a live getter: this frame\'s numbers');
  assert.doesNotThrow(() => HOST.qa({ S: {}, params, state }).crab);
});

test('32 host: no scene import, seeded, the maths only for its interface', () => {
  assert.ok(!/from '\.\/32-crab-walk\.mjs'/.test(SRC), 'never imports the scene (it imports this file)');
  assert.ok(!/Math\.random\(|Date\.now\(|new Date\(/.test(SRC));
  assert.match(SRC, /import \{ METRICS \} from '\.\/32-crab-walk-math\.mjs'/);
});

// ---------------------------------------------------------------- through bootHost, with a stand-in scene
function fakeEl(id) {
  const listeners = {};
  return { id, tagName: 'DIV', children: [], textContent: '', value: '', style: {}, classList: { toggle() {} },
    appendChild(c) { this.children.push(c); return c; }, addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); }, click() { for (const f of listeners.click || []) f({}); } };
}
function fakeDoc(gl = {}) {
  const els = new Map(['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut'].map(id => [id, fakeEl(id)]));
  const canvas = fakeEl('c'); canvas.clientWidth = 960; canvas.clientHeight = 540; canvas.width = 300; canvas.height = 150; canvas.getContext = () => gl;
  els.set('c', canvas);
  const createElement = () => { const e = fakeEl(''); let id = ''; Object.defineProperty(e, 'id', { get: () => id, set: v => { id = v; els.set(v, e); } }); return e; };
  return { title: '', documentElement: { style: { props: {}, setProperty(k, v) { this.props[k] = v; } } }, getElementById: id => els.get(id) || null, createElement, els };
}
function fakeWin(search) {
  let T = 1000, id = 0;
  const rafs = new Map(), calm = [];
  return { performance: { now: () => T }, location: { search }, devicePixelRatio: 1, console: { error() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener() {}, removeEventListener() {}, __panic: { calm: r => calm.push(r) }, __panicError() {},
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    tick() { T += 1000 / 60; const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(T); }, get calm() { return calm; } };
}
function fakeClock() {
  const c = { playing: false, knobs: Array(8).fill(null), read: () => ({ beats: 0 }), beatGain: () => null, start() { c.playing = true; }, stop() { c.playing = false; }, setMuted() {} };
  return { create: () => c };
}
const fakeAudioIn = () => {
  const a = { now: 0, bw: { w: 1 }, start() { return a; }, forceConfidence() {}, frameStart() {}, due: () => [], beatWeight: () => 1, readEnergy: () => ({ kick: 0, level: 0, bands: {} }), stop() {} };
  return { create: () => a, qa: (x, t) => t };
};
function standIn() {
  const log = { inits: [], frames: [], presses: [] };
  const scene = { init(gl, o) { log.inits.push(o); }, resize() {}, frame(i) { log.frames.push(i); }, press(i) { log.presses.push(i); return true; }, release() { return true; }, reset() {}, dispose() {},
    setRenderScale: s => s, qa: { metrics: metricsOf(), view: { render: [480, 270] }, triggerLog: [], triggerEnv: [0, 0] } };
  return { mod: { default: scene, MACROS, TRIGGERS, DETAIL, HOST }, log };
}

test('32 host: scene.html?s=32-crab-walk runs through bootHost with this HOST (stand-in scene)', async () => {
  const { mod, log } = standIn();
  const win = fakeWin('?s=32-crab-walk&seed=7&speed=0.2&crowdKnob=6&twerk=2'), doc = fakeDoc();
  const host = await bootHost({ window: win, document: doc, Clock: fakeClock(), AudioIn: fakeAudioIn(), importer: async () => mod });
  assert.ok(!host.failed, String(host.errors));
  assert.equal(doc.title, '32 · Crab Walk'); assert.equal(doc.documentElement.style.props['--h3'], '#ff5a4d');
  assert.deepEqual(host.params.macro, [0.2, 0.5, 1]); assert.equal(host.params.crowdKnob, 6); assert.equal(host.params.speedKnob, 2);
  assert.deepEqual(log.inits, [{ width: 960, height: 540, seed: 7, renderScale: 0.5, twerk: 2 }], '?twerk= reaches init');
  assert.equal(win.__qaNextDrop(5), 16, 'the drop hook: the next section start');
  win.tick();
  const f = log.frames[0];
  assert.deepEqual(Object.keys(f.controls), ['speed', 'crowd', 'colour', 'beatGain']);
  assert.deepEqual(f.kicks, [], 'the kick lane arrives as kicks');
  assert.deepEqual(win.__qa.crab.knobs, { beat: 1, speed: 2, crowd: 6, colour: 4 });
  for (const k of METRICS) assert.ok(k in win.__qa.crab, `__qa.crab.${k}`);
  assert.match(doc.els.get('hud').textContent, /^32 crab walk · bar 0\/16 · \d+ crabs in \d+ rows/);
  assert.deepEqual(doc.els.get('triggers').children.map(b => b.textContent), ['Z everyone turn round', 'X the wave', 'C everybody twerk']);
  win.__qa.pressTrigger(2); win.__qa.pressTrigger(3); assert.deepEqual(log.presses, [2, 3], 'the third trigger reaches the scene as press(3)');
  assert.deepEqual(win.calm, []); assert.deepEqual(win.__qa.errors, []);
  host.dispose();
});

test('32 experiment file: validates, opts into the test set with HOST\'s knobs, shared on the set variant', () => {
  const { errors, exp } = validate(EXP_RAW);
  assert.deepEqual(errors, []);
  assert.equal(exp.id, '32-crab-walk'); assert.equal(exp.page, 'scene');
  const ts = EXP_RAW.testSet;
  assert.deepEqual(ts, { name: 'Crab Walk', page: 'scene.html', query: { s: '32-crab-walk', speedKnob: '2', crowdKnob: '3', colourKnob: '4' } });
  const knobQuery = Object.fromEntries(Object.entries(ts.query).filter(([k]) => k.endsWith('Knob')).map(([k, v]) => [k.slice(0, -4), +v]));
  assert.deepEqual(knobQuery, HOST.knobs, 'the test set\'s knobs are HOST.knobs');
  for (const [k, v] of Object.entries(ts.query)) assert.equal(EXP_RAW.params[k], v, `params carry the test set's ${k}`);
  for (const [k, v] of Object.entries({ clock: 'metronome', audio: 'clock', capture: '1', beatKnob: '1', seed: '1' })) assert.equal(EXP_RAW.params[k], v, k);
  assert.deepEqual(EXP_RAW.shared, { variants: ['set'], default: false });
  assert.deepEqual(EXP_RAW.variants.find(v => v.name === 'set').params, {});
  assert.ok(EXP_RAW.gates.some(g => g.metric === 'errors' && g.max === 0));
  // each knob at both ends, and the runner reads each of those runs as a knob end (report-only); the middles gate
  const ends = knobEnds(exp);
  for (const n of ['g0', 'g3', ...Object.keys(HOST.knobs).flatMap(k => [`${k}0`, `${k}1`])]) assert.ok(ends.has(`${n}@1080p`), `${n} is a knob end`);
  assert.ok(!ends.has('set@1080p') && !ends.has('nobeat@1080p'), 'the set and no-beat runs are the middle setting');
  // every value the file reads from __qa.crab is a METRICS name
  for (const expr of Object.values(EXP_RAW.values)) for (const [, k] of expr.matchAll(/__qa\.crab\.(\w+)/g)) assert.ok(METRICS.includes(k), k);
});
