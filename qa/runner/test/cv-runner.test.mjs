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

// --cap-mb (#692): after the age rule, the oldest go while all run folders together are over the cap
test('prune-runs --cap-mb: under the cap nothing more goes; over it the oldest go first, across scenes, by the name\'s date', () => {
  const { root, qa, run } = tree();
  // 2 MB a run, and every cap half a run away from a total: du adds 0 KB a folder on APFS, 4 KB on ext4 (the box)
  const mb2 = 2048;   // run(..., kb)
  const a1 = run('28-aurora', '2026-12-01-0900-pr400', mb2), a2 = run('28-aurora', '2026-12-11-0900-pr410', mb2), a3 = run('28-aurora', '2026-12-12-2300-pr420', mb2);
  const b1 = run('01-gray-scott', '2026-12-11-1000-pr411', mb2), b2 = run('01-gray-scott', '2026-12-12-0800-pr419', mb2);
  fs.utimesSync(a2, new Date('2026-12-13T00:00:00Z'), new Date('2026-12-13T00:00:00Z'));   // a fresh mtime does not save a named run
  // 10 MB in all; 30 days: nothing is that old. A cap of 11: nothing goes
  let r = prune(['--qa-home', qa, '--cap-mb', '11', '--delete', '--today', '2026-12-13']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /prune-runs: 0 run\(s\) \(0 MB\) deleted: 0 older than 30 days \(0 MB\), 0 over the cap of 11 MB \(0 MB\); 10 MB left; each scene's newest run kept \(2\)/);
  assert.ok([a1, a2, a3, b1, b2].every(d => fs.existsSync(d)));
  // --days 10 takes a1 for its age (8 MB left); a cap of 5 then takes a2 (12-11 09:00) and b1 (12-11 10:00), in that order
  r = prune(['--qa-home', qa, '--days', '10', '--cap-mb', '5', '--delete', '--today', '2026-12-13']);
  assert.equal(r.status, 0, r.stderr);
  const gone = [...r.stdout.matchAll(/^deleted {2}(\S+)/gm)].map(m => m[1]);
  assert.deepEqual(gone, ['28-aurora/runs/2026-12-01-0900-pr400', '28-aurora/runs/2026-12-11-0900-pr410', '01-gray-scott/runs/2026-12-11-1000-pr411'], 'the old one, then the oldest for the cap');
  assert.match(r.stdout, /3 run\(s\) \(6 MB\) deleted: 1 older than 10 days \(2 MB\), 2 over the cap of 5 MB \(4 MB\); 4 MB left; each scene's newest run kept \(2\)/);
  assert.doesNotMatch(r.stdout, /still over the cap/);
  assert.ok(fs.existsSync(a3) && fs.existsSync(b2), 'each scene\'s newest stays');
  // a listing (no --delete) lists the same way and deletes nothing
  const c = run('01-gray-scott', '2026-12-01-0000-old', mb2);
  r = prune(['--qa-home', qa, '--days', '30', '--cap-mb', '5', '--today', '2026-12-13']);
  assert.match(r.stdout, /would go 01-gray-scott\/runs\/2026-12-01-0000-old/);
  assert.match(r.stdout, /would delete \(run again with --delete\): 0 older than 30 days/);
  assert.ok(fs.existsSync(c));
  fs.rmSync(root, { recursive: true, force: true });
});

test('prune-runs --cap-mb: each scene\'s newest is kept even when that leaves it over the cap, and it says so', () => {
  const { root, qa, run } = tree();
  // sizes off the MB boundaries, so the rounding is the same with ext4's 4 KB a folder: 4000 (4008) KB left → 4 MB
  const n1 = run('28-aurora', '2026-12-12-0900-pr420', 2000), n2 = run('01-gray-scott', '2026-11-01-0000-only', 2000);
  const o = run('28-aurora', '2026-12-10-0900-pr410', 1500);
  const r = prune(['--qa-home', qa, '--cap-mb', '1', '--delete', '--today', '2026-12-13']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(o) && fs.existsSync(n1) && fs.existsSync(n2));
  assert.match(r.stdout, /prune-runs: still over the cap: 4 MB left, the cap is 1 MB; what is left is each scene's newest run \(2\), never deleted/);
  assert.match(r.stdout, /1 run\(s\) \(1 MB\) deleted: 0 older than 30 days \(0 MB\), 1 over the cap of 1 MB \(1 MB\); 4 MB left, over the cap; each scene's newest run kept \(2\)\n$/, 'the summary is the last line');
  fs.rmSync(root, { recursive: true, force: true });
});

test('prune-runs --cap-mb: a few KB over the cap is rounded up, never "N MB left, the cap is N MB"', () => {
  const { root, qa, run } = tree();
  run('28-aurora', '2026-12-12-0900-pr420', 1030);   // 1030 KB (1034 on ext4): over a 1 MB cap by a few KB
  const r = prune(['--qa-home', qa, '--cap-mb', '1', '--today', '2026-12-13']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /still over the cap: 2 MB left, the cap is 1 MB/);
  assert.match(r.stdout, /; 2 MB left, over the cap;/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('prune-runs --cap-mb: links and qa-audio are still refused before anything goes; a bad value exits 2', () => {
  const { root, qa, run } = tree();
  const early = run('00-first', '2026-12-01-0000-a'); run('00-first', '2026-12-12-0000-b');
  run('28-aurora', '2026-12-12-0000-new');
  const outside = path.join(root, 'data', 'qa-audio', 'sessions'); fs.mkdirSync(outside, { recursive: true }); fs.writeFileSync(path.join(outside, 'x.jsonl'), 'secret');
  // a fresh link: not old, so only the cap would take it; still refused, and nothing else went
  const link = path.join(qa, 'qa', '28-aurora', 'runs', '2026-12-11-0000-link');
  fs.symlinkSync(outside, link);
  let r = prune(['--qa-home', qa, '--cap-mb', '1', '--delete', '--today', '2026-12-13']);
  assert.equal(r.status, 3, r.stdout + r.stderr); assert.match(r.stderr, /refused: .*link/);
  assert.ok(fs.existsSync(path.join(outside, 'x.jsonl')) && fs.existsSync(early));
  fs.unlinkSync(link);
  const inAudio = path.join(root, 'data', 'qa-audio', 'tree'); fs.mkdirSync(path.join(inAudio, 'qa', 's', 'runs', '2026-01-01-0000-x'), { recursive: true });
  r = prune(['--qa-home', inAudio, '--cap-mb', '1', '--today', '2026-12-13']);
  assert.equal(r.status, 3); assert.match(r.stderr, /under qa-audio/);
  for (const bad of [['--cap-mb'], ['--cap-mb', ''], ['--cap-mb', 'x'], ['--cap-mb', '-5'], ['--cap-mb', '0'], ['--cap-mb', '012'], ['--cap-mb', '5.5'], ['--cap-mb', '99999999']]) {
    r = prune(['--qa-home', qa, '--delete', '--today', '2026-12-13', ...bad]);
    assert.equal(r.status, 2, `${bad.join(' ')}: ${r.stdout}${r.stderr}`); assert.match(r.stderr, /--cap-mb/);
  }
  assert.ok(fs.existsSync(early), 'a bad value deletes nothing');
  // a tab or a newline in a run's name would split the lists' lines: refused, nothing deleted
  for (const odd of ['2026-12-05-0000-a\nb', '2026-12-05-0000-a\tb']) {
    const w = run('28-aurora', odd);
    r = prune(['--qa-home', qa, '--cap-mb', '1', '--delete', '--today', '2026-12-13']);
    assert.equal(r.status, 3, JSON.stringify(odd) + r.stdout + r.stderr); assert.match(r.stderr, /tab or a newline/);
    assert.ok(fs.existsSync(w) && fs.existsSync(early));
    fs.rmSync(w, { recursive: true });
  }
  fs.rmSync(root, { recursive: true, force: true });
});

// #695: a scene's newest run (or a dot-named one) is never a candidate, but day_of and du -sk read it: the check on its
// name comes first, so it is the same clean refusal, with and without --cap-mb, and nothing goes
test('prune-runs: a tab or a newline in the newest run\'s name is refused (exit 3) before anything reads it', () => {
  const { root, qa, run } = tree();
  // early is old and not its scene's newest: a real candidate in another scene, still there after each refusal
  const early = run('00-first', '2026-11-01-0000-a'); run('00-first', '2026-12-12-0000-b');
  for (const odd of ['2026-12-12-0000-new\nb', '2026-12-12-0000-new\tb', '.2026-12-12-0000-dot\nb']) {
    const old = run('28-aurora', '2026-11-01-0000-old');
    const w = run('28-aurora', odd);
    for (const cap of [['--cap-mb', '1'], []]) {
      const r = prune(['--qa-home', qa, ...cap, '--delete', '--today', '2026-12-13']);
      const what = `${JSON.stringify(odd)} ${cap.join(' ')}: ${r.stdout}${r.stderr}`;
      assert.equal(r.status, 3, what);
      assert.match(r.stderr, /^prune-runs: refused: a run folder in .*28-aurora\/runs has a tab or a newline in its name\n$/, what);
      assert.equal(r.stdout, '', what);
      assert.ok(fs.existsSync(w) && fs.existsSync(old) && fs.existsSync(early), `nothing deleted: ${what}`);
    }
    fs.rmSync(path.join(qa, 'qa', '28-aurora'), { recursive: true });
  }
  fs.rmSync(root, { recursive: true, force: true });
});
