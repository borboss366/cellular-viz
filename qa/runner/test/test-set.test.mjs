// The test set (the user, 29 Nov): qa/runner/test-set.mjs decides which PRs merge by themselves after the box's PASS
// (a scene PR that opts in with "testSet", touching scene files, its own QA file and scene tests only, never the show
// set) and writes test-set.json's new text; test-pr.sh merges pinned to the tested commit and adds the scene.
// Synthetic PRs here; the real set.json and test-set.json for the files' own checks. No GitHub, no browser.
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
const SH = path.join(ROOT, 'qa', 'test-pr.sh');

// a small world: the show set is 10-show.html -> 10-show.mjs -> 10-shared.mjs (and clock.js); 30-new is the PR's scene
const SET = { version: 1, scenes: [{ name: 'Show', page: '10-show.html' }] };
const FILES = {
  '10-show.html': '<script src="clock.js"></script><script type="module">import "./10-show.mjs";</script>',
  '10-show.mjs': "import { x } from './10-shared.mjs';",
  '10-shared.mjs': 'export const x = 1;',
  '20-other.mjs': 'export const y = 2;',
  'clock.js': '',
  '30-new.html': '<script type="module" src="./30-new.mjs"></script>',
  '30-new.mjs': "import { x } from './10-shared.mjs';",
};
const read = n => (n in FILES ? FILES[n] : null);
const QA = { version: 1, id: '30-new', testSet: { name: 'New', page: '30-new.html', query: { speedKnob: '2' } } };
const add = p => ({ status: 'added', path: p });
const mod = p => ({ status: 'modified', path: p });
const SCENE_PR = [add('experiments/30-new.html'), add('experiments/30-new.mjs'), add('qa/experiments/400.json'), add('qa/runner/test/new30.test.mjs')];
const run = (files, over = {}) => T.classify({ pr: 400, files, set: SET, qaJson: QA, read, readTest: () => null, validate: s => SetLib.validate(s), ...over });

test('test set: a new scene PR that opts in merges by itself; its entry comes from qa/experiments/<PR>.json', () => {
  assert.deepEqual(T.showFiles(SET, read), new Set(['10-show.html', 'clock.js', '10-show.mjs', '10-shared.mjs']), 'the show set, through its imports');
  const r = run(SCENE_PR);
  assert.equal(r.ok, true, JSON.stringify(r.reasons));
  assert.deepEqual(r.entry, { name: 'New', page: '30-new.html', query: { speedKnob: '2' } });
  // a later part of a test-set scene: its own files and its own test change
  const test2 = { main: "import '../../../experiments/30-new.mjs'", pr: "import '../../../experiments/30-new.mjs'; import '../../../experiments/20-other.mjs'" };
  const r2 = run([mod('experiments/30-new.mjs'), mod('experiments/20-other.mjs'), mod('qa/runner/test/new30.test.mjs'), mod('qa/experiments/400.json')], { readTest: (p, side) => test2[side] });
  assert.equal(r2.ok, true, JSON.stringify(r2.reasons));
});

