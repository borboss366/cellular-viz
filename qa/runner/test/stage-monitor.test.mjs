// The stage monitor (stage-monitor.html + stage-monitor.js; docs/CELLULAR_VIZ_BRIEF_STAGE_WINDOW.md, "The monitor").
// No browser here: the pure parts of MonitorLib (finding the scene canvas through the stage's layer, the slot and its
// scene frame; the labels and LIVE; the blend; the rate choice from the stage's frame intervals). The canvas is found
// through a real SlotLib instance (slot.js) on a fake document, so a change in how the slot keeps its frame or its
// scene name shows here. The page's wiring is checked in its source. The copy's cost and the picture's look are
// measured in Chrome (the PR's tables).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const EX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../experiments');
const SetLib = require(path.join(EX, 'set.js'));
const SlotLib = require(path.join(EX, 'slot.js'));
const M = require(path.join(EX, 'stage-monitor.js'));
const SET = JSON.parse(fs.readFileSync(path.join(EX, 'set.json'), 'utf8'));

// ---------- a slot.html as a layer: a real SlotLib on a fake document; each scene frame has a canvas #c ----------
function el(tag) {
  const e = { tagName: tag.toUpperCase(), attrs: {}, listeners: {}, children: [], parentNode: null, className: '', src: '',
    setAttribute(k, v) { this.attrs[k] = String(v); }, addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this); this.parentNode = null; },
    querySelectorAll() { return []; } };
  const cls = new Set();
  e.classList = { toggle(c, on) { if (on) cls.add(c); else cls.delete(c); }, contains: c => cls.has(c) };
  return e;
}
const canvas = name => ({ name, width: 1920, height: 1080, getContext() { return null; } });
function layer(slot, o = {}) {
  const stage = el('div'), cover = el('div'), made = [];
  const doc = { title: '', getElementById: id => (id === 'stage' ? stage : id === 'cover' ? cover : null),
    createElement(t) { const f = el(t); made.push(f); if (o.noCanvas) f.contentDocument = { getElementById: () => null };
      else { const c = canvas(`${slot}${made.length}`); f.canvas = c; f.contentDocument = { getElementById: id => (id === 'c' ? c : null) }; } return f; } };
  const noop = () => 0;
  const s = SlotLib.create({ SetLib, doc, set: SET, slot, start: o.start || 0, setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop });
  s.show(o.start || 0);
  return { contentWindow: { __slot: s }, slot: s, made };
}

test('findCanvas: the stage layer -> the slot (window.__slot) -> its scene frame -> #c', () => {
  const A = layer('A');
  assert.equal(M.slotOf(A), A.slot);
  assert.equal(M.findCanvas(A), A.made[0].canvas);
  assert.equal(M.findCanvas(A).width, 1920);
});

test('findCanvas: a slot switch replaces the frame, and the new canvas is found', () => {
  const A = layer('A');
  const first = M.findCanvas(A);
  A.slot.step(1);
  const second = M.findCanvas(A);
  assert.ok(second && second !== first);
  assert.equal(second, A.made[1].canvas);
});

test('findCanvas: nothing to find is null, never a throw', () => {
  assert.equal(M.findCanvas(null), null);
  assert.equal(M.findCanvas({}), null);
  assert.equal(M.findCanvas({ contentWindow: {} }), null);                          // slot.html still loading set.json
  assert.equal(M.findCanvas({ contentWindow: { __slot: { frame: null } } }), null);  // between two scenes
  assert.equal(M.findCanvas(layer('A', { noCanvas: true })), null);
  const denied = { get contentWindow() { throw new Error('SecurityError'); } };
  assert.equal(M.findCanvas(denied), null);
  assert.equal(M.slotState(denied), null);
  const noStream = { contentWindow: { __slot: { frame: { contentDocument: { getElementById: () => ({ width: 1 }) } } } } };
  assert.equal(M.findCanvas(noStream), null);                                       // not a canvas (no getContext)
});

test('findStage: the opener\'s __stage, else null', () => {
  const st = { levels: { a: 1, b: 0 }, layers: { A: {}, B: {} } };
  assert.equal(M.findStage({ opener: { __stage: st } }), st);
  assert.equal(M.findStage({ opener: null }), null);
  assert.equal(M.findStage({ opener: {} }), null);
  assert.equal(M.findStage({ get opener() { throw new Error('gone'); } }), null);
});

