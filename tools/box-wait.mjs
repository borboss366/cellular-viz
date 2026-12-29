#!/usr/bin/env node
// Wait for the box's results on one commit of a pull request (the user, 29 Dec: on #691 the last box result was
// posted at 01:15 and the PR was marked ready at 01:39; finished box runs went unnoticed).
//
//   node tools/box-wait.mjs <PR> <head commit> [--want test-pr,qa-ready] [--limit-min 180] [--every-s 60]
//                           [--notify <hc terminal>]
//
// It reads the pull request on GitHub once a minute (gh, the Mac's login) until every box result asked for on
// that commit is posted, then prints one line (pass or fail) and exits. The results asked for are the box labels
// on the PR when it starts (runner-test: test-pr, qa-ready: qa-ready), or --want. A result counts when its
// comment's first line is the box's own: "**test-pr: PASS ...** on `<sha>`" or "**qa-ready: FAIL** viz-N-M on
// `<sha>`: ..."; "GPU busy, will retry" and other words are not a result. It also stops, saying why, when the PR's
// head moves off that commit, when the PR is merged or closed, or at the time limit.
//
// --notify <t>: before it exits it sends its line to that hc terminal (hc send), so the head reads the result as a
// message even while busy with other work. Started as its own hc terminal (docs/AGENT_MAC_BUILDERS.md, "Box
// results wake the head"), its exit is a note to its parent as well.
//
// Exit codes: 0 all passed, 1 one failed, 2 the head moved, 3 the time limit, 4 the PR merged or closed, 5 usage
// or GitHub error.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const KINDS = { 'runner-test': 'test-pr', 'qa-ready': 'qa-ready' };

/** a comment's first line → {kind, ok, sha, line} when it is a box result, else null */
export function resultOf(body) {
  const line = String(body || '').split('\n')[0].trim();
  let m = line.match(/^\*\*test-pr: (PASS|FAIL)\b[^*]*\*\* on `([0-9a-f]{7,40})`/);
  if (m) return { kind: 'test-pr', ok: m[1] === 'PASS', sha: m[2], line };
  m = line.match(/^\*\*qa-ready: (PASS|FAIL)\*\* viz-\d+-\d+ on `([0-9a-f]{7,40})`/);
  if (m) return { kind: 'qa-ready', ok: m[1] === 'PASS', sha: m[2], line };
  return null;
}

/** do two commit ids (full or short, at least 7 digits) name the same commit? */
export const sameSha = (a, b) => !!a && !!b && a.length >= 7 && b.length >= 7 && (a.startsWith(b) || b.startsWith(a));

/** the results asked for: --want, or the box labels on the PR */
export function wanted(labels, want) {
  if (want) return [...new Set(String(want).split(',').map(s => s.trim()).filter(Boolean))];
  return [...new Set(labels.map(l => KINDS[l]).filter(Boolean))].sort().reverse();   // test-pr first
}

/**
 * One look at the PR. pr: {state, headRefOid}; comments: [{body}] in posting order; sha: the commit waited for;
 * want: kinds. → {done, code, line, results}; done false means look again.
 */
export function judge({ pr, comments, sha, want, n }) {
  const short = sha.slice(0, 8);
  if (pr.state && pr.state !== 'OPEN') return { done: true, code: 4, line: `box-wait #${n} ${short}: stopped, the PR is ${pr.state.toLowerCase()}` };
  if (!sameSha(pr.headRefOid, sha)) return { done: true, code: 2, line: `box-wait #${n} ${short}: stopped, the head moved to ${String(pr.headRefOid).slice(0, 8)}` };
  const results = {};
  for (const c of comments) { const r = resultOf(c.body); if (r && want.includes(r.kind) && sameSha(r.sha, sha)) results[r.kind] = r; }  // the last one wins
  if (!want.every(k => results[k])) return { done: false, results };
  const ok = want.every(k => results[k].ok);
  const parts = want.map(k => results[k].line.replace(/\*\*/g, '').replace(/ on `[0-9a-f]+`/, ''));
  return { done: true, code: ok ? 0 : 1, results, line: `box-wait #${n} ${short}: ${ok ? 'PASS' : 'FAIL'} · ${parts.join(' · ')}` };
}

export function parseArgs(argv) {
  const o = { want: null, limitMin: 180, everyS: 60, notify: null, pos: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    if (a === '--want') o.want = v();
    else if (a === '--limit-min') o.limitMin = Number(v());
    else if (a === '--every-s') o.everyS = Number(v());
    else if (a === '--notify') o.notify = v();
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else o.pos.push(a);
  }
  const [n, sha] = o.pos;
  if (!/^\d+$/.test(n || '') || !/^[0-9a-f]{7,40}$/.test(sha || '')) throw new Error('usage: box-wait.mjs <PR> <head commit> [options]');
  if (!(o.limitMin > 0) || !(o.everyS >= 1)) throw new Error('--limit-min and --every-s take positive numbers');
  if (o.want && !wanted([], o.want).every(k => Object.values(KINDS).includes(k))) throw new Error(`--want takes ${Object.values(KINDS).join(', ')}`);
  return { ...o, n, sha };
}

const gh = args => JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 << 20 }));
const look = n => ({
  pr: gh(['pr', 'view', n, '--json', 'state,headRefOid,labels']),
  comments: gh(['pr', 'view', n, '--json', 'comments']).comments,
});

async function main() {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(5); }
  const end = (code, line) => {
    console.log(line);
    if (o.notify) { try { execFileSync('hc', ['send', o.notify, line], { stdio: 'ignore' }); } catch (e) { console.error(`box-wait: hc send failed: ${e.message}`); } }
    process.exit(code);
  };
  let first;
  try { first = look(o.n); } catch (e) { end(5, `box-wait #${o.n} ${o.sha.slice(0, 8)}: GitHub error: ${e.message.split('\n')[0]}`); }
  const want = wanted(first.pr.labels.map(l => l.name), o.want);
  if (!want.length) end(5, `box-wait #${o.n} ${o.sha.slice(0, 8)}: nothing to wait for (no runner-test or qa-ready label, no --want)`);
  console.log(`box-wait #${o.n} ${o.sha.slice(0, 8)}: waiting for ${want.join(' and ')}, every ${o.everyS} s, up to ${o.limitMin} min`);
  const stop = Date.now() + o.limitMin * 60e3;
  let seen = first, errors = 0;
  for (;;) {
    const j = judge({ ...seen, sha: o.sha, want, n: o.n });
    if (j.done) end(j.code, j.line);
    if (Date.now() >= stop) end(3, `box-wait #${o.n} ${o.sha.slice(0, 8)}: stopped after ${o.limitMin} min; still missing: ${want.filter(k => !j.results[k]).join(', ')}`);
    await new Promise(r => setTimeout(r, o.everyS * 1000));
    try { seen = look(o.n); errors = 0; } catch (e) {
      if (++errors >= 5) end(5, `box-wait #${o.n} ${o.sha.slice(0, 8)}: GitHub failed 5 times running: ${e.message.split('\n')[0]}`);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