test('test set: never by itself when the PR touches the show set, platform code, another QA file or a platform test, or removes a file', () => {
  const no = (files, re, over) => {
    const r = run(files, over);
    assert.equal(r.ok, false, `${files.map(f => f.path).join(', ')} merged by itself`);
    assert.match(r.reasons.join('; '), re);
  };
  no([...SCENE_PR, mod('experiments/set.json')], /experiments\/set\.json: not a scene file/);
  no([...SCENE_PR, mod('experiments/test-set.json')], /test-set\.json: not a scene file/);
  no([...SCENE_PR, mod('experiments/clock.js')], /clock\.js: not a scene file/);
  no([...SCENE_PR, add('experiments/lib/x.mjs')], /lib\/x\.mjs: not a scene file/);
  no([...SCENE_PR, mod('qa/runner/runner.mjs')], /runner\.mjs: not a scene file/);
  no([...SCENE_PR, mod('qa/test-pr.sh')], /test-pr\.sh: not a scene file/);
  no([...SCENE_PR, mod('beatd/core.py')], /not a scene file/);
  no([...SCENE_PR, mod('experiments/10-shared.mjs')], /10-shared\.mjs: part of the show set/, undefined);
  no([...SCENE_PR, mod('experiments/10-show.html')], /10-show\.html: part of the show set/);
  no([...SCENE_PR, add('qa/experiments/399.json')], /399\.json: not a scene file/);
  no([...SCENE_PR, { status: 'removed', path: 'experiments/20-other.mjs' }], /removed/);
  no([...SCENE_PR, { status: 'renamed', path: 'experiments/20-other2.mjs' }], /renamed/);
  no([...SCENE_PR, mod('qa/runner/test/scene-set.test.mjs')], /names no scene file|scene-set/, { readTest: () => "fs.readFileSync(path.join(EX, 'set.json'))" });
  no([...SCENE_PR, mod('qa/runner/test/clock.test.mjs')], /a changed test of clock\.js/, { readTest: () => "require('../../../experiments/clock.js')" });
  no([...SCENE_PR, mod('qa/runner/test/show.test.mjs')], /a changed test of 10-show\.mjs \(main\)/, { readTest: (p, side) => side === 'main' ? "import '../../../experiments/10-show.mjs'" : "import '../../../experiments/30-new.mjs'" });
  // the opt-in and the entry
  const r = run(SCENE_PR, { qaJson: { version: 1, id: '30-new' } });
  assert.deepEqual(r.reasons, ['not a test-set PR (no "testSet" in qa/experiments/400.json)'], 'no opt-in: one short line');
  assert.equal(run(SCENE_PR, { qaJson: null }).ok, false);
  assert.deepEqual(E.validate({ version: 1, id: '30-new', testSet: QA.testSet }).errors, [], 'the QA run takes a file with testSet');
  no(SCENE_PR, /is in set\.json/, { qaJson: { testSet: { name: 'Show', page: '10-show.html' } } });
  no(SCENE_PR, /no such page in the PR/, { qaJson: { testSet: { name: 'Gone', page: '31-gone.html' } } });
  no(SCENE_PR, /testSet\.page: a scene page/, { qaJson: { testSet: { name: 'X', page: 'clock-conductor.html' } } });
  no(SCENE_PR, /testSet\.name/, { qaJson: { testSet: { page: '30-new.html' } } });
  no(SCENE_PR, /testSet: query\.speed: must be a string/, { qaJson: { testSet: { name: 'New', page: '30-new.html', query: { speed: [1] } } } });
});

test('test-set.json: valid while empty, in set.json\'s layout, shares no page with set.json; adding a scene adds one line or replaces its own', () => {
  const file = fs.readFileSync(path.join(EX, 'test-set.json'), 'utf8');
  const ts = JSON.parse(file), set = JSON.parse(fs.readFileSync(path.join(EX, 'set.json'), 'utf8'));
  assert.deepEqual(SetLib.validate(ts, { allowEmpty: true }), []);
  assert.deepEqual(SetLib.validate({ version: 1, scenes: [] }), ['scenes: a list with at least one scene'], 'set.json still needs a scene');
  assert.equal(T.formatSet(ts), file, 'the file is in the layout the runner writes');
  assert.deepEqual(ts.defaults, set.defaults, 'the same defaults as the show set');
  const pages = new Set(set.scenes.map(s => s.page));
  for (const s of ts.scenes) assert.ok(!pages.has(s.page), `${s.page} is in both sets`);
  const one = T.addScene(ts, { name: 'New', page: '30-new.html', query: { speedKnob: '2' } });
  assert.equal(one.split('\n').length, file.split('\n').length + 2, 'the first scene opens the list');
  assert.match(one, /\n    \{ "name": "New", "page": "30-new\.html", "query": \{ "speedKnob": "2" \} \}\n  \]\n\}\n$/);
  const two = T.addScene(JSON.parse(one), { name: 'Next', page: '31-next.html' });
  assert.equal(two.split('\n').length, one.split('\n').length + 1, 'every next scene is one line');
  const again = JSON.parse(T.addScene(JSON.parse(two), { name: 'New 2', page: '30-new.html' }));
  assert.deepEqual(again.scenes.map(s => s.name), ['New 2', 'Next'], 'the same page again: replaced in place');
  assert.deepEqual(SetLib.validate(again), []);
});

test('set.html?set=test: reads test-set.json (empty is fine), the slots stay on set.json; without it set.json as before', async () => {
  const html = fs.readFileSync(path.join(EX, 'set.html'), 'utf8');
  assert.ok(/^[\x00-\x7f]*$/.test(html), 'ASCII only');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const page = async (search, body) => {
    const els = {}, el = id => (els[id] ||= { id, value: undefined, disabled: false, title: '', textContent: '', onclick: null, oninput: null, children: [], appendChild(c) { this.children.push(c); }, append(...c) { this.children.push(...c); } });
    const fetched = [];
    const win = {
      document: { getElementById: el, createElement: tag => ({ tag, textContent: '', className: '', children: [], appendChild(c) { this.children.push(c); }, append(...c) { this.children.push(...c); } }) },
      fetch: async url => { fetched.push(url); return { ok: true, json: async () => body }; },
      open: () => ({}), location: { search },
    };
    win.window = win; win.globalThis = win;
    const ctx = vm.createContext(win);
    vm.runInContext(fs.readFileSync(path.join(EX, 'set.js'), 'utf8'), ctx);
    vm.runInContext(inline[0], ctx);
    await new Promise(r => setImmediate(r));
    return { win, el, fetched };
  };
  const empty = JSON.parse(fs.readFileSync(path.join(EX, 'test-set.json'), 'utf8'));
  const t = await page('?set=test', empty);
  assert.deepEqual(t.fetched, ['test-set.json']);
  assert.equal(t.win.__qa.set.file, 'test-set.json');
  assert.equal(t.el('status').textContent, '0 scenes', 'an empty test set loads');
  assert.equal(t.el('openSlots').disabled, true, 'the slots show set.json only');
  assert.match(t.el('title').textContent, /test set/);
  const s = await page('', { version: 1, scenes: [{ page: '16-hodge-kaleidoscope.html' }] });
  assert.deepEqual(s.fetched, ['set.json']);
  assert.equal(s.el('openSlots').disabled, false);
  const e = await page('?in=X', { version: 1, scenes: [] });
  assert.equal(e.el('status').textContent, 'set.json did not load', 'set.json still needs a scene');
});

