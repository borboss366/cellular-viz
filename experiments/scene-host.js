// The scene host (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, stage 1): one page of wiring for the new-style scenes, taken
// from 28-aurora.html, 29-neon-tunnel.html and 18-little-bang-2.html, which repeated it (those pages were deleted in
// stage 2's clean-up, 11 Dec; frozen-*.test.mjs hold what the host drew for them). scene.html?s=<name> loads
// <name>.mjs through it. A scene is its module (createScene, MACROS, TRIGGERS, DETAIL,
// intensityOf) and its maths; what still differs between the three pages is in host/adapters.js. A scene that table
// does not list brings its own adapter as `export const HOST = { … }` (checked by checkAdapter), so it is new files only.
//
// Plain ES module, no DOM or window access at import time, so node's tests run it with stand-ins:
//   startHost({ window, document, canvas?, gl?, Clock, AudioIn, name, mod, adapter?, search? })   a loaded module
//   bootHost({ window, document, Clock?, AudioIn?, importer?, search? })   ?s=<name>: checks the name, imports, starts
// Both return the host: { name, params, clock, audio, scene, loop, controls, state, errors, qa, dispose() }.
// A bad name, a module that does not load, no WebGL2 or an init that throws goes to the panic path: the error in
// __qa.errors and on the HUD, and panic.js's calm fallback (frame errors: panic.js's own 3-in-a-second rule).
import { readOptions, validSceneName } from './host/options.js';
import { createControls } from './host/controls.js';
import { createLoop } from './host/loop.js';
import { fillQa, failQa } from './host/qa.js';
import { adapterFor, ADAPTERS, checkAdapter } from './host/adapters.js';
import { resolveMap, createPublisher, slotOf, createButtons } from './host/map.js';
import { createValues } from './host/values.js';
import { createGestures, createPad } from './host/gestures.js';
import { createBodiesAdapter } from './host/bodies.js';
import { fakeWalkers, WALKS } from './bodies-fake.mjs';
import { liveBodies, portOf } from './host/bodies-live.js';
import { createSkeletonAdapter, silhouetteOf, skeletonPortOf } from './host/skeletons.js';
import { fakeDancer } from './skeletons-fake.mjs';

export { validSceneName, ADAPTERS, adapterFor, checkAdapter };

const THEME_VARS = { text: '--text', h3: '--h3', label: '--label', border: '--border', button: '--button', on: '--on', onBorder: '--on-border', link: '--link' };
function applyLook(doc, adapter) {
  if (!doc) return;
  doc.title = adapter.title;
  const st = doc.documentElement && doc.documentElement.style;
  if (st && typeof st.setProperty === 'function') for (const [k, v] of Object.entries(adapter.theme || {})) if (THEME_VARS[k]) st.setProperty(THEME_VARS[k], v);
}
const byId = (doc, id) => (doc && typeof doc.getElementById === 'function' ? doc.getElementById(id) : null);
const calm = (win, reason) => { if (win.__panic) win.__panic.calm(reason); };
// a 32-bit random number from the browser's crypto, 0 without it (the adapter's rule then keeps its fixed seed)
function randomU32(win) {
  const c = win.crypto;
  if (!c || typeof c.getRandomValues !== 'function') return 0;
  const a = new Uint32Array(1); c.getRandomValues(a); return a[0];
}
function writeSeed(win, seed) {
  try {
    const u = new URL(win.location.href); u.searchParams.set('seed', String(seed));
    win.history.replaceState(win.history.state, '', u);
  } catch (e) {}
}
const logError = (win, e) => { if (win.console) win.console.error(e); };

