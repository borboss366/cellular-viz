// 52 Falling Leaves: the experiment file's value rows, read the way the box reads them, on a real GPU (headless Chrome
// on the Mac; skipped where there is no Chrome at DEFAULT_CHROME). viz-641-1 read -1 for g on every run: the gate
// reads __qa.beat.g, which the host fills from the scene's metrics.beat, and 52 published a bare number there.
// Here: g1, g0, g3 and nobeat with qa/experiments/641.json's params and its own value expressions; every value.*
// gate of those variants must pass.
//   node --test qa/runner/test/falling-leaves52-values.test.mjs
// Its own muted headless Chrome over this checkout's experiments/, the metronome clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from '../../../tools/headless-lib.mjs';
// its Chrome is killed past this and the test fails with its name, never hangs the suite (#707); 3x its time alone, 180 s at least
const CHROME_LIMIT_MS = 180e3;

const hasChrome = fs.existsSync(DEFAULT_CHROME), SECS = 6;
const SPEC = JSON.parse(fs.readFileSync(new URL('../../experiments/641.json', import.meta.url), 'utf8'));
const VARIANTS = ['g1', 'g0', 'g3', 'nobeat'];

function passes(g, v) {
  if (g.equals !== undefined) return v === g.equals;
  return (g.min === undefined || v >= g.min) && (g.max === undefined || v <= g.max);
}

test('52: the experiment file\'s value rows read real values (g 0 / 3 / 1, not -1) for g1, g0, g3, nobeat', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async t => {
  let srv = null, C = null;
  try {
    srv = await serveExperiments({ port: 0 }); C = await launchChrome({ prefix: 'fl52-values-', name: 'falling-leaves52-values.test.mjs', limitMs: CHROME_LIMIT_MS });
    const read = `JSON.stringify({ ${Object.entries(SPEC.values).map(([k, e]) => `${JSON.stringify(k)}: (() => { try { return ${e}; } catch (e) { return 'throws'; } })()`).join(', ')} })`;
    for (const name of VARIANTS) {
      const v = SPEC.variants.find(x => x.name === name);
      const q = new URLSearchParams({ ...SPEC.params, ...Object.fromEntries(Object.entries(v.params).map(([k, x]) => [k, String(x)])), clock: 'metronome', audio: 'clock' });
      const p = await C.openPage({ url: `${srv.base}/scene.html?${q}`, width: 1920, height: 1080 });
      await new Promise(r => setTimeout(r, SECS * 1000));
      const vals = JSON.parse(await p.evaluate(`(() => { const __qa = window.__qa; return ${read}; })()`));
      await p.close();
      t.diagnostic(`${name}: g ${vals.g}, beat ${vals.beat}, w ${vals.w}, kicks ${vals.kicks}, share ${vals.share}`);
      for (const g of SPEC.gates.filter(g => g.metric.startsWith('value.') && !g.report && (g.variant || []).includes(name))) {
        const k = g.metric.slice(6);
        assert.ok(passes(g, vals[k]), `${name}: "${g.name}" read ${vals[k]}`);
      }
    }
  } finally { if (C) await C.close(); if (srv) srv.close(); }
});