test('slotState and the label: the scene\'s name from the slot, the level, LIVE above 0', () => {
  const B = layer('B', { start: 1 });
  const st = M.slotState(B);
  assert.equal(st.scene, SET.scenes[1].name);
  assert.equal(st.coverOn, true);   // the cover stays up until the scene's clock locks (no timers run here)
  assert.equal(st.panicMode, 'off');
  const lab = M.label('B', { ...st, coverOn: false }, 0);
  assert.deepEqual(lab, { slot: 'B', name: SET.scenes[1].name, level: 0, pct: 0, live: false, tag: '' });
  assert.equal(M.label('B', st, 0.5).live, true);
  assert.equal(M.label('B', st, 0.5).pct, 50);
  assert.equal(M.label('B', st, 0.5).tag, 'COVER');
  B.slot.onMessage({ type: 'panic', mode: 'blackout' });
  assert.equal(M.label('B', M.slotState(B), 1).tag, 'BLACKOUT');
  assert.equal(M.label('A', null, 1).name, '(no slot)');
  assert.equal(M.label('A', { scene: null }, 1).name, '(loading)');
});

test('level and LIVE: clamped to 0..1, junk is 0; an eased level near 0 is not LIVE', () => {
  assert.equal(M.level(1.4), 1);
  assert.equal(M.level(-0.2), 0);
  assert.equal(M.level('0.5'), 0);
  assert.equal(M.level(NaN), 0);
  assert.equal(M.isLive(0), false);
  assert.equal(M.isLive(0.001), false);
  assert.equal(M.isLive(0.01), true);
  assert.equal(M.isLive(1), true);
  assert.equal(M.label('A', null, 0.996).pct, 100);
});

test('mixBlend: plus adds the light (as plus-lighter on the stage), over is plain opacity', () => {
  assert.equal(M.mixBlend('plus'), 'add');
  assert.equal(M.mixBlend('over'), 'over');
  assert.equal(M.mixBlend(undefined), 'add');
});

test('due: 30 fps from a 60 Hz stage is every other frame, 15 every fourth', () => {
  for (const [fps, every] of [[30, 2], [15, 4]]) {
    let last = -1e9, n = 0;
    for (let i = 0; i < 120; i++) { const t = i * 1000 / 60 + (i % 3 ? 0.3 : -0.3); if (M.due(last, t, fps)) { last = t; n++; } }
    assert.equal(n, 120 / every, `${fps} fps`);
  }
});

test('sceneWindow: the window the scene canvas lives in, else null', () => {
  const w = { requestAnimationFrame() {} };
  assert.equal(M.sceneWindow({ ownerDocument: { defaultView: w } }), w);
  assert.equal(M.sceneWindow({ ownerDocument: { defaultView: null } }), null);
  assert.equal(M.sceneWindow(null), null);
  assert.equal(M.sceneWindow({ get ownerDocument() { throw new Error('gone'); } }), null);
});

// a fake WebGL2 context that records what createPicture asks of it
function fakeGl() {
  const calls = [];
  const gl = new Proxy({ TEXTURE_2D: 1, RGBA: 2, UNSIGNED_BYTE: 3, BLEND: 4, ONE: 5, ONE_MINUS_SRC_ALPHA: 6, COLOR_BUFFER_BIT: 7, TRIANGLES: 8, LINK_STATUS: 9 }, {
    get(o, k) { if (k in o) return o[k]; return (...a) => { calls.push([k, ...a]); return k === 'getProgramParameter' ? true : {}; }; } });
  return { gl, calls };
}
test('createPicture: a WebGL2 picture; draw uploads the source as a texture (a GPU copy) and blends by mode', () => {
  const { gl, calls } = fakeGl();
  let opts = null;
  const pic = M.createPicture({ getContext(kind, o) { opts = o; return kind === 'webgl2' ? gl : null; } });
  assert.ok(pic);
  assert.equal(opts.preserveDrawingBuffer, true, 'the mix reads the pictures after they are shown');
  const src = { id: 'scene' };
  calls.length = 0;
  pic.draw(src, 1, null);
  assert.deepEqual(calls.find(c => c[0] === 'texImage2D'), ['texImage2D', 1, 0, 2, 2, 3, src]);
  assert.ok(calls.some(c => c[0] === 'disable' && c[1] === gl.BLEND));
  assert.deepEqual(calls.find(c => c[0] === 'uniform1f').slice(2), [1]);
  assert.ok(calls.some(c => c[0] === 'drawArrays'));
  calls.length = 0; pic.draw(src, 0.5, 'add');
  assert.deepEqual(calls.find(c => c[0] === 'blendFunc'), ['blendFunc', gl.ONE, gl.ONE]);
  calls.length = 0; pic.draw(src, 0.5, 'over');
  assert.deepEqual(calls.find(c => c[0] === 'blendFunc'), ['blendFunc', gl.ONE, gl.ONE_MINUS_SRC_ALPHA]);
  assert.equal(M.createPicture({ getContext: () => null }), null, 'no WebGL2: null, never a throw');
  assert.equal(M.createPicture({ getContext() { throw new Error('no'); } }), null);
});

