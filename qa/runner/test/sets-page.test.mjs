// The sets page's logic (experiments/sets-page.mjs, docs/CELLULAR_VIZ_BRIEF_SETS.md stage 4): cards, the preview's
// address, the set being built, the server calls with "use it now" saving first, the refusals in words, the pin
// command, the kept-seen line, one preview frame at a time; and the shape of sets.html and its two links.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from '../../../experiments/sets-page.mjs';
import { checkSet, resolveSet } from '../../../experiments/sets.mjs';
import { CAT } from './fixtures/catalogue.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SHOW = JSON.parse(read('experiments/set.json'));
const DAY = new Date(2026, 11, 15);

test('cards: one per catalogue scene; a missing still or line is null (a plain card); a fixed page\'s listed values', () => {
  const cs = P.cards(CAT);
  assert.equal(cs.length, CAT.scenes.length);
  const own = P.cards({ scenes: [{ id: '40-x', layout: 'host', page: 'scene.html', query: { s: '40-x' }, title: 'X', line: null, still: '', seen: false }] })[0];
  assert.deepEqual([own.still, own.line, own.seen, own.title], [null, null, false, 'X']);
  assert.deepEqual(P.cards({ scenes: [{ id: '41-y', page: 'scene.html' }] })[0].title, '41-y', 'no title: the id');
  const flow = cs.find(c => c.id === '13-flow-lab');
  // Flow Lab on the host: its recipe is picked as a fixed page's (since its stage 6 also a declared choice, which is why
  // the option is offered on a scene with controls; Hodge's variant, not a control, is not)
  assert.deepEqual(flow.choices, [{ name: 'recipe', values: ['vortex', 'kh', 'ink', 'plume', 'rocks', 'curl'] }]);
  assert.deepEqual(cs.find(c => c.id === '24-paint-pour').choices, [], 'single listed values are not a choice');
  assert.deepEqual(cs.find(c => c.layout === 'host').choices, [], 'a hosted scene\'s typed options are not edited here');
  assert.deepEqual(cs.find(c => c.id === '16-hodge-kaleidoscope').choices, [], 'Hodge\'s variant: an option, not a control');
});

test('filterCards: every word of the search in title, line or id; "not seen"', () => {
  const cs = P.cards(CAT);
  assert.deepEqual(P.filterCards(cs, { q: 'crab' }).map(c => c.id), ['32-crab-walk']);
  assert.deepEqual(P.filterCards(cs, { q: 'CRAB walk' }).map(c => c.id), ['32-crab-walk']);
  assert.equal(P.filterCards(cs, { q: 'crab zebra' }).length, 0);
  assert.equal(P.filterCards(cs, {}).length, cs.length);
  const ns = P.filterCards(cs, { notSeen: true });
  assert.ok(ns.length > 0 && ns.every(c => !c.seen));
  assert.equal(ns.length, CAT.scenes.filter(s => s.seen !== true).length);
});

test('previewUrl: every catalogue scene on the metronome, muted, no audio input, no relay, the clean stage', () => {
  assert.deepEqual({ ...P.PREVIEW_RIG }, { clock: 'metronome', audio: 'clock', relay: '0', muted: '1', capture: '1' }, 'the rig, exactly');
  for (const c of P.cards(CAT)) {
    const u = P.previewUrl(c), [page, q] = u.split('?'), p = new URLSearchParams(q);
    assert.equal(page, c.page, c.id);
    for (const [k, v] of Object.entries(P.PREVIEW_RIG)) assert.equal(p.get(k), v, `${c.id}: ${k}`);
    for (const k of ['in', 'map', 'device']) assert.equal(p.has(k), false, `${c.id}: no ${k}`);
    for (const [k, v] of Object.entries(c.query)) if (!(k in P.PREVIEW_RIG)) assert.equal(p.get(k), String(v), `${c.id}: its own ${k}`);
  }
  const flow = P.cards(CAT).find(c => c.id === '13-flow-lab');
  const p = new URLSearchParams(P.previewUrl(flow, { recipe: 'ink', clock: 'shared', relay: '1', in: 'BlackHole' }).split('?')[1]);
  assert.deepEqual([p.get('recipe'), p.get('clock'), p.get('relay'), p.has('in')], ['ink', 'metronome', '0', false], 'an entry\'s options never undo the rig');
});

