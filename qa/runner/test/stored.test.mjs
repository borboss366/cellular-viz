// Stored settings are checked on load (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 2; the user's ruling 4, 14 Dec): every pin
// on :8790 shares one origin's localStorage, so a value one pin stored can meet another pin's code. For every key a show
// page reads back: a good value is kept, a bad one (wrong type, out of range, broken JSON, unknown) falls to the default
// with one line, never a crash; an absent key is the default, quietly. A stored value only restores where something
// starts: the controller's next message replaces it.
//   node --test qa/runner/test/stored.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as C from '../../../experiments/conductor.mjs';
import * as AU from '../../audition.mjs';
import { resolveMap, createButtons } from '../../../experiments/host/map.js';
import { createValues } from '../../../experiments/host/values.js';

const require = createRequire(import.meta.url);
const St = require('../../../experiments/stored.js');
const AudioIn = require('../../../experiments/audio-in.js');
const Clock = require('../../../experiments/clock.js');
const EXP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../experiments');
const src = f => fs.readFileSync(path.join(EXP, f), 'utf8');
const LOOK = { name: 'a', params: { curl: 5 }, palette: ['#ff0000'], forces: [{ type: 'wind', strength: 4 }], obstacles: [{ x: 0.2, y: 0.5, r: 0.07 }],
  sources: [{ x: 0.2, y: 0.5, r: 0.012, c: 0, rate: 3 }, { band: 'top', c: 1, rate: 1.5 }], music: { kick: 'pulse', snare: 'none', downbeat: 'none' } };
