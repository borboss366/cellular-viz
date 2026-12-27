// qa/runner/scene-merge-check.mjs: the check for "When the head merges a scene itself" (docs/AGENT_MAC_BUILDERS.md).
// One yes, then one test per no, on fixtures shaped like #637's and #634's real files and box comments. No network:
// decide() is pure, and gather() runs on a fake gh/git that records every call.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as M from '../scene-merge-check.mjs';

const PR = 700, ID = '51-liquid-face';
const HEAD = '0c7ee3fe5fb513ddd20e500aa75e0bbd0e61ec58', OLD = '8ece91b77a5182514bda4b0b09d9236e5c57a27f';
const testPr = (sha, result = 'PASS') => ({ body: `**test-pr: ${result}** on \`${sha}\`\n\n- tests: tests 1869, pass 1868\n<!-- pi -->\n` });
const qaReady = (sha, { pass = true, flash = false } = {}) => ({ body: `**qa-ready: ${pass ? 'PASS' : 'FAIL'}** viz-${PR}-1 on \`${sha.slice(0, 7)}\`: 51/51 gates\n\n${flash ? '**Flash notice:** 60.1 % of a window [g1]. General flash is report-only (#427): the user looks at the scene.\n\n' : ''}<!-- qa-ready viz-${PR}-1 -->\n<!-- pi -->\n` });
const FILES = [
  'docs/scenes/51-liquid-face.md', 'experiments/51-liquid-face-math.mjs', 'experiments/51-liquid-face.mjs',
  'experiments/assets/51/face.glb', 'experiments/assets/51/face.json', 'experiments/stills/51-liquid-face.jpg',
  `qa/experiments/${PR}.json`, 'qa/runner/test/fixtures/liquid-face51-metronome.json', 'qa/runner/test/liquid-face51.test.mjs',
  'tools/blender/51-bust.py', 'tools/blender/51-pack.mjs',
];
const SIZES = { 'experiments/assets/51/face.glb': 5430540, 'experiments/assets/51/face.json': 2556, 'tools/blender/51-bust.py': 8926, 'tools/blender/51-pack.mjs': 8107 };

/** a PR the check says yes to; each test changes one thing */
function good() {
  const tree = new Map(FILES.map(p => [p, SIZES[p] ?? 1000]));
  tree.set('experiments/set.json', 900); tree.set('experiments/host/loop.js', 900);
  return {
    pr: PR,
    mainCopy: { ok: true, why: 'main\'s copy of the check' },
    meta: { state: 'open', merged: false, draft: false, mergeable: true, labels: ['qa-ready'], head: HEAD },
    files: FILES.map(p => ({ status: 'added', path: p })),
    qa: { status: 'ok', json: { version: 1, id: ID, page: 'scene' } },
    headTree: tree,
    mainFiles: ['experiments/32-crab-walk.mjs', 'experiments/host/loop.js', 'experiments/assets/44/badger.glb', 'tools/blender/44-badger/look.py'],
    set: { version: 1, scenes: [{ name: 'Crab Walk', page: 'scene.html', query: { s: '32-crab-walk' } }, { name: 'Old', page: '05-old.html' }] },
    testSet: { version: 1, scenes: [] },
    named: { ok: true, why: 'read', sets: [{ name: 'home', ids: new Set(['32-crab-walk']) }] },
    comments: [{ body: '**Independent review** (built by Claude Code, reviewed by Gemini), round 3' }, testPr(HEAD), qaReady(HEAD)],
    hits: [],
  };
}
const no = (x, section, re) => {
  const d = M.decide(x);
  assert.equal(d.ok, false, 'a no');
  assert.equal(d.sections[section].ok, false, `${section} says no`);
  assert.ok(d.reasons.some(r => r.startsWith(`${section}: `) && re.test(r)), `a ${section} reason like ${re}: ${d.reasons.join(' | ')}`);
  return d;
};

