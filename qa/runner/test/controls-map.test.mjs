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
// Stage 3 (relative knobs, the faders as values) changed what the page reads under ?map: beat on the slot's 2nd fader,
// the amount on its 3rd, the other ranges on knob1-12, and the *Knob options name a range's place (beat = 1) for the
// host's own values (host/values.js). Stage 1's knob-number table ("nothing changes") is replaced by the layout table
// below; its frozen records now prove the same pictures through the stage 3 path (frozen-*.test.mjs, entry-knobs.mjs).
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
const { createValues } = await import('../../../experiments/host/values.js');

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
  // a5f48bd (Flow Lab's stage 5, on the host with no controls yet); mapped since its stage 6
  ['Flow Lab ink', { s: '13-flow-lab', recipe: 'ink', curlKnob: '2', fadeKnob: '3', windKnob: '4' }],
  ['Flow Lab vortex', { s: '13-flow-lab', recipe: 'vortex', curlKnob: '2', fadeKnob: '3' }],
  ['Flow Lab kh', { s: '13-flow-lab', recipe: 'kh', curlKnob: '2', fadeKnob: '3' }],
];
const MAIN_SET = { ...SET, scenes: MAIN.map(([name, query]) => ({ name, page: 'scene.html', query })) };
// Flow Lab moved onto the host in its brief's stage 5 with no control, and its entries kept their *Knob params and no
// map until stage 6 declared its CONTROLS (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md): now every hosted entry is mapped
const NO_CONTROLS_YET = new Set();
const hosted = SET.scenes.filter(s => s.page === 'scene.html' && !NO_CONTROLS_YET.has(s.query.s));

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

