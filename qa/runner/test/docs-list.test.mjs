// The pages the box's tests read (docs/TEAMS.md "A docs-only pull request", #659 review 2): a docs-only pull
// request skips the box unless it touches one of them, so that list must name every repo .md file a test here
// reads, and nothing else. The user's ruling on #669 (after review 3): a manifest, not a parser. Every module
// under qa/runner/test/, subfolders such as fixtures/ included (keyed by the path from there), whose text
// contains ".md" (a plain text search, comments included) has an entry here: the pages it reads, or
// 'sample text: <reason>'. Whoever adds a test that reads a page, or mentions one, adds
// or updates its entry. This fails on a module that mentions .md with no entry, on an entry whose module does
// not mention .md (or is gone), on an entry's page the module no longer names, and when the pages here differ
// from TEAMS.md's list or a listed page is not in the repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(TEST_DIR, '../../..');
const LIST_PAGE = path.join(REPO, 'docs', 'TEAMS.md');

export const MANIFEST = {
  'audition.test.mjs': 'sample text: check.md files in a temp qa home; its brief named in a comment',
  'aurora28.test.mjs': 'sample text: its brief named in a comment',
  'badger44-glb.test.mjs': 'sample text: its brief named in a comment',
  'bakeoff.test.mjs': 'sample text: its brief named in a comment',
  'beat-relay.test.mjs': 'sample text: its brief named in a comment',
  'beat06.test.mjs': 'sample text: its brief named in a comment',
  'beatd-audio.test.mjs': 'sample text: its brief named in a comment',
  'fixtures/clock-tracker-501cfe1.cjs': 'sample text: a frozen copy of the tracker; its brief named in a comment',
  'fixtures/clock-tracker-b1fe5f0.cjs': 'sample text: a frozen copy of the tracker; its brief named in a comment',
  'beatd.test.mjs': ['docs/BEAT_RELAY_PROTOCOL.md'],
  'bleed24-proof.test.mjs': 'sample text: its brief named in a comment',
  'bleed24.test.mjs': 'sample text: its brief named in a comment',
  'builds-view.test.mjs': 'sample text: check.md report paths in sample builds and a temp run folder',
  'camera-kit.test.mjs': 'sample text: its brief named in a comment',
  'camera48.test.mjs': 'sample text: its brief named in a comment',
  'clock-ext.test.mjs': 'sample text: its brief named in a comment',
  'clock-line.test.mjs': 'sample text: its brief named in a comment',
  'conduct-guest.test.mjs': 'sample text: its brief named in a comment',
  'conduct-page.test.mjs': ['qa/CONDUCTOR_GUIDE.md'],
  'conduct-rec.test.mjs': 'sample text: its brief named in a comment',
  'conduct-serve-assets.test.mjs': 'sample text: briefs named in comments',
  'photo-factory-list.test.mjs': 'sample text: briefs named in comments',
  'controls-map.test.mjs': 'sample text: briefs named in comments',
  'controls2-beat-run.mjs': 'sample text: its brief named in a comment',
  'controls2.test.mjs': 'sample text: briefs named in comments',
  'controls3-host.test.mjs': 'sample text: its brief named in a comment',
  'controls3.test.mjs': 'sample text: its brief named in a comment',
  'corpus.test.mjs': ['qa/CLOCK_CORPUS.md'],
  'corrections.test.mjs': ['qa/CONDUCTOR_GUIDE.md'],
  'crabwalk32-host.test.mjs': 'sample text: its brief named in a comment',
  'crabwalk32.test.mjs': 'sample text: its brief named in a comment',
  'cv-runner.test.mjs': ['docs/AGENT_MAC_BUILDERS.md', 'docs/BOX.md', 'qa/runner/README.md'],
  'cyber-leaves53-clip.test.mjs': 'sample text: its scene page named in a comment',
  'cyber-leaves53.test.mjs': 'sample text: BLENDER_FILES.md named in an assertion message; the test reads no .md file',
  'daily.test.mjs': 'sample text: a check.md report path in a sample build',
  'dive16-smoke.test.mjs': 'sample text: TEAMS.md named in a comment',
  'docs-check.test.mjs': 'sample text: made-up rule pages in a temp repo',
  'fixtures/docs-check-main-f8b182ce.mjs': 'sample text: a frozen copy of main\'s docs-check, run on made-up pages',
  'docs-list.test.mjs': ['docs/TEAMS.md'],
  'events.test.mjs': 'sample text: a check.md report path in a sample build',
  'exp-view.test.mjs': 'sample text: check.md and report.md names in a sample run listing',
  'flaky.test.mjs': 'sample text: TEAMS.md named in a comment',
  'flow-lab-controls.test.mjs': 'sample text: its brief named in a comment',
  'flow-lab-engine.test.mjs': 'sample text: its brief named in a comment',
  'flow-lab-proof-lib.mjs': 'sample text: its brief named in a comment',
  'flow-lab-stir.test.mjs': 'sample text: its brief named in a comment',
  'flowlab13.test.mjs': 'sample text: its brief named in a comment',
  'frozen-aurora.test.mjs': 'sample text: its brief named in a comment',
  'frozen-bang2.test.mjs': 'sample text: its brief named in a comment',
  'frozen-cake42-camera.test.mjs': 'sample text: its brief named in a comment',
  'frozen-flow-lab.test.mjs': 'sample text: its brief named in a comment',
  'frozen-hodge.test.mjs': 'sample text: its brief named in a comment',
  'frozen-lenia.test.mjs': 'sample text: its brief named in a comment',
  'frozen-lib.mjs': 'sample text: its brief named in a comment',
  'frozen-neon-lines.test.mjs': 'sample text: its brief named in a comment',
  'frozen-neon.test.mjs': 'sample text: its brief named in a comment',
  'frozen-shifter43-camera.test.mjs': 'sample text: its brief named in a comment',
  'frozen-skate44-camera.test.mjs': 'sample text: its brief named in a comment',
  'frozen-three.test.mjs': 'sample text: its brief named in a comment',
  'gaugelattice31.test.mjs': 'sample text: its brief named in a comment',
  'glyphrain30.test.mjs': 'sample text: its brief named in a comment',
  'headless-tools.test.mjs': 'sample text: its brief and a session note named in comments',
  'host-proof-lattice-gas.test.mjs': 'sample text: its brief named in a comment',
  'ideas-tracker-builder.test.mjs': 'sample text: its brief named in a comment',
  'ideas-tracker-click.test.mjs': 'sample text: its brief named in a comment',
  'ideas-tracker.test.mjs': 'sample text: its brief and TEAMS.md named in comments',
  'levels.test.mjs': ['docs/BEAT_RELAY_PROTOCOL.md'],
  'lidar-c1.test.mjs': 'sample text: its scene page named in a comment',
  'lidar-home.test.mjs': 'sample text: its brief named in a comment',
  'lidar-mqtt.test.mjs': 'sample text: its brief named in a comment',
  'lidar-view-click.test.mjs': 'sample text: its brief named in a comment',
  'liquid-face51.test.mjs': 'sample text: its scene page named in a comment',
  'midi-controller.test.mjs': 'sample text: its brief and a session note named in comments',
  'neontunnel29.test.mjs': 'sample text: its brief named in a comment',
  'pad.test.mjs': 'sample text: its brief named in a comment',
  'pin-set.test.mjs': 'sample text: its brief named in a comment',
  'pr-comment.test.mjs': 'sample text: check.md report paths in sample builds and the links made from them',
  'prune.test.mjs': 'sample text: check.md files written into temp run folders',
  'ref-vote.test.mjs': ['qa/CLOCK_CORPUS.md'],
  'relay-delay.test.mjs': ['docs/BEAT_RELAY_DELAY.md'],
  'relay-lib.test.mjs': 'sample text: its brief named in a comment',
  'relay-smoke.test.mjs': 'sample text: briefs named in comments',
  'runner.test.mjs': ['qa/experiments/README.md'],
  'scene-catalogue.test.mjs': ['qa/runner/README.md'],
  'scene-host-module.test.mjs': 'sample text: its brief named in a comment',
  'scene-host-seams.test.mjs': 'sample text: its brief named in a comment',
  'scene-host.test.mjs': 'sample text: its brief named in a comment',
  'scene-merge-check.test.mjs': 'sample text: pull request file lists for the merge check',
  'scene-strip.test.mjs': 'sample text: the webgl-scene skill named in a comment',
  'self-update.test.mjs': 'sample text: changed-file lists and a made-up repo in a temp folder',
  'set-guide.test.mjs': 'sample text: its brief named in a comment',
  'sets-map.test.mjs': 'sample text: its brief named in a comment',
  'sets-page-serve.test.mjs': 'sample text: its brief named in a comment',
  'sets-page-smoke.test.mjs': 'sample text: its brief named in a comment',
  'sets-page.test.mjs': 'sample text: its brief named in a comment',
  'sets-serve.test.mjs': 'sample text: its brief named in a comment',
  'sets.test.mjs': 'sample text: its brief named in a comment',
  'shared-link.test.mjs': 'sample text: its brief named in a comment',
  'shared.test.mjs': 'sample text: check.md files written into temp run folders',
  'sources.test.mjs': 'sample text: its brief named in a comment',
  'stage-mix.test.mjs': 'sample text: its brief named in a comment',
  'stage-monitor.test.mjs': 'sample text: its brief named in a comment',
  'stage.test.mjs': 'sample text: its brief named in a comment',
  'start-show.test.mjs': 'sample text: its brief named in a comment',
  'stored.test.mjs': 'sample text: its brief named in a comment',
  'swipe.test.mjs': 'sample text: check.md report paths in sample builds',
  'test-pr.test.mjs': ['qa/runner/README.md'],
  'test-set.test.mjs': 'sample text: pull request file lists for qa/runner/test-set.mjs',
  'three-kit.test.mjs': ['.claude/skills/webgl-scene/SKILL.md'],
  'tracker-frozen.test.mjs': ['qa/CLOCK_CORPUS.md'],
  'tracker-hold.test.mjs': 'sample text: its brief named in a comment',
};