test('the model: add (twice), remove, move, dirty; the loaded entry objects are kept as they are', () => {
  const m = P.createModel(CAT);
  const map = { knob3: 'spin', fader4: 'dive', knob1: null };
  const file = { name: 'home', scenes: [{ s: '32-crab-walk' }, { s: '16-hodge-kaleidoscope', map }, { s: '13-flow-lab', options: { preset: 'ink' } }] };
  m.load(file);
  assert.deepEqual([m.name, m.from, m.dirty, m.readOnly], ['home', 'home', false, false]);
  assert.equal(m.entries[1].entry.map, map, 'the same object: the map is never rewritten');
  assert.ok(m.add('32-crab-walk') && m.add('32-crab-walk'), 'the same scene twice');
  assert.equal(m.add('99-nothing'), false, 'only catalogue scenes');
  assert.equal(m.entries.length, 5); assert.equal(m.dirty, true);
  assert.ok(m.remove(4) && m.remove(3)); assert.equal(m.dirty, false, 'back to the loaded list: not dirty');
  assert.equal(m.move(0, -1), false); assert.equal(m.move(2, 3), false); assert.equal(m.move(1, 1), false);
  assert.ok(m.move(1, 0)); assert.equal(m.dirty, true);
  assert.deepEqual(m.entries.map(e => e.entry.s), ['16-hodge-kaleidoscope', '32-crab-walk', '13-flow-lab']);
  assert.equal(m.text(), JSON.stringify({ name: 'home', scenes: [file.scenes[1], file.scenes[0], file.scenes[2]] }));
  assert.ok(m.text().includes('{"knob3":"spin","fader4":"dive","knob1":null}'), 'the map\'s keys in their order, null kept');
  assert.ok(m.move(0, 1)); assert.equal(m.dirty, false);
  m.name = 'friday'; assert.equal(m.dirty, true, 'a new name is a change'); m.name = 'home';
  const keys = m.entries.map(e => e.key); assert.equal(new Set(keys).size, keys.length, 'every row its own key');
});

test('setOption: a fixed page\'s listed value only, on that entry only; null back to the default', () => {
  const m = P.createModel(CAT);
  const hodge = { s: '16-hodge-kaleidoscope', map: { fader4: 'dive' } };
  m.load({ name: 'home', scenes: [{ s: '13-flow-lab', options: { recipe: 'ink' } }, hodge] });
  assert.equal(m.setOption(0, 'recipe', 'nope'), false);
  assert.equal(m.setOption(0, 'other', 'ink'), false);
  assert.equal(m.setOption(1, 'variant', 'k3'), false, 'a scene with declared controls: nothing to pick');
  assert.ok(m.setOption(0, 'recipe', 'vortex'));
  assert.deepEqual(m.entries[0].entry, { s: '13-flow-lab', options: { recipe: 'vortex' } });
  assert.equal(m.entries[1].entry, hodge, 'the other entry untouched');
  assert.ok(m.setOption(0, 'recipe', null));
  assert.deepEqual(m.entries[0].entry, { s: '13-flow-lab' });
  // an entry saved with the old name (Flow Lab's preset, before stage 5): a pick writes the new name, the old one goes
  m.load({ name: 'home', scenes: [{ s: '13-flow-lab', options: { preset: 'ink' } }] });
  assert.ok(m.setOption(0, 'recipe', 'kh'));
  assert.deepEqual(m.entries[0].entry, { s: '13-flow-lab', options: { recipe: 'kh' } });
});

