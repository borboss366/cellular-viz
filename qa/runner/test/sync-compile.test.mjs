// #562: every pixel-measuring Chrome on the box gets radeonsi_sync_compile=true (qa/runner/gpu.mjs, SYNC_COMPILE). It
// is set in two places, the runner's spawn of its jobs (the page checks, check-shared, exp-run) and qa/test-pr.sh (the
// browser tests), and reaches Chrome because every launch in qa/ takes { ...process.env } or Playwright's default (the
// env). That it reaches the driver inside Chrome's GPU process was shown on the box (#562, 22 Dec: with it, the GPU
// process prints Mesa's "ATTENTION: default value of option radeonsi_sync_compile overridden by environment."; without
// it, and with a wrong name, nothing). No GPU here: the env's path from both places to a launched process.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SYNC_COMPILE, jobEnv } from '../gpu.mjs';

const QA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('jobEnv: adds radeonsi_sync_compile=true, keeps the rest of the env, and a value already set wins', () => {
  assert.deepEqual({ ...SYNC_COMPILE }, { radeonsi_sync_compile: 'true' });
  const e = jobEnv({ PATH: '/x', QA_HOME: '/q' });
  assert.equal(e.radeonsi_sync_compile, 'true');
  assert.equal(e.PATH, '/x'); assert.equal(e.QA_HOME, '/q');
  assert.equal(jobEnv({ radeonsi_sync_compile: 'false' }).radeonsi_sync_compile, 'false', 'an A/B run can switch it off');
  assert.equal(jobEnv().PATH, process.env.PATH, 'the default base is process.env');
});

test('the runner spawns every job with jobEnv(), and a job\'s own launch ({ ...process.env }) passes it on', () => {
  const src = fs.readFileSync(path.join(QA, 'runner', 'runner.mjs'), 'utf8');
  const spawns = src.match(/\bspawn\([^;]*\);/g) || [];
  assert.equal(spawns.length, 1, 'one spawn: run(), through which every job goes');
  assert.match(spawns[0], /env: jobEnv\(\)/);
  assert.match(src, /import \{[^}]*\bjobEnv\b[^}]*\} from '\.\/gpu\.mjs';/);
  // a job (node) that launches a child the way the checks launch Chrome: the grandchild sees the variable
  const job = `const { spawnSync } = require('node:child_process');
    const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.env.radeonsi_sync_compile))'], { env: { ...process.env, LD_LIBRARY_PATH: '/x' }, encoding: 'utf8' });
    process.stdout.write(r.stdout);`;
  const base = { ...process.env }; delete base.radeonsi_sync_compile;
  const r = spawnSync(process.execPath, ['-e', job], { env: jobEnv(base), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'true');
});

test('test-pr.sh exports radeonsi_sync_compile=true (a value already set wins) before any node runs', () => {
  const sh = fs.readFileSync(path.join(QA, 'test-pr.sh'), 'utf8');
  const line = 'export radeonsi_sync_compile=${radeonsi_sync_compile:-true}';
  assert.equal(sh.split('\n').filter(l => l === line).length, 1);
  const at = sh.indexOf(line);
  for (const call of ['NODE_LINE=$(node -e', 'node --test --test-reporter=tap $UNIT', 'node --test --test-reporter=tap "$f"'])
    assert.ok(sh.indexOf(call) > at, `set before ${call}`);
  // the line itself, as sh runs it: unset -> true, set -> kept, and a child process sees it
  const run = pre => spawnSync('sh', ['-c', `${pre}${line}; sh -c 'printf %s "$radeonsi_sync_compile"'`], { encoding: 'utf8', env: (({ radeonsi_sync_compile, ...e }) => e)(process.env) });
  assert.equal(run('').stdout, 'true');
  assert.equal(run('radeonsi_sync_compile=false; ').stdout, 'false');
});

test('every Chrome launch under qa/ takes the env it was started with (so both places reach it)', () => {
  const files = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!['node_modules', 'history'].includes(e.name) && !e.name.startsWith('.')) walk(p); }
    else if (p.endsWith('.mjs')) files.push(p);
  } };
  walk(QA);
  let launches = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/chromium\.launch\(\{([^]*?)\}\)/g)) {
      launches++;
      const opts = m[1];
      const envOpt = opts.match(/\benv(?:\s*:\s*([^,}\s]+))?/);
      if (!envOpt) continue;   // no env: Playwright passes process.env
      const name = envOpt[1] || 'env';
      if (name.startsWith('{')) { assert.match(opts, /env:\s*\{\s*\.\.\.process\.env\b/, `${path.relative(QA, f)}: an env literal spreads process.env`); continue; }
      if (name === 'process.env' || name === 'cs.env') continue;
      assert.match(src, new RegExp(`\\b${name.replace('.', '\\.')}\\s*=\\s*\\{\\s*\\.\\.\\.process\\.env\\b`), `${path.relative(QA, f)}: ${name} starts from process.env`);
    }
  }
  assert.ok(launches > 20, `the launches were found (${launches})`);
});
