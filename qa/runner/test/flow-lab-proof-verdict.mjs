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
//
// Two modes (the user, 22 Dec, after #564's box run: plume, before = before' and after = after' but after != before,
// FAILED by rule 1, then 4 equal renders in the retry, so "PASS (1 flaky)": the box can go odd twice in a row the same
// way, so four renders do not stop a flaky pass there):
//   strict   (the Mac): the four rules above, exactly; the Mac is the gate, any difference fails there.
//   advisory (the box): every outcome that FAILS in strict mode because after != before is NOT JUDGED instead, a SKIP
//            named with its hashes and the GPU state; never FAIL, never flaky. Rule 4 stays: if every case is not
//            judged the run FAILS, so a change that alters every case is still seen on the box.
// Which: process.platform === 'linux' is advisory (the box runs Linux, the Mac darwin); FLOW_LAB_PROOF_MODE=strict or
// =advisory overrides it (a scratch run on the Mac forces advisory so). Never the GPU's name. The node net is strict on
// both machines; this file does not touch it.
import fs from 'node:fs';
import path from 'node:path';

/** What differs between two renders of a case: the stills, divergenceRMS(), dyeMass(); [] when they are the same. */
export function differs(x, y, stills) {
  return [...stills.filter(f => x.stills[f].sha !== y.stills[f].sha).map(f => `the still at frame ${f}`),
    ...(JSON.stringify(x.divergenceRMS) !== JSON.stringify(y.divergenceRMS) ? ['divergenceRMS()'] : []),
    ...(x.dyeMass !== y.dyeMass ? ['dyeMass()'] : [])];
}

/** @typedef {'strict' | 'advisory'} ProofMode */
export const PROOF_MODES = /** @type {const} */ (['strict', 'advisory']);

/**
 * The mode on this machine: FLOW_LAB_PROOF_MODE if set (strict | advisory, anything else throws), else advisory on
 * Linux (the box) and strict elsewhere (the Mac).
 * @returns {{ mode: ProofMode, by: string }}
 */
export function proofMode({ platform = process.platform, env = process.env } = {}) {
  const forced = env.FLOW_LAB_PROOF_MODE;
  if (forced !== undefined && forced !== '') {
    if (!PROOF_MODES.includes(forced)) throw new Error(`FLOW_LAB_PROOF_MODE=${forced}: not one of ${PROOF_MODES.join(', ')}`);
    return { mode: forced, by: `FLOW_LAB_PROOF_MODE=${forced}` };
  }
  return platform === 'linux' ? { mode: 'advisory', by: 'process.platform linux' } : { mode: 'strict', by: `process.platform ${platform}` };
}

/**
 * @param {ProofMode} [mode]  'strict' (the default) or 'advisory': there a strict FAIL is not judged
 * @returns {{ verdict: 'equal' | 'fail' | 'not-judged', why: string }}
 */
export function verdict(renders, stills, mode = 'strict') {
  if (!PROOF_MODES.includes(mode)) throw new Error(`verdict: mode ${mode}`);
  const v = strictVerdict(renders, stills);
  if (mode === 'advisory' && v.verdict === 'fail') return { verdict: 'not-judged', why: `${v.why}: advisory on this machine (a difference is not judged here; the Mac is the strict gate), not judged` };
  return v;
}

/**
 * Rule 4, the run, the same in both modes: no case compared FAILS. null when the run stands, else the reason.
 * @param {string[]} unjudged  the cases not judged
 */
export function runVerdict(unjudged, total, mode) {
  if (!PROOF_MODES.includes(mode)) throw new Error(`runVerdict: mode ${mode}`);
  return unjudged.length < total ? null : `no case was compared (${mode}): not one judged (${unjudged.join(', ')})`;
}

function strictVerdict({ b, a, b2, a2 }, stills) {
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
