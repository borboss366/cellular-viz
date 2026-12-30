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
# when the PR's head moved during the run (that commit is untested: the next run takes it). A failing browser test
# (a *-smoke.test.mjs file) runs once more, alone: passing then gives PASS (n flaky: <test>), named and counted in
# ~/.cache/cellular-viz-runner/flaky.tsv (3 retries in a week = a finding); failing twice is FAIL. Nothing is retried
# silently (docs/TEAMS.md "The gate must mean something"). The only skipped files are the user's, in SKIP_TESTS below,
# and every result comment names them with the reason; a test that skips itself ("ok N - <case> # SKIP <reason>", the
# browser net's "not judged" cases, #559) is named in the comment with its reason too. Nothing is posted for a PR
# the guard refuses or a run that never started. TEST_PR_POST=0 prints the comment instead of posting it.
# It never takes the PR from an argument. Like the runner (guard rail 2 in runner.mjs) it only runs a PR that is open,
# whose head branch is in this repo (no forks) and whose author is on RUNNER_AUTHORS (runner.env, default borboss366),
# and only the exact commit the API showed; anything else exits 2 before any of the PR's code is fetched.
# QA box types it the same way every time, or the systemd timer starts it every 5 minutes
# (qa/runner/cellular-viz-test-pr.timer):
#   sh /path/to/cellular-viz-runner/qa/test-pr.sh
# One run at a time: a second one while a run holds the lock exits 2 (they share the scratch clone /tmp/test-pr).
set -u
# Node 26 first (the user, 7 Dec): Node 22's V8 12.4 and Node 26's V8 14.6 measure differently (#453's allocation
# test: 145 KB against 14 KB), so the tests run on the Node the user installed in ~/node-26. TEST_PR_NODE_DIR (the
# env file) points elsewhere if the container sees it at another path. Where it is missing, the PATH's node runs as
# before; the comment's "- node:" line says which one ran.
NODE_DIR=${TEST_PR_NODE_DIR:-$HOME/node-26}
export PATH="$NODE_DIR/bin:$PATH"
# The box's radeonsi compiles shaders synchronously for every Chrome the tests launch (#562; why: qa/runner/gpu.mjs,
# SYNC_COMPILE): they all take the env of this script. A value already set wins (an A/B run). Only Mesa reads it.
export radeonsi_sync_compile=${radeonsi_sync_compile:-true}
NODE_LINE=$(node -e 'const v = process.versions.v8.split("."); console.log(process.version + " (V8 " + v[0] + "." + v[1] + ")")' 2>/dev/null)
NODE_LINE=${NODE_LINE:-no node on the PATH}
REPO=borboss366/cellular-viz
DIR=/tmp/test-pr
HERE=$(cd "$(dirname "$0")" && pwd)   # the runner's own qa/ (RUNNER_HOME): flaky.mjs comes from here, never from the PR
# which runner code made the result (#517): this clone's commit, named in every comment
RUNNER_AT=$(git -C "$HERE/.." log -1 --format=%h 2>/dev/null)
RUNNER_AT=${RUNNER_AT:-unknown}
PR_FILE=${TEST_PR_FILE:-$HOME/.cache/cellular-viz-runner/test-pr}
# the honest retry's count, one line per retried test (qa/runner/flaky.mjs; 3 in a week = a finding)
FLAKY_LOG=${TEST_PR_FLAKY_LOG:-$HOME/.cache/cellular-viz-runner/flaky.tsv}
# Test files the box does not run, by the user's decision only, each with where it runs instead. The list is in the
# runner's copy of this script, so a PR cannot skip its own tests. Every result comment lists them.
# Empty since 30 Nov: beatd-child.test.mjs (skipped from 29 Nov) went with beatd's child process in #391 (madmom only).
SKIP_TESTS=""
SKIP_WHY=""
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

