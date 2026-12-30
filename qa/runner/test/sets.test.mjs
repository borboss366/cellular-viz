// Sets by name (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 3): the set file and its checks (experiments/sets.mjs, its
// checkMap on host/map.js layoutOf), one way from a set entry to a scene's address for the show set and a named set alike, the
// show path unchanged byte for byte, and "use it now" in a slot (SlotLib useSet: the scene on stage keeps playing until
// the next step). The server's routes and the pin: sets-serve.test.mjs. Set names in examples: home, friday, kids.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkSet, resolveSet, nameProblem, checkMap, SET_NAME, RESERVED, MAX_SCENES } from '../../../experiments/sets.mjs';
import { CAT } from './fixtures/catalogue.mjs';

const require = createRequire(import.meta.url);
const EX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../experiments');
const SetLib = require(path.join(EX, 'set.js'));
const SlotLib = require(path.join(EX, 'slot.js'));
const MonitorLib = require(path.join(EX, 'stage-monitor.js'));
const SHOW = JSON.parse(fs.readFileSync(path.join(EX, 'set.json'), 'utf8'));
const FIX = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/show-urls-main.json'), 'utf8'));
const HOME = { name: 'home', scenes: [{ s: '32-crab-walk' }, { s: '16-hodge-kaleidoscope', map: { fader4: 'dive' } }, { s: '13-flow-lab', options: { preset: 'ink' } }, { s: '06-lenia-effects', options: { lights: '1' } }] };

// ---------- a fake slot document (as slot.test.mjs) ----------
function el(tag) {
  const e = { tagName: tag.toUpperCase(), attrs: {}, listeners: {}, children: [], parentNode: null, className: '', src: '', classes: new Set(),
    setAttribute(k, v) { this.attrs[k] = String(v); }, addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }, removeEventListener() {},
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this); this.parentNode = null; },
    querySelectorAll(sel) { return sel === 'iframe' ? this.children.filter(c => c.tagName === 'IFRAME') : []; } };
  e.classList = { toggle(c, on) { if (on) e.classes.add(c); else e.classes.delete(c); }, contains: c => e.classes.has(c) };
  return e;
}
function fakeDoc() { const stage = el('div'), cover = el('div'); return { stage, doc: { title: '', body: stage, getElementById: id => ({ stage, cover }[id] || null), createElement: el } }; }
const noTimers = { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} };
function slot(set, slotName = 'A', extra = {}) {
  const { stage, doc } = fakeDoc(), posted = [], asked = [];
  const channel = { onmessage: null, postMessage: m => posted.push(m) };
  const s = SlotLib.create({ SetLib, doc, set, slot: slotName, channel, onSet: n => asked.push(n), ...noTimers, ...extra });
  return { s, stage, posted, asked, channel };
}
const urlsOf = (set, slotName, inLabel) => { const { s } = slot(set, slotName, inLabel ? { inLabel } : {}); return set.scenes.map((_, i) => { s.show(i); return { scene: s.qa.scene, url: s.qa.url }; }); };

// ---------- the file and its checks ----------
test('sets: a good set passes; the same scene twice, every scene of the catalogue, fixed ones with their listed values', () => {
  assert.deepEqual(checkSet(HOME, CAT, { name: 'home' }), []);
  assert.deepEqual(checkSet({ name: 'kids', scenes: [{ s: '32-crab-walk' }, { s: '32-crab-walk', map: { knob1: null } }] }, CAT), [], 'the same scene twice');
  assert.deepEqual(checkSet({ name: 'friday', scenes: CAT.scenes.map(s => ({ s: s.id })) }, CAT), [], 'every scene in the catalogue, seen or not');
  for (const sc of CAT.scenes.filter(s => s.layout === 'fixed')) for (const o of sc.options) for (const v of o.values)
    assert.deepEqual(checkSet({ name: 'home', scenes: [{ s: sc.id, options: { [o.name]: v } }] }, CAT), [], `${sc.id} ${o.name}=${v}`);
  // a hosted scene's typed options
  assert.deepEqual(checkSet({ name: 'home', scenes: [{ s: '32-crab-walk', options: { twerk: 2, seed: '7', renderScale: 0.75 } }, { s: '16-hodge-kaleidoscope', options: { bandGains: [1, 1, 1, 1, 1, 1, 2] } }, { s: '26-lattice-gas', options: { conserve: true, nodes: 0.5 } }] }, CAT), []);
});

