// Which pages a PR touches (qa/runner/touched.mjs, the runner's poll) and where the shared gates open them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pagesTouched, sharedTarget } from '../touched.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const CHECKS = JSON.parse(fs.readFileSync(path.join(here, '..', 'checks.json'), 'utf8'));   // the runner's own file
const f = (filename, status = 'modified') => ({ filename, status });

// the page's check, as the runner's checkFor picks it from checks.json
const scriptOf = page => (CHECKS[page] || { script: `check-${page.slice(0, 2)}.mjs` }).script;

test('a changed Flow Lab module builds 13-flow-lab with check-13', () => {
  for (const name of ['13-flow-lab-engine.mjs', '13-flow-lab.mjs', '13-flow-lab-music.mjs', '13-flow-lab-set.mjs']) {
    const pages = pagesTouched([f(`experiments/${name}`)], CHECKS);
    assert.deepEqual(pages, ['13-flow-lab'], name);
    assert.equal(scriptOf(pages[0]), 'check-13.mjs');
  }
  // several of its files at once: one build
  assert.deepEqual(pagesTouched([f('experiments/13-flow-lab-engine.mjs'), f('experiments/13-flow-lab-shaders.mjs', 'added'),
    f('experiments/13-flow-lab-recipes.mjs', 'removed')], CHECKS), ['13-flow-lab']);
});

test('a changed NN-name.html page builds as before', () => {
  assert.deepEqual(pagesTouched([f('experiments/12-mass-gap.html')], CHECKS), ['12-mass-gap']);
  assert.deepEqual(pagesTouched([f('experiments/24-paint-pour.html', 'added'), f('experiments/12-mass-gap.html'),
    f('experiments/12-mass-gap.html')], CHECKS), ['24-paint-pour', '12-mass-gap']);
  assert.deepEqual(pagesTouched([f('experiments/13-flow-lab.html', 'renamed')], CHECKS), ['13-flow-lab']);
  // with no checks map at all, the old rule alone
  assert.deepEqual(pagesTouched([f('experiments/12-mass-gap.html'), f('experiments/13-flow-lab-engine.mjs')]), ['12-mass-gap']);
});

test('a deleted page starts no build', () => {
  assert.deepEqual(pagesTouched([f('experiments/13-flow-lab.html', 'removed')], CHECKS), []);
  assert.deepEqual(pagesTouched([f('experiments/09-riemann.html', 'removed'), f('experiments/10-bsd.html')], CHECKS), ['10-bsd']);
});

test("#567's own file list: the page deleted, the scene added → one build of 13-flow-lab", () => {
  const files = [f('experiments/13-flow-lab.html', 'removed'), f('experiments/13-flow-lab.mjs', 'added'),
    f('experiments/set.js'), f('experiments/set.json'), f('experiments/sets-page.mjs'), f('experiments/sets.mjs'),
    f('experiments/stored.js'), f('qa/check-13.mjs'), f('qa/experiments/567.json', 'added'), f('tools/scene-catalogue.mjs')];
  assert.deepEqual(pagesTouched(files, CHECKS), ['13-flow-lab']);
});

test('an unrelated .mjs starts nothing', () => {
  const files = ['experiments/16-hodge-kaleidoscope.mjs', 'experiments/06-lenia-effects.mjs', 'experiments/28-aurora.mjs',
    'experiments/sets.mjs', 'experiments/scene-host.js', 'experiments/13-flow-labx.mjs', 'experiments/13-flow-lab-.mjs',
    'qa/13-flow-lab-engine.mjs', 'experiments/host/13-flow-lab-engine.mjs', 'tools/scene-catalogue.mjs'].map(n => f(n));
  assert.deepEqual(pagesTouched(files, CHECKS), []);
});

test('checks.json: only names directly under experiments/, one * at most', () => {
  const checks = { '50-x': { script: 'check-50.mjs', files: ['50-x.mjs', '50-x-*.mjs', '../qa/*', '*-*.mjs', 7] } };
  assert.deepEqual(pagesTouched([f('experiments/50-x-a.mjs')], checks), ['50-x']);
  assert.deepEqual(pagesTouched([f('qa/check-50.mjs'), f('experiments/50-y.mjs'), f('experiments/50-x-a.js')], checks), []);
  assert.deepEqual(pagesTouched([f('experiments/50-x.mjs')], { '50-x': { script: 'check-50.mjs', files: '50-x.mjs' } }), []);
});

test('sharedTarget: the page itself, else the scene host, else the page as before', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'touched-'));
  try {
    const put = n => fs.writeFileSync(path.join(dir, n), '');
    put('scene.html'); put('13-flow-lab.mjs'); put('12-mass-gap.html');
    assert.deepEqual(sharedTarget(dir, '12-mass-gap'), { page: '12-mass-gap', query: '' });
    assert.deepEqual(sharedTarget(dir, '13-flow-lab'), { page: 'scene', query: 's=13-flow-lab' });
    put('13-flow-lab.html');   // before #567: the page is still there and is what the shared gates open
    assert.deepEqual(sharedTarget(dir, '13-flow-lab'), { page: '13-flow-lab', query: '' });
    assert.deepEqual(sharedTarget(dir, '14-round-point'), { page: '14-round-point', query: '' });
    fs.rmSync(path.join(dir, 'scene.html')); fs.rmSync(path.join(dir, '13-flow-lab.html'));
    assert.deepEqual(sharedTarget(dir, '13-flow-lab'), { page: '13-flow-lab', query: '' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