# One heavy thing at a time on the box (docs/TEAMS.md "The gate must mean something", step 2; the user, 29 Nov): the
# test run holds the box's GPU lock, the one the runner's builds (qa/runner/gpu.mjs) and the fixed scripts
# (qa/gpu-lock.sh) take, with the same protocol: the file made exclusively with our pid in it; a lock whose pid is gone
# is taken over. So a page build and the browser tests never share the CPU (SwiftShader) or the GPU. If the lock stays
# busy for TEST_PR_GPU_WAIT_MIN (default 30) minutes, the run ends with exit 2 and posts nothing: the label stays and
# the next timer run tries again.
GPU_LOCK_FILE=${GPU_LOCK:-/tmp/cellular-viz-gpu.lock}
GPU_WAIT_MIN=${TEST_PR_GPU_WAIT_MIN:-30}
GPU_HELD=0
gpu_lock() {
  end=$(( $(date +%s) + GPU_WAIT_MIN * 60 )); said=0
  while :; do
    if ( set -C; echo "$$ $(date -u +%FT%TZ) test-pr #$1" > "$GPU_LOCK_FILE" ) 2>/dev/null; then GPU_HELD=1; return 0; fi
    p=$(cut -d' ' -f1 "$GPU_LOCK_FILE" 2>/dev/null)
    if [ -n "$p" ] && ! kill -0 "$p" 2>/dev/null; then echo "test-pr: taking over the GPU lock of pid $p (gone)"; rm -f "$GPU_LOCK_FILE"; continue; fi
    [ "$(date +%s)" -ge "$end" ] && return 1
    if [ $said = 0 ]; then echo "test-pr: waiting for the GPU lock (held by: $(cat "$GPU_LOCK_FILE" 2>/dev/null))"; said=1; fi
    sleep 10
  done
}
gpu_unlock() {
  if [ "$GPU_HELD" = 1 ] && [ "$(cut -d' ' -f1 "$GPU_LOCK_FILE" 2>/dev/null)" = "$$" ]; then rm -f "$GPU_LOCK_FILE"; fi
  GPU_HELD=0
}
trap 'gpu_unlock; rm -rf "$LOCK"' EXIT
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