test('sets: a bad file is refused whole, with every reason in words', () => {
  const bad = { name: 'home', extra: 1, scenes: [
    { s: 'nope' },
    { s: '11-riemann-show', map: { knob2: 'curl' } },
    { s: '13-flow-lab', options: { preset: 'smoke' } },
    { s: '16-hodge-kaleidoscope', map: { knob99: 'dive', button1: 'beat', knob2: 'dive', knob3: 'dive', knob4: 'nothing', knob5: 'Bad' }, options: { foo: 1, curlKnob: 2, in: 'x', genus: -1 } },
    { s: '32-crab-walk', options: { twerk: 9 }, notes: 'x' },
    'x',
  ] };
  const p = checkSet(bad, CAT, { name: 'home' }).join('\n');
  for (const want of [/"extra": a set has only "name" and "scenes"/, /scenes\[0\]\.s: "nope" is not a scene/, /scenes\[1\] \(11-riemann-show\)\.map: a fixed scene takes no map/,
    /scenes\[2\] \(13-flow-lab\)\.options\.preset: "smoke" is not one of vortex, kh, ink, plume, rocks, curl/, /knob99 is not a control of the slot/, /button1 -> "beat" is a range; a button takes/,
    /"dive" is on two controls/, /knob4 -> "nothing": the scene declares no such control/, /map\.knob5: a control's name/, /options\.foo: not an option of this scene/,
    /options\.curlKnob: not a scene's option/, /options\.in: not a scene's option/, /options\.genus: -1 is not a whole number from 0/, /options\.twerk: 9 is not a whole number from 0 to 2/,
    /scenes\[4\]\.notes: an entry has only s, map and options/, /scenes\[5\]: an object/])
    assert.match(p, want);
  assert.ok(checkSet(bad, CAT).length >= 16, 'every problem, not the first');
  assert.match(checkSet({ ...HOME, name: 'friday' }, CAT, { name: 'home' }).join(), /name "friday" differs from the set it is saved as \("home"\)/);
  assert.match(checkSet({ name: 'home', scenes: [] }, CAT).join(), /scenes: a list of 1 to 64/);
  assert.match(checkSet({ name: 'home', scenes: Array(MAX_SCENES + 1).fill({ s: '32-crab-walk' }) }, CAT).join(), /scenes: a list of 1 to 64/);
  assert.match(checkSet([], CAT).join(), /a set is an object/);
  assert.match(checkSet({ name: 'home', scenes: [{ s: '32-crab-walk', map: [] }] }, CAT).join(), /map: an object like/);
});

