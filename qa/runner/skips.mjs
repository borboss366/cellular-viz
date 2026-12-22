// The skipped tests of a test-pr.sh run, named in its PR comment with their reason (#559 ending b, the user 22 Dec:
// "the comment names the cases the browser net did not judge (case and reason), not only a count of skips"). Every
// `ok N - <case> # SKIP <reason>` in node --test's TAP, any file, any depth. Pure functions, node-tested in
// qa/runner/test/skips.test.mjs and through test-pr.sh's comment in test-pr.test.mjs; the CLI is what test-pr.sh calls.
//
//   node qa/runner/skips.mjs list <tap file> [<spans file> <retried file>]
//     -> the comment's lines, one per skipped test, "<case>: <reason>", each cut at WIDTH with "...", the first MAX
//        and then "and N more"; nothing at all when nothing was skipped.
//   <spans file>: "<test file> <first line in the tap file>" per browser test file, in run order (each runs alone,
//   appended to the same TAP file). <retried file>: "<test file>\t<its retry's tap file>" per file run again alone.
//   With both, the retried files' skips come from their retry instead of the first run: test-pr.sh passes them only
//   when the retry decided the PASS, so the skips listed are those of the runs the result stands on.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX = 30, WIDTH = 300;

// node's TAP writes a '#' in a name or reason as '\#', a backslash as '\\', and a newline or tab as '\\n', '\\t' (a
// real backslash before an n reads the same: both fold to a space, one line per case)
const unescape = s => s.replace(/\\\\[ntr]/g, ' ').replace(/\\(.)/g, '$1');

/** node --test TAP -> [{ name, reason }] of every skipped test, in the TAP's order; the YAML blocks ("---" to "...")
 *  under a test are skipped: a failure's quoted output can hold an "ok N - x # SKIP" line that is not a test */
export function skippedTests(tap) {
  const out = [];
  let yaml = false;
  for (const line of String(tap).split('\n')) {
    if (yaml) { if (/^\s*\.\.\.\s*$/.test(line)) yaml = false; continue; }
    if (/^\s*---\s*$/.test(line)) { yaml = true; continue; }
    const m = /^\s*ok \d+ - (.*?) # SKIP(?:\s+(.*?))?\s*$/.exec(line);
    if (m) out.push({ name: unescape(m[1].trim()), reason: unescape(m[2] || '') });
  }
  return out;
}

/** the TAP of the runs that count: the first run's, with each retried file's part swapped for its retry's.
 *  spans: [{ file, start }] (1-based first line in tap, run order); retried: Map file -> retry TAP */
export function countedTap(tap, spans = [], retried = new Map()) {
  const lines = String(tap).split('\n'), parts = [];
  const starts = [...spans].sort((a, b) => a.start - b.start);
  parts.push(lines.slice(0, starts.length ? starts[0].start - 1 : lines.length).join('\n'));   // the unit run
  starts.forEach((s, i) => {
    const own = lines.slice(s.start - 1, i + 1 < starts.length ? starts[i + 1].start - 1 : lines.length).join('\n');
    parts.push(retried.has(s.file) ? retried.get(s.file) : own);
  });
  return parts.join('\n');
}

/** the comment's lines: "<case>: <reason>" cut at width, the first max, then "and N more" */
export function skipLines(skips, max = MAX, width = WIDTH) {
  // the lines go in a ``` block in the comment: a run of backticks in a reason would end it
  const cut = s => (s.length > width ? s.slice(0, width - 3) + '...' : s).replace(/`{3,}/g, "'''");
  const lines = skips.slice(0, max).map(t => cut(t.reason ? `${t.name}: ${t.reason}` : `${t.name}: (no reason given)`));
  if (skips.length > max) lines.push(`and ${skips.length - max} more`);
  return lines;
}

function cli(argv) {
  const [cmd, tapFile, spansFile, retriedFile] = argv;
  if (cmd !== 'list' || !tapFile) {
    process.stderr.write('usage: skips.mjs list <tap file> [<spans file> <retried file>]\n');
    return 2;
  }
  let tap = fs.readFileSync(tapFile, 'utf8');
  if (spansFile && retriedFile) {
    const spans = fs.readFileSync(spansFile, 'utf8').split('\n').filter(Boolean)
      .map(l => { const i = l.lastIndexOf(' '); return { file: l.slice(0, i), start: Number(l.slice(i + 1)) }; })
      .filter(s => s.file && Number.isInteger(s.start) && s.start > 0);
    const retried = new Map(fs.readFileSync(retriedFile, 'utf8').split('\n').filter(Boolean)
      .map(l => l.split('\t')).filter(([f, t]) => f && t && fs.existsSync(t)).map(([f, t]) => [f, fs.readFileSync(t, 'utf8')]));
    tap = countedTap(tap, spans, retried);
  }
  const lines = skipLines(skippedTests(tap));
  if (lines.length) process.stdout.write(lines.join('\n') + '\n');
  return 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = cli(process.argv.slice(2));
