// The test set (the user, 29 Nov; docs/TEAMS.md "The test set", #359): qa/runner/test-set.mjs decides which pull
// requests merge by themselves after the box's PASS (one that opts in with "testSet" and only ADDS a new scene's files)
// and writes test-set.json; test-pr.sh merges pinned to the tested commit and adds the scene with its day;
// test-set-prune.sh lists the scenes 7 days old and opens one pull request removing them; set.html and slot.html
// open the test set with ?set=test (audition only). Synthetic pull requests here; the real set.json and
// test-set.json for the files' own checks. No GitHub, no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as T from '../test-set.mjs';
import * as E from '../experiment.mjs';

const require = createRequire(import.meta.url);
const SetLib = require('../../../experiments/set.js');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = path.resolve(HERE, '..'), ROOT = path.resolve(HERE, '../../..');
const EX = path.join(ROOT, 'experiments');
const SH = path.join(ROOT, 'qa', 'test-pr.sh'), PRUNE = path.join(ROOT, 'qa', 'test-set-prune.sh');

const SET = { version: 1, scenes: [{ name: 'Show', page: '10-show.html' }] };
// a hosted scene (the only kind the test set takes since 13 Dec): scene.html?s=30-new; the PR adds its module
const QA = { version: 1, id: '30-new', testSet: { name: 'New', page: 'scene.html', query: { s: '30-new', speedKnob: '2' } } };
const PAGE_QA = { version: 1, id: '30-new', testSet: { name: 'New', page: '30-new.html', query: { speedKnob: '2' } } };
const add = p => ({ status: 'added', path: p });
const mod = p => ({ status: 'modified', path: p });
const SCENE_PR = [add('experiments/30-new.mjs'), add('experiments/30-new-math.mjs'), add('qa/experiments/400.json'), add('qa/runner/test/new30.test.mjs')];
const PAGE_PR = [add('experiments/30-new.html'), ...SCENE_PR];
// every added file a plain blob unless a test says otherwise (check reads the modes from the tested commit)
const plain = files => Object.fromEntries(files.filter(f => f.status === 'added').map(f => [f.path, '100644']));
const run = (files, over = {}) => T.classify({ pr: 400, files, set: SET, qaJson: QA, validate: s => SetLib.validate(s), modes: plain(files), ...over });

test('test set: a pull request that only adds a new scene and opts in merges by itself; its entry comes from qa/experiments/<PR>.json', () => {
  const r = run(SCENE_PR);
  assert.equal(r.ok, true, JSON.stringify(r.reasons));
  assert.deepEqual(r.entry, { name: 'New', page: 'scene.html', query: { s: '30-new', speedKnob: '2' } });
  // 13 Dec: a page scene (its own .html) merges by hand; the catalogue lists page scenes only through the show set
  const pg = run(PAGE_PR, { qaJson: PAGE_QA });
  assert.equal(pg.ok, false);
  assert.match(pg.reasons.join('; '), /testSet\.page "30-new\.html": page scenes merge by hand/);
  assert.deepEqual(E.validate({ version: 1, id: '30-new', testSet: QA.testSet }).errors, [], 'the QA run takes a file with testSet');
});

// a scene on the scene host (#374): scene.html?s=<name>, no page of its own; the PR adds the module
const HOSTED_QA = { version: 1, id: '30-new', testSet: { name: 'New', page: 'scene.html', query: { s: '30-new', speedKnob: '2' } } };
const HOSTED_PR = [add('experiments/30-new.mjs'), add('experiments/30-new-math.mjs'), add('qa/experiments/400.json'), add('qa/runner/test/new30.test.mjs')];

