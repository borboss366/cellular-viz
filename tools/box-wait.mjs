#!/usr/bin/env node
// Wait for the box's results on one commit of a pull request (the user, 29 Dec: on #691 the last box result was
// posted at 01:15 and the PR was marked ready at 01:39; finished box runs went unnoticed).
//
//   node tools/box-wait.mjs <PR> <head commit> [--want test-pr,qa-ready] [--limit-min 180] [--every-s 60]
//                           [--notify <hc terminal>] [--new]
//
// It reads the pull request on GitHub once a minute (gh, the Mac's login) until every box result asked for on
// that commit is posted, then prints one line (pass or fail) and exits. The results asked for are the box labels
// on the PR when it starts (runner-test: test-pr, qa-ready: qa-ready), or --want.
//
// Only the box's own comments count, read as qa/runner/scene-merge-check.mjs reads them: by the repo owner's
// account, the last non-empty line exactly <!-- pi -->, and the first line exactly one of
//   **test-pr: PASS** on `<40>`, **test-pr: PASS (<n> flaky: ...)** on `<40>`, **test-pr: FAIL** on `<40>`
//     (qa/test-pr.sh; "GPU busy, will retry" is not a result: the label stays and it runs again)
//   **qa-ready: PASS|FAIL** viz-<this PR>-<k> on `<7>`: ..., with its marker <!-- qa-ready viz-<PR>-<k> -->
//     (qa/runner/pr-comment.mjs)
// The sessions post under the same account, so the exact lines and the markers are what keep a person's or a
// review's comment out.
//
// It also stops, saying why, when the PR is merged or closed, when its head moves off that commit, or at the time
// limit. --new: only results posted after it starts count; results already on that commit when it starts are left
// out, by their comment ids, so it can wait for a rerun on the same head (31 Dec: three reruns had needed hand-made
// watchers, and one died on a network error). The box runs qa-ready once per head commit (runner.mjs, expDone) and
// never again on it, so with --new a qa-ready that already has a result on the commit is not waited for; it is
// named in the first line. --new stops with exit 5 when a box result has no comment id, rather than guess. --notify <t>: before it exits it sends its line to that hc terminal (hc send), so the head reads it as a
// message while busy with other work (docs/AGENT_MAC_BUILDERS.md, "Box results wake the head"); started as its own
// hc terminal, its exit is a note to its parent as well.
//
// Exit codes: 0 all passed, 1 one failed, 2 the head moved, 3 the time limit, 4 the PR merged or closed, 5 usage
// or GitHub error.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const KINDS = { 'runner-test': 'test-pr', 'qa-ready': 'qa-ready' };
const ALL = Object.values(KINDS);
const TEST_PR = /^\*\*test-pr: (PASS(?: \(\d+ flaky: [^\n]+\))?|FAIL)\*\* on `([0-9a-f]{40})`$/;
const QA_READY = /^\*\*qa-ready: (PASS|FAIL)\*\* viz-(\d+)-(\d+) on `([0-9a-f]{7})`: \d+\/\d+ gates[^\n]*$/;
const CALL_MS = 60e3;   // one gh or hc call; a hung call must not outlast the time limit

/** is this comment the box's? c: {body, login}; owner: the repo owner's login */
export function fromBox(c, owner) {
  if (!c || typeof c.body !== 'string' || !owner || c.login !== owner) return false;
  const lines = c.body.split('\n').map(x => x.trim()).filter(Boolean);
  return lines[lines.length - 1] === '<!-- pi -->';
}

/** a box comment → {kind, ok, sha, line} when it is a result for PR n, else null */
export function resultOf(c, n, owner) {
  if (!fromBox(c, owner)) return null;
  const line = c.body.split('\n')[0];
  let m = TEST_PR.exec(line);
  if (m) return { kind: 'test-pr', ok: m[1] !== 'FAIL', sha: m[2], line };
  m = QA_READY.exec(line);
  if (m && Number(m[2]) === Number(n) && c.body.includes(`<!-- qa-ready viz-${m[2]}-${m[3]} -->`)) return { kind: 'qa-ready', ok: m[1] === 'PASS', sha: m[4], line };
  return null;
}

/** do two commit ids (full or short, at least 7 digits) name the same commit? */
export const sameSha = (a, b) => !!a && !!b && a.length >= 7 && b.length >= 7 && (a.startsWith(b) || b.startsWith(a));