FAIL=0; BUSY=0; BUSY_NOW=""
echo "== node --check qa/runner/*.mjs qa/*.mjs"
CHECKED=0; SYNTAX_BAD=""; COUNTS=""; NOTOK=""; FLAKY=""; NFLAKY=0; FINDINGS=""; AGAIN_FAILED=""; RETRY=0
SKIPLIST=""; SKIP_FROM_RETRY=0
for f in qa/runner/*.mjs qa/*.mjs; do
  [ -f "$f" ] || continue
  CHECKED=$((CHECKED + 1))
  node --check "$f" || { echo "syntax error: $f"; FAIL=1; SYNTAX_BAD="$SYNTAX_BAD, syntax error: $f"; }
done
echo "$CHECKED files checked"

echo "== node --test qa/runner/test/*.test.mjs"
TESTS=""; SKIPPED=""
for f in $(ls qa/runner/test/*.test.mjs 2>/dev/null); do
  case " $SKIP_TESTS " in
    *" $f "*) SKIPPED="$SKIPPED $f"; echo "skipped (SKIP_TESTS): $f" ;;
    *) TESTS="$TESTS $f" ;;
  esac
done
if [ -z "$TESTS" ]; then
  echo "no test files"
  FAIL=1
elif ! gpu_lock "$PR"; then
  echo "test-pr: the GPU lock stayed busy for $GPU_WAIT_MIN min (held by: $(cat "$GPU_LOCK_FILE" 2>/dev/null)); nothing posted, the label stays for the next run"
  exit 2
elif ! node "$HERE/runner/gpu-idle.mjs" wait "$GPU_WAIT_MIN"; then
  # #144: a busy GPU (ollama's model on the host, 8, 9 and 12 Dec) made the time-bound browser tests fail. With the lock
  # held, wait for it to go idle first; still busy after TEST_PR_GPU_WAIT_MIN: nothing posted, the label stays
  echo "test-pr: GPU busy, will retry: it stayed busy for $GPU_WAIT_MIN min with the lock held; nothing posted, the label stays"
  exit 2
else
  echo "GPU lock held for the test run ($GPU_LOCK_FILE), GPU idle"
  # TEAMS.md step 2: the unit tests run as before (node runs the files side by side), then the browser tests
  # (*-smoke.test.mjs) one file at a time, so no two headless browsers share the CPU (SwiftShader)
  UNIT=""; SMOKE=""
  for f in $TESTS; do case "$f" in *-smoke.test.mjs) SMOKE="$SMOKE $f" ;; *) UNIT="$UNIT $f" ;; esac; done
  OUT=$(mktemp)
  # where each browser test file's TAP starts in $OUT, and the retries' TAP files: for the list of skipped tests
  SPANS=$(mktemp); RETRIED=$(mktemp)
  RC=0
  # the TAP tails (# tests, # pass, # fail …, one per node run) are summed below; failing tests are listed before them
  if [ -n "$UNIT" ]; then node --test --test-reporter=tap $UNIT > "$OUT" 2>&1 || RC=1; fi
  for f in $SMOKE; do echo "-- browser test, alone: $f"; echo "$f $(( $(wc -l < "$OUT") + 1 ))" >> "$SPANS"; node --test --test-reporter=tap "$f" >> "$OUT" 2>&1 || RC=1; done
  # failures, skipped tests with their reason ("ok N - name # SKIP why"), the real corpus's "corpus:" lines
  # (ids and numbers only, corpus.test.mjs checks that)
  grep -E '^not ok|# SKIP|^ *# corpus: ' "$OUT" | sed 's/^ *//'
  # for the PR comment: the totals of every node run, summed, on one line (in the order node prints them), and the
  # failing tests (names only: no output, no stack)
  COUNTS=$(awk '/^# (tests|pass|fail|cancelled|skipped|todo) [0-9]+$/ { k = $2; if (!(k in s)) o[++n] = k; s[k] += $3 }
    END { for (i = 1; i <= n; i++) printf "%s%s %d", (i > 1 ? ", " : ""), o[i], s[o[i]] }' "$OUT")
  echo "# totals: $COUNTS"
  NOTOK=$(grep -E '^ *not ok' "$OUT" | sed 's/^ *//' | cut -c1-200 | head -n 30)
  if [ $RC -ne 0 ]; then
    FAIL=1
    # every failure with its location and assertion message (not the stack), so one run gives the whole picture
    echo "-- failures:"
    # (node writes a long or multi-line message as a YAML block, "error: |-" and indented lines under it)
    # A file that dies (#681: out of heap, a signal, process.exit) has only "error: 'test failed'": its exitCode or
    # signal is printed too (a key of the entry's own block, two spaces in: not a line of a quoted message), and node's
    # first "# FATAL ERROR" line, which comes before the file's own test point
    FAILS=$(mktemp)
    awk 'function ind(s) { return match(s, /[^ ]/) - 1 }
         /^# FATAL ERROR/ { if (fatal == "") fatal = $0 }
         /^(not )?ok / { pend = fatal; fatal = "" }
         /^ *not ok/ { inf = 1; key = -1; yind = ind($0) + 2; print; next }
         !inf { next }
         key >= 0 && ind($0) > key { if (++n <= 20) print; next }
         { key = -1 }
         /^ *(exitCode|signal): / && ind($0) == yind && $2 != "~" { print; if (pend != "") print pend; pend = ""; next }
         /^ *(location|error|expected|actual|operator):/ { key = ind($0); n = 0; print; next }
         /^ *(stack:|\.\.\.$)/ { inf = 0; pend = "" }' "$OUT" | sed 's/^ *//' > "$FAILS"
    head -n 200 "$FAILS"
    # Each file that failed runs again, alone (docs/TEAMS.md "The gate must mean something", step 4). Its printed
    # lines (console.log lands as TAP comments) show here, as before. It is also the honest retry, when every failing
    # test is a browser test (a *-smoke.test.mjs file) and the syntax check passed: if each file then passes alone,
    # the result is PASS (n flaky: <the tests>), named in the comment and counted in the flaky log; a file that fails
    # again is FAIL. Any other failure is FAIL at once (the files still run again, for their output only).
    FFILES=$(sed -n "s/^location: *'\{0,1\}\([^']*\.mjs\):[0-9]*:[0-9]*'\{0,1\}\$/\1/p" "$FAILS" | sed "s|^$PWD/||" | sort -u)
    FAILING=$(node "$HERE/runner/flaky.mjs" failing "$OUT" "$PWD" 2>/dev/null)
    RETRY=1
    { [ -n "$FAILING" ] && [ -n "$FFILES" ] && [ -z "$SYNTAX_BAD" ]; } || RETRY=0
    for f in $FFILES; do case "$f" in *-smoke.test.mjs) ;; *) RETRY=0 ;; esac; done
    if [ $RETRY = 1 ]; then echo "-- the honest retry: every failing test is a browser test; each file runs once more, alone"
    else echo "-- no retry (a failure that is not a browser test, or the syntax check failed): the files run again for their output only"; fi
    AGAIN_OK=1
    for f in $FFILES; do
      if [ ! -f "$f" ]; then echo "-- $f: not found"; AGAIN_OK=0; continue; fi
      echo "-- $f, alone:"
      ROUT=$(mktemp)
      node --test --test-reporter=tap "$f" > "$ROUT" 2>&1
      RRC=$?
      grep -E '^ *# ' "$ROUT" | grep -vE '^ *# (Subtest:|tests |suites |pass |fail |cancelled |skipped |todo |duration_ms )' | sed 's/^ *//' | head -n 80
      # its skipped tests whole, as the first run's above: the comment's list may cut them, the journal keeps them
      grep -E '^ *ok [0-9]+ - .* # SKIP' "$ROUT" | sed 's/^ *//'
      if [ $RRC -eq 0 ]; then echo "   passed alone: $f"
      else echo "   failed again: $f"; grep -E '^ *not ok' "$ROUT" | sed 's/^ *//' | head -n 10; AGAIN_OK=0; AGAIN_FAILED="$AGAIN_FAILED $f"; fi
      printf '%s\t%s\n' "$f" "$ROUT" >> "$RETRIED"   # kept until the list of skipped tests is made below
    done
    if [ $RETRY = 1 ] && [ $AGAIN_OK = 1 ]; then
      FAIL=0
      SKIP_FROM_RETRY=1
      NFLAKY=$(printf '%s\n' "$FAILING" | grep -c .)
      # joined with " | ": a test name can hold "; " (clock-shared-smoke's does), so ";" read as two tests (#356)
      FLAKY=$(printf '%s\n' "$FAILING" | cut -f2- | awk 'NF { if (n++) printf " | "; printf "%s", $0 }')
      echo "-- flaky (failed, then passed alone): $FLAKY"
      FINDINGS=$(printf '%s\n' "$FAILING" | node "$HERE/runner/flaky.mjs" record "$FLAKY_LOG" "$PR" "$SHA" 2>&1)
      echo "$FINDINGS"
    elif [ $RETRY = 1 ]; then
      echo "-- failed twice:$AGAIN_FAILED"
    fi
    rm -f "$FAILS"
  fi
  # the tests that skipped themselves, named in the comment with their reason (#559): from the first run, except a
  # file whose retry decided the PASS: its skips are the retry's, the run the result stands on (as the flaky list)
  if [ $SKIP_FROM_RETRY = 1 ]; then SKIPLIST=$(node "$HERE/runner/skips.mjs" list "$OUT" "$SPANS" "$RETRIED" 2>/dev/null)
  else SKIPLIST=$(node "$HERE/runner/skips.mjs" list "$OUT" 2>/dev/null); fi
  while IFS="$(printf '\t')" read -r _ t; do rm -f "$t"; done < "$RETRIED"
  rm -f "$OUT" "$SPANS" "$RETRIED"
  # #144: a failed run on a GPU that is still busy now, with every browser of this run gone, failed beside someone
  # else's work (the container cannot see the host's processes; only the busy reading shows them). That is "GPU busy,
  # will retry", never a FAIL: the comment says so and the label stays for the next run, which waits for idle first.
  if [ $FAIL -ne 0 ] && [ -z "$SYNTAX_BAD" ]; then
    if BUSY_NOW=$(node "$HERE/runner/gpu-idle.mjs" now); then :; else [ $? = 3 ] && BUSY=1; fi
    echo "after the run: $BUSY_NOW"
  fi
  gpu_unlock   # the retries above ran under the lock too; the test set's merge and the comment below need no GPU
  echo "GPU lock released"
