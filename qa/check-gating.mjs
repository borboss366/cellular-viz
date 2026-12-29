// check-shared's #88 gating and its drop row (issue #372, 29 Nov): which pages' failing rows block (❌) and which only
// warn (⚠️), and what the "a drop inside the measured 60 s" row says. Pure, so node --test can load it
// (qa/runner/test/check-gating.test.mjs); qa/check-shared.mjs reads the page and writes the rows.
//
// Gating (VIZ research, 28 Oct, so #80 auto-merge isn't blocked): pages that existed before #88 (LEGACY) are gated only
// once they have __qa.forceDrop(); until then a failing row shows ⚠️ "would fail". New scenes are always gated.
// A page with no musical drop (no sections, nothing to drop into) declares it with __qa.noDrop = true (#372): it is
// gated like any page, and its drop row reads ℹ️ "not measured" instead of ❌. No forceDrop is called and the measured
// windows run as they are. A page with both keeps its hook: the drop is measured.
// When a page gets its hook or its declaration, drop it from LEGACY in the same PR, so a lost one fails again.

export const LEGACY = new Set(['01-gray-scott', '02-lenia', '03-lenia-audio', '04-lenia-metronome', '05-flow-lenia', '06-lenia-effects', '07-particle-lenia',
  '09-riemann', '10-bsd', '11-riemann-show',
  '16-hodge-kaleidoscope']);   // 08, 17, 19 left with #703 (29 Dec): their pages went to trash/ at the user's word
                               // 12, 14, 18 left with #94 (29c3e9c, 29 Oct); 23, 25 left with #127 (30 Oct): they have __qa.forceDrop;
                               // 13 left with #372 (29 Nov): it declares __qa.noDrop (no musical drop)
// 06-lenia-effects.html and 16-hodge-kaleidoscope.html were deleted 11 Dec (027c3e57; #703): their modules run on the
// scene host, which check-shared names 'scene', so those two entries match no page now. They stay, as the record of
// the ruling, until the user says otherwise.
// by file name only (VIZ research's ruling on #124): 16b (#84) was in flight before #88; 16-neon-lines (16c, its page deleted 11 Dec) and every
// later page are new scenes, so their flash and GPU rows are hard gates (❌), never ⚠️

export const DROP_ROW = '__qa.forceDrop() puts a drop inside the measured 60 s';

/** { legacy, hook, noDrop, gated }: a page is gated unless it is from before #88 with neither a hook nor a declaration */
export function gating(id, { hook = false, noDrop = false } = {}) {
  const legacy = LEGACY.has(id), declared = noDrop === true;   // only true declares, as the page reads it (qa.noDrop === true)
  return { legacy, hook: !!hook, noDrop: declared, gated: !legacy || !!hook || declared };
}

/** the drop row: { pass: true | false | 'warn' | null (ℹ️), detail }. p: the GPU pass ({ hook, drop, noDrop }) */
export function dropRow(p, legacy) {
  if (p.hook) return { pass: p.drop === 'forceDrop', detail: p.drop ? `__qa.${p.drop}() at 20 s` : 'the hook did not run' };
  if (p.noDrop === true) return { pass: null, detail: 'not measured: the page has no musical drop (__qa.noDrop)' };
  if (legacy) return { pass: 'warn', detail: 'hook missing (page from before #88)' };
  return { pass: false, detail: p.drop ? `__qa.${p.drop}() at 20 s, not __qa.forceDrop()` : 'no __qa.forceDrop hook (required by #88 for new scenes; a page with no musical drop sets __qa.noDrop = true)' };
}

/** the "GPU time measured" row when the box timed too few frames (#372): a page that runs the GPU timer itself (13 Flow
 *  Lab) can't be wrapped, so on a gated page that row fails until the page reports its own times as __qa.perf
 *  ([{ module, method, gpuMs: [...] }]); elsewhere (no WebGL2 canvas, a short run) it stays ⚠️ as before */
export function gpuUnmeasured(method, gated) {
  if (gated && method === 'page uses the timer itself') return { pass: false, hint: ' · the page times the GPU itself: report the times as __qa.perf [{ module, method, gpuMs }] so the GPU gate can bind (#372)' };
  return { pass: 'warn', hint: '' };
}

/** the gating row's detail */
export function gatingDetail(g) {
  if (!g.gated) return 'report-only: page from before #88 without __qa.forceDrop or __qa.noDrop';
  if (!g.legacy) return g.noDrop && !g.hook ? 'gated: new scene with no musical drop (__qa.noDrop)' : 'gated: new scene';
  return g.hook ? 'gated: page from before #88 that has __qa.forceDrop' : 'gated: page from before #88 that declares __qa.noDrop';
}

// The general flash row is a notice for every scene (the user, 1 Dec evening, #427): it counts single pixels and fires
// on fine structure that moves (ink, kh, Gauge Lattice) with no area flashing as a whole. It stays in every report with
// its numbers, as ⚠️ "flash notice", and never fails a run; the PR comment names it on its first lines and a scene with
// a notice does not join the test set by itself (qa/runner/test-set.mjs qaVerdict). Red flash, the light and comfort
// rows and GPU still bind. This replaces the per-page list of 30 Oct (23, 25), which it covers.
export const GENERAL_FLASH = 'general flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window';
export const FLASH_NOTICE = 'flash notice';
/** the general flash row: { pass: true | 'warn', detail }. good: the capture kept ≥ 55 fps (else ⚠️ not measured) */
export function generalFlashRow({ good, fps, failing, worst = 0, at = null, t = null }) {
  const where = `worst ${(100 * worst).toFixed(1)} %${at ? ` at ${at} (t ${t} s)` : ''}`;
  if (!good) return { pass: 'warn', detail: `not measured: analysed only ${(+fps).toFixed(1)} fps · ${failing} failing frames · ${where}` };
  if (!failing) return { pass: true, detail: `0 failing frames · ${where}` };
  return { pass: 'warn', detail: `${FLASH_NOTICE}: ${(100 * worst).toFixed(1)} % of a window · report-only, the user looks (#427) · ${failing} failing frames · ${where}` };
}
