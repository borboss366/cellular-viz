// The runner prunes its own run folders every night (the user, 25 Dec, after the box's disk filled twice: the run
// folders QA_HOME/qa/<scene>/runs had reached 9 GB). "Older than 3 days, every night, keeping each scene's newest run."
// And a size cap (the user, 28 Dec, #692, after 18 GB of runs filled the disk again): when the runs left are still over
// RUNNER_PRUNE_CAP_MB (default 8000 MB) in all, the oldest go next until they fit; each scene's newest run is never
// deleted, even when that leaves the total over the cap (then the log says so, with the numbers).
//
// The deleting is qa/prune-runs.sh's (--days 3 --cap-mb <cap>), with its own safety checks (only <QA_HOME>/qa/<scene>/runs/<run>,
// never a link, never under qa-audio; tested in cv-runner.test.mjs). This file only decides when it runs:
//   - once a UTC night, in the quiet hours RUNNER_PRUNE_HOUR (default 3) up to RUNNER_PRUNE_UNTIL (default 7) UTC;
//   - only when the runner is idle: the same guard as the self-update (self-update.mjs guardFor: nothing queued,
//     running or waiting at the GPU gate, no test-pr run, no GPU lock), and it holds the GPU lock itself while it
//     deletes, so no build or qa/gpu-lock.sh job starts writing a run meanwhile. (A run being written is also today's
//     and its scene's newest, which prune-runs.sh never takes.)
//   - blocked: tried again at the next idle tick inside the window; a night blocked throughout is logged once, after
//     its window ("prune: skipped tonight (<day>), busy until 07:00 UTC (<the last reason>)"), and the next night prunes.
//   - the night is marked done and saved BEFORE the delete starts: a restart or crash in the middle never prunes a
//     second time that night (the next night takes what is left). Besides state.json, the night is marked in the
//     mtime of a marker file made at start (RUNNER_STATE/prune-night): changing an mtime needs no free block, so on a
//     full disk, where state.json cannot be saved (ENOSPC), the marker still holds the night and the prune runs to
//     free the space; a restarted runner reads the marker and does not prune again. Only when neither the save nor the
//     marker can be written does it not prune (nothing would stop a second one). On such a disk the GPU lock file
//     cannot be written either: lockOrFull() then prunes without it (the guard saw the runner idle and no lock held),
//     and the runner gives prune-runs.sh TMPDIR=/dev/shm for its temp list. The
//     delete is the runner's child (the run is not quiet): its stop() ends it and waits for it to exit before it gives
//     the GPU lock back (stop-child.mjs), and a delete ended that way is not written down as a failure.
//   - done or failed: not again until the next night (a failure is logged, never looped).
// It lives in the runner's loop, not in a systemd timer, because only the runner knows its queue, its running build and
// the job at its GPU gate; a timer would see the locks only. And it reaches the box with the self-update, no unit to
// install.
//   RUNNER_PRUNE=1   on. Off by default since 29 Dec (the user: "Let's not delete anything now. if it starts growing,
//                    then we can reintroduce"), after the box's disk was grown to the whole NVMe.
//   RUNNER_PRUNE_CAP_MB=<n>   the cap on all run folders together, 100 to 1000000 MB (default 8000: the head's pick, 28 Dec)
import fs from 'node:fs';

export const PRUNE_DAYS = 3;   // the user's word, 25 Dec; not a setting
export const PRUNE_CAP_MB = 8000;   // the run folders held 18 GB when the 98 GB disk filled (28 Dec); the audio is not ours

