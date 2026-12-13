// The stage window (stage.html + stage.js; docs/CELLULAR_VIZ_BRIEF_STAGE_WINDOW.md). No browser here: a fake document,
// fake frames and a fake clock drive StageLib.create; stage.html's inline script runs with a fake window for the shape
// of window.__stage.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const EX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../experiments');
const StageLib = require(path.join(EX, 'stage.js'));

// ---------- a fake document and window, a fake clock with rAF ----------
function el(tag) {
  const e = { tagName: tag.toUpperCase(), attrs: {}, listeners: {}, children: [], style: {}, className: '', id: '', src: '', classes: new Set(),
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; },
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }, removeEventListener() {},
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    fire(t, ev) { for (const f of this.listeners[t] || []) f(ev || {}); } };
  e.classList = { toggle(c, on) { if (on) e.classes.add(c); else e.classes.delete(c); }, contains: c => e.classes.has(c), add: c => e.classes.add(c), remove: c => e.classes.delete(c) };
  return e;
}
function world(search = '') {
  const layers = el('div'), button = el('button'), body = el('body'), docEl = el('html');
  let fsReq = 0;
  docEl.requestFullscreen = () => { fsReq++; return Promise.resolve(); };
  const doc = Object.assign(el('document'), { body, documentElement: docEl, fullscreenElement: null,
    getElementById: id => ({ layers, monitor: button }[id] || null), createElement: el });
  const opened = [];
  const win = Object.assign(el('window'), { location: { search }, open: (url, name, features) => { opened.push([url, name, features]); return { closed: false }; } });
  let t = 0, seq = 0;
  const timers = new Map(), frames = new Map();
  const add = (f, ms, every) => { const id = ++seq; timers.set(id, { f, at: t + ms, every: every ? ms : 0 }); return id; };
  // advance the clock in steps of one frame (16.7 ms by default), running timers and rAF callbacks
  const advance = (ms, frameMs = 1000 / 60) => {
    const end = t + ms;
    while (t < end) {
      t = Math.min(end, t + frameMs);
      for (const [id, tm] of [...timers]) if (tm.at <= t) { if (tm.every) tm.at += tm.every; else timers.delete(id); tm.f(); }
      const fs_ = [...frames.values()]; frames.clear();
      for (const f of fs_) f(t);
    }
  };
  const posted = [];
  const channel = { onmessage: null, postMessage: m => posted.push(m) };
  const s = StageLib.create({ doc, win, search, channel, now: () => t,
    raf: f => { const id = ++seq; frames.set(id, f); return id; }, caf: id => frames.delete(id),
    setTimeout: (f, ms) => add(f, ms, false), clearTimeout: id => timers.delete(id),
    setInterval: (f, ms) => add(f, ms, true), clearInterval: id => timers.delete(id) });
  const send = msg => channel.onmessage({ data: msg });
  return { s, doc, win, body, layers, button, send, advance, posted, opened, now: () => t, fsReq: () => fsReq };
}

// ---------- tests ----------
test('stage.js: the query: ?blend, ?a, ?b, the defaults A 1 B 0, the slots\' sources with the rest passed on', () => {
  assert.deepEqual(StageLib.parseQuery(''), { blend: 'plus', a: 1, b: 0, scene: { A: null, B: null }, pass: [] });
  assert.equal(StageLib.parseQuery('?blend=over').blend, 'over');
  assert.equal(StageLib.parseQuery('?blend=plus').blend, 'plus');
  assert.equal(StageLib.parseQuery('?blend=x').blend, 'plus', 'anything else: light on light');
  const q = StageLib.parseQuery('?a=0.25&b=1');
  assert.equal(q.a, 0.25); assert.equal(q.b, 1);
  assert.deepEqual([StageLib.parseQuery('?a=7&b=-2').a, StageLib.parseQuery('?a=7&b=-2').b], [1, 0], 'clamped');
  assert.deepEqual([StageLib.parseQuery('?a=x&b=').a, StageLib.parseQuery('?a=x&b=').b], [1, 0], 'not a number: the default');
  const p = StageLib.parseQuery('?set=test&a=1&b=1&in=USB%20Audio&sceneA=3&sceneB=15&scene=2&slot=B&blend=over');
  assert.deepEqual(p.scene, { A: 3, B: 15 });
  assert.deepEqual(p.pass, [['set', 'test'], ['in', 'USB Audio']], 'the stage keys stay with the stage');
  assert.equal(StageLib.slotSrc('A', p), 'slot.html?slot=A&scene=3&set=test&in=USB%20Audio');
  assert.equal(StageLib.slotSrc('B', p), 'slot.html?slot=B&scene=15&set=test&in=USB%20Audio');
  assert.equal(StageLib.slotSrc('B', StageLib.parseQuery('')), 'slot.html?slot=B');
});

