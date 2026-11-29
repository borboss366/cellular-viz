#!/bin/sh
# Test a runner PR before it is merged, in a scratch clone at /tmp/test-pr: the runner's unit tests
# (node --test qa/runner/test/*.test.mjs) and a syntax check (node --check) of every qa/runner/*.mjs and qa/*.mjs file
# (the check scripts too: check-shared runs after every page build), then a
# one-line summary. Writes nothing to the QA tree or the runner clone. No arguments; the PR is
#   1. the number in ~/.cache/cellular-viz-runner/test-pr (or $TEST_PR_FILE), written by QA box's file tool, used for
#      one run and then deleted (the 5-minute timer would otherwise test it again and again, ahead of the queue), else
#   2. the OLDEST open PR labelled runner-test (gh, the box's login; docs/TEAMS.md "Testing: who proves what",
#      28 Nov: labelled PRs are worked through in order, the newest no longer starves the rest).
# After a run (PASS or FAIL) it posts one comment on the PR (the result, the counts, the failing tests, the commit)
# and removes the runner-test label, so both teams read the outcome there (TEAMS.md, the same section). The label stays
# when the PR's head moved during the run (that commit is untested: the next run takes it). Nothing is posted for a PR
# the guard refuses or a run that never started. TEST_PR_POST=0 prints the comment instead of posting it.
# It never takes the PR from an argument. Like the runner (guard rail 2 in runner.mjs) it only runs a PR that is open,
# whose head branch is in this repo (no forks) and whose author is on RUNNER_AUTHORS (runner.env, default borboss366),
# and only the exact commit the API showed; anything else exits 2 before any of the PR's code is fetched.
# QA box types it the same way every time, or the systemd timer starts it every 5 minutes
# (qa/runner/cellular-viz-test-pr.timer):
#   sh /path/to/cellular-viz-runner/qa/test-pr.sh
# One run at a time: a second one while a run holds the lock exits 2 (they share the scratch clone /tmp/test-pr).
set -u
REPO=borboss366/cellular-viz
DIR=/tmp/test-pr
PR_FILE=${TEST_PR_FILE:-$HOME/.cache/cellular-viz-runner/test-pr}
ENV_FILE=${RUNNER_ENV:-$HOME/.config/cellular-viz-runner.env}
[ -f "$ENV_FILE" ] || ENV_FILE=$HOME/.cache/cellular-viz-runner/runner.env
AUTHORS=$(printf '%s' "${RUNNER_AUTHORS:-}" | tr -d '"'"'"' ')   # the env (the timer's podman exec --env-file), else the file
[ -z "$AUTHORS" ] && [ -f "$ENV_FILE" ] && AUTHORS=$(sed -n 's/^RUNNER_AUTHORS=//p' "$ENV_FILE" | tail -n 1 | tr -d '"'"'"' ')
AUTHORS=${AUTHORS:-borboss366}

# one run at a time: the lock is a folder holding the run's pid; a lock whose process is gone (killed, the box
# restarted) is taken over
LOCK=${TEST_PR_LOCK:-/tmp/test-pr.lock}
if ! mkdir "$LOCK" 2>/dev/null; then
  OLD=$(cat "$LOCK/pid" 2>/dev/null)
  if [ -n "$OLD" ] && kill -0 "$OLD" 2>/dev/null; then echo "test-pr: another run is going (pid $OLD); not starting a second"; exit 2; fi
  echo "test-pr: taking over a stale lock (pid ${OLD:-none} is gone)"
  rm -rf "$LOCK"; mkdir "$LOCK" 2>/dev/null || { echo "test-pr: could not take the lock $LOCK"; exit 2; }
fi
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT
trap 'exit 143' TERM INT

PR=""
if [ -f "$PR_FILE" ]; then
  PR=$(tr -cd '0-9' < "$PR_FILE")
  rm -f "$PR_FILE"   # one run per number written: the next run takes the label queue again
  [ -n "$PR" ] && echo "PR #$PR (from $PR_FILE, now deleted: one run)"
fi
if [ -z "$PR" ]; then
  # oldest first: the lowest number among the open PRs with the label (numbers grow with creation time)
  PR=$(gh pr list --repo "$REPO" --label runner-test --state open --limit 100 --json number --jq 'map(.number) | min // empty' 2>/dev/null)
  [ -n "$PR" ] && echo "PR #$PR (oldest open PR labelled runner-test)"