export function startHost({ window: win, document: doc, canvas = null, gl = null, Clock = win.Clock, AudioIn = win.AudioIn, name, mod, adapter = adapterFor(name), search }) {
  const scene = mod.default;
  const now = () => win.performance.now();
  const errors = [];
  const hud = byId(doc, 'hud');
  applyLook(doc, adapter);
  // #88 drop hook: scene.html sets a stand-in before panic.js so forceDrop attaches at once; this is the scene's
  const [dropS, dropAt] = adapter.drop;
  win.__qaNextDrop = b => win.__qaSectionDrop(b, dropS, dropAt);
  win.__qa = win.__qa || {};

  // controls, stage 1: the set's map (?map=) becomes the …Knob options the page reads below (host/map.js)
  const search0 = search !== undefined ? search : win.location.search;
  const slot = slotOf(win), mapped = resolveMap({ search: search0, mod, adapter, slot, report: m => logError(win, m) });
  const { params, q, num, seedWrite } = readOptions(mapped.search, { MACROS: mod.MACROS, adapter, random: () => randomU32(win) });
  // a seed the adapter's rule picked goes into the address bar, so a reload or a copied link brings the same look back
  if (seedWrite) writeSeed(win, params.seed);
  // setup: page-only options, and the page's own furniture (a label overlay): it sees the window, document and scene
  const extraControls = adapter.setup ? adapter.setup({ q, num, now, win, doc, params, scene }) : null;

  // ---------- the shared clock and audio-in ----------
  const clock = Clock.create({ source: q('clock') || 'metronome', settings: params });
  const audio = AudioIn.create({ clock, source: q('audio') || 'clock' }).start();
  // QA: ?qaConfidence=0..1 fixes the confidence the beat weight sees (0: no-beat mode while the metronome plays)
  if (num('qaConfidence', 0, 1) !== null) audio.forceConfidence(num('qaConfidence', 0, 1));
  const state = { clockStart: now(), ready: false, ctlNow: null, qaBeatG: null };

  let store = null;
  try { store = win.sessionStorage; } catch (e) { /* blocked: switches and knob values are not kept across a reload */ }
  const tellSlot = () => { pub.now(); try { win.dispatchEvent(new win.Event('cv-controls')); } catch (e) {} };
  // controls, stage 4: a scene that declares GESTURES gets an inbox; a source (the monitor's mouse) finds it in this
  // window as window.__gestures, beside the canvas, and the loop hands its events over just before frame()
  // a scene's fault in gesture() is reported as a frame's is (__qa.errors, the console); the stroke still ends
  const gestures = createGestures({ mod, scene, onError: e => { if (errors.length < 20) errors.push(String(e && e.stack || e)); logError(win, e); } });
  // the pad (#653): only with a "pad" line in the map; it takes its two knobs and its button out of the map's list
  // before the values and the buttons are made from it (host/gestures.js createPad)
  const pad = createPad({ search: search0, mod, resolved: mapped, gestures, slot, report: m => logError(win, m), now, changed: tellSlot, live: () => state.ready });
  // bodies (docs/scenes/52-falling-leaves.md, PR 3): ?walkers=one|two|crowd|empty|wave (1 and 2: one and two) runs that
  // scene of fake walkers (bodies-fake.mjs) through the bodies adapter (host/bodies.js) into the inbox, for a test or a
  // clip. Off by default: without it nothing is made
  // a scene's own options for the adapter (HOST.bodies: the presence eddy of 58, 52 and 53)
  const bodiesOpts = adapter.bodies && adapter.bodies.eddy ? { eddy: adapter.bodies.eddy } : {};
  const walkers = gestures ? walkersOf(q('walkers'), win) : null;
  const bodies = walkers ? (() => {
    const fake = fakeWalkers({ walks: walkers, seed: params.seed }), ad = createBodiesAdapter({ event: ev => gestures.event(ev), ...bodiesOpts });
    return { adapter: ad, frame(t) { const m = fake.at(t); if (m) ad.message(m, t); ad.frame(t); } };
  })() : gestures && q('bodies') && portOf(q('bodies')) && win.EventSource ? (() => {
    // ?bodies=1 (or the bridge's port): real people, from the lidar's bridge on this machine (lidar/bridge.mjs)
    const live = liveBodies({ port: portOf(q('bodies')), Source: win.EventSource }), ad = createBodiesAdapter({ event: ev => gestures.event(ev), ...bodiesOpts });
    return { adapter: ad, live, frame(t) { live.frame(ad, t); }, close: live.close };
  })() : gestures && q('skeleton') ? dancers(q('skeleton'), win, gestures, params.seed, scene) : null;
  // controls, stage 3: under the set's map the host holds the knobs' values and reads the faders (host/values.js); the
  // page's knob reads go to them (clock.knobs, knob, beatGain), and a turned knob tells the slot window (the display)
  const values = mapped.map ? createValues({ resolved: mapped, mod, clock, Clock, params, adapter, scene, slot, store, key: `cellular-viz.values.${slot || '-'}.${name}`, now, changed: tellSlot }).install() : null;
  if (pad && values) clock.onStep = m => pad.message(m) || values.message(m);   // the pad's two knobs first
  const controls = createControls({ win, doc, mod, adapter, params, clock, state, now, extraControls, values });

  // ---------- canvas, scene ----------
  canvas = canvas || byId(doc, 'c');
  if (!gl && canvas && typeof canvas.getContext === 'function') gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
  // controls, stage 2: the controller's scene page (clock.onButton: the conductor's button messages); a press is
  // published at once and the slot window told ('cv-controls'), so the conductor's lights follow
  const buttons = createButtons({ resolved: mapped, mod, adapter, ctl: controls, scene, params, slot, store, key: `cellular-viz.switches.${slot || '-'}.${name}`, now,
    changed: tellSlot });
  clock.onButton = pad ? m => pad.message(m) || buttons.message(m) : m => buttons.message(m);
  // a scene that declares no CONTROLS publishes no window.__controls (Flow Lab did not until its stage 6): the slot then
  // keeps its entry's *Knob params for the conductor and the monitor shows its "not on the scene host" line, as for a page
  const pub = mod.CONTROLS === undefined ? { tick() {}, now() {} } : createPublisher({ win, resolved: mapped, name, slot, buttons: pad ? () => [...buttons.view(), pad.row()] : buttons.view, values });
  const loop = createLoop({ win, canvas, hud, mod, adapter, params, clock, audio, state, controls: t => { const c = controls.controls(t); pub.tick(t, c, clock); return c; }, gestures, bodies, errors, now });
  const qa = fillQa({ win, name, mod, adapter, params, clock, audio, AudioIn, state, ctl: controls, loop, errors, now });
  if (gestures) Object.defineProperty(qa, 'gestures', { get: () => ({ ...gestures.view }), configurable: true, enumerable: true });
  if (bodies) Object.defineProperty(qa, 'bodies', { get: () => ({ walkers, ...(bodies.live ? { live: { ...bodies.live.view } } : {}), ...bodies.adapter.view }), configurable: true, enumerable: true });
  let disposed = false;

  if (!gl) { if (hud) hud.textContent = 'WebGL2 needed'; errors.push('no WebGL2'); calm(win, 'no WebGL2'); }
  else {
    try {
      loop.resize();
      const detail = Object.fromEntries((adapter.detail || []).map(([k]) => [k, params[k]]));
      scene.init(gl, { width: canvas.width || 1, height: canvas.height || 1, seed: params.seed, renderScale: params.renderScale, ...detail });
      state.ready = true;
    } catch (e) { errors.push(String(e && e.stack || e)); logError(win, e); if (hud) hud.textContent = 'init error: ' + e.message; calm(win, 'init error'); }
    controls.sync();
    if (state.ready) { buttons.restore(); if (values) values.restore(); loop.start(); }
  }
  // the inbox goes into the window only once the scene runs: a scene that failed to start shows no "drag:" in the
  // monitor and takes no stroke
  if (gestures && state.ready) win.__gestures = { names: gestures.names.map(g => g.name), name: gestures.name, label: gestures.names[0].label, event: ev => !disposed && state.ready && gestures.event(ev) };

  function dispose() {
    if (disposed) return;
    disposed = true;
    buttons.releaseAll(); clock.onButton = null; clock.onStep = null; if (values) values.dispose();
    // every held stroke ends before the scene is freed (the brief: every start gets its end)
    if (pad) { pad.releaseAll(); pad.dispose(); }
    if (bodies) { bodies.adapter.releaseAll(); if (bodies.close) bodies.close(); }   // its ends go to the inbox, which gives them below
    if (gestures) { if (state.ready) gestures.releaseAll(); if (win.__gestures && win.__gestures.name === gestures.name) win.__gestures = null; }
    loop.stop(); controls.dispose();
    if (state.ready) { state.ready = false; try { scene.dispose(); } catch (e) { errors.push(String(e && e.stack || e)); } }
    try { if (clock.playing) clock.stop(); } catch (e) {}
    try { if (typeof audio.stop === 'function') audio.stop(); } catch (e) {}
  }
  // a scene switched out (the slot loads about:blank) lets go of what its held buttons hold
  if (typeof win.addEventListener === 'function') win.addEventListener('pagehide', () => { buttons.releaseAll(); if (pad) pad.releaseAll(); if (bodies) bodies.adapter.releaseAll(); if (gestures && state.ready) gestures.releaseAll(); });
  return { name, params, clock, audio, scene, loop, controls, buttons, gestures, pad, state, errors, qa, dispose, get disposed() { return disposed; } };
}