/** the results asked for: --want, or the box labels on the PR; test-pr first */
export function wanted(labels, want) {
  const ks = want ? String(want).split(',').map(s => s.trim()).filter(Boolean) : labels.map(l => KINDS[l]).filter(Boolean);
  return ALL.filter(k => ks.includes(k));
}

/** the stops that come before any result: the PR merged or closed (4), its head moved (2); else null */
export function stopOf(pr, sha, n) {
  const short = sha.slice(0, 8);
  if (pr.state && pr.state !== 'OPEN') return { done: true, code: 4, results: {}, line: `box-wait #${n} ${short}: stopped, the PR is ${pr.state.toLowerCase()}` };
  if (!sameSha(pr.headRefOid, sha)) return { done: true, code: 2, results: {}, line: `box-wait #${n} ${short}: stopped, the head moved to ${String(pr.headRefOid).slice(0, 8)}` };
  return null;
}

/** a usable comment id: a non-empty string (gh gives GraphQL node ids) */
export const goodId = id => typeof id === 'string' && id.length > 0;

/**
 * One look at the PR. pr: {state, headRefOid}; comments: [{id, body, login}] in posting order; sha: the commit
 * waited for; want: kinds; owner: the repo owner; skip: a Set of comment ids to leave out (--new), or null.
 * → {done, code, line, results}; done false means look again.
 */
export function judge({ pr, comments, sha, want, n, owner, skip = null }) {
  const short = sha.slice(0, 8);
  const stop = stopOf(pr, sha, n);
  if (stop) return stop;
  if (!want.length) return { done: true, code: 5, results: {}, line: `box-wait #${n} ${short}: nothing to wait for (no runner-test or qa-ready label, no --want)` };
  const results = {};
  for (const c of comments) { if (skip && skip.has(c.id)) continue; const r = resultOf(c, n, owner); if (r && want.includes(r.kind) && sameSha(r.sha, sha)) results[r.kind] = r; }  // the last one wins
  if (!want.every(k => results[k])) return { done: false, results };
  const ok = want.every(k => results[k].ok);
  const parts = want.map(k => results[k].line.replace(/\*\*/g, '').replace(/ on `[0-9a-f]+`/, ''));
  return { done: true, code: ok ? 0 : 1, results, line: `box-wait #${n} ${short}: ${ok ? 'PASS' : 'FAIL'} · ${parts.join(' · ')}` };
}

export function parseArgs(argv) {
  const o = { want: null, limitMin: 180, everyS: 60, notify: null, fresh: false, pos: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => { const x = argv[i + 1]; if (x === undefined || x === '' || x.startsWith('-')) throw new Error(`${a} needs a value`); i++; return x; };
    if (a === '--want') o.want = v();
    else if (a === '--limit-min') o.limitMin = Number(v());
    else if (a === '--every-s') o.everyS = Number(v());
    else if (a === '--notify') o.notify = v();
    else if (a === '--new') o.fresh = true;
    else if (a.startsWith('-')) throw new Error(`unknown option ${a}`);
    else o.pos.push(a);
  }
  const [n, sha] = o.pos;
  if (o.pos.length !== 2 || !/^\d+$/.test(n) || !/^[0-9a-f]{7,40}$/.test(sha)) throw new Error('usage: box-wait.mjs <PR> <head commit> [options]');
  if (!(Number.isFinite(o.limitMin) && o.limitMin >= 1 && o.limitMin <= 24 * 60)) throw new Error('--limit-min takes 1 to 1440 minutes');
  if (!(Number.isFinite(o.everyS) && o.everyS >= 1 && o.everyS <= 3600)) throw new Error('--every-s takes 1 to 3600 seconds');
  if (o.want !== null) {
    const ks = String(o.want).split(',').map(s => s.trim()).filter(Boolean);
    if (!ks.length || !ks.every(k => ALL.includes(k))) throw new Error(`--want takes ${ALL.join(', ')} (comma-separated)`);
  }
  return { ...o, n, sha };
}

const why = e => String((e && e.stderr && String(e.stderr).trim()) || (e && e.message) || e).split('\n')[0];