test('test-set.mjs CLI: check a scene PR in a checkout, then add its entry to test-set.json', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-set-'));
  try {
    fs.mkdirSync(path.join(dir, 'experiments')); fs.mkdirSync(path.join(dir, 'qa/experiments'), { recursive: true });
    for (const [n, t] of Object.entries(FILES)) fs.writeFileSync(path.join(dir, 'experiments', n), t);
    fs.writeFileSync(path.join(dir, 'qa/experiments/400.json'), JSON.stringify(QA));
    fs.writeFileSync(path.join(dir, 'set.json'), JSON.stringify(SET));
    fs.writeFileSync(path.join(dir, 'files.tsv'), SCENE_PR.map(f => `${f.status}\t${f.path}`).join('\n') + '\n');
    const cli = (...a) => spawnSync(process.execPath, [path.join(RUNNER, 'test-set.mjs'), ...a], { encoding: 'utf8' });
    const c = cli('check', '400', path.join(dir, 'files.tsv'), dir, path.join(dir, 'set.json'));
    assert.equal(c.status, 0, c.stderr);
    const [verdict, entry] = c.stdout.trim().split('\t');
    assert.equal(verdict, 'yes', c.stdout);
    fs.appendFileSync(path.join(dir, 'files.tsv'), 'modified\texperiments/set.json\n');
    assert.match(cli('check', '400', path.join(dir, 'files.tsv'), dir, path.join(dir, 'set.json')).stdout, /^no\texperiments\/set\.json: not a scene file/);
    const a = cli('add', path.join(EX, 'test-set.json'), entry);
    assert.equal(a.status, 0, a.stderr);
    assert.deepEqual(JSON.parse(a.stdout).scenes, [JSON.parse(entry)]);
    assert.notEqual(cli('add', path.join(EX, 'test-set.json'), JSON.stringify({ name: 'Bad', page: '../x.html' })).status, 0, 'a bad entry is never written');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('test-pr.sh: a PASS of a test-set PR merges pinned to the tested commit, then adds the scene; FAIL or a dry run never merges', () => {
  const sh = fs.readFileSync(SH, 'utf8');
  assert.match(sh, /if \[ \$FAIL -eq 0 \] && \[ "\$\{TEST_SET_MERGE:-1\}" = 1 \] && \[ "\$\{TEST_PR_POST:-1\}" != 0 \]; then/);
  assert.match(sh, /node "\$HERE\/runner\/test-set\.mjs" check "\$PR" "\$TS_FILES" "\$PWD" "\$TS_SET"/, 'the runner\'s own test-set.mjs, never the PR\'s');
  assert.match(sh, /git show origin\/main:experiments\/set\.json/, 'the show set as it is on main now');
  assert.match(sh, /gh api -X PUT "repos\/\$REPO\/pulls\/\$PR\/merge" -f sha="\$SHA" -f merge_method=merge/, 'pinned to the tested commit');
  assert.match(sh, /gh api -X PUT "repos\/\$REPO\/contents\/experiments\/test-set\.json" -f branch=main -f sha="\$TS_BLOB"/, 'pinned to the blob it read');
  assert.match(sh, /node "\$HERE\/runner\/test-set\.mjs" add "\$TS_CUR" "\$TS_ENTRY"/);
  assert.match(sh, /case ",\$TS_AUTHORS," in/, 'authors checked');
  assert.match(sh, /if \[ -n "\$TS_LINE" \]; then echo "\$TS_LINE"; fi/, 'the outcome is in the one result comment');
  assert.ok(sh.indexOf('pulls/$PR/merge') < sh.indexOf('BODY=$(mktemp)'), 'merged before the comment, so the comment says so');
  assert.equal((sh.match(/pulls\/\$PR\/merge/g) || []).length, 1, 'one merge call');
});
