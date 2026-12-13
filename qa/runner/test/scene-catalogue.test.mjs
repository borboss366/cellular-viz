// The catalogue of scenes (docs/CELLULAR_VIZ_BRIEF_SETS.md, stage 1): experiments/scenes.json is what
// tools/scene-catalogue.mjs makes; no scene on disk is missing from it, no entry lacks its scene, every set in the repo
// names scenes in it, and nothing in trash/ is in it. The 9 Dec hole (four scenes merged in no set, reachable only by
// typing an address) cannot open again: a new scene module fails here until the catalogue is made again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
