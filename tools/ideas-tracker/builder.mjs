// tools/ideas-tracker/builder.mjs: how a saved request reaches the friend's builder, through hc (herdr-core), and the
// builder's state for the page (docs/ideas-workspace/TRACKER_BRIEF.md, "How his words reach the agent"; the user's
// OK of 28 Dec: the first task goes in `hc run`, as `hc --skill` says, never a wait and a send to a booting agent).
//
// Every hc call is execFile with arguments: never a shell, never --force. The message names the visual and the
// request, never his text: "<id>, request <n>: read it with update.mjs". The calls, <t> the config's terminal:
//   hc get <t> --json                                                   its state
//   hc send <t> "<message>"                                             only when idle or done
//   hc run --bg --no-parent --name <t> --cwd <checkout> claude "<message>"   when there is no such terminal
// Working, blocked or error: nothing is sent; the request waits, and the agent takes the oldest open one itself
// (update.mjs next) whenever it finishes one, so none is lost.
import { execFile } from 'node:child_process';
import * as L from './lib.mjs';

// hc's exit codes (hc --skill, "Status, recovery, and cleanup")
const NOT_FOUND = 3, BLOCKED = 9, FINISHED = 11;
const GET_MS = 5e3, SEND_MS = 90e3, RUN_MS = 60e3;   // a send may wait up to 60 s for a person's half-typed draft
const FRESH_MS = 5e3;

export const message = (id, n) => {
  if (!L.isId(id) || !Number.isInteger(n) || n < 1) throw new Error('message: a visual id and a request number');
  return `${id}, request ${n}: read it with update.mjs`;
};

/** an hc call → { code, out } (code 0 on success; never throws) */
function hcCall(bin, args, timeout) {
  return new Promise(resolve => {
    execFile(bin, args, { timeout, maxBuffer: 1 << 20, windowsHide: true }, (e, out) => {
      if (!e) return resolve({ code: 0, out });
      resolve({ code: typeof e.code === 'number' ? e.code : -1, out: out || '', why: e.killed ? 'timed out' : e.message });
    });
  });
}

/** hc get's answer → one of: working, waiting, asleep, needs, unknown */
export function stateOf({ code, out }) {
  if (code === NOT_FOUND || code === FINISHED) return 'asleep';
  if (code !== 0) return 'unknown';
  let j; try { j = JSON.parse(out); } catch { return 'unknown'; }
  if (j.state === 'finished') return 'asleep';
  const s = j.status?.state;
  if (s === 'idle' || s === 'done') return 'waiting';
  if (s === 'blocked' || s === 'error') return 'needs';
  return 'working';   // working, or a program that has not reported yet: never typed into
}

/**
 * The builder for one data folder. update(id, fn) is the server's one-writer save; list() gives the visuals.
 * kick() sends at most one waiting request (oldest first), one kick at a time; state() is the page's line.
 */
export function createBuilder({ config, update, list, now = () => new Date().toISOString(), log = console.error, freshMs = FRESH_MS }) {
  const bin = config.hc, t = config.terminal, dir = config.checkout;
  const ready = !!(t && dir && bin);
  let cache = null, chain = Promise.resolve();

  async function look() {
    if (!ready) return 'none';
    if (cache && Date.now() - cache.at < freshMs) return cache.state;
    const state = stateOf(await hcCall(bin, ['get', t, '--json'], GET_MS));
    cache = { state, at: Date.now() };
    return state;
  }

  // oldest open request that was never handed to hc
  function waiting() {
    const all = [];
    for (const v of list()) for (const r of v.requests || []) if (r.state === 'open' && !r.sending) all.push({ id: v.id, r });
    all.sort((a, b) => String(a.r.at).localeCompare(String(b.r.at)) || a.r.n - b.r.n);
    return all[0] || null;
  }

  async function once() {
    if (!ready) return 'none';
    const w = waiting();
    if (!w) return 'nothing waits';
    cache = null;
    const state = await look();
    if (state !== 'waiting' && state !== 'asleep') return `waits: the builder is ${state}`;
    const msg = message(w.id, w.r.n);
    // marked before hc is called and saved, so a request is handed over at most once, even if the server stops
    // halfway; a refusal hc reports before typing anything (blocked, no such terminal) frees it again
    const at = now();
    // looked at again, under the write lock: while hc get ran, the user may have closed it (Back to "your look") or the
    // builder taken it (update.mjs); then it is not sent (review #675)
    let still = false;
    await update(w.id, v => { const r = v.requests.find(x => x.n === w.r.n); if (r && r.state === 'open' && !r.sending) { r.sending = at; still = true; } });
    if (!still) return `not sent: ${w.id} ${w.r.n} is no longer open`;
    const args = state === 'waiting' ? ['send', t, msg] : ['run', '--bg', '--no-parent', '--name', t, '--cwd', dir, 'claude', msg];
    const res = await hcCall(bin, args, state === 'waiting' ? SEND_MS : RUN_MS);
    cache = null;
    const retry = res.code === BLOCKED || res.code === NOT_FOUND || res.code === FINISHED;
    await update(w.id, v => {
      const r = v.requests.find(x => x.n === w.r.n); if (!r) return;
      if (res.code === 0) r.sent = now();
      else if (retry) delete r.sending;
      else r.notSent = `hc ${args[0]} answered ${res.code}${res.why ? ` (${String(res.why).slice(0, 200)})` : ''}`;   // not sent again: it may have arrived (hc --skill)
    });
    if (res.code !== 0) log(`ideas-tracker: hc ${args[0]} for ${w.id} request ${w.r.n}: exit ${res.code}`);
    return res.code === 0 ? `${args[0] === 'send' ? 'sent' : 'started'} ${w.id} ${w.r.n}` : `hc ${args[0]} exit ${res.code}`;
  }

  return {
    ready,
    /** one kick after another, never two at once (one start at a time) */
    kick() { const p = chain.then(once, once); chain = p.catch(() => {}); return p.catch(e => { log('ideas-tracker: sending:', e.message); return 'error'; }); },
    async state() { try { return await look(); } catch { return 'unknown'; } },
  };
}
