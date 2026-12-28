// qa/test-pr.sh, the box's gate for every PR (docs/TEAMS.md "Testing: who proves what", 28 Nov): labelled PRs are
// worked through oldest first, and each run ends with one comment on the PR (PASS or FAIL, the counts, the commit)
// and the label off. No network here: the script's shape (sh -n) and the rules it must keep.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const QA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SH = path.join(QA, 'test-pr.sh');

test('test-pr.sh: the oldest labelled PR first; one result comment and the label off after a run; nothing posted for a refused PR', () => {
  const sh = fs.readFileSync(SH, 'utf8');
  const n = spawnSync('sh', ['-n', SH], { encoding: 'utf8' });
  assert.equal(n.status, 0, n.stderr);
  // and as bash parses it (the Mac's sh is bash 3.2: an apostrophe inside "${X:-...}" broke it there, #346, while the
  // box's dash took it); skipped only where there is no bash
  const b = spawnSync('bash', ['--posix', '-n', SH], { encoding: 'utf8' });
  if (!b.error) assert.equal(b.status, 0, `bash --posix -n: ${b.stderr}`);
  assert.doesNotMatch(sh, /\$\{[A-Za-z_]+:-[^}]*'[^}]*\}/, 'no quote inside a ${X:-default}: bash and dash read it differently');
  // the queue: the lowest number among the open runner-test PRs, never the newest
  assert.match(sh, /gh pr list --repo "\$REPO" --label runner-test --state open --limit 100 --json number --jq 'map\(\.number\) \| min \/\/ empty'/);
  assert.doesNotMatch(sh, /--limit 1 --json number --jq '\.\[0\]\.number/, 'the old newest-first pick is gone');
  assert.match(sh, /oldest open PR labelled runner-test/);
  // the comment: the result, the counts, the failing tests, the full commit; then the label off, unless the head moved
  assert.match(sh, /\*\*test-pr: \$RESULT\*\* on \\`\$SHA\\`/);
  assert.match(sh, /- tests: \$\{COUNTS:-/);
  // Node 26 first (7 Dec: V8 12.4 and 14.6 measure #453's allocations differently), before any node runs; the comment
  // names the node and V8 that ran
  assert.match(sh, /^NODE_DIR=\$\{TEST_PR_NODE_DIR:-\$HOME\/node-26\}$/m);
  assert.match(sh, /^export PATH="\$NODE_DIR\/bin:\$PATH"$/m);
  const at = sh.indexOf('export PATH="$NODE_DIR/bin:$PATH"');
  for (const call of ['NODE_LINE=$(node -e', 'SHA=$(PR=', 'node --check "$f"', 'node --test --test-reporter=tap $UNIT'])
    assert.ok(at > 0 && at < sh.indexOf(call), `the PATH is set before ${call}`);
  assert.match(sh, /echo "- node: \$NODE_LINE"/);
  assert.match(sh, /process\.version \+ " \(V8 " \+ v\[0\] \+ "\." \+ v\[1\] \+ "\)"/, 'node v26.0.0 (V8 14.6)');
  // the only skips are the user's list, and every comment names them (TEAMS.md: never a silent skip)
  assert.match(sh, /^SKIP_TESTS=""$/m, 'no test is skipped (beatd-child went with #391, 30 Nov)');
  assert.match(sh, /\*" \$f "\*\) SKIPPED="\$SKIPPED \$f"/);
  assert.match(sh, /if \[ -n "\$SKIPPED" \]; then echo "- not run here \(SKIP_TESTS, \$SKIP_WHY\):\$SKIPPED"; fi/);
  assert.equal((sh.match(/^SKIP_TESTS=/gm) || []).length, 1, 'one list, no other skip');
  // the totals of every node run (the unit run, then one per browser test), summed in node's order
  assert.match(sh, /COUNTS=\$\(awk '\/\^# \(tests\|pass\|fail\|cancelled\|skipped\|todo\) \[0-9\]\+\$\/ \{ k = \$2; if \(!\(k in s\)\) o\[\+\+n\] = k; s\[k\] \+= \$3 \}/);
  assert.match(sh, /gh pr comment "\$PR" --repo "\$REPO" --body-file "\$BODY"/);
  assert.match(sh, /NOW=\$\(gh api "repos\/\$REPO\/pulls\/\$PR" --jq \.head\.sha/);
  assert.match(sh, /if \[ "\$NOW" != "\$SHA" \]; then\s+echo "label runner-test kept/, 'a head pushed during the run keeps its place in the queue');
  // the label comes off through REST (gh pr edit --remove-label failed silently on the box: #342, 28 Nov)
  assert.match(sh, /gh api -X DELETE "repos\/\$REPO\/issues\/\$PR\/labels\/runner-test"/);
  assert.doesNotMatch(sh, /gh pr edit/); assert.doesNotMatch(sh, /gh pr view/);
  assert.match(sh, /could not remove the label from PR #\$PR: \$\(echo "\$ERR"/, 'a failure says why');
  assert.match(sh, /TEST_PR_POST:-1\}" = 0/, 'TEST_PR_POST=0 prints the comment instead');
  // the comment comes after the run: every refusal (guard, fetch, a moved head) exits 2 before it
  const post = sh.indexOf('gh pr comment'), guard = sh.indexOf('refused PR #$PR: pull/$PR/head is');
  assert.ok(guard > 0 && post > guard, 'the comment is posted only after the guard and the fetch passed');
  assert.doesNotMatch(sh.slice(post), /exit 2/, 'no refusal after the comment');
  assert.match(sh.slice(post), /exit \$FAIL\s*$/, 'the exit code is still the result');
  // the guard itself is unchanged: open, a branch in this repo, an author on RUNNER_AUTHORS, the exact commit
  assert.match(sh, /RUNNER_AUTHORS/); assert.match(sh, /head branch is not in/);
  // the comment carries names of tests and files only, never the corpus lines (R9: they stay in the box's output)
  const body = sh.slice(sh.indexOf('BODY=$(mktemp)'), post);
  assert.doesNotMatch(body, /corpus/);
  assert.match(body, /<!-- pi -->/);
});

test('test-pr every 5 minutes: the systemd timer and service run the fixed script once at a time; a PR number in the file is used once', () => {
  const svc = fs.readFileSync(path.join(QA, 'runner', 'cellular-viz-test-pr.service'), 'utf8');
  const tim = fs.readFileSync(path.join(QA, 'runner', 'cellular-viz-test-pr.timer'), 'utf8');
  assert.match(svc, /^Type=oneshot$/m);
  assert.match(svc, /^EnvironmentFile=%h\/\.config\/cellular-viz-runner\.env$/m);
  assert.match(svc, /^ExecStart=\/usr\/bin\/podman exec --env-file %h\/\.config\/cellular-viz-runner\.env \$\{CONTAINER\} sh \$\{RUNNER_HOME\}\/qa\/test-pr\.sh$/m, 'the fixed script from main\'s clone, nothing else');
  assert.match(svc, /^SuccessExitStatus=1 2$/m, 'PASS, FAIL and "no PR waiting" are not a failed unit');
  assert.match(svc, /^TimeoutStartSec=2h$/m);
  assert.match(tim, /^OnBootSec=2min$/m); assert.match(tim, /^OnUnitInactiveSec=5min$/m, '5 minutes after each run ends: no overlap');
  assert.match(tim, /^WantedBy=timers\.target$/m);
  // the script: one run at a time (a lock with the run's pid; a dead one is taken over), the PR file used once
  const sh = fs.readFileSync(SH, 'utf8');
  assert.match(sh, /LOCK=\$\{TEST_PR_LOCK:-\/tmp\/test-pr\.lock\}/);
  assert.match(sh, /kill -0 "\$OLD" 2>\/dev\/null; then echo "test-pr: another run is going/);
  assert.match(sh, /trap 'gpu_unlock; rm -rf "\$LOCK"' EXIT/, 'the run lock and the GPU lock go when the script ends');
  assert.match(sh, /PR=\$\(tr -cd '0-9' < "\$PR_FILE"\)\n\s+rm -f "\$PR_FILE"/, 'the number is read, then the file deleted');
  assert.ok(sh.indexOf('mkdir "$LOCK"') < sh.indexOf('gh pr list'), 'the lock comes before the PR is chosen');
  const readme = fs.readFileSync(path.join(QA, 'runner', 'README.md'), 'utf8');
  assert.match(readme, /systemctl --user daemon-reload && systemctl --user enable --now cellular-viz-test-pr\.timer/);
});

test('test-pr: the test run holds the box GPU lock (TEAMS.md step 2), browser tests one file at a time, the counts summed', () => {
  const sh = fs.readFileSync(SH, 'utf8');
  // the runner's lock file and protocol (qa/runner/gpu.mjs, qa/gpu-lock.sh)
  assert.match(sh, /^GPU_LOCK_FILE=\$\{GPU_LOCK:-\/tmp\/cellular-viz-gpu\.lock\}$/m);
  assert.match(sh, /elif ! gpu_lock "\$PR"; then\n[^\n]*nothing posted, the label stays for the next run"\n  exit 2\n/, 'a busy lock: no result, exit 2');
  assert.ok(sh.indexOf('elif ! gpu_lock "$PR"') < sh.indexOf('node --test --test-reporter=tap $UNIT'), 'the lock before any test');
  assert.ok(sh.indexOf('gpu_unlock   # the retries') > sh.indexOf('node --test --test-reporter=tap "$f" > "$ROUT"'), 'released after the retries');
  assert.ok(sh.indexOf('gpu_unlock   # the retries') < sh.indexOf('pulls/$PR/merge'), 'and before the test-set merge');
  assert.match(sh, /for f in \$TESTS; do case "\$f" in \*-smoke\.test\.mjs\) SMOKE="\$SMOKE \$f" ;; \*\) UNIT="\$UNIT \$f" ;; esac; done/);
  assert.match(sh, /for f in \$SMOKE; do [^\n]*node --test --test-reporter=tap "\$f" >> "\$OUT" 2>&1 \|\| RC=1; done/, 'one browser test file at a time');
  // the lock functions, run for real in sh against a lock file of their own
  const fns = sh.slice(sh.indexOf('gpu_lock() {'), sh.indexOf("trap 'gpu_unlock"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-lock-')), L = path.join(dir, 'gpu.lock');
  try {
    const run = (pre, body) => spawnSync('sh', ['-c', `GPU_LOCK_FILE='${L}'; GPU_WAIT_MIN=0; GPU_HELD=0\n${fns}\n${pre}\n${body}`], { encoding: 'utf8', timeout: 30e3 });
    let r = run('', 'gpu_lock 1 && head -c 200 "$GPU_LOCK_FILE" && gpu_unlock && [ ! -e "$GPU_LOCK_FILE" ] && echo released');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^\d+ \S+ test-pr #1\n?released/m, 'free: taken with our pid, then released');
    fs.writeFileSync(L, `${process.pid} 2026-11-29T20:00:00Z runner build\n`);   // a live holder (this node process)
    r = run('', 'if gpu_lock 2; then echo took; else echo busy; fi');
    assert.match(r.stdout, /busy/, 'a live holder keeps it (GPU_WAIT_MIN=0: no wait)');
    assert.equal(fs.readFileSync(L, 'utf8').split(' ')[0], String(process.pid), 'and its lock stays as it was');
    fs.writeFileSync(L, '999999999 2026-11-29T20:00:00Z gone\n');   // a holder that is gone
    r = run('', 'gpu_lock 3 && cat "$GPU_LOCK_FILE"');
    assert.match(r.stdout, /taking over the GPU lock of pid 999999999/);
    assert.match(r.stdout, /test-pr #3/);
    fs.writeFileSync(L, `${process.pid} someone else\n`);
    r = run('GPU_HELD=1', 'gpu_unlock; cat "$GPU_LOCK_FILE"');
    assert.match(r.stdout, /someone else/, 'never removes a lock it does not hold');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('test-pr: the honest retry (TEAMS.md step 4): browser tests only, each file once more alone, PASS (n flaky: <test>) named and counted; twice is FAIL', () => {
  const sh = fs.readFileSync(SH, 'utf8');
  assert.match(sh, /HERE=\$\(cd "\$\(dirname "\$0"\)" && pwd\)/, 'flaky.mjs from the runner, not from the PR under test');
  assert.match(sh, /FAILING=\$\(node "\$HERE\/runner\/flaky\.mjs" failing "\$OUT" "\$PWD"/);
  assert.match(sh, /for f in \$FFILES; do case "\$f" in \*-smoke\.test\.mjs\) ;; \*\) RETRY=0 ;; esac; done/, 'any other failure: no retry');
  assert.match(sh, /\[ -z "\$SYNTAX_BAD" \]; \} \|\| RETRY=0/, 'a syntax error: no retry');
  assert.match(sh, /node --test --test-reporter=tap "\$f" > "\$ROUT"/, 'each file alone');
  assert.match(sh, /if \[ \$RETRY = 1 \] && \[ \$AGAIN_OK = 1 \]; then\s+FAIL=0/, 'PASS only when every retried file passed alone');
  assert.match(sh, /RESULT="PASS \(\$NFLAKY flaky: \$FLAKY\)"/);
  assert.match(sh, /node "\$HERE\/runner\/flaky\.mjs" record "\$FLAKY_LOG" "\$PR" "\$SHA"/, 'every retry is counted');
  assert.match(sh, /retried alone and passed \(flaky, counted\)/);
  assert.match(sh, /grep '\^finding: '/, 'a finding goes into the comment');
  assert.doesNotMatch(sh, /--test-skip-pattern|SKIP_SMOKE|\bskip\b.*smoke/i, 'no test is skipped');
});

// #559 ending b (the user, 22 Dec): the comment names the cases the browser net did not judge, case and reason, not
// only "skipped N". The script's own lines run here in sh: the list made from a TAP file, then the comment's part.
test('test-pr: the comment names every skipped test with its reason (the first 30); no skips, no list and no heading', () => {
  const sh = fs.readFileSync(SH, 'utf8');
  const make = sh.slice(sh.indexOf('  if [ $SKIP_FROM_RETRY = 1 ]; then SKIPLIST='), sh.indexOf('  while IFS='));
  const from = sh.indexOf('  if [ -n "$SKIPLIST" ]; then'), part = sh.slice(from, sh.indexOf('\n  fi\n', from) + 5);
  assert.ok(make.includes('skips.mjs') && part.includes(`printf '%s\\n' "$SKIPLIST"`), 'the two pieces were found');
  assert.ok(sh.indexOf('SKIPLIST=$(node "$HERE/runner/skips.mjs"') < sh.indexOf('rm -f "$OUT" "$SPANS" "$RETRIED"'), 'made before the TAP is removed');
  assert.ok(from > sh.indexOf('BODY=$(mktemp)') && from < sh.indexOf('gh pr comment'), 'and it is in the comment');
  assert.match(sh, /echo "\$f \$\(\( \$\(wc -l < "\$OUT"\) \+ 1 \)\)" >> "\$SPANS"; node --test --test-reporter=tap "\$f" >> "\$OUT"/, 'where each browser file starts');
  assert.match(sh, /grep -E '\^ \*ok \[0-9\]\+ - \.\* # SKIP' "\$ROUT"/, 'a retry\'s skipped tests go to the journal whole too');
  assert.match(sh, /AGAIN_OK = 1 \]; then\s+FAIL=0\s+SKIP_FROM_RETRY=1/, 'the retry\'s skips only when the retry decided the PASS');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-pr-skips-'));
  const comment = (tap, pre = 'SKIP_FROM_RETRY=0') => {
    const OUT = path.join(dir, 'out.tap');
    fs.writeFileSync(OUT, tap);
    const r = spawnSync('sh', ['-c', `HERE='${QA}'; OUT='${OUT}'; SPANS='${dir}/spans'; RETRIED='${dir}/retried'; SKIPLIST=""; ${pre}\n${make}\n{\n${part}\n}`], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  try {
    const why = 'this machine did not repeat itself (after != after\': the still at frame 60, divergenceRMS(), dyeMass(); after\' is the odd render, the other equals before), not judged';
    const tap = ['TAP version 13', 'ok 1 - ink', `ok 2 - kh # SKIP ${why}; stills 60/300/600: before 56b415/dcb783/4ff51f | after' 3a3f54/17cc23/4ea5c4; GPU at each start: busy 54%, VRAM 209 MB, GTT 75 MB`,
      'ok 3 - vortex', '# tests 3', '# pass 2', '# skipped 1', ''].join('\n');
    const c = comment(tap);
    assert.match(c, /^- skipped by the test itself \(the case: its reason, the first 30\):\n```\nkh: this machine did not repeat itself/);
    assert.ok(c.includes(`kh: ${why}; stills 60/300/600`), 'the reason as the test wrote it');
    assert.match(c, /\.\.\.\n```\n$/, 'a long line cut with "..."');
    assert.doesNotMatch(c, /ink|vortex/, 'only the skipped');
    // the retry decided the PASS: the retried file's skips are the retry's
    fs.writeFileSync(path.join(dir, 'spans'), 'qa/runner/test/a-smoke.test.mjs 1\n');
    fs.writeFileSync(path.join(dir, 'a.tap'), 'ok 1 - kh # SKIP the retry\'s reason\n');
    fs.writeFileSync(path.join(dir, 'retried'), `qa/runner/test/a-smoke.test.mjs\t${dir}/a.tap\n`);
    // and the heading says so: the list can differ from the first run's "skipped N"
    assert.equal(comment(tap, 'SKIP_FROM_RETRY=1'), "- skipped by the test itself (the case: its reason, the first 30; a file retried alone lists its retry's skips, so this can differ from the skipped total above):\n```\nkh: the retry's reason\n```\n");
    // a reason with backslashes reaches the comment as written (dash's echo would expand \c, \t), node's escaped
    // newline folded to a space; an "ok ... # SKIP" quoted inside a failure's YAML block is not a skipped test
    const odd = ['TAP version 13', 'ok 1 - kh # SKIP C:\\\\cache\\\\Users and \\\\c, line one\\\\nline two',
      'not ok 2 - fails', '  ---', '  error: |-', '    quoted:', '        ok 9 - fake # SKIP not a test', '  ...', '# skipped 1', ''].join('\n');
    assert.equal(comment(odd), "- skipped by the test itself (the case: its reason, the first 30):\n```\nkh: C:\\cache\\Users and \\c, line one line two\n```\n");
    // no skips: nothing at all
    assert.equal(comment('TAP version 13\nok 1 - ink\n# tests 1\n# skipped 0\n'), '');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// #681: a test file that dies (#661: node out of heap, SIGABRT) was printed as "error: 'test failed'" alone. Real files
// die here under node (a capped heap, process.exit), beside a plain failure and a pass; the script's own printer lines
// run on that TAP in sh. The dying files get their signal or exit code and the first FATAL ERROR line; the plain
// failure's lines are the same as before.
test('test-pr: a test file that dies is printed with its signal or exit code and node\'s FATAL ERROR line (#681)', () => {
  const sh = fs.readFileSync(SH, 'utf8');
  const part = sh.slice(sh.indexOf('    FAILS=$(mktemp)'), sh.indexOf('    head -n 200 "$FAILS"') + '    head -n 200 "$FAILS"'.length);
  assert.ok(part.includes('awk ') && part.endsWith('"$FAILS"'), 'the printer was found');
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'test-pr-dies-')));
  try {
    const put = (name, body) => fs.writeFileSync(path.join(dir, name), `import test from 'node:test';\nimport assert from 'node:assert/strict';\n${body}\n`);
    put('a-heap.test.mjs', "test('grows', () => { const a = []; for (;;) a.push(new Array(1e5).fill(1)); });");
    put('b-exit.test.mjs', "test('exits', () => { process.exit(3); });");
    put('c-fails.test.mjs', "test('one fails', () => { assert.equal(1, 2); });\ntest('one passes', () => {});");
    // a message that quotes the two keys, after a blank line: indented under error:, not the block's own keys
    put('d-quotes.test.mjs', "test('quotes', () => { assert.fail('header\\n\\nexitCode: 3\\nsignal: \\'SIGABRT\\''); });");
    const files = ['a-heap', 'b-exit', 'c-fails', 'd-quotes'].map(f => `${f}.test.mjs`);
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;   // else the inner node --test reports to this run, not in TAP
    const run = spawnSync(process.execPath, ['--max-old-space-size=16', '--test', '--test-reporter=tap', ...files], { cwd: dir, encoding: 'utf8', env, timeout: 60e3 });
    const OUT = path.join(dir, 'out.tap');
    fs.writeFileSync(OUT, run.stdout + run.stderr);
    const r = spawnSync('sh', ['-c', `OUT='${OUT}'\n${part}\nrm -f "$FAILS"`], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const blocks = Object.fromEntries(r.stdout.split(/^(?=not ok )/m).map(b => [b.split('\n')[0].replace(/^not ok \d+ - /, ''), b.replace(/^not ok \d+ /, 'not ok N ')]));
    // (node words the FATAL line by where the heap ran out: "Ineffective mark-compacts near heap limit" or "Reached heap limit")
    const heap = (blocks['a-heap.test.mjs'] || '').split('\n');
    assert.deepEqual([heap[0], heap[1], heap[2], heap[4], heap.length], ['not ok N - a-heap.test.mjs', `location: '${dir}/${files[0]}:1:1'`, "signal: 'SIGABRT'", "error: 'test failed'", 6],
      `out of heap: the signal, then the FATAL ERROR line\n${r.stdout}`);
    assert.match(heap[3], /^# FATAL ERROR: .*Allocation failed - JavaScript heap out of memory$/, 'the first FATAL ERROR line, as node wrote it');
    assert.equal(blocks['b-exit.test.mjs'], `not ok N - b-exit.test.mjs\nlocation: '${dir}/${files[1]}:1:1'\nexitCode: 3\nerror: 'test failed'\n`, 'process.exit(3): the exit code, no FATAL line');
    // as on main: location, the message's block up to its first blank line (20 lines at most), expected, actual, operator
    assert.equal(blocks['one fails'], `not ok N - one fails\nlocation: '${dir}/${files[2]}:3:1'\nerror: |-\nExpected values to be strictly equal:\nexpected: 2\nactual: 1\noperator: 'strictEqual'\n`, 'a plain failure: the same lines as before');
    // (main stops the message at its first blank line; the quoted keys after it, four spaces in, are not printed)
    assert.equal(blocks.quotes, `not ok N - quotes\nlocation: '${dir}/${files[3]}:3:1'\nerror: |-\nheader\noperator: 'fail'\n`, 'exitCode and signal quoted in a message: neither printed');
    assert.deepEqual(Object.keys(blocks).sort(), ['a-heap.test.mjs', 'b-exit.test.mjs', 'one fails', 'quotes'], 'nothing else printed');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