fi
if [ -z "$PR" ]; then
  echo "test-pr: no PR: write its number to $PR_FILE or label it runner-test"
  exit 2
fi

# the guard: ask the anonymous REST API about the PR before fetching anything from it
SHA=$(PR="$PR" REPO="$REPO" AUTHORS="$AUTHORS" node -e '
  const { PR, REPO, AUTHORS } = process.env;
  const authors = AUTHORS.split(",").map(s => s.trim()).filter(Boolean);
  fetch(`https://api.github.com/repos/${REPO}/pulls/${PR}`, { headers: { accept: "application/vnd.github+json", "user-agent": "cellular-viz-test-pr" } })
    .then(async r => {
      if (!r.ok) throw new Error(`GitHub API ${r.status} for PR #${PR}`);
      const p = await r.json();
      const why = p.state !== "open" ? `state is ${p.state}`
        : !p.head || !p.head.repo || p.head.repo.full_name !== REPO ? `head branch is not in ${REPO} (fork: ${p.head && p.head.repo ? p.head.repo.full_name : "deleted"})`
        : !authors.includes(p.user && p.user.login) ? `author ${p.user && p.user.login} is not on RUNNER_AUTHORS (${authors.join(",")})`
        : null;
      if (why) throw new Error(`refused PR #${PR}: ${why}`);
      console.log(p.head.sha);
    })
    .catch(e => { console.error(`test-pr: ${e.message}`); process.exit(2); });
') || exit 2
echo "guard ok: open, branch in $REPO, author on RUNNER_AUTHORS, head ${SHA%${SHA#???????}}"

if [ ! -d "$DIR/.git" ]; then
  rm -rf "$DIR"
  git clone -q "https://github.com/$REPO.git" "$DIR" || { echo "test-pr: clone failed"; exit 2; }
fi
git -C "$DIR" fetch -q --force origin "+pull/$PR/head:refs/remotes/origin/pr/$PR" || { echo "test-pr: fetch of pull/$PR/head failed"; exit 2; }
# only the commit the guard looked at: a push in between would bring code nobody checked
GOT=$(git -C "$DIR" rev-parse "origin/pr/$PR")
if [ "$GOT" != "$SHA" ]; then
  echo "test-pr: refused PR #$PR: pull/$PR/head is $GOT but the API showed $SHA (pushed just now? run it again)"
  exit 2
fi
git -C "$DIR" checkout -q -f --detach "$SHA" && git -C "$DIR" clean -q -fdx
echo "at $(git -C "$DIR" log -1 --format='%h %s')"
cd "$DIR" || exit 2

FAIL=0
echo "== node --check qa/runner/*.mjs qa/*.mjs"
CHECKED=0; SYNTAX_BAD=""; COUNTS=""; NOTOK=""
for f in qa/runner/*.mjs qa/*.mjs; do
  [ -f "$f" ] || continue
  CHECKED=$((CHECKED + 1))
  node --check "$f" || { echo "syntax error: $f"; FAIL=1; SYNTAX_BAD="$SYNTAX_BAD, syntax error: $f"; }
done
echo "$CHECKED files checked"

echo "== node --test qa/runner/test/*.test.mjs"
TESTS=$(ls qa/runner/test/*.test.mjs 2>/dev/null)
if [ -z "$TESTS" ]; then
  echo "no test files"
  FAIL=1
else
  OUT=$(mktemp)
  # the TAP tail (# tests, # pass, # fail …) is the summary; failing tests are listed before it
  node --test --test-reporter=tap $TESTS > "$OUT" 2>&1
  RC=$?
  # failures, skipped tests with their reason ("ok N - name # SKIP why"), the real corpus's "corpus:" lines
  # (ids and numbers only, corpus.test.mjs checks that), then the TAP totals
  grep -E '^not ok|# SKIP|^ *# corpus: |^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)' "$OUT" | sed 's/^ *//'
  # for the PR comment: the totals on one line, and the failing tests (names only: no output, no stack)
  COUNTS=$(grep -E '^# (tests|pass|fail|cancelled|skipped|todo) ' "$OUT" | sed 's/^# //' | tr '\n' ',' | sed 's/,$//; s/,/, /g')
  NOTOK=$(grep -E '^ *not ok' "$OUT" | sed 's/^ *//' | cut -c1-200 | head -n 30)
  if [ $RC -ne 0 ]; then
    FAIL=1
    # every failure with its location and assertion message (not the stack), so one run gives the whole picture
    echo "-- failures:"
    # (node writes a long or multi-line message as a YAML block, "error: |-" and indented lines under it)
    FAILS=$(mktemp)
    awk 'function ind(s) { return match(s, /[^ ]/) - 1 }
         /^ *not ok/ { inf = 1; key = -1; print; next }
         !inf { next }
         key >= 0 && ind($0) > key { if (++n <= 20) print; next }
         { key = -1 }
         /^ *(location|error|expected|actual|operator):/ { key = ind($0); n = 0; print; next }
         /^ *(stack:|\.\.\.$)/ { inf = 0 }' "$OUT" | sed 's/^ *//' > "$FAILS"
    head -n 200 "$FAILS"
    # what the failing tests' files printed (console.log lands as TAP comments: per-scenario numbers, measured
    # values). The first run mixes every file's lines, so the files that failed run again on their own, for their
    # output only; the result above stands.
    FFILES=$(sed -n "s/^location: *'\{0,1\}\([^']*\.mjs\):[0-9]*:[0-9]*'\{0,1\}\$/\1/p" "$FAILS" | sed "s|^$PWD/||" | sort -u)
    FEXIST=""
    for f in $FFILES; do [ -f "$f" ] && FEXIST="$FEXIST $f"; done
    if [ -n "$FEXIST" ]; then
      echo "-- test output of the failing files (run again on their own):$FEXIST"
      node --test --test-reporter=tap $FEXIST 2>&1 | grep -E '^ *# ' \
        | grep -vE '^ *# (Subtest:|tests |suites |pass |fail |cancelled |skipped |todo |duration_ms )' | sed 's/^ *//' | head -n 150
    else
      echo "-- test output: no failing file found in the locations"
    fi
    rm -f "$FAILS"
  fi
  rm -f "$OUT"
fi

if [ $FAIL -eq 0 ]; then RESULT=PASS; else RESULT=FAIL; fi
echo "$RESULT: PR #$PR"

# ---- the result on the PR (TEAMS.md 28 Nov): one comment, then the label off -------------------------------------
BODY=$(mktemp)
{
  echo "**test-pr: $RESULT** on \`$SHA\`"
  echo
  echo "- tests: ${COUNTS:-no totals (see the box's output)}"
  echo "- syntax: $CHECKED files checked with node --check$SYNTAX_BAD"
  if [ -n "${NOTOK:-}" ]; then
    echo "- failing (the first 30):"
    echo '```'
    echo "$NOTOK"
    echo '```'
  fi
  echo
  echo "qa/test-pr.sh on the box, $(date -u '+%Y-%m-%d %H:%M') UTC. The label runner-test comes off with this comment."
  echo '<!-- pi -->'
} > "$BODY"
if [ "${TEST_PR_POST:-1}" = 0 ]; then
  echo "-- the comment (TEST_PR_POST=0: not posted):"; cat "$BODY"
else
  if gh pr comment "$PR" --repo "$REPO" --body-file "$BODY" >/dev/null 2>&1; then echo "posted the result on PR #$PR"
  else echo "test-pr: could not post the result on PR #$PR (gh); the label stays"; rm -f "$BODY"; exit $FAIL; fi
  # REST calls instead of gh's 'pr view' and 'pr edit' subcommands: on the box the label removal through 'pr edit'
  # failed silently (#342, 28 Nov: the comment posted, the label stayed; 'pr edit' also queries the retired Projects
  # classic API)
  NOW=$(gh api "repos/$REPO/pulls/$PR" --jq .head.sha 2>/dev/null)
  if [ "$NOW" != "$SHA" ]; then
    echo "label runner-test kept: the head moved during the run (now ${NOW:-unknown}); the next run tests it"
  elif ERR=$(gh api -X DELETE "repos/$REPO/issues/$PR/labels/runner-test" 2>&1 >/dev/null); then echo "label runner-test removed from PR #$PR"
  else echo "test-pr: could not remove the label from PR #$PR: $(echo "$ERR" | head -n 2 | cut -c1-200)"; fi
fi
rm -f "$BODY"
exit $FAIL