// ?skeleton=1 (or a port): a dancer's hands and feet as strokes, from the depth camera's bridge on this machine
// (bolt/bridge.mjs, host/skeletons.js); demo and demo2: one and two made-up dancers. Off by default
// A scene with silhouette(shape) also gets the dancers' shape, the newest before each frame (host/skeletons.js)
function dancers(v, win, gestures, seed, scene) {
  const ad = createSkeletonAdapter({ event: ev => gestures.event(ev) }), limbs = ad.message, takes = typeof scene.silhouette === 'function';
  ad.view.shapes = 0;
  ad.message = (m, now) => {
    if (!m || m.type !== 'silhouette') return limbs(m, now);
    const s = takes ? silhouetteOf(m) : null;
    if (s) { scene.silhouette(s); ad.view.shapes++; }
    return !!s;
  };
  if (v === 'demo' || v === 'demo2') {
    const fake = fakeDancer({ people: v === 'demo2' ? 2 : 1, seed });
    return { adapter: ad, frame(t) { const m = fake.at(t); if (m) { ad.message(m, t); if (m.people.length) ad.message(fake.shape(Math.round(m.t * 30 / 1000)), t); } ad.frame(t); } };
  }
  const port = skeletonPortOf(v);
  if (!port || !win.EventSource) { if (v !== '0') logError(win, `skeleton=${v}: 1, a port, demo or demo2; ignored`); return null; }
  const live = liveBodies({ port, Source: win.EventSource });
  return { adapter: ad, live, frame(t) { live.frame(ad, t); }, close: live.close };
}