const MODULE = /\.(mjs|js|cjs)$/;
const SAMPLE = /^sample text: \S/;

/** The pages listed under "A docs-only pull request": the bullets after "gets the run:". */
export function listedPages(text) {
  const start = text.indexOf('**A docs-only pull request**');
  if (start < 0) throw new Error('TEAMS: no "A docs-only pull request" section');
  const from = text.indexOf('gets the run:', start);
  const to = text.indexOf('A pull request that makes a test read', from);
  if (from < 0 || to < 0) throw new Error('TEAMS: the list of pages the box reads has lost its frame');
  return [...text.slice(from, to).matchAll(/`([^`\s]+\.md)`/g)].map(m => m[1]);
}

function trackedFiles(repo) {
  const r = spawnSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`docs-list: git ls-files failed in ${repo}: ${r.stderr.trim()}`);
  return new Set(r.stdout.split('\0').filter(Boolean));
}

/** -> problems, each one line saying what to do. `tracked`: the repo's files, repo-relative. */
export function checkList({ testDir, manifest, listed, tracked }) {
  const problems = [], here = 'qa/runner/test/docs-list.test.mjs MANIFEST';
  // Every module under the folder, subfolders such as fixtures/ included (#669 round 4): a helper there that a
  // test imports may read a page too. Entries are keyed by the path from qa/runner/test/.
  const modules = fs.readdirSync(testDir, { recursive: true }).map(n => n.split(path.sep).join('/'))
    .filter(n => MODULE.test(n) && !n.split('/').includes('node_modules')).sort();
  for (const name of modules) {
    const text = fs.readFileSync(path.join(testDir, name), 'utf8');
    if (text.includes('.md') && !Object.hasOwn(manifest, name))
      problems.push(`${name} mentions .md but has no entry in ${here}: add its pages, or 'sample text: <reason>'`);
  }
  const pages = new Set();
  for (const [name, entry] of Object.entries(manifest)) {
    const file = path.join(testDir, name);
    if (!fs.existsSync(file)) { problems.push(`${here}: ${name} is not in qa/runner/test: remove its entry`); continue; }
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('.md')) { problems.push(`${here}: ${name} does not mention .md: remove its entry`); continue; }
    if (typeof entry === 'string') {
      if (!SAMPLE.test(entry)) problems.push(`${here}: ${name}: an entry is its pages or 'sample text: <reason>', not '${entry}'`);
      continue;
    }
    if (!Array.isArray(entry) || !entry.length) { problems.push(`${here}: ${name}: give its pages, or 'sample text: <reason>'`); continue; }
    for (const page of entry) {
      pages.add(page);
      if (!text.includes(page.split('/').pop())) problems.push(`${here}: ${name} no longer names ${page}: fix its entry`);
    }
  }
  for (const page of [...pages].sort()) if (!listed.includes(page))
    problems.push(`${page} is read by a test (${here}) but not listed in docs/TEAMS.md "A docs-only pull request": add it there`);
  for (const page of listed) {
    if (!tracked.has(page)) problems.push(`${page} is listed in docs/TEAMS.md "A docs-only pull request" but is not in the repo: fix or remove the entry`);
    else if (!pages.has(page)) problems.push(`${page} is listed in docs/TEAMS.md "A docs-only pull request" but no entry in ${here} reads it: remove it from the list, or add it to the test's entry`);
  }
  return problems;
}