test('sets: a name is lowercase letters, digits and dashes; show and test are reserved; path tricks are not names', () => {
  for (const ok of ['home', 'friday', 'kids', 'party-dec-2', '0', 'a'.repeat(40)]) assert.equal(nameProblem(ok), '', ok);
  for (const bad of ['Home', 'show', 'test', '-x', '', 'a'.repeat(41), '../x', '..', '.', 'a/b', 'a\\b', 'home.json', 'a b', 'a\u0000b', '%2e%2e', 'é', null, 7])
    assert.notEqual(nameProblem(bad), '', JSON.stringify(bad));
  assert.match(nameProblem('show'), /reserved \(experiments\/set\.json/);
  assert.deepEqual(RESERVED, ['show', 'test']);
  assert.equal(SET_NAME.test('Home'), false, 'macOS file names ignore case: Home and home would be one file');
});

test('sets checkMap (host/map.js layoutOf): the lines layoutOf would refuse on the stage, refused on save; a good map has none', () => {
  const hodge = CAT.scenes.find(s => s.id === '16-hodge-kaleidoscope').controls;
  assert.deepEqual(checkMap(hodge, { fader4: 'dive' }), []);
  assert.deepEqual(checkMap(hodge, { knob1: null, knob2: 'dive' }), []);
  assert.deepEqual(checkMap(hodge, { knob2: 'dive', knob3: 'dive' }), ['map: "dive" is on two controls'], 'no "the first holds" in a refusal');
  for (const sc of SHOW.scenes.filter(x => x.map)) assert.deepEqual(checkMap(CAT.scenes.find(c => c.id === sc.query.s).controls, sc.map), [], `the show set's map of ${sc.name}`);
});

// ---------- one way to a scene's address ----------
test('resolveSet: the show set comes back as it is; a named set in set.json form, the rig\'s defaults, a fixed page\'s knobs from the show line', () => {
  assert.equal(resolveSet(SHOW, { catalogue: CAT, show: SHOW }), SHOW, 'the show set: the same object');
  const r = resolveSet(HOME, { catalogue: CAT, show: SHOW });
  assert.deepEqual(SetLib.validate(r), []);
  assert.deepEqual(r.defaults, SHOW.defaults, 'the audio and clock defaults are the rig\'s');
  assert.deepEqual(r.window, SHOW.window);
  assert.deepEqual(r.scenes.map(s => s.name), ['Crab Walk', 'Hodge Kaleidoscope', 'Flow Lab ink', 'Lenia Effects']);
  // Flow Lab on the host with its controls (its brief's stage 6): the old option name (preset) written under its new one
  // (recipe); the show line with the same recipe gives its name, never its map (review #569: no map is the scene's own
  // layout, as the sets page shows it), and no knobs
  assert.deepEqual([r.scenes[2].query, r.scenes[2].map], [{ s: '13-flow-lab', recipe: 'ink' }, undefined], 'Flow Lab ink: recipe, no map of the show line\'s');
  assert.deepEqual(resolveSet({ name: 'home', scenes: [{ s: '13-flow-lab', options: { recipe: 'vortex' } }] }, { catalogue: CAT, show: SHOW }).scenes[0],
    { name: 'Flow Lab vortex', page: 'scene.html', query: { s: '13-flow-lab', recipe: 'vortex' } }, 'the new name: the same');
  assert.deepEqual(resolveSet({ name: 'home', scenes: [{ s: '13-flow-lab', options: { recipe: 'kh' }, map: { knob1: 'speed' } }] }, { catalogue: CAT, show: SHOW }).scenes[0].map, { knob1: 'speed' }, 'the entry\'s own map wins');
  assert.deepEqual(checkSet({ name: 'home', scenes: [{ s: '13-flow-lab', map: { knob2: 'curl', fader4: 'speed' } }] }, CAT), [], 'a map is checked as any hosted scene\'s (the 10th range on a fader: VIRTUAL 12)');
  assert.match(checkSet({ name: 'home', scenes: [{ s: '13-flow-lab', map: { knob2: 'swirl' } }] }, CAT).join('\n'), /declares no such control/, 'by the control\'s id (curl), not its label');
  // the old and the new name together (review #567): refused, whichever comes first, rather than one silently winning
  for (const options of [{ preset: 'ink', recipe: 'kh' }, { recipe: 'kh', preset: 'ink' }, { preset: 'ink', recipe: 'ink' }])
    assert.deepEqual(checkSet({ name: 'home', scenes: [{ s: '13-flow-lab', options }] }, CAT), ['scenes[0] (13-flow-lab).options.preset: the old name of recipe, which the entry also gives: keep one (recipe)'], JSON.stringify(options));
  // the same entry in the show set and in a named set: the same address, in both slots
  const showUrls = { A: urlsOf(SHOW, 'A'), B: urlsOf(SHOW, 'B') }, homeUrls = { A: urlsOf(r, 'A'), B: urlsOf(r, 'B') };
  for (const sl of ['A', 'B']) {
    const at = name => showUrls[sl].find(x => x.scene === name).url;
    assert.equal(homeUrls[sl][1].url, at('Hodge Kaleidoscope'), `${sl}: Hodge with its map`);
    // Flow Lab ink with no map: the scene's own layout (?map= empty), which since #579 is the show line's too
    assert.equal(homeUrls[sl][2].url, at('Flow Lab ink'), `${sl}: Flow Lab ink, the show's address and layout`);
    assert.equal(homeUrls[sl][3].url, at('Lenia Effects'), `${sl}: Lenia Effects`);
    assert.equal(homeUrls[sl][0].url, at('Crab Walk'), `${sl}: Crab Walk`);
  }
  // a fixed page with options no show line has: the page's first line's knobs; EQ Calibrate keeps its beatKnob: null
  const eq = resolveSet({ name: 'home', scenes: [{ s: '27-eq-calibrate', options: { kick: '1' } }, { s: '13-flow-lab' }] }, { catalogue: CAT, show: SHOW });
  assert.equal(eq.scenes[0].query.beatKnob, null);
  assert.equal(urlsOf(eq, 'A')[0].url, showUrls.A.find(x => x.scene === 'EQ Calibrate').url);
  assert.deepEqual([eq.scenes[1].query, eq.scenes[1].map], [{ s: '13-flow-lab' }, undefined], 'Flow Lab with no recipe: no show line has none, the scene\'s own layout');
  assert.equal(eq.scenes[1].name, 'Flow Lab');
});

// ---------- the show path, byte for byte ----------
test('the show path: the default load gives every scene and address main gave, byte for byte (fixture from main at 4a3b70c)', async t => {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(EX, 'set.json'))).digest('hex');
  const now = { A: urlsOf(SHOW, 'A'), B: urlsOf(SHOW, 'B'), 'A in=USB AUDIO': urlsOf(SHOW, 'A', 'USB AUDIO'), 'B in=USB AUDIO': urlsOf(SHOW, 'B', 'USB AUDIO') };
  // the page itself: no ?set, the server says "show" (or there is no such server): set.json, the same scenes
  for (const api of [{ inUse: 'show' }, null]) {
    const p = await slotPage('?slot=B', { '/api/sets': api, 'set.json': SHOW });
    assert.deepEqual(p.fetched, ['/api/sets', 'set.json'], JSON.stringify(api));
    assert.equal(p.win.__slot.qa.set, 'show');
    assert.deepEqual(SHOW.scenes.map((_, i) => { p.win.__slot.show(i); return { scene: p.win.__slot.qa.scene, url: p.win.__slot.qa.url }; }), now.B);
  }
  if (sha !== FIX.setJsonSha256) { t.skip('set.json changed since the fixture (a promotion): the byte check is for this PR; remake it with the sets.test.mjs header'); return; }
  assert.deepEqual(now, FIX.urls);
});

