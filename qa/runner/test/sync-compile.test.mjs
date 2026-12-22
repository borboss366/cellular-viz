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
  // empty or undefined gets the default, as test-pr.sh's ${radeonsi_sync_compile:-true}
  assert.equal(jobEnv({ radeonsi_sync_compile: '' }).radeonsi_sync_compile, 'true');
  assert.equal(jobEnv({ radeonsi_sync_compile: undefined }).radeonsi_sync_compile, 'true');
  const base = { radeonsi_sync_compile: '' }; jobEnv(base);
  assert.equal(base.radeonsi_sync_compile, '', 'the base is not changed');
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

// The options object of each chromium.launch({...}) in src, read in full (balanced braces; quotes and template
// literals skipped as text, their ${} balance), and every env in it, at any depth (also inside a conditional spread):
// the value's text, or 'shorthand'. A launch with no env gets process.env from Playwright.
function launches(src) {
  const out = [];
  for (const m of src.matchAll(/chromium\.launch\(\s*\{/g)) {
    const start = m.index + m[0].length - 1;
    // stack: '{' an object or block, '$' a template's ${...}, '`' inside a template's text
    const stack = [];
    let i = start, q = null;
    for (; i < src.length; i++) {
      const c = src[i], top = stack[stack.length - 1];
      if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
      if (top === '`') {
        if (c === '\\') i++;
        else if (c === '`') stack.pop();
        else if (c === '$' && src[i + 1] === '{') { stack.push('$'); i++; }
        continue;
      }
      if (c === "'" || c === '"') q = c;
      else if (c === '`') stack.push('`');
      else if (c === '{') stack.push('{');
      else if (c === '}') { stack.pop(); if (!stack.length) break; }
    }
    assert.equal(stack.length, 0, `an unbalanced launch at ${m.index}`);
    const opts = src.slice(start, i + 1), envs = [];
    for (const e of opts.matchAll(/(?<![.\w$])env\b\s*/g)) {
      const rest = opts.slice(e.index + e[0].length);
      if (rest[0] === ',' || rest[0] === '}') { envs.push('shorthand'); continue; }
      if (rest[0] !== ':') continue;   // the word in some other place, not a key
      const v = rest.slice(1).trimStart();
      envs.push(v.startsWith('{') ? v : (v.match(/^[\w.$]+/) || [v.slice(0, 40)])[0]);
    }
    out.push({ opts, envs });
  }
  return out;
}
// an env inherits when it is process.env, an object literal that spreads process.env first, or a variable of the file
// that starts as { ...process.env }
function envInherits(src, value) {
  if (value === 'process.env') return true;
  if (value.startsWith('{')) return /^\{\s*\.\.\.process\.env\b/.test(value);
  const name = value === 'shorthand' ? 'env' : value;
  return new RegExp(`\\b${name.replace(/[.$]/g, '\\$&')}\\s*=\\s*\{\\s*\\.\\.\\.process\\.env\\b`).test(src);
}

test('the launch reader: options in full past a conditional spread, and an env after it is checked', () => {
  const ok = "const env = { ...process.env, A: 1 }; await chromium.launch({ args: [...(gpu ? ['--x'] : [])], ...(SHELL ? { executablePath: SHELL } : {}), env });";
  const bad = "await chromium.launch({ args: ['a'], ...(SHELL ? { executablePath: `${R}/x` } : {}), env: { A: '}' } });";
  const nested = "await chromium.launch({ ...(gpu ? { env: { LIBGL: 1 } } : {}), args: [] });";
  const [o] = launches(ok), [b] = launches(bad), [n] = launches(nested);
  assert.ok(o.opts.endsWith('env }'), 'read past the first })');
  assert.deepEqual(o.envs, ['shorthand']); assert.ok(envInherits(ok, 'shorthand'));
  assert.equal(b.envs.length, 1); assert.equal(envInherits(bad, b.envs[0]), false, 'an env after a conditional spread that drops process.env fails');
  assert.equal(envInherits(nested, n.envs[0]), false, 'an env inside a conditional spread is checked too');
  assert.deepEqual(launches("chromium.launch({ headless: true })")[0].envs, [], 'no env: Playwright passes process.env');
});

test('every Chrome launch under qa/ takes the env it was started with (so both places reach it)', () => {
  const files = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!['node_modules', 'history'].includes(e.name) && !e.name.startsWith('.')) walk(p); }
    else if (p.endsWith('.mjs') && p !== fileURLToPath(import.meta.url)) files.push(p);
  } };
  walk(QA);
  let n = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const { envs } of launches(src)) {
      n++;
      for (const v of envs) assert.ok(envInherits(src, v), `${path.relative(QA, f)}: a launch's env does not start from process.env: ${v.slice(0, 80)}`);
    }
  }
  assert.ok(n > 20, `the launches were found (${n})`);
});
