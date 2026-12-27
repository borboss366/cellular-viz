// tools/docs-check.mjs (rules that name a file that does not exist, 28 Dec) on made-up pages in a temp git repo,
// never on the real ones: a node test reading the real rule pages would make each one a page the box reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, pathsIn, RULE_PAGES } from '../../../tools/docs-check.mjs';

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
  try { assert.deepEqual(check({ root, known: [] }), []); } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('docs-check: a missing path fails with the page, the line, the path and what to do', () => {
  const root = repo(pages('Line one.\nRun `qa/runner/gone.mjs` first.\n', 'Read experiments/lib/b.mjs.\n'));
  try {
    assert.deepEqual(check({ root, known: [] }), [
      `${RULE_PAGES[1]}:2: qa/runner/gone.mjs is not in git: fix the path, or list it in KNOWN in tools/docs-check.mjs with the reason`,
      '.claude/skills/demo/SKILL.md:1: experiments/lib/b.mjs is not in git: fix the path, or list it in KNOWN in tools/docs-check.mjs with the reason',
    ]);
    const r = spawnSync(process.execPath, [TOOL, '--root', root], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /qa\/runner\/gone\.mjs is not in git[\s\S]*docs-check: 2 problem\(s\)\n$/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('docs-check: a known path passes; one now in git fails unless it is built when needed; a pattern never does', () => {
  const known = [
    { path: 'qa/runner/later.mjs', reason: '#1, not built' },
    { path: 'qa/runner/x.mjs', reason: '#2, not built' },
    { path: 'experiments/lib/a.mjs', reason: 'made on the machine', builtWhenNeeded: true },
    { pattern: /(^|\/)NN-[\w-]+$/, reason: 'a form' },
  ];
  const root = repo(pages('`qa/runner/later.mjs`, `experiments/lib/a.mjs`, `experiments/NN-name`.\n'));
  try {
    assert.deepEqual(check({ root, known }), ['tools/docs-check.mjs KNOWN: qa/runner/x.mjs is in git now (#2, not built): take it off the list']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('docs-check: only paths under a top folder of the repo count', () => {
  const tops = new Set(['qa', 'experiments']);
  assert.deepEqual(pathsIn('a qa/x.mjs, beatd/y.py, (experiments/z/), and/or this.\n', tops),
    [{ line: 1, path: 'qa/x.mjs' }, { line: 1, path: 'experiments/z/' }]);
});
