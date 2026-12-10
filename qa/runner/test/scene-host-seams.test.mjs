// The scene host's fixes and seams for stage 2 (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, "Stage 2, made concrete"; the
// user's rulings of 8 Dec in the pull request): Play without a reset, a HUD that never throws, page options as text or
// true/false, the adapter's seed rule, the controls seam (raw events, release too), the before-frame seam and the size cap. A stand-in
// scene through bootHost, as scene-host-module.test.mjs does; a scene using none of it is covered there and by the
// proofs (host-proof-*.test.mjs), which stay identical.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootHost, checkAdapter } from '../../../experiments/scene-host.js';
import { readdirSync, readFileSync } from 'node:fs';

function fakeEl(id) {
  const listeners = {};
  return { id, tagName: 'DIV', children: [], textContent: '', value: '', style: {}, classList: { toggle() {} }, listeners,
    appendChild(c) { this.children.push(c); return c; }, addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    fire(t, e = {}) { for (const f of listeners[t] || []) f({ target: this, preventDefault() {}, ...e }); }, click() { this.fire('click'); } };
}
function fakeDoc() {
  const els = new Map(['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut'].map(id => [id, fakeEl(id)]));
  const canvas = fakeEl('c'); canvas.clientWidth = 960; canvas.clientHeight = 540; canvas.width = 300; canvas.height = 150; canvas.getContext = () => ({});
  els.set('c', canvas);
  const createElement = () => { const e = fakeEl(''); let id = ''; Object.defineProperty(e, 'id', { get: () => id, set: v => { id = v; els.set(v, e); } }); return e; };
  return { title: '', documentElement: { style: { setProperty() {} } }, getElementById: id => els.get(id) || null, createElement, els };
}
function fakeWin(search, { random = null } = {}) {
  let T = 1000, id = 0;
  const rafs = new Map(), calm = [], replaced = [], listeners = {};
  let panicErrors = 0;
  return { performance: { now: () => T }, location: { search, href: 'http://x/scene.html' + search }, devicePixelRatio: 1, console: { error() {} },
    crypto: random === null ? undefined : { getRandomValues: a => { a[0] = random; return a; } },
    history: { state: null, replaceState: (s, t, u) => replaced.push(String(u)) },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    fire(t, e) { for (const f of listeners[t] || []) f({ preventDefault() {}, target: null, ...e }); }, listeners,
    __panic: { calm: r => calm.push(r) }, __panicError() { panicErrors++; },
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    tick(dt = 1000 / 60) { T += dt; const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(T); },
    get calm() { return calm; }, get replaced() { return replaced; }, get panicErrors() { return panicErrors; } };
}
function fakeClock() {
  const c = { playing: false, knobs: Array(8).fill(null), read: () => ({ beats: 0 }), beatGain: () => null, start() { c.playing = true; }, stop() { c.playing = false; }, setMuted() {} };
  return { create: () => c, c };
}
const fakeAudioIn = (hits = () => []) => {
  const a = { now: 1, bw: { w: 1 }, steps: 0, start() { return a; }, forceConfidence() {}, frameStart() {}, due: () => hits(), beatWeight: () => 1,
    readEnergy: () => { a.steps++; return { kick: 0, steps: a.steps }; }, read: () => { a.steps++; return { kick: 0 }; }, get energy() { return { kick: 0, steps: a.steps }; }, stop() {} };
  return { create: () => a, qa: (x, t) => t };
};
// a bare scene: no reset, no release, no setRenderScale, and a view with no render size (as 16 and 26 have)
function bare() {
  const log = { inits: [], frames: [], presses: [], releases: [] };
  const scene = { init(gl, o) { log.inits.push(o); }, resize() {}, frame(i) { log.frames.push(i); }, press(i, h) { log.presses.push([i, h]); return true; }, dispose() {},
    qa: { metrics: {}, view: {}, triggerLog: [], triggerEnv: {} } };
  return { log, scene };
}
const HOST = extra => ({
  title: '98 · Bare', hudName: '98 bare', surface: 'field', theme: {}, drop: [16, 0], lanes: ['kick'], knobs: {}, macroAliases: [], detail: [],
  hud: () => '', qa: () => ({}), ...extra,
});
async function boot(search, { host, scene, random = null, hits, withRelease = false } = {}) {
  const AudioIn = fakeAudioIn(hits);
  if (withRelease) scene.release = (i) => { scene.released = (scene.released || []).concat(i); return true; };
  const mod = { default: scene, MACROS: [{ slot: 'macro1', name: 'density', label: 'density', default: 0.5 }],
    TRIGGERS: [{ slot: 'trigger1', name: 'burst', label: 'burst', key: 'Z' }, { slot: 'trigger2', name: 'freeze', label: 'freeze', key: 'C' }], intensityOf: x => x, HOST: host };
  const win = fakeWin(`?s=98-bare${search}`, { random }), doc = fakeDoc(), Clock = fakeClock();
  const h = await bootHost({ window: win, document: doc, Clock, AudioIn, importer: async () => mod });
  assert.ok(!h.failed, String(h.errors));
  return { win, doc, host: h, clock: Clock.c, audio: AudioIn.create() };
}

