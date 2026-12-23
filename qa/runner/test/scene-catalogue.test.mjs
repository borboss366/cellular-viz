// The catalogue of scenes (docs/CELLULAR_VIZ_BRIEF_SETS.md, stage 1): tools/scene-catalogue.mjs runs clean on this
// tree. It is not committed (#555: a made file every scene changed put every two scene pull requests in conflict); it is
// made where it is needed, so these tests make it too (fixtures/catalogue.mjs) and hold what it says: no scene on disk is
// missing from it, no entry lacks its scene or still, every set in the repo names scenes in it, a scene in no set is
// marked not seen, and nothing in trash/ is in it. The 9 Dec hole (four scenes merged in no set, reachable only by
// typing an address) stays closed: a scene module the host can run is in the catalogue the moment it is on disk.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { CAT, CATALOGUE_TEXT, ROOT } from './fixtures/catalogue.mjs';
const EXP = path.join(ROOT, 'experiments');
const ids = new Set(CAT.scenes.map(s => s.id));

test('the script runs clean on this tree (in its own node: it imports every scene); the same text each time', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/scene-catalogue.mjs'), '--print'], { encoding: 'utf8', cwd: ROOT });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.equal(r.stdout, CATALOGUE_TEXT, 'made twice, the same bytes (a pin\'s --verify makes it again and compares)');
  assert.equal(CAT.version, 1); assert.ok(CAT.scenes.length > 0);
  const bad = spawnSync(process.execPath, [path.join(ROOT, 'tools/scene-catalogue.mjs'), '--check'], { encoding: 'utf8', cwd: ROOT });
  assert.equal(bad.status, 2, 'no --check any more: there is no committed file to check');
});