test('test set, scene host: scene.html with query.s merges by itself when the PR adds that module, and only new scene files', () => {
  const r = run(HOSTED_PR, { qaJson: HOSTED_QA });
  assert.equal(r.ok, true, JSON.stringify(r.reasons));
  assert.deepEqual(r.entry, { name: 'New', page: 'scene.html', query: { s: '30-new', speedKnob: '2' } });
  assert.equal(SetLib.buildUrl({ version: 1, scenes: [r.entry] }, r.entry), 'scene.html?s=30-new&speedKnob=2', 'set.html and the slots open scene.html?s=');
  const no = (files, ts, re, set = SET) => {
    const x = run(files, { qaJson: { ...HOSTED_QA, testSet: ts }, set });
    assert.equal(x.ok, false, JSON.stringify(ts));
    assert.match(x.reasons.join('; '), re);
  };
  const ts = HOSTED_QA.testSet;
  no(HOSTED_PR.filter(f => f.path !== 'experiments/30-new.mjs'), ts, /experiments\/30-new\.mjs is not a module this PR adds/, SET);
  no([...HOSTED_PR.filter(f => f.path !== 'experiments/30-new.mjs'), mod('experiments/30-new.mjs')], ts, /30-new\.mjs: modified/);
  no(HOSTED_PR, { ...ts, query: { speedKnob: '2' } }, /testSet\.query\.s: the scene module's name, like 30-name \(is undefined\)/);
  for (const s of ['../30-new', '30-New', '30_new', 'scene', '30-new.mjs', 'x/30-new']) no(HOSTED_PR, { ...ts, query: { s } }, /testSet\.query\.s: the scene module's name/);
  no(HOSTED_PR, ts, /testSet\.query\.s 30-new is in set\.json/, { version: 1, scenes: [{ page: 'scene.html', query: { s: '30-new' } }] });
  no(HOSTED_PR, ts, /testSet\.query\.s 30-new is in set\.json/, { version: 1, scenes: [{ page: '30-new.html' }] });
  // the catalogue (sets brief, stage 1; not in git since #555): the scene's own still added merges by itself; a still
  // of another scene does not, nor a PR that adds, changes or removes scenes.json (it is made, never committed)
  const withStill = [...HOSTED_PR, { status: 'added', path: 'experiments/stills/30-new.jpg' }];
  assert.equal(run(withStill, { qaJson: HOSTED_QA }).ok, true, JSON.stringify(run(withStill, { qaJson: HOSTED_QA }).reasons));
  no([...HOSTED_PR, { status: 'added', path: 'experiments/stills/28-aurora.jpg' }], ts, /stills\/28-aurora\.jpg: a still of another scene/);
  no([...HOSTED_PR, mod('experiments/scenes.json')], ts, /scenes\.json: modified/);
  no([...HOSTED_PR, add('experiments/scenes.json')], ts, /scenes\.json: not a scene file/);
  no([...HOSTED_PR, { status: 'removed', path: 'experiments/scenes.json' }], ts, /scenes\.json: removed/);
  // the blocked list is the same: the host and its adapters are existing files
  no([...HOSTED_PR, mod('experiments/host/adapters.js')], ts, /host\/adapters\.js: modified/);
  no([...HOSTED_PR, mod('experiments/scene-host.js')], ts, /scene-host\.js: modified/);
  no([...HOSTED_PR, add('experiments/scene.html')], ts, /scene\.html: not a scene file/);
  // two hosted scenes share the page: the set keys them by s
  assert.equal(T.sceneKey(r.entry), 'scene.html:s=30-new');
  assert.equal(T.sceneKey({ page: '29-neon-tunnel.html' }), '29-neon-tunnel.html');
  // an empty copy of the real file: it holds scenes by now (Flow Lab, Lattice Gas), as the other tests here assume
  const empty = { ...JSON.parse(fs.readFileSync(path.join(EX, 'test-set.json'), 'utf8')), scenes: [] };
  const both = JSON.parse(T.addScene(JSON.parse(T.addScene(empty, { ...r.entry, pr: 400, added: '2026-11-30' })), { name: 'Other', page: 'scene.html', query: { s: '31-other' }, pr: 401, added: '2026-11-30' }));
  assert.deepEqual(both.scenes.map(s => s.query.s), ['30-new', '31-other'], 'a second hosted scene is added, not put in the first one\'s place');
  assert.deepEqual(JSON.parse(T.addScene(both, { name: 'New 2', page: 'scene.html', query: { s: '30-new' } })).scenes.map(s => s.name), ['New 2', 'Other'], 'the same s again: replaced in place');
  assert.deepEqual(JSON.parse(T.removeScenes(both, ['scene.html:s=30-new'])).scenes.map(s => s.query.s), ['31-other'], 'removed by key');
  assert.deepEqual(T.staleScenes(both, '2026-12-07').map(T.sceneKey), ['scene.html:s=30-new', 'scene.html:s=31-other']);
  assert.doesNotMatch(T.sceneKey(r.entry), /[*?[\]\s]/, 'no glob characters or spaces: test-set-prune.sh passes keys unquoted');
});

test('test set: never by itself when the pull request changes, removes or renames anything, or adds a file that is not the scene\'s', () => {
  const no = (files, re, over) => {
    const r = run(files, over);
    assert.equal(r.ok, false, `${files.map(f => f.path).join(', ')} merged by itself`);
    assert.match(r.reasons.join('; '), re);
  };
  for (const p of ['experiments/set.json', 'experiments/test-set.json', 'experiments/clock.js', 'experiments/10-show.html', 'experiments/29-neon-tunnel.mjs',
    'experiments/15-tsp-core.js', 'qa/runner/test/scene-set.test.mjs', 'qa/runner/test/new30.test.mjs', 'qa/experiments/400.json', 'docs/TEAMS.md'])
    no([...SCENE_PR.filter(f => f.path !== p), mod(p)], new RegExp(`${p.replace(/[.]/g, '\\.')}: modified \\(the test set takes new files only`));
  no([...SCENE_PR, { status: 'removed', path: 'experiments/20-other.mjs' }], /20-other\.mjs: removed/);
  no([...SCENE_PR, { status: 'renamed', path: 'experiments/20-other2.mjs' }], /renamed/);
  for (const p of ['experiments/lib/x.mjs', 'experiments/helper.mjs', 'qa/runner/new.mjs', 'qa/new.mjs', 'qa/test-x.sh', 'beatd/x.py', 'tools/x.sh', 'docs/X.md', 'qa/experiments/399.json', 'experiments/30-new/x.mjs'])
    no([...SCENE_PR, add(p)], new RegExp(`${p.replace(/[.]/g, '\\.')}: not a scene file`));
  // the opt-in and the entry
  assert.deepEqual(run(SCENE_PR, { qaJson: { version: 1, id: '30-new' } }).reasons, ['not a test-set PR (no "testSet" in qa/experiments/400.json)'], 'no opt-in: one short line');
  assert.equal(run(SCENE_PR, { qaJson: null }).ok, false);
  no(SCENE_PR, /page scenes merge by hand/, { qaJson: { testSet: { name: 'Gone', page: '31-gone.html' } } });
  no(SCENE_PR, /page scenes merge by hand/, { qaJson: { testSet: { name: 'X', page: 'clock-conductor.html' } } });
  no(SCENE_PR, /testSet\.name/, { qaJson: { testSet: { page: 'scene.html', query: { s: '30-new' } } } });
  no(SCENE_PR, /testSet: query\.speed: must be a string/, { qaJson: { testSet: { name: 'New', page: 'scene.html', query: { s: '30-new', speed: [1] } } } });
  no([], /no files/);
});

test('test-set.json: valid (empty or not), in set.json\'s layout, shares no page with set.json; adding a scene adds one line or replaces its own; removing takes it out', () => {
  const file = fs.readFileSync(path.join(EX, 'test-set.json'), 'utf8');
  const ts = JSON.parse(file), set = JSON.parse(fs.readFileSync(path.join(EX, 'set.json'), 'utf8'));
  assert.deepEqual(SetLib.validate(ts, { allowEmpty: true }), []);
  assert.deepEqual(SetLib.validate({ version: 1, scenes: [] }), ['scenes: a list with at least one scene'], 'set.json still needs a scene');
  assert.equal(T.formatSet(ts), file, 'the file is in the layout the runner writes');
  assert.deepEqual(ts.defaults, set.defaults, 'the same defaults as the show set');
  // by scene, not page: hosted scenes share scene.html (Glyph Rain in the show set, Gauge Lattice in the test set)
  const keys = new Set(set.scenes.map(T.sceneKey));
  for (const s of ts.scenes) assert.ok(!keys.has(T.sceneKey(s)), `${T.sceneKey(s)} is in both sets`);
  // the real file may hold scenes (the box adds them on main): the layout checks start from its empty copy, and
  // adding to the real file keeps what is there
  const kept = JSON.parse(T.addScene(ts, { name: 'New', page: '30-new.html', pr: 400, added: '2026-11-30' }));
  assert.deepEqual(kept.scenes.slice(0, -1), ts.scenes.filter(s => s.page !== '30-new.html'), 'adding keeps the scenes already there');
  const bare = { ...ts, scenes: [] }, bareText = T.formatSet(bare);
  assert.deepEqual(SetLib.validate(bare, { allowEmpty: true }), [], 'valid while empty');
  const one = T.addScene(bare, { name: 'New', page: '30-new.html', query: { speedKnob: '2' }, pr: 400, added: '2026-11-30' });
  assert.equal(one.split('\n').length, bareText.split('\n').length + 2, 'the first scene opens the list');
  assert.match(one, /\n    \{ "name": "New", "page": "30-new\.html", "query": \{ "speedKnob": "2" \}, "pr": 400, "added": "2026-11-30" \}\n  \]\n\}\n$/);
  const two = T.addScene(JSON.parse(one), { name: 'Next', page: '31-next.html', pr: 401, added: '2026-12-05' });
  assert.equal(two.split('\n').length, one.split('\n').length + 1, 'every next scene is one line');
  const again = JSON.parse(T.addScene(JSON.parse(two), { name: 'New 2', page: '30-new.html' }));
  assert.deepEqual(again.scenes.map(s => s.name), ['New 2', 'Next'], 'the same page again: replaced in place');
  assert.deepEqual(SetLib.validate(again), [], 'pr and added are fine in a set file');
  assert.deepEqual(JSON.parse(T.removeScenes(JSON.parse(two), ['30-new.html'])).scenes.map(s => s.page), ['31-next.html']);
  assert.equal(T.removeScenes(JSON.parse(two), ['30-new.html', '31-next.html']), bareText, 'all removed: the empty file again');
  // 7 days: from the day it merged; entries put in by hand (no pr or added) never go
  const t = JSON.parse(T.addScene(JSON.parse(two), { name: 'Hand', page: '32-hand.html' }));
  assert.deepEqual(T.staleScenes(t, '2026-12-06').map(s => s.page), [], '6 days: not yet');
  assert.deepEqual(T.staleScenes(t, '2026-12-07').map(s => s.page), ['30-new.html'], '7 days: out');
  assert.deepEqual(T.staleScenes(t, '2026-12-31').map(s => s.page), ['30-new.html', '31-next.html']);
  assert.deepEqual(T.staleScenes(t, '2026-12-03', 3).map(s => s.page), ['30-new.html']);
  assert.throws(() => T.staleScenes(t, 'today'), /not a day/);
});

