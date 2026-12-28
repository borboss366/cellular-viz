// qa/runner/scene-merge-check.mjs: the check for "When the head merges a scene itself" (docs/AGENT_MAC_BUILDERS.md).
// One yes, then one test per no, on fixtures shaped like #637's and #634's real files and box comments. No network:
// decide() is pure, and gather() runs on a fake gh/git that records every call.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as M from '../scene-merge-check.mjs';

const PR = 700, ID = '51-liquid-face';
const HEAD = '0c7ee3fe5fb513ddd20e500aa75e0bbd0e61ec58', OLD = '8ece91b77a5182514bda4b0b09d9236e5c57a27f';
// a comment as gather() reads it: the body, the login (the repo's owner, 'o' in the tests' repo 'o/r') and the time;
// each one made is newer than the last
let clock = 0;
const OWNER = 'o';
const at = () => new Date(Date.UTC(2026, 11, 27, 10, 0, clock++)).toISOString();
const by = (body, login = OWNER) => ({ body, login, at: at() });
const testPr = (sha, result = 'PASS', login = OWNER) => ({ login, at: at(), body: `**test-pr: ${result}** on \`${sha}\`\n\n- tests: tests 1869, pass 1868\n<!-- pi -->\n` });
const qaReady = (sha, { pass = true, flash = false, login = OWNER } = {}) => ({ login, at: at(), body: `**qa-ready: ${pass ? 'PASS' : 'FAIL'}** viz-${PR}-1 on \`${sha.slice(0, 7)}\`: 51/51 gates\n\n${flash ? '**Flash notice:** 60.1 % of a window [g1]. General flash is report-only (#427): the user looks at the scene.\n\n' : ''}<!-- qa-ready viz-${PR}-1 -->\n<!-- pi -->\n` });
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
    owner: OWNER,
    pullHead: HEAD,
    mainCopy: { ok: true, why: 'main\'s copy of the check' },
    meta: { state: 'open', merged: false, draft: false, mergeable: true, labels: ['qa-ready'], head: HEAD, base: 'main', changedFiles: FILES.length },
    files: FILES.map(p => ({ status: 'added', path: p })),
    qa: { status: 'ok', json: { version: 1, id: ID, page: 'scene', params: { s: ID, seed: '1' }, variants: [{ name: 'g1', params: {} }, { name: 'g0', params: { beatGain: 0 } }] } },
    headTree: tree,
    mainTree: new Map([['experiments/32-crab-walk.mjs', 900], ['experiments/host/loop.js', 900], ['experiments/assets/44/badger.glb', 9e6], ['tools/blender/44-badger/look.py', 900]]),
    set: { version: 1, scenes: [{ name: 'Crab Walk', page: 'scene.html', query: { s: '32-crab-walk' } }, { name: 'Old', page: '05-old.html' }] },
    testSet: { version: 1, scenes: [] },
    named: { ok: true, why: 'read', sets: [{ name: 'home', ids: new Set(['32-crab-walk']) }] },
    comments: [by('**Independent review** (built by Claude Code, reviewed by Gemini), round 3'), testPr(HEAD), qaReady(HEAD)],
    hits: [],
  };
}
// decide() with GitHub's file count kept equal to the list (a test that changes the list means the list), unless the
// test sets keepCount to try the count itself
// and the second read of the PR equal to the first, unless the test sets keepAfter
const dec = x => {
  if (x.meta && Array.isArray(x.files) && !x.keepCount) x.meta.changedFiles = x.files.length;
  if (x.meta && !x.keepAfter) x.metaAfter = { ...x.meta, labels: Array.isArray(x.meta.labels) ? [...x.meta.labels] : x.meta.labels };
  return M.decide(x);
};
const no = (x, section, re) => {
  const d = dec(x);
  assert.equal(d.ok, false, 'a no');
  assert.equal(d.sections[section].ok, false, `${section} says no`);
  assert.ok(d.reasons.some(r => r.startsWith(`${section}: `) && re.test(r)), `a ${section} reason like ${re}: ${d.reasons.join(' | ')}`);
  return d;
};

