// The mapping on the sets page (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 5): experiments/sets-map.mjs. One source of
// truth: every map the page can make passes the server's check (sets.mjs checkSet / checkMap), and the scene host,
// given the address the slots build for it (sets.mjs resolveSet -> set.js buildUrl -> host/map.js resolveMap), puts
// every control on the place the picture shows. Every hosted scene in the catalogue, every control, every place.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as M from '../../../experiments/sets-map.mjs';
import { checkSet, checkMap, resolveSet } from '../../../experiments/sets.mjs';
import { resolveMap, KNOBS, FADERS, BUTTONS } from '../../../experiments/host/map.js';
import { CAT } from './fixtures/catalogue.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SHOW = JSON.parse(read('experiments/set.json'));
const SetLib = createRequire(import.meta.url)('../../../experiments/set.js');
const HOSTED = CAT.scenes.filter(M.remappable);
const HODGE = CAT.scenes.find(s => s.id === '16-hodge-kaleidoscope');

// the scene module's own CONTROLS, as the host reads them (the catalogue is made from them; here the module itself, so
// a field the catalogue left out would show, as the amount mark did before this stage: it puts a range on fader3)
globalThis.Dive = globalThis.Dive || createRequire(import.meta.url)('../../../experiments/16-dive.js');   // Hodge reads window.Dive, as tools/scene-catalogue.mjs
const MODS = new Map();
for (const sc of HOSTED) MODS.set(sc.id, (await import(path.join(ROOT, 'experiments', `${sc.id}.mjs`))).CONTROLS);

// what the scene host does with an entry: the slots' address, then the host's own reading of it
function onStage(sc, map) {
  const file = { name: 'home', scenes: [{ s: sc.id, ...(map === undefined ? {} : { map }) }] };
  const set = resolveSet(file, { catalogue: CAT, show: SHOW });
  const url = SetLib.buildUrl(set, set.scenes[0]);
  const problems = [];
  const r = resolveMap({ search: url.slice(url.indexOf('?')), mod: { CONTROLS: MODS.get(sc.id) }, report: p => problems.push(p) });
  return { file, layout: r.layout, problems };
}

test('the picture is the slot\'s half, from host/map.js\'s own lists: 3 rows of knobs, the level and fader2-4, the buttons', () => {
  assert.deepEqual(M.ROWS.flat().filter(p => p !== M.LEVEL), [...KNOBS, ...FADERS, ...BUTTONS]);
  assert.deepEqual(M.ROWS.map(r => r.length), [4, 4, 4, 4, 4]);
  assert.deepEqual([M.columns('A'), M.columns('B')], [[1, 2, 3, 4], [5, 6, 7, 8]]);
  assert.ok(HOSTED.length >= 12, `hosted scenes with controls: ${HOSTED.length}`);
  for (const id of ['35-strawberry-cake', '11-riemann-show']) assert.equal(M.remappable(CAT.scenes.find(s => s.id === id)), false, `${id}: fixed layout`);
  assert.equal(M.remappable(CAT.scenes.find(s => s.id === '13-flow-lab')), true, 'Flow Lab: remappable since its stage 6');
});

test('the scene\'s own layout on the picture is the catalogue\'s "on" for every control', () => {
  for (const sc of HOSTED) {
    const lay = M.layout(sc.controls, undefined);
    for (const c of sc.controls) {
      const at = M.PLACES.filter(p => lay[p] === c.name);
      assert.deepEqual(at, c.on || [], `${sc.id}: ${c.name}`);
    }
  }
});

