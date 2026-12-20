// The press table and the display (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 6): experiments/set-guide.mjs, and the
// conductor's scene name on the controller's display (conductor.mjs sceneShow). The presses are checked by playing
// them: through slot.js's own step and start, with the buttons read from midi-controller.js's map, never a copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as G from '../../../experiments/set-guide.mjs';
import * as C from '../../../experiments/conductor.mjs';
import { resolveSet } from '../../../experiments/sets.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CAT = JSON.parse(fs.readFileSync(path.join(ROOT, 'experiments/scenes.json'), 'utf8'));
const SlotLib = require('../../../experiments/slot.js');
const M = require('../../../experiments/midi-controller.js');
// upper button b is CC 36 + b (upper 3 / 4 = CC 39 / 40: midi-controller.js's header)
const ccOf = b => 36 + b;
const titles = n => Array.from({ length: n }, (_, k) => `home ${k + 1}`);

test('set guide: the slots and buttons are the controller\'s and slot.js\'s', () => {
  for (const slot of ['A', 'B']) {
    assert.deepEqual(M.MAP.SLOT_CCS[ccOf(G.SLOTS[slot].back)], [slot, -1], `${slot} back`);
    assert.deepEqual(M.MAP.SLOT_CCS[ccOf(G.SLOTS[slot].forward)], [slot, 1], `${slot} forward`);
    for (let n = 1; n <= 9; n++) assert.equal(G.startOf(slot, n), SlotLib.startIndex(slot, '', n), `${slot} starts, a set of ${n}`);
  }
  assert.deepEqual(C.slotLayout(M.MAP.SLOT_CCS), { A: { buttons: [3, 4], knobs: [1, 4] }, B: { buttons: [7, 8], knobs: [5, 8] } });
});

test('set guide: presses take the shorter way round, forward on a tie', () => {
  assert.deepEqual(G.presses(5, 0, 0), { dir: 0, n: 0 });
  assert.deepEqual(G.presses(5, 0, 2), { dir: 1, n: 2 });
  assert.deepEqual(G.presses(5, 0, 3), { dir: -1, n: 2 }, 'back over the start');
  assert.deepEqual(G.presses(4, 0, 2), { dir: 1, n: 2 }, 'a tie: forward');
  assert.deepEqual(G.presses(3, 0, 2), { dir: -1, n: 1 });
  assert.deepEqual(G.presses(1, 0, 0), { dir: 0, n: 0 });
  assert.deepEqual(G.presses(0, 0, 0), { dir: 0, n: 0 });
  assert.equal(G.pressText({ button: 4, n: 2 }), 'press 4 x2');
  assert.equal(G.pressText({ button: 7, n: 1 }), 'press 7');
  assert.equal(G.pressText(null), 'no press');
});

test('set guide: playing the steps on slot.js lands every scene, in order, on the slot the guide says', () => {
  for (let n = 1; n <= 12; n++) {
    const at = { A: SlotLib.startIndex('A', '', n), B: SlotLib.startIndex('B', '', n) };
    const steps = G.guide(titles(n));
    assert.equal(steps.length, n);
    steps.forEach((s, k) => {
      if (s.press) {
        const [slot, dir] = M.MAP.SLOT_CCS[ccOf(s.press.button)];
        assert.equal(slot, s.slot, 'the button is the slot\'s');
        for (let i = 0; i < s.press.n; i++) at[slot] = SlotLib.step(at[slot], dir, n);
      }
      assert.equal(at[s.slot], k, `a set of ${n}, step ${k + 1}: slot ${s.slot} is on scene ${k + 1}`);
      assert.equal(s.slot, k % 2 ? 'B' : 'A');
      assert.equal(s.up, s.slot === 'A' ? 1 : 5);
      assert.equal(s.down, k === 0 ? null : s.slot === 'A' ? 5 : 1);
      if (s.press) assert.ok(s.press.n <= Math.floor(n / 2), 'never the long way round');
    });
  }
});

test('set guide: a set of five, step by step in words; one, two, three, and the same scene twice', () => {
  const s = G.guide(titles(5));
  assert.deepEqual(s.map(x => x.press), [null, null, { button: 4, n: 2 }, { button: 8, n: 2 }, { button: 4, n: 2 }]);
  assert.equal(G.stepText(s[0], 5), 'Slot A is on "home 1" (A 1/5): bring fader 1 up.');
  assert.equal(G.stepText(s[1], 5), 'Slot B already waits on "home 2" (B 2/5); then fader 5 up, fader 1 down.');
  assert.equal(G.stepText(s[2], 5), 'Press 4 x2 (slot A) until the display says A 3/5, "home 3"; then fader 1 up, fader 5 down.');
  assert.deepEqual(G.guide(['home']).map(x => [x.slot, x.press, x.down]), [['A', null, null]]);
  assert.deepEqual(G.guide(['home', 'kids']).map(x => [x.slot, x.press]), [['A', null], ['B', null]]);
  assert.deepEqual(G.guide(titles(3))[2].press, { button: 3, n: 1 }, 'three: A goes back one to the 3rd');
  const twice = G.guide(['friday', 'kids', 'friday']);
  assert.deepEqual(twice.map(x => [x.scene, x.title]), [[1, 'friday'], [2, 'kids'], [3, 'friday']], 'by place, not by name');
});

