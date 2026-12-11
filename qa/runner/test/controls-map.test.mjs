// Controls, stage 1 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "Stages", 1: "Proof: nothing changes"). Hosted scenes
// declare CONTROLS; set.json's hosted entries carry a map instead of *Knob params; the page resolves the map
// (experiments/host/map.js) into the *Knob options it read before. Here:
//   - the knob-number table: every hosted entry of main 5c3b4cb's set.json (saved below as data) against today's entry
//     through set.js and map.js, in slot A and slot B: the options the page reads are exactly the old ones
//   - the set walk: every hosted scene declares CONTROLS, readable by importing its module; every map names only
//     what its scene declares
//   - the mapping: the scene's own layout with no map, a map that overrides it, an unknown name reported once and
//     ignored, slot B's half, a control stage 1 does not map refused; old URLs (no ?map) untouched
//   - the monitor's message (at most every 250 ms) and its rows; the conductor's list
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as Map1 from '../../../experiments/host/map.js';
import { adapterFor } from '../../../experiments/host/adapters.js';
import { queryReaders } from '../../../experiments/host/options.js';

const require = createRequire(import.meta.url);
const SetLib = require('../../../experiments/set.js');
const SlotLib = require('../../../experiments/slot.js');
const MonitorLib = require('../../../experiments/stage-monitor.js');
const SET = JSON.parse(fs.readFileSync(new URL('../../../experiments/set.json', import.meta.url), 'utf8'));
const { resolveMap, parseMap, layoutOf, suggested, checkControls, knobList, createPublisher, slotOf, PUBLISH_MS } = Map1;

// main 5c3b4cb's set.json, the hosted entries' queries (the defaults were and are beatKnob 1)
const MAIN = [
  ['Hodge Kaleidoscope', { s: '16-hodge-kaleidoscope', diveKnob: '2', glintKnob: '3' }],
  ['Lenia Effects', { s: '06-lenia-effects', lights: '1' }],
  ['Neon Lines', { s: '16-neon-lines', thickKnob: '2' }],
  ['Aurora', { s: '28-aurora', heightKnob: '2', colourKnob: '3' }],
  ['Little Bang Tunnel', { s: '18-little-bang-2', speedKnob: '2' }],
  ['Neon Tunnel', { s: '29-neon-tunnel', speedKnob: '2', turnKnob: '3', changeKnob: '4' }],
  ['Lattice Gas', { s: '26-lattice-gas', densityKnob: '2', splashKnob: '3', mixKnob: '4' }],
  ['Glyph Rain', { s: '30-glyph-rain', speedKnob: '2', densityKnob: '3', colourKnob: '4' }],
  ['Crab Walk', { s: '32-crab-walk', speedKnob: '2', crowdKnob: '3', colourKnob: '4' }],
  ['Gauge Lattice', { s: '31-gauge-lattice', gapKnob: '2', viewKnob: '3', colourKnob: '4' }],
  ['Octopus in Boots', { s: '34-octopus-boots', danceKnob: '2', bitsKnob: '3', outfitKnob: '4' }],
  ['Sushi Factory', { s: '33-sushi-factory', speedKnob: '2', crowdKnob: '3', colourKnob: '4' }],
];
const MAIN_SET = { ...SET, scenes: MAIN.map(([name, query]) => ({ name, page: 'scene.html', query })) };
const hosted = SET.scenes.filter(s => s.page === 'scene.html');

// Hodge's module reads window.Dive (16-dive.js, a classic script on its page): the stand-in, so node imports it
globalThis.Dive = require('../../../experiments/16-dive.js');
const MODS = {};
for (const e of hosted) MODS[e.query.s] = await import(`../../../experiments/${e.query.s}.mjs`);
const adapterOf = s => adapterFor(s) || MODS[s].HOST;

// the page's view of a URL: what it reads (sorted pairs), after the map when it has one
const pairs = search => [...new URLSearchParams(search)].filter(([k]) => k !== 'map').sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
const searchOf = url => new URL(url, 'http://x/').search;
const pageReads = (set, entry, slot) => {
  const over = slot ? SlotLib.slotKnobs(set, entry, slot) : undefined;
  const search = searchOf(SetLib.buildUrl(set, entry, over));
  return resolveMap({ search, mod: MODS[entry.query.s], adapter: adapterOf(entry.query.s), slot, report: m => { throw new Error(m); } });
};