test('every choice the page offers passes the server\'s check, is differences only, and the scene host puts it where the picture shows', () => {
  let n = 0;
  for (const sc of HOSTED) {
    for (const start of [undefined, (SHOW.scenes.find(l => l.query && l.query.s === sc.id) || {}).map]) {
      for (const c of sc.controls) {
        const offered = M.choices(sc.controls, start, c.name);
        assert.ok(offered.length >= 1, `${sc.id}: ${c.name} has places`);
        for (const x of offered) {
          n++;
          const at = `${sc.id} ${c.name} -> ${x.place || 'not mapped'} (from ${JSON.stringify(start || {})})`;
          const stage = onStage(sc, x.map);
          assert.deepEqual(checkSet(stage.file, CAT, { name: 'home' }), [], `${at}: the server takes it`);
          assert.deepEqual(stage.problems, [], `${at}: the host reports nothing`);
          const pic = M.view(sc.controls, x.map);
          assert.deepEqual(stage.layout, pic.layout, `${at}: the host's places are the picture's`);
          assert.deepEqual(pic.problems, [], at);
          if (x.place) assert.equal(pic.layout[x.place], c.name, at); else assert.ok(!M.PLACES.some(p => pic.layout[p] === c.name), at);
          // differences only: no line can go without changing the layout, and the scene's own place is no map
          for (const k of Object.keys(x.map || {})) {
            const less = { ...x.map }; delete less[k];
            assert.notDeepEqual(M.layout(sc.controls, less), pic.layout, `${at}: line ${k} is needed`);
          }
        }
      }
    }
  }
  assert.ok(n > 1000, `choices checked: ${n}`);
});

test('a place is left out only when the server would refuse it or the host would not put the control there', () => {
  for (const sc of HOSTED) for (const c of sc.controls) {
    const offered = new Set(M.choices(sc.controls, undefined, c.name).map(x => x.place));
    for (const p of M.PLACES) {
      if (offered.has(p)) continue;
      const bare = { [p]: c.name };
      const refused = checkMap(sc.controls, bare).length > 0, elsewhere = M.layout(sc.controls, bare)[p] !== c.name;
      assert.ok(refused || elsewhere, `${sc.id}: ${c.name} on ${p} was left out but would work`);
    }
  }
  // the kinds, as map.js has them: a range on knobs and faders, an action or a switch on buttons only
  const kinds = n => M.choices(HODGE.controls, undefined, n).map(x => x.place || 'none');
  assert.deepEqual(kinds('dive'), [...KNOBS, ...FADERS]);
  assert.deepEqual(kinds('nextShape'), [...BUTTONS, 'none']);
  assert.deepEqual(kinds('diveIn'), [...BUTTONS, 'none']);
  assert.ok(!kinds('dive').includes('none'), 'a range on the knobs always lands on one: no "not mapped"');
});

test('the brief\'s examples: one difference, and cleared (the scene\'s own place again is no map)', () => {
  const ctl = HODGE.controls;
  assert.deepEqual(M.place(ctl, undefined, 'dive', 'fader4'), { fader4: 'dive' });
  const own = M.whereIs(ctl, undefined, 'dive');
  assert.equal(own, 'knob1');
  assert.equal(M.place(ctl, { fader4: 'dive' }, 'dive', own), undefined, 'back on its own place: no map');
  // a move over another control: that one goes where the host puts it, and the map stays one line
  const m = M.place(ctl, undefined, 'nextShape', 'button2');
  assert.deepEqual(m, { button2: 'nextShape' });
  assert.deepEqual([M.layout(ctl, m).button1, M.layout(ctl, m).button2], [null, 'nextShape']);
  // a line that changes nothing is dropped on the next change; an untouched map is never rewritten here
  assert.deepEqual(M.place(ctl, { knob2: 'glint', fader4: 'dive' }, 'spin', 'knob9'), { knob2: 'glint', fader4: 'dive', knob9: 'spin' },
    'glint\'s line is needed once spin leaves the knobs\' order (without it glint would fill knob1)');
  assert.deepEqual(M.place(ctl, { knob1: 'glint', fader4: 'dive' }, 'spin', 'knob9'), { fader4: 'dive', knob9: 'spin' }, 'a line that changes nothing goes');
});