test('docs-list: every test that mentions .md has an entry, and the entries\' pages are TEAMS.md\'s docs-only list', () => {
  const listed = listedPages(fs.readFileSync(LIST_PAGE, 'utf8'));
  const problems = checkList({ testDir: TEST_DIR, manifest: MANIFEST, listed, tracked: trackedFiles(REPO) });
  assert.deepEqual(problems, [], '\n' + problems.join('\n'));
});

test('docs-list: each way the manifest and the list can disagree fails, one line each', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-list-'));
  try {
    const w = (n, t) => fs.writeFileSync(path.join(dir, n), t);
    w('reads.test.mjs', "read(path.join(REPO, 'docs', 'A.md')); read(path.join(REPO, 'docs', 'B.md'));\n");
    w('new.test.mjs', "read(path.join(REPO, 'docs', 'C.md'));\n");               // mentions .md, no entry
    w('plain.test.mjs', 'no pages here\n');                                       // entry, but no .md
    w('notes.test.mjs', '// see docs/X.md\n');
    w('helper.mjs', "export const P = 'docs/D.md';\n");                           // not only *.test.mjs
    fs.mkdirSync(path.join(dir, 'fixtures'));
    w('fixtures/reader.mjs', "export const read = () => fs.readFileSync(path.join(REPO, 'docs', 'F.md'));\n");   // a subfolder
    const manifest = {
      'reads.test.mjs': ['docs/A.md', 'docs/B.md', 'docs/E.md'],                  // E.md: no longer named
      'plain.test.mjs': 'sample text: none',
      'gone.test.mjs': ['docs/A.md'],
      'notes.test.mjs': 'a comment',                                              // not the form
    };
    const tracked = new Set(['docs/A.md', 'docs/E.md', 'docs/Z.md']);
    const here = 'qa/runner/test/docs-list.test.mjs MANIFEST';
    assert.deepEqual(checkList({ testDir: dir, manifest, listed: ['docs/A.md', 'docs/E.md', 'docs/Z.md', 'docs/GONE.md'], tracked }), [
      `fixtures/reader.mjs mentions .md but has no entry in ${here}: add its pages, or 'sample text: <reason>'`,
      `helper.mjs mentions .md but has no entry in ${here}: add its pages, or 'sample text: <reason>'`,
      `new.test.mjs mentions .md but has no entry in ${here}: add its pages, or 'sample text: <reason>'`,
      `${here}: reads.test.mjs no longer names docs/E.md: fix its entry`,
      `${here}: plain.test.mjs does not mention .md: remove its entry`,
      `${here}: gone.test.mjs is not in qa/runner/test: remove its entry`,
      `${here}: notes.test.mjs: an entry is its pages or 'sample text: <reason>', not 'a comment'`,
      `docs/B.md is read by a test (${here}) but not listed in docs/TEAMS.md "A docs-only pull request": add it there`,
      `docs/Z.md is listed in docs/TEAMS.md "A docs-only pull request" but no entry in ${here} reads it: remove it from the list, or add it to the test's entry`,
      'docs/GONE.md is listed in docs/TEAMS.md "A docs-only pull request" but is not in the repo: fix or remove the entry',
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