/** slot.html's inline script with a fake window and server: answers { url: body | null (404) }; real set.js and slot.js */
async function slotPage(search, answers) {
  const html = fs.readFileSync(path.join(EX, 'slot.html'), 'utf8');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).pop()
    .replace("import('./sets.mjs')", `import(${JSON.stringify(pathToFileURL(path.join(EX, 'sets.mjs')).href)})`);
  const { doc } = fakeDoc(), msg = { textContent: '' }, fetched = [];
  doc.getElementById = (orig => id => (id === 'msg' ? msg : orig(id)))(doc.getElementById);
  const win = { document: doc, location: { search }, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, performance: { now: () => 0 },
    fetch: async u => { fetched.push(u); const b = answers[u]; return b === undefined || b === null ? { ok: false, status: 404, json: async () => ({}) } : { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(b)) }; } };
  win.window = win; win.globalThis = win;
  const ctx = vm.createContext(win);
  for (const f of ['set.js', 'slot.js']) vm.runInContext(fs.readFileSync(path.join(EX, f), 'utf8'), ctx);
  vm.runInContext(inline, ctx, { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });
  for (let i = 0; i < 20 && !win.__slot && !msg.textContent; i++) await new Promise(r => setTimeout(r, 5));
  return { win, fetched, msg };
}

