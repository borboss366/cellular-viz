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
  assert.match(src, /import \{ postResult, VIEWER_DEFAULT \} from '\.\/pr-comment\.mjs';/);
  assert.match(src, /if \(fresh\) await afterBuild\(rec, gate, tr\);\n\s*if \(fresh\) await postQaResult\(rec, job\);/);
  assert.match(src, /if \(!CFG\.prComment \|\| job\.kind !== 'experiment' \|\| job\.daily \|\| !rec\.id\) return;/);
  // a contended run is discarded with `continue` before that point
  assert.ok(src.indexOf('requeued ${job.requeues}/2') < src.indexOf('await postQaResult(rec, job)'));
});
