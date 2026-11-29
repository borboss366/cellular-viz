// qa/test-pr.sh, the box's gate for every PR (docs/TEAMS.md "Testing: who proves what", 28 Nov): labelled PRs are
// worked through oldest first, and each run ends with one comment on the PR (PASS or FAIL, the counts, the commit)
// and the label off. No network here: the script's shape (sh -n) and the rules it must keep.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  // the only skips are the user's list, and every comment names them (TEAMS.md: never a silent skip)
  assert.match(sh, /^SKIP_TESTS="qa\/runner\/test\/beatd-child\.test\.mjs"$/m);
  assert.match(sh, /\*" \$f "\*\) SKIPPED="\$SKIPPED \$f"/);
  assert.match(sh, /if \[ -n "\$SKIPPED" \]; then echo "- not run here \(SKIP_TESTS, \$SKIP_WHY\):\$SKIPPED"; fi/);
  assert.equal((sh.match(/^SKIP_TESTS=/gm) || []).length, 1, 'one list, no other skip');
  assert.match(sh, /COUNTS=\$\(grep -E '\^# \(tests\|pass\|fail\|cancelled\|skipped\|todo\) '/);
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
  assert.match(sh, /trap 'rm -rf "\$LOCK"' EXIT/);
  assert.match(sh, /PR=\$\(tr -cd '0-9' < "\$PR_FILE"\)\n\s+rm -f "\$PR_FILE"/, 'the number is read, then the file deleted');
  assert.ok(sh.indexOf('mkdir "$LOCK"') < sh.indexOf('gh pr list'), 'the lock comes before the PR is chosen');
  const readme = fs.readFileSync(path.join(QA, 'runner', 'README.md'), 'utf8');
  assert.match(readme, /systemctl --user daemon-reload && systemctl --user enable --now cellular-viz-test-pr\.timer/);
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