test('controls 1, the knob-number table: each hosted entry reads exactly its old *Knob options, slot A, slot B and alone', () => {
  assert.equal(hosted.length, MAIN.length, 'the same hosted entries as on main');
  const table = [];
  for (const [name] of MAIN) {
    const old = MAIN_SET.scenes.find(e => e.name === name), now = SET.scenes.find(e => e.name === name);
    assert.ok(now && now.page === 'scene.html', name);
    for (const slot of [null, 'A', 'B']) {
      const want = pairs(searchOf(SetLib.buildUrl(MAIN_SET, old, slot ? SlotLib.slotKnobs(MAIN_SET, old, slot) : undefined)));
      const got = pageReads(SET, now, slot);
      assert.ok(got.map, `${name}: the URL has ?map`);
      assert.deepEqual(pairs(got.search), want, `${name} ${slot || 'alone'}: the options the page reads`);
      // the knobs the page reports (the conductor's list, the monitor's rows) are the old ones too
      assert.deepEqual(knobList(got), slot ? SlotLib.controls(MAIN_SET, old, slot) : SlotLib.controls(MAIN_SET, old, 'A'), `${name} ${slot || 'alone'}: the knob list`);
    }
    table.push(`${name}: ${knobList(pageReads(SET, now, 'A')).map(k => `${k.knob} ${k.name}`).join(', ')} | B: ${knobList(pageReads(SET, now, 'B')).map(k => k.knob).join(',')}`);
  }
  console.log('# ' + table.join('\n# '));
});

test('controls 1, the set walk: every hosted scene declares CONTROLS; every map names only what its scene declares', () => {
  assert.deepEqual(SetLib.validate(SET), []);
  for (const e of hosted) {
    const mod = MODS[e.query.s], C = mod.CONTROLS, at = e.name;
    assert.equal(checkControls(C), null, `${at}: CONTROLS`);
    // beat first; MACROS as ranges and TRIGGERS as actions or switches, in order, under their names (Octopus' trigger
    // 'outfit' is 'nextOutfit': its macro has that name)
    // (stage 2: Hodge's diveIn, the page's D key held, is a hold switch with no trigger of its own)
    const ranges = C.filter(c => c.kind === 'range').map(c => c.name), others = C.filter(c => (c.kind === 'action' || c.kind === 'switch') && c.name !== 'diveIn');
    const macros = mod.MACROS.map(m => m.name);
    assert.deepEqual(ranges.filter(n => macros.includes(n)), macros, `${at}: the MACROS, in order`);
    for (const m of mod.MACROS) { const c = C.find(x => x.name === m.name); assert.equal(c.label, m.label); assert.ok(Math.abs(c.default - m.default) < 1e-6, `${at} ${m.name} default`); }
    assert.equal(others.length, mod.TRIGGERS.length, `${at}: one control per trigger`);
    others.forEach((c, i) => { assert.equal(c.label, mod.TRIGGERS[i].label); assert.equal(c.trigger || c.name, mod.TRIGGERS[i].name); });
    assert.ok(!Object.keys(e.query).some(k => /Knob$/.test(k)), `${at}: no *Knob params, the map says the knobs`);
    for (const [k, v] of Object.entries(e.map || {})) {
      assert.match(k, /^(knob|button)[1-4]$/, at);
      if (v !== null) assert.ok(k.startsWith('knob') ? C.find(c => c.name === v)?.kind === 'range' : ['action', 'switch', 'choice'].includes(C.find(c => c.name === v)?.kind), `${at}: map ${k} -> ${v} is declared, of a kind ${k} takes`);
    }
  }
  // the four pages not on the host keep their *Knob params and have no map
  for (const e of SET.scenes.filter(s => s.page !== 'scene.html')) assert.equal(e.map, undefined, e.page);
});

// ---------------------------------------------------------------- the mapping
const MOD = { CONTROLS: [
  { name: 'beat', label: 'beat', kind: 'range', default: 0.5 },
  { name: 'speed', label: 'speed', kind: 'range', default: 0.5 },
  { name: 'turn', label: 'turn', kind: 'range', default: 0.5 },
  { name: 'drift', label: 'drift', kind: 'range', default: 0.5 },
  { name: 'glow', label: 'glow', kind: 'range', default: 0.5 },
  { name: 'colours', label: 'colours', kind: 'choice', values: [0, 1, 2], default: 0 },
  { name: 'freeze', label: 'freeze', kind: 'switch', default: false },
  { name: 'burst', label: 'burst', kind: 'action' },
] };
const ADAPTER = { knobs: { speed: 2, turn: 3 } };
const run = (search, slot = null) => { const said = []; const r = resolveMap({ search, mod: MOD, adapter: ADAPTER, slot, report: m => said.push(m) }); return { ...r, said, q: new URLSearchParams(r.search) }; };