test('stage.js: a mix v1 message sets the levels; out of range clamped, NaN and strings ignored, other types and versions ignored', () => {
  assert.deepEqual(StageLib.mixLevels({ type: 'mix', v: 1, a: 0.5, b: 0.25 }), { a: 0.5, b: 0.25 });
  assert.deepEqual(StageLib.mixLevels({ type: 'mix', v: 1, a: 1.5, b: -0.5 }), { a: 1, b: 0 });
  assert.deepEqual(StageLib.mixLevels({ type: 'mix', v: 1, a: NaN, b: 0.3 }), { b: 0.3 }, 'NaN keeps that level');
  assert.deepEqual(StageLib.mixLevels({ type: 'mix', v: 1, a: '0.7', b: Infinity }), null, 'a string and Infinity: nothing');
  assert.equal(StageLib.mixLevels({ type: 'mix', v: 2, a: 0.5, b: 0.5 }), null);
  assert.equal(StageLib.mixLevels({ type: 'mix', a: 0.5, b: 0.5 }), null);
  assert.equal(StageLib.mixLevels({ type: 'knobs', v: 1, a: 0.5, b: 0.5 }), null);
  assert.equal(StageLib.mixLevels({ type: 'mix-ask', v: 1 }), null);
  assert.equal(StageLib.mixLevels(null), null); assert.equal(StageLib.mixLevels('mix'), null);

  const W = world();
  W.send({ type: 'mix', v: 1, a: 0.4, b: 0.9 });
  assert.deepEqual({ ...W.s.target }, { a: 0.4, b: 0.9 });
  W.advance(100);
  assert.deepEqual({ ...W.s.levels }, { a: 0.4, b: 0.9 });
  assert.equal(W.s.layers.A.style.opacity, '0.4'); assert.equal(W.s.layers.B.style.opacity, '0.9');
  W.send({ type: 'mix', v: 1, a: 2, b: -1 });
  W.advance(100);
  assert.deepEqual({ ...W.s.levels }, { a: 1, b: 0 });
  W.send({ type: 'mix', v: 1, a: 'x', b: NaN });
  W.send({ type: 'mix', v: 2, a: 0.1, b: 0.1 });
  W.send({ type: 'slot', v: 1, slot: 'B', dir: 1 });
  W.send({ type: 'panic', v: 1, mode: 'blackout' });
  W.advance(100);
  assert.deepEqual({ ...W.s.levels }, { a: 1, b: 0 }, 'nothing else moves a level');
  assert.equal(W.s.qa.mixes, 2); assert.equal(W.s.qa.ignored, 2);
});

test('stage.js: the start values A 1, B 0 (?a, ?b) are on the layers before any message; a layer at 0 stays in the page', () => {
  const W = world();
  assert.equal(W.s.layers.A.style.opacity, '1'); assert.equal(W.s.layers.B.style.opacity, '0');
  assert.equal(W.layers.children.length, 2);
  assert.deepEqual(W.layers.children.map(f => f.src), ['slot.html?slot=A', 'slot.html?slot=B']);
  assert.ok(W.layers.children.every(f => f.attrs.allow === 'autoplay; microphone'), 'the slots can pass autoplay and the microphone to their scenes');
  assert.ok(!('display' in W.s.layers.B.style) && !('visibility' in W.s.layers.B.style), 'never hidden: the layer keeps running');
  assert.equal(W.s.layers.B.style.mixBlendMode, 'plus-lighter');
  assert.equal(W.s.layers.A.style.mixBlendMode, undefined, 'A sits on the black');
  const O = world('?blend=over&a=0.5&b=0.75&set=test');
  assert.equal(O.s.layers.B.style.mixBlendMode, 'normal');
  assert.equal(O.s.layers.A.style.opacity, '0.5'); assert.equal(O.s.layers.B.style.opacity, '0.75');
  assert.deepEqual(O.layers.children.map(f => f.src), ['slot.html?slot=A&set=test', 'slot.html?slot=B&set=test']);
});