test('test set, a scene\'s own files beyond experiments/ (the user, 27 Dec, option a): its assets, its page in docs/scenes, its Blender scripts; only under its own number and name', () => {
  const ts = { name: 'Falling Leaves', page: 'scene.html', query: { s: '52-falling-leaves' } }, qa = { version: 1, id: '52-falling-leaves', testSet: ts };
  const base = [add('experiments/52-falling-leaves.mjs'), add('experiments/52-falling-leaves-math.mjs'), add('experiments/52-leaf-flight.mjs'), add('qa/experiments/400.json'), add('qa/runner/test/falling-leaves52.test.mjs')];
  const own = ['experiments/assets/52/forest.jpg', 'experiments/assets/52/leaves.webp', 'experiments/assets/52/leaves.json', 'experiments/assets/52/face.glb', 'docs/scenes/52-falling-leaves.md',
    'tools/blender/52-leaves.py', 'tools/blender/52-forest.py', 'tools/blender/52-leaves/build.py', 'tools/blender/52-leaves/clips.sh', 'tools/blender/52-leaves/turntable.html'];
  const sizes = Object.fromEntries(own.map(p => [p, 1000]));
  const r = run([...base, ...own.map(add)], { qaJson: qa, sizes, mainFiles: [] });
  assert.equal(r.ok, true, JSON.stringify(r.reasons));
  const no = (files, re) => { const x = run(files, { qaJson: qa, sizes, mainFiles: [] }); assert.equal(x.ok, false, files.map(f => f.path).join(', ')); assert.match(x.reasons.join('; '), re); };
  // another number, another name, another type, deeper, a way out: not the scene's own
  for (const p of ['experiments/assets/51/forest.jpg', 'experiments/assets/52/forest.png', 'experiments/assets/52/x/forest.jpg', 'experiments/assets/forest.jpg', 'experiments/assets/52/..',
    'docs/scenes/52-other.md', 'docs/scenes/51-liquid-face.md', 'docs/scenes/52-falling-leaves.txt', 'docs/52-falling-leaves.md', 'docs/scenes/x/52-falling-leaves.md',
    'tools/blender/53-leaves.py', 'tools/blender/52-leaves.blend', 'tools/blender/52-leaves/a.blend', 'tools/blender/52-leaves/x/build.py', 'tools/blender/52-Leaves/build.py', 'tools/blender/common.py', 'tools/52-leaves.py',
    // names: a letter or digit after NN-, no '..' anywhere (review 1 of #640); a node helper only in a folder (the user, 27 Dec)
    'tools/blender/52-..py', 'tools/blender/52-.x.py', 'tools/blender/52-a..b.py', 'experiments/assets/52/a..jpg', 'experiments/assets/52/.x.jpg', 'tools/blender/52-leaves/a..py', 'tools/blender/52-x.js', 'tools/blender/52-x.sh', 'tools/blender/52-pack.mjs'])
    no([...base, add(p)], new RegExp(`${p.replace(/[.]/g, '\\.')}: not a scene file`));
  // still new files only: a change to an existing page or script merges by hand
  no([...base, mod('docs/scenes/52-falling-leaves.md')], /52-falling-leaves\.md: modified/);
  no([...base, mod('experiments/assets/52/forest.jpg')], /forest\.jpg: modified/);
  // sceneOwnFile takes a module's name (NN-name), nothing else; a page scene's PR is refused for its page anyway
  assert.equal(T.sceneOwnFile('docs/scenes/30-new.md', '30-new.html'), false);
  assert.equal(T.sceneOwnFile('docs/scenes/30-new.md', '30-new'), true);
  // another scene's number (review 1 of #640, the reviewer's probe): 44-fake into 44's folders
  const fake = { version: 1, id: '44-fake', testSet: { name: 'Fake', page: 'scene.html', query: { s: '44-fake' } } };
  const fakePR = [add('experiments/44-fake.mjs'), add('qa/experiments/400.json'), add('experiments/assets/44/inject.jpg'), add('tools/blender/44-badger/inject.py')];
  const fs44 = { 'experiments/assets/44/inject.jpg': 10, 'tools/blender/44-badger/inject.py': 10 };
  const main = ['experiments/44-skate-park-three.mjs', 'experiments/assets/44/badger.glb', 'tools/blender/44-badger/build.py', 'experiments/52-x.json'];
  const f1 = run(fakePR, { qaJson: fake, sizes: fs44, mainFiles: main });
  assert.equal(f1.ok, false); assert.match(f1.reasons.join('; '), /number 44 belongs to another scene \(experiments\/44-skate-park-three\.mjs is on main\)/);
  for (const m of [['experiments/44-old.html'], ['experiments/assets/44/x.glb'], ['tools/blender/44-cake.py']])
    assert.match(run(fakePR, { qaJson: fake, sizes: fs44, mainFiles: m }).reasons.join('; '), /number 44 belongs to another scene/, m[0]);
  assert.match(run(fakePR, { qaJson: fake, sizes: fs44 }).reasons.join('; '), /main's files did not read/, 'main unknown: refused');
  assert.equal(run(fakePR, { qaJson: fake, sizes: fs44, mainFiles: ['experiments/45-x.mjs', 'experiments/44-x-math.js', 'tools/blender/45-y.py'] }).ok, true, 'a free number (a 44-*.js helper is not a scene)');
  assert.equal(run([add('experiments/44-fake.mjs'), add('qa/experiments/400.json')], { qaJson: fake, mainFiles: main }).ok, true, 'no assets or Blender files: the number is not asked');
  // a symlink is refused, whatever its name
  const ln = run([...base, add('experiments/assets/52/forest.jpg')], { qaJson: qa, sizes: { 'experiments/assets/52/forest.jpg': 10 }, mainFiles: [], modes: { ...plain(base), 'experiments/assets/52/forest.jpg': '120000' } });
  assert.equal(ln.ok, false); assert.match(ln.reasons.join('; '), /forest\.jpg: a symlink/);
  assert.match(run([...base], { qaJson: qa, mainFiles: [], modes: { ...plain(base), 'experiments/52-falling-leaves.mjs': '120000' } }).reasons.join('; '), /52-falling-leaves\.mjs: a symlink/);
  // review 2: every added file a plain blob: a gitlink, an odd mode or a mode not read refuses (fail closed); 100755 is fine
  for (const [m, re] of [['160000', /52-falling-leaves\.mjs: a gitlink/], ['040000', /mode 040000/], [undefined, /its mode could not be read from git/]])
    assert.match(run([...base], { qaJson: qa, mainFiles: [], modes: { ...plain(base), 'experiments/52-falling-leaves.mjs': m } }).reasons.join('; '), re, String(m));
  assert.match(run([...base], { qaJson: qa, mainFiles: [], modes: undefined }).reasons.join('; '), /its mode could not be read/, 'no modes at all');
  assert.equal(run([...base], { qaJson: qa, mainFiles: [], modes: { ...plain(base), 'experiments/52-falling-leaves.mjs': '100755' } }).ok, true);
  // review 2's probe: a branch made before 44 landed re-adds 44's own files beside 44-fake: main's copies still count
  const stale = [...fakePR, add('experiments/44-skate-park-three.mjs'), add('experiments/assets/44/badger.glb')];
  assert.match(run(stale, { qaJson: fake, sizes: { ...fs44, 'experiments/assets/44/badger.glb': 10 }, mainFiles: main }).reasons.join('; '), /number 44 belongs to another scene/);
  assert.equal(T.numberTaken('44', ['experiments/assets/44/inject.jpg']), 'experiments/assets/44/inject.jpg is on main', 'a file the PR adds too is still main\'s');
});

test('test set, the sizes (the user, 27 Dec; docs/BLENDER_FILES.md): 6 MB a file, 12 MB a scene, from git; over them or unread, the user decides', () => {
  const ts = { name: 'Falling Leaves', page: 'scene.html', query: { s: '52-falling-leaves' } }, qa = { version: 1, id: '52-falling-leaves', testSet: ts };
  const base = [add('experiments/52-falling-leaves.mjs'), add('qa/experiments/400.json')];
  const A = 'experiments/assets/52/leaves.json', B = 'experiments/assets/52/forest.jpg', S = 'tools/blender/52-forest.py';
  const go = sizes => run([...base, add(A), add(B), add(S)], { qaJson: qa, sizes, mainFiles: [] });
  assert.equal(T.SIZE.FILE, 6e6); assert.equal(T.SIZE.SCENE, 12e6);
  // one file just under and just over 6 MB
  assert.equal(go({ [A]: 6e6, [B]: 10, [S]: 10 }).ok, true, 'exactly 6 MB is within');
  const over = go({ [A]: 6e6 + 1, [B]: 10, [S]: 10 });
  assert.equal(over.ok, false); assert.match(over.reasons.join('; '), /experiments\/assets\/52\/leaves\.json: 6\.01 MB \(6000001 bytes\), over the 6\.00 MB a file .*the user decides/, 'one byte over reads as over (rounded up, bytes shown)');
  // the scene just under and just over 12 MB, each file fine alone
  assert.equal(go({ [A]: 5e6, [B]: 5e6, [S]: 2e6 }).ok, true, 'exactly 12 MB is within');
  const both = go({ [A]: 5e6, [B]: 5e6, [S]: 2e6 + 1 });
  assert.equal(both.ok, false); assert.match(both.reasons.join('; '), /12\.01 MB \(12000001 bytes\) together, over the 12\.00 MB a scene .*the user decides/);
  assert.doesNotMatch(both.reasons.join('; '), /a file/, 'no file alone is over');
  // a size that cannot be read refuses: missing, no sizes at all, not a whole number
  for (const sz of [{ [A]: 10, [B]: 10 }, undefined, { [A]: 10, [B]: 10, [S]: '10' }, { [A]: 10, [B]: 10, [S]: NaN }, { [A]: 10, [B]: 10, [S]: -1 }]) {
    const x = go(sz); assert.equal(x.ok, false, JSON.stringify(sz)); assert.match(x.reasons.join('; '), /tools\/blender\/52-forest\.py: its size could not be read from git, so the user decides/);
  }
  // every file not removed under experiments/assets/ and tools/blender/ counts (review 2); a scene without them needs no sizes
  assert.deepEqual(T.sizedFiles([add(A), mod(B), add('experiments/52-x.mjs'), add(S), add('docs/scenes/52-x.md'), { status: 'removed', path: 'tools/blender/52-old.py' }]), [A, B, S]);
  assert.equal(run(SCENE_PR).ok, true, 'a scene with no assets: no sizes needed');
  const m = T.sizeCheck([add(A), add(S)], new Map([[A, 3], [S, 4]]));
  assert.deepEqual(m, { ok: true, rows: [{ path: A, size: 3 }, { path: S, size: 4 }], total: 7, scenes: [{ nn: '52', total: 7, files: 2 }], reasons: [] }, 'a Map works too');
});

test('#651: 12 MB a scene holds per scene number, not for all of a PR\'s files together', () => {
  const a52 = 'experiments/assets/52/a.jpg', b52 = 'tools/blender/52-b.py', a53 = 'experiments/assets/53/c.jpg', b53 = 'tools/blender/53-d.py';
  const files = [add(a52), add(b52), add(a53), add(b53)];
  // two scenes of 7 MB each: 14 MB together, each within its 12 MB
  const two = T.sizeCheck(files, { [a52]: 4e6, [b52]: 3e6, [a53]: 4e6, [b53]: 3e6 });
  assert.equal(two.ok, true, two.reasons.join('; ')); assert.equal(two.total, 14e6);
  assert.deepEqual(two.scenes, [{ nn: '52', total: 7e6, files: 2 }, { nn: '53', total: 7e6, files: 2 }]);
  // one of them over: refused by its number, the other not named
  const one = T.sizeCheck(files, { [a52]: 6e6, [b52]: 6e6 + 1, [a53]: 4e6, [b53]: 3e6 });
  assert.equal(one.ok, false); assert.equal(one.reasons.length, 2, one.reasons.join('; '));
  assert.match(one.reasons.join('; '), /scene 52's files in experiments\/assets\/ and tools\/blender\/: 12\.01 MB \(12000001 bytes\) together, over the 12\.00 MB a scene/);
  assert.doesNotMatch(one.reasons.join('; '), /scene 53/);
  // a scene's files already on main count toward that scene only
  const kept = T.sizeCheck([add(a52), add(a53)], { [a52]: 3e6, [a53]: 3e6, [b53]: 10e6 }, [b53]);
  assert.equal(kept.ok, false); assert.match(kept.reasons.join('; '), /scene 53's files .*13\.00 MB/); assert.doesNotMatch(kept.reasons.join('; '), /scene 52/);
  // sized files with no scene number are a group of their own
  const loose = T.sizeCheck([add('tools/blender/helper.py'), add(a52)], { 'tools/blender/helper.py': 12e6 + 1, [a52]: 1 });
  assert.equal(loose.ok, false); assert.match(loose.reasons.join('; '), /the files with no scene number in .*12\.01 MB/);
  // review 1: the 12 MB a scene alone, every file within 6 MB: three 4.5 MB in 52 (13.5 MB) beside 7 MB in 53
  const c52 = 'experiments/assets/52/c.jpg', only = T.sizeCheck([add(a52), add(b52), add(c52), add(a53), add(b53)], { [a52]: 4.5e6, [b52]: 4.5e6, [c52]: 4.5e6, [a53]: 3.5e6, [b53]: 3.5e6 });
  assert.equal(only.ok, false); assert.equal(only.reasons.length, 1, only.reasons.join('; '));
  assert.match(only.reasons[0], /^scene 52's files .*13\.50 MB \(13500000 bytes\) together, over the 12\.00 MB a scene/);
  // and files with no number, each within 6 MB, 13.5 MB together (two cannot pass 12 MB: three)
  const loose3 = ['tools/blender/helper.py', 'tools/blender/pack.mjs', 'experiments/assets/shared.jpg'];
  const three0 = T.sizeCheck(loose3.map(add), Object.fromEntries(loose3.map(p => [p, 4.5e6])));
  assert.equal(three0.ok, false); assert.equal(three0.reasons.length, 1, three0.reasons.join('; '));
  assert.match(three0.reasons[0], /^the files with no scene number .*13\.50 MB \(13500000 bytes\) together, over the 12\.00 MB a scene/);
  // review 1: an unread file is its own scene's (no total, null); another scene is still held to its 12 MB
  const un = T.sizeCheck([add(a52), add(b52), add(c52), add(a53)], { [a52]: 4.5e6, [b52]: 4.5e6, [c52]: 4.5e6 });
  assert.equal(un.ok, false);
  assert.deepEqual(un.scenes, [{ nn: '52', total: 13.5e6, files: 3 }, { nn: '53', total: null, files: 1 }]);
  assert.match(un.reasons.join('; '), /experiments\/assets\/53\/c\.jpg: its size could not be read/);
  assert.match(un.reasons.join('; '), /scene 52's files .*13\.50 MB/, 'the unread file in 53 does not hide 52 over its 12 MB');
  // through the CLI: one line per scene, PASS
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-651-'));
  const git = (...x) => { const g = spawnSync('git', ['-C', dir, ...x], { encoding: 'utf8' }); assert.equal(g.status, 0, g.stderr); return g.stdout.trim(); };
  try {
    git('init', '-q'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't');
    for (const p of [a52, a53]) { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), Buffer.alloc(5e6)); }
    fs.mkdirSync(path.join(dir, 'tools/blender'), { recursive: true });
    for (const p of [b52, b53]) fs.writeFileSync(path.join(dir, p), Buffer.alloc(2e6));
    git('add', '-A'); git('commit', '-q', '-m', 'pr');
    const tsv = path.join(dir, 'files.tsv'); fs.writeFileSync(tsv, files.map(f => `added\t${f.path}`).join('\n') + '\n');
    const out = spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), 'check-size', '--files', tsv, '--rev', 'HEAD'], { cwd: dir, encoding: 'utf8' });
    assert.equal(out.status, 0, out.stdout + out.stderr);
    assert.match(out.stdout, /7\.00 MB {2}scene 52 \(2 files\)/); assert.match(out.stdout, /7\.00 MB {2}scene 53 \(2 files\)/);
    assert.match(out.stdout, /14\.00 MB {2}together \(4 files\); 12\.00 MB holds per scene/); assert.match(out.stdout, /^PASS$/m);
    // a scene with a file not in the commit: '?' for that scene, not a part sum
    fs.writeFileSync(tsv, [...files.map(f => `added\t${f.path}`), 'added\texperiments/assets/53/gone.jpg'].join('\n') + '\n');
    const gone = spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), 'check-size', '--files', tsv, '--rev', 'HEAD'], { cwd: dir, encoding: 'utf8' });
    assert.equal(gone.status, 1, gone.stdout); assert.match(gone.stdout, /^ +\? MB {2}scene 53 \(3 files\)$/m); assert.match(gone.stdout, /7\.00 MB {2}scene 52 \(2 files\)/); assert.match(gone.stdout, /^ +\? MB {2}together \(5 files\)/m, 'no part sum together');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('test set, the sizes come from git: gitSizes reads a commit with ls-tree; check-size prints the files, the total and PASS or the reasons', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-size-'));
  const git = (...x) => { const r = spawnSync('git', ['-C', dir, ...x], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  try {
    git('init', '-q'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't');
    fs.mkdirSync(path.join(dir, 'experiments/assets/52'), { recursive: true }); fs.mkdirSync(path.join(dir, 'tools/blender'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'experiments/assets/52/a b.json'), Buffer.alloc(1234));
    fs.writeFileSync(path.join(dir, 'tools/blender/52-forest.py'), Buffer.alloc(6e6 + 1));
    git('add', '-A'); git('commit', '-q', '-m', 'one');
    const rev = git('rev-parse', 'HEAD');
    // the size at that commit, not on disk: a later change in the work tree does not count
    fs.writeFileSync(path.join(dir, 'experiments/assets/52/a b.json'), Buffer.alloc(9));
    const sz = T.gitSizes(dir, rev, ['experiments/assets/52/a b.json', 'tools/blender/52-forest.py', 'experiments/assets/52/gone.jpg']);
    assert.deepEqual([...sz], [['experiments/assets/52/a b.json', 1234], ['tools/blender/52-forest.py', 6e6 + 1]], 'a missing file has no size');
    assert.equal(T.gitSizes(dir, 'nope', ['tools/blender/52-forest.py']).size, 0, 'an unknown commit: nothing read');
    const tsv = path.join(dir, 'files.tsv'), cli = (lines, r = rev) => { fs.writeFileSync(tsv, lines.join('\n') + '\n'); return spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), 'check-size', '--files', tsv, '--rev', r], { cwd: dir, encoding: 'utf8' }); };
    const ok = cli(['added\texperiments/assets/52/a b.json', 'added\texperiments/52-x.mjs']);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr); assert.match(ok.stdout, /0\.01 MB {2}experiments\/assets\/52\/a b\.json/); assert.match(ok.stdout, /6\.01 MB {2}tools\/blender\/52-forest\.py {2}\(the scene's, not in the PR\)/); assert.match(ok.stdout, /together \(2 files, 1 of them already in the scene\)/); assert.match(ok.stdout, /^PASS$/m);
    const big = cli(['added\texperiments/assets/52/a b.json', 'added\ttools/blender/52-forest.py']);
    assert.equal(big.status, 1); assert.match(big.stdout, /REFUSED: tools\/blender\/52-forest\.py: 6\.01 MB \(6000001 bytes\), over the 6\.00 MB a file/); assert.doesNotMatch(big.stdout, /^PASS$/m);
    const unread = cli(['added\texperiments/assets/52/gone.jpg']);
    assert.equal(unread.status, 1); assert.match(unread.stdout, /\? MB {2}experiments\/assets\/52\/gone\.jpg/); assert.match(unread.stdout, /REFUSED: .*could not be read/);
    assert.equal(cli(['added\ttools/blender/52-forest.py'], 'nope').status, 1, 'an unknown commit refuses');
    assert.equal(spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), 'check-size', 'x'], { cwd: dir, encoding: 'utf8' }).status, 2, 'no PR number: usage');
    // test-pr.sh's check reads the sizes from the checkout's HEAD (the tested commit)
    fs.mkdirSync(path.join(dir, 'qa/experiments'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'qa/experiments/400.json'), JSON.stringify({ version: 1, id: '52-x', testSet: { name: 'X', page: 'scene.html', query: { s: '52-x' } } }));
    fs.writeFileSync(path.join(dir, 'set.json'), JSON.stringify(SET));
    fs.writeFileSync(tsv, ['added\texperiments/52-x.mjs', 'added\tqa/experiments/400.json', 'added\ttools/blender/52-forest.py'].join('\n') + '\n');
    const chk = spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), 'check', '400', tsv, dir, path.join(dir, 'set.json')], { encoding: 'utf8' });
    assert.match(chk.stdout, /^no\t.*tools\/blender\/52-forest\.py: 6\.01 MB \(6000001 bytes\), over the 6\.00 MB a file/, chk.stdout + chk.stderr);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('review 2 of #640: names with \'..\' or a leading dot are no scene file anywhere; check refuses a real git symlink and gitlink, and a tree git cannot read; check-size sizes changed files', () => {
  for (const p of ['experiments/52-..mjs', 'experiments/52-.hidden.mjs', 'experiments/52-a..b.mjs', 'qa/runner/test/..test.mjs', 'qa/runner/test/.x.test.mjs', 'qa/runner/test/a..b.test.mjs']) {
    const r = run([...SCENE_PR, add(p)]); assert.equal(r.ok, false, p); assert.match(r.reasons.join('; '), new RegExp(`${p.replace(/[.]/g, '\\.')}: not a scene file`));
  }
  assert.equal(run([...SCENE_PR, add('experiments/30-new.v2.mjs'), add('qa/runner/test/new30.part2.test.mjs')]).ok, true, 'a single dot inside a name is fine');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-modes-'));
  const git = (...x) => { const r = spawnSync('git', ['-C', dir, ...x], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  try {
    git('init', '-q'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't');
    fs.mkdirSync(path.join(dir, 'experiments/assets/52'), { recursive: true }); fs.mkdirSync(path.join(dir, 'qa/experiments'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'experiments/52-x.mjs'), 'x'); fs.writeFileSync(path.join(dir, 'experiments/assets/52/big.jpg'), Buffer.alloc(10e6));
    fs.symlinkSync('../52-x.mjs', path.join(dir, 'experiments/assets/52/link.json'));
    fs.writeFileSync(path.join(dir, 'qa/experiments/400.json'), JSON.stringify({ version: 1, id: '52-x', testSet: { name: 'X', page: 'scene.html', query: { s: '52-x' } } }));
    git('add', '-A');
    // a gitlink (a submodule's commit) at experiments/52-sub.mjs, written into the index as git would
    git('update-index', '--add', '--cacheinfo', '160000,aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa,experiments/52-sub.mjs');
    git('commit', '-q', '-m', 'pr');
    const tree = T.gitTree(dir, 'HEAD', ['experiments/52-x.mjs', 'experiments/assets/52/link.json', 'experiments/52-sub.mjs']);
    assert.deepEqual([...tree].map(([p, e]) => [p, e.mode]).sort(), [['experiments/52-sub.mjs', '160000'], ['experiments/52-x.mjs', '100644'], ['experiments/assets/52/link.json', '120000']]);
    assert.equal(tree.get('experiments/52-sub.mjs').size, null, 'a gitlink has no size');
    assert.equal(T.gitTree(dir, 'no-such-rev', ['experiments/52-x.mjs']), null, 'git fails: null, never an empty tree');
    assert.equal(T.gitTree(path.join(dir, 'experiments'), 'HEAD', ['experiments/52-x.mjs']).get('experiments/52-x.mjs').mode, '100644', '--full-tree: run from a folder below, the paths still count from the top');
    fs.writeFileSync(path.join(dir, 'set.json'), JSON.stringify(SET));
    const tsv = path.join(dir, 'files.tsv'), check = lines => { fs.writeFileSync(tsv, lines.join('\n') + '\n'); return spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), 'check', '400', tsv, dir, path.join(dir, 'set.json')], { encoding: 'utf8' }).stdout; };
    const base = ['added\texperiments/52-x.mjs', 'added\tqa/experiments/400.json'];
    assert.match(check([...base, 'added\texperiments/52-sub.mjs']), /^no\t.*experiments\/52-sub\.mjs: a gitlink/);
    assert.match(check([...base, 'added\texperiments/assets/52/link.json']), /^no\t.*link\.json: a symlink/);
    assert.match(check([...base, 'added\texperiments/52-gone.mjs']), /^no\t.*52-gone\.mjs: its mode could not be read/, 'not in the commit');
    // check-size sizes a changed or renamed asset too (classify refuses those anyway)
    const cs = lines => { fs.writeFileSync(tsv, lines.join('\n') + '\n'); return spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), 'check-size', '--files', tsv, '--rev', 'HEAD'], { cwd: dir, encoding: 'utf8' }); };
    for (const st of ['modified', 'renamed']) { const r = cs([`${st}\texperiments/assets/52/big.jpg`]); assert.equal(r.status, 1, st); assert.match(r.stdout, /REFUSED: experiments\/assets\/52\/big\.jpg: 10\.00 MB \(10000000 bytes\), over/); }
    assert.equal(cs(['removed\texperiments/assets/52/big.jpg']).status, 0, 'a removed file is not sized');
    assert.match(cs(['added\texperiments/assets/52/link.json']).stdout, /REFUSED: .*link\.json: its size could not be read/, 'a symlink has no size');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert.deepEqual(T.parseFiles('added\ta b\tc\nmodified\tx\n\n'), [{ status: 'added', path: 'a b\tc' }, { status: 'modified', path: 'x' }]);
});