test('controls 1: the scene\'s own layout with no map lines: beat, then its next ranges in declaration order', () => {
  assert.deepEqual(suggested(MOD.CONTROLS), { knob1: 'beat', knob2: 'speed', knob3: 'turn', knob4: 'drift', button1: 'freeze', button2: 'burst', button3: null, button4: null });
  const r = run('?s=x&map=');
  assert.deepEqual(r.said, []);
  assert.deepEqual(knobList(r), [{ knob: 1, name: 'beat' }, { knob: 2, name: 'speed' }, { knob: 3, name: 'turn' }, { knob: 4, name: 'drift' }]);
  assert.deepEqual([r.q.get('beatKnob'), r.q.get('speedKnob'), r.q.get('turnKnob'), r.q.get('driftKnob'), r.q.get('glowKnob')], ['1', '2', '3', '4', null]);
  assert.deepEqual(r.list.filter(x => x.knob).map(x => x.control), ['knob1', 'knob2', 'knob3', 'knob4']);
});

test('controls 1: a map overrides the layout per knob; a name it moves leaves its old knob; null = nothing; the map wins over old options', () => {
  const r = run('?s=x&speedKnob=4&glowKnob=1&map=knob3.speed_knob4.-');
  assert.deepEqual(r.said, []);
  assert.deepEqual(r.layout, { knob1: 'beat', knob2: null, knob3: 'speed', knob4: null, button1: 'freeze', button2: 'burst', button3: null, button4: null });
  // speed on 3 (the old ?speedKnob=4 lost), turn taken off: 0 (no knob; its adapter would default it to 3), drift and
  // glow: no option at all (the old ?glowKnob=1 dropped)
  assert.deepEqual(['beatKnob', 'speedKnob', 'turnKnob', 'driftKnob', 'glowKnob'].map(k => r.q.get(k)), ['1', '3', '0', null, null]);
  // the host reads 0 as no knob (host/options.js), so turn does not fall back to its default 3
  const { knobParam } = queryReaders(r.search);
  assert.equal(knobParam('turnKnob', 3), 0); assert.equal(knobParam('speedKnob', 2), 3); assert.equal(queryReaders('?turnKnob=x').knobParam('turnKnob', 3), 3);
  assert.deepEqual(knobList(r), [{ knob: 1, name: 'beat' }, { knob: 3, name: 'speed' }]);
});

test('controls 1: an unknown name is reported once and ignored; so are a non-range, a twice-mapped knob or name, bad text', () => {
  const r = run('?map=knob2.shpe_knob3.burst_knob4.glow_knob4.drift_knob1.glow_oops');
  assert.deepEqual(r.layout, { ...suggested(MOD.CONTROLS), knob4: 'glow' }, 'only knob4.glow holds');
  assert.equal(r.said.length, 5, r.said.join(' | '));
  assert.equal(r.said.filter(m => m.includes('"shpe"')).length, 1, 'the unknown name, once');
  assert.match(r.said.find(m => m.includes('shpe')), /declares no such control; ignored/);
  assert.match(r.said.find(m => m.includes('burst')), /is a action; a knob takes a range/);
  assert.ok(r.said.some(m => /knob4 twice/.test(m)) && r.said.some(m => /"glow" is on two controls/.test(m)) && r.said.some(m => /"oops" is not control\.name/.test(m)));
  assert.deepEqual(r.problems, r.said, 'the same words on __controls.problems');
  assert.deepEqual(parseMap('knob2.speed_knob3.-').lines, [['knob2', 'speed'], ['knob3', null]]);
});