test('a hand-written clash and a place the slot does not own: marked on the picture, every problem the server gives', () => {
  const ctl = HODGE.controls;
  const v = M.view(ctl, { knob2: 'dive', fader4: 'dive' });
  assert.deepEqual(v.problems, checkMap(ctl, { knob2: 'dive', fader4: 'dive' }));
  assert.deepEqual(v.cells.flat().filter(c => c.problem).map(c => c.place), ['knob2', 'fader4'], 'both places of the clash');
  const w = M.view(ctl, { fader1: 'glint', knob13: 'spin', pad: 'trail' });
  assert.deepEqual(w.cells.flat().filter(c => c.problem).map(c => c.place), ['fader1'], 'the level is drawn: marked there');
  assert.deepEqual(w.outside.map(o => o.place), ['knob13', 'pad'], 'the rest beside the picture');
  assert.ok(w.outside.every(o => o.problem), 'each with its reason');
  assert.equal(w.problems.length, 3);
  const k = M.view(ctl, { fader3: 'nextShape' });
  assert.deepEqual(k.cells.flat().filter(c => c.problem).map(c => c.place), ['fader3'], 'a kind the place cannot take');
  // a change from the page cleans such a map: what the host would ignore is not kept
  assert.deepEqual(M.place(ctl, { knob2: 'dive', fader4: 'dive', fader1: 'glint' }, 'spin', 'knob9'), { knob2: 'dive', knob9: 'spin' });
});

test('#549 review: "not mapped" from wherever the control is now; a control with no place of its own leaves no hole', () => {
  let n = 0;
  for (const sc of HOSTED) for (const c of sc.controls) {
    const free = M.choices(sc.controls, undefined, c.name).find(x => x.place === null);
    for (const x of M.choices(sc.controls, undefined, c.name)) {
      if (!x.place) continue;
      const from = M.choices(sc.controls, x.map, c.name).find(y => y.place === null);
      assert.equal(!!from, !!free, `${sc.id}: ${c.name} on ${x.place}: "not mapped" as from its own place`);
      if (from && Object.values(x.map || {}).every(v => v === c.name)) { n++; assert.deepEqual(from.map, free.map, `${sc.id}: ${c.name} from ${x.place}: the same map as from its own place`); }
    }
  }
  assert.ok(n > 50, `moved then unmapped: ${n}`);
  const ctl = HODGE.controls;
  assert.deepEqual(M.place(ctl, { button3: 'nextShape' }, 'nextShape', null), { button1: null }, 'moved off its place, then not mapped');
  assert.deepEqual(M.place(ctl, { fader4: 'beat' }, 'beat', null), { fader2: null });
  const psy = CAT.scenes.find(s => s.id === '39-psy-pulse').controls;
  const lone = psy.find(c => c.on.length === 0 && (c.kind === 'action' || c.kind === 'switch' || c.kind === 'choice'));
  assert.ok(lone, 'a control with no place of its own');
  const on4 = M.place(psy, undefined, lone.name, 'button4');
  assert.equal(M.place(psy, on4, lone.name, null), undefined, `${lone.name} back off button4: no map, no hole`);
});

test('#549 review: a problem goes to the key its line names, never to a place named in the reason\'s text', () => {
  const v = M.view(HODGE.controls, { slider1: 'dive' });
  assert.deepEqual(v.cells.flat().filter(c => c.problem).map(c => c.place), [], 'nothing on the picture is marked');
  assert.deepEqual(v.outside.map(o => [o.place, !!o.problem]), [['slider1', true]], 'slider1 beside it, with its reason');
});

test('the same scene twice keeps two maps (the module never shares or changes a map it is given)', () => {
  const a = { fader4: 'dive' }, before = JSON.stringify(a);
  const b = M.place(HODGE.controls, a, 'glint', 'knob9');
  assert.notEqual(a, b);
  assert.equal(JSON.stringify(a), before);
});
