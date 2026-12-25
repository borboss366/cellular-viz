// The qa-ready result comment (pr-comment.mjs): its body, its links, one comment per build, never a throw.
//   node --test qa/runner/test/pr-comment.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { commentFor, wouldFailRows, linksFor, verdictOf, postResult, marker, MAX_FAILED, VIEWER_DEFAULT } from '../pr-comment.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const now = new Date('2026-11-29T20:49:00Z');
const gate = (name, ok, value = null) => ({ name, ok, value, bar: null });
// viz-383-1 as the box recorded it (two of its 53 rows failed)
const failedBuild = {
  id: 'viz-383-1', kind: 'viz', page: '24-paint-pour', pr: 383, commit: 'f1712c4', round: 1, started: '2026-11-29T20:44:00Z',
  finished: '2026-11-29T21:40:00Z', status: 'failed', waitingOn: 'dev',
  gates: [
    gate('errors ≤ 0', true, 'set@1080p 0'),
    gate('GPU p95 ≤ 7 ms and p99 ≤ 9 ms (standard at 1440p)', false, 'p50 5.83 · p95 9.38 · p99 10.59 ms over 3599 frames'),
    gate('window mean rises ≤ 0.25 in 100 ms', false, '1 failing frames · max 0.2519 at 960,0 (t 17.8 s)'),
    gate('[bleed05] GPU p95 ≤ 7 ms and p99 ≤ 9 ms (standard at 1440p)', true, 'p95 5.48'),
  ],
  report: 'qa/24-paint-pour/runs/2026-11-29-2049-pr383/check.md', swipe: '/run/24-paint-pour/2026-11-29-2049-pr383-swipe/compare',
};
const md = [
  '| gate | | detail |', '|---|---|---|',
  '| errors ≤ 0 | ✅ | set@1080p 0 |',
  '| dark (mean luminance, % of white) (report-only) | ℹ️ | would fail · fails on set@1080p · set@1080p 30.37 |',
  '| near the pour vs far (report-only) | ℹ️ | would pass · bleed05@1080p 0.489 |',
  '| GPU: wait, tail, requeues (#144) | ℹ️ | waited 0 s before start |',
].join('\n');

test('a failed build: FAIL, the count, each failed gate with its value, the links, the marker', () => {
  const body = commentFor(failedBuild, { md, now });
  assert.match(body, /^\*\*qa-ready: FAIL\*\* viz-383-1 on `f1712c4`: 2\/4 gates/);
  assert.match(body, /- GPU p95 ≤ 7 ms and p99 ≤ 9 ms \(standard at 1440p\): p50 5\.83 · p95 9\.38 · p99 10\.59 ms over 3599 frames/);
  assert.match(body, /- window mean rises ≤ 0\.25 in 100 ms: 1 failing frames · max 0\.2519/);
  assert.doesNotMatch(body, /bleed05\] GPU/, 'passed gates are not listed');
  assert.match(body, /- report: http:\/\/192\.168\.8\.164:8787\/report\/qa\/24-paint-pour\/runs\/2026-11-29-2049-pr383\/check\.md/);
  assert.match(body, /- build: http:\/\/192\.168\.8\.164:8787\/builds\/viz\/383#round-1/);
  assert.match(body, /- swipe: http:\/\/192\.168\.8\.164:8787\/run\/24-paint-pour\/2026-11-29-2049-pr383-swipe\/compare/);
  assert.match(body, /2026-11-29 20:49 UTC\. Status: failed, waiting on dev\./);
  assert.ok(body.includes(marker('viz-383-1')));
  assert.ok(body.trimEnd().endsWith('<!-- pi -->'));
});

test('report-only rows: only the ones that would fail, with their values', () => {
  assert.deepEqual(wouldFailRows(md), [{ name: 'dark (mean luminance, % of white) (report-only)', value: 'fails on set@1080p · set@1080p 30.37' }]);
  assert.deepEqual(wouldFailRows(null), []);
  const body = commentFor(failedBuild, { md, now });
  assert.match(body, /\*\*Report-only, would fail \(not gated\):\*\*\n- dark \(mean luminance, % of white\) \(report-only\): fails on set@1080p/);
  assert.doesNotMatch(body, /near the pour/);
  assert.doesNotMatch(commentFor(failedBuild, { now }), /Report-only/);
});