test('read-only (a pin): nothing changes and nothing is dirty', () => {
  const m = P.createModel(CAT);
  m.load({ name: 'home', scenes: [{ s: '32-crab-walk' }, { s: '13-flow-lab' }] }, { readOnly: true });
  assert.equal(m.readOnly, true);
  assert.deepEqual([m.add('32-crab-walk'), m.remove(0), m.move(0, 1), m.setOption(1, 'recipe', 'ink'), m.clear(), m.setMap(0, { knob1: 'x' })], [false, false, false, false, false, false]);
  assert.equal(m.entries.length, 2); assert.equal(m.dirty, false);
});

test('setMap (stage 5): one entry only, a new object; the others as loaded; undefined takes the map away', () => {
  const m = P.createModel(CAT);
  const hodge = { s: '16-hodge-kaleidoscope', map: { fader4: 'dive' } }, crab = { s: '32-crab-walk' };
  m.load({ name: 'home', scenes: [hodge, crab, { s: '32-crab-walk' }] }, { as: 'home' });
  assert.ok(m.setMap(1, { knob12: 'crowd' }));
  assert.deepEqual(m.entries[1].entry, { s: '32-crab-walk', map: { knob12: 'crowd' } });
  assert.equal(crab.map, undefined, 'the loaded object is not changed');
  assert.deepEqual(m.entries[2].entry, { s: '32-crab-walk' }, 'the same scene again keeps its own (no) map');
  assert.equal(m.entries[0].entry, hodge, 'untouched: the very object loaded');
  assert.equal(m.dirty, true);
  assert.ok(m.setMap(0, undefined));
  assert.deepEqual(m.entries[0].entry, { s: '16-hodge-kaleidoscope' }, 'back: no map key');
  assert.equal(m.setMap(9, {}), false, 'no such entry');
  assert.ok(P.cards(CAT).find(c => c.id === '16-hodge-kaleidoscope').controls.length > 0, 'a card carries its controls');
  assert.ok(P.cards(CAT).find(c => c.id === '13-flow-lab').controls.length > 0, 'Flow Lab too, since its stage 6');
  assert.equal(P.cards(CAT).find(c => c.id === '35-strawberry-cake').controls, null, 'a scene with none declared: null');
});

test('clear: every entry out at once, marked unsaved; a small set from the show set, then Save as', () => {
  const m = P.createModel(CAT);
  m.loadShow(SHOW);
  assert.ok(m.clear());
  assert.deepEqual([m.entries.length, m.dirty, m.from], [0, true, 'show']);
  assert.equal(m.clear(), false, 'nothing left to clear');
  assert.ok(m.add('32-crab-walk'));
  assert.deepEqual(m.file('kids'), { name: 'kids', scenes: [{ s: '32-crab-walk' }] });
});

test('the show set as a start: every line becomes an entry, saved under a new name it passes the checks and gives the same addresses', () => {
  const m = P.createModel(CAT);
  m.loadShow(SHOW);
  assert.deepEqual([m.from, m.readOnly, m.dirty, m.entries.length], ['show', false, false, SHOW.scenes.length]);
  const file = m.file('home');
  assert.deepEqual(checkSet(file, CAT, { name: 'home' }), []);
  const back = resolveSet(file, { catalogue: CAT, show: SHOW });
  back.scenes.forEach((sc, i) => {
    const line = SHOW.scenes[i];
    assert.equal(sc.page, line.page, line.name);
    assert.deepEqual(sc.query, line.query, `${line.name}: the same query`);
    assert.deepEqual(sc.map, line.map, `${line.name}: the same map`);
  });
});

const fakeFetch = (answers) => {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push([init.method || 'GET', url, init.body]);
    const a = answers.shift();
    if (a instanceof Error) throw a;
    return { ok: a.status < 400, status: a.status, json: async () => a.body };
  };
  return { f, calls };
};