test('stage.js: the ask is sent once on load, nothing else is sent', () => {
  const W = world();
  assert.deepEqual(W.posted, [{ type: 'mix-ask', v: 1 }]);
  W.send({ type: 'mix', v: 1, a: 0, b: 1 });
  W.advance(1000);
  assert.deepEqual(W.posted, [{ type: 'mix-ask', v: 1 }]);
  assert.equal(W.s.qa.asks, 1);
});

test('stage.js: the ease reaches the target within ~30 ms, moves within a frame and never overshoots', () => {
  // the pure ramp: a few points
  const r = StageLib.ramp(0, 1, 100);
  assert.equal(StageLib.eased(r, 100), 0); assert.equal(StageLib.eased(r, 115), 0.5); assert.equal(StageLib.eased(r, 130), 1);
  assert.equal(StageLib.eased(r, 90), 0, 'before its start'); assert.equal(StageLib.eased(r, 1e6), 1);
  // on the page, at 60 and 120 fps, up and down, and a new target while easing
  for (const frameMs of [1000 / 60, 1000 / 120, 1]) {
    const W = world('?a=0&b=1');
    W.send({ type: 'mix', v: 1, a: 1, b: 0 });
    const seen = [];
    const t0 = W.now();
    while (W.now() - t0 < 60) { W.advance(frameMs, frameMs); seen.push({ t: W.now() - t0, a: W.s.levels.a, b: W.s.levels.b }); }
    assert.ok(seen[0].a > 0 && seen[0].b < 1, `moved in the first frame (${frameMs.toFixed(1)} ms frames)`);
    for (let i = 0; i < seen.length; i++) {
      assert.ok(seen[i].a >= 0 && seen[i].a <= 1 && seen[i].b >= 0 && seen[i].b <= 1, 'in range');
      if (i) assert.ok(seen[i].a >= seen[i - 1].a && seen[i].b <= seen[i - 1].b, 'monotone: no overshoot, no bounce');
    }
    const done = seen.find(x => x.a === 1 && x.b === 0);
    assert.ok(done && done.t <= StageLib.EASE_MS + frameMs + 1e-9, `at the target by ${StageLib.EASE_MS} ms (+ a frame): ${done && done.t}`);
  }
  // a new target halfway: it eases from where it is, without a jump
  const W = world('?a=0');
  W.send({ type: 'mix', v: 1, a: 1, b: 0 });
  W.advance(15, 15);
  const mid = W.s.levels.a;
  assert.ok(mid > 0.3 && mid < 0.7, `halfway: ${mid}`);
  W.send({ type: 'mix', v: 1, a: 0, b: 0 });
  W.advance(1, 1);
  assert.ok(W.s.levels.a < mid && W.s.levels.a > mid - 0.1, `turns back from ${mid}, no jump: ${W.s.levels.a}`);
  W.advance(40, 1);
  assert.equal(W.s.levels.a, 0);
});

