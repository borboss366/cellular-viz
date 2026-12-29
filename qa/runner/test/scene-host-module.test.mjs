// The scene host: a scene module that brings its own adapter (`export const HOST`), so a new hosted scene is new files
// only (docs/done/CELLULAR_VIZ_BRIEF_GLYPH_RAIN.md, "How it ships"). A stand-in module with HOST runs through bootHost; a
// bad HOST fails with the field named; a name with neither fails as before; the three listed scenes keep ADAPTERS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootHost, ADAPTERS, checkAdapter } from '../../../experiments/scene-host.js';
import * as A28 from '../../../experiments/28-aurora.mjs';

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
// a scene module with the shape the host needs, recording init and frames
function standIn(host) {
  const log = { inits: [], frames: [] };
  const scene = { init(gl, o) { log.inits.push(o); }, resize() {}, frame(i) { log.frames.push(i); }, press() { return true; }, release() { return true; }, reset() {}, dispose() {},
    setRenderScale: s => s, qa: { metrics: { w: 0.5, beat: { g: 1 } }, view: { render: [480, 270] }, triggerLog: [], triggerEnv: {} } };
  const mod = { default: scene, MACROS: [{ slot: 'macro1', name: 'speed', label: 'speed', default: 0.5 }, { slot: 'macro2', name: 'intensity', label: 'i', default: 0.75 }],
    TRIGGERS: [{ slot: 'trigger1', name: 'go', label: 'go', key: 'Z' }], intensityOf: x => x };
  if (host !== undefined) mod.HOST = host;
  return { mod, log };
}
const GOOD = () => ({
  title: '99 · Stand-in', hudName: '99 stand-in', surface: 'grid', theme: { h3: '#ff00ff' }, drop: [16, 4], lanes: ['kick'],
  knobs: { speed: 3 }, macroAliases: ['speed'], detail: [['cells', 1, 9, 4]],
  hud: (m, v) => ` · w ${m.w.toFixed(2)}`, qa: ({ S, params }) => ({ get standIn() { return { w: S.metrics.w, speedKnob: params.speedKnob }; } }),
});
async function boot(name, mod, search = '') {
  const win = fakeWin(`?s=${name}${search}`), doc = fakeDoc();
  let imported = 0;
  const host = await bootHost({ window: win, document: doc, Clock: fakeClock(), AudioIn: fakeAudioIn(), importer: async () => { imported++; return mod; } });
  return { win, doc, host, imported: () => imported };
}

test('host module: a scene that exports HOST runs with that adapter', async () => {
  const { mod, log } = standIn(GOOD());
  const { win, doc, host, imported } = await boot('99-stand-in', mod, '&cells=7&speedKnob=5&speed=0.2');
  assert.ok(!host.failed, String(host.errors)); assert.equal(imported(), 1);
  assert.equal(doc.title, '99 · Stand-in'); assert.equal(doc.documentElement.style.props['--h3'], '#ff00ff');
  assert.equal(host.params.speedKnob, 5); assert.deepEqual(host.params.macro, [0.2, 0.75]);
  assert.deepEqual(log.inits, [{ width: 960, height: 540, seed: 1, renderScale: 0.5, cells: 7 }]);
  assert.equal(win.__qaNextDrop(5), 20);
  win.tick();
  assert.deepEqual(Object.keys(log.frames[0].controls), ['speed', 'intensity', 'beatGain']);
  assert.deepEqual(win.__qa.standIn, { w: 0.5, speedKnob: 5 });
  assert.match(doc.els.get('hud').textContent, /^99 stand-in · bar 0\/16 · w 0\.50/);
  assert.deepEqual(win.calm, []);
  host.dispose();
});

