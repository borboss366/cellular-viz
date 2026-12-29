// 55 Particle Lenia ("Living Rosette"): experiment value.* gates checked on a real GPU in muted headless Chrome
// (skipped when Chrome is absent at DEFAULT_CHROME). Finds 55's experiment file by id so it stays green
// after the file is renamed to <PR>.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from '../../../tools/headless-lib.mjs';
import { STEPPER } from './flow-lab-proof-lib.mjs';

const CHROME_LIMIT_MS = 180e3;
const hasChrome = fs.existsSync(DEFAULT_CHROME), FRAMES = 360;
const EXP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../experiments');

function loadSpec() {
  for (const name of fs.readdirSync(EXP_DIR)) {
    if (!name.endsWith('.json') || name === 'example.json') continue;
    const j = JSON.parse(fs.readFileSync(path.join(EXP_DIR, name), 'utf8'));
    if (j && j.id === '55-particle-lenia') return j;
  }
  throw new Error('no qa/experiments/*.json found for 55-particle-lenia');
}

function passes(g, v) {
  if (g.equals !== undefined) return v === g.equals;
  return (g.min === undefined || v >= g.min) && (g.max === undefined || v <= g.max);
}

const VARIANTS = ['g1', 'g0', 'g3', 'nobeat', 'stir', 'sec2', 'rosettes0', 'rosettes1'];

test('55: experiment value.* rows pass in headless Chrome across core variants', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async t => {
  const SPEC = loadSpec();
  let srv = null, C = null;
  try {
    srv = await serveExperiments({ port: 0 });
    C = await launchChrome({ prefix: 'pl55-values-', name: 'particle-lenia55-values.test.mjs', limitMs: CHROME_LIMIT_MS });
    const read = `JSON.stringify({ ${Object.entries(SPEC.values).map(([k, e]) => `${JSON.stringify(k)}: (() => { try { return ${e}; } catch (e) { return 'throws'; } })()`).join(', ')} })`;
    for (const name of VARIANTS) {
      const v = SPEC.variants.find(x => x.name === name);
      const q = new URLSearchParams({
        ...SPEC.params,
        ...Object.fromEntries(Object.entries(v.params).map(([k, x]) => [k, String(x)])),
        clock: 'metronome',
        audio: 'clock',
      });
      const p = await C.openPage({ url: `${srv.base}/scene.html?${q}`, width: 1920, height: 1080, init: STEPPER });
      let ready = false;
      for (let i = 0; i < 100 && !ready; i++) {
        ready = await p.evaluate(`!!(window.__flowStep && window.__qa && __qa.clock && __qa.particleLenia && document.readyState === 'complete')`).catch(() => false);
        if (!ready) await new Promise(r => setTimeout(r, 50));
      }
      assert.ok(ready, `${name}: scene started`);
      await p.evaluate(`(() => { for (let i = 0; i < ${FRAMES}; i++) { __flowStep.advance(); __flowStep.frame(); } })()`);
      const vals = JSON.parse(await p.evaluate(`(() => { const __qa = window.__qa; return ${read}; })()`));
      await p.close();
      t.diagnostic(`${name}: g ${vals.g}, w ${vals.w}, rosettes ${vals.rosettes} (N ${vals.N}), figure ${vals.figure}, kicks ${vals.kicks}, stirOk ${vals.stirOk}`);
      for (const g of SPEC.gates.filter(g => g.metric.startsWith('value.') && !g.report)) {
        const applies = g.variant === undefined || (Array.isArray(g.variant) ? g.variant.includes(name) : g.variant === name);
        if (!applies) continue;
        const k = g.metric.slice(6);
        assert.ok(passes(g, vals[k]), `${name}: "${g.name}" read ${JSON.stringify(vals[k])}`);
      }
    }
  } finally {
    if (C) await C.close();
    if (srv) srv.close();
  }
});