test('controls 2: a control stage 2 does not map (faders, the pad, knob5+, button5+) is refused with a clear message', () => {
  const r = run('?map=fader2.speed_button5.burst_pad.speed_knob5.speed');
  assert.deepEqual(r.layout, suggested(MOD.CONTROLS));
  assert.equal(r.said.length, 4);
  for (const m of r.said) assert.match(m, /is not mapped in stage 2 \(knob1-knob4 and button1-button4; faders and the pad come in stage 3\)/);
  // set.js refuses it in the set too
  const bad = { version: 1, scenes: [{ page: 'scene.html', query: { s: '29-neon-tunnel' }, map: { fader2: 'speed', knob3: 'x y', knob2: null } }, { page: '13-flow-lab.html', map: { knob2: 'curl' } }] };
  const errs = SetLib.validate(bad);
  assert.equal(errs.length, 3, errs.join(' | '));
  assert.match(errs[0], /scenes\[0\]\.map\.fader2: stage 2 maps knob1-knob4 and button1-button4 only \(faders and the pad come in stage 3\)/);
  assert.match(errs[1], /map\.knob3: a control's name/);
  assert.match(errs[2], /scenes\[1\]\.map: only a scene on the scene host/);
});

test('controls 1: slot B\'s half: the page in slot.html?slot=B adds 4 to its map; alone or in slot A, as written', () => {
  const r = run('?beatKnob=5&map=knob3.speed', 'B');
  assert.deepEqual(knobList(r), [{ knob: 5, name: 'beat' }, { knob: 7, name: 'speed' }, { knob: 8, name: 'drift' }]);
  assert.deepEqual(r.list.filter(x => x.knob).map(x => x.control), ['knob1', 'knob3', 'knob4'], 'the monitor names them per slot');
  assert.deepEqual(knobList(run('?map=knob3.speed', 'A')), [{ knob: 1, name: 'beat' }, { knob: 3, name: 'speed' }, { knob: 4, name: 'drift' }]);
  // which slot: the parent's ?slot= (slot.html), none when the page is alone
  const parent = s => ({ location: { search: s } });
  assert.equal(slotOf({ parent: parent('?slot=B&in=x') }), 'B');
  assert.equal(slotOf({ parent: parent('?slot=A') }), 'A');
  const alone = {}; alone.parent = alone;
  assert.equal(slotOf(alone), null); assert.equal(slotOf({}), null);
  assert.equal(slotOf({ get parent() { throw new Error('cross-origin'); } }), null);
});

test('controls 1: no ?map, the URL is read as before (tests, old links); a scene with no CONTROLS keeps its options', () => {
  const s = '?s=x&speedKnob=4&beatKnob=5';
  const r = run(s);
  assert.equal(r.search, s, 'the same string, untouched');
  assert.equal(r.map, false); assert.deepEqual(r.said, []);
  // the list says what the page does: the options, else the adapter's defaults and the beat's 1
  assert.deepEqual(knobList(r), [{ knob: 3, name: 'turn' }, { knob: 4, name: 'speed' }, { knob: 5, name: 'beat' }]);
  const none = resolveMap({ search: '?map=knob2.x&fooKnob=2', mod: { MACROS: [] }, report: () => {} });
  assert.equal(none.search, '?map=knob2.x&fooKnob=2'); assert.deepEqual(none.list, []); assert.match(none.problems[0], /map ignored: the scene declares no CONTROLS/);
  assert.deepEqual(resolveMap({ search: '?map=', mod: {} }).problems, [], 'an empty map on such a scene says nothing');
  // set.js: a hosted entry that still names its own *Knob params (the test set's) is opened as before, no ?map
  assert.equal(SetLib.buildUrl({ version: 1 }, { page: 'scene.html', query: { s: '35-x', orbitKnob: '2' } }), 'scene.html?s=35-x&orbitKnob=2');
  assert.equal(SetLib.buildUrl({ version: 1 }, { page: 'scene.html', query: { s: '35-x' } }), 'scene.html?s=35-x&map=');
  assert.equal(SetLib.mapOption({ knob2: 'dive', knob4: null }), 'knob2.dive_knob4.-');
  assert.deepEqual(parseMap(SetLib.mapOption({ knob2: 'dive', knob4: null })).lines, [['knob2', 'dive'], ['knob4', null]], 'set.js writes what map.js reads');
});

test('controls 1: CONTROLS is checked: kinds, names, defaults, beat first', () => {
  const ok = MOD.CONTROLS;
  assert.equal(checkControls(ok), null);
  const bad = [
    [[], /non-empty/], [ok.slice(1), /must be the range "beat"/], [[...ok, ok[1]], /"speed" twice/],
    [[ok[0], { name: 'x', label: 'x', kind: 'gesture' }], /kind must be one of range, choice, switch, action/],
    [[ok[0], { name: 'x', label: 'x', kind: 'range', default: 2 }], /0\.\.1/],
    [[ok[0], { name: 'x', label: 'x', kind: 'choice', values: [1, 2], default: 3 }], /choice lists its values/],
    [[ok[0], { name: 'x', label: 'x', kind: 'switch', default: 1 }], /true or false/],
    [[ok[0], { name: 'x', label: 'x', kind: 'action', amount: true }], /amount: true, on a range only/],
    [[ok[0], { name: 'Bad name', label: 'x', kind: 'action' }], /name must be/],
  ];
  for (const [list, re] of bad) assert.match(checkControls(list), re);
  assert.equal(layoutOf(ok, [], () => {}).knob4, 'drift');
});

test('controls 1, the monitor\'s message: window.__controls at most every 250 ms, the live values, the rows', () => {
  const win = {}, r = run('?map=knob4.-', 'B');
  const pub = createPublisher({ win, resolved: r, name: '29-x', slot: 'B' });
  assert.equal(win.__controls.seq, 0, 'one at the start, before a frame');
  assert.deepEqual(win.__controls.controls.map(c => [c.control, c.knob, c.name, c.value]), [['knob1', 5, 'beat', null], ['knob2', 6, 'speed', null], ['knob3', 7, 'turn', null]]);
  const clock = { knobs: [0, 0, 0, 0, 0.1, 0.2, 0.9, 0.4] };
  let sent = 0;
  for (let t = 1000; t < 3000; t += 1000 / 60) { const before = win.__controls; pub.tick(t, { beatGain: 1.5, speed: 0.25 }, clock); if (win.__controls !== before) sent++; }
  assert.ok(sent >= 7 && sent <= 8, `2 s of frames at 60 fps: ${sent} messages (at most one per ${PUBLISH_MS} ms)`);
  // beat: its gain over 3; speed and turn: the knob's position (the frame's speed 0.25 is in the scene's units, #491 review)
  assert.deepEqual(win.__controls.controls.map(c => c.value), [0.5, 0.2, 0.9]);
  assert.equal(win.__controls.slot, 'B'); assert.equal(win.__controls.scene, '29-x');
  // the monitor's rows, and where it finds the message (the slot's scene frame, as it finds the canvas)
  assert.deepEqual(MonitorLib.controlRows(win.__controls).map(x => [x.control, x.name, x.pct]), [['knob1', 'beat', 50], ['knob2', 'speed', 20], ['knob3', 'turn', 90]]);
  assert.deepEqual(MonitorLib.controlRows(null), []);
  assert.deepEqual(MonitorLib.controlRows({ controls: [{ control: 'knob2', name: 'xé', value: NaN }] }), [{ control: 'knob2', name: 'x', label: '', pct: null }], 'plain ASCII, no value: no bar');
  const layer = { contentWindow: { __slot: { frame: { contentWindow: win } } } };
  assert.equal(MonitorLib.sceneControls(layer), win.__controls);
  assert.equal(MonitorLib.sceneControls({ contentWindow: { __slot: { frame: { contentWindow: {} } } } }), null);
  assert.equal(MonitorLib.sceneControls(null), null);
});

test('controls 1: the wiring is small: host/ grows by one file, scene-host.js and the monitor read it as stated', () => {
  const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
  const lines = read('host/map.js').split('\n').length;
  assert.ok(lines <= 200, `host/map.js: ${lines} lines (the brief: one file of about 200 lines)`);
  const host = read('scene-host.js');
  assert.match(host, /readOptions\(mapped\.search,/, 'the page reads the resolved options');
  assert.match(host, /pub\.tick\(t, c, clock\)/, 'the message is ticked from the frame\'s controls, not a timer');
  const mon = read('stage-monitor.html');
  assert.match(mon, /controlsOf\(p, s \? M\.sceneControls\(s\.layers\[L\]\) : null\)/, 'read in the labels\' pass (4 a second), not per frame');
  assert.match(mon, /if \(seq === p\.ctlSeq\) return;/, 'redrawn only on a new message');
  for (const f of ['host/map.js', 'set.js', 'slot.js', 'stage-monitor.js', 'stage-monitor.html']) assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(read(f)), `${f} is plain ASCII`);
});