test('review 3 of #640: a page under another scene\'s number is refused like its assets; check-size counts the scene\'s files already on main', () => {
  // the reviewer's probe: 44-fake with only its page in docs/scenes, while 44's scene is on main
  const fake = { version: 1, id: '44-fake', testSet: { name: 'Fake', page: 'scene.html', query: { s: '44-fake' } } };
  const pr = [add('experiments/44-fake.mjs'), add('docs/scenes/44-fake.md'), add('qa/experiments/400.json')];   // the probe's 901, as this file's PR 400
  const r = run(pr, { qaJson: fake, mainFiles: ['experiments/44-skate-park-three.mjs'] });
  assert.equal(r.ok, false); assert.match(r.reasons.join('; '), /docs\/scenes\/44-fake\.md: number 44 belongs to another scene \(experiments\/44-skate-park-three\.mjs is on main\)/);
  assert.equal(run(pr, { qaJson: fake, mainFiles: ['experiments/45-x.mjs'] }).ok, true, 'a free number: the page is fine');
  // the scene's other files count: sceneOthers
  assert.deepEqual(T.sceneOthers(['experiments/assets/52/big.jpg', 'experiments/assets/52/new.jpg', 'tools/blender/52-forest.py', 'tools/blender/53-x.py', 'experiments/assets/520/x.jpg', 'experiments/52-x.mjs'], [add('experiments/assets/52/new.jpg')]),
    ['experiments/assets/52/big.jpg', 'tools/blender/52-forest.py'], 'its own number only');
  const sc = T.sizeCheck([add('experiments/assets/52/new.jpg')], { 'experiments/assets/52/new.jpg': 3e6, 'experiments/assets/52/big.jpg': 10e6 }, ['experiments/assets/52/big.jpg']);
  assert.equal(sc.ok, false); assert.equal(sc.total, 13e6); assert.match(sc.reasons.join('; '), /13\.00 MB \(13000000 bytes\) together, over the 12\.00 MB a scene/);
  assert.equal(sc.reasons.length, 1, 'the file on main is not refused for its own size');
  // the reviewer's 10 MB + 3 MB through the CLI, in a git repo: 10 MB of the scene committed (main), then 3 MB more
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-r3-'));
  const git = (...x) => { const g = spawnSync('git', ['-C', dir, ...x], { encoding: 'utf8' }); assert.equal(g.status, 0, g.stderr); return g.stdout.trim(); };
  try {
    git('init', '-q'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 't');
    fs.mkdirSync(path.join(dir, 'experiments/assets/52'), { recursive: true }); fs.mkdirSync(path.join(dir, 'tools/blender'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'experiments/assets/52/a.jpg'), Buffer.alloc(5e6)); fs.writeFileSync(path.join(dir, 'tools/blender/52-b.py'), Buffer.alloc(5e6));
    fs.writeFileSync(path.join(dir, 'experiments/assets/53.jpg'), Buffer.alloc(10)); fs.mkdirSync(path.join(dir, 'experiments/assets/53')); fs.writeFileSync(path.join(dir, 'experiments/assets/53/c.jpg'), Buffer.alloc(5e6));
    git('add', '-A'); git('commit', '-q', '-m', 'main');
    fs.writeFileSync(path.join(dir, 'experiments/assets/52/more.jpg'), Buffer.alloc(3e6)); git('add', '-A'); git('commit', '-q', '-m', 'pr');
    const tsv = path.join(dir, 'files.tsv'); fs.writeFileSync(tsv, 'added\texperiments/assets/52/more.jpg\n');
    const out = spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), 'check-size', '--files', tsv, '--rev', 'HEAD'], { cwd: dir, encoding: 'utf8' });
    assert.equal(out.status, 1, out.stdout + out.stderr);
    assert.match(out.stdout, /5\.00 MB {2}experiments\/assets\/52\/a\.jpg {2}\(the scene's, not in the PR\)/); assert.match(out.stdout, /tools\/blender\/52-b\.py/);
    assert.doesNotMatch(out.stdout, /53/, 'another scene\'s files do not count');
    assert.match(out.stdout, /13\.00 MB {2}together \(3 files, 2 of them already in the scene\)/); assert.match(out.stdout, /REFUSED: .*over the 12\.00 MB a scene/);
    // a small follow-up passes, counted with the rest
    git('rm', '-q', 'experiments/assets/52/more.jpg'); fs.writeFileSync(path.join(dir, 'experiments/assets/52/more.jpg'), Buffer.alloc(1e6)); git('add', '-A'); git('commit', '-q', '-m', 'pr2');
    const ok = spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), 'check-size', '--files', tsv, '--rev', 'HEAD'], { cwd: dir, encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout); assert.match(ok.stdout, /11\.00 MB {2}together/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('test set removal: a scene\'s assets, page and Blender scripts go with it; an asset another file loads by its path stays', () => {
  const others = { 'experiments/53-cyber-leaves.mjs': "const L = new URL('./assets/52/leaves.json', import.meta.url); import { x } from './52-leaf-flight.mjs';" };
  assert.deepEqual(T.stillNamed(['experiments/assets/52/leaves.json', 'experiments/assets/52/forest.jpg', 'experiments/52-leaf-flight.mjs', 'docs/scenes/52-falling-leaves.md', 'tools/blender/52-leaves.py'], others), [
    { path: 'experiments/assets/52/leaves.json', keep: true, by: 'experiments/53-cyber-leaves.mjs' },
    { path: 'experiments/assets/52/forest.jpg', keep: false },
    { path: 'experiments/52-leaf-flight.mjs', keep: true, by: 'experiments/53-cyber-leaves.mjs' },
    { path: 'docs/scenes/52-falling-leaves.md', keep: false },
    { path: 'tools/blender/52-leaves.py', keep: false },
  ]);
  // transitive (review 1 of #640): 53 imports 52-leaf-flight.mjs, and only that loads leaves.json: both stay
  const flight = "const L = new URL('./assets/52/leaves.json', import.meta.url);";
  assert.deepEqual(T.stillNamed(['experiments/assets/52/leaves.json', 'experiments/52-leaf-flight.mjs', 'experiments/52-falling-leaves.mjs', 'experiments/assets/52/forest.jpg'],
    { 'experiments/53-cyber-leaves.mjs': "import { createFlight } from './52-leaf-flight.mjs';" },
    { 'experiments/52-leaf-flight.mjs': flight, 'experiments/52-falling-leaves.mjs': "import './52-leaf-flight.mjs'; const F = './assets/52/forest.jpg';" }), [
    { path: 'experiments/assets/52/leaves.json', keep: true, by: 'experiments/52-leaf-flight.mjs' },
    { path: 'experiments/52-leaf-flight.mjs', keep: true, by: 'experiments/53-cyber-leaves.mjs' },
    { path: 'experiments/52-falling-leaves.mjs', keep: false },
    { path: 'experiments/assets/52/forest.jpg', keep: false },
  ], 'what a removed file loads goes with it');
  // a file of the same base name somewhere else does not keep an asset (its path is what counts)
  assert.deepEqual(T.stillNamed(['experiments/assets/52/leaves.json'], { 'experiments/60-x.mjs': "fetch('leaves.json')" }), [{ path: 'experiments/assets/52/leaves.json', keep: false }]);
});

test('test set removal keeps a file another file still names (a module a later scene reuses); tests and QA files go', () => {
  const others = { 'experiments/31-next.mjs': "import { a } from './30-new-math.mjs';", 'experiments/10-show.html': '<script src="clock.js"></script>', 'qa/runner/test/next.test.mjs': "import '../../../experiments/31-next.mjs'" };
  assert.deepEqual(T.stillNamed(['experiments/30-new.html', 'experiments/30-new-math.mjs', 'qa/experiments/400.json', 'qa/runner/test/new30.test.mjs'], others), [
    { path: 'experiments/30-new.html', keep: false },
    { path: 'experiments/30-new-math.mjs', keep: true, by: 'experiments/31-next.mjs' },
    { path: 'qa/experiments/400.json', keep: false },
    { path: 'qa/runner/test/new30.test.mjs', keep: false },
  ]);
  assert.deepEqual(T.stillNamed(['experiments/30-new.mjs'], { 'qa/runner/test/x.test.mjs': "import '../../../experiments/30-new.mjs'" }), [{ path: 'experiments/30-new.mjs', keep: true, by: 'qa/runner/test/x.test.mjs' }], 'a test of another scene that names it keeps it');
});

// a page's inline script with a fake window, as scene-set.test.mjs does
async function page(file, search, body) {
  const html = fs.readFileSync(path.join(EX, file), 'utf8');
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(html), `${file}: ASCII only`);
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const els = {}, el = id => (els[id] ||= { id, value: undefined, disabled: false, title: '', textContent: '', onclick: null, oninput: null, children: [], appendChild(c) { this.children.push(c); }, append(...c) { this.children.push(...c); } });
  const fetched = [], opened = [];
  const win = {
    document: { title: '', getElementById: el, createElement: tag => ({ tag, textContent: '', className: '', children: [], appendChild(c) { this.children.push(c); }, append(...c) { this.children.push(...c); } }) },
    fetch: async url => { fetched.push(url); return { ok: true, json: async () => body }; },
    open: (url, name) => { opened.push({ url, name }); return {}; }, location: { search },
  };
  win.window = win; win.globalThis = win;
  const ctx = vm.createContext(win);
  vm.runInContext(fs.readFileSync(path.join(EX, 'set.js'), 'utf8'), ctx);
  if (file === 'slot.html') vm.runInContext('var SlotLib = { parseSlot: () => "A", startIndex: () => 0, create: () => { throw new Error("no slot here"); } };', ctx);
  vm.runInContext(inline[inline.length - 1], ctx);
  await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  return { win, el, fetched, opened };
}