test('saveSet: the name is checked first; the server\'s refusal lists every reason; a save clears the mark', async () => {
  const m = P.createModel(CAT);
  m.load({ name: 'home', scenes: [{ s: '32-crab-walk' }] }); m.add('13-flow-lab');
  let x = fakeFetch([]);
  let r = await P.saveSet(m, 'Home', { fetch: x.f });
  assert.equal(r.ok, false); assert.equal(x.calls.length, 0, 'a bad name is not sent'); assert.match(r.lines[0], /letters|lowercase|name/);
  r = await P.saveSet(m, 'show', { fetch: x.f });
  assert.equal(x.calls.length, 0); assert.match(r.lines[0], /reserved/);
  x = fakeFetch([{ status: 400, body: { error: 'set', problems: ['scene 1: no such scene', 'scene 2: map fader9'] } }]);
  r = await P.saveSet(m, 'home', { fetch: x.f });
  assert.deepEqual(r.lines, ['refused (400): the set has problems', '- scene 1: no such scene', '- scene 2: map fader9']);
  assert.equal(m.dirty, true, 'still unsaved');
  assert.deepEqual(x.calls[0].slice(0, 2), ['PUT', '/api/sets/home']);
  assert.deepEqual(JSON.parse(x.calls[0][2]), { name: 'home', scenes: [{ s: '32-crab-walk' }, { s: '13-flow-lab' }] });
  x = fakeFetch([{ status: 200, body: { ok: true, name: 'kids', scenes: 2 } }]);
  r = await P.saveSet(m, 'kids', { fetch: x.f });
  assert.equal(r.ok, true); assert.equal(JSON.parse(x.calls[0][2]).name, 'kids', 'save as: the file carries its new name');
  assert.deepEqual([m.from, m.name, m.dirty], ['kids', 'kids', false]);
  x = fakeFetch([new Error('connection refused')]);
  m.add('32-crab-walk');
  r = await P.saveSet(m, 'kids', { fetch: x.f });
  assert.equal(r.ok, false); assert.match(r.lines[0], /no answer from the page server: connection refused/);
});

test('useSet: unsaved changes are saved first; a refused save uses nothing; a clean set is only used', async () => {
  const m = P.createModel(CAT);
  m.load({ name: 'home', scenes: [{ s: '32-crab-walk' }] }); m.add('13-flow-lab');
  let x = fakeFetch([{ status: 400, body: { error: 'set', problems: ['too many'] } }]);
  let r = await P.useSet(m, { fetch: x.f });
  assert.equal(r.ok, false); assert.deepEqual(x.calls.map(c => c[0]), ['PUT'], 'no POST after a refused save');
  assert.equal(r.lines[0], 'not used: the save was refused');
  x = fakeFetch([{ status: 200, body: { ok: true, name: 'home', scenes: 2 } }, { status: 200, body: { ok: true, inUse: 'home' } }]);
  r = await P.useSet(m, { fetch: x.f });
  assert.equal(r.ok, true); assert.deepEqual(x.calls.map(c => c.slice(0, 2)), [['PUT', '/api/sets/home'], ['POST', '/api/sets/home/use']]);
  assert.equal(m.dirty, false);
  x = fakeFetch([{ status: 200, body: { ok: true, inUse: 'home' } }]);
  r = await P.useSet(m, { fetch: x.f });
  assert.deepEqual(x.calls.map(c => c[0]), ['POST'], 'clean: only used');
  x = fakeFetch([{ status: 503, body: { error: 'no relay: the slots hear "use it now" through it' } }]);
  r = await P.useSet(m, { fetch: x.f });
  assert.deepEqual(r.lines, ['refused (503): no relay: the slots hear "use it now" through it']);
  const show = P.createModel(CAT); show.loadShow(SHOW);
  x = fakeFetch([{ status: 200, body: { ok: true, inUse: 'show' } }]);
  r = await P.useSet(show, { fetch: x.f });
  assert.deepEqual(x.calls.map(c => c.slice(0, 2)), [['POST', '/api/sets/show/use']], 'the show set is used as it is');
  show.add('32-crab-walk'); x = fakeFetch([]);
  r = await P.useSet(show, { fetch: x.f });
  assert.equal(x.calls.length, 0); assert.equal(r.ok, false); assert.match(r.lines.join(' '), /reserved/, 'a changed show set needs a new name first');
  const fresh = P.createModel(CAT); x = fakeFetch([]);
  r = await P.useSet(fresh, { fetch: x.f });
  assert.equal(x.calls.length, 0); assert.match(r.lines[0], /no name/);
});