// ?walkers=: a scene of fake walkers (bodies-fake.mjs WALKS; 1 and 2 are one and two); absent or 0 none; anything else
// is reported and ignored
function walkersOf(v, win) {
  if (v === null || v === undefined || v === '' || v === '0') return null;
  const w = v === '1' ? 'one' : v === '2' ? 'two' : v;
  if (WALKS.includes(w)) return w;
  logError(win, `walkers=${v}: one of ${WALKS.join(', ')} (or 1, 2); ignored`);
  return null;
}

// the panic path before a scene runs: the message in __qa.errors, on the HUD and in panic.js's calm tag
function fail(win, doc, reason, msg) {
  const errors = [msg];
  failQa(win, errors);
  const hud = byId(doc, 'hud');
  if (hud) hud.textContent = msg;
  logError(win, msg);
  calm(win, reason);
  return { failed: true, errors, dispose() {} };
}

// scene.html's module script for the scene (window.__sceneModule): a resolved promise, so the scene's init runs before load
export const preloaded = (win, n) => { const p = win.__sceneModule; return p && p.name === n && p.mod ? Promise.resolve(p.mod) : null; };
export async function bootHost({ window: win, document: doc, Clock = win.Clock, AudioIn = win.AudioIn, importer = n => preloaded(win, n) || import(`./${n}.mjs`), search }) {
  const s = new URLSearchParams(search !== undefined ? search : win.location.search).get('s');
  if (!validSceneName(s)) return fail(win, doc, 'unknown scene', `unknown scene ${JSON.stringify(s)}: ?s= takes a scene name like 28-aurora (NN-name, no path)`);
  // the table's adapter wins for the scenes it lists; any other valid name is imported and must export HOST
  let adapter = adapterFor(s);
  let mod;
  try { mod = await importer(s); }
  catch (e) { return fail(win, doc, 'load error', `scene "${s}" did not load: ${e && e.message}`); }
  if (!adapter) {
    if (!mod || mod.HOST === undefined) return fail(win, doc, 'unknown scene', `unknown scene "${s}": the host runs ${Object.keys(ADAPTERS).join(', ')}, or a module that exports HOST (its adapter, the shape of an ADAPTERS entry)`);
    const bad = checkAdapter(mod.HOST);
    if (bad) return fail(win, doc, 'host error', `scene "${s}": ${bad}`);
    adapter = mod.HOST;
  }
  const sc = mod && mod.default;
  if (!sc || typeof sc.init !== 'function' || typeof sc.frame !== 'function' || !Array.isArray(mod.MACROS) || !Array.isArray(mod.TRIGGERS))
    return fail(win, doc, 'load error', `scene "${s}" is not a scene module (default { init, frame, … }, MACROS, TRIGGERS)`);
  let host;
  try { host = startHost({ window: win, document: doc, Clock, AudioIn, name: s, mod, adapter, search }); }
  catch (e) { return fail(win, doc, 'host error', `scene "${s}": the host failed: ${e && e.message}`); }
  // ?capture=1: panic.js presses Play once, just after DOMContentLoaded. The old pages import their scene statically,
  // so Play is wired by then; here the import is dynamic and may land later, so a press that came too early is redone.
  const cap = win.__capture, play = byId(doc, 'play');
  if (cap && cap.on && cap.played && play && !host.clock.playing && typeof play.click === 'function') play.click();
  return host;
}