test('set.html?set=test and slot.html?set=test read test-set.json (audition only); without it both read set.json as before', async () => {
  const real = JSON.parse(fs.readFileSync(path.join(EX, 'test-set.json'), 'utf8'));
  const empty = { ...real, scenes: [] };   // the real file may hold scenes; the empty case is its empty copy
  const one = { version: 1, scenes: [{ page: '30-new.html' }] };
  assert.equal((await page('set.html', '?set=test', real)).el('status').textContent, `${real.scenes.length} scenes`, 'the real test set loads');
  const t = await page('set.html', '?set=test', empty);
  assert.deepEqual(t.fetched, ['test-set.json']);
  assert.equal(t.win.__qa.set.file, 'test-set.json');
  assert.equal(t.el('status').textContent, '0 scenes', 'an empty test set loads');
  assert.match(t.el('title').textContent, /the test set \(audition, not the show\)/);
  const t1 = await page('set.html', '?set=test&in=USB', one);
  t1.el('openSlots').onclick();
  assert.deepEqual(t1.opened.map(o => o.url), ['slot.html?slot=A&in=USB&set=test', 'slot.html?slot=B&in=USB&set=test'], 'the slots on the test set');
  const s = await page('set.html', '', one);
  assert.deepEqual(s.fetched, ['set.json']);
  s.el('openSlots').onclick();
  assert.deepEqual(s.opened.map(o => o.url), ['slot.html?slot=A', 'slot.html?slot=B'], 'the show: unchanged');
  assert.equal((await page('set.html', '?in=X', { version: 1, scenes: [] })).el('status').textContent, 'set.json did not load', 'set.json still needs a scene');
  assert.deepEqual((await page('slot.html', '?slot=A&set=test', one)).fetched, ['test-set.json']);
  // sets by name (stage 3): with no ?set the slot asks the server for the set in use first; an answer without one
  // (here: the same body, no inUse) is set.json as before (sets.test.mjs runs the server's answers)
  assert.deepEqual((await page('slot.html', '?slot=A', one)).fetched, ['/api/sets', 'set.json']);
  assert.deepEqual((await page('slot.html', '?slot=A&set=Test', one)).fetched, ['/api/sets', 'set.json'], 'only set=test exactly (or a set\'s name)');
  assert.match((await page('slot.html', '?slot=B&set=test', empty)).el('msg').textContent, /test-set\.json has problems/, 'an empty test set: the slot says so');
});