test('host seams: Play starts a scene that has no reset; the HUD of a view with no render size does not throw', async () => {
  const { log, scene } = bare();
  const { win, doc, host, clock } = await boot('', { host: HOST(), scene });
  doc.els.get('play').click();
  assert.equal(clock.playing, true); assert.equal(doc.els.get('play').textContent, '■ Stop');
  win.tick(); win.tick(300);
  assert.equal(win.panicErrors, 0); assert.deepEqual(host.errors, []); assert.equal(log.frames.length, 2);
  assert.match(doc.els.get('hud').textContent, /^98 bare · bar 0\/16 · 120 bpm · ▶\n960×540 \(field, 8-bit\) · \d+ fps$/);
  // the rows a scene without release or setRenderScale does not have
  assert.equal('releaseTrigger' in win.__qa, false); assert.equal('setRenderScale' in win.__qa, false);
  host.dispose();
});

test('host seams: hudLine owns the HUD; a failing line shows its error and never reaches the frame', async () => {
  const { scene } = bare();
  const { win, doc, host } = await boot('', { host: HOST({ hudLine: ({ bar, params }) => `98 · bar ${bar}/32 · seed ${params.seed}` }), scene });
  win.tick(300);
  assert.equal(doc.els.get('hud').textContent, '98 · bar 0/32 · seed 1');
  host.dispose();
  const { scene: s2 } = bare();
  const b = await boot('', { host: HOST({ hudLine: () => { throw new Error('no such row'); } }), scene: s2 });
  b.win.tick(300); b.win.tick(300);
  assert.equal(b.doc.els.get('hud').textContent, '98 bare · HUD error: no such row');
  assert.equal(b.win.panicErrors, 0); assert.deepEqual(b.host.errors, []);
  b.host.dispose();
});

test('host seams: page options as whole, real, true/false and text (with choices), passed to init', async () => {
  const detail = [['nodes', 1, 9, 4], ['dotLum', 0, 2, 0.7, 'real'], ['conserve', false], ['scene', 'lattice', ['lattice', 'fluid']], ['dye', 'bands']];
  const { log, scene } = bare();
  const { host } = await boot('&nodes=6.6&dotLum=1.25&conserve=1&scene=fluid&dye=rings', { host: HOST({ detail }), scene });
  assert.deepEqual(log.inits[0], { width: 960, height: 540, seed: 1, renderScale: 0.5, nodes: 7, dotLum: 1.25, conserve: true, scene: 'fluid', dye: 'rings' });
  host.dispose();
  const d2 = bare();
  const b = await boot('&dotLum=9&conserve=maybe&scene=nope', { host: HOST({ detail }), scene: d2.scene });
  assert.deepEqual(d2.log.inits[0], { width: 960, height: 540, seed: 1, renderScale: 0.5, nodes: 4, dotLum: 2, conserve: false, scene: 'lattice', dye: 'bands' }, 'out of range clamps; a bad value keeps the default');
  b.host.dispose();
  for (const bad of [['scene', 'x', ['a', 'b']], ['k', 1, 2], ['k', 1, 2, 3, 'float'], ['k', null]]) assert.match(checkAdapter(HOST({ detail: [bad] })), /HOST\.detail/, JSON.stringify(bad));
  assert.equal(checkAdapter(HOST({ detail })), null);
});

test('host seams: the adapter\'s seed rule, random when none is given and written to the address bar; else as before', async () => {
  const seed = ({ q, num, random }) => (q('seed') !== null ? { seed: num('seed', 1, 4294967295) } : { seed: random() || 1, write: true });
  const a = bare();
  const r = await boot('', { host: HOST({ seed }), scene: a.scene, random: 3000000000 });
  assert.equal(r.host.params.seed, 3000000000); assert.equal(a.log.inits[0].seed, 3000000000);
  assert.deepEqual(r.win.replaced, ['http://x/scene.html?s=98-bare&seed=3000000000']);
  r.host.dispose();
  const b = bare();
  const g = await boot('&seed=4000000000', { host: HOST({ seed }), scene: b.scene, random: 7 });
  assert.equal(g.host.params.seed, 4000000000, 'a given seed, beyond the host\'s own 1e6'); assert.deepEqual(g.win.replaced, []);
  g.host.dispose();
  const c = bare();
  const n = await boot('&seed=4000000000', { host: HOST(), scene: c.scene, random: 7 });
  assert.equal(n.host.params.seed, 1e6, 'no rule: the host\'s range as before'); assert.deepEqual(n.win.replaced, []);
  n.host.dispose();
  assert.match(checkAdapter(HOST({ seed: 1 })), /HOST\.seed must be a function/);
});

