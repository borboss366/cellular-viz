// beatd, the skeleton (docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md task 2): the Python checks (python3 -m beatd.selftest,
// and python3 -m beatd.test_tempo, task 6), beatd against a real relay (the fake metronome's source messages reach
// another client, at most 20 a second, on wall time), and tools/start-beatd.sh. Python 3 is on the box; where there is
// none, the Python parts are skipped.
//   node --test qa/runner/test/beatd.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { connect } from '../../beat-relay.mjs';
import { testServer } from '../../relay-delay.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const hasPython = spawnSync('python3', ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)']).status === 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const kids = [];
after(() => { for (const k of kids) { try { k.kill('SIGKILL'); } catch {} } });

test('beatd selftest: the fake metronome, the message, 20 a second, the frames, the backoff (python3 -m beatd.selftest)', t => {
  if (!hasPython) { t.skip('no python3 here'); return; }
  const r = spawnSync('python3', ['-m', 'beatd.selftest'], { cwd: REPO, encoding: 'utf8', timeout: 30e3 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^beatd selftest: ok \(\d+ checks\)/m);
});

test('beatd tempo: the fit over the last 8 beats, odd gaps, tempo changes, a ramp (python3 -m beatd.test_tempo)', t => {
  if (!hasPython) { t.skip('no python3 here'); return; }
  const r = spawnSync('python3', ['-m', 'beatd.test_tempo'], { cwd: REPO, encoding: 'utf8', timeout: 30e3, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^beatd test_tempo: ok \(\d+ checks\)/m);
});

test('beatd -> the relay -> another page: source messages from two fake metronomes, on wall time, at most 20 a second each', { timeout: 30e3 }, async t => {
  if (!hasPython) { t.skip('no python3 here'); return; }
  const { server, relay } = testServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { relay.close(); server.close(); });
  const url = `ws://127.0.0.1:${server.address().port}/relay?v=1`;
  const page = await connect(url);
  t.after(() => page.peer.destroy());
  await page.wait(m => m.type === 'hello');
  const got = [];
  page.on('msg', m => { if (m && m.type === 'source') got.push({ ...m, at: Date.now() }); });
  const kid = spawn('python3', ['-m', 'beatd', '--relay', url, '--source', 'fake:128', '--source', 'fake:90@slow', '--seconds', '2.5'], { cwd: REPO });
  kids.push(kid);
  let err = '';
  kid.stderr.on('data', d => { err += d; });
  const code = await new Promise(r => kid.on('exit', r));
  await sleep(200);
  assert.equal(code, 0, err);
  assert.match(err, /beatd: relay .*: connected/);
  const by = id => got.filter(m => m.id === id);
  for (const [id, bpm] of [['fake', 128], ['slow', 90]]) {
    const ms = by(id);
    assert.ok(ms.length >= 30 && ms.length <= 52, `${id}: ${ms.length} messages in 2.5 s (20 a second)`);
    for (const m of ms) {
      assert.deepEqual(Object.keys(m).filter(k => !['rt', 'seq', 'at'].includes(k)).sort(), ['beats', 'bpm', 'confidence', 'id', 'state', 't', 'type', 'v']);
      assert.equal(m.v, 1); assert.equal(m.bpm, bpm); assert.equal(m.state, 'locked');
      assert.ok(Math.abs(m.t - m.at) < 1000, `${id}: t on wall time (${m.at - m.t} ms)`);
    }
    for (let i = 1; i < ms.length; i++) {
      assert.ok(ms[i].t - ms[i - 1].t >= 45, `${id}: never faster than 20 a second (${ms[i].t - ms[i - 1].t} ms)`);
      const want = (ms[i].t - ms[i - 1].t) * bpm / 60000;
      assert.ok(Math.abs(ms[i].beats - ms[i - 1].beats - want) < 1e-3, `${id}: beats follow ${bpm} bpm`);
    }
  }
  assert.equal(relay.stats().rejected, 0, 'the relay took every message (type source, v 1)');
});

// tools/start-beatd.sh (beat sources task 5): madmom by default, the input from --in, else BEATD_IN, else a stop with
// the inputs it can see; the fake needs neither. Run on copies of the script in a temp root, one without beatd/.venv
// and one with a stub env python3 (--dry-run never runs it), so the result does not depend on this checkout's env.
const roots = [];
after(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
function startRoot(withEnv) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'start-beatd-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, 'tools'));
  fs.mkdirSync(path.join(root, 'beatd', 'pins'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'tools', 'start-beatd.sh'), path.join(root, 'tools', 'start-beatd.sh'));
  fs.copyFileSync(path.join(REPO, 'beatd', 'pins', 'beatd.txt'), path.join(root, 'beatd', 'pins', 'beatd.txt'));
  if (withEnv) {
    fs.mkdirSync(path.join(root, 'beatd', '.venv', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(root, 'beatd', '.venv', 'bin', 'python3'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  }
  return root;
}
function startDry(root, args, beatdIn) {
  const env = { ...process.env, BEATD_RELAY: '' };
  delete env.BEATD_IN;
  if (beatdIn !== undefined) env.BEATD_IN = beatdIn;
  return spawnSync('sh', [path.join(root, 'tools', 'start-beatd.sh'), '--dry-run', ...args], { encoding: 'utf8', env, timeout: 30e3 });
}

test('tools/start-beatd.sh: madmom by default with the input from --in or BEATD_IN, and the env python (--dry-run, a stub beatd/.venv)', () => {
  const sh = path.join(REPO, 'tools', 'start-beatd.sh');
  assert.equal(spawnSync('sh', ['-n', sh]).status, 0);
  const root = startRoot(true), py = path.join(root, 'beatd', '.venv', 'bin', 'python3');
  const line = r => { assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  assert.equal(line(startDry(root, [], 'CODEC')), `cd ${root} && ${py} -m beatd --relay ws://127.0.0.1:8790/relay?v=1 --source madmom --in CODEC`, 'no arguments, BEATD_IN=CODEC');
  assert.equal(line(startDry(root, ['--in', 'CODEC'])), `cd ${root} && ${py} -m beatd --relay ws://127.0.0.1:8790/relay?v=1 --in CODEC --source madmom`, '--in CODEC');
  assert.equal(line(startDry(root, ['--in', 'M-Track'], 'CODEC')), `cd ${root} && ${py} -m beatd --relay ws://127.0.0.1:8790/relay?v=1 --in M-Track --source madmom`, '--in wins over BEATD_IN');
  assert.equal(line(startDry(root, ['--source', 'madmom'], 'CODEC')), `cd ${root} && ${py} -m beatd --relay ws://127.0.0.1:8790/relay?v=1 --source madmom --in CODEC`, 'an explicit madmom takes BEATD_IN too');
  assert.equal(line(startDry(root, ['--source', 'fake:120'], 'CODEC')), `cd ${root} && ${py} -m beatd --relay ws://127.0.0.1:8790/relay?v=1 --source fake:120`, 'the fake: BEATD_IN not used');
  assert.match(line(startDry(root, ['--source', 'fake:128', '--relay', 'ws://10.0.0.2:8790/relay?v=1'])), /-m beatd --source fake:128 --relay ws:\/\/10\.0\.0\.2:8790\/relay\?v=1$/);
  const env = spawnSync('sh', [path.join(root, 'tools', 'start-beatd.sh'), '--dry-run', '--source', 'fake:120'], { encoding: 'utf8', env: { ...process.env, BEATD_RELAY: 'ws://127.0.0.1:9999/relay?v=1' } }).stdout;
  assert.match(env, /--relay ws:\/\/127\.0\.0\.1:9999\/relay\?v=1/);
  // the protocol doc lists the source message now
  const doc = fs.readFileSync(path.join(REPO, 'docs', 'BEAT_RELAY_PROTOCOL.md'), 'utf8');
  assert.match(doc, /\| `source` \| beatd \(the Mac\) \|/);
});

test('tools/start-beatd.sh: no input stops with the inputs and an example line; without beatd/.venv madmom stops with the build line, the fake runs in python3 (--dry-run)', () => {
  for (const withEnv of [true, false]) {
    const root = startRoot(withEnv);
    const r = startDry(root, []);
    assert.equal(r.status, 1, `no arguments, no BEATD_IN, ${withEnv ? 'with' : 'without'} the env: stops`);
    assert.equal(r.stdout, '', 'nothing printed as a command');
    assert.match(r.stderr, /^start-beatd: madmom needs an input: give --in <part of its name>, or set BEATD_IN\. Nothing started\.$/m);
    assert.match(r.stderr, /^(The audio inputs this Mac can see:|No audio input found: .*|\(no system_profiler here, so no list of the audio inputs\))$/m);
    assert.match(r.stderr, /^  sh tools\/start-beatd\.sh --in CODEC$/m);
    assert.match(r.stderr, /^  BEATD_IN=CODEC sh tools\/start-beatd\.sh$/m);
  }
  const root = startRoot(false);
  for (const [args, beatdIn] of [[[], 'CODEC'], [['--in', 'CODEC']], [['--source', 'madmom', '--in-file', 'x.wav']]]) {
    const r = startDry(root, args, beatdIn);
    assert.equal(r.status, 1, `${args.join(' ') || 'BEATD_IN=CODEC'} without the env: stops`);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^start-beatd: madmom needs the live env beatd\/\.venv; build it from .*: conda create -y -p beatd\/\.venv .* && beatd\/\.venv\/bin\/python -m pip install -r beatd\/pins\/beatd\.txt$/m);
  }
  for (const [args, want] of [[['--source', 'fake:120'], '--source fake:120'], [['--source=fake:128', '--in-file', 'x.wav'], '--source=fake:128 --in-file x.wav']]) {
    const r = startDry(root, args, 'CODEC');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), `cd ${root} && python3 -m beatd --relay ws://127.0.0.1:8790/relay?v=1 ${want}`, 'the fake without the env: the system python3, BEATD_IN not used');
  }
  const r = startDry(root, ['--source', 'fake:120', '--in', 'CODEC']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^start-beatd: --in needs the live env beatd\/\.venv/);
});