test('slot.html: ?set=<name> and the set in use load a named set, checked; a bad one is refused whole and says why', async () => {
  const answers = { '/api/sets': { inUse: 'home' }, '/api/sets/home': HOME, 'scenes.json': CAT, 'set.json': SHOW };
  const a = await slotPage('?slot=A&set=home', answers);
  assert.deepEqual(a.fetched.sort(), ['/api/sets/home', 'scenes.json', 'set.json'], 'a set asked by name: no question about the set in use');
  assert.equal(a.win.__slot.qa.set, 'home'); assert.equal(a.win.__slot.qa.n, 4); assert.equal(a.win.__slot.qa.scene, 'Crab Walk');
  const u = await slotPage('?slot=B', answers);
  assert.equal(u.win.__slot.qa.set, 'home', 'no ?set: the set in use (a pin of home, or "use it now")'); assert.equal(u.win.__slot.qa.scene, 'Hodge Kaleidoscope');
  const bad = await slotPage('?slot=A&set=home', { ...answers, '/api/sets/home': { name: 'home', scenes: [{ s: 'nope' }] } });
  assert.equal(bad.win.__slot, undefined, 'never half-loaded');
  assert.match(bad.msg.textContent, /set home has problems:\?scenes\[0\]\.s: "nope" is not a scene/);
  const none = await slotPage('?slot=A&set=kids', answers);
  assert.match(none.msg.textContent, /set kids: HTTP 404/);
});

// ---------- "use it now" in a slot ----------
test('useSet: the scene on stage keeps playing (no reload); its place in the new set when it is there; the steps go on from it', () => {
  const home = resolveSet(HOME, { catalogue: CAT, show: SHOW });
  const { s, stage, posted } = slot(SHOW, 'A');
  s.show(0);   // Hodge Kaleidoscope, the show set's first
  const frame = s.frame, loads = s.qa.switches.length, sent = posted.length;
  const r = s.useSet(home, 'home');
  assert.deepEqual(r, { set: 'home', kept: true, found: true, index: 1 });
  assert.equal(s.frame, frame, 'the same frame'); assert.equal(stage.children.length, 1); assert.equal(s.qa.switches.length, loads, 'nothing loaded');
  assert.equal(posted.length, sent, 'nothing sent: the clock, the knobs and the conductor are left alone');
  assert.equal(s.qa.set, 'home'); assert.equal(s.qa.index, 1); assert.equal(s.qa.scene, 'Hodge Kaleidoscope'); assert.equal(s.qa.n, 4);
  s.step(1);
  assert.equal(s.qa.scene, 'Flow Lab ink', 'the next step is the next of home'); assert.equal(s.qa.switches.at(-1).set, 'home');
  s.step(-1); s.step(-1);
  assert.equal(s.qa.scene, 'Crab Walk');
});

test('useSet: a scene the new set does not have keeps playing; next is the slot\'s start scene (A the 1st, B the 2nd), previous the one before', () => {
  const kids = resolveSet({ name: 'kids', scenes: [{ s: '33-sushi-factory' }, { s: '36-paw-walk' }, { s: '35-strawberry-cake' }] }, { catalogue: CAT, show: SHOW });
  for (const [sl, next, prev] of [['A', 'Sushi Factory', 'Strawberry Cake'], ['B', 'Paw Walk', 'Sushi Factory']]) {
    for (const [dir, want] of [[1, next], [-1, prev]]) {
      const { s } = slot(SHOW, sl);
      s.show(2);   // Paint Pour: not in kids
      const frame = s.frame;
      assert.deepEqual(s.useSet(kids, 'kids'), { set: 'kids', kept: true, found: false, index: null });
      assert.equal(s.frame, frame); assert.equal(s.qa.scene, 'Paint Pour', 'still on stage'); assert.equal(s.qa.index, null);
      s.step(dir);
      assert.equal(s.qa.scene, want, `${sl} ${dir}`);
      assert.equal(s.qa.index, kids.scenes.findIndex(x => x.name === want));
    }
  }
});