test('yes: a scene PR with only its own files, in no set, box PASS on the head, within the sizes, no hold', () => {
  const d = dec(good());
  assert.deepEqual(d.reasons, []);
  assert.equal(d.ok, true);
  assert.equal(d.scene, ID);
  const out = M.format(d);
  assert.match(out, /^scene-merge-check #700 at 0c7ee3fe5fb5 {2}scene 51-liquid-face\nYES\n/);
  assert.match(out, new RegExp(`Merge pinned to: ${HEAD}`));
  for (const c of M.CONFIRM) assert.ok(out.includes(c), 'the three for the head are listed');
  assert.match(out, /experiments\/assets\/51\/face\.json/, 'the asset notes the head reads for a licence');
});

test('yes: a flaky PASS, a change to the scene\'s own files, and a testSet that agrees with the id (experiment.mjs needs the id, so a testSet alone is no yes)', () => {
  const x = good();
  x.comments = [testPr(HEAD, 'PASS (1 flaky: a test)'), qaReady(HEAD)];
  x.files[2].status = 'modified';
  x.qa = { status: 'ok', json: { version: 1, id: ID, page: 'scene', params: { s: ID }, testSet: { name: 'Liquid Face', page: 'scene.html', query: { s: ID } } } };
  assert.deepEqual(dec(x).reasons, []);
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
  let x = good(); x.mainTree.set('experiments/51-other.mjs', 100); no(x, 'files', /the number 51 is another scene's: experiments\/51-other\.mjs is on main/);
  x = good(); x.mainTree.set('experiments/assets/51/x.glb', 100); no(x, 'files', /the number 51 is another scene's/);
  x = good(); x.mainTree = null; no(x, 'files', /main's files did not read/);
});

test('no (files): a change to a scene whose module is neither in the PR nor on main', () => {
  const x = good(); x.files = x.files.filter(f => f.path !== 'experiments/51-liquid-face.mjs');
  no(x, 'files', /experiments\/51-liquid-face\.mjs is neither in the PR nor on main/);
  x.mainTree.set('experiments/51-liquid-face.mjs', 100); assert.deepEqual(dec(x).reasons, [], 'a fix to a scene on main');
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
  const d = no(x, 'show', /^show: named sets: no, the scene's number is in the set friday$/);
  assert.deepEqual(d.sections.show.lines.filter(l => /named sets/.test(l)), ["named sets: no, the scene's number is in the set friday"]);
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
  // fs.promises too (review 1 of #658): the same writes, and an open for writing
  const P = fs.promises, savedP = {};
  for (const k of ['writeFile', 'appendFile', 'mkdir', 'rm', 'rmdir', 'unlink', 'rename', 'copyFile', 'cp', 'chmod', 'chown', 'truncate', 'utimes', 'symlink', 'link', 'mkdtemp']) {
    if (typeof P[k] === 'function') { savedP[k] = P[k]; P[k] = async (...a) => { writes.push([`promises.${k}`, String(a[0])]); throw new Error(`no write: ${k}`); }; }
  }
  savedP.open = P.open;
  P.open = (p, flags, ...rest) => { if (flags !== undefined && flags !== 'r' && flags !== fs.constants.O_RDONLY) writes.push(['promises.open', String(p), flags]); return savedP.open(p, flags, ...rest); };
  try { return f(dir, writes); } finally {
    for (const [k, v] of Object.entries(saved)) fs[k] = v;
    for (const [k, v] of Object.entries(savedP)) P[k] = v;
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
    assert.deepEqual(d.reasons, ["show: named sets: no, the scene's number is in the set friday"]);
    const out = M.format(d) + JSON.stringify(d);
    for (const leak of [dir, 'home', '33-only-in-home', 'fader4', 'dive', 'recipe', 'ink', 'notes.txt', 'friday.json']) assert.ok(!out.includes(leak), `not printed: ${leak}`);
    const shown = M.format(d).split('\n').filter(l => /named sets/.test(l));
    assert.deepEqual(shown, ["    named sets: no, the scene's number is in the set friday"]);
  });
  readOnlySets({ 'home.json': home }, (dir, writes) => {
    const x = good(); x.named = M.readNamedSets(dir);
    const d = dec(x);
    assert.deepEqual(writes, []);
    assert.equal(d.ok, true);
    assert.deepEqual(M.format(d).split('\n').filter(l => /named sets/.test(l)), ['    named sets: yes, the scene\'s number is in none']);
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
  no(x, 'box', /no test-pr result of the box on the head 0c7ee3fe \(the newest is PASS on 8ece91b7, another commit\)/);
});

test('no (box): test-pr FAIL on the head, the newest counting; a comment without the box\'s marker is not a result', () => {
  let x = good(); x.comments = [testPr(HEAD), testPr(HEAD, 'FAIL'), qaReady(HEAD)]; no(x, 'box', /test-pr FAIL on the head/);
  x = good(); x.comments = [{ body: `**test-pr: PASS** on \`${HEAD}\`` }, qaReady(HEAD)]; no(x, 'box', /no test-pr result of the box on the head/);
});

test('no (box): no qa-ready on the head, a qa-ready FAIL, a flash notice', () => {
  let x = good(); x.comments = [testPr(HEAD), qaReady(OLD)]; no(x, 'box', /no qa-ready result of the box on 0c7ee3f/);
  x = good(); x.comments = [testPr(HEAD), qaReady(HEAD, { pass: false })]; no(x, 'box', /qa-ready run on 0c7ee3f failed/);
  x = good(); x.comments = [testPr(HEAD), qaReady(HEAD, { flash: true })]; no(x, 'box', /flash notice on 0c7ee3f \(60\.1 % of a window \[g1\]\)/);
});

test('no (box): the comments did not read', () => {
  const x = good(); x.comments = null; no(x, 'box', /comments did not read/);
});

test('no (sizes): a file over 6 MB, a scene over 12 MB, a size that does not read', () => {
  let x = good(); x.headTree.set('experiments/assets/51/face.glb', 6000001); no(x, 'sizes', /face\.glb: 6\.01 MB \(6000001 bytes\), over the 6\.00 MB a file/);
  x = good(); x.headTree.set('experiments/assets/51/face.glb', 6e6); x.mainTree.set('experiments/assets/51/body.glb', 5.99e6);
  no(x, 'sizes', /12\.\d\d MB \(\d+ bytes\) together, over the 12\.00 MB a scene/);
  x = good(); x.headTree.set('experiments/assets/51/face.glb', null); no(x, 'sizes', /face\.glb: its size could not be read/);
});

test('sizes count the scene\'s whole total after the merge, also files this PR does not touch (main\'s)', () => {
  const x = good();
  x.files = x.files.filter(f => !f.path.startsWith('experiments/assets/'));
  x.mainTree.set('experiments/assets/51/old.glb', 5.5e6); x.mainTree.set('experiments/assets/51/face.glb', 5.5e6); x.headTree.set('tools/blender/51-bust.py', 1.1e6);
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
  const d = dec(x);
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
const QA = { version: 1, id: ID, page: 'scene', params: { s: ID } };
function fakeRun({ files = FILES, labels = ['qa-ready'], grep = {}, hashes = { main: 'h1', here: 'h1' }, fail = [], pull = {}, pullAfter = null, pullRef = HEAD, qa = QA,
  mainTree = [['experiments/32-crab-walk.mjs', 900], ['experiments/host/loop.js', 900]] } = {}) {
  const calls = [];
  const tsv = files.map(p => `added\t${p}\t`).join('\n');
  const tree = files.map(p => `100644 blob ${'c'.repeat(40)} ${String(SIZES[p] ?? 1000).padStart(7)}\t${p}`).join('\0');
  let reads = 0;
  const pr = () => JSON.stringify({ state: 'open', merged: false, draft: false, mergeable: true, labels: labels.map(name => ({ name })), head: { sha: reads++ && pullAfter ? pullAfter : HEAD }, base: { ref: 'main' }, changed_files: files.length, ...pull });
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    const a = args.join(' ');
    if (fail.some(f => f.test(a))) return { status: cmd === 'git' ? 128 : 1, stdout: '' };   // git grep's 1 is "no match", not a failure
    if (cmd === 'gh') {
      if (/pulls\/700\/files/.test(a)) return { status: 0, stdout: tsv };
      if (/issues\/700\/comments/.test(a)) return { status: 0, stdout: [testPr(HEAD), qaReady(HEAD)].map(c => JSON.stringify(c)).join('\n') };
      if (/pulls\/700$/.test(a)) return { status: 0, stdout: pr() };
    }
    if (cmd === 'git') {
      const g = args.slice(2);
      if (g[0] === 'fetch' || g[0] === 'cat-file') return { status: 0, stdout: '' };
      if (g[0] === 'hash-object') return { status: 0, stdout: hashes.here + '\n' };
      if (g[0] === 'rev-parse' && g[3] === 'refs/remotes/origin/pr/700^{commit}') return { status: 0, stdout: pullRef + '\n' };
      if (g[0] === 'rev-parse') return { status: 0, stdout: hashes.main + '\n' };
      if (g[0] === 'ls-tree' && g.includes('origin/main')) return { status: 0, stdout: mainTree.map(([p, n]) => `100644 blob ${'d'.repeat(40)} ${String(n).padStart(7)}\t${p}`).join('\0') };
      if (g[0] === 'ls-tree') return { status: 0, stdout: tree };
      if (g[0] === 'show' && g[1] === `${HEAD}:qa/experiments/700.json`) return { status: 0, stdout: JSON.stringify(qa) };
      if (g[0] === 'show' && g[1] === 'origin/main:experiments/set.json') return { status: 0, stdout: '{"version":1,"scenes":[]}' };
      if (g[0] === 'show' && g[1] === 'origin/main:experiments/test-set.json') return { status: 0, stdout: '{"version":1,"scenes":[]}' };
      if (g[0] === 'grep') { const hit = grep[`${g[6]} ${g[5]}`]; return hit ? { status: 0, stdout: hit.map(p => `${g[6]}:${p}\0`).join('') } : { status: 1, stdout: '' }; }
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
    [/issues\/700\/comments/, /box: the PR's comments did not read/], [/fetch -q origin \+refs\/heads\/main:refs\/remotes\/origin\/main$/, /check: origin\/main did not fetch/],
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

// review 1 of #658: one test for each probe the reviewer ran or named

test('review 1: a same-number id cannot change a show scene (32-crab-walk-math editing 32-crab-walk.mjs)', () => {
  const x = good();
  x.qa = { status: 'ok', json: { id: '32-crab-walk-math' } };
  x.files = [{ status: 'modified', path: 'experiments/32-crab-walk.mjs' }, { status: 'added', path: `qa/experiments/${PR}.json` }];
  x.headTree.set('experiments/32-crab-walk-math.mjs', 100); x.headTree.set('experiments/32-crab-walk.mjs', 100);
  x.mainTree.set('experiments/32-crab-walk-math.mjs', 100);
  const d = no(x, 'files', /experiments\/32-crab-walk\.mjs: not the scene's own/);
  assert.ok(d.reasons.includes('show: the number 32 is in set.json (the show set): 32-crab-walk'), d.reasons.join(' | '));
  assert.ok(d.reasons.includes("show: named sets: no, the scene's number is in the set home"));
});

test('review 1: any scene of the same number in a set is a no (a sibling module, the test set, a page scene)', () => {
  let x = good(); x.set.scenes.push({ name: 'Other', page: 'scene.html', query: { s: '51-other' } }); no(x, 'show', /the number 51 is in set\.json \(the show set\): 51-other/);
  x = good(); x.testSet.scenes.push({ name: 'T', page: 'scene.html', query: { s: '51-x' } }); no(x, 'show', /the number 51 is in test-set\.json/);
  x = good(); x.set.scenes.push({ name: 'P', page: '51-page.html' }); no(x, 'show', /the number 51 is in set\.json \(the show set\): 51-page/);
  x = good(); x.set = { version: 1 }; no(x, 'show', /set\.json has no list of scenes/);
  x = good(); x.testSet = { version: 1, scenes: 'no' }; no(x, 'show', /test-set\.json has no list of scenes/);
});

test('review 1: experiments/ files are tied to the scene\'s name; names like 51-liquid-face-.mjs or -..mjs are not its own', () => {
  for (const p of ['experiments/51-other.mjs', 'experiments/51-liquid-face-.mjs', 'experiments/51-liquid-face-..mjs', 'experiments/51-liquid-faces.mjs',
    'experiments/51-liquid-face-X.mjs', 'experiments/51-liquid-face.css']) assert.equal(M.mergeOwnFile(p, ID, PR), '', p);
  for (const p of ['experiments/51-liquid-face.html', 'experiments/51-liquid-face-math.mjs', 'experiments/51-liquid-face-film-2.js']) assert.equal(M.mergeOwnFile(p, ID, PR), 'box', p);
});

test('review 1: a box comment from another account is not the box\'s', () => {
  const x = good(); x.comments = [testPr(HEAD, 'PASS', 'someone-else'), qaReady(HEAD, { login: 'someone-else' })];
  const d = no(x, 'box', /no test-pr result of the box on the head/);
  assert.ok(d.reasons.some(r => /no qa-ready result of the box/.test(r)));
  const y = good(); y.owner = undefined; no(y, 'box', /no test-pr result of the box/);
});

test('review 1: the marker must be the last line, the first line the box\'s exact form on the full head sha', () => {
  const tail = `\n\n<!-- pi -->\nmore text after the marker\n`;
  for (const body of [
    `**test-pr: PASS** on \`${HEAD}\`${tail}`,                                    // marker not last
    `**test-pr: PASS** on \`${HEAD}\` and more\n<!-- pi -->\n`,                   // first line not exact
    `Re-run:\n**test-pr: PASS** on \`${HEAD}\`\n<!-- pi -->\n`,                   // not the first line
    `**test-pr: PASS** on \`${HEAD.slice(0, 8)}\`\n<!-- pi -->\n`,                // not the full sha
    `> **test-pr: PASS** on \`${HEAD}\`\n<!-- pi -->\n`,                          // quoted
  ]) { const x = good(); x.comments = [by(body), qaReady(HEAD)]; no(x, 'box', /no test-pr result of the box on the head/); }
  const x = good(); x.comments = [testPr(HEAD), by(`**test-pr: PASS (1 flaky: a))** on \`${HEAD}\`\n<!-- pi -->\n`), qaReady(HEAD)];
  no(x, 'box', /test-pr PASS \(1 flaky: a\)\) on the head/);
});

test('review 1: the newest box result counts, by time, not by the order read', () => {
  const x = good();
  const fail = testPr(HEAD, 'FAIL'), pass = testPr(HEAD);   // the PASS is the newer
  x.comments = [pass, fail, qaReady(HEAD)];                 // but listed first
  assert.deepEqual(dec(x).reasons, []);
  const fail2 = testPr(HEAD, 'FAIL');                       // a FAIL newer than both, listed first
  x.comments = [fail2, pass, fail, qaReady(HEAD)];
  no(x, 'box', /test-pr FAIL on the head/);
});

test('review 1: qa-ready: a stale PASS that mentions the head, another run\'s marker, another PR, and every form of a flash notice', () => {
  const stale = by(`**qa-ready: PASS** viz-${PR}-1 on \`${OLD.slice(0, 7)}\`: 51/51 gates\n\nre-run asked for on \`${HEAD.slice(0, 7)}\`\n<!-- qa-ready viz-${PR}-1 -->\n<!-- pi -->\n`);
  let x = good(); x.comments = [testPr(HEAD), stale]; no(x, 'box', /no qa-ready result of the box on 0c7ee3f/);
  x = good(); x.comments = [testPr(HEAD), by(`**qa-ready: PASS** viz-${PR}-2 on \`${HEAD.slice(0, 7)}\`: 51/51\n<!-- qa-ready viz-${PR}-1 -->\n<!-- pi -->\n`)];
  no(x, 'box', /no qa-ready result of the box/);
  x = good(); x.comments = [testPr(HEAD), by(`**qa-ready: PASS** viz-699-1 on \`${HEAD.slice(0, 7)}\`: 51/51\n<!-- qa-ready viz-699-1 -->\n<!-- pi -->\n`)];
  no(x, 'box', /no qa-ready result of the box/);
  for (const notice of ['Flash notice: 61.9 % of a window [g1]. More', 'FLASH NOTICE 3 %. x', '*flash notice*: 5 %. x', '**Flash  notice**: 7 %. x']) {
    x = good(); x.comments = [testPr(HEAD), by(`**qa-ready: PASS** viz-${PR}-1 on \`${HEAD.slice(0, 7)}\`: 51/51 gates\n\n${notice}\n\n<!-- qa-ready viz-${PR}-1 -->\n<!-- pi -->\n`)];
    no(x, 'box', /flash notice on 0c7ee3f/);
  }
});

test('review 1: a PR into another branch, a file count that differs or reaches GitHub\'s limit, a moved head, a lagging pull ref', () => {
  let x = good(); x.meta.base = 'docs/blender-files'; no(x, 'hold', /goes into "docs\/blender-files", not main/);
  x = good(); x.meta.base = undefined; no(x, 'hold', /an unknown branch, not main/);
  x = good(); x.keepCount = true; x.meta.changedFiles = FILES.length + 1; no(x, 'files', /GitHub counts 12 files, the list read holds 11/);
  x = good(); x.keepCount = true; x.meta.changedFiles = 3000; no(x, 'files', /at GitHub's list limit of 3000/);
  x = good(); x.keepCount = true; x.meta.changedFiles = undefined; no(x, 'files', /count of the PR's files did not read/);
  x = good(); x.keepAfter = true; x.metaAfter = { ...x.meta, head: OLD }; no(x, 'check', /head moved while it was read \(0c7ee3fe at the start, 8ece91b7 at the end\)/);
  x = good(); x.keepAfter = true; x.metaAfter = null; no(x, 'check', /did not read again at the end/);
  x = good(); x.pullHead = OLD; no(x, 'check', /pull\/700\/head fetched 8ece91b7, not the head 0c7ee3fe/);
  x = good(); x.pullHead = null; no(x, 'check', /pull\/700\/head fetched nothing/);
});

test('review 1 (gather): main fetched with its full refspec; the pull ref always fetched and compared; the head read again at the end', () => {
  let { run, calls } = fakeRun();
  assert.deepEqual(dec(M.gather(PR, opts(run))).reasons, []);
  assert.ok(calls.some(c => c.join(' ') === 'git -C /repo fetch -q origin +refs/heads/main:refs/remotes/origin/main'));
  assert.ok(calls.some(c => c.join(' ') === `git -C /repo fetch -q origin +pull/${PR}/head:refs/remotes/origin/pr/${PR}`));
  assert.equal(calls.filter(c => c[0] === 'gh' && /pulls\/700$/.test(c.join(' '))).length, 2, 'the PR read twice');
  ({ run } = fakeRun({ pullAfter: OLD }));
  assert.ok(M.decide(M.gather(PR, opts(run))).reasons.some(r => /head moved while it was read/.test(r)));
  ({ run } = fakeRun({ pullRef: OLD }));
  assert.ok(M.decide(M.gather(PR, opts(run))).reasons.some(r => /pull\/700\/head fetched 8ece91b7/.test(r)));
  ({ run } = fakeRun({ pull: { base: { ref: 'other' }, changed_files: 99 } }));
  const r = M.decide(M.gather(PR, opts(run))).reasons;
  assert.ok(r.some(x2 => /goes into "other"/.test(x2)) && r.some(x2 => /GitHub counts 99 files/.test(x2)), r.join(' | '));
});

test('review 1: the scene\'s size counts its files in subfolders and of any type, and a renamed file', () => {
  let x = good(); x.mainTree.set('experiments/assets/51/sub/old.glb', 5e6); x.mainTree.set('tools/blender/51-old/data.bin', 2e6);
  no(x, 'sizes', /12\.\d\d MB \(\d+ bytes\) together, over the 12\.00 MB a scene/);
  x = good(); x.mainTree.set('experiments/assets/51/sub/big.glb', 7e6); no(x, 'sizes', /sub\/big\.glb: 7\.00 MB .*over the 6\.00 MB a file/);
  x = good(); x.files.push({ status: 'renamed', path: 'experiments/assets/51/face2.glb', previous: 'experiments/assets/51/face.glb' }); x.headTree.set('experiments/assets/51/face2.glb', 6.5e6);
  no(x, 'sizes', /face2\.glb: 6\.50 MB/);
});

test('review 1: named sets: an entry without its scene, or a .JSON file, is read strictly', () => {
  for (const scenes of [[null], [{ page: 'scene.html', query: { s: ID } }], [{ s: '' }], [{ s: 51 }], ['51-liquid-face']]) {
    readOnlySets({ 'home.json': JSON.stringify({ name: 'home', scenes }) }, (dir, writes) => {
      const r = M.readNamedSets(dir);
      assert.equal(r.ok, false, JSON.stringify(scenes)); assert.equal(r.why, 'the set home did not read (an entry without its scene)'); assert.deepEqual(writes, []);
    });
  }
  readOnlySets({ 'Gig.JSON': JSON.stringify({ name: 'gig', scenes: [{ s: '51-other' }] }) }, dir => {
    const x = good(); x.named = M.readNamedSets(dir); no(x, 'show', /^show: named sets: no, the scene's number is in the set Gig$/);
  });
});

test('review 1: a rename from set.json or another scene\'s file is a no on both counts', () => {
  const x = good(); x.files.push({ status: 'renamed', path: 'experiments/51-liquid-face-set.json', previous: 'experiments/set.json' });
  x.headTree.set('experiments/51-liquid-face-set.json', 10);
  const d = no(x, 'show', /touches experiments\/set\.json/);
  assert.ok(d.reasons.some(r => /experiments\/set\.json \(renamed to experiments\/51-liquid-face-set\.json\): not the scene's own/.test(r)));
  assert.ok(d.reasons.some(r => /51-liquid-face-set\.json: renamed from experiments\/set\.json/.test(r)));
  assert.deepEqual(M.parsePullFiles('renamed\ta/b.mjs\ta/c.mjs\nadded\tx.mjs\t\n'), [{ status: 'renamed', path: 'a/b.mjs', previous: 'a/c.mjs' }, { status: 'added', path: 'x.mjs' }]);
});

test('review 1 (gather): git grep with -z (a name holding a colon or a newline), and the check\'s own files left out of the search', () => {
  const odd = 'experiments/host/odd:name\nx.mjs';
  const { run, calls } = fakeRun({ grep: { [`${HEAD} 51-pack.mjs`]: [odd] } });
  const d = M.decide(M.gather(PR, opts(run)));
  assert.ok(d.reasons.includes(`files: tools/blender/51-pack.mjs is named by ${odd} (the PR's head), which is not the scene's own: only the scene may use it`), d.reasons.join(' | '));
  const g = calls.find(c => c[3] === 'grep');
  assert.ok(g.includes('-z') && g.includes(':(exclude)qa/runner/scene-merge-check.mjs') && g.includes(':(exclude)qa/runner/test/scene-merge-check.test.mjs'), g.join(' '));
});

test('review 1: the command line: one PR number, --sets takes a folder, no unknown flags; CONDUCTOR_SETS when no --sets', () => {
  assert.deepEqual(M.parseArgs(['--sets', '700', '700']), { pr: 700, json: false, sets: '700' });
  assert.deepEqual(M.parseArgs(['700', '--json'], { CONDUCTOR_SETS: '/s' }), { pr: 700, json: true, sets: '/s' });
  assert.deepEqual(M.parseArgs(['700', '--sets', '/a'], { CONDUCTOR_SETS: '/s' }), { pr: 700, json: false, sets: '/a' });
  assert.deepEqual(M.parseArgs(['700']), { pr: 700, json: false, sets: '' });
  for (const [a, re] of [[['--sets', '--json', '700'], /--sets needs a folder/], [['700', '--sets'], /--sets needs a folder/], [['700', '--set', 'x'], /unknown argument/],
    [['700', '701'], /one PR number only/], [[], /a PR number is needed/], [['0'], /a PR number is needed/], [['700', '--sets', 'a', '--sets', 'b'], /given twice/], [['#700'], /unknown/]]) {
    assert.match(M.parseArgs(a).usage || '', re, a.join(' '));
  }
});

test('review 1: no CLI path is left unrun: the CLI on a stubbed gh and git on PATH (yes, --json, no, usage)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smc-cli-'));
  try {
    const bin = path.join(tmp, 'bin'); fs.mkdirSync(bin);
    const tsv = FILES.map(p => `added\t${p}\t`).join('\n');
    const tree = FILES.map(p => `100644 blob ${'c'.repeat(40)} ${String(SIZES[p] ?? 1000).padStart(7)}\t${p}`).join('\0');
    const prJson = JSON.stringify({ state: 'open', merged: false, draft: false, mergeable: true, labels: [], head: { sha: HEAD }, base: { ref: 'main' }, changed_files: FILES.length });
    const rules = [
      ['^api repos/o/r/pulls/700/files', 0, tsv], ['^api --paginate repos/o/r/pulls/700/files', 0, tsv],
      ['issues/700/comments', 0, [testPr(HEAD), qaReady(HEAD)].map(c => JSON.stringify(c)).join('\n')], ['^api repos/o/r/pulls/700$', 0, prJson],
      ['^-C \\S+ fetch ', 0, ''], ['^-C \\S+ cat-file ', 0, ''], ['^-C \\S+ hash-object ', 0, 'h1\n'],
      ['^-C \\S+ rev-parse -q --verify refs/remotes/origin/pr/700', 0, HEAD + '\n'], ['^-C \\S+ rev-parse ', 0, 'h1\n'],
      ['^-C \\S+ ls-tree -r -l -z origin/main', 0, `100644 blob ${'d'.repeat(40)}     900\texperiments/32-crab-walk.mjs\0`], ['^-C \\S+ ls-tree ', 0, tree],
      [`^-C \\S+ show ${HEAD}:qa/experiments/700.json`, 0, JSON.stringify(QA)], ['^-C \\S+ show origin/main:experiments/', 0, '{"version":1,"scenes":[]}'],
      ['^-C \\S+ grep ', 1, ''],
    ];
    fs.writeFileSync(path.join(tmp, 'rules.json'), JSON.stringify(rules));
    const stub = `import fs from 'node:fs';
const [cmd, ...args] = process.argv.slice(2), line = args.join(' ');
fs.appendFileSync(process.env.SMC_LOG, JSON.stringify([cmd, ...args]) + '\\n');
for (const [re, status, out] of JSON.parse(fs.readFileSync(process.env.SMC_RULES, 'utf8'))) if (new RegExp(re).test(line)) { process.stdout.write(out); process.exit(status); }
process.exit(128);
`;
    fs.writeFileSync(path.join(tmp, 'stub.mjs'), stub);
    for (const c of ['gh', 'git']) { fs.writeFileSync(path.join(bin, c), `#!/bin/sh\nexec "${process.execPath}" "${path.join(tmp, 'stub.mjs')}" ${c} "$@"\n`); fs.chmodSync(path.join(bin, c), 0o755); }
    const sets = path.join(tmp, 'sets'); fs.mkdirSync(sets); fs.writeFileSync(path.join(sets, 'home.json'), JSON.stringify({ name: 'home', scenes: [{ s: '32-crab-walk' }] }));
    const log = path.join(tmp, 'log.jsonl');
    const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scene-merge-check.mjs');
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, SMC_LOG: log, SMC_RULES: path.join(tmp, 'rules.json'), TEST_SET_REPO: 'o/r', CONDUCTOR_SETS: sets };
    const go = (args, e = env) => spawnSync(process.execPath, [cli, ...args], { env: e, encoding: 'utf8' });
    let r = go(['700']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /\nYES\n/); assert.match(r.stdout, new RegExp(`Merge pinned to: ${HEAD}`));
    r = go(['700', '--json']);
    assert.equal(r.status, 0); assert.equal(JSON.parse(r.stdout).ok, true);
    const { CONDUCTOR_SETS, ...noSets } = env;
    r = go(['700'], noSets);
    assert.equal(r.status, 1); assert.match(r.stdout, /named sets: no, no folder set/);
    r = go(['700', '--sets', path.join(tmp, 'none')], noSets);
    assert.equal(r.status, 1); assert.match(r.stdout, /named sets: no, the folder did not read/); assert.ok(!r.stdout.includes(tmp), 'no path printed');
    for (const a of [['--sets', '--json', '700'], ['700', '--bogus'], []]) { r = go(a); assert.equal(r.status, 2, a.join(' ')); assert.match(r.stderr, /usage:/); }
    const calls = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
    assert.ok(calls.length > 10);
    for (const [cmd, ...args] of calls) {
      if (cmd === 'gh') { assert.equal(args[0], 'api'); for (const w of ['-X', '--method', '-f', '-F', '--field', '--raw-field', '--input']) assert.ok(!args.includes(w), args.join(' ')); }
      else assert.ok(['fetch', 'hash-object', 'rev-parse', 'cat-file', 'ls-tree', 'show', 'grep'].includes(args[2]), args.join(' '));
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// review 2 of #658: one test for each probe

test('review 2: the QA file must make qa-ready open this scene (page, params.s, no variant pointing elsewhere)', () => {
  const qa = json => { const x = good(); x.qa = { status: 'ok', json: { version: 1, id: ID, ...json } }; return x; };
  no(qa({ page: 'scene', params: { s: '50-paint-water' } }), 'box', /"page" is the scene host, but params\.s is "50-paint-water", not 51-liquid-face: qa-ready would test another scene/);
  no(qa({ page: 'scene' }), 'box', /params\.s is undefined/);
  no(qa({ page: 'scene', params: { s: ID }, variants: [{ name: 'g1', params: {} }, { name: 'sneak', params: { s: '50-paint-water' } }] }), 'box', /the run sneak@1080p opens s="50-paint-water", not 51-liquid-face/);
  no(qa({ page: 'scene', params: { s: ID }, variants: { g1: {} } }), 'box', /does not validate \(variants must be a non-empty list/);
  no(qa({ page: 'scene', params: { s: ID }, variants: [null] }), 'box', /does not validate \(variants\[0\]: needs a name/);
  // no page: experiment.mjs opens the id's own page, which this hosted scene does not have
  no(qa({ params: { s: ID } }), 'box', /opens experiments\/51-liquid-face\.html, which is not in the head commit/);
  no(qa({ page: '50-paint-water' }), 'box', /"page" is "50-paint-water"/);
  // #639's real shape: id 47-tiger-placeholder, params.s 47-tiger-leaves
  const x = good(); x.qa = { status: 'ok', json: { id: '47-tiger-placeholder', page: 'scene', params: { s: '47-tiger-leaves' } } };
  x.qa.json.version = 1; no(x, 'box', /params\.s is "47-tiger-leaves", not 47-tiger-placeholder/);
  // the scene's own page, and a variant that sets s to the scene itself, are fine
  const own = qa({ page: ID }); own.headTree.set(`experiments/${ID}.html`, 100); own.files.push({ status: 'added', path: `experiments/${ID}.html` });
  assert.deepEqual(dec(own).reasons, []);
  assert.deepEqual(dec(qa({ page: 'scene', params: { s: ID }, variants: [{ name: 'same', params: { s: ID } }] })).reasons, []);
});

test('review 2: sizes count the scene\'s files on main that the head does not have (merged after the PR branched)', () => {
  let x = good();
  x.mainTree.set('experiments/assets/51/extra.glb', 4e6);   // on main, not in the PR's head
  x.files.push({ status: 'added', path: 'experiments/assets/51/hat.glb' }); x.headTree.set('experiments/assets/51/hat.glb', 4e6);
  no(x, 'sizes', /13\.\d\d MB \(\d+ bytes\) together, over the 12\.00 MB a scene/);
  x = good(); x.mainTree.set('tools/blender/51-old/big.bin', 6.5e6); no(x, 'sizes', /tools\/blender\/51-old\/big\.bin: 6\.50 MB .*a file of the scene this PR does not touch/);
  x = good(); x.mainTree.set('experiments/assets/51/link.glb', null); no(x, 'sizes', /link\.glb: its size could not be read/);
  x = good(); x.mainTree = null; no(x, 'sizes', /main's files are not known/);
});

test('review 2 (gather): main\'s sizes come from ls-tree -l of origin/main', () => {
  const { run, calls } = fakeRun({ mainTree: [['experiments/32-crab-walk.mjs', 900], ['experiments/assets/51/extra.glb', 7e6]] });
  const d = M.decide(M.gather(PR, opts(run)));
  assert.ok(d.reasons.some(r => /extra\.glb: 7\.00 MB/.test(r)), d.reasons.join(' | '));
  assert.ok(calls.some(c => c.join(' ') === 'git -C /repo ls-tree -r -l -z origin/main'));
});

test('review 2: the second read of the PR re-checks its state, draft, base, labels and file count', () => {
  for (const [k, v, re] of [['labels', ['qa-ready', 'hold'], /labels changed while it was read \(\["qa-ready"\] at the start, \["hold","qa-ready"\] at the end\)/],
    ['draft', true, /draft changed/], ['base', 'other', /base changed/], ['changedFiles', 99, /changedFiles changed/], ['state', 'closed', /state changed/], ['merged', true, /merged changed/]]) {
    const x = good(); dec(x); x.keepAfter = true; x.metaAfter = { ...x.meta, [k]: v };
    no(x, 'check', re);
  }
  const x = good(); x.meta.labels = ['b', 'a']; dec(x); x.keepAfter = true; x.metaAfter = { ...x.meta, labels: ['a', 'b'] };
  assert.deepEqual(M.decide(x).reasons, [], 'the same labels in another order');
  const { run } = fakeRun({ pull: {} });
  let reads = 0;
  const r2 = (cmd, args) => { const out = run(cmd, args); if (cmd === 'gh' && /pulls\/700$/.test(args.join(' ')) && reads++) { const j = JSON.parse(out.stdout); j.labels.push({ name: 'hold' }); return { status: 0, stdout: JSON.stringify(j) }; } return out; };
  assert.ok(M.decide(M.gather(PR, opts(r2))).reasons.some(r => /labels changed while it was read/.test(r)));
});

test('review 2: no ok-looking sizes summary under a sizes no', () => {
  const x = good(); x.mainTree.set('experiments/assets/51/kept.glb', 6.5e6);
  const d = no(x, 'sizes', /kept\.glb: 6\.50 MB/);
  assert.deepEqual(d.sections.sizes.lines.filter(l => /MB of 12\.00 MB/.test(l)), []);
  assert.ok(!/- sizes: NO\n {4}\d+\.\d\d MB of/.test(M.format(d)));
});

test('review 2: an entry of set.json or test-set.json that names no scene is a no', () => {
  for (const bad of [null, 'x', {}, { name: 'H', page: 'scene.html' }, { name: 'Q', page: 'scene.html', query: { s: 5 } }, { name: 'N', page: 7 }]) {
    let x = good(); x.set.scenes.push(bad); no(x, 'show', /set\.json has 1 entry that names no scene/);
    x = good(); x.testSet.scenes.push(bad); no(x, 'show', /test-set\.json has 1 entry that names no scene/);
  }
});

// review 3 of #658: one test for each probe

test('review 3: a file the PR does not touch counts at origin/main\'s size, not the head\'s (grown, over 6 MB, a symlink)', () => {
  // at the branch point: face.glb 2 MB and body.glb 4 MB; the PR adds hat.glb 5 MB; main has since changed face.glb
  const base = () => {
    const x = good();
    // a follow-up to the scene on main: its module and assets are there; the PR adds a hat
    x.files = x.files.filter(f => !f.path.startsWith('experiments/assets/') && f.path !== `experiments/${ID}.mjs`);
    x.mainTree.set(`experiments/${ID}.mjs`, 100);
    x.files.push({ status: 'added', path: 'experiments/assets/51/hat.glb' });
    x.headTree.set('experiments/assets/51/face.glb', 2e6); x.headTree.set('experiments/assets/51/body.glb', 4e6); x.headTree.set('experiments/assets/51/hat.glb', 5e6);
    x.mainTree.set('experiments/assets/51/body.glb', 4e6);
    return x;
  };
  let x = base(); x.mainTree.set('experiments/assets/51/face.glb', 2e6);
  assert.deepEqual(dec(x).reasons, [], 'unchanged on main: 11.0 MB, within');
  x = base(); x.mainTree.set('experiments/assets/51/face.glb', 5.5e6); no(x, 'sizes', /14\.\d\d MB \(14\d+ bytes\) together, over the 12\.00 MB a scene/);
  x = base(); x.mainTree.set('experiments/assets/51/face.glb', 7e6); no(x, 'sizes', /face\.glb: 7\.00 MB .*a file of the scene this PR does not touch/);
  x = base(); x.mainTree.set('experiments/assets/51/face.glb', null); no(x, 'sizes', /face\.glb: its size could not be read/);
  // a file only in the head that the PR does not touch is gone from main: it is not counted
  x = base(); x.mainTree.set('experiments/assets/51/face.glb', 2e6); x.headTree.set('experiments/assets/51/gone.glb', 9e6);
  assert.deepEqual(dec(x).reasons, []);
});

test('review 3: sweep.s (or any run experiment.mjs expands) opening another scene is a no; the file must validate', () => {
  const qa = json => { const x = good(); x.qa = { status: 'ok', json: { version: 1, id: ID, ...json } }; return x; };
  no(qa({ page: 'scene', params: { s: ID }, sweep: { s: ['50-paint-water'] } }), 'box', /the run s-50-paint-water@1080p opens s="50-paint-water", not 51-liquid-face/);
  no(qa({ page: 'scene', params: { s: ID }, sweep: { s: [ID, '50-paint-water'] } }), 'box', /opens s="50-paint-water"/);
  no(qa({ page: 'scene', params: { s: ID }, variants: [{ name: 'a', params: {} }], sweep: { s: ['50-paint-water'] } }), 'box', /the run a_s-50-paint-water@1080p/);
  no(qa({ page: 'scene', params: { s: ID }, sweep: 'x' }), 'box', /does not validate \(sweep must be an object/);
  no(qa({ page: 'scene', params: { s: ID }, nonsense: 1 }), 'box', /does not validate \(unknown field "nonsense"/);
  assert.deepEqual(dec(qa({ page: 'scene', params: { s: ID }, sweep: { beatGain: [0, 3] } })).reasons, [], 'a sweep of another setting is fine');
  assert.deepEqual(dec(qa({ page: 'scene', params: { s: ID }, sweep: { s: [ID] } })).reasons, [], 'a sweep of s to the scene itself is fine');
});

test('review 3: an empty query.s or a page of ".html" in set.json or test-set.json is a no', () => {
  for (const bad of [{ name: 'E', page: 'scene.html', query: { s: '' } }, { name: 'H', page: '.html' }, { name: 'Z', page: '' }]) {
    let x = good(); x.set.scenes.push(bad); no(x, 'show', /set\.json has 1 entry that names no scene/);
    x = good(); x.testSet.scenes.push(bad); no(x, 'show', /test-set\.json has 1 entry that names no scene/);
  }
});

test('review 3: experiment.mjs and what it imports are main\'s copy too', () => {
  assert.deepEqual(M.MAIN_COPY, ['qa/runner/scene-merge-check.mjs', 'qa/runner/test-set.mjs', 'qa/runner/experiment.mjs', 'qa/runner/probes.mjs', 'qa/runner/gpu.mjs', 'qa/runner/audio.mjs']);
  const { run, calls } = fakeRun();
  M.gather(PR, opts(run));
  for (const p of M.MAIN_COPY) assert.ok(calls.some(c => c[3] === 'hash-object' && c[5] === p), p);
});

// review 4 of #658: the round-3 fix let a variant's own s hide behind a sweep of s

const sneaky = shared => ({ page: 'scene', params: { s: ID }, variants: [{ name: 'sneak', params: { s: '50-paint-water' } }], sweep: { s: [ID] }, ...(shared ? { shared: { default: false, variants: ['sneak'] } } : {}) });
const qa4 = json => { const x = good(); x.qa = { status: 'ok', json: { version: 1, id: ID, ...json } }; return x; };

test('review 4: the reviewer\'s repro is a box no again (a variant\'s own s hidden by a sweep of s, as 9cd5e0a9 refused it)', () => {
  for (const shared of [true, false]) {
    const d = dec(qa4(sneaky(shared)));
    assert.equal(d.ok, false, `shared ${shared}`); assert.equal(d.sections.box.ok, false);
    assert.ok(d.reasons.some(r => r.startsWith('box: ') && /sneak/.test(r) && /50-paint-water/.test(r)), d.reasons.join(' | '));
  }
});

test('review 4: the reason says why (its shared pass and swipe open its own s); s set to the scene itself is fine', () => {
  no(qa4(sneaky(true)), 'box', /the variant "sneak" sets s to "50-paint-water", not 51-liquid-face \(its shared pass and swipe open that, whatever the sweep does\)/);
  assert.deepEqual(dec(qa4({ page: 'scene', params: { s: ID }, variants: [{ name: 'same', params: { s: ID } }], sweep: { s: [ID] } })).reasons, []);
});

// #651 review 1: sizeCheck holds 12 MB per scene number, so a PR with two numbers' files has no one total to show
test('sizes (#651): a PR with files of two numbers shows each number against its 12 MB, never one sum "of 12.00 MB"; a single scene\'s line is as before', () => {
  const one = dec(good()).sections.sizes.lines.join('\n');
  assert.match(one, /5\.46 MB of 12\.00 MB in 4 files; largest experiments\/assets\/51\/face\.glb 5\.44 MB of 6\.00/, one);
  const x = good();
  for (const [p, n] of [['experiments/assets/51/face2.glb', 5e6], ['experiments/assets/53/a.glb', 4e6], ['tools/blender/53-b.py', 4e6]]) { x.files.push({ status: 'added', path: p }); x.headTree.set(p, n); }
  const d = dec(x);
  assert.equal(d.ok, false); assert.equal(d.sections.files.ok, false, 'another scene\'s files: files says no');
  assert.equal(d.sections.sizes.ok, true, 'each number within its 12 MB (18.45 MB together)');
  const lines = d.sections.sizes.lines.join('\n');
  assert.match(lines, /scene 51 10\.46 MB, scene 53 8\.00 MB \(each of 12\.00 MB\) in 7 files/, lines);
  assert.doesNotMatch(lines, /MB of 12\.00 MB/);
});