// digits only: '100GB' or '100_000' falls back to the default, never to 100
const int = (v, d, lo, hi) => { if (!/^\s*\d+\s*$/.test(String(v ?? ''))) return d; const n = Number(v); return n >= lo && n <= hi ? n : d; };
export function pruneConfig(env = {}) {
  const hour = int(env.RUNNER_PRUNE_HOUR, 3, 0, 23);
  return { enabled: env.RUNNER_PRUNE === '1', hour, until: int(env.RUNNER_PRUNE_UNTIL, Math.min(24, hour + 4), hour + 1, 24), days: PRUNE_DAYS, capMb: int(env.RUNNER_PRUNE_CAP_MB, PRUNE_CAP_MB, 100, 1000000) };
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

/**
 * prune-runs.sh's summary line → {runs, mb, kept}, or null (a listing without --delete is not a prune). With --cap-mb
 * (the runner's since #692) also: ageRuns/ageMb (older than the days), capRuns/capDeletedMb (taken for the cap), cap (the limit), leftMb
 * (all run folders after it), over (true: still over the cap, only the scenes' newest runs left).
 */
export function parseSummary(out) {
  const t = String(out || '');
  const c = t.match(/prune-runs: (\d+) run\(s\) \((\d+) MB\) deleted: (\d+) older than \d+ days \((\d+) MB\), (\d+) over the cap of (\d+) MB \((\d+) MB\); (\d+) MB left(, over the cap)?; each scene's newest run kept \((\d+)\)/);
  if (c) return { runs: +c[1], mb: +c[2], kept: +c[10], ageRuns: +c[3], ageMb: +c[4], capRuns: +c[5], cap: +c[6], capDeletedMb: +c[7], leftMb: +c[8], over: !!c[9] };
  const m = t.match(/prune-runs: (\d+) run\(s\) older than \d+ days \((\d+) MB\) deleted; each scene's newest run kept \((\d+)\)/);
  return m ? { runs: +m[1], mb: +m[2], kept: +m[3] } : null;
}

/** the runner's log line(s) for a prune → [line, ...]: the counts by reason, and a second line when still over the cap */
export function pruneLog(r, cfg) {
  if (r.capRuns === undefined) return [`prune: deleted ${r.runs} run(s), ${r.mb} MB, older than ${cfg.days} days; each scene's newest kept (${r.kept})`];
  const lines = [`prune: deleted ${r.runs} run(s), ${r.mb} MB: ${r.ageRuns} older than ${cfg.days} days (${r.ageMb} MB), ${r.capRuns} oldest for the cap of ${r.cap} MB (${r.capDeletedMb} MB); ${r.leftMb} MB left; each scene's newest kept (${r.kept})`];
  if (r.over) lines.push(`prune: still over the cap: ${r.leftMb} MB left, the cap is ${r.cap} MB; only each scene's newest run (${r.kept}) is left, and those are never deleted`);
  return lines;
}

/**
 * The night in a file's mtime (see the header): made once with mtime 0 while there is room; touch() sets it to now,
 * which needs no free block. → {day() → 'YYYY-MM-DD' | null, touch(now) → true when it held}. No file: never holds.
 */
export function nightMarker(file) {
  if (!file) return { day: () => null, touch: () => false };
  try {
    fs.closeSync(fs.openSync(file, 'wx'));
    try { fs.utimesSync(file, 0, 0); } catch { fs.rmSync(file, { force: true }); }   // never a new file that says "tonight"
  } catch {}   // there already, or no room: day() and touch() say so
  return {
    day: () => { try { const t = fs.statSync(file).mtimeMs; return t > 0 ? dayOf(t) : null; } catch { return null; } },
    touch: now => { try { const d = new Date(now); fs.utimesSync(file, d, d); return true; } catch { return false; } },
  };
}

/** the prune's GPU lock: tryLock(), except on a full disk (ENOSPC: gpu.mjs made the lock file and could not write its
 *  pid in it), where it prunes without the lock rather than not free the space; the empty lock file is taken away */
export function lockOrFull(tryLock, { lockFile, log = () => {} }) {
  return () => {
    try { return tryLock(); } catch (e) {
      if (e.code !== 'ENOSPC') throw e;
      try { if (fs.readFileSync(lockFile, 'utf8').trim() === '') fs.rmSync(lockFile, { force: true }); } catch {}
      log('prune: the disk is full and the GPU lock cannot be written; pruning without it to free space (the runner is idle, no lock was held)');
      return true;
    }
  };
}

/**
 * One look, and the prune when it is due and allowed. Every outside effect is passed in, as in self-update.mjs:
 *   guard() → null or a reason; lock() → true when the GPU lock was taken; unlock()
 *   prune(days, capMb) → {code, out, err}: qa/prune-runs.sh --qa-home <QA_HOME> --days <days> --cap-mb <capMb> --delete
 *   memo: the night's record, kept by the caller across restarts (state.json): {day, blocked?: {day, why}, did, ...}
 *   persist(): saves the memo; called before the delete starts, and whenever the memo changes. If it throws (a full
 *     disk: ENOSPC, the very thing this prunes for), the memo is put back as it was and the error goes to the caller,
 *     except at the start of a delete when the marker held the night: then it prunes, to free the space.
 *   marker: nightMarker(); the night is done when state.json or the marker says so
 *   stopping() → true when the runner is stopping: a delete it ended is not a result (the memo stays 'started')
 * → {did: 'off'|'not-due'|'blocked'|'pruned'|'failed'|'stopped', why?, runs?, mb?, kept?, ...parseSummary's cap fields}
 */
export async function nightlyPrune({ now = Date.now(), cfg, memo, guard, lock, unlock, prune, persist = () => {}, stopping = () => false, marker = nightMarker(null), log = () => {} }) {
  if (!cfg.enabled) return { did: 'off', why: 'off unless RUNNER_PRUNE=1' };
  const change = mutate => {   // mutate the memo, save it, or put it back and throw
    const was = JSON.parse(JSON.stringify(memo));
    mutate(memo);
    try { persist(); } catch (e) {
      for (const k of Object.keys(memo)) delete memo[k];
      Object.assign(memo, was);
      throw e;
    }
  };
  const b = memo.blocked;
  if (b && b.day !== memo.day && windowOver(b.day, now, cfg.until)) {
    change(m => { m.skipped = b.day; delete m.blocked; });
    log(`prune: skipped tonight (${b.day}), busy until ${pad(cfg.until)} UTC (${b.why})`);
  }
  const marked = marker.day(), last = marked && !(memo.day >= marked) ? { day: marked } : memo;
  let why = notDue({ now, last, hour: cfg.hour, until: cfg.until });
  if (why) return { did: 'not-due', why };
  const blocked = reason => {
    const day = dayOf(now);
    if (!memo.blocked || memo.blocked.day !== day || memo.blocked.why !== reason) change(m => { m.blocked = { day, why: reason }; });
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
    const start = m => {
      Object.assign(m, { day: dayOf(now), did: 'started', at: new Date(now).toISOString(), runs: null, mb: null, leftMb: null, over: null, why: null });
      delete m.blocked; delete m.skipped;   // a skipped night stays in the log; the status shows the newest news
    };
    const held = marker.touch(now);
    try { change(start); } catch (e) {
      if (!held) throw e;   // neither state.json nor the marker holds the night: no prune, nothing would stop a second
      start(memo);          // in memory: this process does not prune again tonight; the marker says so after a restart
      log(`prune: could not save the state (${e.code || e.message}); the marker holds tonight, pruning to free space`);
    }
    log(`prune: the runner is idle; deleting run folders older than ${cfg.days} days, then the oldest while all of them are over ${cfg.capMb} MB (qa/prune-runs.sh)`);
    r = await prune(cfg.days, cfg.capMb);
  } finally { unlock(); }
  if (stopping()) return { did: 'stopped', why: 'the runner stopped during the delete; the next night takes what is left' };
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
export function pruner({ cfg, state, status, save, guard, lock, unlock, prune, stopping = () => false, markerFile = null, log = () => {} }) {
  const marker = nightMarker(markerFile);
  // off: the status says so from the start, not only after the first tick (a build can run long before it)
  if (!cfg.enabled) status.prune = { ...(state.prune && typeof state.prune === 'object' ? state.prune : {}), waiting: null, off: true };
  return async (now = Date.now()) => {
    if (!state.prune || typeof state.prune !== 'object') state.prune = {};
    const memo = state.prune;
    let r;
    // every saved change shows in /api/status at once: 'started' with deleting set while the delete runs (not saved:
    // a runner that starts from a 'started' state.json was stopped during it)
    const persist = () => { save(); status.prune = { ...memo, waiting: null, deleting: memo.did === 'started' }; };
    try { r = await nightlyPrune({ now, cfg, memo, guard, lock, unlock, prune, log, stopping, persist, marker }); }
    catch (e) { log(`prune: ${e.message}`); r = { did: 'error', why: e.message }; }
    if (r.did === 'pruned' || r.did === 'failed') {
      Object.assign(memo, { did: r.did, at: new Date(now).toISOString(), runs: r.runs ?? null, mb: r.mb ?? null, leftMb: r.leftMb ?? null, over: r.over ?? null, why: r.why || null });
      try { save(); } catch (e) { log(`prune: could not save the result: ${e.message}`); }   // the night was saved before the delete
      for (const l of r.did === 'pruned' ? pruneLog(r, cfg) : [`prune: failed: ${r.why}`]) log(l);
    }
    if (r.did === 'stopped') log(`prune: ${r.why}`);   // state.json keeps 'started': the night is done, the delete was not
    status.prune = { ...memo, waiting: r.did === 'blocked' ? r.why : null, ...(r.did === 'off' ? { off: true } : {}) };   // off: qa/status.sh says so
    return r;
  };
}

/** qa/status.sh's line from /api/status's prune field (undefined: a runner from before the nightly prune) */
export function statusLine(p, { ago = t => t, short = s => s } = {}) {
  if (p === undefined) return '  prune: not reported (a runner from before the nightly prune)';
  p = p || {};
  const last = !p.did ? 'not yet'
    : p.did === 'pruned' ? `pruned ${ago(p.at)} (${p.runs} run(s), ${p.mb} MB${p.leftMb != null ? `; ${p.leftMb} MB left${p.over ? ', over the cap' : ''}` : ''})`
    : p.did === 'started' ? (p.deleting ? `started ${ago(p.at)}, still deleting` : `started ${ago(p.at)}, not finished (the runner stopped during it)`)
    : `${p.did} ${ago(p.at)}${p.why ? `: ${short(p.why, 80)}` : ''}`;
  if (p.off) return `  prune: off (RUNNER_PRUNE=1 turns it on)${p.did ? `; the last: ${last}` : ''}`;
  return `  prune: ${last}${p.skipped ? `; night ${p.skipped} skipped (busy)` : ''}${p.waiting ? `; waits: ${short(p.waiting, 60)}` : ''}`;
}
