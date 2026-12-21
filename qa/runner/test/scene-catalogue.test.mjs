// The catalogue of scenes (docs/CELLULAR_VIZ_BRIEF_SETS.md, stage 1): experiments/scenes.json is what
// tools/scene-catalogue.mjs makes; no scene on disk is missing from it, no entry lacks its scene, every set in the repo
// names scenes in it, and nothing in trash/ is in it. The 9 Dec hole (four scenes merged in no set, reachable only by
// typing an address) cannot open again: a new scene module fails here until the catalogue is made again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const EXP = path.join(ROOT, 'experiments');
const CAT = JSON.parse(fs.readFileSync(path.join(EXP, 'scenes.json'), 'utf8'));
const ids = new Set(CAT.scenes.map(s => s.id));

test('scenes.json is exactly what tools/scene-catalogue.mjs makes (run in its own node: it imports every scene)', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/scene-catalogue.mjs'), '--check'], { encoding: 'utf8', cwd: ROOT });
  assert.equal(r.status, 0, r.stderr || r.stdout);
});

test('every scene module the host can run is in the catalogue (a scene on disk missing from it fails here)', () => {
  // read apart from the script: a module that exports createScene and an adapter (HOST), or is in host/adapters.js
  const adapters = fs.readFileSync(path.join(EXP, 'host/adapters.js'), 'utf8');
  const missing = [];
  for (const f of fs.readdirSync(EXP)) {
    const m = /^(\d\d-[a-z0-9-]+)\.mjs$/.exec(f);
    if (!m || /-(math|host)$/.test(m[1])) continue;
    const src = fs.readFileSync(path.join(EXP, f), 'utf8');
    const scene = /createScene/.test(src) && (/export\s+const\s+HOST\b|export\s*\{[^}]*\bHOST\b/.test(src) || adapters.includes(`'${m[1]}':`));
    if (scene && !ids.has(m[1])) missing.push(m[1]);
  }
  assert.deepEqual(missing, [], `scenes on disk missing from scenes.json (run node tools/scene-catalogue.mjs): ${missing.join(', ')}`);
  for (const s of ['39-psy-pulse', '35-strawberry-cake', '36-paw-walk', '37-melt-parade', '38-singing-garden']) assert.ok(ids.has(s), `${s}: the 9 Dec and 12 Dec scenes`);
});

test('every entry has its scene: the module or page on disk, the still it names; ids once each', () => {
  assert.equal(ids.size, CAT.scenes.length, 'an id once');
  for (const s of CAT.scenes) {
    assert.ok(['host', 'fixed'].includes(s.layout), `${s.id}: layout`);
    if (s.layout === 'host') { assert.equal(s.page, 'scene.html'); assert.equal(s.query.s, s.id); assert.ok(fs.existsSync(path.join(EXP, `${s.id}.mjs`)), `${s.id}.mjs`); }
    else assert.ok(fs.existsSync(path.join(EXP, s.page)), `${s.id}: ${s.page}`);
    assert.equal(typeof s.title, 'string'); assert.ok(s.title.length > 0, `${s.id}: a title`);
    assert.equal(typeof s.seen, 'boolean');
    if (s.still !== null) assert.ok(fs.existsSync(path.join(EXP, s.still)), `${s.id}: ${s.still}`);
  }
});

test('every entry of every set in the repo names a scene in the catalogue; the show set\'s are seen', () => {
  const byPage = new Map(CAT.scenes.filter(s => s.layout === 'fixed').map(s => [s.page, s]));
  for (const file of ['set.json', 'test-set.json']) {
    const set = JSON.parse(fs.readFileSync(path.join(EXP, file), 'utf8'));
    for (const e of set.scenes) {
      const sc = e.page === 'scene.html' ? CAT.scenes.find(s => s.id === (e.query && e.query.s)) : byPage.get(e.page);
      assert.ok(sc, `${file}: "${e.name}" (${e.page}${e.query && e.query.s ? '?s=' + e.query.s : ''}) is not in scenes.json`);
      if (file === 'set.json') assert.equal(sc.seen, true, `${e.name}: in the show set, so seen`);
    }
  }
});

test('the options are the ones the host parses: the adapter\'s detail first (Lenia\'s lights, as set.json and the brief use it), then DETAIL', () => {
  const opt = (id, n) => CAT.scenes.find(s => s.id === id).options.find(o => o.name === n);
  assert.deepEqual(opt('06-lenia-effects', 'lights'), { name: 'lights', type: 'switch', default: false });
  assert.equal(opt('06-lenia-effects', 'aStep').default, 0.0002, 'an empty adapter option takes DETAIL\'s default');
  assert.ok(opt('26-lattice-gas', 'lattice'), 'Lattice Gas\'s lattice');
  // every option a set line gives a hosted scene is one the catalogue lists (or a knob/map key of the slot)
  for (const file of ['set.json', 'test-set.json']) {
    for (const e of JSON.parse(fs.readFileSync(path.join(EXP, file), 'utf8')).scenes.filter(x => x.page === 'scene.html')) {
      const sc = CAT.scenes.find(s => s.id === e.query.s);
      for (const k of Object.keys(e.query)) if (k !== 's' && !/Knob$/.test(k)) assert.ok(sc.options.some(o => o.name === k), `${file} "${e.name}": ?${k} is not an option of ${sc.id}`);
    }
  }
});