/** the real GitHub look and hc send (gh and hc, each call bounded) */
export function realIo() {
  const gh = args => JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 << 20, timeout: CALL_MS, stdio: ['ignore', 'pipe', 'pipe'] }));
  let owner = null;
  return {
    look(n) {
      if (!owner) owner = gh(['repo', 'view', '--json', 'owner']).owner.login;
      const pr = gh(['pr', 'view', n, '--json', 'state,headRefOid,labels,comments']);   // one call: head and comments agree
      return { owner, pr: { state: pr.state, headRefOid: pr.headRefOid }, labels: pr.labels.map(l => l.name),
        comments: pr.comments.map(c => ({ id: c.id, body: c.body, login: c.author && c.author.login })) };
    },
    send(t, line) { execFileSync('hc', ['send', t, line], { timeout: CALL_MS, stdio: ['ignore', 'ignore', 'pipe'] }); },
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    now: () => Date.now(),
    log: s => console.log(s),
    err: s => console.error(s),
  };
}

/** the loop; io: {look, send, sleep, now, log, err}. → the exit code */
export async function run(argv, io) {
  let o;
  try { o = parseArgs(argv); } catch (e) { io.err(e.message); return 5; }
  const short = o.sha.slice(0, 8);
  const end = (code, line) => {
    io.log(line);
    if (o.notify) { try { io.send(o.notify, line); } catch (e) { io.err(`box-wait: hc send to ${o.notify} failed: ${why(e)}`); } }
    return code;
  };
  let seen;
  try { seen = io.look(o.n); } catch (e) { return end(5, `box-wait #${o.n} ${short}: GitHub error: ${why(e)}`); }
  // --new: the box's results already on this commit (of the kinds asked for) are left out by comment id
  let want = wanted(seen.labels, o.want), skip = null, note = '';
  const earlier = () => seen.comments.filter(c => { const r = resultOf(c, o.n, seen.owner); return r && want.includes(r.kind) && sameSha(r.sha, o.sha); });
  const idless = () => earlier().some(c => !goodId(c.id));
  const noIds = `box-wait #${o.n} ${short}: --new needs the comments' ids, and GitHub gave a box result without one`;
  if (o.fresh) {
    const first = stopOf(seen.pr, o.sha, o.n);
    if (first) return end(first.code, first.line);
    const old = earlier();
    if (old.some(c => !goodId(c.id))) return end(5, noIds);
    const done = new Set(old.map(c => resultOf(c, o.n, seen.owner).kind));
    if (want.includes('qa-ready') && done.has('qa-ready')) { want = want.filter(k => k !== 'qa-ready'); note = '; qa-ready already has a result on this commit and the box does not run it again'; }
    skip = new Set(old.filter(c => want.includes(resultOf(c, o.n, seen.owner).kind)).map(c => c.id));
  }
  if (o.fresh && !want.length) return end(5, `box-wait #${o.n} ${short}: --new has nothing to wait for${note || ' (no runner-test or qa-ready label, no --want)'}`);
  if (want.length) io.log(`box-wait #${o.n} ${short}: waiting for ${o.fresh ? 'a new ' : ''}${want.join(' and ')}, every ${o.everyS} s, up to ${o.limitMin} min${skip && skip.size ? ` (${skip.size} earlier result${skip.size > 1 ? 's' : ''} left out)` : ''}${note}`);
  const stop = io.now() + o.limitMin * 60e3;
  for (let errors = 0; ;) {
    if (o.fresh && !stopOf(seen.pr, o.sha, o.n) && idless()) return end(5, noIds);
    const j = judge({ ...seen, sha: o.sha, want, n: o.n, skip });
    if (j.done) return end(j.code, j.line);
    if (io.now() >= stop) return end(3, `box-wait #${o.n} ${short}: stopped after ${o.limitMin} min; still missing: ${want.filter(k => !j.results[k]).join(', ')}`);
    await io.sleep(Math.min(o.everyS * 1000, Math.max(0, stop - io.now())));
    try { seen = io.look(o.n); errors = 0; } catch (e) {
      if (++errors >= 5) return end(5, `box-wait #${o.n} ${short}: GitHub failed 5 times running: ${why(e)}`);
      io.err(`box-wait: GitHub error ${errors} of 5: ${why(e)}`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2), realIo()).then(code => process.exit(code));
}