test('set guide: the jump table, from each slot\'s start', () => {
  const t = G.table(titles(5));
  assert.deepEqual(t.map(r => [r.scene, G.pressText(r.A), G.pressText(r.B)]), [
    [1, 'no press', 'press 7'], [2, 'press 4', 'no press'], [3, 'press 4 x2', 'press 8'], [4, 'press 3 x2', 'press 8 x2'], [5, 'press 3', 'press 7 x2']]);
  assert.deepEqual(G.table(['home']).map(r => [r.A, r.B]), [[null, null]], 'one scene: both slots are on it');
  assert.deepEqual(G.table([]), []);
  assert.deepEqual(G.guide([]), []);
});

test('set guide: a place as written on the device, slot A and slot B; the controls of a scene as the picture has them', () => {
  assert.equal(G.deviceName('knob1', 'A'), 'row 1 knob 1');
  assert.equal(G.deviceName('knob6', 'A'), 'row 2 knob 2');
  assert.equal(G.deviceName('knob12', 'B'), 'row 3 knob 8');
  assert.equal(G.deviceName('fader4', 'A'), 'fader 4');
  assert.equal(G.deviceName('fader4', 'B'), 'fader 8');
  assert.equal(G.deviceName('button2', 'B'), 'lower button 6', '#550 review: the scene page\'s lower row, not the step buttons');
  const neon = CAT.scenes.find(s => s.id === '16-neon-lines');
  const own = G.controlLines(neon, undefined, 'A'), moved = G.controlLines(neon, { fader4: 'thick' }, 'B');
  assert.ok(own.length && own.every(l => !l.moved));
  const thick = moved.find(l => l.place === 'fader4');
  assert.equal(thick.device, 'fader 8');
  assert.equal(thick.label, neon.controls.find(c => c.name === 'thick').label);
  assert.ok(thick.moved);
  assert.ok(!moved.some(l => l.place === 'fader1'), 'the level is the slot\'s, not the scene\'s');
  const fixed = CAT.scenes.find(s => s.layout !== 'host');
  if (fixed) assert.equal(G.controlLines(fixed, undefined, 'A'), null);
});

test('conductor: the display names the scene when a slot steps to it (sets stage 6)', () => {
  const msg = (slot, scene, at, of, steps = 0) => C.controlsFrom({ type: 'controls', v: 1, slot, scene, at, of, steps, controls: [] });
  const a1 = msg('A', 'Neon Lines', 1, 5, 0), a3 = msg('A', 'Strawberry Cake', 3, 5, 2);
  assert.deepEqual([a1.at, a1.of, a1.steps], [1, 5, 0]);
  assert.equal(C.sceneShow(undefined, a1), null, 'the first message (the conductor\'s ask on load): nothing');
  assert.deepEqual(C.sceneShow(a1, a3), ['A 3/5', 'Strawberry Cake']);
  assert.equal(C.sceneShow(a3, msg('A', 'Strawberry Cake', 3, 5, 2)), null, 'a knob turn sends the same count again: nothing');
  assert.deepEqual(C.sceneShow(msg('A', 'home', 1, 3, 0), msg('A', 'home', 3, 3, 1)), ['A 3/3', 'home'], 'the same scene twice: its other place');
  assert.deepEqual(C.sceneShow(a1, msg('A', 'A scene with a very long title', 2, 5, 1)), ['A 2/5', 'A scene with a ve'.slice(0, 16)]);
  assert.deepEqual(C.sceneShow(a1, msg('A', 'Little Bang', null, 4, 1)), ['A', 'Little Bang'], 'no place given: the slot alone');
  assert.equal(C.sceneShow(a1, msg('B', 'kids', 2, 5, 1)), null, 'another slot\'s message is not a step');
  for (const [at, of] of [[0, 5], [6, 5], [1.5, 5], ['2', 5], [1, 0], [1, null]]) assert.equal(msg('A', 'x', at, of).at, null, `${at}/${of}`);
  assert.equal(msg('A', 'x', 1, 'x').of, null);
  for (const st of [-1, 1.5, '2', null]) assert.equal(msg('A', 'x', 1, 5, st).steps, null, String(st));
  for (const l of C.sceneShow(a1, msg('A', 'b\u00e9at', 2, 5, 1))) assert.ok(/^[\x20-\x7e]{1,16}$/.test(l), l);
});