test('scene-stills writes the catalogue again after the stills (following the skill leaves scenes.json true; review #509)', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'tools/scene-stills.mjs'), 'utf8'), /spawnSync\(process\.execPath, \[path\.join\(ROOT, 'tools', 'scene-catalogue\.mjs'\)\]/);
});

test('nothing in trash/ is in the catalogue; the four pages not on the host are "fixed"', () => {
  const trashed = fs.readdirSync(path.join(ROOT, 'trash'), { recursive: true }).filter(f => /\.(mjs|html)$/.test(f)).map(f => path.basename(f).replace(/\.(mjs|html)$/, ''));
  assert.ok(trashed.length > 0);
  for (const t of trashed) assert.ok(!ids.has(t), `${t} is in trash/`);
  assert.deepEqual(CAT.scenes.filter(s => s.layout === 'fixed').map(s => s.id).sort(), ['11-riemann-show', '13-flow-lab', '24-paint-pour', '27-eq-calibrate']);
});

// a copy of the tree the script reads (experiments/ and tools/), in a temp folder, for what the box does on main
function treeCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-'));
  fs.cpSync(EXP, path.join(dir, 'experiments'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'tools'), path.join(dir, 'tools'), { recursive: true });
  const make = () => spawnSync(process.execPath, [path.join(dir, 'tools/scene-catalogue.mjs'), '--print'], { encoding: 'utf8', cwd: dir });
  return { dir, make };
}

test('the box\'s test-set merge leaves the catalogue true: test-set.json gains a hosted scene under another name, scenes.json comes out byte-identical', () => {
  const { dir, make } = treeCopy();
  try {
    const before = make();
    assert.equal(before.status, 0, before.stderr);
    // what test-pr.sh does on main after a PASS: test-set.mjs add, with a testSet.name unlike the scene's HOST.title
    const ts = path.join(dir, 'experiments/test-set.json');
    const entry = JSON.stringify({ name: 'Not The Title At All', page: 'scene.html', query: { s: '39-psy-pulse', swingKnob: '2' } });
    const add = spawnSync(process.execPath, [path.join(ROOT, 'qa/runner/test-set.mjs'), 'add', ts, entry, '498', '2026-12-13'], { encoding: 'utf8' });
    assert.equal(add.status, 0, add.stderr);
    fs.writeFileSync(ts, add.stdout);
    assert.match(fs.readFileSync(ts, 'utf8'), /Not The Title At All/);
    const after = make();
    assert.equal(after.status, 0, after.stderr);
    assert.equal(after.stdout, before.stdout, 'nothing in scenes.json comes from test-set.json');
    assert.equal(after.stdout, fs.readFileSync(path.join(EXP, 'scenes.json'), 'utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a CONTROLS that does not check fails the script with checkControls\' words (not a null)', () => {
  const { dir, make } = treeCopy();
  try {
    const f = path.join(dir, 'experiments/39-psy-pulse.mjs');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/export const CONTROLS = \[/, "export const CONTROLS = [{ name: 'Bad Name', kind: 'range' },"));
    const r = make();
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /39-psy-pulse\.mjs: CONTROLS: /);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('titles: the show set\'s name, else HOST.title with no number at all ("27 Neon Lines" -> "Neon Lines")', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools/scene-catalogue.mjs'), 'utf8');
  const noNumber = new Function(`const oneLine = s => String(s || '').replace(/\\s+/g, ' ').trim(); ${/const noNumber = [^\n]+/.exec(src)[0]}; return noNumber;`)();
  assert.equal(noNumber('39 · Psy Pulse'), 'Psy Pulse');
  assert.equal(noNumber('16a · 27 Neon Lines'), 'Neon Lines');
  assert.equal(noNumber('27 Neon Lines'), 'Neon Lines');
  assert.equal(noNumber('Aurora'), 'Aurora');
  assert.doesNotMatch(src.split('export async function catalogue')[1].split('return {')[0], /test-set\.json'/, 'the catalogue reads nothing from test-set.json');
});

test('a prune (qa/test-set-prune.sh) leaves the catalogue true: the scene\'s module and still gone, the catalogue made again from that tree has neither', () => {
  const { dir, make } = treeCopy();
  try {
    // 35's maths stays: 42-cake-three imports it, and the prune keeps a module a later scene reuses (#551)
    fs.rmSync(path.join(dir, 'experiments/35-strawberry-cake.mjs'));
    fs.rmSync(path.join(dir, 'experiments/stills/35-strawberry-cake.jpg'));
    const w = spawnSync(process.execPath, [path.join(dir, 'tools/scene-catalogue.mjs')], { encoding: 'utf8', cwd: dir });
    assert.equal(w.status, 0, w.stderr);
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'experiments/scenes.json'), 'utf8'));
    assert.ok(!c.scenes.some(s => s.id === '35-strawberry-cake'));
    assert.equal(c.scenes.length, CAT.scenes.length - 1);
    const chk = spawnSync(process.execPath, [path.join(dir, 'tools/scene-catalogue.mjs'), '--check'], { encoding: 'utf8', cwd: dir });
    assert.equal(chk.status, 0, chk.stderr);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