fi

if [ $FAIL -eq 0 ] && [ -n "$FLAKY" ]; then RESULT="PASS ($NFLAKY flaky: $FLAKY)"
elif [ $FAIL -eq 0 ]; then RESULT=PASS; elif [ $BUSY = 1 ]; then RESULT="GPU busy, will retry"; else RESULT=FAIL; fi
echo "$RESULT: PR #$PR"

# ---- the test set (the user, 29 Nov): a scene PR that passed merges by itself, its scene into test-set.json ----------
# qa/runner/test-set.mjs (the runner's own copy) decides: only a PR whose qa/experiments/<PR>.json opts in with
# "testSet", from TEST_SET_AUTHORS (default borboss366), that only ADDS files: the scene's files, its own QA file and
# its tests (docs/TEAMS.md "The test set": nothing that exists changes). The entry gets "pr" and "added" (the day),
# the 7-day clock of qa/test-set-prune.sh. The merge is pinned to the tested
# commit; then this script, the only writer, adds the scene to experiments/test-set.json on main (GitHub's contents
# API, pinned to the file's blob, so a change in between fails instead of being overwritten). The show set
# (set.json) changes only by hand, when the user promotes a scene. TEST_SET_MERGE=0 or TEST_PR_POST=0: no merge.
TS_LINE=""
if [ $FAIL -eq 0 ] && [ "${TEST_SET_MERGE:-1}" = 1 ] && [ "${TEST_PR_POST:-1}" != 0 ]; then
  TS_FILES=$(mktemp); TS_SET=$(mktemp); TS_CUR=$(mktemp); TS_NEW=$(mktemp)
  TS_AUTHOR=$(gh api "repos/$REPO/pulls/$PR" --jq .user.login 2>/dev/null)
  TS_AUTHORS=$(printf '%s' "${TEST_SET_AUTHORS:-borboss366}" | tr -d ' ')
  if ! gh api --paginate "repos/$REPO/pulls/$PR/files?per_page=100" --jq '.[] | [.status, .filename] | @tsv' > "$TS_FILES" 2>/dev/null \
     || ! git fetch -q origin main || ! git show origin/main:experiments/set.json > "$TS_SET" 2>/dev/null; then
    TS_CHECK="no	the PR's files or main's set.json did not read"
  else
    case ",$TS_AUTHORS," in
      *",$TS_AUTHOR,"*) TS_CHECK=$(node "$HERE/runner/test-set.mjs" check "$PR" "$TS_FILES" "$PWD" "$TS_SET" 2>&1) ;;
      *) TS_CHECK="no	author ${TS_AUTHOR:-unknown} is not on TEST_SET_AUTHORS ($TS_AUTHORS)" ;;
    esac
  fi
  # a PR on hold never merges by itself (the user, 29 Dec): it waits for him, even after a PASS
  case "$TS_CHECK" in
    yes*)
      TS_LB=$(mktemp)
      if gh api --paginate "repos/$REPO/issues/$PR/labels?per_page=100" --jq '.[].name' > "$TS_LB" 2>/dev/null; then
        TS_HOLD=$(node "$HERE/runner/test-set.mjs" hold "$TS_LB" 2>&1)
      else
        TS_HOLD=$(printf 'no\t%s' "the PR's labels did not read: the user merges")
      fi
      rm -f "$TS_LB"
      case "$TS_HOLD" in
        yes*) ;;
        *) TS_CHECK=$(printf 'no\t%s' "$(printf '%s' "$TS_HOLD" | cut -f2-)") ;;
      esac ;;
  esac
  # the shared gates too (the user, 1 Dec, #427): general flash is a notice, not a gate, so a scene merges by itself only
  # after the runner's qa-ready PASS on this very commit with no flash notice in it (test-set.mjs qaVerdict). Otherwise
  # the user looks first; runner-test again after the qa-ready run merges it.
  case "$TS_CHECK" in
    yes*)
      TS_QA=$(mktemp)
      if gh api --paginate "repos/$REPO/issues/$PR/comments?per_page=100" --jq '.[] | {body: .body} | tojson' > "$TS_QA" 2>/dev/null; then
        TS_QAV=$(node "$HERE/runner/test-set.mjs" qa "$SHA" "$TS_QA" 2>&1)
      else
        TS_QAV=$(printf 'no\t%s' "the PR's comments did not read")
      fi
      rm -f "$TS_QA"
      case "$TS_QAV" in
        yes*) ;;
        *) TS_CHECK=$(printf 'no\t%s' "$(printf '%s' "$TS_QAV" | cut -f2-)") ;;
      esac ;;
  esac
  TS_WHY=$(printf '%s' "$TS_CHECK" | cut -f2-)
  case "$TS_CHECK" in
    yes*)
      TS_ENTRY=$TS_WHY
      TS_NAME=$(printf '%s' "$TS_ENTRY" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const e=JSON.parse(s);console.log(`${e.name} (${e.page})`.replace(/[^\x20-\x7e]/g,"?"))})')
      if TS_MERGED=$(gh api -X PUT "repos/$REPO/pulls/$PR/merge" -f sha="$SHA" -f merge_method=merge \
           -f commit_title="Merge pull request #$PR (test set: $TS_NAME)" \
           -f commit_message="Merged by qa/test-pr.sh on the box after PASS on $SHA (the test set, qa/runner/test-set.mjs)." --jq .sha 2>&1); then
        echo "merged PR #$PR as $TS_MERGED (test set)"
        TS_BLOB=$(gh api "repos/$REPO/contents/experiments/test-set.json?ref=main" --jq .sha 2>/dev/null)
        if [ -n "$TS_BLOB" ] && gh api -H 'Accept: application/vnd.github.raw' "repos/$REPO/contents/experiments/test-set.json?ref=main" > "$TS_CUR" 2>/dev/null \
           && TS_ERR=$(node "$HERE/runner/test-set.mjs" add "$TS_CUR" "$TS_ENTRY" "$PR" "$(date -u +%F)" 2>&1 > "$TS_NEW") \
           && TS_ERR=$(gh api -X PUT "repos/$REPO/contents/experiments/test-set.json" -f branch=main -f sha="$TS_BLOB" \
                -f message="test-set: $TS_NAME from #$PR (qa/test-pr.sh on the box)" -f content="$(base64 -w0 < "$TS_NEW")" 2>&1 >/dev/null); then
          TS_LINE="- test set: merged as \`$TS_MERGED\` and added to experiments/test-set.json: $TS_NAME (set.html?set=test)"
        else
          TS_LINE="- test set: merged as \`$TS_MERGED\`, but adding it to experiments/test-set.json failed ($(printf '%s' "${TS_ERR:-no blob}" | head -n 1 | cut -c1-160)): add $TS_NAME by hand"
        fi
      else
        TS_LINE="- test set: the merge failed ($(printf '%s' "$TS_MERGED" | head -n 1 | cut -c1-160)); nothing merged"
      fi ;;
    *) TS_LINE="- test set: not merged by itself: $(printf '%s' "$TS_WHY" | cut -c1-400)" ;;
  esac
  echo "$TS_LINE"
  rm -f "$TS_FILES" "$TS_SET" "$TS_CUR" "$TS_NEW"