test('useSet: a scene twice in the new set: the place nearest the old one; the relay\'s late replay of the set it has does nothing, a fresh call for it loads it again', () => {
  const twice = resolveSet({ name: 'friday', scenes: [{ s: '28-aurora' }, { s: '32-crab-walk' }, { s: '29-neon-tunnel' }, { s: '30-glyph-rain' }, { s: '28-aurora' }] }, { catalogue: CAT, show: SHOW });
  const { s, asked, channel } = slot(SHOW, 'A');
  s.show(6);   // Aurora, place 6 of the show set
  s.useSet(twice, 'friday');
  assert.equal(s.qa.index, 4, 'the 5th, nearer 6 than the 1st');
  channel.onmessage({ data: { type: 'set', v: 1, name: 'friday', late: true } });
  assert.deepEqual(asked, [], 'the relay\'s replay of the set it has: nothing');
  channel.onmessage({ data: { type: 'set', v: 1, name: 'kids', late: true } });
  assert.deepEqual(asked, ['kids'], 'slot.html loads it (and then calls useSet)');
  // review #536: "use it now" on the set in use, after it was saved anew, loads it again
  channel.onmessage({ data: { type: 'set', v: 1, name: 'friday' } });
  assert.deepEqual(asked, ['kids', 'friday'], 'a fresh call for the same name: loaded again');
  assert.throws(() => s.useSet({ scenes: [] }, 'x'), /a set with scenes/);
  assert.equal(s.qa.set, 'friday', 'a bad set changes nothing');
  assert.equal(SlotLib.sameScene('a.html?x=1&y=2', 'a.html?y=2&x=1'), true);
  assert.equal(SlotLib.sameScene('a.html?x=1', 'a.html?x=2'), false);
});

test('review #536: a slot opened on a set by its address (?set=home, ?set=test) keeps it when the relay replays an older "use it now"; a fresh one still switches it', () => {
  const asked = [];
  const { doc } = fakeDoc(), channel = { onmessage: null, postMessage() {} };
  SlotLib.create({ SetLib, doc, set: SHOW, setName: 'test', slot: 'A', channel, onSet: n => asked.push(n), addressSet: true, ...noTimers });
  channel.onmessage({ data: { type: 'set', v: 1, name: 'friday', late: true } });
  assert.deepEqual(asked, [], 'the late replay: the address wins');
  channel.onmessage({ data: { type: 'set', v: 1, name: 'friday' } });
  assert.deepEqual(asked, ['friday'], '"use it now" tells both slots');
  const html = fs.readFileSync(path.join(EX, 'slot.html'), 'utf8');
  assert.match(html, /inLabel, channel, onSet, addressSet: !!asked \}\)/);
});

test('review #536, round 2: overlapping "use it now" calls: only the newest one\'s result or error reaches the slot', async () => {
  const gate = {};
  const answers = { '/api/sets': { inUse: 'show' }, 'set.json': SHOW, 'scenes.json': CAT, '/api/sets/home': HOME };
  const p = await slotPage('?slot=A', answers);
  // kids loads slowly and fails; home, asked after it, loads at once
  const realFetch = p.win.fetch;
  p.win.fetch = u => (u === '/api/sets/kids' ? new Promise(r => { gate.kids = () => r({ ok: false, status: 404, json: async () => ({}) }); }) : realFetch(u));
  p.win.__slot.onMessage({ type: 'set', v: 1, name: 'kids' });
  p.win.__slot.onMessage({ type: 'set', v: 1, name: 'home' });
  for (let i = 0; i < 40 && p.win.__slot.qa.set !== 'home'; i++) await new Promise(r => setTimeout(r, 5));
  assert.equal(p.win.__slot.qa.set, 'home');
  gate.kids();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(p.msg.textContent, '', 'the older call\'s error is not shown over the newer set');
  assert.equal(p.win.__slot.qa.set, 'home');
});

test('review #536: a map naming a control the slot does not have is refused on save, prototype names too', () => {
  for (const k of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'knob13', 'fader1', 'button5'])
    assert.match(checkSet(JSON.parse(`{"name":"home","scenes":[{"s":"16-hodge-kaleidoscope","map":{"${k}":"beat"}}]}`), CAT).join(), /is not a control of the slot/, k);
  // the pad is a control since #653: it names a gesture, which Hodge does not declare
  assert.match(checkSet({ name: 'home', scenes: [{ s: '16-hodge-kaleidoscope', map: { pad: 'beat' } }] }, CAT).join(), /pad -> "beat": the scene declares no such gesture \(none\)/);
});