test('stage.js: F and a click go fullscreen, W and the button open the monitor window, the cursor hides after a second', () => {
  const W = world();
  const key = k => { const e = { key: k, preventDefault() { e.prevented = true; } }; W.win.fire('keydown', e); return e; };
  assert.ok(key('f').prevented); assert.equal(W.fsReq(), 1);
  W.doc.fire('click', { target: W.layers });
  assert.equal(W.fsReq(), 2);
  assert.ok(!key('m').prevented, 'M is the conductor\'s Mark: the stage leaves it alone');
  assert.equal(W.opened.length, 0);
  assert.ok(key('W').prevented);
  assert.deepEqual(W.opened, [['stage-monitor.html', 'stage-monitor', 'popup,width=1280,height=400']], 'a popup window: a tab would hide the stage');
  W.button.fire('click', { target: W.button, stopPropagation() {} });
  W.doc.fire('click', { target: W.button });
  assert.equal(W.opened.length, 2); assert.equal(W.fsReq(), 2, 'the button does not go fullscreen');
  assert.ok(!key('x').prevented); assert.ok(!W.s.onKey({ key: 'f', metaKey: true }), 'Cmd+F is the browser\'s');
  assert.ok(!W.body.classes.has('idle'));
  W.advance(1100);
  assert.ok(W.body.classes.has('idle'), 'no cursor after a second still');
  W.doc.fire('mousemove');
  assert.ok(!W.body.classes.has('idle'));
});

// a fake scene window inside a layer: it records the keys dispatched to its document and its focus
function sceneIn(W, slot) {
  const got = [], sw = { focused: 0, focus() { this.focused++; } };
  sw.KeyboardEvent = class { constructor(type, init) { Object.assign(this, init, { type }); } };
  sw.document = { dispatchEvent: e => { got.push([e.type, e.key, !!e.shiftKey]); return true; } };
  const sceneFrame = { contentWindow: sw };
  W.s.layers[slot].contentWindow = { document: { querySelector: sel => (sel === 'iframe.scene' ? sceneFrame : null) } };
  return { sw, got };
}

test('stage.js: no click after setup (10 Dec): a click gives the focus back to the scene in front; the stage passes a scene key on', () => {
  const W = world();
  const A = sceneIn(W, 'A'), B = sceneIn(W, 'B');
  const fire = (type, k, more = {}) => { const e = { type, key: k, code: 'Key' + k.toUpperCase(), preventDefault() { e.prevented = true; }, ...more }; W.win.fire(type, e); return e; };
  W.doc.fire('click', { target: W.layers });
  assert.equal(W.fsReq(), 1, 'the click still goes fullscreen');
  assert.equal(A.sw.focused, 1, 'the focus goes back to the scene in front (A at the start)');
  assert.equal(B.sw.focused, 0);
  // Aurora's Z and X, 10 Dec: heard by the stage's page after a click; now the scene gets them, down and up
  fire('keydown', 'z'); fire('keyup', 'z'); fire('keydown', 'X', { shiftKey: true });
  assert.deepEqual(A.got, [['keydown', 'z', false], ['keyup', 'z', false], ['keydown', 'X', true]]);
  assert.equal(W.s.qa.passed, 3);
  // F and W stay the stage's; Cmd/Ctrl keys stay the browser's
  fire('keydown', 'f'); fire('keyup', 'f'); fire('keydown', 'r', { metaKey: true });
  assert.equal(A.got.length, 3, 'F, its keyup and Cmd+R are not passed on');
  // B in front once its level is higher
  W.send({ type: 'mix', v: 1, a: 0.2, b: 0.9 });
  fire('keydown', 'c');
  assert.deepEqual(B.got, [['keydown', 'c', false]]);
  assert.equal(B.sw.focused, 1, 'and the focus follows the key');
});

test('stage.js: W opens the monitor only before fullscreen: a window would end the stage\'s fullscreen (13 Dec)', () => {
  const W = world();
  const key = k => { const e = { type: 'keydown', key: k, preventDefault() { e.prevented = true; } }; W.win.fire('keydown', e); return e; };
  W.doc.fullscreenElement = W.doc.documentElement;
  assert.ok(key('w').prevented, 'the key is still the stage\'s: not passed to the scene');
  assert.equal(W.opened.length, 0, 'nothing opens during the show');
  W.doc.fullscreenElement = null;
  key('w');
  assert.equal(W.opened.length, 1, 'at setup it opens');
});