test('host module: a bad HOST fails with a host error naming the field, never a crash', async () => {
  const bad = [
    [null, /HOST must be an object/], [[], /HOST must be an object/], [{ ...GOOD(), title: '' }, /HOST\.title/], [{ ...GOOD(), hudName: 3 }, /HOST\.hudName/],
    [{ ...GOOD(), surface: undefined }, /HOST\.surface/], [{ ...GOOD(), theme: { h3: 1 } }, /HOST\.theme/], [{ ...GOOD(), drop: [16] }, /HOST\.drop/],
    [{ ...GOOD(), drop: [16, NaN] }, /HOST\.drop/], [{ ...GOOD(), lanes: [] }, /HOST\.lanes/], [{ ...GOOD(), lanes: 'kick' }, /HOST\.lanes/],
    [{ ...GOOD(), knobs: { speed: 9 } }, /HOST\.knobs/], [{ ...GOOD(), knobs: { speed: 1.5 } }, /HOST\.knobs/], [{ ...GOOD(), knobs: null }, /HOST\.knobs/],
    [{ ...GOOD(), macroAliases: [1] }, /HOST\.macroAliases/], [{ ...GOOD(), detail: [['cells', 1, 9]] }, /HOST\.detail/],
    [{ ...GOOD(), hud: 'x' }, /HOST\.hud must be a function/], [{ ...GOOD(), qa: undefined }, /HOST\.qa must be a function/],
    [{ ...GOOD(), setup: 1 }, /HOST\.setup/], [{ ...GOOD(), qaTail: {} }, /HOST\.qaTail/],
  ];
  for (const [h, re] of bad) {
    const { mod, log } = standIn(h);
    const { win, doc, host } = await boot('99-stand-in', mod);
    assert.ok(host.failed, String(re)); assert.deepEqual(win.calm, ['host error'], String(re));
    assert.match(win.__qa.errors[0], /^scene "99-stand-in": /); assert.match(win.__qa.errors[0], re); assert.match(doc.els.get('hud').textContent, re);
    assert.equal(log.inits.length, 0, 'the scene is not started');
  }
  assert.equal(checkAdapter(GOOD()), null);
  const { setup, qaTail, ...noOptional } = { ...GOOD(), setup: () => () => ({}), qaTail: () => ({}) };
  assert.equal(checkAdapter(noOptional), null, 'setup and qaTail are optional');
});

test('host module: a valid name with neither an ADAPTERS entry nor HOST fails as before', async () => {
  const { mod, log } = standIn();
  const { win, host, imported } = await boot('99-stand-in', mod);
  assert.ok(host.failed); assert.equal(imported(), 1); assert.deepEqual(win.calm, ['unknown scene']);
  assert.match(win.__qa.errors[0], /unknown scene "99-stand-in": the host runs 28-aurora, 29-neon-tunnel, 18-little-bang-2, or a module that exports HOST/);
  assert.equal(log.inits.length, 0);
  // a HOST on a module that is not a scene module is still a load error
  const { win: w2, host: h2 } = await boot('99-stand-in', { HOST: GOOD() });
  assert.ok(h2.failed); assert.deepEqual(w2.calm, ['load error']); assert.match(w2.__qa.errors[0], /not a scene module/);
});

test('host module: the three listed scenes keep their ADAPTERS entry, whatever HOST they export', async () => {
  for (const name of Object.keys(ADAPTERS)) assert.equal(checkAdapter(ADAPTERS[name]), null, `${name}'s entry has the shape HOST must have`);
  const { mod } = standIn({ ...GOOD(), title: 'not used' });
  const real = { ...mod, MACROS: A28.MACROS, TRIGGERS: A28.TRIGGERS, intensityOf: A28.intensityOf };
  const { doc, host, win } = await boot('28-aurora', real);
  assert.ok(!host.failed, String(host.errors)); assert.equal(doc.title, '28 · Aurora'); assert.ok('aurora' in win.__qa); assert.ok(!('standIn' in win.__qa));
  host.dispose();
  const { host: h2, win: w2 } = await boot('28-aurora', { ...real, HOST: 'broken' });
  assert.ok(!h2.failed, 'a listed scene never reads HOST'); assert.deepEqual(w2.calm, []); h2.dispose();
});