test('yes: a scene PR with only its own files, in no set, box PASS on the head, within the sizes, no hold', () => {
  const d = M.decide(good());
  assert.deepEqual(d.reasons, []);
  assert.equal(d.ok, true);
  assert.equal(d.scene, ID);
  const out = M.format(d);
  assert.match(out, /^scene-merge-check #700 at 0c7ee3fe5fb5 {2}scene 51-liquid-face\nYES\n/);
  assert.match(out, new RegExp(`Merge pinned to: ${HEAD}`));
  for (const c of M.CONFIRM) assert.ok(out.includes(c), 'the three for the head are listed');
  assert.match(out, /experiments\/assets\/51\/face\.json/, 'the asset notes the head reads for a licence');
});

test('yes: a flaky PASS, a change to the scene\'s own files, and the scene found through testSet (#640\'s way)', () => {
  const x = good();
  x.comments = [testPr(HEAD, 'PASS (1 flaky: a test)'), qaReady(HEAD)];
  x.files[2].status = 'modified';
  x.qa = { status: 'ok', json: { version: 1, page: 'scene', testSet: { name: 'Liquid Face', page: 'scene.html', query: { s: ID } } } };
  assert.deepEqual(M.decide(x).reasons, []);
});

test('mergeOwnFile: the box\'s list, the wider list, and near misses (tied to the scene\'s number and name)', () => {
  for (const p of FILES.filter(p => !/51-pack|fixtures/.test(p))) assert.equal(M.mergeOwnFile(p, ID, PR), 'box', p);
  assert.equal(M.mergeOwnFile('qa/runner/test/badger51-glb.test.mjs', ID, PR), 'box');
  assert.equal(M.mergeOwnFile('tools/blender/51-liquid-face/look.py', ID, PR), 'box');
  assert.equal(M.mergeOwnFile('tools/blender/51-pack.mjs', ID, PR), 'wider');
  assert.equal(M.mergeOwnFile('qa/runner/test/fixtures/liquid-face51-metronome.json', ID, PR), 'wider');
  for (const p of [
    'experiments/52-falling-leaves.mjs', 'experiments/host/loop.js', 'experiments/set.json', 'experiments/test-set.json',
    'experiments/stills/52-falling-leaves.jpg', 'experiments/assets/52/leaves.jpg', 'experiments/assets/51/deep/x.glb',
    'qa/experiments/701.json', 'qa/runner/test/test-set.test.mjs', 'qa/runner/test/crabwalk32.test.mjs',
    'qa/runner/test/fixtures/crabwalk32-x.json', 'qa/runner/test/fixtures/liquid-face51/x.json', 'qa/runner/test/fixtures/catalogue.mjs',
    'tools/blender/52-pack.mjs', 'tools/blender/common.py', 'tools/blender/51-pack.sh', 'tools/blender/51-x/../../y.py',
    'docs/scenes/52-falling-leaves.md', 'docs/TEAMS.md', 'qa/runner/test-set.mjs', 'experiments/51-x/y.mjs',
  ]) assert.equal(M.mergeOwnFile(p, ID, PR), '', p);
});

test('no (files): a file that is not the scene\'s own, named', () => {
  const x = good(); x.files.push({ status: 'modified', path: 'experiments/host/loop.js' });
  no(x, 'files', /experiments\/host\/loop\.js: not the scene's own/);
});

test('no (files): another scene\'s still or asset', () => {
  const x = good(); x.files.push({ status: 'added', path: 'experiments/stills/52-falling-leaves.jpg' }, { status: 'added', path: 'experiments/assets/52/a.jpg' });
  const d = no(x, 'files', /52-falling-leaves\.jpg: not the scene's own/);
  assert.ok(d.reasons.some(r => /assets\/52\/a\.jpg/.test(r)), 'both named');
});

test('no (files): a removed or renamed file, even the scene\'s own', () => {
  const x = good(); x.files[1].status = 'removed'; x.files[2].status = 'renamed';
  const d = no(x, 'files', /51-liquid-face-math\.mjs: removed/);
  assert.ok(d.reasons.some(r => /51-liquid-face\.mjs: renamed/.test(r)));
});

test('no (files): a wider-list file named by a file that is not the scene\'s own (host, runner, another scene)', () => {
  const x = good();
  x.hits = [{ path: 'tools/blender/51-pack.mjs', by: 'qa/runner/test-pr.mjs', where: 'main' }, { path: 'qa/runner/test/fixtures/liquid-face51-metronome.json', by: 'experiments/52-falling-leaves.mjs', where: 'the PR\'s head' }];
  const d = no(x, 'files', /51-pack\.mjs is named by qa\/runner\/test-pr\.mjs \(main\)/);
  assert.ok(d.reasons.some(r => /named by experiments\/52-falling-leaves\.mjs \(the PR's head\)/.test(r)));
});

test('no (files): the trees could not be searched for the wider list', () => {
  const x = good(); x.hits = null;
  no(x, 'files', /could not search the trees/);
});

test('no (files): no QA file, a QA file that is not JSON, no scene in it, two scenes in it, a bad name', () => {
  for (const [qa, re] of [
    [{ status: 'missing' }, /qa\/experiments\/700\.json is not in the PR's head/],
    [{ status: 'bad' }, /did not read as JSON/],
    [{ status: 'ok', json: { version: 1 } }, /names no scene/],
    [{ status: 'ok', json: { id: ID, testSet: { query: { s: '52-falling-leaves' } } } }, /name two scenes/],
    [{ status: 'ok', json: { id: '../x' } }, /not a scene name/],
  ]) { const x = good(); x.qa = qa; no(x, 'files', re); }
});

test('no (files): the scene\'s module is not in the head commit', () => {
  const x = good(); x.headTree.delete('experiments/51-liquid-face.mjs');
  no(x, 'files', /experiments\/51-liquid-face\.mjs, the scene's module, is not in the head commit/);
});

test('no (files): a new scene under a number another scene has on main (test-set.mjs numberTaken)', () => {
  let x = good(); x.mainFiles.push('experiments/51-other.mjs'); no(x, 'files', /the number 51 is another scene's: experiments\/51-other\.mjs is on main/);
  x = good(); x.mainFiles.push('experiments/assets/51/x.glb'); no(x, 'files', /the number 51 is another scene's/);
  x = good(); x.mainFiles = null; no(x, 'files', /main's files did not read/);
});

test('no (files): a change to a scene whose module is neither in the PR nor on main', () => {
  const x = good(); x.files = x.files.filter(f => f.path !== 'experiments/51-liquid-face.mjs');
  no(x, 'files', /experiments\/51-liquid-face\.mjs is neither in the PR nor on main/);
  x.mainFiles.push('experiments/51-liquid-face.mjs'); assert.deepEqual(M.decide(x).reasons, [], 'a fix to a scene on main');
});

test('no (files): a symlink or a submodule, or a file not in the head commit', () => {
  let x = good(); x.headTree.set('experiments/51-liquid-face-math.mjs', null); no(x, 'files', /51-liquid-face-math\.mjs: not a plain file/);
  x = good(); x.headTree.delete('docs/scenes/51-liquid-face.md'); no(x, 'files', /51-liquid-face\.md: not in the head commit/);
});

test('no (files): the list of files did not read, or is empty', () => {
  let x = good(); x.files = null; no(x, 'files', /did not read/);
  x = good(); x.files = []; no(x, 'files', /changes no files/);
});

test('no (show): set.json or test-set.json touched', () => {
  const x = good(); x.files.push({ status: 'modified', path: 'experiments/set.json' }, { status: 'modified', path: 'experiments/test-set.json' });
  const d = no(x, 'show', /touches experiments\/set\.json/);
  assert.ok(d.reasons.includes('show: the PR touches experiments/test-set.json (the test set)'));
});

test('no (show): the scene is in set.json (hosted, or as a page), or in test-set.json', () => {
  let x = good(); x.set.scenes.push({ name: 'LF', page: 'scene.html', query: { s: ID } }); no(x, 'show', /is in set\.json/);
  x = good(); x.set.scenes.push({ name: 'LF', page: `${ID}.html` }); no(x, 'show', /is in set\.json/);
  x = good(); x.testSet.scenes.push({ name: 'LF', page: 'scene.html', query: { s: ID } }); no(x, 'show', /is in test-set\.json/);
});

test('no (show): the scene is in a named set; the line names the set and nothing else', () => {
  const x = good(); x.named.sets.push({ name: 'friday', ids: new Set([ID]) });
  const d = no(x, 'show', /^show: named sets: no, the scene is in the set friday$/);
  assert.deepEqual(d.sections.show.lines.filter(l => /named sets/.test(l)), ['named sets: no, the scene is in the set friday']);
});

test('no (show): no folder set, a folder or a set that does not read; main\'s set files do not read', () => {
  let x = good(); x.named = M.readNamedSets(''); no(x, 'show', /^show: named sets: no, no folder set \(--sets <dir> or CONDUCTOR_SETS\)$/);
  const gone = path.join(os.tmpdir(), 'no-such-sets-folder-' + process.pid);
  x = good(); x.named = M.readNamedSets(gone); const d = no(x, 'show', /^show: named sets: no, the folder did not read$/);
  assert.ok(!M.format(d).includes(gone), 'the folder\'s path is never printed');
  x = good(); x.set = null; no(x, 'show', /set\.json did not read/);
  x = good(); x.testSet = null; no(x, 'show', /test-set\.json did not read/);
});

/** a sets folder like the stage's (<name>.json), made read-only; f(dir) runs with every fs write spied on */
function readOnlySets(files, f) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smc-sets-'));
  for (const [n, text] of Object.entries(files)) if (text === null) fs.mkdirSync(path.join(dir, n)); else fs.writeFileSync(path.join(dir, n), text);
  for (const n of fs.readdirSync(dir)) fs.chmodSync(path.join(dir, n), files[n] === null ? 0o555 : 0o444);
  fs.chmodSync(dir, 0o555);
  const before = fs.readdirSync(dir).map(n => [n, fs.statSync(path.join(dir, n)).mtimeMs]);
  const writes = [], saved = {};
  const WRITE = ['writeFileSync', 'writeFile', 'appendFileSync', 'appendFile', 'writeSync', 'write', 'mkdirSync', 'mkdir', 'rmSync', 'rm', 'rmdirSync',
    'unlinkSync', 'unlink', 'renameSync', 'rename', 'copyFileSync', 'copyFile', 'cpSync', 'chmodSync', 'chmod', 'chownSync', 'truncateSync',
    'utimesSync', 'symlinkSync', 'linkSync', 'createWriteStream', 'mkdtempSync'];
  for (const k of WRITE) if (typeof fs[k] === 'function') { saved[k] = fs[k]; fs[k] = (...a) => { writes.push([k, String(a[0])]); throw new Error(`no write: ${k}`); }; }
  for (const k of ['openSync', 'open']) {
    saved[k] = fs[k];
    fs[k] = (p, flags, ...rest) => { if (flags !== undefined && flags !== 'r' && flags !== fs.constants.O_RDONLY) writes.push([k, String(p), flags]); return saved[k](p, flags, ...rest); };
  }
  try { return f(dir, writes); } finally {
    for (const [k, v] of Object.entries(saved)) fs[k] = v;
    assert.deepEqual(fs.readdirSync(dir).map(n => [n, fs.statSync(path.join(dir, n)).mtimeMs]), before, 'the folder is as it was');
    fs.chmodSync(dir, 0o755); fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('named sets: read only (the folder read-only, every fs write spied on: none is called); the output holds yes or no and the name', () => {
  const home = JSON.stringify({ name: 'home', scenes: [{ s: '33-only-in-home', map: { fader4: 'dive' } }] });
  const friday = JSON.stringify({ name: 'friday', scenes: [{ s: ID, options: { recipe: 'ink' } }] });
  readOnlySets({ 'home.json': home, 'friday.json': friday, 'notes.txt': 'not a set' }, (dir, writes) => {
    // the whole check, through gather (the CLI's path) with the real reader on the folder
    const { run } = fakeRun();
    const d = M.decide(M.gather(PR, { run, repo: 'o/r', root: '/repo', setsDir: dir }));
    assert.deepEqual(writes, [], 'no write call');
    assert.deepEqual(d.reasons, ['show: named sets: no, the scene is in the set friday']);
    const out = M.format(d) + JSON.stringify(d);
    for (const leak of [dir, 'home', '33-only-in-home', 'fader4', 'dive', 'recipe', 'ink', 'notes.txt', 'friday.json']) assert.ok(!out.includes(leak), `not printed: ${leak}`);
    const shown = M.format(d).split('\n').filter(l => /named sets/.test(l));
    assert.deepEqual(shown, ['    named sets: no, the scene is in the set friday']);
  });
  readOnlySets({ 'home.json': home }, (dir, writes) => {
    const x = good(); x.named = M.readNamedSets(dir);
    const d = M.decide(x);
    assert.deepEqual(writes, []);
    assert.equal(d.ok, true);
    assert.deepEqual(M.format(d).split('\n').filter(l => /named sets/.test(l)), ['    named sets: yes, the scene is in none']);
    assert.ok(!M.format(d).includes('home') && !M.format(d).includes('33-only'), 'a yes names no set');
  });
});

test('named sets: a set that does not read is a no, named by its set only', () => {
  for (const [text, re] of [['{', /^the set bad did not read$/], ['{"name":"bad"}', /^the set bad did not read \(no list of scenes\)$/], ['null', /did not read/]]) {
    readOnlySets({ 'home.json': JSON.stringify({ name: 'home', scenes: [] }), 'bad.json': text }, (dir, writes) => {
      const r = M.readNamedSets(dir);
      assert.equal(r.ok, false); assert.match(r.why, re); assert.deepEqual(writes, []);
    });
  }
  readOnlySets({ 'odd.json': null }, (dir, writes) => {
    assert.match(M.readNamedSets(dir).why, /^the set odd did not read$/); assert.deepEqual(writes, []);
  });
});

test('no (box): no test-pr result on the head, only a PASS on an older commit', () => {
  const x = good(); x.comments = [testPr(OLD), qaReady(HEAD)];
  no(x, 'box', /no test-pr result on the head 0c7ee3fe \(the newest is PASS on 8ece91b7, an older commit\)/);
});

test('no (box): test-pr FAIL on the head, the newest counting; a comment without the box\'s marker is not a result', () => {
  let x = good(); x.comments = [testPr(HEAD), testPr(HEAD, 'FAIL'), qaReady(HEAD)]; no(x, 'box', /test-pr FAIL on the head/);
  x = good(); x.comments = [{ body: `**test-pr: PASS** on \`${HEAD}\`` }, qaReady(HEAD)]; no(x, 'box', /no test-pr result on the head/);
});

test('no (box): no qa-ready on the head, a qa-ready FAIL, a flash notice', () => {
  let x = good(); x.comments = [testPr(HEAD), qaReady(OLD)]; no(x, 'box', /no qa-ready result on 0c7ee3f/);
  x = good(); x.comments = [testPr(HEAD), qaReady(HEAD, { pass: false })]; no(x, 'box', /qa-ready run on 0c7ee3f failed/);
  x = good(); x.comments = [testPr(HEAD), qaReady(HEAD, { flash: true })]; no(x, 'box', /flash notice on 0c7ee3f \(60\.1 % of a window \[g1\]\)/);
});

test('no (box): the comments did not read', () => {
  const x = good(); x.comments = null; no(x, 'box', /comments did not read/);
});

test('no (sizes): a file over 6 MB, a scene over 12 MB, a size that does not read', () => {
  let x = good(); x.headTree.set('experiments/assets/51/face.glb', 6000001); no(x, 'sizes', /face\.glb: 6\.01 MB \(6000001 bytes\), over the 6\.00 MB a file/);
  x = good(); x.headTree.set('experiments/assets/51/face.glb', 6e6); x.headTree.set('experiments/assets/51/body.glb', 5.99e6);
  no(x, 'sizes', /12\.\d\d MB \(\d+ bytes\) together, over the 12\.00 MB a scene/);
  x = good(); x.headTree.set('experiments/assets/51/face.glb', null); no(x, 'sizes', /face\.glb: its size could not be read/);
});

test('sizes count the scene\'s whole total in the head, also files this PR does not touch', () => {
  const x = good();
  x.files = x.files.filter(f => !f.path.startsWith('experiments/assets/'));
  x.headTree.set('experiments/assets/51/old.glb', 5.5e6); x.headTree.set('experiments/assets/51/face.glb', 5.5e6); x.headTree.set('tools/blender/51-bust.py', 1.1e6);
  no(x, 'sizes', /over the 12\.00 MB a scene/);
});

test('no (sizes): the head commit did not read', () => {
  const x = good(); x.headTree = null;
  no(x, 'sizes', /could not be read/); no(x, 'check', /did not read from git/);
});

test('no (hold): the hold label', () => {
  const x = good(); x.meta.labels.push('hold'); no(x, 'hold', /the label hold/);
});

test('no (hold): merged, closed, a draft, a conflict, mergeable not worked out yet, the PR did not read', () => {
  for (const [m, re] of [
    [{ merged: true, state: 'closed' }, /merged already/], [{ state: 'closed' }, /is closed, not open/], [{ draft: true }, /a draft/],
    [{ mergeable: false }, /does not merge cleanly/], [{ mergeable: null }, /ask again in a minute/], [{ labels: null }, /labels did not read/],
  ]) { const x = good(); Object.assign(x.meta, m); no(x, 'hold', re); }
  const x = good(); x.meta = null; no(x, 'hold', /did not read/); no(x, 'check', /head commit is not known/);
});

test('no (check): not main\'s copy of the check', () => {
  const x = good(); x.mainCopy = { ok: false, why: 'not main\'s copy of the check: qa/runner/test-set.mjs differs' };
  no(x, 'check', /not main's copy/);
  const y = good(); y.mainCopy = undefined; no(y, 'check', /could not tell/);
});

test('every reason at once: three nos are all listed, not the first only', () => {
  const x = good();
  x.files.push({ status: 'added', path: 'docs/TEAMS.md' }); x.meta.labels.push('hold'); x.comments = [testPr(HEAD), qaReady(HEAD, { flash: true })];
  const d = M.decide(x);
  assert.deepEqual(['files', 'box', 'hold'].map(k => d.sections[k].ok), [false, false, false]);
  assert.equal(d.reasons.length, 3, d.reasons.join(' | '));
  assert.match(M.format(d), /\nNO\n[\s\S]*docs\/TEAMS\.md[\s\S]*flash notice[\s\S]*the label hold[\s\S]*the user decides/);
});

test('parseTree: plain files with sizes; a symlink or a submodule is a size that does not read', () => {
  const t = M.parseTree(`100644 blob ${'a'.repeat(40)} 5430540\texperiments/assets/51/face.glb\u0000160000 commit ${'b'.repeat(40)}       -\tvendor/x\u0000120000 blob ${'d'.repeat(40)}      20\texperiments/assets/51/link.glb\u0000100755 blob ${'e'.repeat(40)}      9\ttools/blender/51-run.sh\0`);
  assert.equal(t.get('experiments/assets/51/link.glb'), null);
  assert.equal(t.get('tools/blender/51-run.sh'), 9);
  assert.equal(t.get('experiments/assets/51/face.glb'), 5430540);
  assert.equal(t.get('vendor/x'), null);
});

// gather() on a fake gh/git: what it reads, and that it only reads
function fakeRun({ files = FILES, labels = ['qa-ready'], grep = {}, hashes = { main: 'h1', here: 'h1' }, fail = [] } = {}) {
  const calls = [];
  const tsv = files.map(p => `added\t${p}`).join('\n');
  const tree = files.map(p => `100644 blob ${'c'.repeat(40)} ${String(SIZES[p] ?? 1000).padStart(7)}\t${p}`).join('\0');
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    const a = args.join(' ');
    if (fail.some(f => f.test(a))) return { status: cmd === 'git' ? 128 : 1, stdout: '' };   // git grep's 1 is "no match", not a failure
    if (cmd === 'gh') {
      if (/pulls\/700\/files/.test(a)) return { status: 0, stdout: tsv };
      if (/issues\/700\/comments/.test(a)) return { status: 0, stdout: [testPr(HEAD), qaReady(HEAD)].map(c => JSON.stringify(c)).join('\n') };
      if (/pulls\/700$/.test(a)) return { status: 0, stdout: JSON.stringify({ state: 'open', merged: false, draft: false, mergeable: true, labels: labels.map(name => ({ name })), head: { sha: HEAD } }) };
    }
    if (cmd === 'git') {
      const g = args.slice(2);
      if (g[0] === 'fetch' || g[0] === 'cat-file') return { status: 0, stdout: '' };
      if (g[0] === 'hash-object') return { status: 0, stdout: hashes.here + '\n' };
      if (g[0] === 'rev-parse') return { status: 0, stdout: hashes.main + '\n' };
      if (g[0] === 'ls-tree' && g.includes('--name-only')) return { status: 0, stdout: ['experiments/32-crab-walk.mjs', 'experiments/host/loop.js'].join('\0') };
      if (g[0] === 'ls-tree') return { status: 0, stdout: tree };
      if (g[0] === 'show' && g[1] === `${HEAD}:qa/experiments/700.json`) return { status: 0, stdout: JSON.stringify({ id: ID }) };
      if (g[0] === 'show' && g[1] === 'origin/main:experiments/set.json') return { status: 0, stdout: '{"version":1,"scenes":[]}' };
      if (g[0] === 'show' && g[1] === 'origin/main:experiments/test-set.json') return { status: 0, stdout: '{"version":1,"scenes":[]}' };
      if (g[0] === 'grep') { const hit = grep[`${g[5]} ${g[4]}`]; return hit ? { status: 0, stdout: hit.map(p => `${g[5]}:${p}`).join('\n') } : { status: 1, stdout: '' }; }
    }
    return { status: 128, stdout: '' };
  };
  return { run, calls };
}
const named = () => ({ ok: true, why: '0 read', sets: [] });
const opts = run => ({ run, repo: 'o/r', root: '/repo', setsDir: 'x', readSets: named });

test('gather: reads the PR through gh GETs and git objects only, and the result is a yes', () => {
  const { run, calls } = fakeRun({ grep: { [`origin/main liquid-face51-metronome.json`]: ['qa/runner/test/liquid-face51.test.mjs'] } });
  const d = M.decide(M.gather(PR, opts(run)));
  assert.deepEqual(d.reasons, []);
  for (const [cmd, ...args] of calls) {
    if (cmd === 'gh') {
      assert.equal(args[0], 'api');
      for (const w of ['-X', '--method', '-f', '-F', '--field', '--raw-field', '--input']) assert.ok(!args.includes(w), `gh never writes: ${args.join(' ')}`);
    } else {
      assert.equal(cmd, 'git');
      assert.ok(['fetch', 'hash-object', 'rev-parse', 'cat-file', 'ls-tree', 'show', 'grep'].includes(args[2]), `a git read: ${args.join(' ')}`);
      assert.ok(!['checkout', 'switch', 'worktree', 'merge', 'push', 'reset'].includes(args[2]));
    }
  }
  assert.ok(calls.some(c => c[0] === 'git' && c[3] === 'grep' && c.includes(HEAD)), 'the head tree is searched');
  assert.ok(calls.some(c => c[0] === 'git' && c[3] === 'grep' && c.includes('origin/main')), 'main\'s tree is searched');
});

test('gather: a wider-list file named by the runner in the head tree is a no, named', () => {
  const { run } = fakeRun({ grep: { [`${HEAD} 51-pack.mjs`]: ['qa/runner/test-pr-blender.mjs', 'tools/blender/51-bust.py'] } });
  const d = M.decide(M.gather(PR, opts(run)));
  assert.deepEqual(d.reasons, ['files: tools/blender/51-pack.mjs is named by qa/runner/test-pr-blender.mjs (the PR\'s head), which is not the scene\'s own: only the scene may use it']);
});

test('gather: what does not read is a no (the PR, its files, its comments, main\'s copy, a failed grep)', () => {
  for (const [f, re] of [
    [/pulls\/700$/, /hold: the PR did not read from GitHub/], [/pulls\/700\/files/, /files: the PR's list of files did not read/],
    [/issues\/700\/comments/, /box: the PR's comments did not read/], [/fetch -q origin main$/, /check: origin\/main did not fetch/],
    [/^-C \/repo grep /, /files: could not search the trees/],
  ]) {
    const { run } = fakeRun({ fail: [f] });
    const d = M.decide(M.gather(PR, opts(run)));
    assert.equal(d.ok, false, String(f));
    assert.ok(d.reasons.some(r => re.test(r)), `${String(f)}: ${d.reasons.join(' | ')}`);
  }
  const { run } = fakeRun({ hashes: { here: 'h1', main: 'h2' } });
  assert.ok(M.decide(M.gather(PR, opts(run))).reasons.some(r => /not main's copy/.test(r)));
});