test('refusalLines: the status and the reason as the server gave them', () => {
  assert.deepEqual(P.refusalLines(403, { error: 'this server serves the pin party-dec: a pin never changes' }), ['refused (403): this server serves the pin party-dec: a pin never changes']);
  assert.deepEqual(P.refusalLines(413, { error: 'a set is at most 65536 bytes' }), ['refused (413): a set is at most 65536 bytes']);
  assert.deepEqual(P.refusalLines(500, null), ['refused (500)']);
});

test('pinCommand and keptSeenText: text to copy; the page runs nothing', () => {
  assert.equal(P.pinCommand('home', DAY), 'sh tools/pin-set.sh home home-dec15');
  assert.equal(P.pinCommand('show', DAY), 'sh tools/pin-set.sh show show-dec15', 'pin-set.sh takes the show set by name');
  assert.equal(P.pinCommand('', DAY), 'sh tools/pin-set.sh <set> <pin-name>');
  assert.equal(P.pinCommand('Bad Name', DAY), 'sh tools/pin-set.sh <set> <pin-name>');
  const card = P.cards(CAT).find(c => !c.seen);
  const t = P.keptSeenText(card, DAY), line = JSON.parse(t.split('\n')[0]);
  assert.deepEqual(line, { name: card.title, page: card.page, query: card.query }, 'set.json\'s form');
  assert.match(t, /Promote .* to the show set: looked at and kept on 15 Dec/);
});

// a DOM just big enough for createPreview: frames with a #c canvas whose WebGL context can be lost
function fakeDom() {
  const lost = [];
  const frame = () => {
    const f = { src: '', attrs: {}, parent: null, setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.parent.kids.splice(this.parent.kids.indexOf(this), 1); this.parent = null; } };
    const gl = { getExtension: n => (n === 'WEBGL_lose_context' ? { loseContext: () => lost.push(f.src) } : null) };
    f.contentWindow = { document: { getElementById: id => (id === 'c' ? { getContext: t => (t === 'webgl2' ? gl : null) } : null) } };
    return f;
  };
  const host = { kids: [], appendChild(f) { f.parent = this; this.kids.push(f); } };
  return { host, doc: { createElement: () => frame() }, lost };
}

test('createPreview: one frame at a time over 40 shows; the old context is lost, the frame blanked and removed first', () => {
  const { host, doc, lost } = fakeDom();
  const pv = P.createPreview(host, doc);
  const cs = P.cards(CAT);
  let prev = null;
  for (let i = 0; i < 40; i++) {
    const f = pv.show(P.previewUrl(cs[i % cs.length]));
    assert.equal(host.kids.length, 1, `click ${i + 1}: one frame`);
    if (prev) { assert.equal(prev.src, 'about:blank'); assert.equal(prev.parent, null); }
    assert.equal(f.attrs.allow, "microphone 'none'; camera 'none'");
    prev = f;
  }
  assert.equal(lost.length, 39, 'every old frame\'s context lost on purpose');
  assert.equal(pv.shown, 40);
  pv.stop();
  assert.deepEqual([host.kids.length, pv.url, lost.length], [0, null, 40]);
});

