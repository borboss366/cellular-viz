// The browser net's verdict per case (flow-lab-proof-smoke.test.mjs), and what it says about the GPU, kept apart from
// the browser so the rules have a unit test (flow-lab-proof-verdict.test.mjs).
//
// Each case renders four times, interleaved: before, after, before', after' (#559). The box's GPU (AMD gfx1103, Mesa
// 22.3.6 over ANGLE/GL) now and then renders one commit two ways: two discrete outcomes, the page's CPU state (__qa) the
// same in both, so on the GPU side; seen with llama-server loaded on the same GPU (21 Dec) and without it (22 Dec, #560's
// run: plume twice). The Mac repeats itself. The mechanism is not proven. So a case is judged only when the machine
// repeated itself on it (the user's rules, 22 Dec, through t10):
//   1. before = before' and after = after': compared; any difference FAILS.
//   2. before = before', after != after': if one of them equals before, the other is an odd render: NOT JUDGED.
//      If neither equals before, after differs from a before that repeats: FAILS.
//   3. before != before': NOT JUDGED.
//   4. (the run) no case compared: FAILS (flow-lab-proof-smoke.test.mjs).
// A case not judged is a SKIP with its reason, never a pass and never a flaky pass.
import fs from 'node:fs';
import path from 'node:path';

/** What differs between two renders of a case: the stills, divergenceRMS(), dyeMass(); [] when they are the same. */
export function differs(x, y, stills) {
  return [...stills.filter(f => x.stills[f].sha !== y.stills[f].sha).map(f => `the still at frame ${f}`),
    ...(JSON.stringify(x.divergenceRMS) !== JSON.stringify(y.divergenceRMS) ? ['divergenceRMS()'] : []),
    ...(x.dyeMass !== y.dyeMass ? ['dyeMass()'] : [])];
}

/**
 * @returns {{ verdict: 'equal' | 'fail' | 'not-judged', why: string }}
 */
export function verdict({ b, a, b2, a2 }, stills) {
  const bb = differs(b, b2, stills);
  if (bb.length) return { verdict: 'not-judged', why: `this machine did not repeat itself (before != before': ${bb.join(', ')}), not judged` };
  const aa = differs(a, a2, stills);
  if (!aa.length) {
    const ab = differs(a, b, stills);
    return ab.length ? { verdict: 'fail', why: `after differs from before (both repeated): ${ab.join(', ')}` }
      : { verdict: 'equal', why: "before = before' = after = after'" };
  }
  const odd = !differs(a, b, stills).length ? "after'" : !differs(a2, b, stills).length ? 'after' : null;
  if (odd) return { verdict: 'not-judged', why: `this machine did not repeat itself (after != after': ${aa.join(', ')}; ${odd} is the odd render, the other equals before), not judged` };
  return { verdict: 'fail', why: `after differs from before, which repeated, in both renders (after != after' too: ${aa.join(', ')}): before ${differs(a, b, stills).join(', ')}` };
}

/**
 * A not-judged case's SKIP reason, one line: test-pr keeps only the "# SKIP" line of a passing run (qa/test-pr.sh), so
 * the diagnostics ride on it: each render's stills (6 hex each, at the given frames) and the GPU at each render's start.
 * @param {[string, {stills: object}][]} renders  [name, render] in render order
 * @param {[string, string][]} gpus  [name, fmtGpu(...)] in render order
 */
export function skipReason(why, renders, gpus, stills) {
  const hashes = renders.map(([n, r]) => `${n} ${stills.map(f => r.stills[f].sha.slice(0, 6)).join('/')}`).join(' | ');
  const g = new Set(gpus.map(([, s]) => s)).size === 1 ? gpus[0][1] : gpus.map(([n, s]) => `${n} ${s}`).join(' | ');
  return `${why}; stills ${stills.join('/')}: ${hashes}; GPU at each start: ${g}`.replace(/\s+/g, ' ');
}

// ---- the GPU's state at a render's start, read only (sysfs; on the box inside cv-runner, where test-pr runs it) ----
function gpuDevice(root) {
  let cards = [];
  try { cards = fs.readdirSync(root).filter(d => /^card\d+$/.test(d)).sort(); } catch { return null; }
  for (const c of cards) { const d = path.join(root, c, 'device'); if (fs.existsSync(path.join(d, 'gpu_busy_percent'))) return d; }
  return null;
}
// an empty read is "unknown" (null, printed '?'), never 0: Number('') is 0
const readNum = f => { try { const s = fs.readFileSync(f, 'utf8').trim(), n = s ? Number(s) : NaN; return Number.isFinite(n) ? n : null; } catch { return null; } };

/** gpu_busy_percent and the GPU memory in use, or null where sysfs has no such GPU (the Mac). */
export function gpuState(root = '/sys/class/drm') {
  const d = gpuDevice(root);
  if (!d) return null;
  return { busy: readNum(path.join(d, 'gpu_busy_percent')), vramMB: mb(readNum(path.join(d, 'mem_info_vram_used'))), gttMB: mb(readNum(path.join(d, 'mem_info_gtt_used'))) };
}
const mb = n => n == null ? null : Math.round(n / 1048576);
export const fmtGpu = s => s ? `busy ${s.busy ?? '?'}%, VRAM ${s.vramMB ?? '?'} MB, GTT ${s.gttMB ?? '?'} MB` : 'no GPU state here';

/**
 * Whether llama-server runs, as far as this process can see. In a container (podman's /run/.containerenv, docker's
 * /.dockerenv) the host's processes are not visible, so it says so and does not guess.
 */
export function llamaSeen({ procRoot = '/proc', markers = ['/run/.containerenv', '/.dockerenv'] } = {}) {
  if (markers.some(m => fs.existsSync(m))) return 'llama-server: not visible from the container';
  let pids = [];
  try { pids = fs.readdirSync(procRoot).filter(d => /^\d+$/.test(d)); } catch { return 'llama-server: no process list here'; }
  const found = pids.filter(p => { try { return fs.readFileSync(path.join(procRoot, p, 'comm'), 'utf8').trim() === 'llama-server'; } catch { return false; } });
  return found.length ? `llama-server: running (pid ${found.join(', ')})` : 'llama-server: not running';
}