test('test-set.mjs CLI: check a scene pull request in a checkout, add its entry with pr and day, list the stale ones, remove them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-set-'));
  try {
    fs.mkdirSync(path.join(dir, 'experiments')); fs.mkdirSync(path.join(dir, 'qa/experiments'), { recursive: true }); fs.mkdirSync(path.join(dir, 'qa/runner/test'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'qa/experiments/400.json'), JSON.stringify(QA));
    fs.writeFileSync(path.join(dir, 'set.json'), JSON.stringify(SET));
    fs.writeFileSync(path.join(dir, 'files.tsv'), SCENE_PR.map(f => `${f.status}\t${f.path}`).join('\n') + '\n');
    // the checkout is a commit with the PR's files (check reads their modes from git; review 2 of #640)
    for (const f of SCENE_PR) if (!fs.existsSync(path.join(dir, f.path))) fs.writeFileSync(path.join(dir, f.path), '');
    const g = (...x) => assert.equal(spawnSync('git', ['-C', dir, ...x], { encoding: 'utf8' }).status, 0, x.join(' '));
    g('init', '-q'); g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 't'); g('add', ...SCENE_PR.map(f => f.path)); g('commit', '-q', '-m', 'pr');
    const cli = (...a) => spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), ...a], { encoding: 'utf8' });
    const c = cli('check', '400', path.join(dir, 'files.tsv'), dir, path.join(dir, 'set.json'));
    assert.equal(c.status, 0, c.stderr);
    const [verdict, entry] = c.stdout.trim().split('\t');
    assert.equal(verdict, 'yes', c.stdout);
    fs.appendFileSync(path.join(dir, 'files.tsv'), 'modified\texperiments/set.json\n');
    assert.match(cli('check', '400', path.join(dir, 'files.tsv'), dir, path.join(dir, 'set.json')).stdout, /^no\texperiments\/set\.json: modified/);
    // the add starts from an empty copy of the real file (which may hold scenes by now)
    fs.writeFileSync(path.join(dir, 'empty-set.json'), T.formatSet({ ...JSON.parse(fs.readFileSync(path.join(EX, 'test-set.json'), 'utf8')), scenes: [] }));
    const a = cli('add', path.join(dir, 'empty-set.json'), entry, '400', '2026-11-30');
    assert.equal(a.status, 0, a.stderr);
    assert.deepEqual(JSON.parse(a.stdout).scenes, [{ ...JSON.parse(entry), pr: 400, added: '2026-11-30' }]);
    assert.notEqual(cli('add', path.join(dir, 'empty-set.json'), JSON.stringify({ name: 'Bad', page: '../x.html' })).status, 0, 'a bad entry is never written');
    fs.writeFileSync(path.join(dir, 'experiments/test-set.json'), a.stdout);
    assert.equal(cli('stale', path.join(dir, 'experiments/test-set.json'), '2026-12-06').stdout, '');
    assert.equal(cli('stale', path.join(dir, 'experiments/test-set.json'), '2026-12-07').stdout, '400\tscene.html:s=30-new\t2026-11-30\tNew\n');
    assert.deepEqual(JSON.parse(cli('remove', path.join(dir, 'experiments/test-set.json'), 'scene.html:s=30-new').stdout).scenes, []);
    fs.writeFileSync(path.join(dir, 'experiments/30-new.mjs'), ''); fs.writeFileSync(path.join(dir, 'experiments/31-next.mjs'), "import './30-new.mjs';");
    fs.writeFileSync(path.join(dir, 'experiments/30-new.html'), '<script src="./30-new.mjs"></script>');
    assert.equal(cli('unused', dir, 'experiments/30-new.html', 'experiments/30-new.mjs', 'qa/experiments/400.json').stdout,
      'remove\texperiments/30-new.html\nkeep\texperiments/30-new.mjs\texperiments/31-next.mjs\nremove\tqa/experiments/400.json\n', 'the page that names it goes too, so only 31 keeps it');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('test-pr.sh: a PASS of a test-set PR merges pinned to the tested commit, then adds the scene with its pr and day; FAIL or a dry run never merges', () => {
  const sh = fs.readFileSync(SH, 'utf8');
  assert.match(sh, /if \[ \$FAIL -eq 0 \] && \[ "\$\{TEST_SET_MERGE:-1\}" = 1 \] && \[ "\$\{TEST_PR_POST:-1\}" != 0 \]; then/);
  assert.match(sh, /node "\$HERE\/runner\/test-set\.mjs" check "\$PR" "\$TS_FILES" "\$PWD" "\$TS_SET"/, 'the runner\'s own test-set.mjs, never the PR\'s');
  assert.match(sh, /git show origin\/main:experiments\/set\.json/, 'the show set as it is on main now');
  assert.match(sh, /gh api -X PUT "repos\/\$REPO\/pulls\/\$PR\/merge" -f sha="\$SHA" -f merge_method=merge/, 'pinned to the tested commit');
  assert.match(sh, /gh api -X PUT "repos\/\$REPO\/contents\/experiments\/test-set\.json" -f branch=main -f sha="\$TS_BLOB"/, 'pinned to the blob it read');
  assert.match(sh, /node "\$HERE\/runner\/test-set\.mjs" add "\$TS_CUR" "\$TS_ENTRY" "\$PR" "\$\(date -u \+%F\)"/, 'the day it merged: the 7-day clock');
  assert.match(sh, /case ",\$TS_AUTHORS," in/, 'authors checked');
  assert.match(sh, /if \[ -n "\$TS_LINE" \]; then echo "\$TS_LINE"; fi/, 'the outcome is in the one result comment');
  assert.ok(sh.indexOf('pulls/$PR/merge') < sh.indexOf('BODY=$(mktemp)'), 'merged before the comment, so the comment says so');
  assert.equal((sh.match(/pulls\/\$PR\/merge/g) || []).length, 1, 'one merge call');
});

