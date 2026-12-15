// The shared gates every page build gets on top of its own check (#88): QA box's qa/check-shared.mjs, flash
// (WCAG 2.3.1 general + red) and GPU time, from CHECKS_REF like every check script. Its check.md rows are appended
// to the build's check.md under their own heading, so qa/builds.mjs gates on the ✅/❌ rows; ⚠️ (not measured) and
// ℹ️ rows are report only. SHARED_CHECKS=0 turns it off; SHARED_TIMEOUT_MIN (default 12) bounds one run.
//
// Knob ends (the user's rule, scene skill, 1 Dec): light, flash and GPU gates bind at the middle setting only (no knob
// moved, beat gain 1, every knob at its default). A pass at a knob end (experiment.mjs knobEnd) still runs, but its
// light, flash and GPU rows (KNOB_END_ROWS) become ℹ️ "would fail" / "would pass", marked "knob end, the user's call".
// Its other rows (beat match, clock booking, page errors, the drop and the plumbing rows) gate as before.
import fs from 'node:fs';
import path from 'node:path';
import { knobEnd, KNOB_END, PAGE_RE } from './experiment.mjs';

export const SCRIPT = 'check-shared.mjs';
export const HEADING = '## shared gates (qa/check-shared.mjs)';

// check-shared's light (comfort), flash and GPU-time rows, by the start of their gate name
export const KNOB_END_ROWS = [/^general flash: /, /^red flash: /, /^frame mean L /, /^10° window mean L /, /^window mean rises /,
  /^L ≥ 0\.9 /, /^GPU p95 /, /^scaled solo: 0 rAF frames /];

/** a check.md table row of a light, flash or GPU gate (✅/❌) → its knob-end ℹ️ row; any other line as it is */
export function knobEndRow(line, why) {
  const m = String(line).match(/^\| (.+?) \| (✅|❌) \|(.*)\|$/);
  if (!m || !KNOB_END_ROWS.some(re => re.test(m[1].trim()))) return line;
  return `| ${m[1].trim()} (${KNOB_END}) | ℹ️ | ${m[2] === '❌' ? 'would fail' : 'would pass'} · ${KNOB_END}: ${why} · ${m[3].trim()} |`;
}

/**
 * check-shared's check.md → the block appended to the build's check.md (its own # title dropped). label: a variant pass
 * (experiment files' shared.variants): its heading names it and every row's gate gets a "[label] " prefix, so the
 * builds page tells the default URL's flash row from the variant's.
 */