test('PASS only when there are gates and every one passed', () => {
  const pass = { ...failedBuild, status: 'ready', waitingOn: 'user', gates: failedBuild.gates.map(g => ({ ...g, ok: true })) };
  assert.equal(verdictOf(pass), 'PASS');
  const body = commentFor(pass, { now });
  assert.match(body, /^\*\*qa-ready: PASS\*\* viz-383-1 on `f1712c4`: 4\/4 gates/);
  assert.doesNotMatch(body, /\*\*Failed:\*\*/);
  assert.equal(verdictOf({ ...pass, gates: [] }), 'FAIL');
  assert.match(commentFor({ ...pass, gates: [] }, { now }), /No gates were recorded/);
  assert.equal(verdictOf({ ...pass, status: 'failed' }), 'FAIL', 'a build the runner failed (no experiment file) is a FAIL');
});

test('a moved head is named; the same head is not', () => {
  assert.match(commentFor(failedBuild, { now, head: 'f234e34e3283447385f0db3144b23e2428684ad9' }), /The PR's head is now `f234e34`/);
  assert.doesNotMatch(commentFor(failedBuild, { now, head: 'f1712c44d53a224da860fc94c48063fc35da30d7' }), /head is now/);
});

test('links: the viewer address from the setting, path parts encoded, no swipe link without one', () => {
  const b = { ...failedBuild, report: 'qa/x y/check.md', swipe: null };
  assert.deepEqual(linksFor(b, 'http://box:9000/'), [['report', 'http://box:9000/report/qa/x%20y/check.md'], ['build', 'http://box:9000/builds/viz/383#round-1']]);
  assert.equal(linksFor(b)[0][1].startsWith(VIEWER_DEFAULT + '/'), true);
});

test('long lists are cut, long values are cut', () => {
  const many = { ...failedBuild, gates: Array.from({ length: MAX_FAILED + 5 }, (_, i) => gate(`g${i}`, false, 'x'.repeat(900))) };
  const body = commentFor(many, { now });
  assert.match(body, /- and 5 more \(see the report\)/);
  assert.ok(body.split('\n').every(l => l.length < 600));
});

test('postResult: posts once; a comment with the marker means no second post', async () => {
  const posted = [];
  const io = { existing: async () => [], post: async (pr, body) => { posted.push([pr, body]); return 'https://x/1'; }, head: async () => 'f1712c44d53a' };
  assert.deepEqual(await postResult({ b: failedBuild, md, now, ...io }), { how: 'posted', url: 'https://x/1' });
  assert.equal(posted.length, 1);
  assert.equal(posted[0][0], 383);
  const again = await postResult({ b: failedBuild, md, now, ...io, existing: async () => [{ body: posted[0][1], url: 'https://x/1' }] });
  assert.deepEqual(again, { how: 'found', url: 'https://x/1' });
  assert.equal(posted.length, 1);
  // another build's comment on the same PR is not this one's
  const other = await postResult({ b: { ...failedBuild, id: 'viz-383-2' }, md, now, ...io, existing: async () => [{ body: posted[0][1], url: 'https://x/1' }] });
  assert.equal(other.how, 'posted');
});

test('postResult never throws, and skips daily runs and lines without a PR', async () => {
  const logs = [];
  const boom = async () => { throw new Error('gh 502'); };
  assert.equal((await postResult({ b: failedBuild, now, existing: async () => [], post: boom, head: boom, log: s => logs.push(s) })).how, 'error');
  assert.ok(logs.some(s => /head of #383 not read: gh 502/.test(s)));
  assert.ok(logs.some(s => /not posted: gh 502/.test(s)));
  assert.equal((await postResult({ b: failedBuild, now, existing: boom, post: boom })).how, 'error');
  const never = async () => { throw new Error('called'); };
  assert.equal((await postResult({ b: { ...failedBuild, kind: 'daily' }, now, existing: never, post: never })).how, 'skipped');
  assert.equal((await postResult({ b: { ...failedBuild, pr: null }, now, existing: never, post: never })).how, 'skipped');
});

test('the runner posts after each fresh qa-ready build, after its reports, and never for a daily run', () => {
  const src = fs.readFileSync(path.join(here, '..', 'runner.mjs'), 'utf8');
  assert.match(src, /import \{ postResult, VIEWER_DEFAULT[^}]*\} from '\.\/pr-comment\.mjs';/);
  assert.match(src, /if \(fresh\) await afterBuild\(rec, gate, tr\);\n\s*if \(fresh\) await postQaResult\(rec, job\);/);
  assert.match(src, /if \(!CFG\.prComment \|\| job\.kind !== 'experiment' \|\| job\.daily \|\| !rec\.id\) return;/);
  // a contended run is discarded with `continue` before that point
  assert.ok(src.indexOf('requeued ${job.requeues}/2') < src.indexOf('await postQaResult(rec, job)'));
});

// the user, 1 Dec evening (#427): the general flash row is a notice; the comment names it on its first lines
test('flash notice: named on the first lines of the comment, with its share and variant; a passing build stays PASS', async () => {
  const { flashNotices, NOTICE_LINE } = await import('../pr-comment.mjs');
  const md = '# x\n\n| gate | result | detail |\n|---|---|---|\n| errors ≤ 0 | ✅ | set@1080p 0 |\n\n## shared gates (qa/check-shared.mjs) · variant set (?s=31-gauge-lattice)\n\n| gate | result | detail |\n|---|---|---|\n'
    + '| [set] general flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window | ⚠️ | flash notice: 61.9 % of a window · report-only, the user looks (#427) · 1161 failing frames · worst 61.9 % at 0,320 (t 15.8 s) |\n'
    + '| [set] red flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window | ✅ | 0 failing frames · worst 0.0 % |\n'
    + '| [set] frame mean L ≤ 0.60 | ⚠️ | not measured: analysed only 41.0 fps · 0 failing frames · max 0.1 |\n';
  const n = flashNotices(md);
  assert.deepEqual(n.map(x => [x.share, x.name.startsWith('[set] general flash')]), [['61.9 % of a window', true]], 'only the notice, not other ⚠️ rows');
  assert.deepEqual(flashNotices(null), []);
  const b = { id: 'viz-423-3', kind: 'viz', pr: 423, commit: '0b75917', status: 'ready', waitingOn: 'user', round: 3,
    gates: [gate('errors ≤ 0', true), gate('[set] red flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window', true)] };
  const body = commentFor(b, { md, now });
  const lines = body.split('\n');
  assert.equal(lines[0], '**qa-ready: PASS** viz-423-3 on `0b75917`: 2/2 gates, 0 report-only rows would fail', 'the notice is no gate: still a PASS');
  assert.equal(lines[2], `${NOTICE_LINE} 61.9 % of a window [set]. General flash is report-only (#427): the user looks at the scene; it does not join the test set by itself.`);
  assert.doesNotMatch(commentFor(b, { md: md.replace(/\| ⚠️ \| flash notice: [^|]*\|\n/, '| ✅ | 0 failing frames |\n'), now }), /Flash notice/, 'no notice, no line');
});

// catch-up #11 (25 Dec): the would-fail rows under their own heading for every scene, counted on the first line, also
// when there are none; and #517: the runner commit that made the result
test('would fail: counted on the first line and listed under their heading, "none" when none; all of a scene\'s rows', async () => {
  const { WOULD_FAIL_HEADING, MAX_WOULD_FAIL } = await import('../pr-comment.mjs');
  const pass = { ...failedBuild, status: 'ready', waitingOn: 'user', gates: failedBuild.gates.map(g => ({ ...g, ok: true })) };
  const clean = '# x\n\n| gate | result | detail |\n|---|---|---|\n| p95 frame time at 1080p (report-only) | ℹ️ | would pass · g1@1080p 16.7 |\n';
  let body = commentFor(pass, { md: clean, now });
  assert.match(body.split('\n')[0], /: 4\/4 gates, 0 report-only rows would fail$/);
  assert.ok(body.includes(`${WOULD_FAIL_HEADING}\n- none\n`));
  // a three.js scene's eight rows (44 on the box, 24 Dec): every one listed, none cut to "and N more"
  const rows = ['no frame brightens as a whole', 'p95 frame time at 1080p', 'triangles a frame', 'KHR_parallel_shader_compile', 'ms in init', 'ms to the programs ready', 'ms in the first picture', 'ms to the next frame'];
  const md8 = clean + rows.map(r => `| ${r} (report-only) | ℹ️ | would fail · fails on g1@1080p · g1@1080p 1 |`).join('\n') + '\n';
  body = commentFor(pass, { md: md8, now });
  assert.match(body.split('\n')[0], /^\*\*qa-ready: PASS\*\* .*: 4\/4 gates, 8 report-only rows would fail$/);
  for (const r of rows) assert.ok(body.includes(`- ${r} (report-only): fails on g1@1080p`), r);
  assert.doesNotMatch(body, /and \d+ more/);
  assert.ok(MAX_WOULD_FAIL >= 40);
  assert.match(commentFor(pass, { md: md8.replace(/\| would fail · fails on g1@1080p · g1@1080p 1 \|/, '| would fail · x |'), now }).split('\n')[0], /8 report-only rows/);
  // no check.md read: neither the count nor the heading (nothing was looked at, so nothing is claimed)
  assert.doesNotMatch(commentFor(pass, { now }), /would fail|Report-only/);
});

test('the result names the runner commit that made it (#517)', () => {
  assert.match(commentFor(failedBuild, { now, runner: '0123456789abcdef0123456789abcdef01234567' }), /qa\/runner on the box at runner `0123456`, 2026-11-29 20:49 UTC\./);
  assert.match(commentFor(failedBuild, { now }), /qa\/runner on the box at runner `unknown`, /);
});