test('conductor page: a controls message that steps a slot goes to the display, after the LEDs (source)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'experiments/clock-conductor.html'), 'utf8');
  assert.match(html, /const c = C\.controlsFrom\(msg\);\s*if \(!c\) return;\s*if \(C\.stale\(slotControls\[c\.slot\], c\)\) return;/);
  assert.match(html, /const named = C\.sceneShow\(slotControls\[c\.slot\], c\);\s*slotControls\[c\.slot\] = c;\s*showControls\(\);\s*pushLeds\(\);\s*if \(named\) \{ touched = null; show\(named\);/);
});

// #550 review: the display names the scene on a step only. The slot counts its steps (steps); a knob turn, "use it now"
// and a slot window's reload change its place or its count without a step and show nothing; a step that lands on the
// same title and place (a set of one; the same scene after "use it now") still shows
test('conductor: only a step names the scene (#550 review)', () => {
  const msg = (scene, at, of, steps) => C.controlsFrom({ type: 'controls', v: 1, slot: 'A', scene, at, of, steps, controls: [] });
  assert.equal(C.sceneShow(msg('Neon Lines', 3, 18, 2), msg('Neon Lines', null, 5, 2)), null, '"use it now", then a knob turn: no step');
  assert.equal(C.sceneShow(msg('Neon Lines', 3, 18, 2), msg('Neon Lines', 1, 5, 2)), null, '"use it now" found the scene: no step');
  assert.equal(C.sceneShow(msg('Glyph Rain', 3, 18, 2), msg('Neon Lines', 1, 18, 0)), null, 'the slot window reloaded: its start scene, no step');
  assert.deepEqual(C.sceneShow(msg('Neon Lines', 1, 18, 0), msg('Little Bang Tunnel', 2, 18, 1)), ['A 2/18', 'Little Bang Tunn'], 'the first step after a reload (16 characters)');
  assert.deepEqual(C.sceneShow(msg('home', 1, 1, 4), msg('home', 1, 1, 5)), ['A 1/1', 'home'], 'a set of one: a step is a step');
  assert.deepEqual(C.sceneShow(msg('Neon Lines', 1, 18, 2), msg('Neon Lines', 1, 5, 3)), ['A 1/5', 'Neon Lines'], 'after "use it now", a step onto the same title');
  assert.equal(C.sceneShow(msg('Neon Lines', 1, 18, null), msg('Glyph Rain', 2, 18, null)), null, 'an old slot (no count): nothing');
});

// #550 review 2: the sheet says what the display will show: the name the slot sends, cut as the display cuts it
test('set guide: the step names the scene as the display shows it (16 characters, as the conductor cuts it)', () => {
  const s = G.guide(['home', 'kids', 'Little Bang Tunnel']);
  assert.match(G.stepText(s[2], 3), /until the display says A 3\/3, "Little Bang Tunn";/);
  assert.equal(G.displayName('Little Bang Tunnel'), C.sceneShow(
    C.controlsFrom({ type: 'controls', slot: 'A', scene: 'x', at: 1, of: 3, steps: 0, controls: [] }),
    C.controlsFrom({ type: 'controls', slot: 'A', scene: 'Little Bang Tunnel', at: 3, of: 3, steps: 1, controls: [] }))[1]);
});

