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

// #550 reviews 2-5: a slot's message the page should not take. The slot window names itself (w, on load) and numbers
// its messages (n): a copy from the same window with a lower number is older (the relay's live copy of the 1st of two
// fast presses after the 2nd), no clock. The relay's stored copy (late: true) from another window (before a reload) is
// judged by the time it was sent (t, the Mac's clock): older than what the page has, dropped whole, however old.
// Anything else is taken; a late copy is never named
test('conductor: an older message dropped by its window\'s order, a stored copy from another window by its time', () => {
  const msg = (scene, steps, w, n, t, late) => C.controlsFrom({ type: 'controls', v: 1, slot: 'A', scene, at: 1, of: 5, steps, w, n, t, controls: [], ...(late ? { late: true } : {}) });
  // a fast double press: the 1st press's relay copy after the 2nd's channel copy
  const m2 = msg('Strawberry Cake', 2, 'w1', 3, 2010), m1copy = msg('Little Bang Tunnel', 1, 'w1', 2, 2000);
  assert.equal(C.stale(m2, m1copy), true, 'the same window, a lower number: dropped');
  assert.equal(C.stale(m2, msg('Strawberry Cake', 2, 'w1', 3, 2010)), false, 'the same message again: taken');
  assert.equal(C.sceneShow(m2, msg('Strawberry Cake', 2, 'w1', 3, 2010)), null, 'and not named twice');
  // the Mac's clock set back a few seconds: the same window's next messages go on, by their numbers
  const later = msg('Strawberry Cake', 2, 'w1', 3, 20000), back = msg('Psy Pulse', 3, 'w1', 4, 15000);   // #550 review 6: real times
  assert.equal(C.stale(later, back), false, 'the clock set back 5 s: a live step still taken');
  assert.deepEqual(C.sceneShow(later, back), ['A 1/5', 'Psy Pulse'], 'and named');
  // the race: the slot window reloaded (w2, on the channel), then the relay's stored copy from w1, 30 s older
  const live = msg('Paint Pour', 0, 'w2', 1, 130000), old = msg('Glyph Rain', 2, 'w1', 7, 100000, true);
  assert.equal(C.stale(live, old), true, 'a stored copy from before the reload: dropped, however old');
  assert.deepEqual(C.sceneShow(live, msg('Little Bang Tunnel', 1, 'w2', 2, 131000)), ['A 1/5', 'Little Bang Tunn'], 'the next real step shows');
  // the page was away (relay only): the stored copy is the newer news, taken, not named; the next step is
  const before = msg('Glyph Rain', 2, 'w1', 7, 100000), reloaded = msg('Neon Lines', 5, 'w2', 6, 130000, true);
  assert.equal(C.stale(before, reloaded), false);
  assert.equal(C.sceneShow(before, reloaded), null, 'a stored copy is never named');
  assert.deepEqual(C.sceneShow(reloaded, msg('Little Bang Tunnel', 6, 'w2', 7, 131000)), ['A 1/5', 'Little Bang Tunn']);
  const stepped = msg('Little Bang Tunnel', 3, 'w1', 8, 120000, true);   // a step while away: a higher count, still not named
  assert.equal(C.stale(before, stepped), false, 'the same window, a higher number: taken');
  assert.equal(C.sceneShow(before, stepped), null, 'a stored copy is never named, even a step');
  assert.equal(C.sceneShow(stepped, msg('Little Bang Tunnel', 3, 'w1', 9, 121000)), null, 'a knob turn after it: nothing');
  // #550 review 6: steps are counted per window. A reload: the old window's delayed live copy, sent before what the page
  // has, is dropped; the new window's first message is no step; its next step is named
  const w1 = msg('Glyph Rain', 2, 'w1', 9, 100000), w2 = msg('Neon Lines', 0, 'w2', 1, 101000);
  assert.equal(C.sceneShow(w1, w2), null, 'another window\'s first message: not a step');
  assert.equal(C.stale(w2, msg('Glyph Rain', 2, 'w1', 9, 100000)), true, 'the old window\'s delayed copy: dropped');
  assert.deepEqual(C.sceneShow(w2, msg('Little Bang Tunnel', 1, 'w2', 2, 102000)), ['A 1/5', 'Little Bang Tunn'], 'the next step of the new window');
  // two windows for one slot (not how it is played): a knob turn in either names nothing
  assert.equal(C.sceneShow(w2, msg('Glyph Rain', 4, 'w1', 10, 103000)), null, 'the other window\'s higher count: not a step here');
  // nothing before it, the other slot, an older slot with no window or time: taken
  assert.equal(C.stale(undefined, old), false);
  assert.equal(C.stale(m2, C.controlsFrom({ type: 'controls', v: 1, slot: 'B', scene: 'kids', steps: 0, w: 'w1', n: 1, t: 1, controls: [] })), false);
  assert.equal(C.stale(live, msg('Glyph Rain', 2, undefined, undefined, undefined, true)), false);
  for (const t of [-1, NaN, '5', null]) assert.equal(msg('x', 0, 'w', 1, t).t, null, String(t));
  for (const [w, n] of [['', 1], ['x'.repeat(41), 1], [5, 1], ['w', 0], ['w', 1.5], ['w', '2']]) { const m = msg('x', 0, w, n, 1); assert.ok(m.w === null || m.n === null, `${w}/${n}`); }
  assert.equal(C.STALE_MS, undefined, 'no clock window any more');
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
