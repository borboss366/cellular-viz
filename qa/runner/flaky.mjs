// The honest retry of qa/test-pr.sh (docs/TEAMS.md "The gate must mean something", steps 4 and 5, 29 Nov): which
// tests failed (from node --test's TAP), whether they may be retried (browser tests only: the *-smoke.test.mjs files),
// and the count of retries per test, kept in a file, with the finding when a test needed its retry three times in a
// week. Pure functions, node-tested in qa/runner/test/flaky.test.mjs; the CLI is what test-pr.sh calls.
//
//   node qa/runner/flaky.mjs failing <tap file> [<root>]   -> one line per failing test: <file>\t<name>
//                                                            (file relative to root, default the cwd; parents that
//                                                            only failed because a subtest did are left out)
//   node qa/runner/flaky.mjs record <log> <pr> <sha> <file>\t<name>...  (stdin, one per line)
//                                                         -> appends one line per retried test to the log (TSV:
//                                                            iso time, pr, sha, file, name) and prints, per test, its
//                                                            retries in the last 7 days; "finding: ..." when 3 or more
// A failing test is retried by test-pr.sh only when every failing test is a browser test; any other failure is FAIL
// at once. Nothing is retried silently: a retried test is named in the result, `PASS (1 flaky: <test>)`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEEK_MS = 7 * 24 * 3600 * 1000, FINDING_AT = 3;
/** a browser test: the box's smoke files (Playwright, a real page); only these get the one retry */
export const isBrowserTest = file => /(^|\/)[^/]+-smoke\.test\.mjs$/.test(String(file));

/** node --test TAP -> [{ file, name }] of the failing tests, leaves only (a parent failing because of its subtest is
 *  not listed); file relative to root */
export function failingTests(tap, root = '') {
  const lines = String(tap).split('\n'), out = [];
  let cur = null;
  const done = () => {
    if (cur && cur.file && cur.type !== 'subtestsFailed') out.push({ file: cur.file, name: cur.name });
    cur = null;
  };
  for (const line of lines) {
    const m = /^(\s*)(not ok|ok) \d+ - (.*?)(?:\s+#\s+(?:SKIP|TODO).*)?$/.exec(line);
    if (m) { done(); if (m[2] === 'not ok') cur = { indent: m[1].length, name: m[3].trim(), file: null, type: null }; continue; }
    if (!cur) continue;
    const loc = /^\s*location:\s*'?(.+?\.m?[jt]s):\d+:\d+'?\s*$/.exec(line);
    if (loc && !cur.file) { let f = loc[1]; if (root && f.startsWith(root.replace(/\/?$/, '/'))) f = f.slice(root.replace(/\/?$/, '/').length); cur.file = f; continue; }
    const ft = /^\s*failureType:\s*'?([A-Za-z]+)'?\s*$/.exec(line);
    if (ft) cur.type = ft[1];
  }
  done();
  const seen = new Set();
  return out.filter(t => { const k = `${t.file}\t${t.name}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** what test-pr may do with these failures: retry (the files to run again, alone) only when all are browser tests */
export function retryPlan(failing) {
  if (!failing.length) return { retry: false, files: [], why: 'no failing test found in the output' };
  const other = failing.filter(t => !isBrowserTest(t.file));
  if (other.length) return { retry: false, files: [], why: `not a browser test: ${other.map(t => t.name).join('; ')}` };
  return { retry: true, files: [...new Set(failing.map(t => t.file))] };
}

/** the result line: PASS (n flaky: a; b) */
export const flakyResult = names => `PASS (${names.length} flaky: ${names.join('; ')})`;

/** the log's lines -> retries per test (file + name) since now - WEEK_MS */
export function weekCounts(logText, now = Date.now()) {
  const counts = new Map();
  for (const line of String(logText).split('\n')) {
    const [at, , , file, name] = line.split('\t');
    const t = Date.parse(at);
    if (!name || !Number.isFinite(t) || now - t > WEEK_MS || t > now + 60e3) continue;
    const k = `${file}\t${name}`;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return counts;
}
/** one finding line for a test that needed its retry FINDING_AT times or more in the week */
export const findingLine = (file, name, n) =>
  `finding: "${name}" (${file}) needed its retry ${n} times in 7 days: a finding for the owner of the code it tests (docs/TEAMS.md), with these numbers`;
/** a log line (TSV; tabs and newlines in names flattened) */
export const logLine = (at, pr, sha, file, name) => [at, pr, sha, file, name].map(x => String(x).replace(/[\t\n]+/g, ' ')).join('\t');

function cli(argv) {
  const [cmd, ...a] = argv;
  if (cmd === 'failing') {
    const tap = fs.readFileSync(a[0], 'utf8');
    for (const t of failingTests(tap, a[1] || process.cwd())) process.stdout.write(`${t.file}\t${t.name}\n`);
    return 0;
  }
  if (cmd === 'record') {
    const [log, pr, sha] = a;
    const tests = fs.readFileSync(0, 'utf8').split('\n').filter(Boolean).map(l => { const [file, ...n] = l.split('\t'); return { file, name: n.join('\t') }; });
    fs.mkdirSync(path.dirname(log), { recursive: true });
    const at = new Date().toISOString();
    for (const t of tests) fs.appendFileSync(log, logLine(at, pr, sha, t.file, t.name) + '\n');
    const counts = weekCounts(fs.readFileSync(log, 'utf8'));
    for (const t of tests) {
      const n = counts.get(`${t.file}\t${t.name}`) || 0;
      process.stdout.write(n >= FINDING_AT ? findingLine(t.file, t.name, n) + '\n' : `retry count: "${t.name}" ${n} in 7 days\n`);
    }
    return 0;
  }
  process.stderr.write('usage: flaky.mjs failing <tap> [<root>] | record <log> <pr> <sha> (tests on stdin)\n');
  return 2;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = cli(process.argv.slice(2));