test('sets.html: ASCII only, the logic from sets-page.mjs, never posts on a channel; the conductor and the monitor link to it', () => {
  const html = read('experiments/sets.html');
  assert.ok(!/[^\x00-\x7f]/.test(html), 'plain ASCII (#205)');
  assert.match(html, /import \* as P from '\.\/sets-page\.mjs'/);
  assert.ok(!/\.postMessage\(/.test(html), 'the page only listens on the show\'s channel');
  assert.ok(!/\b(alert|confirm|prompt)\(/.test(html), 'no browser dialogs (they block)');
  assert.ok(!/localStorage|sessionStorage/.test(html), 'the page stores no values');
  assert.match(html, /P\.pinCommand\(m && m\.from \? m\.from : ''\)/, 'the pin line names the show set too (#538 review)');
  assert.match(html, /readOnly: st\.pinned \|\| !st\.server/, 'no page server: the set is read-only, as the page says (#538 review)');
  assert.ok(!/loading\s*=\s*'lazy'/.test(html), 'stills load at once, so "loaded" can prove them (#538 review)');
  assert.match(html, /<button id="clear"/, 'a Clear button (#538 review)');
  assert.match(html, /import \* as MAP from '\.\/sets-map\.mjs'/, 'stage 5: the mapping from sets-map.mjs (map.js layoutOf, sets.mjs checkMap)');
  for (const id of ['entry', 'pic', 'ctls', 'entryBack', 'slotA', 'slotB', 'mapWarn']) assert.match(html, new RegExp(`id="${id}"`), `#${id}`);
  assert.match(html, /fixed layout, cannot be remapped/);
  assert.ok(!/\b(layoutOf|checkMap|takes)\(/.test(html), 'no rule of map.js written again on the page');
  for (const f of ['experiments/sets-page.mjs', 'experiments/sets-map.mjs']) assert.ok(!/[^\x00-\x7f]/.test(read(f)), `${f}: ASCII`);
  for (const f of ['experiments/sets-page.mjs', 'experiments/sets-map.mjs']) assert.ok(!/\.postMessage\(|new WebSocket|localStorage|fetch\(/.test(read(f).replace(/^\s*\/\/.*$/gm, '').replace(/f = globalThis\.fetch|await f\(/g, '')), `${f}: sends and stores nothing`);
  for (const f of ['experiments/clock-conductor.html', 'experiments/stage-monitor.html'])
    assert.match(read(f), /<a id="setsLink"[^>]* href="sets\.html" target="_blank" rel="noopener"/, `${f}: the Sets link`);
});

// review #567: a named entry saved with Flow Lab's old option name (preset, before its stage 5) shows its recipe in the
// row's dropdown, not "default", and no stray preset= tag beside it
test('choiceValue / otherOptions: an old option name shows as the choice it became; the rest are the tag', () => {
  const flow = P.cards(CAT).find(c => c.id === '13-flow-lab');
  assert.deepEqual(flow.oldOptions, { preset: 'recipe' });
  assert.equal(P.choiceValue(flow, { preset: 'ink' }, 'recipe'), 'ink', 'the old name');
  assert.equal(P.choiceValue(flow, { recipe: 'kh' }, 'recipe'), 'kh', 'the new name');
  assert.equal(P.choiceValue(flow, {}, 'recipe'), undefined, 'none: the default');
  assert.equal(P.choiceValue(flow, undefined, 'recipe'), undefined);
  assert.deepEqual(P.otherOptions(flow, { preset: 'ink', srcGain: '2' }), [['srcGain', '2']], 'preset is the dropdown, not a tag');
  const riemann = P.cards(CAT).find(c => c.id === '11-riemann-show');
  assert.deepEqual(P.otherOptions(riemann, { scene: 'ribbon' }), [['scene', 'ribbon']], 'a single listed value stays a tag');
  // sets.html draws the row from these two
  const html = read('experiments/sets.html');
  assert.match(html, /P\.choiceValue\(e\.card, e\.entry\.options, c\.name\)/); assert.match(html, /P\.otherOptions\(e\.card, e\.entry\.options\)/);
});
