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
//   - blocked: tried again at the next idle tick inside the window; a night blocked throughout is logged once, after
//     its window ("prune: skipped tonight, busy until 07:00 UTC (<the last reason>)"), and the next night prunes.
//   - the night is marked done and saved BEFORE the delete starts: a restart or crash in the middle never prunes a
//     second time that night (the next night takes what is left). The runner's stop() kills the delete with the rest of
//     its child (the run is not quiet), before it gives the GPU lock back, so no delete goes on without the lock.
//   - done or failed: not again until the next night (a failure is logged, never looped).
// It lives in the runner's loop, not in a systemd timer, because only the runner knows its queue, its running build and
// the job at its GPU gate; a timer would see the locks only. And it reaches the box with the self-update, no unit to
// install.
//   RUNNER_PRUNE=0   off
import { blockedBy } from './self-update.mjs';

export const PRUNE_DAYS = 3;   // the user's word, 25 Dec; not a setting

const int = (v, d, lo, hi) => { const n = Number.parseInt(v, 10); return Number.isInteger(n) && n >= lo && n <= hi ? n : d; };
export function pruneConfig(env = {}) {
  const hour = int(env.RUNNER_PRUNE_HOUR, 3, 0, 23);
  return { enabled: env.RUNNER_PRUNE !== '0', hour, until: int(env.RUNNER_PRUNE_UNTIL, Math.min(24, hour + 4), hour + 1, 24), days: PRUNE_DAYS };
}

export const dayOf = now => new Date(now).toISOString().slice(0, 10);
const pad = h => `${String(h).padStart(2, '0')}:00`;

/** Is a prune due at `now`? → null when it is, else why not. last: the memo ({day} of the last night that pruned or failed). */
export function notDue({ now, last = {}, hour, until }) {
  const h = new Date(now).getUTCHours();
  if (h < hour || h >= until) return `outside the quiet hours (${pad(hour)} to ${pad(until)} UTC)`;
  if (last.day === dayOf(now)) return `pruned already tonight (${last.day})`;
  return null;
}

/** has the window of the night `day` ended at `now`? */
const windowOver = (day, now, until) => dayOf(now) > day || new Date(now).getUTCHours() >= until;

/** prune-runs.sh's last line → {runs, mb, kept}, or null */
export function parseSummary(out) {
  const m = String(out || '').match(/prune-runs: (\d+) run\(s\) older than \d+ days \((\d+) MB\) deleted; each scene's newest run kept \((\d+)\)/);
  return m ? { runs: +m[1], mb: +m[2], kept: +m[3] } : null;
}

/** what the runner's guard is given: its queue, its running build and the job at its GPU gate, and the two locks */
export const guardFor = ({ state, status, gpuLock, testPrLock }) =>
  () => blockedBy({ queue: state.queue || [], running: status.running, waiting: status.waiting, gpuLock, testPrLock });

/**
 * One look, and the prune when it is due and allowed. Every outside effect is passed in, as in self-update.mjs:
 *   guard() → null or a reason; lock() → true when the GPU lock was taken; unlock()
 *   prune(days) → {code, out, err}: qa/prune-runs.sh --qa-home <QA_HOME> --days <days> --delete
 *   memo: the night's record, kept by the caller across restarts (state.json): {day, blocked?: {day, why}, did, ...}
 *   persist(): saves the memo; called before the delete starts, and whenever the memo changes
 * → {did: 'off'|'not-due'|'blocked'|'pruned'|'failed', why?, runs?, mb?, kept?}
 */
export async function nightlyPrune({ now = Date.now(), cfg, memo, guard, lock, unlock, prune, persist = () => {}, log = () => {} }) {
  if (!cfg.enabled) return { did: 'off', why: 'RUNNER_PRUNE=0' };
  const b = memo.blocked;
  if (b && b.day !== memo.day && windowOver(b.day, now, cfg.until)) {
    log(`prune: skipped tonight (${b.day}), busy until ${pad(cfg.until)} UTC (${b.why})`);
    Object.assign(memo, { skipped: b.day });
    delete memo.blocked;
    persist();
  }
  let why = notDue({ now, last: memo, hour: cfg.hour, until: cfg.until });
  if (why) return { did: 'not-due', why };
  const blocked = reason => {
    const day = dayOf(now);
    if (!memo.blocked || memo.blocked.day !== day || memo.blocked.why !== reason) { memo.blocked = { day, why: reason }; persist(); }
    return { did: 'blocked', why: reason };
  };
  why = guard();
  if (why) return blocked(why);
  if (!lock()) return blocked('the GPU lock was taken just now');
  let r;
  try {
    why = guard();   // test-pr may have taken its lock between the first look and ours (our own GPU lock is not counted)
    if (why) return blocked(why);
    // the night is done from here on, even if this process stops in the middle (the next night takes what is left)
    memo.day = dayOf(now); memo.did = 'started'; memo.at = new Date(now).toISOString(); memo.runs = memo.mb = memo.why = null;
    delete memo.blocked; delete memo.skipped;   // a skipped night stays in the log; the status shows the newest news
    persist();
    log(`prune: the runner is idle; deleting run folders older than ${cfg.days} days (qa/prune-runs.sh)`);
    r = await prune(cfg.days);
  } finally { unlock(); }
  const s = parseSummary(r.out);
  if (r.code !== 0 || !s) {
    return { did: 'failed', why: `prune-runs.sh exit ${r.code}: ${String(r.err || r.out).trim().split('\n').slice(-2).join(' / ')}` };
  }
  return { did: 'pruned', ...s };
}

/**
 * The runner's side: state.prune is the memo (in state.json, so it survives a restart), status.prune what /api/status
 * shows. → tick(now): one look; it logs each prune and saves the state.
 */
export function pruner({ cfg, state, status, save, guard, lock, unlock, prune, log = () => {} }) {
  return async (now = Date.now()) => {
    if (!state.prune || typeof state.prune !== 'object') state.prune = {};
    const memo = state.prune;
    let r;
    try { r = await nightlyPrune({ now, cfg, memo, guard, lock, unlock, prune, log, persist: save }); }
    catch (e) { log(`prune: ${e.message}`); r = { did: 'error', why: e.message }; }
    if (r.did === 'pruned' || r.did === 'failed') {
      Object.assign(memo, { did: r.did, at: new Date(now).toISOString(), runs: r.runs ?? null, mb: r.mb ?? null, why: r.why || null });
      save();
      log(r.did === 'pruned' ? `prune: deleted ${r.runs} run(s), ${r.mb} MB, older than ${cfg.days} days; each scene's newest kept (${r.kept})` : `prune: failed: ${r.why}`);
    }
    status.prune = { ...memo, waiting: r.did === 'blocked' ? r.why : null };
    return r;
  };
}

/** qa/status.sh's line from /api/status's prune field (undefined: a runner from before the nightly prune) */
export function statusLine(p, { ago = t => t, short = s => s } = {}) {
  if (p === undefined) return '  prune: not reported (a runner from before the nightly prune)';
  p = p || {};
  const last = !p.did ? 'not yet'
    : p.did === 'pruned' ? `pruned ${ago(p.at)} (${p.runs} run(s), ${p.mb} MB)`
    : p.did === 'started' ? `started ${ago(p.at)}, not finished (still deleting, or the runner stopped during it)`
    : `${p.did} ${ago(p.at)}${p.why ? `: ${short(p.why, 80)}` : ''}`;
  return `  prune: ${last}${p.skipped ? `; night ${p.skipped} skipped (busy)` : ''}${p.waiting ? `; waits: ${short(p.waiting, 60)}` : ''}`;
}