// #550 reviews 2 and 3: the relay's copy of a slot's last message (late: true, sent to a page that joins) is never a
// step. Judged by the time the slot sent it (t, the Mac's clock, the same for every window): older than what the page
// has, it is dropped whole (the scene, its knobs and its count); newer (the page was away), it is taken as it is
test('conductor: the relay\'s late copy by its age: an older one dropped, a newer one taken, neither shown', () => {
  const msg = (scene, steps, t, late) => C.controlsFrom({ type: 'controls', v: 1, slot: 'A', scene, at: 1, of: 5, steps, t, controls: [], ...(late ? { late: true } : {}) });
  // the race: the slot window reloaded (its answer on the channel), then the relay's copy from before the reload
  const live = msg('Paint Pour', 0, 2000), old = msg('Glyph Rain', 2, 1000, true);
  assert.equal(C.stale(live, old), true, 'older than what the page has: dropped, scene and knobs too');
  assert.deepEqual(C.sceneShow(live, msg('Little Bang Tunnel', 1, 3000)), ['A 1/5', 'Little Bang Tunn'], 'the next real step shows');
  // the page was away (relay only), the slot reloaded meanwhile: the copy is newer, taken; the next step shows
  const before = msg('Glyph Rain', 2, 1000), reloaded = msg('Neon Lines', 0, 2000, true);
  assert.equal(C.stale(before, reloaded), false);
  assert.equal(C.sceneShow(before, reloaded), null, 'a late copy never shows');
  assert.deepEqual(C.sceneShow(reloaded, msg('Little Bang Tunnel', 1, 3000)), ['A 1/5', 'Little Bang Tunn'], 'the step after it shows');
  // the page was away, the slot stepped meanwhile: taken; a knob turn after it shows nothing
  const stepped = msg('Little Bang Tunnel', 1, 2000, true);
  assert.equal(C.stale(msg('Neon Lines', 0, 1000), stepped), false);
  assert.equal(C.sceneShow(stepped, msg('Little Bang Tunnel', 1, 2500)), null, 'a knob turn: the same count');
  // nothing before it, or no time (an older slot): taken
  assert.equal(C.stale(undefined, old), false);
  assert.equal(C.stale(live, msg('Glyph Rain', 2, null, true)), false);
  // #550 review 4: under the page server each message comes twice (the channel, then the relay's live copy), so a
  // fast double press may bring the 1st press's copy after the 2nd's: any older message is dropped, not only a late one
  const m2 = msg('Strawberry Cake', 2, 2010), m1copy = msg('Little Bang Tunnel', 1, 2000);
  assert.equal(C.stale(m2, m1copy), true, 'the 1st press\'s copy after the 2nd: dropped');
  assert.equal(C.sceneShow(m2, msg('Strawberry Cake', 2, 2010)), null, 'the 2nd press\'s copy: no second naming');
  assert.equal(C.stale(m2, msg('Strawberry Cake', 2, 2010)), false, 'the same time: taken (a copy of the same message)');
  assert.equal(C.stale(m2, C.controlsFrom({ type: 'controls', v: 1, slot: 'B', scene: 'kids', steps: 0, t: 1000, controls: [] })), false, 'the other slot: never');
  // the Mac's clock set back (NTP): a message more than STALE_MS older is a clock jump, taken
  const later = msg('Strawberry Cake', 2, 1e6);
  assert.equal(C.stale(later, msg('Glyph Rain', 3, 1e6 - C.STALE_MS - 1)), false, 'older by more than STALE_MS: the clock jumped, taken');
  assert.equal(C.stale(later, msg('Glyph Rain', 3, 1e6 - C.STALE_MS + 1)), true);
  assert.equal(C.STALE_MS, 10000);
  for (const t of [-1, NaN, '5', null]) assert.equal(msg('x', 0, t).t, null, String(t));
});

// #550 review 3: the sheet's names, as the slots will send them to the display (sets.html read them from here)
test('set guide: the names on the sheet are the slots\' names, for every kind of set', () => {
  const SHOW = JSON.parse(fs.readFileSync(path.join(ROOT, 'experiments/set.json'), 'utf8'));
  const byId = new Map(CAT.scenes.map(s => [s.id, s]));
  const entries = file => file.scenes.map(entry => ({ entry, card: byId.get(entry.s) || null }));
  const ctx = (from, dirty) => ({ from, dirty, show: SHOW, catalogue: CAT });
  // the show set as it is: set.json's own names, what slot.html steps through
  const showEntries = SHOW.scenes.map((x, k) => ({ entry: { s: 'x' + k }, card: null }));
  assert.deepEqual(G.slotNames(showEntries, ctx('show', false)), SHOW.scenes.map(x => x.name || x.page));
  // a named set (and the show set once changed: it is saved as one): sets.mjs resolveSet, as slot.html does for ?set=
  const home = { name: 'home', scenes: [{ s: '32-crab-walk' }, { s: '13-flow-lab', options: { preset: 'ink' } }, { s: '16-hodge-kaleidoscope', map: { fader4: 'dive' } }, { s: 'gone' }] };
  const names = G.slotNames(entries(home), ctx('home', false));
  const resolved = resolveSet({ name: 'home', scenes: home.scenes.slice(0, 3) }, { catalogue: CAT, show: SHOW }).scenes.map(x => x.name);
  assert.deepEqual(names.slice(0, 3), resolved, 'the slots\' names');
  assert.equal(names[1], 'Flow Lab ink', 'a fixed page: the show set\'s name for it');
  assert.equal(names[3], 'gone', 'a scene not in the catalogue: its id');
  assert.deepEqual(G.slotNames(showEntries.slice(0, 3), ctx('show', true)), ['x0', 'x1', 'x2'], 'the show set changed: resolved like any set');
});
