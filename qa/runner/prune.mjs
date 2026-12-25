// The runner prunes its own run folders every night (the user, 25 Dec, after the box's disk filled twice: the run
// folders QA_HOME/qa/<scene>/runs had reached 9 GB). "Older than 3 days, every night, keeping each scene's newest run."
//
// The deleting is qa/prune-runs.sh's, unchanged, with its own safety checks (only <QA_HOME>/qa/<scene>/runs/<run>,
// never a link, never under qa-audio; tested in cv-runner.test.mjs). This file only decides when it runs:
//   - once a UTC night, in the quiet hours RUNNER_PRUNE_HOUR (default 3) up to RUNNER_PRUNE_UNTIL (default 7) UTC;
//   - only when the runner is idle: the same guard as the self-update (self-update.mjs blockedBy: nothing queued,
//     running or waiting at the GPU gate, no test-pr run, no GPU lock), and it holds the GPU lock itself while it
//     deletes, so no build or qa/gpu-lock.sh job starts writing a run meanwhile. (A run being written is also today's
//     and its scene's newest, which prune-runs.sh never takes.)
//   - blocked: tried again at the next idle tick inside the window; the window missed, the next night prunes.
//   - done or failed: not again until the next night (a failure is logged, never looped).
// It lives in the runner's loop, not in a systemd timer, because only the runner knows its queue, its running build and
// the job at its GPU gate; a timer would see the locks only. And it reaches the box with the self-update, no unit to
// install.
//   RUNNER_PRUNE=0   off
export const PRUNE_DAYS = 3;   // the user's word, 25 Dec; not a setting

const int = (v, d, lo, hi) => { const n = Number.parseInt(v, 10); return Number.isInteger(n) && n >= lo && n <= hi ? n : d; };
export function pruneConfig(env = {}) {
  const hour = int(env.RUNNER_PRUNE_HOUR, 3, 0, 23);
  return { enabled: env.RUNNER_PRUNE !== '0', hour, until: int(env.RUNNER_PRUNE_UNTIL, Math.min(24, hour + 4), hour + 1, 24), days: PRUNE_DAYS };
}

export const dayOf = now => new Date(now).toISOString().slice(0, 10);

/** Is a prune due at `now`? → null when it is, else why not. last: the memo ({day} of the last night that pruned or failed). */
export function notDue({ now, last = {}, hour, until }) {
  const h = new Date(now).getUTCHours();
  if (h < hour || h >= until) return `outside the quiet hours (${hour}:00 to ${until}:00 UTC)`;
  if (last.day === dayOf(now)) return `pruned already tonight (${last.day})`;
  return null;
}

/** prune-runs.sh's last line → {runs, mb, kept}, or null */
export function parseSummary(out) {
  const m = String(out || '').match(/prune-runs: (\d+) run\(s\) older than \d+ days \((\d+) MB\) deleted; each scene's newest run kept \((\d+)\)/);
  return m ? { runs: +m[1], mb: +m[2], kept: +m[3] } : null;
}

/**
 * One look, and the prune when it is due and allowed. Every outside effect is passed in, as in self-update.mjs:
 *   guard() → null or a reason; lock() → true when the GPU lock was taken; unlock()
 *   prune(days) → {code, out, err}: qa/prune-runs.sh --qa-home <QA_HOME> --days <days> --delete
 *   memo: {day?} kept by the caller across restarts (state.json); this sets it when the night is done
 * → {did: 'off'|'not-due'|'blocked'|'pruned'|'failed', why?, runs?, mb?, kept?}
 */
export async function nightlyPrune({ now = Date.now(), cfg, memo, guard, lock, unlock, prune, log = () => {} }) {
  if (!cfg.enabled) return { did: 'off', why: 'RUNNER_PRUNE=0' };
  let why = notDue({ now, last: memo, hour: cfg.hour, until: cfg.until });
  if (why) return { did: 'not-due', why };
  why = guard();
  if (why) return { did: 'blocked', why };
  if (!lock()) return { did: 'blocked', why: 'the GPU lock was taken just now' };
  let r;
  try {
    why = guard();   // test-pr may have taken its lock between the first look and ours (our own GPU lock is not counted)
    if (why) return { did: 'blocked', why };
    log(`prune: the runner is idle; deleting run folders older than ${cfg.days} days (qa/prune-runs.sh)`);
    r = await prune(cfg.days);
  } finally { unlock(); }
  memo.day = dayOf(now);
  const s = parseSummary(r.out);
  if (r.code !== 0 || !s) {
    return { did: 'failed', why: `prune-runs.sh exit ${r.code}: ${String(r.err || r.out).trim().split('\n').slice(-2).join(' / ')}` };
  }
  return { did: 'pruned', ...s };
}
