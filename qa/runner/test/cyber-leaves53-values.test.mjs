// 53 Cyber Leaves: the experiment file's value rows, read the way the box reads them, on a real GPU (headless Chrome
// on the Mac; skipped where there is no Chrome at DEFAULT_CHROME), as 52's test does for 52 (viz-641-1: g read -1).
// Here: g1, g0, g3, nobeat, drop and the rain, street and glitch ends with 53's experiment file's params and its own
// value expressions; every value.* gate of those variants must pass.
//   node --test qa/runner/test/cyber-leaves53-values.test.mjs
// Its own muted headless Chrome over this checkout's experiments/, the metronome clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from '../../../tools/headless-lib.mjs';
// its Chrome is killed past this and the test fails with its name, never hangs the suite (#707); 3x its time alone, 180 s at least
const CHROME_LIMIT_MS = 360e3;   // 109 s alone on the Mac (29 Dec)

const hasChrome = fs.existsSync(DEFAULT_CHROME), SECS = 12;   // the drop variant's glitch is at bar 4, 8 s in
const DIR = new URL('../../experiments/', import.meta.url);
const SPEC = fs.readdirSync(DIR).filter(n => /^\d+\.json$/.test(n)).map(n => JSON.parse(fs.readFileSync(new URL(n, DIR), 'utf8'))).find(j => j.id === '53-cyber-leaves');
const VARIANTS = ['g1', 'g0', 'g3', 'nobeat', 'drop', 'rain0', 'rain1', 'street0', 'glitch1'];

function passes(g, v) {
  if (g.equals !== undefined) return v === g.equals;
  return (g.min === undefined || v >= g.min) && (g.max === undefined || v <= g.max);
}

test('53: the experiment file\'s value rows read real values for g1, g0, g3, nobeat, drop and some knob ends', { skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}` }, async t => {
  let srv = null, C = null;
  try {
    srv = await serveExperiments({ port: 0 }); C = await launchChrome({ prefix: 'cl53-values-', name: 'cyber-leaves53-values.test.mjs', limitMs: CHROME_LIMIT_MS });
    const read = `JSON.stringify({ ${Object.entries(SPEC.values).map(([k, e]) => `${JSON.stringify(k)}: (() => { try { return ${e}; } catch (e) { return 'throws'; } })()`).join(', ')} })`;
    for (const name of VARIANTS) {
      const v = SPEC.variants.find(x => x.name === name);
      const q = new URLSearchParams({ ...SPEC.params, ...Object.fromEntries(Object.entries(v.params).map(([k, x]) => [k, String(x)])), clock: 'metronome', audio: 'clock' });
      const p = await C.openPage({ url: `${srv.base}/scene.html?${q}`, width: 1920, height: 1080 });
      await new Promise(r => setTimeout(r, SECS * 1000));
      const vals = JSON.parse(await p.evaluate(`(() => { const __qa = window.__qa; return ${read}; })()`));
      await p.close();
      t.diagnostic(`${name}: g ${vals.g}, beat ${vals.beat}, w ${vals.w}, kicks ${vals.kicks}, glitches ${vals.glitches}, drops ${vals.drops}, street ${vals.street}`);
      for (const g of SPEC.gates.filter(g => g.metric.startsWith('value.') && !g.report && (g.variant || []).includes(name))) {
        const k = g.metric.slice(6);
        assert.ok(passes(g, vals[k]), `${name}: "${g.name}" read ${vals[k]}`);
      }
    }
  } finally { if (C) await C.close(); if (srv) srv.close(); }
});