test('host seams: setup sees the window, document, params and scene (a label overlay); its controls(t) as before', async () => {
  const { scene } = bare();
  let seen = null;
  const setup = ctx => { seen = ctx; const ov = ctx.doc.createElement('canvas'); ov.id = 'ov'; return () => ({ labels: ctx.params.labels }); };
  const { win, doc, host } = await boot('&labels=0', { host: HOST({ setup }), scene });
  assert.equal(seen.win, win); assert.equal(seen.doc, doc); assert.equal(seen.params, host.params); assert.equal(seen.scene, scene);
  assert.ok(doc.els.get('ov'));
  win.tick();
  assert.equal(host.state.ctlNow.labels, false);
  host.dispose();
});

test('host seams: the controls seam sees every raw event, release too, may handle it, and shapes the frame\'s controls', async () => {
  const { log, scene } = bare();
  const events = [];
  const controls = ctx => ({
    // a hold trigger (2: press on pointerdown, release on pointerup or the key's keyup), a macro that switches a mode,
    // an unmapped knob through its own pick-up
    event(ev) {
      events.push([ev.type, ev.i ?? ev.key, ev.via]);
      if (ev.type === 'press' && ev.i === 2 && ev.via === 'button') return true;
      if (ev.type === 'down' && ev.i === 2) { ctx.press(2, 0); return true; }
      if ((ev.type === 'up' && ev.i === 2) || (ev.type === 'keyup' && ev.key.toLowerCase() === 'c')) { ctx.release(2); return true; }
      if (ev.type === 'macro' && ev.i === 1) { ctx.params.variant = 'manual'; ctx.setMacro(1, ev.v); return true; }
      return false;
    },
    frame(c) { return { ...c, macro: ctx.params.macro.slice(), thick: ctx.knob(2, 0.25), variant: ctx.params.variant || 'auto' }; },
  });
  const { win, doc, host, clock } = await boot('', { host: HOST({ controls }), scene, withRelease: true });
  const t2 = doc.els.get('t2');
  t2.click(); assert.deepEqual(log.presses, [], 'the click on a hold button is the seam\'s');
  t2.fire('pointerdown'); assert.deepEqual(log.presses, [[2, 0]]);
  t2.fire('pointerup'); assert.deepEqual(scene.released, [2]);
  win.fire('keydown', { key: 'c' }); assert.deepEqual(log.presses, [[2, 0], [2, 0]], 'the key press: the host\'s own');
  win.fire('keyup', { key: 'C' }); assert.deepEqual(scene.released, [2, 2]);
  doc.els.get('t1').click(); assert.deepEqual(log.presses.at(-1), [1, 0], 'an unhandled press: the host presses');
  win.__qa.releaseTrigger(1); assert.deepEqual(scene.released, [2, 2, 1]);
  win.__qa.setMacro(1, 0.9);
  assert.equal(host.params.macro[0], 0.9); assert.equal(host.params.variant, 'manual');
  // the unmapped knob: nothing until it moves past the pick-up, then the knob
  clock.knobs = [null, 0.6, null, null, null, null, null, null]; win.tick();
  assert.equal(log.frames.at(-1).controls.thick, 0.25, 'picked up only once it moves');
  clock.knobs = [null, 0.8, null, null, null, null, null, null]; win.tick();
  assert.deepEqual([log.frames.at(-1).controls.thick, log.frames.at(-1).controls.variant], [0.8, 'manual']);
  assert.deepEqual(log.frames.at(-1).controls.macro, [0.9]); assert.equal(log.frames.at(-1).controls.density, 0.9);
  assert.deepEqual(events.map(e => e[0]), ['press', 'down', 'up', 'press', 'keyup', 'press', 'release', 'macro']);
  host.dispose();
  // a scene without the seam gets no release listeners
  const b = bare();
  const plain = await boot('', { host: HOST(), scene: b.scene });
  assert.deepEqual(Object.keys(plain.doc.els.get('t2').listeners), ['click']); assert.equal(plain.win.listeners.keyup, undefined);
  plain.host.dispose();
});