test('experiments/scenes.json is not in git and is ignored (#555): a scene pull request holds only new files', () => {
  assert.equal(execFileSync('git', ['-C', ROOT, 'ls-files', 'experiments/scenes.json'], { encoding: 'utf8' }), '', 'not tracked');
  assert.equal(spawnSync('git', ['-C', ROOT, 'check-ignore', '-q', 'experiments/scenes.json']).status, 0, 'in .gitignore');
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
  assert.deepEqual(missing, [], `scenes on disk the script does not list: ${missing.join(', ')}`);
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

test('every entry of every set in the repo names a scene in the catalogue; every scene is in the show set (seen) or marked not seen', () => {
  const byPage = new Map(CAT.scenes.filter(s => s.layout === 'fixed').map(s => [s.page, s]));
  const inShow = new Set();
  for (const file of ['set.json', 'test-set.json']) {
    const set = JSON.parse(fs.readFileSync(path.join(EXP, file), 'utf8'));
    for (const e of set.scenes) {
      const sc = e.page === 'scene.html' ? CAT.scenes.find(s => s.id === (e.query && e.query.s)) : byPage.get(e.page);
      assert.ok(sc, `${file}: "${e.name}" (${e.page}${e.query && e.query.s ? '?s=' + e.query.s : ''}) is not in the catalogue`);
      if (file === 'set.json') { assert.equal(sc.seen, true, `${e.name}: in the show set, so seen`); inShow.add(sc.id); }
    }
  }
  for (const s of CAT.scenes) if (!inShow.has(s.id)) assert.equal(s.seen, false, `${s.id}: in no show set entry, so marked not seen`);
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

test('scene-stills takes its scenes from the catalogue made now, and writes no catalogue (#555: nothing to keep true)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools/scene-stills.mjs'), 'utf8');
  assert.match(src, /execFileSync\(process\.execPath, \[path\.join\(ROOT, 'tools', 'scene-catalogue\.mjs'\), '--print'\]/);
  assert.doesNotMatch(src, /readFileSync\([^)]*scenes\.json/, 'never the file on disk');
});

test('nothing in trash/ is in the catalogue; the three pages not on the host are "fixed"', () => {
  const trashed = fs.readdirSync(path.join(ROOT, 'trash'), { recursive: true }).filter(f => /\.(mjs|html)$/.test(f)).map(f => path.basename(f).replace(/\.(mjs|html)$/, ''));
  assert.ok(trashed.length > 0);
  for (const t of trashed) assert.ok(!ids.has(t), `${t} is in trash/`);
  assert.deepEqual(CAT.scenes.filter(s => s.layout === 'fixed').map(s => s.id).sort(), ['11-riemann-show', '24-paint-pour', '27-eq-calibrate']);
  // Flow Lab, on the host since its brief's stage 5: one scene for three show lines (its adapter's title), the recipe as
  // a listed option, its old option name; its controls since stage 6
  const flow = CAT.scenes.find(s => s.id === '13-flow-lab');
  assert.deepEqual([flow.layout, flow.page, flow.query, flow.title, flow.seen, flow.oldOptions], ['host', 'scene.html', { s: '13-flow-lab' }, 'Flow Lab', true, { preset: 'recipe' }]);
  assert.deepEqual(flow.controls.map(c => c.name), ['beat', 'energy', 'fade', 'curl', 'wind', 'size', 'colour', 'thick', 'exposure', 'speed', 'splat', 'clear', 'palette', 'nextRecipe', 'randomise', 'recipe']);
  assert.deepEqual(flow.options, [{ name: 'recipe', type: 'text', values: ['vortex', 'kh', 'ink', 'plume', 'rocks', 'curl'], default: 'vortex' }]);
});

// a copy of the tree the script reads (experiments/ and tools/), in a temp folder, for what the box does on main
function treeCopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-'));
  fs.cpSync(EXP, path.join(dir, 'experiments'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'tools'), path.join(dir, 'tools'), { recursive: true });
  const make = () => spawnSync(process.execPath, [path.join(dir, 'tools/scene-catalogue.mjs'), '--print'], { encoding: 'utf8', cwd: dir });
  return { dir, make };
}

test('the box\'s test-set merge does not change the catalogue: test-set.json gains a hosted scene under another name, the catalogue comes out byte-identical', () => {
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
    assert.equal(after.stdout, before.stdout, 'nothing in the catalogue comes from test-set.json');
    assert.equal(after.stdout, CATALOGUE_TEXT);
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

test('after a prune (qa/test-set-prune.sh) the catalogue made from that tree has neither the scene nor its still; the plain run writes experiments/scenes.json', () => {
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
    assert.equal(fs.readFileSync(path.join(dir, 'experiments/scenes.json'), 'utf8'), make().stdout, 'the file written is what --print prints');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the box\'s runner makes the catalogue in every tree it serves pages from, before a page runs (#555)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'qa/runner/runner.mjs'), 'utf8');
  // every unpack of a commit's experiments/ is followed by the catalogue for that commit
  const unpacks = [...src.matchAll(/await unpack\((job\.sha|old), 'experiments', .+\);\n\s*await makeCatalogue\(\1, /g)];
  assert.equal(unpacks.length, 3, 'the experiment run, the swipe-only run and the old side of a swipe');
  assert.match(src, /'pages\.tar'\), '-C', tree\]\);\n\s*await makeCatalogue\(job\.sha, tree\);/, 'the page build');
});

test('the runner\'s catalogue script comes from the trusted checks ref, never the PR (guard rail 1); the header and README say what it imports', () => {
  const src = fs.readFileSync(path.join(ROOT, 'qa/runner/runner.mjs'), 'utf8');
  assert.match(src, /const CATALOGUE_SCRIPT_REF = 'refs\/runner\/checks';/);
  const body = src.slice(src.indexOf('async function makeCatalogue('), src.indexOf('\n}\n', src.indexOf('async function makeCatalogue(')));
  const scripts = [...body.matchAll(/unpack\(([^,]+), 'tools\/scene-catalogue\.mjs', tree\)/g)].map(m => m[1]);
  assert.deepEqual(scripts, ['CATALOGUE_SCRIPT_REF'], 'the one unpack of the script is from the checks ref');
  assert.doesNotMatch(src, /unpack\((?:job\.sha|old|ref), 'tools/, 'nothing under tools/ from a PR commit');
  assert.doesNotMatch(body, /unpack\(ref\b/, 'ref (the PR commit) is for the log only');
  // said honestly: the script imports the PR's scene modules in Node, so it relies on guard rail 2
  const head = src.slice(0, src.indexOf('import '));
  assert.match(head, /imports the PR's experiments\/NN-\*\.mjs modules in\s*\/\/\s*Node/);
  assert.match(head, /relies on\s*\/\/\s*guard rail 2 \(this repo's branches, RUNNER_AUTHORS only\)/);
  const readme = fs.readFileSync(path.join(ROOT, 'qa/runner/README.md'), 'utf8');
  assert.match(readme, /One exception:\*\* the catalogue of scenes \(#555\)[\s\S]{0,400}same trusted ref \(never the PR's\)[\s\S]{0,300}imports the PR's `experiments\/NN-\*\.mjs`\s+modules in Node/);
});