test('stage.html: window.__stage has the interface\'s shape; plain ASCII (#205)', () => {
  const html = fs.readFileSync(path.join(EX, 'stage.html'), 'utf8');
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(html), 'stage.html is plain ASCII');
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(fs.readFileSync(path.join(EX, 'stage.js'), 'utf8')), 'stage.js is plain ASCII');
  assert.ok(/<script src="stage\.js"><\/script>/.test(html));
  const layerCss = /#layers iframe\.layer \{([^}]*)\}/.exec(html);
  assert.match(html, /html, body, #layers, iframe\.layer \{ -webkit-user-select: none; user-select: none; \}/, 'nothing to select: a double click once washed the picture grey (13 Dec)');
  assert.ok(layerCss && /pointer-events: none/.test(layerCss[1]) && !/display:\s*none|visibility/.test(layerCss[1]), 'a layer is never hidden; it takes no mouse');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.equal(inline.length, 1);
  const W = world('?blend=over');   // borrow the fakes for the page's document
  const posted = [];
  class BroadcastChannel { constructor(name) { this.name = name; BroadcastChannel.names.push(name); } postMessage(m) { posted.push(m); } }
  BroadcastChannel.names = [];
  const win = { location: { search: '?blend=over&b=0.5' }, document: W.doc, BroadcastChannel, performance: { now: () => 0 },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}, setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {},
    addEventListener() {}, open() {} };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(fs.readFileSync(path.join(EX, 'stage.js'), 'utf8'), ctx);
  vm.runInContext(inline[0], ctx);
  const st = win.__stage;
  assert.deepEqual(Object.keys(st).sort(), ['blend', 'layers', 'levels', 'target']);
  assert.deepEqual({ ...st.levels }, { a: 1, b: 0.5 }); assert.deepEqual({ ...st.target }, { a: 1, b: 0.5 });
  assert.equal(st.blend, 'over');
  assert.deepEqual(Object.keys(st.layers).sort(), ['A', 'B']);
  assert.equal(st.layers.A.tagName, 'IFRAME'); assert.equal(st.layers.B.tagName, 'IFRAME');
  assert.equal(st.layers.B.src, 'slot.html?slot=B');
  assert.deepEqual(BroadcastChannel.names, ['cellular-viz-clock']);
  assert.deepEqual(JSON.parse(JSON.stringify(posted)), [{ type: 'mix-ask', v: 1 }]);
  assert.equal(win.__qa.stage.blend, 'over');
});

test('the monitor key is free: not the conductor\'s (M is its Mark), not a clock hand fix, not panic, not a scene of the set', async () => {
  const k = StageLib.MONITOR.key, code = 'Key' + k.toUpperCase();
  assert.equal(k, 'w');
  const C = await import(path.join(EX, 'conductor.mjs'));
  for (const shiftKey of [false, true]) {
    assert.equal(C.pageKey({ key: shiftKey ? k.toUpperCase() : k, code, shiftKey }), null, `the conductor binds ${shiftKey ? 'Shift+' : ''}${k}`);
  }
  assert.deepEqual(C.pageKey({ key: 'm', code: 'KeyM' }), { type: 'mark' }, 'M is still the conductor\'s Mark');
  // clock.js FIX_KEYS (Shift + key, the conductor and every scene on the clock): not exported, read from the source
  const fix = /const FIX_KEYS = \{([^}]*)\}/.exec(fs.readFileSync(path.join(EX, 'clock.js'), 'utf8'));
  assert.ok(fix && !new RegExp(`\\b${code}\\b`).test(fix[1]), `clock.js FIX_KEYS has ${code}`);
  // panic.js and the scenes of the set: no key handler compares with this letter
  const SET = JSON.parse(fs.readFileSync(path.join(EX, 'set.json'), 'utf8'));
  const files = ['panic.js', 'slot.js', ...new Set(SET.scenes.map(s => s.page))];
  for (const f of files) {
    const src = fs.readFileSync(path.join(EX, f), 'utf8');
    assert.ok(!new RegExp(`'[a-z]*${k}[a-z]*'\\.indexOf\\(e\\.key|e\\.key(\\.toLowerCase\\(\\))? === '${k}'|e\\.code === '${code}'`, 'i').test(src), `${f} binds ${k}`);
  }
});