test('test-set-prune.sh: lists by default; --open makes one branch and one pull request through gh api, labelled runner-test, never a merge', () => {
  const sh = fs.readFileSync(PRUNE, 'utf8');
  assert.equal(spawnSync('sh', ['-n', PRUNE], { encoding: 'utf8' }).status, 0);
  const b = spawnSync('bash', ['--posix', '-n', PRUNE], { encoding: 'utf8' });
  if (!b.error) assert.equal(b.status, 0, b.stderr);
  assert.doesNotMatch(sh, /\$\{[A-Za-z_]+:-[^}]*'[^}]*\}/, 'no quote inside a ${X:-default}');
  assert.match(sh, /\[ "\$\{1:-\}" = "--open" \] && OPEN=1/);
  assert.match(sh, /if \[ \$OPEN = 0 \]; then echo "test-set-prune: the list only/, 'no GitHub write without --open');
  assert.ok(sh.indexOf('if [ $OPEN = 0 ]') < sh.indexOf('gh api -X'), 'every write after the list-only exit');
  assert.match(sh, /node "\$HERE\/runner\/test-set\.mjs" stale experiments\/test-set\.json "\$TODAY" "\$DAYS"/);
  assert.match(sh, /node "\$HERE\/runner\/test-set\.mjs" unused "\$PWD" \$FILES/, 'a reused module is kept');
  assert.match(sh, /select\(\.status == "added"\)/, 'only the files the scene\'s pull request added');
  assert.match(sh, /gh api -X POST "repos\/\$REPO\/pulls" -f title=/);
  assert.match(sh, /labels\[\]=runner-test/);
  assert.doesNotMatch(sh, /\/merge|git push/, 'it never merges, never pushes');
  assert.match(sh, /DAYS=\$\{TEST_SET_DAYS:-7\}/);  // the catalogue (sets brief, stage 1): the pruned scenes' stills go
  assert.match(sh, /node "\$HERE\/runner\/test-set\.mjs" stills "\$PWD" \$PAGES/, 'the stills of the pruned scenes');
  // the catalogue is not in git since #555: the prune neither makes nor writes it (it is made from the pruned tree
  // wherever it is served)
  assert.doesNotMatch(sh, /scene-catalogue\.mjs|contents\/experiments\/scenes\.json/, 'the prune does not touch the catalogue');
});

test('test-set.mjs stills and unused: the pruned scenes\' stills are listed; the catalogue is not a user of a file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-set-st-'));
  try {
    fs.mkdirSync(path.join(dir, 'experiments/stills'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'experiments/stills/35-cake.jpg'), 'x');
    fs.writeFileSync(path.join(dir, 'experiments/35-cake.mjs'), '');
    fs.writeFileSync(path.join(dir, 'experiments/scenes.json'), JSON.stringify({ scenes: [{ id: '35-cake', still: 'stills/35-cake.jpg', query: { s: '35-cake' } }] }) + ' experiments/35-cake.mjs');
    const cli = (...a) => spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), ...a], { encoding: 'utf8' });
    assert.equal(cli('stills', dir, 'scene.html:s=35-cake', 'scene.html:s=36-none', '24-page.html', 'scene.html:s=../x').stdout, 'experiments/stills/35-cake.jpg\n');
    assert.equal(cli('unused', dir, 'experiments/35-cake.mjs').stdout, 'remove\texperiments/35-cake.mjs\n', 'scenes.json naming it does not keep it');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// the user, 1 Dec evening (#427): a scene with a flash notice does not join the test set by itself
