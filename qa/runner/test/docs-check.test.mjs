// tools/docs-check.mjs (rules that name a file that does not exist, 28 Dec) on made-up pages in a temp git repo,
// never on the real ones: a node test reading the real rule pages would make each one a page the box reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, pathsIn, unwrap, RULE_PAGES } from '../../../tools/docs-check.mjs';

const TOOL = fileURLToPath(new URL('../../../tools/docs-check.mjs', import.meta.url));

/** A temp repo holding `files` (path -> text), all committed to git's index. */
function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-check-'));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), text);
  }
  const git = (...a) => assert.equal(spawnSync('git', a, { cwd: root }).status, 0, `git ${a.join(' ')}`);
  git('init', '-q'); git('add', '-A');
  return root;
}

const pages = (rule, skill = 'See `experiments/lib/a.mjs`.\n') => {
  const files = Object.fromEntries(RULE_PAGES.map(p => [p, 'Nothing here.\n']));
  files[RULE_PAGES[1]] = rule;
  files['.claude/skills/demo/SKILL.md'] = skill;
  files['experiments/lib/a.mjs'] = '';
  files['qa/runner/x.mjs'] = '';
  return files;
};

test('docs-check: paths that are in git, directories, line suffixes and placeholders pass', () => {
  const root = repo(pages('Run `qa/runner/x.mjs:12`, see experiments/lib/ and qa/runner/x.mjs.\n' +
    'Not ours: ~/actions-runner, /opt/medicheck/x, https://github.com/a/b, `qa/<scene>/runs`, qa/*.json.\n'));
  try { assert.deepEqual(check({ root, known: [] }).problems, []); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('docs-check: a missing path fails with the page, the line, the path and what to do', () => {
  const root = repo(pages('Line one.\nRun `qa/runner/gone.mjs` first.\n', 'Read experiments/lib/b.mjs.\n'));
  try {
    assert.deepEqual(check({ root, known: [] }).problems, [
      `${RULE_PAGES[1]}:2: qa/runner/gone.mjs is not in git: fix the path, or list it in KNOWN in tools/docs-check.mjs with the reason`,
      '.claude/skills/demo/SKILL.md:1: experiments/lib/b.mjs is not in git: fix the path, or list it in KNOWN in tools/docs-check.mjs with the reason',
    ]);
    const r = spawnSync(process.execPath, [TOOL, '--root', root], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /qa\/runner\/gone\.mjs is not in git[\s\S]*docs-check: 2 problem\(s\), \d+ paths on 9 pages\n$/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('docs-check: a known path passes; one now in git fails unless it is built when needed; the NN form never does', () => {
  const known = [
    { path: 'qa/runner/later.mjs', reason: '#1, not built' },
    { path: 'qa/runner/x.mjs', reason: '#2, not built' },
    { path: 'experiments/lib/a.mjs', reason: 'made on the machine', builtWhenNeeded: true },
  ];
  const root = repo(pages('`qa/runner/later.mjs`, `experiments/lib/a.mjs`, `experiments/NN-name`.\n'));
  try {
    assert.deepEqual(check({ root, known }).problems, ['tools/docs-check.mjs KNOWN: qa/runner/x.mjs is in git now (#2, not built): take it off the list']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('docs-check: a path counts under a top folder or with an extension; a bare name only with an extension', () => {
  const tops = new Set(['qa', 'experiments']);
  assert.deepEqual(pathsIn('a qa/x.mjs, beatd/y.py, (experiments/z/), and/or this, README.md, 3.5 s.\n', tops),
    [{ line: 1, path: 'qa/x.mjs' }, { line: 1, path: 'beatd/y.py' }, { line: 1, path: 'experiments/z/' }, { line: 1, path: 'README.md', bare: true }]);
});

// The dead paths #669 review 1 found skipped on 4cb22a56: each must fail, one line each.
test('docs-check: dead paths in markdown, behind ./, before a placeholder, at the root, in a misspelled folder all fail', () => {
  const root = repo(pages([
    '**qa/GONE.md**', '*qa/runner/gone.mjs*', '{qa/gone2.mjs}', '<qa/gone3.md>', 'qa/gone4.md...', './qa/gone5.mjs',
    'qa/no-such-dir/<id>.md', 'qa/gone-dir/*.mjs', 'experiments/deleted-dir/NN-foo.md', '`GONE_ROOT.md`',
    'exprements/lib/a.mjs', '`experiments/lib/a.mjs/`',
  ].join('\n') + '\n'));
  try {
    const got = check({ root, known: [] }).problems.map(p => p.replace(/: fix the path, or list it in KNOWN in tools\/docs-check\.mjs with the reason$/, ''));
    assert.deepEqual(got, [
      'qa/GONE.md is not in git', 'qa/runner/gone.mjs is not in git', 'qa/gone2.mjs is not in git', 'qa/gone3.md is not in git',
      'qa/gone4.md is not in git', 'qa/gone5.mjs is not in git',
      'qa/no-such-dir/<id>.md: the folder qa/no-such-dir/ before the placeholder is not in git',
      'qa/gone-dir/*.mjs: the folder qa/gone-dir/ before the placeholder is not in git',
      'experiments/deleted-dir/NN-foo.md: the folder experiments/deleted-dir/ before the placeholder is not in git',
      'GONE_ROOT.md is the name of no file in git', 'exprements/lib/a.mjs: exprements/ is not a top folder of the repo',
      'experiments/lib/a.mjs/ is not in git',
    ].map((t, i) => `${RULE_PAGES[1]}:${i + 1}: ${t}`));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('docs-check: placeholders under a real folder, a skill\'s own files and a known folder pass', () => {
  const files = pages('`qa/<scene>/runs`, `qa/runner/*.mjs`, `experiments/NN-name.mjs`, `NN-name.md`, out/strips/<NN-name>.png.\n',
    'Run `scripts/loop.sh`.\n');
  files['.claude/skills/demo/scripts/loop.sh'] = '';
  const root = repo(files);
  try {
    assert.deepEqual(check({ root, known: [{ path: 'out/strips', reason: 'tool output', builtWhenNeeded: true }] }).problems, []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

// The dead paths #669 review 2 found skipped on d6d69730: each must fail, one line each.
test('docs-check: digit names, _emphasis_, <x:line>, <x#anchor>, {x:line}, a wrapped placeholder, odd parts all fail', () => {
  const root = repo(pages([
    '`99-gone-scene.mjs`', '`52-gone.md`', '_qa/GONE.md_', '__qa/runner/gone.mjs__', '<qa/GONE.md:42>', '<qa/GONE.md#sec>',
    '{qa/GONE.md:42}', '<qa/no-such-dir/<id>.md>', '`qa/a:b/x.mjs`', '`<RUNNER_HOME>/qa/gone.sh`', '`<home>/foo/x.mjs`',
  ].join('\n') + '\n'));
  try {
    const got = check({ root, known: [] }).problems.map(p => p.replace(/(: fix the path,|,) or list it in KNOWN in tools\/docs-check\.mjs with the reason$/, ''));
    assert.deepEqual(got, [
      '99-gone-scene.mjs is the name of no file in git', '52-gone.md is the name of no file in git',
      'qa/GONE.md is not in git', 'qa/runner/gone.mjs is not in git', 'qa/GONE.md is not in git', 'qa/GONE.md is not in git',
      'qa/GONE.md is not in git', 'qa/no-such-dir/<id>.md: the folder qa/no-such-dir/ before the placeholder is not in git',
      'qa/a:b/x.mjs: cannot read this path (the part "a:b"): write it plainly',
      '<RUNNER_HOME>/qa/gone.sh: qa/gone.sh is not in git',
      '<home>/foo/x.mjs: starts with a placeholder and no repo path follows, so nothing in it can be checked: name the folder',
    ].map((t, i) => `${RULE_PAGES[1]}:${i + 1}: ${t}`));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('docs-check: KNOWN matches whole entries only, and a bare known name found anywhere in git fails', () => {
  const known = [{ path: 'qa/later.mjs', reason: '#1, not built' }, { path: 'a.mjs', reason: '#2, not built' }];
  const root = repo(pages('`qa/later.mjs` and `qa/later.mjs/extra`.\n'));
  try {
    assert.deepEqual(check({ root, known }).problems, [
      `${RULE_PAGES[1]}:1: qa/later.mjs/extra is not in git: fix the path, or list it in KNOWN in tools/docs-check.mjs with the reason`,
      'tools/docs-check.mjs KNOWN: a.mjs is in git now (#2, not built): take it off the list',
    ]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('docs-check: unwrap takes markdown and line or anchor suffixes off, and keeps a placeholder at the start', () => {
  assert.deepEqual(['**qa/x.md**,', '_qa/x.md_', '<qa/x.md:4-9>', '{qa/x.md#a}', 'qa/x.md:12.', '<scene>/runs', 'qa/<scene>', 'qa/...'].map(unwrap),
    ['qa/x.md', 'qa/x.md', 'qa/x.md', 'qa/x.md', 'qa/x.md', '<scene>/runs', 'qa/<scene>', 'qa/...']);
});

// The dead paths #669 review 3 found skipped on ece96a4f (the simple cases the user ruled in): one line each.
test('docs-check: emphasis with :line, mixed emphasis, ~~strike~~, :line:col, dotted anchors, paths after <PLACEHOLDER>/ all fail', () => {
  const root = repo(pages([
    '**qa/GONE.md**:12', '(**qa/GONE.md**:12)', '**_qa/GONE.md_**', '_**qa/GONE.md**_', '**qa/GONE.md*', '~~qa/runner/gone.mjs~~',
    '`qa/gone.mjs:10:5`', '`GONE.md#sec.1`', '`<RUNNER_HOME>/qa/no-such-dir/<id>.md`', '`<RUNNER_HOME>/qa/no-such-dir/*.md`',
    '`<RUNNER_HOME>/qa/no-such-dir/`', '`gone.timer`',
  ].join('\n') + '\n'));
  try {
    const got = check({ root, known: [] }).problems.map(p => p.replace(/: fix the path, or list it in KNOWN in tools\/docs-check\.mjs with the reason$/, ''));
    assert.deepEqual(got, [
      'qa/GONE.md is not in git', 'qa/GONE.md is not in git', 'qa/GONE.md is not in git', 'qa/GONE.md is not in git', 'qa/GONE.md is not in git',
      'qa/runner/gone.mjs is not in git', 'qa/gone.mjs is not in git', 'GONE.md is the name of no file in git',
      '<RUNNER_HOME>/qa/no-such-dir/<id>.md: the folder qa/no-such-dir/ before the placeholder is not in git',
      '<RUNNER_HOME>/qa/no-such-dir/*.md: the folder qa/no-such-dir/ before the placeholder is not in git',
      '<RUNNER_HOME>/qa/no-such-dir/: qa/no-such-dir/ is not in git',
      'gone.timer is the name of no file in git',
    ].map((t, i) => `${RULE_PAGES[1]}:${i + 1}: ${t}`));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
