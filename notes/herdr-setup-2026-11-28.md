# herdr setup for the Mac builders (28 Nov)

The head builder session proving the herdr workflow before any project work
(docs/AGENT_MAC_BUILDERS.md). No project files were changed; nothing was pushed.

## Summary
- One worker in its own worktree: PASS. It wrote SMOKE.md in 16.5 s; I checked the commit and the docs/ list
  against the worktree myself (exact match).
- Two workers at the same time in two worktrees: PASS. Both were `working` at once and settled after 10 s and 18 s.
  Each SMOKE.md names its own folder and branch, the two files differ, and none appeared in the development checkout.
- Clean-up: all three test worktrees and the `mac/herdr-smoke*` branches were removed, with no `mac/*` branch on origin.
  Only the head pane is left.
- Nothing installed, no setting changed, permission checks on throughout.

## Versions
- herdr 0.9.5, stable channel, client and server both 0.9.5, protocol 22 (`herdr status`).
  Binary at ~/.local/bin/herdr, socket at ~/.config/herdr/herdr.sock.
- macOS 14.3 (23D56).
- Claude Code 2.1.287 (/opt/homebrew/bin/claude). It reports an update is available; not taken.
- jq from /opt/anaconda3/bin/jq, used to parse herdr's JSON.

## Where
- Development checkout: /Users/borboss366/cv-dev/cellular-viz, branch main = origin/main, a2fe94d
  (`git describe`: saturday-64-ga2fe94d, so not on a release tag). The show checkout was not touched or looked for.
- Head session: workspace w4, tab w4:t1, pane w4:p1 (`HERDR_ENV=1`, `HERDR_PANE_ID=w4:p1`).
- Test worktrees were siblings: ../cellular-viz-smoke, ../cellular-viz-smoke-a, ../cellular-viz-smoke-b.

## Commands that worked

Discovery (all read-only):
```sh
test "$HERDR_ENV" = 1            # inside a herdr pane
herdr --version
herdr status
herdr --skill                    # reference that matches the installed binary; the best doc
herdr pane                       # a bare group prints its full syntax (also: herdr agent, herdr tab)
herdr tab list --workspace "$HERDR_WORKSPACE_ID"
herdr pane list --workspace "$HERDR_WORKSPACE_ID"
herdr pane layout --pane "$HERDR_PANE_ID"
herdr agent list
```

One worker:
```sh
git worktree add -b mac/herdr-smoke ../cellular-viz-smoke main
P=$(herdr pane split --current --direction right --cwd /Users/borboss366/cv-dev/cellular-viz-smoke --no-focus \
    | jq -r '.result.pane.pane_id')                                   # -> w4:p2
herdr agent start smoke1 --kind claude --pane "$P" --timeout 60000 -- \
    --allowedTools "Bash(git *)" "Bash(ls *)" "Write(SMOKE.md)" "Edit(SMOKE.md)"
herdr agent read smoke1 --source visible                              # look before prompting
herdr agent prompt smoke1 "Print the current commit and the list of files in docs/, write them to SMOKE.md, then stop." \
    --wait --timeout 300000
herdr agent read smoke1 --source recent-unwrapped --lines 80
herdr agent get smoke1
herdr pane close "$P"
```

Two workers in parallel: the same commands, with the second pane split down from the first
(`herdr pane split "$A" --direction down --cwd .../cellular-viz-smoke-b --no-focus`). I ran each
`agent start` and each `agent prompt --wait` as a background shell job and used `wait`. I added one line to
the task ("Also put the output of pwd and git branch --show-current at the top of SMOKE.md") so the files
show which folder each worker wrote to.

Clean-up:
```sh
herdr pane close w4:p3; herdr pane close w4:p4
git worktree remove --force ../cellular-viz-smoke     # same for -a and -b
git branch -D mac/herdr-smoke mac/herdr-smoke-a mac/herdr-smoke-b
git worktree prune
```

## What failed, and why
- `herdr <group> <command> --help` (e.g. `herdr agent start --help`) does not give command help. It prints the
  top-level usage. Use the bare group (`herdr agent`) or `herdr --skill`. Caution from the skill: never run a
  mutating command without arguments to see its help. `herdr workspace create` alone *creates* a workspace. After
  probing I checked with `tab list` and `pane list` that nothing had been created.
- `git worktree remove` without `--force` refuses, because the worker left SMOKE.md untracked. `--force` is right
  only for throwaway worktrees; for a real worker the branch and PR must be in before removal.
- My first checks of SMOKE.md mismatched twice. Both times the fault was in my check, not the worker: a regex that
  dropped `proposals/`, and a format assumption (the parallel workers did not use `- ` bullets). Lesson for real
  tasks: the task says the exact output format if the head is going to check it with a script.
- No folder-trust dialog appeared for new worktrees, and `agent start` went straight to `idle`.

## Permissions
- Workers start in the user's default Claude mode, which is **auto mode** (shown in the worker's status line).
  Their Bash and Write calls were "Allowed by auto mode classifier". The narrow `--allowedTools` list I passed was
  a belt-and-braces addition. It is a per-run flag, not a settings change, and permission checks stay on.
- `--dangerously-skip-permissions` was not used and should never be.
- If a worker hits an approval prompt, the head must not answer it blindly. The herdr skill says the same: read the
  screen and ask the user.

## How to tell a worker's state
- `herdr agent get <name> | jq -r .result.agent.agent_status` returns one of these:
  - `working`: in a turn (Claude's spinner is up).
  - `blocked`: herdr recognised an approval or question screen. Read it with `herdr agent read <name> --source visible`
    and decide with the user. `agent prompt` refuses to send to a blocked agent (`agent_blocked`).
  - `idle` / `done`: ready for input. `done` means finished but not yet seen in the UI. From the CLI, my unfocused
    workers reported `idle` after finishing, never `done`, so a script must treat both as finished.
  - `unknown`: an agent is there but herdr can't classify it. This does not mean it succeeded.
- `herdr agent prompt <name> "<task>" --wait --timeout MS` returns when the agent first settles in `idle`, `done` or
  `blocked`. It fails with `agent_prompt_stalled` if no activity starts within 5 s. Without `--timeout` it can wait
  forever, so always pass one.
  - Exit codes: 0 when it settles, 1 on a timeout or server error (JSON on stderr), 2 on a syntax error.
  - After a timeout or stall, read the agent before resending. The prompt may have been delivered.
- `completion_seq` in `agent get` goes up each time a turn completes (10 for the first worker, 15 and 16 for the
  pair). Comparing it before and after is a cheap "did it finish a turn" check.
- "Settled" is not "done right". The head still reads the output (`agent read --source recent-unwrapped`) and checks
  the files itself. `agent read --lines` returns `agent_not_idle` while the agent is still working.
- `herdr agent list` shows every agent at once. In the parallel run I sampled it 4 s in and saw both workers
  `working` together.

## Open
- I haven't yet seen a worker in `blocked` here: auto mode let everything through. The first real task should
  note what a real approval prompt looks like under herdr.
- notes/ belongs to the show helper (docs/TEAMS.md). This file was written by the head builder because the user
  asked for it.
