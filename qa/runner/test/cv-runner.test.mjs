// The QA runner's own container (13 Dec, out of Puggie's container): the image, the unit that starts it at boot,
// the name everywhere, the reports no longer committed by default, and qa/prune-runs.sh on made folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = f => fs.readFileSync(path.join(REPO, f), 'utf8');

test('cv-runner: the image has what the QA needs and nothing of Puggie\'s', () => {
  const cf = read('qa/runner/cv-runner.Containerfile');
  assert.match(cf, /^FROM docker\.io\/library\/node:26-bookworm-slim$/m, 'Node 26 in the image');
  for (const p of ['git', 'gh', 'ca-certificates', 'fontconfig', 'fonts-dejavu-core', 'libatomic1', 'python3', 'libnss3', 'libgbm1', 'libegl1', 'libgl1-mesa-dri'])
    assert.match(cf, new RegExp(`\\s${p.replace(/[.+]/g, '\\$&')}(\\s|$)`), p);
  assert.doesNotMatch(cf, /slopbot|ripgrep|openssh/, 'nothing of Puggie\'s');
});

test('cv-runner: the unit starts the container at boot; the env file only names it', () => {
  const u = read('qa/runner/cv-runner.service');
  assert.match(u, /^ExecStart=\/usr\/bin\/podman start -a cv-runner$/m);
  assert.match(u, /^WantedBy=default\.target$/m);
  assert.match(read('qa/runner/runner.env.example'), /^CONTAINER=cv-runner$/m);
  assert.match(read('qa/update-runner.sh'), /C=\$\{C:-cv-runner\}/);
  for (const f of ['docs/BOX.md', 'docs/AGENT_MAC_BUILDERS.md', 'qa/runner/README.md']) assert.match(read(f), /cv-runner/, f);
  assert.doesNotMatch(read('docs/BOX.md') + read('qa/runner/README.md'), /CONTAINER=puggie-worker/, 'no rollback to a container that was removed (13 Dec)');
});

test('the runner commits its reports in QA_HOME only with RUNNER_COMMIT=1 (off by default, 13 Dec)', () => {
  const src = read('qa/runner/runner.mjs');
  assert.match(src, /commit: env\('RUNNER_COMMIT', '0'\) === '1',/);
  assert.match(read('qa/runner/runner.env.example'), /^RUNNER_COMMIT=0$/m);
});

// ---- qa/prune-runs.sh on made folders
function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-'));
  const qa = path.join(root, 'qa-home');
  const run = (scene, name, kb = 1) => { const d = path.join(qa, 'qa', scene, 'runs', name); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'check.md'), 'x'.repeat(kb * 1024)); return d; };
  fs.mkdirSync(path.join(qa, 'qa'), { recursive: true }); fs.writeFileSync(path.join(qa, 'qa', 'builds.json'), '[]');
  return { root, qa, run };
}
const prune = (args, env = {}) => spawnSync('sh', [path.join(REPO, 'qa/prune-runs.sh'), ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

test('prune-runs: lists runs older than 30 days, keeps each scene\'s newest, deletes only with --delete', () => {
  const { root, qa, run } = tree();
  const old1 = run('28-aurora', '2026-10-01-1200-pr400'), old2 = run('28-aurora', '2026-11-01-1200-pr410'), fresh = run('28-aurora', '2026-12-10-1200-pr500');
  const onlyOld = run('24-paint-pour', '2026-09-01-0800-pr300');   // the scene's newest: kept however old
  const a = prune(['--qa-home', qa, '--today', '2026-12-13']);
  assert.equal(a.status, 0, a.stderr);
  assert.match(a.stdout, /would go 28-aurora\/runs\/2026-10-01-1200-pr400/);
  assert.match(a.stdout, /would go 28-aurora\/runs\/2026-11-01-1200-pr410/);
  assert.doesNotMatch(a.stdout, /pr500|pr300/);
  assert.match(a.stdout, /2 run\(s\) older than 30 days .*would delete/);
  for (const d of [old1, old2, fresh, onlyOld]) assert.ok(fs.existsSync(d), 'a listing deletes nothing');
  const b = prune(['--delete', '--today', '2026-12-13'], { QA_HOME: qa });
  assert.equal(b.status, 0, b.stderr);
  assert.ok(!fs.existsSync(old1) && !fs.existsSync(old2));
  assert.ok(fs.existsSync(fresh) && fs.existsSync(onlyOld) && fs.existsSync(path.join(qa, 'qa', 'builds.json')));
  assert.equal(prune(['--qa-home', qa, '--days', '5', '--today', '2026-12-13']).stdout.includes('0 run(s)'), true, 'the newest stays at any cut');
  fs.rmSync(root, { recursive: true, force: true });
});

test('prune-runs: never leaves QA_HOME\'s run folders; refuses anything under qa-audio', () => {
  const { root, qa, run } = tree();
  run('28-aurora', '2026-12-10-1200-pr500');
  const earlier = run('00-first', '2026-01-01-0000-old'); run('00-first', '2026-12-12-0000-new');   // checked before 28-aurora
  // a run folder that is a link out of the tree (to a folder holding audio): refused, nothing deleted
  const outside = path.join(root, 'data', 'qa-audio', 'sessions'); fs.mkdirSync(outside, { recursive: true }); fs.writeFileSync(path.join(outside, 'x.jsonl'), 'secret');
  fs.symlinkSync(outside, path.join(qa, 'qa', '28-aurora', 'runs', '2026-01-01-0000-link'));
  const a = prune(['--qa-home', qa, '--delete', '--today', '2026-12-13']);
  assert.equal(a.status, 3, a.stdout + a.stderr);
  assert.match(a.stderr, /refused: .*link/, 'a link in runs/ (here to qa-audio) is refused');
  assert.ok(fs.existsSync(path.join(outside, 'x.jsonl')), 'the audio folder untouched');
  assert.ok(fs.existsSync(earlier), 'nothing is deleted until every candidate passed (review #507)');
  fs.unlinkSync(path.join(qa, 'qa', '28-aurora', 'runs', '2026-01-01-0000-link'));
  // an old link inside the tree, to the scene's newest run: refused, the newest stays (review #507)
  const newest = path.join(qa, 'qa', '28-aurora', 'runs', '2026-12-10-1200-pr500');
  fs.symlinkSync(newest, path.join(qa, 'qa', '28-aurora', 'runs', '2026-02-01-0000-alias'));
  const c = prune(['--qa-home', qa, '--delete', '--today', '2026-12-13']);
  assert.equal(c.status, 3); assert.match(c.stderr, /is a link/);
  assert.ok(fs.existsSync(path.join(newest, 'check.md')) && fs.existsSync(earlier));
  // a QA tree under qa-audio: refused before anything
  const inAudio = path.join(root, 'data', 'qa-audio', 'tree'); fs.mkdirSync(path.join(inAudio, 'qa', 's', 'runs', '2026-01-01-0000-x'), { recursive: true });
  const b = prune(['--qa-home', inAudio, '--today', '2026-12-13']);
  assert.equal(b.status, 3); assert.match(b.stderr, /under qa-audio/);
  // no QA tree, a bad option
  assert.equal(prune(['--qa-home', root]).status, 2);
  assert.equal(prune(['--qa-home', qa, '--days', 'x']).status, 2);
  fs.rmSync(root, { recursive: true, force: true });
});
