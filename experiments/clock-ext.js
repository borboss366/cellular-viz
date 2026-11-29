// The flywheel the conductor's clock follows when the user picks an external beat source (beatd;
// docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md task 3: "clock.js gains the source ext"). clock.js swaps it in for its own
// tracker (clock-tracker.js, closed, unchanged; it keeps listening underneath), so every hand fix, the hold and the
// booking work on it exactly as on ours: it has the tracker's calls (beatsAt, timeOf, tap, flip, scaleTempo,
// setOctaveLock, handHold, snapshot, jumps, scheduled, state, confidence, bpm). The source proposes; this decides.
//
// Times are seconds on the clock's raw heard timeline (clock.js converts each message's wall time t); beats are the
// model's own (clock.js adds its hand offset). The target is the source's beat count, times the octave factor (x2 /
// half by hand), plus the hand's phase (a tap, a flip's half beat), so a hand fix stays put while the source steers.
// Authority, as on line (clock.js header). The source's confidence is no gate: beatd's trackers each report their own,
// on scales that have nothing in common (madmom ~0.02-0.3, aubio ~2, BeatNet ~0.9; brief task 3, task 4 measures
// them), so the model follows on the source's state and freshness alone. Its number is only shown (snapshot().sourceConf,
// the conductor row) and logged; the model's own confidence is 1 while it follows, 0 when lost.
//   following  a fresh message (state locked, at most LOST_S old): the tempo locks to it at once; a phase error
//              <= SLEW_MAX (1/4 beat) slews at most SLEW_RATE (3 %) of the tempo; more is a jump on the next bar line,
//              logged as jump { kind: 'acquire', origin: 'source:<id>' }. The first message after a pick or a restart
//              (state acquire) may jump at once.
//   lost       no fresh message for LOST_S (2 s), or the source says it is not locked: free-run at the last tempo,
//              state free-run, confidence 0. The next fresh message slews, or jumps on a bar line.
//   tap        moves the phase (the tapped beat lands whole; the hand's phase absorbs it, so the source keeps it).
//              A tap set (a new tempo) defers to the hand: the source's tempo is ignored until it agrees within
//              DEFER_PCT, or disagrees for DEFER_S while fresh, then 'override' on a bar line.
//   x2 / half  the octave factor (2 or 0.5 of the source's tempo), beats continuous; the octave hold. A release (or a
//              tap set) clears it: setOctaveLock(null) puts the factor back to 1.
//   flip       half a beat at the next bar line (jump { kind: 'flip', origin }); the hand's side from then on.
//   hold       hand-held: tempo and side are the hand's. The source only trims the phase within HOLD_WINDOW (1/8
//              beat), at most HOLD_NET (1/4 beat) since the hold, and its tempo only within HOLD_TEMPO (1 %); it
//              books no jump. Off: back to following (a slew, or a jump on a bar line).
//   restart    the hand's state starts over (factor, side, phase, hold, tap); the next fresh message may jump at once.
//
//   const m = ClockExt.createExtModel({ t, beats, bpm, id, nextBar: b => <the model beat of the next bar line> });
//   m.source({ t, beats, bpm, conf, state, at }, now)   one message (t heard seconds; at = now when it came)
//   m.align(now)      straight onto the source (the pick's own jump, which clock.js logs); false without a message
//   m.tick(now)       once per schedule: the lost check, the slew, a bar-line jump that is due
(function (root) {
  'use strict';
  const SLEW_MAX = 0.25, SLEW_RATE = 0.03, LOST_S = 2;
  const HOLD_WINDOW = 0.125, HOLD_NET = 0.25, HOLD_TEMPO = 0.01;
  const DEFER_PCT = 0.03, DEFER_S = 4, TAP_SAME = 0.003;
  const wrapHalf = x => { let y = x - Math.round(x); if (y <= -0.5) y += 1; return y; };
  const num = x => typeof x === 'number' && Number.isFinite(x);

  function createExtModel(o = {}) {
    const id = o.id || 'ext', origin = 'source:' + id;
    const nextBar = typeof o.nextBar === 'function' ? o.nextBar : b => (Math.floor(b / 4 + 1e-9) + 1) * 4;
    let P = 60 / (o.bpm > 0 ? o.bpm : 120), T0 = num(o.t) ? o.t : 0, B0 = num(o.beats) ? o.beats : 0;
    let factor = 1, hand = 0, pending = 0, slewAt = null, octaveLock = null, lastNow = T0;
    let src = null, state = 'acquire', held = null, defer = null, scheduled = null, lastErr = null;
    const jumps = [], stateLog = [];
    const out = t => B0 + (t - T0) / P;
    const setPeriod = (p, t) => { B0 = out(t); T0 = t; P = p; };
    const setState = (s, t) => { if (s !== state) { state = s; stateLog.push({ t, state: s }); if (stateLog.length > 256) stateLog.shift(); } };
    const fresh = now => !!src && src.state === 'locked' && now - src.at <= LOST_S;
    const srcBeats = t => src.beats + (t - src.t) * src.bpm / 60;
    const target = t => srcBeats(t) * factor + hand;
    const err = t => wrapHalf(target(t) - out(t));
    // the hand's phase so that the source agrees with the clock now (after a tap, x2 / half, a flip: nothing moves)
    const anchor = t => { if (src) hand = wrapHalf(hand + out(t) - target(t)); pending = 0; };
    const logJump = (t, kind, from, jo) => {
      const j = { type: 'jump', at: t, kind, fromBeats: from, toBeats: out(t), origin: jo || origin };
      jumps.push(j);   // never shifted: clock.js counts what it has taken (a few a minute at most)
      return j;
    };
    const jumpNow = (t, kind, d, jo) => { const from = out(t); B0 += d; pending = 0; return logJump(t, kind, from, jo); };

    function steer(now) {
      if (!fresh(now)) { if (defer) defer.since = null; if (state !== 'acquire') setState('free-run', now); return; }
      const want = 60 / (src.bpm * factor);
      if (held) {   // the hand owns tempo and side; small trims only
        if (Math.abs(P / want - 1) <= HOLD_TEMPO) setPeriod(want, now);
        const e = err(now);
        lastErr = e;
        pending = Math.abs(e) <= HOLD_WINDOW ? Math.max(-HOLD_NET - held.net, Math.min(HOLD_NET - held.net, e)) : 0;
        setState('locked', now);
        return;
      }
      if (defer) {   // a tap set: the hand's tempo until the source agrees, or overrides on a bar line
        const off = Math.abs(want / P - 1);
        if (off <= DEFER_PCT) { defer = null; }
        else {
          if (defer.since === null) defer.since = now;   // only while fresh: a lost spell starts the count over
          if (defer.since !== null && now - defer.since > DEFER_S && !scheduled) scheduled = { kind: 'override', atBeat: nextBar(out(now)) };
          lastErr = err(now); setState('locked', now);
          return;
        }
      }
      setPeriod(want, now);
      const e = err(now);
      lastErr = e;
      if (state === 'acquire') { if (Math.abs(e) > 1e-9) jumpNow(now, 'acquire', e); setState('locked', now); return; }
      if (Math.abs(e) <= SLEW_MAX) { pending = e; if (scheduled && scheduled.kind === 'acquire') scheduled = null; }
      else if (!scheduled) scheduled = { kind: 'acquire', atBeat: nextBar(out(now)) };
      setState('locked', now);
    }

    const m = {
      id,
      push() {},   // the audio frames go to our own tracker (clock.js); this model listens to its source only
      source(s, now) {
        if (!s || ![s.t, s.beats, s.bpm, s.conf].every(num) || !(s.bpm > 0)) return false;
        if (num(now)) lastNow = now;
        src = { t: s.t, beats: s.beats, bpm: s.bpm, conf: s.conf, state: s.state, at: num(s.at) ? s.at : now };
        steer(now);
        return true;
      },
      align(now) {
        if (num(now)) lastNow = now;
        if (!fresh(now)) return false;
        setPeriod(60 / (src.bpm * factor), now);
        B0 += err(now); pending = 0; lastErr = 0;
        setState('locked', now);
        return true;
      },
      tick(now) {
        lastNow = now;
        if (state !== 'acquire' && !fresh(now)) { setState('free-run', now); pending = 0; if (defer) defer.since = null; }
        if (slewAt === null) slewAt = now;
        const dt = Math.max(0, now - slewAt); slewAt = now;
        if (pending) {
          const lim = SLEW_RATE * dt / P, step = Math.max(-lim, Math.min(lim, pending));
          B0 += step; pending -= step;
          if (held) held.net += step;
          if (Math.abs(pending) < 1e-9) pending = 0;
        }
        if (scheduled && out(now) >= scheduled.atBeat) {
          const s = scheduled; scheduled = null;
          if (s.kind === 'flip') { const j = jumpNow(now, 'flip', 0.5, s.origin); hand = wrapHalf(hand + 0.5); if (held) held.net = 0; return j; }
          if (s.kind === 'override') { defer = null; if (fresh(now)) { setPeriod(60 / (src.bpm * factor), now); return jumpNow(now, 'override', err(now)); } return null; }
          if (s.kind === 'acquire' && fresh(now) && !held) return jumpNow(now, 'acquire', err(now));
        }
        return null;
      },
      beatsAt: t => out(t),
      timeOf: b => T0 + (b - B0) * P,
      tap({ t, bpm }) {
        if (!num(t)) return;
        if (bpm > 0 && Math.abs(bpm * P / 60 - 1) > TAP_SAME) { setPeriod(60 / bpm, t); defer = { since: null, bpm }; }
        const b = out(t);
        B0 += Math.round(b) - b;   // the tapped beat lands whole
        anchor(t);
      },
      flip(t, o2 = null) {
        if (held && scheduled && scheduled.kind !== 'flip') scheduled = null;   // held: the hand wins
        if (scheduled && scheduled.kind === 'flip') return null;
        scheduled = { kind: 'flip', delta: 0.5, atBeat: nextBar(out(t)), origin: o2 };
        return { ...scheduled };
      },
      scaleTempo(f, t) {
        if (!(f > 0)) return;
        factor *= f; setPeriod(P / f, t); octaveLock = 60 / P; defer = null;
        anchor(t);
      },
      setOctaveLock(b, t) {
        octaveLock = b || null;
        if (!octaveLock && factor !== 1) { factor = 1; anchor(num(t) ? t : lastNow); }
      },
      handHold(on, t) {
        if (on) { held = { at: t, net: 0 }; defer = null; if (scheduled && scheduled.kind !== 'flip') scheduled = null; pending = 0; }
        else held = null;
        return true;
      },
      restart(t) {
        factor = 1; hand = 0; pending = 0; held = null; defer = null; scheduled = null; octaveLock = null; lastErr = null;
        setState('acquire', t);
      },
      get scheduled() { return scheduled ? { ...scheduled } : null; },
      get held() { return !!held; },
      get hasModel() { return true; },
      get jumps() { return jumps; },
      get stateLog() { return stateLog; },
      get state() { return state; },
      get confidence() { return fresh(lastNow) ? 1 : 0; },
      get bpm() { return 60 / P; },
      get octaveLock() { return octaveLock; },
      get tapped() { return !!defer; },
      get factor() { return factor; },
      get handPhase() { return hand; },
      snapshot() {
        return { state, confidence: +m.confidence.toFixed(3), octaveLock: octaveLock ? +octaveLock.toFixed(2) : null, bpm: +(60 / P).toFixed(2),
          tapped: !!defer, lastJump: jumps[jumps.length - 1] || null, held: held ? { on: true, suspect: false, recentres: 0 } : null,
          source: id, factor, handPhase: +hand.toFixed(4), lastErrMs: lastErr === null ? null : +(lastErr * P * 1000).toFixed(1),
          sourceAgeMs: src ? Math.round((lastNow - src.at) * 1000) : null, sourceConf: src ? src.conf : null };
      },
    };
    return m;
  }

  const api = { createExtModel, SLEW_MAX, SLEW_RATE, LOST_S, HOLD_WINDOW, HOLD_NET, HOLD_TEMPO, DEFER_PCT, DEFER_S };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ClockExt = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