export function section(md, label = null, query = '', knobEndWhy = null) {
  let lines = String(md).replace(/\r/g, '').split('\n').filter((l, i) => !(i < 3 && /^# /.test(l)));
  if (knobEndWhy) lines = lines.map(l => knobEndRow(l, knobEndWhy));
  if (label) lines = lines.map(l => (/^\| /.test(l) && !/^\| gate \|/.test(l) && !/^\|-/.test(l) ? l.replace(/^\| /, `| [${label}] `) : l));
  const head = (label ? `${HEADING} · variant ${label}${query ? ` (?${query})` : ''}` : HEADING)
    + (knobEndWhy ? ` · ${KNOB_END} (${knobEndWhy}): light, flash and GPU rows report-only` : '');
  return `\n\n${head}\n\n${lines.join('\n').trim()}\n`;
}

const row = (gate, mark, detail) => `| ${gate} | ${mark} | ${String(detail).replace(/[|\n\r]/g, ' ').slice(0, 280)} |`;
const table = rows => `| gate | result | detail |\n|---|---|---|\n${rows.join('\n')}`;

/**
 * Run the shared check for one page build and append its rows to <dest>/check.md.
 *   run: the runner's run(cmd, args, {cwd, timeoutMs}) → {code, out, err}
 *   tree: the unpacked build tree (qa/ from CHECKS_REF, experiments/ from the PR); page: '13-flow-lab'
 *   dest: the build's report folder (has check.md); query: extra page query (host pages: 'w=2560&h=1440&dpr=1')
 *   label: a variant pass (null = the page's default URL): its own folder shared-<label>, its rows prefixed "[label] "
 * → { ran, ok, why }  (ok: the shared check wrote its check.md; the gates themselves are in the rows)
 */
export async function runShared({ run, tree, page, dest, timeoutMs = 12 * 60e3, query = '', label = null, knobEnd: knobEndWhy = null, log = () => {} }) {
  const script = path.join(tree, 'qa', SCRIPT), checkMd = path.join(dest, 'check.md');
  const append = s => fs.appendFileSync(checkMd, s);
  const sec = md => section(md, label, label ? query : '', knobEndWhy);
  if (!fs.existsSync(script)) {
    append(sec(table([row('shared gates', 'ℹ️', `qa/${SCRIPT} is not on the checks ref yet: not run`)])));
    return { ran: false, ok: false, why: 'no script' };
  }
  const out = path.join(dest, label ? `shared-${label}` : 'shared');
  fs.mkdirSync(out, { recursive: true });
  const args = [script, '--experiments', path.join(tree, 'experiments'), '--page', `${page}.html`, '--out', out];
  if (query) args.push('--query', query);
  log(`shared gates for ${page}${label ? ` (variant ${label})` : ''}: node qa/${SCRIPT} --page ${page}.html${query ? ` --query ${query}` : ''}${knobEndWhy ? ` (${KNOB_END}: ${knobEndWhy})` : ''}`);
  const r = await run('node', args, { cwd: tree, timeoutMs });
  const md = path.join(out, 'check.md');
  if (!fs.existsSync(md)) {
    append(sec(table([row('the shared check ran to the end and wrote check.md', '❌',
      `exit ${r.code}: ${(r.err || r.out || '').trim().split('\n').slice(-3).join(' / ')}`)])));
    try { fs.writeFileSync(path.join(out, 'runner.log'), `exit ${r.code}\n\n${String(r.err || '').slice(-20000)}`); } catch {}
    return { ran: true, ok: false, why: `exit ${r.code}` };
  }
  append(sec(fs.readFileSync(md, 'utf8')));
  return { ran: true, ok: true, why: null };
}

/**
 * The shared passes of an experiment build: the page's default URL (unless shared.default is false), then one pass per
 * name in shared.variants, at that variant's URL (the file's params + the variant's params, as exp-run loads it).
 * sets: the PR's set files (experiment.mjs readSets), for knob ends. The default pass loads the page's plain URL, the
 * middle setting by definition; a variant pass at a knob end carries knobEnd: why ('beatGain=3').
 * → [{ label: null | name, query, knobEnd? }]
 */
export function sharedPasses(exp, toQuery, { sets = [] } = {}) {
  const s = (exp && exp.shared) || {}, out = [], hosted = isHosted(exp);
  // a hosted scene (the scene host, #374): scene.html loads nothing without ?s=<id>, so its default URL is ?s=<id>
  if (s.default !== false) {
    const sid = exp && exp.params ? exp.params.s : undefined;
    if (!hosted) out.push({ label: null, query: '' });
    else if (sid) out.push({ label: null, query: toQuery({ s: sid }) });
    else out.push({ label: null, query: '', error: NO_S });
  }
  for (const name of s.variants || []) {
    const v = (exp.variants || []).find(x => x.name === name);
    if (!v) continue;
    const params = { ...(exp.params || {}), ...(v.params || {}) };
    const why = knobEnd({ page: exp.page, knobs: exp.knobs || [], testSet: exp.testSet || null }, params, { sets, variant: v });
    out.push({ label: name, query: toQuery(params), ...(why ? { knobEnd: why } : {}), ...(hosted && !params.s ? { error: NO_S } : {}) });
  }
  return out;
}

const NO_S = 'no s=<scene id> in the params: scene.html has no scene to load';
/** an experiment on the scene host (#374): page "scene", the scene a module named by ?s= */
export const isHosted = exp => !!exp && exp.page === 'scene';

/**
 * Shared passes are expected on every experiment of a real scene: a numbered page, a hosted scene (page "scene"), or
 * any file that names shared passes itself. QA-only pages (clock-truth, levels-host, slot, sets) are not scenes. The
 * page is the file's own (pageOf: exp.page, which defaults to its id), not the id: an id must look like a numbered
 * page ("00-sets-by-name") even when the page it loads is not one (#536's ninth row). experimentPage and noSharedWhy
 * take the same page, so the three agree.
 */
const NUMBERED = /^\d\d-[a-z0-9-]+$/;
/** the page an experiment loads: the file's own, else the fallback the runner passes (its id, or 'pr-<n>') */
export const pageOf = (exp, page) => (exp && typeof exp.page === 'string' ? exp.page : page);
export function sharedExpected(exp, page) {
  if (!exp) return false;
  if (exp.shared) return true;
  const p = pageOf(exp, page);
  return isHosted(exp) || (typeof p === 'string' && NUMBERED.test(p));
}

export const NO_SHARED = 'shared gates ran (light, flash, GPU, beat match)';
/** the failing row when an expected shared pass can't run: a run without a shared section is never a PASS */
export function appendNoShared(dest, why, label = null) {
  const checkMd = path.join(dest, 'check.md');
  const block = section(`# x\n\n${table([row(NO_SHARED, '❌', why)])}\n`, label);
  fs.appendFileSync(checkMd, block);
}

/**
 * Experiment builds (qa/experiments/<PR>.json) get the shared gates too, for the page the experiment loads (pageOf:
 * its own page, like '16-neon-lines'), when that page is in the PR's experiments/ folder and the run wrote a check.md.
 * A QA-only page (slot, clock-truth) gets them only when the file asks with "shared".
 * → the page, or null (no page, the 'pr-<n>' placeholder, a QA-only page without "shared", or no check.md)
 */
export function experimentPage({ page, tree, dest, exp = null }) {
  if (!fs.existsSync(path.join(dest, 'check.md'))) return null;
  // a hosted scene (#374): the page is the scene host, scene.html; the passes' queries carry s=<id>
  if (isHosted(exp)) return fs.existsSync(path.join(tree, 'experiments', 'scene.html')) ? 'scene' : null;
  const p = pageOf(exp, page);
  if (typeof p !== 'string' || !PAGE_RE.test(p) || !(NUMBERED.test(p) || (exp && exp.shared))) return null;
  if (!fs.existsSync(path.join(tree, 'experiments', `${p}.html`))) return null;
  return p;
}

/** why no shared pass will run when one is expected (null: they run, or none is expected) */
export function noSharedWhy({ exp, page, sharedPage, passes, enabled = true }) {
  if (!sharedExpected(exp, page)) return null;
  if (!enabled) return 'SHARED_CHECKS=0 on this runner: the shared gates are off';
  if (!sharedPage) return isHosted(exp) ? 'experiments/scene.html is not in the PR\'s tree: no page to load'
    : `experiments/${pageOf(exp, page)}.html is not in the PR's tree: no page to load`;
  if (!passes.length) return 'no shared pass: shared.default is false and shared.variants names none';
  return null;
}
