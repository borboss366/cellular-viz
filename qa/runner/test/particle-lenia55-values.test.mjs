// 55 Particle Lenia ("Living Rosette"): experiment value.* gates checked on a real GPU in muted headless Chrome
// (skipped when Chrome is absent at DEFAULT_CHROME). Finds 55's experiment file by id so it stays green
// after the file is renamed to <PR>.json.
//
// Per-pass & full-frame GPU timer benchmark (1080p and 1440p, EXT_disjoint_timer_query_webgl2):
//   node qa/runner/test/particle-lenia55-values.test.mjs --gpu-timers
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
const GPU_TIMER_MODE = process.argv.includes('--gpu-timers');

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

async function runGpuTimers() {
  if (!hasChrome) throw new Error(`no Chrome at ${DEFAULT_CHROME}`);
  const srv = await serveExperiments({ port: 0 });
  const C = await launchChrome({ prefix: 'pl55-gpu-', name: 'particle-lenia55-values.test.mjs', limitMs: CHROME_LIMIT_MS });
  try {
    // Open each target viewport in its own clean document (no competing background scene.html WebGL2 loop, 1:1 viewport)
    // and drive one query per rAF callback (sequential, never nested, polled on later rAFs — matching qa/check-shared.mjs).
    const measureViewport = async (width, height) => {
      const p = await C.openPage({ url: `${srv.base}/55-particle-lenia.mjs`, width, height });
      try {
        return await p.evaluate(`(async () => {
          const { createScene } = await import('${srv.base}/55-particle-lenia.mjs');
          const STAGES = ['sim', 'piv', 'pot', 'shade', 'bloomFinal'];
          const pct = (arr, q) => {
            if (!arr.length) return 0;
            const s = [...arr].sort((a, b) => a - b);
            return +s[Math.min(s.length - 1, Math.floor(s.length * q))].toFixed(3);
          };
          const statsOf = arr => ({ n: arr.length, p50: pct(arr, 0.50), p95: pct(arr, 0.95), p99: pct(arr, 0.99) });

          const width = ${width}, height = ${height};
          const c = document.createElement('canvas');
          c.width = width; c.height = height;
          c.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
          document.body.replaceChildren(c);
          const gl = c.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false });
          const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
          if (!ext) throw new Error('EXT_disjoint_timer_query_webgl2 unavailable');

          // Tag created programs in init() compile order: 0 sim, 1 piv (MRT pivot+offset), 2 cam, 3 splat, 4 far, 5 field, 6 beads, 7 down, 8 up, 9 final
          const stageNames = ['sim', 'piv', 'sim', 'pot', 'pot', 'shade', 'shade', 'bloomFinal', 'bloomFinal', 'bloomFinal'];
          const progStage = new Map();
          let progIdx = 0;
          const origCreate = gl.createProgram.bind(gl);
          const origUse = gl.useProgram.bind(gl);
          const origClear = gl.clear.bind(gl);
          gl.createProgram = () => {
            const pr = origCreate();
            progStage.set(pr, stageNames[progIdx++] || 'other');
            return pr;
          };

          let hookStage = null, hookClear = null;
          gl.useProgram = pr => {
            if (hookStage) hookStage(pr ? (progStage.get(pr) || 'other') : null);
            return origUse(pr);
          };
          gl.clear = mask => {
            if (hookClear) hookClear();
            return origClear(mask);
          };

          const S = createScene();
          S.init(gl, { width, height, seed: 1, renderScale: 0.75 });
          let fClock = 0;
          const stepFrame = (rosettesKnob) => {
            const f = fClock++;
            S.frame({
              t: f / 60,
              beats: (f * 2) / 60,
              kicks: f % 30 === 0 ? [0] : [],
              snares: f % 60 === 30 ? [0] : [],
              hats: f % 15 === 0 ? [0] : [],
              controls: { rosettes: rosettesKnob, beatGain: 1, intensity: 1 },
            });
          };

          const nextRaf = () => new Promise(r => requestAnimationFrame(r));

          const modes = [
            [0.0, 'rosettes=0 (N=200)'],
            [0.5, 'rosettes=0.5 (N=456 default)'],
            [1.0, 'rosettes=1.0 (N=584 max)'],
          ];
          const out = {};
          for (const [rk, label] of modes) {
            for (let w = 0; w < 90; w++) {
              await nextRaf();
              stepFrame(rk);
            }
            gl.getParameter(ext.GPU_DISJOINT_EXT);

            const pending = [];
            const fullTimes = [];
            const stageTimes = { sim: [], piv: [], pot: [], shade: [], bloomFinal: [] };
            const poll = () => {
              while (pending.length) {
                const [bucket, q] = pending[0];
                if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
                const dis = gl.getParameter(ext.GPU_DISJOINT_EXT);
                const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
                gl.deleteQuery(q);
                pending.shift();
                if (!dis) bucket.push(ns / 1e6);
              }
            };

            // 1) 120 rAF frames of full-frame GPU timers (1 query per rAF callback, matching qa/check-shared.mjs):
            for (let i = 0; i < 120; i++) {
              await nextRaf();
              poll();
              const q = gl.createQuery();
              gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
              stepFrame(rk);
              gl.endQuery(ext.TIME_ELAPSED_EXT);
              pending.push([fullTimes, q]);
            }

            // 2) 150 rAF frames (30 samples x 5 stages), timing strictly 1 contiguous stage query per rAF callback:
            for (let i = 0; i < 150; i++) {
              await nextRaf();
              poll();
              const target = STAGES[i % STAGES.length];
              let frameQ = null, qOpen = false;
              hookStage = nextStage => {
                if (!qOpen && nextStage === target && !frameQ) {
                  frameQ = gl.createQuery();
                  gl.beginQuery(ext.TIME_ELAPSED_EXT, frameQ);
                  qOpen = true;
                } else if (qOpen && nextStage !== target) {
                  gl.endQuery(ext.TIME_ELAPSED_EXT);
                  qOpen = false;
                }
              };
              hookClear = () => {
                if (qOpen && target === 'piv') {
                  gl.endQuery(ext.TIME_ELAPSED_EXT);
                  qOpen = false;
                } else if (!qOpen && target === 'pot' && !frameQ) {
                  frameQ = gl.createQuery();
                  gl.beginQuery(ext.TIME_ELAPSED_EXT, frameQ);
                  qOpen = true;
                }
              };
              stepFrame(rk);
              if (qOpen) { gl.endQuery(ext.TIME_ELAPSED_EXT); qOpen = false; }
              hookStage = null;
              hookClear = null;
              if (frameQ) pending.push([stageTimes[target], frameQ]);
            }

            for (let drain = 0; drain < 20 && pending.length; drain++) {
              await nextRaf();
              poll();
            }
            for (const [, q] of pending) gl.deleteQuery(q);

            out[label] = {
              N: S.qa.view.N,
              render: S.qa.view.render,
              fullFrameMs: statsOf(fullTimes),
              stagesMs: Object.fromEntries(Object.entries(stageTimes).map(([k, v]) => [k, statsOf(v)])),
            };
          }
          S.dispose();
          document.body.replaceChildren();
          return out;
        })()`);
      } finally {
        await p.close();
      }
    };

    const report = {
      '1920x1080': await measureViewport(1920, 1080),
      '2560x1440': await measureViewport(2560, 1440),
    };
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await C.close();
    srv.close();
  }
}

if (GPU_TIMER_MODE) {
  await runGpuTimers();
} else {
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
}