function store(obj = {}) { const m = new Map(Object.entries(obj)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; }
/** read a key from a store holding text, collecting the lines */
function readOf(key, text) { const lines = [], says = []; const v = St.read(text === undefined ? store() : store({ [key]: text }), key, { warn: l => lines.push(l), say: l => says.push(l) }); return { v, lines, says }; }

test('stored: every localStorage key a show page reads is listed, and nothing reads one past the check', () => {
  assert.deepEqual(Object.keys(St.KEYS).sort(), ['audition.stamp', 'audition.verdicts', 'cellular-viz.audioIn.device', 'cellular-viz.conductor.autoHold', 'cellular-viz.conductor.faders',
    'cellular-viz.conductor.knobTurn', 'cellular-viz.lcxl3.page', 'conductor.profiles', 'flowlab.saved'].sort());
  // the keys are the pages' own names for them
  assert.ok(St.KEYS[C.AUTO_HOLD_KEY] && St.KEYS[C.KNOB_TURN_KEY] && St.KEYS[C.FADERS_KEY]);
  assert.equal(St.OFFSET_MIN, C.OFFSET_MIN); assert.equal(St.OFFSET_MAX, C.OFFSET_MAX);
  assert.equal(St.KNOB_TURN, C.KNOB_TURN); assert.equal(St.KNOB_TURN_MIN, C.KNOB_TURN_MIN); assert.equal(St.KNOB_TURN_MAX, C.KNOB_TURN_MAX);
  // every page that reads localStorage goes through the check: no raw getItem left beside it
  const conductor = src('clock-conductor.html');
  assert.match(conductor, /<script src="stored\.js"><\/script>\s*<script src="pin-line\.js"><\/script>\s*<script src="midi-controller\.js">/);
  assert.doesNotMatch(conductor, /getItem\(/, 'the conductor reads stored values only through StoredLib');
  // (13-flow-lab.html read flowlab.saved through the check until Flow Lab moved onto the scene host, stage 5 of its
  // brief: the hosted scene has no saved looks; the key's check stays listed for what old storage holds)
  for (const [f, re] of [['audition.html', /StoredLib\.read\(storage, STORE/], ['midi-controller.js', /root\.StoredLib\.read\(storage, PAGE_KEY\)/]]) assert.match(src(f), re, f);
  assert.doesNotMatch(src('audition.html'), /getItem\(/); assert.doesNotMatch(src('13-flow-lab.mjs'), /localStorage|flowlab\.saved/);
  // every getItem in the pages and the host (whatever the key: a name, a constant, a variable) is one of the known
  // checked reads; a new one fails here until it is checked and listed (review #532)
  const files = [...fs.readdirSync(EXP).filter(f => /\.(html|js|mjs)$/.test(f)), ...fs.readdirSync(path.join(EXP, 'host')).filter(f => /\.(js|mjs)$/.test(f)).map(f => `host/${f}`)];
  const KNOWN = {
    'midi-controller.js': ['root.StoredLib.read(storage, PAGE_KEY) : storage.getItem(PAGE_KEY)'],   // the same rule without stored.js: only 'scene' is taken
    'audio-in.js': ['const d = storage.getItem(DEVICE_KEY);'],                                         // checked on the next line (the test below)
    'host/values.js': ['heldText = store ? store.getItem(key) : null;'], 'host/map.js': ['savedText = store ? store.getItem(key) : null;'],
  };
  for (const f of files.filter(f => f !== 'stored.js')) {
    const lines = src(f).split('\n').filter(l => /getItem\(/.test(l));
    for (const l of lines) assert.ok((KNOWN[f] || []).some(k => l.includes(k)), `${f} reads stored text past the check: ${l.trim().slice(0, 120)}`);
    assert.equal(lines.length, (KNOWN[f] || []).length, `${f}: every known checked read is still there`);
  }
});

test('stored: a good value is kept; an absent key is the default with no line', () => {
  const good = [
    ['cellular-viz.conductor.autoHold', 'on', 'on'], ['cellular-viz.conductor.knobTurn', '128', 128],
    ['cellular-viz.conductor.faders', JSON.stringify([0, 0.5, 1, null, 0.25, null, null, 0.75]), [0, 0.5, 1, null, 0.25, null, null, 0.75]],
    ['conductor.profiles', JSON.stringify({ 'projector 1': { offsetMs: 40 }, home: { offsetMs: -20 } }), { 'projector 1': { offsetMs: 40 }, home: { offsetMs: -20 } }],
    ['cellular-viz.lcxl3.page', 'scene', 'scene'], ['cellular-viz.audioIn.device', 'BlackHole', 'BlackHole'],
    ['audition.verdicts', JSON.stringify({ '24-paint-pour.html': { verdict: 'keep', note: 'yes' } }), { '24-paint-pour.html': { verdict: 'keep', note: 'yes' } }],
    ['audition.stamp', JSON.stringify('audition-20261214-200000'), 'audition-20261214-200000'],
    ['flowlab.saved', JSON.stringify([LOOK]), [LOOK]],
  ];
  for (const [k, text, want] of good) { const r = readOf(k, text); assert.deepEqual(r.v, want, k); assert.deepEqual(r.lines, [], k); }
  for (const k of Object.keys(St.KEYS)) { const r = readOf(k); assert.deepEqual(r.v, St.KEYS[k].fallback, k); assert.deepEqual(r.lines, [], `${k}: absent is quiet`); }
  assert.throws(() => St.read(store(), 'unlisted.key'), /not a listed key/);
  const blocked = { getItem: () => { throw new Error('SecurityError'); } };
  assert.equal(St.read(blocked, 'cellular-viz.lcxl3.page'), 'beat', 'storage blocked: the default');
});

test('stored: a bad value falls to the default with one line in the console and the notice, never a crash', () => {
  const bad = [
    ['cellular-viz.conductor.autoHold', 'yes', 'off'], ['cellular-viz.conductor.autoHold', '', 'off'],
    ['cellular-viz.conductor.knobTurn', '9999', 96], ['cellular-viz.conductor.knobTurn', '4', 96], ['cellular-viz.conductor.knobTurn', '12.5', 96], ['cellular-viz.conductor.knobTurn', 'NaN', 96],
    ['cellular-viz.conductor.faders', '{oops', new Array(8).fill(null)], ['cellular-viz.conductor.faders', '[1,2]', new Array(8).fill(null)],
    ['cellular-viz.conductor.faders', JSON.stringify([0.5, 2, -1, 'x', null, null, null, null]), [0.5, null, null, null, null, null, null, null]],
    ['conductor.profiles', '[]', {}], ['conductor.profiles', 'null', {}],
    ['conductor.profiles', JSON.stringify({ ok: { offsetMs: 10 }, '<img src=x onerror=alert(1)>': { offsetMs: 0 }, far: { offsetMs: 9000 }, nan: { offsetMs: 'x' } }), { ok: { offsetMs: 10 } }],
    ['cellular-viz.lcxl3.page', 'mixer', 'beat'],
    ['cellular-viz.audioIn.device', 'x'.repeat(201), null], ['cellular-viz.audioIn.device', '   ', null],
    ['audition.verdicts', JSON.stringify({ '24-paint-pour.html': { verdict: 'yes' }, '../x.html': { verdict: 'keep' }, '23-shape-shifter.html': { verdict: 'drop' } }), { '23-shape-shifter.html': { verdict: 'drop' } }],
    ['audition.stamp', JSON.stringify('today'), null], ['audition.stamp', 'not json', null],
    // the review's case (#532): no palette colour and no forces/obstacles/sources lists made Flow Lab throw
    ['flowlab.saved', JSON.stringify([LOOK, { name: 'ok', params: { a: 1 }, palette: [] }, { ...LOOK, palette: [] }, { ...LOOK, sources: undefined }, { ...LOOK, forces: [{}] },
      { ...LOOK, params: { a: 'x' } }, 7, { ...LOOK, palette: ['red'] },
      // the second review's cases: no music (read on every kick), a source with no colour index, a band source with no rate
      { ...LOOK, music: undefined }, { ...LOOK, music: { kick: 'pulse' } }, { ...LOOK, sources: [{ x: 0.2, y: 0.5, r: 0.01, rate: 3 }] }, { ...LOOK, sources: [{ band: 'top', c: 0 }] }]), [LOOK]],
    ['flowlab.saved', '{}', []],
  ];
  for (const [k, text, want] of bad) {
    const r = readOf(k, text);
    assert.deepEqual(r.v, want, `${k} = ${text}`);
    assert.equal(r.lines.length, 1, `${k}: one line`); assert.match(r.lines[0], new RegExp(`^stored setting ${k.replace(/\./g, '\\.')} \\(.+\\): .+; dropped to the default$`));
    assert.deepEqual(r.says, r.lines, 'the same line in the page notice');
  }
  // the profiles' names reach the page's HTML: only names the check allows
  const p = readOf('conductor.profiles', JSON.stringify({ '<b>x</b>': { offsetMs: 1 } }));
  assert.deepEqual(p.v, {}); assert.match(p.lines[0], /\(a bad name\)/);
  assert.match(src('clock-conductor.html'), /if \(!\/\^\[\\w \.-\]\{1,40\}\$\/\.test\(n\)\) \{ say\('profile name/, 'a new profile name is checked before it is kept');
  // the same rule as the import of a profiles file
  assert.deepEqual(C.importProfiles(JSON.stringify({ version: 1, profiles: { ok: { offsetMs: 10 } } })), readOf('conductor.profiles', JSON.stringify({ ok: { offsetMs: 10 } })).v);
  // and the same verdict rule as the audition file's check
  const v = { '24-paint-pour.html': { verdict: 'keep', note: 'n' } };
  assert.deepEqual(AU.checkVerdicts({ version: 1, stamp: 'audition-20261214-200000', verdicts: v }), []); assert.deepEqual(readOf('audition.verdicts', JSON.stringify(v)).v, v);
});

test('stored: audio-in.js (in every scene page, without stored.js) keeps the same rule for the device', async () => {
  for (const [text, kept] of [['BlackHole', true], ['x'.repeat(201), false], ['   ', false], ['M-Track', true]]) {
    const warns = [], st = store({ 'cellular-viz.audioIn.device': text });
    const was = console.warn; console.warn = m => warns.push(String(m));
    // the stored device is read when the input is made (create), before any device is asked for
    try { AudioIn.create({ clock: Clock.create({ now: () => 0 }), source: 'clock', storage: st, device: null }); }
    finally { console.warn = was; }
    const mine = warns.filter(w => /stored setting cellular-viz\.audioIn\.device/.test(w));
    assert.equal(mine.length, kept ? 0 : 1, `${JSON.stringify(text).slice(0, 20)}: ${mine}`);
    assert.equal(St.read(store({ 'cellular-viz.audioIn.device': text }), 'cellular-viz.audioIn.device', { warn: () => {} }) !== null, kept, 'stored.js agrees');
  }
});

test('stored: the scene host drops stored knob and switch values its scene does not take, with a line', () => {
  const MOD = { CONTROLS: [
    { name: 'beat', label: 'beat', kind: 'range', default: 0.5 },
    { name: 'speed', label: 'speed', kind: 'range', default: 0.5 },
    { name: 'colours', label: 'colours', kind: 'choice', values: ['cool', 'warm'], default: 'cool' },
    { name: 'lights', label: 'lights', kind: 'switch', default: false, trigger: 'lights' },
  ], MACROS: [{ name: 'speed', default: 0.5 }], TRIGGERS: [{ name: 'lights' }] };
  const resolved = resolveMap({ search: '?map=knob6.speed_button1.lights_button2.colours', mod: MOD, slot: null, report: m => { throw new Error(m); } });
  const warns = [], was = console.warn; console.warn = m => warns.push(String(m));
  try {
    const st = store({ k: JSON.stringify({ speed: 7, gone: 0.5 }) });
    const v = createValues({ resolved, mod: MOD, clock: { fader: () => null }, Clock, params: {}, store: st, key: 'k', now: () => 0 });
    assert.equal(v.of('speed'), null, 'a knob value out of 0..1 is dropped (no longer clamped to 1)');
    assert.match(warns.join('\n'), /stored setting k \(knob values\): 2 value\(s\) this scene does not take; dropped to the default/);
    // the controller replaces a restored value: a good one restored, then the knob turned from it
    const st2 = store({ k: JSON.stringify({ speed: 0.7 }) });
    const v2 = createValues({ resolved, mod: MOD, clock: { fader: () => null }, Clock, params: {}, store: st2, key: 'k', now: () => 0 });
    assert.equal(v2.of('speed'), 0.7, 'restored');
    v2.message({ type: 'step', v: 1, slot: 'A', control: 'knob6', steps: 6, delta: 0.1 });
    assert.ok(Math.abs(v2.of('speed') - 0.8) < 1e-12, 'the controller moves it from there');
    warns.length = 0;
    const st3 = store({ b: JSON.stringify({ lights: 'yes', colours: 'neon' }) });
    const btn = createButtons({ resolved, mod: MOD, ctl: { pressTrigger() {}, releaseTrigger() {} }, scene: null, store: st3, key: 'b', now: () => 0 });
    assert.ok(btn, 'no crash on bad stored switches');
    assert.equal(warns.filter(w => /stored setting b \(switches\): (lights|colours): /.test(w)).length, 2, warns.join('\n'));
    // broken JSON, a number, a list, a name the scene does not have: each one line, no crash (review #532)
    for (const [text, want] of [['{oops', /not an object of switch values/], ['5', /not an object of switch values/], ['[]', /not an object of switch values/], [JSON.stringify({ gone: true }), /1 name\(s\) this scene does not have/], ['', /not an object of switch values/]]) {
      warns.length = 0;
      assert.doesNotThrow(() => createButtons({ resolved, mod: MOD, ctl: { pressTrigger() {}, releaseTrigger() {} }, scene: null, store: store({ b: text }), key: 'b', now: () => 0 }), text);
      assert.equal(warns.length, 1, `${text}: ${warns}`); assert.match(warns[0], want);
    }
    // a dropped switch value is not saved back (second review #532): the store keeps only what the scene takes
    warns.length = 0;
    const st5 = store({ b: JSON.stringify({ lights: 'yes', colours: 'warm' }) });
    createButtons({ resolved, mod: MOD, ctl: { pressTrigger() {}, releaseTrigger() {} }, scene: null, store: st5, key: 'b', now: () => 0 }).message({ type: 'button', slot: 'A', n: 2, down: true });
    assert.equal(JSON.parse(st5.m.get('b')).lights, undefined, 'the bad lights value is gone from the store');
    for (const text of ['{oops', '5', '[]', '']) {
      warns.length = 0;
      const vv = createValues({ resolved, mod: MOD, clock: { fader: () => null }, Clock, params: {}, store: store({ k: text }), key: 'k', now: () => 0 });
      assert.equal(vv.of('speed'), null, text);
      assert.equal(warns.length, 1, `${text}: ${warns}`); assert.match(warns[0], /stored setting k \(knob values\): not an object of values; dropped to the default/);
    }
  } finally { console.warn = was; }
});

test('stored: the conductor restores its faders only until the controller moves one (the controller is the source of truth)', () => {
  const page = src('clock-conductor.html');
  const restore = page.indexOf('let faderPos = stored(C.FADERS_KEY)'), onFader = page.indexOf('function onFader(n, raw) {');
  assert.ok(restore > 0 && onFader > restore);
  const body = page.slice(onFader, page.indexOf('\n}', onFader));
  assert.match(body, /faderPos\[n - 1\] = C\.faderLevel\(raw\);\s*publisher\.setFaders\(faderPos\);/, 'a controller fader replaces the stored position and is sent at once');
  assert.match(page, /knobTurn = C\.knobTurnOf\(location\.search, String\(stored\(C\.KNOB_TURN_KEY\)\)\)/, 'the address still wins over the stored knob turn');
  assert.equal(C.knobTurnOf('?knobTurn=64', '128'), 64);
});