test('host seams: beforeFrame shapes the scene\'s input (a kick count in place of the ages)', async () => {
  const { log, scene } = bare();
  let n = 0;
  const hits = () => (n++ === 1 ? [{ lane: 'kick', time: 0.9 }, { lane: 'kick', time: 0.95 }, { lane: 'kick', time: 0.99 }] : []);
  const beforeFrame = (input, ctx) => { const { kicks, ...rest } = input; return { ...rest, kicks: Math.min(2, ctx.hits.length), kick: ctx.audio.readEnergy().kick }; };
  const { win, host } = await boot('', { host: HOST({ beforeFrame }), scene, hits });
  win.tick(); win.tick();
  assert.deepEqual(log.frames.map(f => f.kicks), [0, 2]); assert.equal(log.frames[1].kick, 0); assert.ok(Array.isArray(log.frames[1].controls ? [] : null));
  host.dispose();
  assert.match(checkAdapter(HOST({ beforeFrame: {} })), /HOST\.beforeFrame/); assert.match(checkAdapter(HOST({ controls: 1 })), /HOST\.controls/); assert.match(checkAdapter(HOST({ hudLine: '' })), /HOST\.hudLine/);
});

test('host seams: maxSize caps the drawing buffer (a page that drew at 1024x1024, stretched); without it 3840x2160 as before', async () => {
  for (const [host, size] of [[HOST({ maxSize: [1024, 1024] }), [1024, 1024]], [HOST({ maxSize: [800, 450] }), [800, 450]], [HOST(), [1920, 1080]]]) {
    const { log, scene } = bare();
    const sizes = []; scene.resize = (w, h) => sizes.push([w, h]);
    const { win, doc, host: h } = await boot('', { host, scene });
    const c = doc.els.get('c'); c.clientWidth = 1920; c.clientHeight = 1080;
    h.loop.resize();
    assert.deepEqual([c.width, c.height], size);
    assert.ok(sizes.every(([w, hh]) => w <= size[0] && hh <= size[1]), 'the scene is never sized over the cap');
    c.clientWidth = 640; c.clientHeight = 360; h.loop.resize();
    assert.deepEqual([c.width, c.height], [640, 360], 'under the cap the buffer follows the canvas');
    assert.deepEqual(sizes.at(-1), [640, 360]);
    h.dispose(); void win; void log;
  }
  for (const bad of [[1024], [0, 10], [1024.5, 10], '1024x1024', [1024, '1024']]) assert.match(checkAdapter(HOST({ maxSize: bad })), /HOST\.maxSize/);
  assert.equal(checkAdapter(HOST({ maxSize: [1024, 1024] })), null);
});

test('host seams: ownEnergy, the scene steps the energy once a frame through audio.read(), the loop does not as well', async () => {
  for (const ownEnergy of [true, undefined]) {
    const { log, scene } = bare();
    scene.frame = input => { log.frames.push(input); input.audioIn.read(); };
    const beforeFrame = (input, ctx) => ({ ...input, audioIn: ctx.audio });
    const { win, host, audio } = await boot('', { host: HOST({ beforeFrame, ...(ownEnergy === undefined ? {} : { ownEnergy }) }), scene });
    win.tick(); win.tick(); win.tick();
    assert.equal(audio.steps, ownEnergy ? 3 : 6, ownEnergy ? 'once a frame: the scene\'s read()' : 'without the flag the loop steps as before (readEnergy, then the scene\'s read)');
    assert.equal(typeof log.frames[0].energy, 'object');
    host.dispose();
  }
  assert.match(checkAdapter(HOST({ ownEnergy: 1 })), /HOST\.ownEnergy/); assert.equal(checkAdapter(HOST({ ownEnergy: true })), null);
});

test('host seams: every hosted module that steps audio-in itself (audio.read() or readEnergy()) declares ownEnergy: true', () => {
  const dir = new URL('../../../experiments/', import.meta.url);
  const own = [];
  for (const f of readdirSync(dir).filter(f => /^\d{2}-.*\.mjs$/.test(f))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    if (!/^export const HOST = \{/m.test(src) || !/\baudio\.read\(\)|\.readEnergy\(\)/.test(src)) continue;
    // read from the source, not imported: a module may need its page's classic helper as a global (16-dive.js)
    assert.match(src, /^\s*ownEnergy: true,/m, `${f} steps the energy itself; without ownEnergy the loop steps it a second time each frame`);
    own.push(f);
  }
  assert.ok(own.includes('26-lattice-gas.mjs'), String(own));
});