test('controls 3, the layout table: every hosted entry, slot A and B: beat on the slot\'s 2nd fader, the knobs from knob1 with no gap, a place for each range the page reads', () => {
  // the entries on main then, plus the scenes added to the set since with their own layout (31 Dec: 58, 52, 53, #738, #740; 47)
  const SINCE = ['58-new-year-snow', '52-falling-leaves', '53-cyber-leaves', '47-tiger-leaves'];
  assert.equal(hosted.filter(e => !SINCE.includes(e.query.s)).length, MAIN.length, 'the same hosted entries as on main, and the ones added since');
  const table = [];
  for (const [name] of MAIN) {
    const now = SET.scenes.find(e => e.name === name);
    for (const slot of ['A', 'B']) {
      const got = pageReads(SET, now, slot), off = slot === 'B' ? 4 : 0;   // report: throws on any problem
      assert.ok(got.map, `${name}: the URL has ?map`);
      const beat = got.list.find(x => x.name === 'beat');
      assert.deepEqual([beat.control, beat.fader, beat.virt], ['fader2', 2 + off, 1], `${name} ${slot}: the beat on the slot's 2nd fader`);
      const knobs = got.list.filter(x => x.control && x.control.startsWith('knob')).map(x => +x.control.slice(4)).sort((a, b) => a - b);
      assert.deepEqual(knobs, knobs.map((_, i) => i + 1), `${name} ${slot}: knob1.. with no gap`);
      for (const x of got.list.filter(y => y.control && y.control.startsWith('knob'))) assert.equal(x.knob, ((+x.control.slice(4) - 1) % 4) + 1 + off, `${name} ${slot}: ${x.name}'s column`);
      const q = new URLSearchParams(got.search);
      for (const x of got.list.filter(y => y.virt)) assert.equal(q.get(x.name + 'Knob'), String(x.virt), `${name} ${slot}: ?${x.name}Knob is its place`);
    }
    const a = pageReads(SET, now, 'A');
    table.push(`${name}: ${a.list.filter(x => x.control && !x.control.startsWith('button')).map(x => `${x.control} ${x.name}`).join(', ')}`);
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
    // each trigger pressed by exactly one control, under its name and label; in TRIGGERS' order unless the scene lays its
    // buttons out otherwise (Flow Lab, stage 6: splat, clear, palette, then button 4 "recipe", which presses Z's morph)
    assert.deepEqual(others.map(c => c.trigger || c.name).sort(), mod.TRIGGERS.map(t => t.name).sort(), `${at}: every trigger once`);
    for (const c of others) if (!c.trigger) assert.equal(c.label, mod.TRIGGERS.find(t => t.name === c.name).label.replace(/^🎲 /, ''), `${at} ${c.name}: the trigger's label`);
    if (e.query.s !== '13-flow-lab') others.forEach((c, i) => { assert.equal(c.label, mod.TRIGGERS[i].label); assert.equal(c.trigger || c.name, mod.TRIGGERS[i].name); });
    assert.ok(!Object.keys(e.query).some(k => /Knob$/.test(k)), `${at}: no *Knob params, the map says the knobs`);
    for (const [k, v] of Object.entries(e.map || {})) {
      // the pad (stage 4, #653) names one of the scene's gestures
      if (k === 'pad') { assert.ok(v === null || (mod.GESTURES || []).some(g => g.name === v), `${at}: map pad -> ${v} is a declared gesture`); continue; }
      assert.match(k, /^(knob([1-9]|1[0-2])|fader[2-4]|button[1-4])$/, at);
      const kind = v !== null && C.find(c => c.name === v)?.kind;
      if (v !== null) assert.ok(k.startsWith('knob') ? ['range', 'choice'].includes(kind) : k.startsWith('fader') ? kind === 'range' : ['action', 'switch', 'choice'].includes(kind), `${at}: map ${k} -> ${v} is declared, of a kind ${k} takes`);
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

const NONE = Object.fromEntries(Map1.KNOBS.map(k => [k, null]));
test('controls 3: the scene\'s own layout with no map lines: beat on fader2, its other ranges on knob1-12 in declaration order', () => {
  assert.deepEqual(suggested(MOD.CONTROLS), { ...NONE, knob1: 'speed', knob2: 'turn', knob3: 'drift', knob4: 'glow', fader2: 'beat', fader3: null, fader4: null, button1: 'freeze', button2: 'burst', button3: null, button4: null });
  const r = run('?s=x&map=');
  assert.deepEqual(r.said, []);
  assert.deepEqual(knobList(r), [{ knob: 1, name: 'speed' }, { knob: 2, name: 'turn' }, { knob: 3, name: 'drift' }, { knob: 4, name: 'glow' }]);
  // the *Knob options: each range's place among the scene's ranges (host/values.js answers for them)
  assert.deepEqual(['beatKnob', 'speedKnob', 'turnKnob', 'driftKnob', 'glowKnob'].map(k => r.q.get(k)), ['1', '2', '3', '4', '5']);
  assert.deepEqual(r.list.filter(x => x.control && !x.button).map(x => [x.name, x.control, x.knob || x.fader]), [['beat', 'fader2', 2], ['speed', 'knob1', 1], ['turn', 'knob2', 2], ['drift', 'knob3', 3], ['glow', 'knob4', 4]]);
  // the amount on fader3; past four ranges, row 2
  const AM = [...MOD.CONTROLS.slice(0, 5), { name: 'crowd', label: 'crowd', kind: 'range', default: 0.5, amount: true }, { name: 'tint', label: 'tint', kind: 'range', default: 0.5 }];
  const sAm = suggested(AM);
  assert.deepEqual([sAm.fader3, sAm.knob4, sAm.knob5], ['crowd', 'glow', 'tint']);
  const r2 = resolveMap({ search: '?map=', mod: { CONTROLS: AM }, report: () => {} });
  assert.deepEqual(['crowd', 'tint'].map(n => { const x = r2.list.find(y => y.name === n); return [x.control, x.fader || null, x.knob || null, x.row || null]; }), [['fader3', 3, null, null], ['knob5', null, 1, 2]]);
});

test('controls 3: a map line stands; the scene\'s other ranges close up on the knobs around it; null = nothing; the map wins over old options', () => {
  const r = run('?s=x&speedKnob=4&glowKnob=1&map=knob3.speed_knob4.-');
  assert.deepEqual(r.said, []);
  assert.deepEqual(r.layout, { ...NONE, knob1: 'turn', knob2: 'drift', knob3: 'speed', knob4: null, knob5: 'glow', fader2: 'beat', fader3: null, fader4: null, button1: 'freeze', button2: 'burst', button3: null, button4: null });
  // the old ?speedKnob=4 and ?glowKnob=1 lost: each range's place
  assert.deepEqual(['beatKnob', 'speedKnob', 'turnKnob', 'driftKnob', 'glowKnob'].map(k => r.q.get(k)), ['1', '2', '3', '4', '5']);
  assert.deepEqual(knobList(r), [{ knob: 1, name: 'turn' }, { knob: 2, name: 'drift' }, { knob: 3, name: 'speed' }]);
  // a null knob stays empty and the ranges move on to the next free one (row 2); a range on no control (the beat with
  // fader2 empty): 0, for a name the page would default (host/options.js reads 0 as no knob)
  const off = run('?map=fader2.-_knob1.-_knob2.-_knob3.-_knob4.-_knob5.-');
  assert.deepEqual(['knob6', 'knob7', 'knob8', 'knob9'].map(k => off.layout[k]), ['speed', 'turn', 'drift', 'glow']);
  assert.deepEqual(['beatKnob', 'speedKnob', 'turnKnob', 'driftKnob'].map(k => off.q.get(k)), ['0', '2', '3', '4']);
  const { knobParam } = queryReaders(off.search);
  assert.equal(knobParam('beatKnob', 1), 0); assert.equal(queryReaders('?turnKnob=x').knobParam('turnKnob', 3), 3);
  // a fader takes a range: the dive on fader4 (Hodge, the user's wish of 10 Dec), the beat moved to a knob
  const f = run('?map=fader4.drift_knob1.beat');
  assert.deepEqual([f.layout.fader4, f.layout.knob1, f.layout.fader2, f.layout.knob2], ['drift', 'beat', null, 'speed']);
  assert.equal(f.list.find(x => x.name === 'drift').fader, 4);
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

test('controls 3: what a slot does not have (fader1, the other half, knob13+, button5+) is refused with a clear message; the pad is host/gestures.js\'s (#653)', () => {
  const r = run('?map=fader1.speed_fader5.speed_button5.burst_pad.speed_knob13.speed');
  assert.deepEqual(r.layout, suggested(MOD.CONTROLS));
  assert.equal(r.said.length, 4, 'the pad line is not layoutOf\'s to refuse: createPad checks it (pad.test.mjs)');
  for (const m of r.said) assert.match(m, /is not a control of the slot \(knob1-knob12, fader2-fader4, button1-button4, pad; fader1 is the level\)/);
  assert.match(run('?map=fader3.colours').said[0], /is a choice; a fader takes a range/);
  assert.deepEqual(run('?map=knob6.colours').said, [], 'a choice on a knob');
  // set.js refuses it in the set too
  const bad = { version: 1, scenes: [{ page: 'scene.html', query: { s: '29-neon-tunnel' }, map: { fader1: 'speed', knob3: 'x y', knob2: null, knob12: 'turn', fader4: 'speed' } }, { page: '13-flow-lab.html', map: { knob2: 'curl' } }] };
  const errs = SetLib.validate(bad);
  assert.equal(errs.length, 3, errs.join(' | '));
  assert.match(errs[0], /scenes\[0\]\.map\.fader1: a map names knob1-knob12, fader2-fader4, button1-button4 and pad \(fader1 is the slot's level\)/);
  assert.match(errs[1], /map\.knob3: a control's name/);
  assert.match(errs[2], /scenes\[1\]\.map: only a scene on the scene host/);
});

test('controls 1: slot B\'s half: the page in slot.html?slot=B has columns 5-8 and faders 6-8; alone or in slot A, as written', () => {
  const r = run('?beatKnob=5&map=knob3.speed', 'B');
  assert.deepEqual(knobList(r), [{ knob: 5, name: 'turn' }, { knob: 6, name: 'drift' }, { knob: 7, name: 'speed' }, { knob: 8, name: 'glow' }]);
  assert.deepEqual(r.list.filter(x => x.knob).map(x => x.control), ['knob3', 'knob1', 'knob2', 'knob4'], 'the monitor names them per slot');
  assert.equal(r.list.find(x => x.name === 'beat').fader, 6);
  assert.deepEqual(knobList(run('?map=knob3.speed', 'A')), [{ knob: 1, name: 'turn' }, { knob: 2, name: 'drift' }, { knob: 3, name: 'speed' }, { knob: 4, name: 'glow' }]);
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
  assert.equal(layoutOf(ok, [], () => {}).knob3, 'drift');
});

test('controls 3, the monitor\'s message: window.__controls at most every 250 ms, the values the host holds, the rows', () => {
  const win = {}, r = run('?map=knob4.-', 'B');
  const clock = { fader: n => (n === 6 ? 0.25 : null) };
  const values = createValues({ resolved: r, mod: MOD, clock, Clock: { beatGain: k => k }, slot: 'B' });
  const pub = createPublisher({ win, resolved: r, name: '29-x', slot: 'B', values });
  assert.equal(win.__controls.seq, 0, 'one at the start, before a frame');
  assert.deepEqual(win.__controls.controls.map(c => [c.control, c.knob, c.row, c.fader, c.name, c.value]),
    [['fader2', null, null, 6, 'beat', 0.25], ['knob1', 5, 1, null, 'speed', null], ['knob2', 6, 1, null, 'turn', null], ['knob3', 7, 1, null, 'drift', null], ['knob5', 5, 2, null, 'glow', null]]);
  assert.equal(values.message({ type: 'step', slot: 'B', control: 'knob1', steps: 13, delta: 0.2 }), true);
  let sent = 0;
  for (let t = 1000; t < 3000; t += 1000 / 60) { const before = win.__controls; pub.tick(t, { beatGain: 1.5, speed: 0.25 }, clock); if (win.__controls !== before) sent++; }
  assert.ok(sent >= 7 && sent <= 8, `2 s of frames at 60 fps: ${sent} messages (at most one per ${PUBLISH_MS} ms)`);
  // the beat: its fader's position; speed: turned from its default 0.5 by +0.2; the rest untouched
  assert.deepEqual(win.__controls.controls.map(c => c.value), [0.25, 0.7, null, null, null]);
  assert.equal(win.__controls.slot, 'B'); assert.equal(win.__controls.scene, '29-x');
  // the monitor's rows, and where it finds the message (the slot's scene frame, as it finds the canvas)
  assert.deepEqual(MonitorLib.controlRows(win.__controls).map(x => [x.control, x.name, x.pct]), [['fader2', 'beat', 25], ['knob1', 'speed', 70], ['knob2', 'turn', null], ['knob3', 'drift', null], ['knob5', 'glow', null]]);
  assert.deepEqual(MonitorLib.controlRows(null), []);
  assert.deepEqual(MonitorLib.controlRows({ controls: [{ control: 'knob2', name: 'xé', value: NaN }] }), [{ control: 'knob2', name: 'x', label: '', pct: null, text: null }], 'plain ASCII, no value: no bar');
  assert.deepEqual(MonitorLib.controlRows({ controls: [{ control: 'knob6', name: 'colours', value: 'warm' }] }).map(x => [x.pct, x.text]), [[null, 'warm']], 'a choice shows its value');
  assert.deepEqual(MonitorLib.controlRows({ controls: [{ control: 'knob6', name: 'zoom', kind: 'choice', value: 2 }, { control: 'knob7', name: 'zoom2', kind: 'choice', value: null }] }).map(x => [x.pct, x.text]), [[null, '2'], [null, null]], 'a numeric choice shows its value, not a bar (review #502)');
  const mon = fs.readFileSync(new URL('../../../experiments/stage-monitor.html', import.meta.url), 'utf8');
  assert.match(mon, /className = 'note'; row\.textContent = M\.NOT_HOSTED/, 'the notice is not a name cell (110 px, clipped)');
  assert.match(mon, /\.ctl \.note \{[^}]*white-space: normal/, 'the notice wraps (review #502)');
  const layer = { contentWindow: { __slot: { frame: { contentWindow: win } } } };
  assert.equal(MonitorLib.sceneControls(layer), win.__controls);
  assert.equal(MonitorLib.sceneControls({ contentWindow: { __slot: { frame: { contentWindow: {} } } } }), null);
  assert.equal(MonitorLib.sceneControls(null), null);
});

// the brief's limit ("more than one file of about 200 lines to host/: stop and say so"): stage 3 went past it, with
// host/values.js beside host/map.js; said in its pull request. These numbers keep it from growing unnoticed
test('controls 1-3: the wiring is small: host/ grows by map.js and values.js (stage 3, over the brief\'s one file: said in the PR), scene-host.js and the monitor read it as stated', () => {
  const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
  const lines = read('host/map.js').split('\n').length, vlines = read('host/values.js').split('\n').length;
  assert.ok(lines <= 233, `host/map.js: ${lines} lines`);   // 230, and #575's switch route (3 lines)
  assert.ok(vlines <= 100, `host/values.js: ${vlines} lines`);
  const host = read('scene-host.js');
  assert.match(host, /readOptions\(mapped\.search,/, 'the page reads the resolved options');
  assert.match(host, /pub\.tick\(t, c, clock\)/, 'the message is ticked from the frame\'s controls, not a timer');
  const mon = read('stage-monitor.html');
  assert.match(mon, /controlsOf\(p, s \? M\.sceneControls\(s\.layers\[L\]\) : null\)/, 'read in the labels\' pass (4 a second), not per frame');
  assert.match(mon, /if \(seq === p\.ctlSeq\) return;/, 'redrawn only on a new message');
  for (const f of ['host/map.js', 'host/values.js', 'set.js', 'slot.js', 'stage-monitor.js', 'stage-monitor.html']) assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(read(f)), `${f} is plain ASCII`);
});

test('controls: Flow Lab (stage 6) declares CONTROLS; its three entries have no map (#579: the layout is the scene\'s) and no *Knob params', async () => {
  const flow = SET.scenes.filter(s => s.page === 'scene.html' && s.query.s === '13-flow-lab');
  assert.equal(flow.length, 3, 'the three Flow Lab entries');
  for (const e of flow) {
    assert.ok(Array.isArray(MODS['13-flow-lab'].CONTROLS), `${e.name}: CONTROLS`);
    assert.equal(e.map, undefined, `${e.name}: no map`);
    assert.ok(!Object.keys(e.query).some(k => k !== 'beatKnob' && /Knob$/.test(k)), `${e.name}: no *Knob params`);
    assert.equal(new URLSearchParams(searchOf(SetLib.buildUrl(SET, e))).get('map'), '', `${e.name}: opened with ?map=, the scene's own layout`);
  }
});