test('parseFps: 15 or 30 fixes the rate, anything else is automatic', () => {
  assert.equal(M.parseFps('?fps=15'), 15);
  assert.equal(M.parseFps('?x=1&fps=30'), 30);
  assert.equal(M.parseFps('?fps=60'), null);
  assert.equal(M.parseFps('?fps=150'), null);
  assert.equal(M.parseFps(''), null);
});

test('rate: 30 while the stage keeps its frames, 15 once it misses 2 % of a window, and it stays at 15', () => {
  const r = M.createRate();
  assert.equal(r.fps, 30);
  for (let i = 0; i < 500; i++) assert.equal(r.push(16.7), 30);
  // one missed frame in 120 (under 2 %): stays
  for (let i = 0; i < 119; i++) r.push(i === 50 ? 33.4 : 16.7);
  assert.equal(r.fps, 30);
  // three missed frames apart within one window of 120 (2.5 %): down
  for (let i = 0; i < 120; i++) r.push(i % 40 === 0 ? 33.4 : 16.7);
  assert.equal(r.fps, 15);
  assert.match(r.reason, /3 of 120 stage frames missed/);
  for (let i = 0; i < 1000; i++) r.push(16.7);
  assert.equal(r.fps, 15);
});

test('rate: a run of three missed frames drops at once', () => {
  const r = M.createRate();
  r.push(16.7); r.push(25); r.push(25);
  assert.equal(r.fps, 30);
  r.push(25);
  assert.equal(r.fps, 15);
  assert.match(r.reason, /3 stage frames missed in a row/);
});

test('rate: a scene loading in a slot, or a gap (a hidden window), is not counted', () => {
  const r = M.createRate();
  for (let i = 0; i < 200; i++) r.push(i % 10 === 0 ? 40 : 16.7, true);   // during a slot switch
  assert.equal(r.fps, 30);
  r.push(16.7); r.push(25); r.push(25); r.push(1000); r.push(25);         // the gap clears the run
  assert.equal(r.fps, 30);
  assert.equal(r.push(NaN), 30);
});

test('rate: ?fps= fixes it, whatever the stage does', () => {
  const r = M.createRate({ fixed: 30 });
  for (let i = 0; i < 300; i++) r.push(40);
  assert.equal(r.fps, 30);
  assert.equal(r.reason, 'fixed');
  assert.equal(M.createRate({ fixed: 15 }).fps, 15);
});