test('the monitor names the set in use and the place in it; the show set as before', () => {
  const layer = s => ({ contentWindow: { __slot: s } });
  const { s } = slot(SHOW, 'A');
  s.show(0);
  assert.equal(MonitorLib.label('A', MonitorLib.slotState(layer(s)), 1).name, 'Hodge Kaleidoscope', 'the show set: the scene alone');
  s.useSet(resolveSet(HOME, { catalogue: CAT, show: SHOW }), 'home');
  assert.equal(MonitorLib.label('A', MonitorLib.slotState(layer(s)), 1).name, 'home 2/4: Hodge Kaleidoscope');
  s.useSet(resolveSet({ name: 'kids', scenes: [{ s: '33-sushi-factory' }] }, { catalogue: CAT, show: SHOW }), 'kids');
  assert.equal(MonitorLib.label('A', MonitorLib.slotState(layer(s)), 1).name, 'kids -/1: Hodge Kaleidoscope', 'not in kids: "-" until the next step');
});

test('sets: no examples or tests name people, tracks or artists: the sets are home, friday and kids', () => {
  for (const f of [path.join(EX, 'sets.mjs'), fileURLToPath(import.meta.url)]) {
    const names = [...fs.readFileSync(f, 'utf8').matchAll(/name: '([a-z0-9-]+)'/g)].map(m => m[1]);
    for (const n of names) assert.ok(['home', 'friday', 'kids', 'x', 'party-dec'].includes(n), `${path.basename(f)}: set name ${n}`);
  }
});

// review #569: what the sets page shows for an entry is what the stage plays, for Flow Lab as for Hodge. No map (or a
// map taken back to the scene's own layout on the sets page) is the scene's own layout on both; the show's map, given
// on the entry, is that map on both
test('a hosted entry\'s map on the stage is the sets page\'s picture: none is the scene\'s own layout (Flow Lab, Hodge)', async () => {
  const { resolveMap } = await import(pathToFileURL(path.join(EX, 'host/map.js')).href);
  const M = await import(pathToFileURL(path.join(EX, 'sets-map.mjs')).href);
  const SetLib = require(path.join(EX, 'set.js'));
  const cases = [['13-flow-lab', { recipe: 'ink' }, { fader4: 'fade' }, 'fade'], ['16-hodge-kaleidoscope', undefined, { fader4: 'dive' }, 'dive']];
  for (const [s, options, showMap, name] of cases) {
    const card = CAT.scenes.find(c => c.id === s);
    for (const map of [undefined, showMap]) {
      const entry = { s, ...(options ? { options } : {}), ...(map ? { map } : {}) };
      assert.deepEqual(checkSet({ name: 'home', scenes: [entry] }, CAT), []);
      const line = resolveSet({ name: 'home', scenes: [entry] }, { catalogue: CAT, show: SHOW }).scenes[0];
      assert.deepEqual(line.map, map, `${s}: the entry's own map, or none`);
      const url = SetLib.buildUrl(resolveSet({ name: 'home', scenes: [entry] }, { catalogue: CAT, show: SHOW }), line);
      const stage = resolveMap({ search: url.slice(url.indexOf('?')), mod: { CONTROLS: card.controls }, report: m => { throw new Error(m); } }).layout;
      const page = M.layout(card.controls, map);
      assert.deepEqual(stage, page, `${s} ${map ? 'with the show\'s map' : 'with no map'}: the stage lays out what the sets page shows`);
      assert.equal(M.whereIs(card.controls, map, name), map ? 'fader4' : M.whereIs(card.controls, undefined, name), `${s}: ${name}`);
    }
    // the sets page taking the map away (setMap(i, undefined)): the entry has no map, the stage its own layout
    const P = await import(pathToFileURL(path.join(EX, 'sets-page.mjs')).href);
    const m = P.createModel(CAT);
    m.load({ name: 'home', scenes: [{ s, ...(options ? { options } : {}), map: showMap }] });
    assert.ok(m.setMap(0, undefined));
    const back = resolveSet(m.file('home'), { catalogue: CAT, show: SHOW }).scenes[0];
    assert.equal(back.map, undefined, `${s}: back to the scene's own layout`);
    assert.match(SetLib.buildUrl({ version: 1 }, back), /[?&]map=(&|$)/, `${s}: ?map= empty, the scene's own layout on the stage`);
  }
});