test('qaVerdict: a test-set merge needs the runner\'s qa-ready PASS on the tested commit, without a flash notice', () => {
  const sha = '0b759175fbde74f409ca87c76a9cec5f99ade919';
  const qa = (head, extra = '', verdict = 'PASS') => ({ body: `**qa-ready: ${verdict}** viz-423-2 on \`${head}\`: 15/15 gates\n\n${extra}qa/runner on the box.\n<!-- qa-ready viz-423-2 -->\n<!-- pi -->\n` });
  const testpr = { body: `**test-pr: PASS** on \`${sha}\`\n\n- tests: 900\n<!-- pi -->\n` };
  assert.deepEqual(T.qaVerdict([testpr, qa('0b75917')], sha), { ok: true, why: 'qa-ready PASS on 0b75917, no flash notice' });
  const notice = T.qaVerdict([qa('0b75917', '**Flash notice:** 61.9 % of a window [set]. General flash is report-only (#427): the user looks.\n\n')], sha);
  assert.equal(notice.ok, false);
  assert.match(notice.why, /^flash notice on 0b75917 \(61\.9 % of a window \[set\]\): the user looks before it merges$/);
  assert.match(T.qaVerdict([qa('0b75917', '', 'FAIL')], sha).why, /failed/);
  assert.match(T.qaVerdict([testpr], sha).why, /^no qa-ready result on 0b75917 yet/, 'test-pr\'s own comment (full sha) is not a qa-ready result');
  assert.match(T.qaVerdict([qa('7a5ea1f')], sha).why, /no qa-ready result on 0b75917/, 'another commit\'s result does not count');
  assert.equal(T.qaVerdict([qa('0b75917', '', 'FAIL'), qa('0b75917')], sha).ok, true, 'the newest result counts');
  assert.equal(T.qaVerdict(null, sha).ok, false);
  assert.equal(T.qaVerdict([qa('0b75917')], '').ok, false);
});

test('test-pr.sh asks qaVerdict before a test-set merge, with the PR\'s comments one JSON per line', () => {
  const sh = fs.readFileSync(SH, 'utf8');
  assert.match(sh, /--jq '\.\[\] \| \{body: \.body\} \| tojson'/);
  assert.match(sh, /node "\$HERE\/runner\/test-set\.mjs" qa "\$SHA" "\$TS_QA"/);
  assert.ok(sh.indexOf('test-set.mjs" qa ') < sh.indexOf('pulls/$PR/merge'), 'the qa check comes before the merge');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsqa-')), f = path.join(dir, 'c.jsonl');
  fs.writeFileSync(f, `${JSON.stringify({ body: 'hello' })}\nnot json\n${JSON.stringify({ body: '**qa-ready: PASS** viz-1-1 on `abcdef1`: 1/1 gates\n<!-- qa-ready viz-1-1 -->' })}\n`);
  const r = spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), 'qa', 'abcdef1234', f], { encoding: 'utf8' });
  assert.equal(r.stdout, 'yes\tqa-ready PASS on abcdef1, no flash notice\n');
});

test('holdVerdict: a PR on hold never merges by itself into the test set (the user, 29 Dec, #724)', () => {
  assert.equal(T.holdVerdict(['runner-test', 'qa-ready']).ok, true);
  assert.deepEqual(T.holdVerdict(['runner-test', 'hold']), { ok: false, why: 'the PR is on hold (it waits for the user): the user merges it' });
  assert.equal(T.holdVerdict(null).ok, false, 'labels that did not read refuse');
  assert.equal(T.holdVerdict([]).ok, true);
  // the CLI, as test-pr.sh calls it
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hold-')), f = path.join(dir, 'labels.txt');
  const cli = args => spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test-set.mjs'), 'hold', ...args], { encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(f, 'runner-test\nhold\n');
  assert.match(cli([f]), /^no\tthe PR is on hold/);
  fs.writeFileSync(f, 'runner-test\n');
  assert.match(cli([f]), /^yes\t/);
  assert.match(cli([path.join(dir, 'missing.txt')]), /^no\tthe PR's labels did not read/);
  fs.rmSync(dir, { recursive: true, force: true });
  // test-pr.sh asks before the qa-ready look and the merge
  const sh = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'test-pr.sh'), 'utf8');
  assert.ok(sh.indexOf('test-set.mjs" hold') > 0 && sh.indexOf('test-set.mjs" hold') < sh.indexOf('pulls/$PR/merge'), 'the hold check comes before the merge');
});