fi

# ---- the result on the PR (TEAMS.md 28 Nov): one comment, then the label off -------------------------------------
BODY=$(mktemp)
{
  echo "**test-pr: $RESULT** on \`$SHA\`"
  echo
  # (no apostrophe inside the default: bash 3.2, the Mac's sh, takes it for a quote and the file stops parsing)
  echo "- tests: ${COUNTS:-no totals, see the box output}"
  echo "- syntax: $CHECKED files checked with node --check$SYNTAX_BAD"
  echo "- node: $NODE_LINE"
  echo "- runner: \`$RUNNER_AT\` (the box's qa/test-pr.sh and its helpers)"
  if [ $BUSY = 1 ]; then echo "- the GPU was busy after the run, with this run's browsers gone ($BUSY_NOW): another client's work, so the failures below are not judged"; fi
  if [ -n "$SKIPPED" ]; then echo "- not run here (SKIP_TESTS, $SKIP_WHY):$SKIPPED"; fi
  if [ -n "$TS_LINE" ]; then echo "$TS_LINE"; fi
  if [ -n "$SKIPLIST" ]; then
    # (printf, not echo: dash's echo would expand a backslash in a reason)
    if [ "$SKIP_FROM_RETRY" = 1 ]; then
      echo "- skipped by the test itself (the case: its reason, the first 30; a file retried alone lists its retry's skips, so this can differ from the skipped total above):"
    else echo "- skipped by the test itself (the case: its reason, the first 30):"; fi
    echo '```'
    printf '%s\n' "$SKIPLIST"
    echo '```'
  fi
  if [ -n "$FLAKY" ]; then
    echo "- retried alone and passed (flaky, counted): $FLAKY"
    printf '%s\n' "$FINDINGS" | grep '^finding: ' | sed 's/^/- **/; s/$/**/'
  elif [ -n "$AGAIN_FAILED" ] && [ "${RETRY:-0}" = 1 ]; then
    echo "- retried alone and failed again:$AGAIN_FAILED"
  fi
  if [ -n "${NOTOK:-}" ]; then
    echo "- failing in the first run (the first 30):"
    echo '```'
    echo "$NOTOK"
    echo '```'
  fi
  echo
  if [ $BUSY = 1 ]; then echo "qa/test-pr.sh on the box, $(date -u '+%Y-%m-%d %H:%M') UTC. The label runner-test stays: the next run waits for an idle GPU and tests again."
  else echo "qa/test-pr.sh on the box, $(date -u '+%Y-%m-%d %H:%M') UTC. The label runner-test comes off with this comment."; fi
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
  if [ $BUSY = 1 ]; then
    echo "label runner-test kept: GPU busy, will retry"
  elif [ "$NOW" != "$SHA" ]; then
    echo "label runner-test kept: the head moved during the run (now ${NOW:-unknown}); the next run tests it"
  elif ERR=$(gh api -X DELETE "repos/$REPO/issues/$PR/labels/runner-test" 2>&1 >/dev/null); then echo "label runner-test removed from PR #$PR"
  else echo "test-pr: could not remove the label from PR #$PR: $(echo "$ERR" | head -n 2 | cut -c1-200)"; fi
fi
rm -f "$BODY"
exit $FAIL