test('gestures (#514): the point on a picture, clipped; the scene window\'s inbox; a drag sends start, moves, end to the inbox found at the press', () => {
  const r = { left: 100, top: 50, width: 480, height: 270 };
  assert.deepEqual(M.pointOn(r, 340, 185), { x: .5, y: .5 }); assert.deepEqual(M.pointOn(r, 0, 999), { x: 0, y: 1 }, 'off the picture: held at its edge');
  assert.deepEqual(M.pointOn({ left: 0, top: 0, width: 0, height: 0 }, 5, 5), { x: 1, y: 1 }); assert.deepEqual(M.pointOn(null, NaN, 0), { x: 0, y: 0 });
  // the inbox lives in the scene's window, beside its canvas
  const inbox = () => { const got = []; let open = true; return { got, close() { open = false; }, names: ['wind'], name: 'wind', label: 'wind', event: ev => { if (!open) return false; got.push(`${ev.phase}:${ev.id}:${ev.x},${ev.y}`); return true; } }; };
  const box = inbox(), win = { requestAnimationFrame() {}, __gestures: box }, cv = { ownerDocument: { defaultView: win } };
  assert.equal(M.gestureInbox(cv), box); assert.equal(M.gestureInbox({ ownerDocument: { defaultView: { requestAnimationFrame() {} } } }), null, 'a scene with no gesture');
  assert.equal(M.gestureInbox(null), null);
  const d = M.createDrag({ id: 'mouseA' });
  assert.equal(d.move({ x: .1, y: .1 }), false, 'no drag, nothing sent');
  assert.equal(d.down(box, { x: .1, y: .2 }), true); d.move({ x: .2, y: .2 }); d.move({ x: .3, y: .2 }); d.up({ x: .4, y: .2 });
  assert.deepEqual(box.got, ['start:mouseA:0.1,0.2', 'move:mouseA:0.2,0.2', 'move:mouseA:0.3,0.2', 'end:mouseA:0.4,0.2']); assert.equal(d.active, false);
  // cancel (blur, a hidden window, a lost pointer) ends at the last point; twice is once
  box.got.length = 0; d.down(box, { x: .5, y: .5 }); d.move({ x: .6, y: .5 }); assert.equal(d.cancel(), true); assert.equal(d.cancel(), false);
  assert.deepEqual(box.got, ['start:mouseA:0.5,0.5', 'move:mouseA:0.6,0.5', 'end:mouseA:0.6,0.5']);
  // the scene goes mid-drag (a slot switch): its host refuses, the drag stops sending, a new scene gets nothing
  box.got.length = 0; d.down(box, { x: .5, y: .5 }); box.close(); assert.equal(d.move({ x: .7, y: .5 }), false); assert.equal(d.active, false);
  const next = inbox(); d.move({ x: .8, y: .5 }); d.up({ x: .8, y: .5 }); assert.deepEqual(next.got, []);
  // a press on a picture with no inbox starts nothing; a new press while held ends the old drag first
  assert.equal(d.down(null, { x: .5, y: .5 }), false);
  const b2 = inbox(); d.down(b2, { x: .1, y: .1 }); d.down(b2, { x: .9, y: .9 });
  assert.deepEqual(b2.got, ['start:mouseA:0.1,0.1', 'end:mouseA:0.1,0.1', 'start:mouseA:0.9,0.9']);
});

test('stage-monitor.html: GPU copies in the scene window\'s rAF, no stream or video, the opener\'s __stage, the mix with the stage\'s blend, ASCII only', () => {
  const src = fs.readFileSync(path.join(EX, 'stage-monitor.html'), 'utf8');
  assert.match(src, /<script src="stage-monitor\.js"><\/script>/);
  // 3 Dec: a captureStream or a 2D drawImage of a scene canvas cost the GPU thread ~4.5 ms a copy (the PR's tables)
  const code = src.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /captureStream|<video|getContext\('2d'/);
  assert.match(src, /M\.sceneWindow\(c\)/);
  assert.match(src, /w\.requestAnimationFrame\(cb\)/);
  assert.match(src, /p\.pic\.draw\(c, 1, null\)/);
  assert.match(src, /mixPic\.draw\(p\.cv, a, i \? M\.mixBlend\(s\.blend\) : null\)/);   // the mix from the small pictures
  assert.match(src, /M\.findStage\(window\)/);
  assert.match(src, /M\.findCanvas\(s\.layers\[L\]\)/);
  assert.match(src, /w\.requestAnimationFrame\(tick\)/);   // the stage's own frames decide the rate
  // gestures (#514): the pointer on slot A's and B's pictures (wireDrag runs for each layer), captured; blur and a lost
  // pointer end the drag; the mix picture takes none
  assert.match(src, /wireDrag\(pics\[L\]\)/);
  // review 1: one pointer per stroke: the one that pressed (its id kept); a press while a stroke is held starts nothing
  assert.match(src, /const mine = e => p\.drag\.active && e\.pointerId === pid;/); assert.match(src, /if \(e\.button !== 0 \|\| p\.drag\.active\) return;/);
  for (const ev of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) assert.match(src, new RegExp(`addEventListener\\('${ev}', e => \\{ if \\(mine\\(e\\)\\)`), ev); assert.match(src, /M\.gestureInbox\(p\.canvas\)/); assert.match(src, /setPointerCapture/);
  for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) assert.match(src, new RegExp(`p\\.cv\\.addEventListener\\('${ev}'`), ev);
  assert.match(src, /addEventListener\('blur', \(\) => \{ for \(const L of M\.LAYERS\) pics\[L\]\.drag\.cancel\(\); \}\)/);
  assert.doesNotMatch(code, /\$\('mix'\)\.addEventListener|mixPic.*pointer/, 'the mix takes no gestures');
  assert.equal(/[^\x00-\x7f]/.test(src), false);
  assert.equal(/[^\x00-\x7f]/.test(fs.readFileSync(path.join(EX, 'stage-monitor.js'), 'utf8')), false);
});
