// qa/check-13-ends.mjs judged on a mocked browser (review #569, second round): the middle case is held to fixed bounds,
// not to itself, so a middle that blows up while staying finite fails; the other cases are bounded by the middle only
// once it passed. The verbatim script runs in a child node, with 'playwright' resolved to a stand-in whose page returns
// the samples given here (no Chrome, no GPU: what the box's run measures is the box's).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const MOCK = `
const data = JSON.parse(process.env.MOCK_ENDS);
export const chromium = { launch: async () => ({
  newPage: async () => { let url = '';
    return { on() {}, goto: async u => { url = u; }, addStyleTag: async () => {}, waitForTimeout: async () => {}, click: async () => {}, close: async () => {},
      evaluate: async () => ({ frames: 1000, p95: 9, over20Pct: 0, caught: [], iters: 20, gpuMs: 3, values: {}, factors: {}, mapped: true,
        samples: /qaControls|beatGain/.test(url) ? data.other : data.middle }) }; },
  close: async () => {} }) };`;
const HOOKS = `export async function resolve(s, c, next) { return s === 'playwright' ? { url: process.env.MOCK_PW, shortCircuit: true } : next(s, c); }`;

function run(middle, other) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ends-'));
  fs.writeFileSync(path.join(tmp, 'pw.mjs'), MOCK);
  fs.writeFileSync(path.join(tmp, 'hooks.mjs'), HOOKS);
  fs.writeFileSync(path.join(tmp, 'reg.mjs'), `import { register } from 'node:module'; register(${JSON.stringify(pathToFileURL(path.join(tmp, 'hooks.mjs')).href)});`);
  const out = path.join(tmp, 'out');
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(tmp, 'reg.mjs')).href, path.join(root, 'qa', 'check-13-ends.mjs'),
    '--seconds', '8', '--recipes', 'vortex', '--only', 'energy 1', '--out', out],
  // a time limit (#707): the script starts a Chromium for real, here a stand-in's
  { env: { ...process.env, MOCK_PW: pathToFileURL(path.join(tmp, 'pw.mjs')).href, MOCK_ENDS: JSON.stringify({ middle, other }) }, encoding: 'utf8', timeout: 60e3 });
  if (r.error?.code === 'ETIMEDOUT') throw new Error(`check-13-ends.test.mjs: qa/check-13-ends.mjs ran past its time limit of 60 s and was stopped`);
  const json = JSON.parse(fs.readFileSync(path.join(out, 'ends.json'), 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
  return { code: r.status, cases: json.recipes.vortex.cases, middle: json.recipes.vortex.middle, log: r.stdout + r.stderr };
}
const S = (rel, sp) => rel.map((x, i) => ({ finite: true, rel: x, meanSpeed: sp[i] }));
const calm = S([1e-5, 1e-5, 1e-5, 1e-5], [80, 85, 82, 84]);

test('a calm middle passes and bounds the other cases by itself', () => {
  const r = run(calm, S([2e-5, 2e-5, 2e-5, 2e-5], [120, 130, 125, 128]));
  assert.equal(r.code, 0, r.log);
  assert.ok(r.cases.middle.pass && r.cases['energy 1'].pass);
  assert.equal(r.middle.speedMax, 85);
  // the same case over 10 x the middle's speed fails against it
  const r2 = run(calm, S([2e-5, 2e-5, 2e-5, 2e-5], [900, 900, 900, 900]));
  assert.equal(r2.code, 1);
  assert.match(r2.cases['energy 1'].why.join(), /speed 900\.0 > 850\.0/);
});

test('a middle blowing up while finite fails on its own fixed bounds (it no longer bounds itself)', () => {
  // the review's case: rel 0.05 -> 5, speed 10 -> 1000, every value finite
  const r = run(S([0.05, 0.5, 2, 5], [10, 100, 400, 1000]), calm);
  assert.equal(r.code, 1, r.log);
  assert.equal(r.cases.middle.pass, false);
  assert.match(r.cases.middle.why.join(), /rel 5\.000 > 0\.500/);
  assert.match(r.cases.middle.why.join(), /growing/);
  // and the other cases are not bounded by it: no reference kept, and they say why
  assert.equal(r.middle, null);
  assert.equal(r.cases['energy 1'].pass, false);
  assert.ok(r.cases['energy 1'].why.includes('no passed middle to bound by'));
});

test('a middle inside the ceilings but growing from half-way fails', () => {
  const r = run(S([1e-5, 1e-5, 1e-5, 1e-5], [50, 100, 200, 300]), calm);
  assert.equal(r.cases.middle.pass, false);
  assert.match(r.cases.middle.why.join(), /speed growing 100\.0 -> 300\.0/);
  // over the fixed speed ceiling, not growing
  const r2 = run(S([1e-5, 1e-5, 1e-5, 1e-5], [1200, 1200, 1200, 1200]), calm);
  assert.match(r2.cases.middle.why.join(), /speed 1200\.0 > 1000\.0/);
});
