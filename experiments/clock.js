// The shared clock (docs/CELLULAR_VIZ_BRIEF_CLOCK.md task 1; names from #95 comment 6519125441).
// One object replaces each page's copied `metronome`. PR 1 holds the core: the metronome source (the code that
// 11, 13 and 19 copied, moved here unchanged), read() with phase/bar/beatInBar, hand commands (fix) logged as
// jumps, and the visual offset. PR 2 adds the file: source (below). PR 3b adds the line source (below).
//
// ?clock=line (#173; docs/CELLULAR_VIZ_BRIEF_TRACKER.md D2; #95 comment 6560018120): the live tracker
// (clock-tracker.js, loaded next to this file when the page hasn't) listens to the line input in an AudioWorklet and
// steers the beats; the clock still owns them. Its input is audio-in's line/mic stream when the page has one
// (?audio=line, attached by audio-in), else after 1.5 s its own input: ?in=<label substring> picks that input by
// label with no chooser (Clock.pickInput; no match: the default input and a warning). beats = the tracker's output + an offset
// the hand fixes own. The drum lanes are the page's patterns laid on the tracked sixteenths (silent unless
// settings.click, the ear check), as on file:. Nothing is booked before the first lock. clock.trackerState (and
// __qa.tracker through audio-in) = { state: acquire|locked|free-run, confidence, octaveLock, bpm, tapped, lastJump,
// status, error, states, device }.
// Who moves the beats on line, by authority (#95):
//   tracker  acquiring (confidence < 0.4): may jump, logged jump { kind: 'acquire', origin: 'tracker' }
//            tracking: phase corrections as a rate change ≤ 3 % (no jump, no rebook); tempo follows
//            after a free-run: |error| ≤ ¼ beat slews, more jumps on the next bar line ('acquire')
//            after a tap: defers; disagreeing > 3 % / ¼ beat for > 4 s at confidence ≥ 0.7 → 'override' at a bar line
//   tap      1-3 taps move the phase only; from 4 taps (up to the last 8) the tempo is a least-squares line through
//            the tap times, its phase at the last tap, and the octave hold is cleared (D4, the user 10 Nov 20:27). Only
//            a missed or a doubled tap (an interval > 25 % from the median) changes nothing and returns a rejected fix
//            { kind: 'tap', rejected: 'uneven', tapError: 'missed' | 'double', spreadPct }. The tracker only nudges the
//            tapped grid from then on (R5)
//   x2/half  scales the tempo and sets the octave hold. The hold is set by hand and cleared by hand: a second press
//            of the held key releases it (back to the estimate's octave at the next bar line, jump { kind: 'octave',
//            origin }), or 4+ even taps. The estimator never clears it, except the tracker's own releases: #214 fix
//            (c) (the estimate >= 0.75 octave away for 2 s; a hold slower than the estimate also needs the onsets to
//            disagree), never in the first HOLD_PROTECT_BARS (16) bars after the press, and a real tempo change
//            (> 20 % off the held octave for > 4 s)
//   nudge    shifts the clock against the tracker (an offset); the PLL carries on underneath, so the shift stays
//   setOne / reset  relabel only; the tracker never touches bar position
//   held     hand-held mode (docs/CELLULAR_VIZ_BRIEF_HOLD.md, the user 15 Nov): fix('hold') toggles it, and an accepted
//            tap, flip, nudge or setOne enters it (or re-anchors it) while auto-hold is on (the run-time setting fix('autoHold'); off, the default, = fixes as before, hold by Shift+L only; while held they re-anchor it either way, #244). The hand owns tempo and side: the tracker only
//            trims the phase from onsets within 1/8 beat (net at most 1/4 beat since the hold, the 3 % rate limit) and
//            follows the F3 long fit within 1 % of the held tempo. It books no jump (acquire, rescan, secondlook,
//            relative, octave, side, dissent, override) and no other writer touches the period; in a breakdown the held
//            model free-runs and nothing re-acquires. x2 / half scale the held model and stay held; a new tap, flip,
//            nudge or setOne re-anchors it; hold again or restart leaves it. trackerState.held.suspect (holdSuspect) is
//            a hint only: the free estimate disagrees > 3 % in tempo or > 1/4 beat in phase for > 8 beats
// Every jump (tracker or hand) cancels and rebooks the clicks and future hits (#95 MUST 2); slews don't need to.
// The picked beat source (docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md task 3): on line the clock can follow one of
// beatd's sources instead of our tracker. clock.sourceMessage(msg) takes every { type: 'source', v: 1, id, t, beats,
// bpm, confidence, state } (the conductor hands them over; t wall ms, put on the heard timeline as the shared receiver
// does); clock.useSource(id, { origin }) switches (origin as fix(): the user's pick, 'fix:key' | 'fix:controller' |
// 'qa'; the conductor calls it when the pick lands on a bar line). id 'ours' is our tracker again. The external
// source is a model with the tracker's calls (clock-ext.js, loaded next to this file; ClockExt), swapped in as
// line.tracker, so the authority table above holds for it as written (clock-ext.js has its numbers: the tempo locks,
// a phase error <= 1/4 beat slews at <= 3 %, more is a jump on the next bar line { kind: 'acquire', origin:
// 'source:<id>' }; lost after 2 s without a fresh message: free-run, confidence 0; fresh means state locked, the
// source's own confidence is no gate, only shown and logged, and the clock's confidence is 1 while it follows) and
// every hand fix and the hold work on top of it. Our tracker keeps listening underneath (line.ours gets every
// frame), so going back is seamless.
// A switch keeps the whole beat count (the bar does not move), leaves hand-held mode and the octave hold, drops a
// booked flip or release, and lands as one jump { kind: 'source', origin, source: id, prev } (rebooked).
// clock.beatSource: the id the clock follows ('ours' on line, null elsewhere); trackerState.source the same.
//
// ?clock=file:<url> (#95 "file grid", authority locked): plays the track and reads its beat grid, the sidecar
// <url>.beatgrid.json (or ?grid=<url>): v2 { version: 2, beats: [{ ms, pos, conf }] } or v1 { bpm, firstBeatMs,
// beats: [ms] }. The warp W(beat) → ms is a monotone cubic through (k, t_k): beats = W⁻¹(track time), exact at every
// grid beat with no lag; bpm = 60000 / W′ (settings.bpm follows it); bar and beatInBar come from the per-beat pos.
// The drum lanes are the page's kick/snare/hat patterns laid on the grid's sixteenths (silent unless settings.click,
// the ear check), so pages respond as on the metronome. Hand fixes on a file grid: nudge (shifts the grid against
// the audio) and setOne (relabels pos from this beat on); tap, x2, half and reset belong to the grid editor and do
// nothing here. .seek(sec) jumps with the audio (a 'seek' jump). .file has { status: idle|loading|playing|error,
// error, url, gridUrl, durationMs }. After the track ends the beats run on at the last period, without hits.
//
//   const metronome = Clock.create({ source: qs.get('clock') || 'metronome', settings });
//   // settings is the page's live object: bpm, bpb, muted and the kick/snare/hat patterns ('x' = hit);
//   // optional swing (0..1 of a 16th, odd 16ths late) and human (± ms of jitter per hit)
//   metronome.start() .stop() .setMuted(m) .latency() .playing .ctx .hits
//   metronome.read()             → { beats, bars, phase, bar, beatInBar, bpm, confidence, kick, snare, hat, level, bands }
//   metronome.read({ raw: true }) → the same, without the visual offset (for analysis and tests)
//   metronome.read(lead)         → 11's form: lead seconds ahead of the heard clock
//   metronome.events             → drum hits only: [{ type: 'hit', lane, time, vel, step }] (the last second)
//   metronome.hitLog             → every hit booked since start(), capped at 4096, never pruned (batch A, #95 6533515449)
//   metronome.hitsDue(lanes)     → hits whose time ≤ now() not handed out yet; each hit is handed out once per clock
//   metronome.jumps              → hand commands: [{ type: 'jump', at, kind, fromBeats, toBeats }]
//   metronome.fix(kind, arg, { origin }) → kind: 'tap' | 'nudge' (arg ms, + = clock ahead) | 'x2' | 'half' | 'setOne' | 'reset'
//                                  | 'flip' (line only: half a beat at the next bar line, the tracker on the other side
//                                  of the beat; logged as jump { kind: 'flip', origin } when it lands, then rebooked)
//                                  | 'restart' (line only: a fresh tracker, as at start; the octave hold, a tap tempo,
//                                  the side and the tempo start over; the input and onTrackerFrame listeners stay;
//                                  returns { type: 'restart', at, origin }, not a jump)
//                                  | 'hold' (line only: hand-held mode on / off; returns { type: 'fix', kind: 'hold', on,
//                                  at, origin }, not a jump; with auto-hold on, tap / flip / nudge / setOne also enter it)
//                                  | 'autoHold' (a setting, any source: arg true / false, none toggles; a change returns
//                                  and logs in settingLog { type: 'setting', kind: 'autoHold', on, at, origin }; the
//                                  clock's autoHold and trackerState.autoHold read it)
//                                  acts only for origin 'fix:controller' | 'fix:key' | 'qa' (beat authority, #95 31 Oct);
//                                  any other origin is a no-op logged in fixRejected (__qa.fixRejected)
//   metronome.nextBeatAt() / .nextBarAt() → read-only: the clock time (now() timeline) of the next beat / bar line
//   Hand-fix keys (Shift only; without Shift nothing touches the clock): Shift+A tap, Shift+H ÷2, Shift+D ×2,
//   Shift+1 set the 1, Shift+, / Shift+. nudge −10 / +10 ms, Shift+0 reset, Shift+F flip (line), Shift+R restart (line), Shift+L hold (line). The same commands come from the
//   controller's Shift buttons as origin 'fix:controller' (#85 layout).
//   metronome.setVisualOffset(ms) / .visualOffsetMs   → −100 … +500 ms, + = visuals earlier (#95 6498683963; +500 for the
//                                  Chrome → OBS → NDI → Resolume → projector route, Saturday fix list 19 Nov; that
//                                  route was removed 13 Dec, the range stays). The booking
//                                  look-ahead grows by a positive offset (bookAhead()), so hits still reach the visuals on
//                                  time at a large offset (before, hits past currentTime + look-ahead came late)
//   metronome.now()              → the clock's time on the audio clock that the visuals show now (heard + offset)
//   Clock.qaEvents(metronome)    → events and jumps merged, sorted by time (for __qa.events)
//   metronome.lateStats          → { late, lateMaxMs, maxGapMs, lookAheadMs } (#95: heavy 4K frames; __qa.clockLate)
//   metronome.onTrackerFrame(fn) → line only: fn(frame) for every analysis frame the tracker gets (a read-only tee, #188 R3:
//                                  the conductor page's shadow tracker); returns an unsubscribe function, null off line
//
// ?clock=shared (the apartment MVP, Task 1; the user 14 Nov 14:55): one clock for every scene. The conductor page
// (clock-conductor.html) publishes its OUTPUT clock with Clock.publish(clock) on the BroadcastChannel
// 'cellular-viz-clock', at most 20 Hz: { type: 'clock', v: 1, t, beats, bpm, phase, bar, beatInBar, bpb, confidence,
// state, offsetMs }, t in page-independent ms (performance.timeOrigin + performance.now()) at which the conductor's
// listener hears beat `beats` (the raw read, no visual offset); every jump and hand fix also goes out as
// { type: 'jump', v: 1, t, kind, origin, fromBeats, toBeats }. A scene on ?clock=shared has no audio input for the
// clock (audio-in can still listen to the cable for its band envelopes, ?audio=line): the receiver here steers a
// flywheel (beats = B0 + (t − T0) × bpm / 60 on this page's audio clock) from those messages. Authority: the
// conductor's output is authoritative. The tempo locks to the message at once; a phase error ≤ ¼ beat slews (at most
// SHARED_SLEW of the tempo), more is a jump (jump { kind: 'shared', origin: 'shared' }, rebooked like a file seek); a
// jump event lands as a jump of its own kind at the publisher's time (a flip lands on the same bar line). Bar and
// beat-in-bar follow the publisher's. No message for SHARED_LOST_MS (2 s): free-run at the last tempo, the badge
// says "shared clock lost"; the next message re-locks silently (a slew, unless the publisher jumped meanwhile).
// The visual offset (Saturday fix list, 19 Nov): a scene takes the publisher's offsetMs from every clock message, so the
// conductor's Calibrate slider moves every scene (+ = visuals earlier, the conductor's meaning); ?offset=<ms> on the
// scene's URL (or opts.offset) fixes the scene's own offset and the messages' offsetMs is then ignored. No offsetMs, or
// 0: the scene's offset stays 0, as before.
// The knobs (the fix list, 19 Nov 22:00): the conductor's controller pot row 1 (LCXL3 CC 13-20) as 8 values 0..1.
// Clock.publish's setKnobs(values) sends { type: 'knobs', v: 1, t, knobs: [8 x (0..1 | null)] } on change, at most
// 20 Hz (the last change always goes out), and once any knob is known every clock message carries the same
// `knobs: [...]`, so a scene opened later has them with its first clock message. Older receivers ignore both (an
// unknown type; an extra field). A scene reads clock.knobs (a copy: 8 entries, null until known) or clock.knob(n),
// n 1-8 (null until known; null for n out of range). Only ?clock=shared receives them (other sources: all null); they
// arrive before Play too, and they never touch the clock.
// The beat knob (the user, 20 Nov 15:34: "all the scenes react not very noticeably to the beat"): each scene reads
// ?beatKnob=N (set.json's defaults: 1; slot B adds 4, slot.js) and calls clock.beatGain(params.beatKnob) every frame,
// then multiplies the gain only into its kick/snare/hat terms, each with its own cap. Clock.beatGain(k): k null (the
// knob not moved yet) -> 1, exactly as before; k <= BEAT_DEAD_ZONE -> 0 (the knob fully down = beat off); else
// 3^(2k-1) clamped to [0, BEAT_GAIN_MAX] (centre 0.5 = 1, full = 3). clock.beatGain(n) = Clock.beatGain(clock.knob(n)),
// so a scene on any other clock source, or with no beat knob, always gets 1.
// The beat relay (docs/CELLULAR_VIZ_BRIEF_BEAT_SERVER.md task 2): on a page that wants it (?relay=1, or served by
// conduct-serve, whose cookie is cvrelay=1; ?relay=0 turns it off) the shared source and Clock.publish load
// relay-lib.js and shared-link.js next to this file and use SharedLink: the same channel plus the relay socket
// (/relay?v=1), each message once, so a page the channel does not reach gets the same clock (built for OBS Browser Sources, a route removed 13 Dec). Same messages,
// same authority, same 2 s rule; the time base stays wall time. clock.sharedState.link: the link's state (null without).
// Hand fixes do nothing on a scene (the conductor owns them). The page shows a small "shared" badge (opts.badge false:
// none). clock.sharedState = { state: waiting|locked|free-run, msgs, jumpsIn, lastErrMs, lost, skipped, offsetMs, offsetFrom: url|publisher }.
//   Clock.publish(clock, { timers, post, epochNow }) → { tick(), panic(mode), setKnobs(values), stop(), sent }: the conductor side;
//   panic(mode) sends { type: 'panic', v: 1, t, mode: blackout|calm|clear } on the same channel (panic.js in every scene)
//   slot(slot, dir) sends { type: 'slot', v: 1, t, slot: 'A'|'B', dir: -1|1 } for the slot windows (slot.html); scenes ignore it
//   button(slot, n, down) sends { type: 'button', v: 1, t, slot, n: 1-4, down } (controls, stage 2): a receiver hands it to clock.onButton
//   step(slot, control, steps, delta) sends { type: 'step', v: 1, t, slot, control: 'knob1'-'knob12', steps, delta } (controls, stage 3:
//     a relative knob turned; delta = steps over the conductor's knob turn): a receiver hands it to clock.onStep
//   setFaders(values) sends { type: 'faders', v: 1, t, faders: [8 x (0..1 | null)] } like setKnobs (20 Hz, and riding on every
//     clock message once one is known); a scene reads clock.faders or clock.fader(n), n 1-8 (controls, stage 3: the
//     device reports a fader only when it moves, so the conductor remembers them and a scene takes them at its start)
//
// Booking under long frames (#95, 31 Oct): read() and hitsDue() call schedule() first, at most once per frame, so a
// frame longer than the 25 ms timer can't push the booking past its look-ahead; the look-ahead is
// clamp(2 × p95 of the last 120 frame gaps, 0.1, 0.25) s (0.25 until 10 frames are seen). A step booked after its own
// time counts in lateStats.late (should stay 0). Clocks made with timers:false (the caller drives schedule(), as the
// node parity tests do) keep today's fixed 0.1 s and don't pump unless created with pump:true.
//
// Times are on the AudioContext clock (ctx.currentTime), as today's hits are. read() reports the clock at the
// moment the listener hears it (currentTime − latency()), moved earlier in the music by visualOffsetMs: a positive
// offset makes visuals fire earlier, to cover projector lag. At offset 0, read() is exactly today's metronome.
// Include with <script src="clock.js"></script> next to panic.js; node's tests load it with require.
(function (root) {
  'use strict';

  const TAU = { kick: 0.150, snare: 0.120, hat: 0.040 };
  const LANES = ['kick', 'snare', 'hat'];
  const BANDS = ['sub', 'kick', 'low', 'lowMid', 'mid', 'upperMid', 'presence', 'air'];
  const OFFSET_MIN = -100, OFFSET_MAX = 500, JUMPS_KEPT = 256, HITLOG_KEPT = 4096;
  const AHEAD_MIN = 0.1, AHEAD_MAX = 0.25, GAPS_KEPT = 120, GAPS_MIN = 10, PUMP_MIN_MS = 4;
  const FIX_ORIGINS = ['fix:controller', 'fix:key', 'qa'], QUANTUM = 0.003, NO_DOUBLE = 0.020, TAP_GAP = 2, TAPS_KEPT = 5;
  // D4 on line (the user 10 Nov 20:27): 4 to 8 taps set the tempo by a line fit and clear the hold; only an interval
  // more than TAP_OFF_MAX from the median (a missed or doubled tap) rejects the set
  const TAPS_EVEN = 4, TAPS_LINE_KEPT = 8, TAP_OFF_MAX = 0.25, TAP_LAG_MAX = 0.25;
  // Shift + key (KeyboardEvent.code) → hand fix; clear of the pages' own keys (z x c v t b [ ] `)
  const FIX_KEYS = { KeyA: ['tap'], KeyH: ['half'], KeyD: ['x2'], Digit1: ['setOne'], Comma: ['nudge', -10], Period: ['nudge', 10], Digit0: ['reset'], KeyF: ['flip'], KeyR: ['restart'], KeyL: ['hold'] };
  // the hand fixes that confirm the beat and so enter hand-held mode on line (docs/CELLULAR_VIZ_BRIEF_HOLD.md).
  // auto-hold (the user 16 Nov 09:08: both modes, switchable at run time): on = an accepted tap, flip, nudge or setOne
  // enters the hold; off = those fixes behave as before hand-held mode and only fix('hold') (Shift+L, the controller) holds.
  // AUTO_HOLD_DEFAULT is the start value; fix('autoHold', on / off / toggle) changes it (Clock.create({ autoHold }) in tests)
  const AUTO_HOLD_DEFAULT = false;
  const HOLD_ON_FIX = ['tap', 'flip', 'nudge', 'setOne'];
  const FILE_GAIN = 1, CLICK_GAIN = 0.35, FILE_LEAD = 0.05, LINE_OWN_INPUT_MS = 1500;
  // ?clock=shared: the channel, the publisher's interval (20 Hz at most), the receiver's slew rate, the gap that
  // counts as lost, and the largest error that slews instead of jumping
  const SHARED_CHANNEL = 'cellular-viz-clock', SHARED_PUBLISH_MS = 50, SHARED_SLEW = 0.05, SHARED_LOST_MS = 2000, SHARED_SLEW_MAX = 0.25;
  const KNOBS = 8;
  // the beat knob (see the header): below this the beat is off; the gain at the knob's top
  const BEAT_DEAD_ZONE = 0.05, BEAT_GAIN_MAX = 3;
  function beatGain(k) {
    if (typeof k !== 'number' || !Number.isFinite(k)) return 1;
    if (k <= BEAT_DEAD_ZONE) return 0;
    return Math.max(0, Math.min(BEAT_GAIN_MAX, Math.pow(3, 2 * Math.min(1, k) - 1)));
  }
  // 8 knob values (numbers clamped to 0..1, anything else null), or null when it isn't a list of 8
  const knobList = a => (Array.isArray(a) && a.length === KNOBS ? a.map(x => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : null)) : null);
  const epochNowDefault = () => (root.performance ? (root.performance.timeOrigin || 0) + root.performance.now() : Date.now());

  // the tracker library (clock-tracker.js): already on the page, required in node, or loaded next to this file
  const SELF_SRC = (() => { try { return root.document && root.document.currentScript ? root.document.currentScript.src : null; } catch (e) { return null; } })();
  function trackerLibSync() {
    if (root.ClockTracker) return root.ClockTracker;
    if (typeof module === 'object' && module.exports && typeof require === 'function') { try { return require('./clock-tracker.js'); } catch (e) { return null; } }
    return null;
  }
  function extLibSync() {
    if (root.ClockExt) return root.ClockExt;
    if (typeof module === 'object' && module.exports && typeof require === 'function') { try { return require('./clock-ext.js'); } catch (e) { return null; } }
    return null;
  }
  function trackerLib() {
    const sync = trackerLibSync();
    if (sync) return Promise.resolve(sync);
    return new Promise((resolve, reject) => {
      const doc = root.document;
      if (!doc || !doc.head) { reject(new Error('clock-tracker.js is not loaded')); return; }
      const s = doc.createElement('script');
      s.src = SELF_SRC ? new URL('clock-tracker.js', SELF_SRC).href : 'clock-tracker.js';
      s.onload = () => (root.ClockTracker ? resolve(root.ClockTracker) : reject(new Error('clock-tracker.js loaded without ClockTracker')));
      s.onerror = () => reject(new Error('could not load clock-tracker.js'));
      doc.head.appendChild(s);
    });
  }

  // the beat relay (docs/CELLULAR_VIZ_BRIEF_BEAT_SERVER.md task 2): when this page should open the relay socket (the
  // rule is SharedLink.relayWanted: ?relay=0 never; ?relay=1 or ?relay=ws://... always; else conduct-serve's cookie
  // cvrelay=1), relay-lib.js and shared-link.js are loaded next to this file and the shared source and Clock.publish
  // talk through SharedLink (the channel and the socket, see shared-link.js). Until they load, in node and on every
  // other page: the channel alone, as before.
  function relayWantedHere() {
    let search = '', cookie = '';
    try { search = root.location ? root.location.search : ''; cookie = root.document ? root.document.cookie : ''; } catch (e) { return false; }
    const m = /[?&]relay=([^&#]*)/.exec(search || '');
    if (m) return m[1] !== '0';
    return /(?:^|;\s*)cvrelay=1(?:;|$)/.test(cookie || '');
  }
  function linkLib(cb) {
    if (root.SharedLink && root.RelayLib && root.LevelsLib) { cb(root.SharedLink); return; }
    const doc = root.document;
    if (!doc || !doc.head || !SELF_SRC) { cb(null); return; }
    const add = (name, next) => {
      const s = doc.createElement('script');
      s.src = new URL(name, SELF_SRC).href;
      s.onload = next;
      s.onerror = () => { if (root.console) root.console.warn(`[clock] could not load ${name}: the channel only`); cb(null); };
      doc.head.appendChild(s);
    };
    add('relay-lib.js', () => add('levels.js', () => add('shared-link.js', () => cb(root.SharedLink || null))));
  }

  function defaultContext() {
    const AC = root.AudioContext || root.webkitAudioContext;
    return new AC();
  }
  // a query parameter of the page (null in node or without it)
  function queryParam(name) { try { return new URLSearchParams(root.location.search).get(name); } catch (e) { return null; } }
  // ?in=<label substring> (the apartment MVP, Task 2): the audioinput whose label contains it (case-insensitive), else null
  function pickInput(devices, want) {
    if (!want) return null;
    const w = String(want).toLowerCase();
    return (devices || []).find(d => d && d.kind === 'audioinput' && (d.label || '').toLowerCase().includes(w)) || null;
  }
  // pages started without a user gesture (?capture=1 presses Play by itself) have a suspended AudioContext: the
  // first key or click anywhere resumes every clock's context
  const contexts = [];
  let gestureHooked = false;
  function resumeOnGesture(ctx) {
    if (!ctx || contexts.includes(ctx)) return;
    contexts.push(ctx);
    if (gestureHooked || typeof root.addEventListener !== 'function') return;
    gestureHooked = true;
    const go = () => { for (const c of contexts) if (c.state === 'suspended' && c.resume) { try { c.resume(); } catch (e) {} } };
    root.addEventListener('keydown', go, true); root.addEventListener('pointerdown', go, true);
  }

  // ---------- file: grids (#95 sidecar v2) ----------
  // a sidecar (v2 or v1) → { version, beats: [{ ms, pos, conf }] }: times strictly increasing, a pos (1…) on every
  // beat (missing ones count on from the beat before, the first is 1). durationMs fills a v1 grid that has only
  // bpm and firstBeatMs.
  function parseGrid(j, bpb = 4, durationMs) {
    if (!j || typeof j !== 'object') throw new Error('beat grid: not a JSON object');
    let raw = [];
    if (Array.isArray(j.beats) && j.beats.length && j.beats[0] !== null && typeof j.beats[0] === 'object') {
      raw = j.beats.map(b => ({ ms: Number(b.ms), pos: Number(b.pos), conf: b.conf === undefined ? 1 : Number(b.conf) }));
    } else if (Array.isArray(j.beats)) {
      raw = j.beats.map(ms => ({ ms: Number(ms), pos: NaN, conf: 1 }));
    }
    if (!raw.length && j.bpm > 0 && Number.isFinite(Number(j.firstBeatMs))) {
      const p = 60000 / j.bpm, t0 = Number(j.firstBeatMs), end = Number.isFinite(durationMs) ? durationMs : t0 + 3600000;
      for (let i = 0; t0 + i * p <= end && i < 100000; i++) raw.push({ ms: t0 + i * p, pos: NaN, conf: 1 });
    }
    raw = raw.filter(b => Number.isFinite(b.ms)).sort((a, b) => a.ms - b.ms);
    const beats = [];
    for (const b of raw) if (!beats.length || b.ms > beats[beats.length - 1].ms) beats.push(b);
    if (beats.length < 2) throw new Error('beat grid: fewer than 2 beats');
    for (let i = 0; i < beats.length; i++) {
      if (!(Number.isInteger(beats[i].pos) && beats[i].pos >= 1)) beats[i].pos = i ? beats[i - 1].pos % bpb + 1 : 1;
    }
    return { version: j.version === 2 ? 2 : 1, beats };
  }

  // the warp W(b) (beat → ms) through (k, t_k): cubic Hermite with Fritsch–Butland tangents (the harmonic mean of the
  // neighbouring periods), monotone for any increasing grid; beyond the ends it runs on at the end period.
  // at(b) = W(b), slope(b) = W′(b) (ms per beat), inv(ms) = W⁻¹(ms) (beats)
  function makeWarp(beats) {
    const n = beats.length, t = beats.map(b => b.ms), d = [], m = new Array(n);
    for (let k = 0; k < n - 1; k++) d.push(t[k + 1] - t[k]);
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let k = 1; k < n - 1; k++) m[k] = 2 * d[k - 1] * d[k] / (d[k - 1] + d[k]);
    const at = b => {
      if (b <= 0) return t[0] + b * m[0];
      if (b >= n - 1) return t[n - 1] + (b - n + 1) * m[n - 1];
      const k = Math.floor(b), s = b - k, s2 = s * s, s3 = s2 * s;
      return (2 * s3 - 3 * s2 + 1) * t[k] + (s3 - 2 * s2 + s) * m[k] + (3 * s2 - 2 * s3) * t[k + 1] + (s3 - s2) * m[k + 1];
    };
    const slope = b => {
      if (b <= 0) return m[0];
      if (b >= n - 1) return m[n - 1];
      const k = Math.floor(b), s = b - k, s2 = s * s;
      return (6 * s2 - 6 * s) * t[k] + (3 * s2 - 4 * s + 1) * m[k] + (6 * s - 6 * s2) * t[k + 1] + (3 * s2 - 2 * s) * m[k + 1];
    };
    const inv = ms => {
      if (ms <= t[0]) return (ms - t[0]) / m[0];
      if (ms >= t[n - 1]) return n - 1 + (ms - t[n - 1]) / m[n - 1];
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= ms) lo = mid; else hi = mid; }
      if (t[lo] === ms) return lo;
      let a = lo, z = lo + 1, b = lo + (ms - t[lo]) / d[lo];
      for (let i = 0; i < 60; i++) {   // Newton inside the bracket, bisection when a step would leave it
        const f = at(b) - ms;
        if (Math.abs(f) < 1e-7) break;
        if (f > 0) z = b; else a = b;
        const g = slope(b), nb = b - f / g;
        b = g > 0 && nb > a && nb < z ? nb : (a + z) / 2;
      }
      return b;
    };
    return { n, t, at, slope, inv };
  }

  // the track and its sidecar, fetched and decoded (pages); node's tests pass opts.fileData or opts.load instead
  async function loadFile(ctx, url, gridUrl) {
    const get = async (u, what) => { const r = await root.fetch(u); if (!r.ok) throw new Error(`${what} ${u}: HTTP ${r.status}`); return r; };
    const [audio, grid] = await Promise.all([get(url, 'track').then(r => r.arrayBuffer()), get(gridUrl, 'beat grid').then(r => r.json())]);
    return { buffer: await ctx.decodeAudioData(audio), grid };
  }

  // create({ source, settings, bpm, bpb, pattern, analyser, hitStep, audioContext, timers })
  //   settings     the page's live settings object (read at every step, as today); built from bpm/bpb/pattern if absent
  //   analyser     true: route clicks through a bus with an AnalyserNode and fill .wave on read() (11's metronome)
  //   hitStep      false: hits carry no .step (11 and 19); default true (13)
  //   audioContext a factory for the AudioContext (node's tests pass a fake)
  //   timers       false: no setInterval; the caller calls schedule() (tests)
  //   fileData     { buffer, grid } for a file: source (tests); load(ctx, url, gridUrl) → Promise of the same
  //   grid         the sidecar's url for a file: source (default ?grid=, else <url>.beatgrid.json)
  function create(opts = {}) {
    let autoHold = typeof opts.autoHold === 'boolean' ? opts.autoHold : AUTO_HOLD_DEFAULT;
    const requested = opts.source || 'metronome';
    let source = requested, fallback = null;
    const fileM = /^file:(.+)$/.exec(requested);
    if (requested !== 'metronome' && requested !== 'line' && requested !== 'shared' && !fileM) {
      source = 'metronome';
      fallback = `unknown clock source ${requested}; playing the metronome`;
      if (root.console) root.console.warn('[clock] ' + fallback);
    }
    const settings = opts.settings || {
      bpm: opts.bpm || 120, bpb: opts.bpb || 4, muted: !!opts.muted,
      kick: (opts.pattern && opts.pattern.kick) || 'x---x---x---x---',
      snare: (opts.pattern && opts.pattern.snare) || '----x-------x---',
      hat: (opts.pattern && opts.pattern.hat) || '--x---x---x---x-',
    };
    const makeContext = opts.audioContext || defaultContext;
    const useTimers = opts.timers !== false, hitStep = opts.hitStep !== false, withAnalyser = !!opts.analyser;
    const pumpOn = opts.pump !== undefined ? !!opts.pump : useTimers;
    const perfNow = opts.now || (() => (root.performance ? root.performance.now() : Date.now()));
    const warned = new Set();
    const warnOnce = (key, msg) => { if (!warned.has(key) && root.console) { warned.add(key); root.console.warn('[clock] ' + msg); } };
    let file = null;
    if (fileM) {
      const url = fileM[1];
      let gridUrl = opts.grid;
      if (!gridUrl) { try { gridUrl = new URLSearchParams(root.location.search).get('grid'); } catch (e) { gridUrl = null; } }
      file = { url, gridUrl: gridUrl || url.replace(/[?#].*$/, '') + '.beatgrid.json', status: 'idle', error: null,
        buffer: null, grid: null, warp: null, pos: [], bar: [], seg: null, src: null, step: 0, nudgeMs: 0, durationMs: Infinity };
    }
    const load = opts.load || loadFile;
    // line: the tracker, its input and worklet, the hand fixes' offset (beats) and the booking position
    const line = source === 'line' ? { status: 'idle', error: null, tracker: null, node: null, input: null, offset: 0,
      step: null, lastBooked: -Infinity, seenJumps: 0, stateLog: [], rises: [], taps: [],
      ours: null, ext: null, extId: null, sources: new Map() } : null;   // the picked beat source (see the header)
    // shared: the flywheel from the conductor's messages (see the header)
    const shared = source === 'shared' ? { state: 'waiting', model: null, pending: 0, slewAt: null, lastMsg: null, msgs: 0, jumpsIn: 0,
      lastErrMs: null, lost: false, step: null, lastBooked: -Infinity, skipped: 0, channel: null, link: null, levels: null, levelsAt: null, levelsIn: 0, badge: null, stateLog: [], fixedOffset: null, knobs: new Array(KNOBS).fill(null), knobMsgs: 0, faders: new Array(KNOBS).fill(null) } : null;
    if (shared) {   // ?offset=<ms> on a scene's URL (or opts.offset) wins over the publisher's offsetMs
      const v = parseFloat(opts.offset !== undefined ? opts.offset : queryParam('offset'));
      if (Number.isFinite(v)) shared.fixedOffset = v;
    }
    const epochNow = opts.epochNow || epochNowDefault;
    const lineDelayMs = () => (opts.trackerOptions && Number.isFinite(opts.trackerOptions.analysisDelayMs) ? opts.trackerOptions.analysisDelayMs
      : root.ClockTracker ? root.ClockTracker.ANALYSIS_DELAY_MS : null);

    // ---------- the metronome (as 11/13/19), moved ----------
    const clock = {
      source, requested, fallback, settings, file, line, shared,
      ctx: null, master: null, bus: null, clickBus: null, analyser: null, noise: null, timer: 0, playing: false,
      nextTime: 0, step: 0, hits: [], steps: [], wave: withAnalyser ? new Float32Array(2048) : null,
      jumps: [], oneAt: 0, offsetMs: 0, hitLog: [], dueAt: 0, booked: [], taps: [], fixRejected: [], settingLog: [],
      lookAhead: pumpOn ? AHEAD_MAX : AHEAD_MIN, gaps: [], lastPump: null, late: 0, lateMaxMs: 0, maxGapMs: 0,
      start() {
        if (!this.ctx) {
          const ctx = makeContext();
          this.ctx = ctx; this.master = ctx.createGain();
          if (withAnalyser) {
            this.bus = ctx.createGain(); this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 2048;
            this.bus.connect(this.master); this.bus.connect(this.analyser);
          }
          this.master.connect(ctx.destination);
          // file: the track goes through master (and so the analyser audio-in hangs on it); the ear-check clicks don't.
          // line: nothing plays but the ear-check clicks
          if (file || line || shared) { this.clickBus = ctx.createGain(); this.clickBus.connect(ctx.destination); }
          this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
          const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
          if (useTimers) resumeOnGesture(ctx);
        }
        this.ctx.resume(); this.setMuted(settings.muted);
        this.nextTime = this.ctx.currentTime + 0.05; this.step = 0; this.hits = []; this.steps = []; this.hitLog = []; this.dueAt = 0;
        this.oneAt = 0; this.booked = []; this.taps = [];
        this.gaps = []; this.lastPump = null; this.late = 0; this.lateMaxMs = 0; this.maxGapMs = 0; this.lookAhead = pumpOn ? AHEAD_MAX : AHEAD_MIN;
        this.playing = true;
        if (file) { this.fileStart(); return; }
        if (line) { this.lineStart(); return; }
        if (shared) { this.sharedStart(); return; }
        if (useTimers) this.timer = setInterval(() => this.schedule(), 25);
        this.schedule();
      },
      stop() {
        clearInterval(this.timer); this.playing = false;
        if (shared && shared.link) { try { shared.link.close(); } catch (e) {} shared.link = null; }
        if (shared && shared.channel) { try { shared.channel.close(); } catch (e) {} shared.channel = null; }
        if (file && file.src) { try { file.src.stop(); } catch (e) {} try { file.src.disconnect(); } catch (e) {} file.src = null; }
      },
      setMuted(m) {
        if (this.master) this.master.gain.value = m ? 0 : (file ? FILE_GAIN : 0.35);
        if (this.clickBus) this.clickBus.gain.value = m || !settings.click ? 0 : CLICK_GAIN;
      },
      schedule() {
        if (file) return this.fileSchedule();
        if (line) return this.lineSchedule();
        if (shared) return this.sharedSchedule();
        const ct = this.ctx.currentTime;
        while (this.nextTime < ct + this.bookAhead()) {
          if (this.nextTime < ct) { this.late++; this.lateMaxMs = Math.max(this.lateMaxMs, (ct - this.nextTime) * 1000); }   // booked after its own time
          this.queueStep(this.step, this.nextTime); this.nextTime += 60 / settings.bpm / 4; this.step++;
        }
        const old = this.ctx.currentTime - 1;
        this.hits = this.hits.filter(h => h.time > old);
        if (this.booked.length && this.booked[0].time < old) this.booked = this.booked.filter(c => c.time > old);
        while (this.steps.length > 2 && this.steps[1].time < old) this.steps.shift();
      },
      // steps (and so beats) stay on the grid; each hit may be moved off it by settings.swing (odd 16ths late by
      // swing × a 16th, 04/06/07/09) and settings.human (± human ms of jitter per hit), never before currentTime.
      // At swing 0 and human 0 the hit time is the grid time exactly, as before.
      // a step is a grid anchor { time, step, b, dur, span }: b is the beat count at time, span the sixteenths until the
      // next anchor (1 for steps; a hand command adds a marker anchor with step null, see rebook())
      queueStep(step, time) {
        const n = settings.bpb * 4, inBar = (((step - 4 * this.oneAt) % n) + n) % n, dur = 60 / settings.bpm / 4;
        this.steps.push({ time, step, b: step / 4, dur, span: 1 });
        const swing = (step % 2 && settings.swing) ? settings.swing * dur : 0, human = settings.human || 0;
        for (const lane of LANES) {
          if (settings[lane][inBar % 16] !== 'x') continue;
          const vel = inBar === 0 ? 1 : 0.7;
          let t = time;
          if (swing || human) t = Math.max(this.ctx.currentTime, time + swing + (human ? (Math.random() * 2 - 1) * human / 1000 : 0));
          const hit = hitStep ? { type: 'hit', lane, time: t, vel, step } : { type: 'hit', lane, time: t, vel };
          this.hits.push(hit); this.logHit(hit);
          this.click(lane, t, vel);
        }
      },
      // hitLog stays in time order (jittered hits can land out of order), never before the hits already handed out
      logHit(hit) {
        const L = this.hitLog; let i = L.length;
        while (i > this.dueAt && L[i - 1].time > hit.time) i--;
        L.splice(i, 0, hit);
        if (L.length > HITLOG_KEPT) { L.shift(); this.dueAt = Math.max(0, this.dueAt - 1); }
      },
      click(lane, t, vel) {
        const ctx = this.ctx, g = ctx.createGain(); g.connect(this.clickBus || this.bus || this.master);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + 0.003);
        let src;
        if (lane === 'kick') { src = ctx.createOscillator(); src.frequency.setValueAtTime(150, t); src.frequency.exponentialRampToValueAtTime(60, t + 0.08); src.connect(g); }
        else { src = ctx.createBufferSource(); src.buffer = this.noise; const f = ctx.createBiquadFilter(); f.type = lane === 'snare' ? 'bandpass' : 'highpass'; f.frequency.value = lane === 'snare' ? 1800 : 8000; src.connect(f); f.connect(g); }
        const end = t + TAU[lane] * 4; g.gain.exponentialRampToValueAtTime(0.001, end); src.start(t); src.stop(end + 0.01);
        this.booked.push({ time: t, src, g });   // a handle, so a hand command can stop it before it sounds
      },
      latency() { return this.ctx ? Math.min(0.3, this.ctx.outputLatency || this.ctx.baseLatency || 0) : 0; },

      // once per frame from read() and hitsDue(): note the frame gap, adapt the look-ahead, book what's due (#95)
      pump() {
        if (!pumpOn || !this.ctx || !this.playing) return;
        const p = perfNow();
        if (this.lastPump !== null) {
          const gap = p - this.lastPump;
          if (gap < PUMP_MIN_MS) return;   // the same frame (read() then hitsDue())
          this.gaps.push(gap); if (this.gaps.length > GAPS_KEPT) this.gaps.shift();
          this.maxGapMs = Math.max(this.maxGapMs, gap);
          if (this.gaps.length >= GAPS_MIN) {
            const s = [...this.gaps].sort((a, b) => a - b), p95 = s[Math.min(s.length - 1, Math.floor(0.95 * s.length))];
            this.lookAhead = Math.max(AHEAD_MIN, Math.min(AHEAD_MAX, 2 * p95 / 1000));
          }
        }
        this.lastPump = p;
        this.schedule();
      },
      get lateStats() { return { late: this.late, lateMaxMs: +this.lateMaxMs.toFixed(2), maxGapMs: +this.maxGapMs.toFixed(2), lookAheadMs: Math.round(this.lookAhead * 1000) }; },

      // ---------- the shared clock on top ----------
      get events() { return this.hits; },
      // the hits the visuals have reached since the last call (time ≤ now()), each handed out once; lanes filters them
      // at: the visual time to hand out up to (default now()); audio-in passes its frame's time so lag and dt agree
      hitsDue(lanes, at) {
        const out = [];
        if (!this.ctx) return out;
        this.pump();
        const now = Number.isFinite(at) ? at : this.now();
        while (this.dueAt < this.hitLog.length && this.hitLog[this.dueAt].time <= now) {
          const h = this.hitLog[this.dueAt++];
          if (!lanes || lanes.includes(h.lane)) out.push(h);
        }
        return out;
      },
      get visualOffsetMs() { return this.offsetMs; },
      setVisualOffset(ms) {
        if (Number.isFinite(ms)) this.offsetMs = Math.max(OFFSET_MIN, Math.min(OFFSET_MAX, ms));
        return this.offsetMs;
      },
      // how far past currentTime the loops book: the look-ahead, plus a positive visual offset (the visuals read that far
      // ahead, so the hits must exist by then); at offset ≤ 0 exactly the look-ahead, as before
      bookAhead() { return this.offsetMs > 0 ? this.lookAhead + this.offsetMs / 1000 : this.lookAhead; },
      // the audio-clock time whose sound the visuals show now: heard time, moved by the visual offset
      now(o) {
        if (!this.ctx) return NaN;
        const raw = o && o.raw;
        return this.ctx.currentTime - this.latency() + (raw ? 0 : this.offsetMs / 1000);
      },
      // today's beat count at audio time t (−1 before the first step), hand commands included (marker anchors). One change from
      // the copies: the sixteenth in progress keeps the spacing it was booked with, so a bpm change (slider, x2,
      // half) never steps beats backwards or stalls them; at a steady bpm it is exactly today's number.
      baseBeats(t) {
        if (file) return this.fileBeats(t);
        if (line) return this.lineBeats(t);
        if (shared) return this.sharedBeats(t);
        let last = null; for (const s of this.steps) if (s.time <= t) last = s;
        return last ? last.b + Math.min(last.span, (t - last.time) / last.dur) / 4 : -1;
      },
      // read-only helpers for quantising (gestures, macros, triggers): the now() time of the next beat / bar line
      nextBeatAt(o) {
        if (!this.ctx) return null;
        const now = this.now(o), b = this.baseBeats(now);
        if (b >= 0 && file) return this.beatTime(Math.floor(b) + 1);
        return b < 0 ? null : now + (Math.floor(b) + 1 - b) * 60 / settings.bpm;
      },
      nextBarAt(o) {
        if (!this.ctx) return null;
        const now = this.now(o), b = this.baseBeats(now), bpb = settings.bpb;
        if (b < 0) return null;
        if (file) { let j = Math.floor(b) + 1; while (this.posBar(j).pos !== 1 && j < Math.floor(b) + 64) j++; return this.beatTime(j); }
        const j = this.oneAt + (Math.floor((b - this.oneAt) / bpb) + 1) * bpb;
        return now + (j - b) * 60 / settings.bpm;
      },
      read(arg) {
        const o = typeof arg === 'number' ? { lead: arg } : (arg || {});
        const lead = o.lead || 0;
        const out = { kick: 0, snare: 0, hat: 0, beats: -1, bars: -1, phase: 0, bar: -1, beatInBar: 0,
          bpm: settings.bpm, confidence: 1, level: 0, bands: {} };
        for (const b of BANDS) out.bands[b] = 0;
        if (!this.ctx) return out;
        this.pump();
        const now = this.now(o) + lead;
        for (const h of this.hits) { const dt = now - h.time; if (dt >= 0) out[h.lane] = Math.max(out[h.lane], h.vel * (1 - Math.exp(-dt / 0.005)) * Math.exp(-dt / TAU[h.lane])); }
        const b0 = this.baseBeats(now);
        if (b0 >= 0 && file) {
          // the grid: beat count, tempo and bar position straight from the warp (no PLL, no lag)
          const pb = this.posBar(Math.floor(b0));
          out.beats = b0; out.phase = b0 - Math.floor(b0);
          out.bar = pb.bar; out.beatInBar = pb.pos; out.bars = pb.bar + (pb.pos - 1 + out.phase) / settings.bpb;
          out.bpm = 60000 / file.warp.slope(b0);
        } else if (b0 >= 0) {
          const beats = b0;
          out.beats = beats; out.bars = beats / settings.bpb;
          out.phase = beats - Math.floor(beats);
          const k = Math.floor(beats) - this.oneAt, bpb = settings.bpb;
          out.bar = Math.floor(k / bpb); out.beatInBar = ((k % bpb) + bpb) % bpb + 1;
        }
        if (line) { out.bpm = settings.bpm; out.confidence = line.tracker ? line.tracker.confidence : 0; }
        if (shared) { out.bpm = settings.bpm; out.confidence = shared.lastMsg && shared.state === 'locked' ? (shared.lastMsg.confidence ?? 1) : 0; }
        out.level = Math.max(out.kick, out.snare, out.hat);
        if (this.analyser && !lead) this.analyser.getFloatTimeDomainData(this.wave);
        return out;
      },
      // hand commands: immediate, logged in jumps (#95 6499054911, "command" authority). Beat authority (#95, 31 Oct):
      // only the controller's and keyboard's Shift-guarded hand fixes (and QA) may call it; gestures, the Wave ring,
      // macros and triggers read the clock (read, nextBeatAt, nextBarAt) but never move it.
      //   fix(kind, arg, { origin })  or  fix(kind, { origin, ms })
      fix(kind, arg, opts) {
        if (arg && typeof arg === 'object') { opts = arg; arg = arg.ms !== undefined ? arg.ms : arg.value; }
        const origin = opts && opts.origin;
        if (!FIX_ORIGINS.includes(origin)) {
          this.fixRejected.push({ at: this.ctx ? this.now({ raw: true }) : null, kind, origin: origin === undefined ? null : origin });
          if (this.fixRejected.length > JUMPS_KEPT) this.fixRejected.shift();
          const w = String(origin);
          if (!warned.has(w) && root.console) { warned.add(w); root.console.warn(`[clock] fix('${kind}') from origin ${w} rejected: only beat sources and Shift hand fixes move the clock`); }
          return null;
        }
        if (kind === 'autoHold') return this.setAutoHold(arg, origin);   // a setting, any source, playing or not
        if (!this.ctx || !this.playing) return null;
        if (kind === 'restart') return line ? this.lineRestart(origin, this.now({ raw: true })) : null;   // any beat state, even no model
        // a tap is timed at its key / click event (opts.eventTs, the event's timeStamp on the performance.now() clock):
        // the handler's delay since the event comes off the audio-clock time (only when it is 0 to TAP_LAG_MAX s)
        const lag = kind === 'tap' && line && opts && Number.isFinite(opts.eventTs) ? (perfNow() - opts.eventTs) / 1000 : 0;
        const at = this.now({ raw: true }) - (lag > 0 && lag <= TAP_LAG_MAX ? lag : 0), from = this.baseBeats(at);
        if (from < 0) return null;
        if (file) return this.fileFix(kind, arg, origin, at, from);
        if (line) return this.lineFix(kind, arg, origin, at, from);
        if (shared) { warnOnce('fix:shared', `fix('${kind}') does nothing on ?clock=shared: the conductor owns the hand fixes`); return null; }
        let to = from;
        if (kind === 'nudge') {
          to = from + (Number(arg) || 0) / 1000 * settings.bpm / 60;
        } else if (kind === 'x2' || kind === 'half') {
          settings.bpm = Math.max(30, Math.min(300, kind === 'x2' ? settings.bpm * 2 : settings.bpm / 2));   // beats stay continuous
        } else if (kind === 'setOne') {
          this.oneAt = Math.round(from);
        } else if (kind === 'reset') {
          to = from - Math.floor(from); this.oneAt = 0;   // the current beat becomes beat 0, bar 1; phase is kept
        } else if (kind === 'tap') {
          // taps closer than 2 s set the tempo (median of the last intervals); every tap puts the nearest beat on it
          if (this.taps.length && at - this.taps[this.taps.length - 1] > TAP_GAP) this.taps = [];
          this.taps.push(at); if (this.taps.length > TAPS_KEPT) this.taps.shift();
          if (this.taps.length >= 2) {
            const iv = this.taps.slice(1).map((t, i) => t - this.taps[i]).sort((a, b) => a - b), med = iv[Math.floor(iv.length / 2)];
            if (med > 0) settings.bpm = Math.max(30, Math.min(300, 60 / med));
          }
          to = Math.round(from);
        } else return null;
        this.rebook(at, to);
        const jump = { type: 'jump', at, kind, fromBeats: from, toBeats: to, origin };
        this.jumps.push(jump);
        if (this.jumps.length > JUMPS_KEPT) this.jumps.shift();
        return jump;
      },
      // after a hand command, seek or jump: clicks booked after currentTime (up to the 0.1–0.25 s look-ahead) are
      // stopped before they sound and the future hits dropped (sound and picture); a marker anchor at `at` carries the
      // new beat count to the first new sixteenth after currentTime + one audio quantum, and the window is rebooked
      rebook(at, to) {
        const ct = this.ctx.currentTime, dur = 60 / settings.bpm / 4;
        const lastKept = this.dropFuture(ct);
        this.steps = this.steps.filter(s => s.time <= at);
        // the first new sixteenth: after currentTime + one quantum, and ≥ 20 ms after the last click left sounding (no double)
        let k = Math.floor(to * 4) + 1, tk = at + (k / 4 - to) * 60 / settings.bpm;
        while (tk <= ct + QUANTUM || tk - lastKept < NO_DOUBLE) { k++; tk += dur; }
        this.steps.push({ time: at, step: null, b: to, dur, span: k - 4 * to });
        this.step = k; this.nextTime = tk;
        this.schedule();
      },
      // clicks booked after currentTime stopped before they sound, future hits dropped (sound and picture); returns the
      // time of the last click left sounding
      dropFuture(ct) {
        for (const c of this.booked) if (c.time > ct) { try { c.src.stop(0); } catch (e) {} try { c.g.disconnect(); } catch (e) {} c.cancelled = true; }
        this.booked = this.booked.filter(c => !c.cancelled);
        this.hits = this.hits.filter(h => h.time <= ct);
        this.hitLog = this.hitLog.filter((h, i) => i < this.dueAt || h.time <= ct);   // the handed-out prefix stays, so dueAt holds
        return this.booked.reduce((m, c) => Math.max(m, c.time), -Infinity);
      },

      // ---------- the file: source (#95 file grid, authority locked) ----------
      fileStart() {
        file.seg = null; file.nudgeMs = 0;
        if (opts.fileData && !file.warp) this.fileLoaded(opts.fileData.buffer, opts.fileData.grid);
        else if (file.warp) { file.pos = file.grid.beats.map(b => b.pos); this.fileBars(); }   // a restart drops setOne relabels
        const go = () => {
          if (!this.playing || file.seg) return;
          file.status = 'playing'; this.playFrom(0);
          if (useTimers) this.timer = setInterval(() => this.schedule(), 25);
          this.schedule();
        };
        if (file.warp) { go(); return; }
        if (file.status === 'loading') return;
        file.status = 'loading';
        Promise.resolve().then(() => load(this.ctx, file.url, file.gridUrl))
          .then(d => { this.fileLoaded(d.buffer, d.grid); go(); })
          .catch(e => { file.status = 'error'; file.error = String((e && e.message) || e); warnOnce('load', `file source: ${file.error}`); });
      },
      fileLoaded(buffer, grid) {
        file.buffer = buffer;
        file.durationMs = buffer && Number.isFinite(buffer.duration) ? buffer.duration * 1000 : Infinity;
        file.grid = parseGrid(grid, settings.bpb, file.durationMs);
        file.warp = makeWarp(file.grid.beats);
        file.pos = file.grid.beats.map(b => b.pos); this.fileBars();
      },
      // the bar number of every grid beat: a new bar at each pos 1 (beats before the first one are bar 0)
      fileBars() { let bar = file.pos[0] === 1 ? -1 : 0; file.bar = file.pos.map(p => (p === 1 ? ++bar : bar)); },
      // pos and bar of beat k; past the grid's end they count on from its last beat
      posBar(k) {
        const n = file.pos.length, bpb = settings.bpb;
        if (k < 0) return { pos: 1, bar: -1 };
        if (k < n) return { pos: file.pos[k], bar: file.bar[k] };
        const j = file.pos[n - 1] - 1 + (k - n + 1);
        return { pos: j % bpb + 1, bar: file.bar[n - 1] + Math.floor(j / bpb) };
      },
      // track ms at audio time t (held at the start point during the lead-in), and back
      // the clock counts grid beats as they are: beat 0 is the grid's first beat
      trackMs(t) { return file.seg.off + Math.max(0, t - file.seg.at) * 1000; },
      fileBeats(t) {
        if (!file.seg) return -1;
        const b = file.warp.inv(this.trackMs(t) + file.nudgeMs);
        return b < 0 ? -1 : b;
      },
      // the audio time at which beat b plays (the inverse of fileBeats)
      beatTime(b) { return file.seg.at + (file.warp.at(b) - file.nudgeMs - file.seg.off) / 1000; },
      // play the track from sec (a new segment), booking from the first sixteenth at or after it
      playFrom(sec) {
        const ctx = this.ctx;
        if (file.src) { try { file.src.stop(); } catch (e) {} try { file.src.disconnect(); } catch (e) {} file.src = null; }
        const at = ctx.currentTime + FILE_LEAD;
        if (file.buffer && ctx.createBufferSource) {
          const s = ctx.createBufferSource(); s.buffer = file.buffer; s.connect(this.master); s.start(at, Math.max(0, sec)); file.src = s;
        }
        file.seg = { at, off: sec * 1000 };
        file.step = Math.max(0, Math.ceil(4 * file.warp.inv(file.seg.off + file.nudgeMs) - 1e-9));
      },
      fileSchedule() {
        if (!file.seg) return;
        const ct = this.ctx.currentTime;
        for (;;) {
          if (file.warp.at(file.step / 4) - file.nudgeMs > file.durationMs) break;   // the track has ended: no hits past it
          const t = this.beatTime(file.step / 4);
          if (t >= ct + this.bookAhead()) break;
          if (t < ct) { this.late++; this.lateMaxMs = Math.max(this.lateMaxMs, (ct - t) * 1000); }
          this.queueFileStep(file.step, t); file.step++;
        }
        // settings.bpm follows the grid, so page code that reads it sees the track's tempo
        const b = this.fileBeats(this.now({ raw: true }));
        if (b >= 0) settings.bpm = Math.round(6000000 / file.warp.slope(b)) / 100;
        const old = ct - 1;
        this.hits = this.hits.filter(h => h.time > old);
        if (this.booked.length && this.booked[0].time < old) this.booked = this.booked.filter(c => c.time > old);
      },
      // the page's patterns on the grid: sixteenth s is beat s/4; its place in the bar comes from that beat's pos
      queueFileStep(step, time) {
        const pb = this.posBar(Math.floor(step / 4)), inBar = (pb.pos - 1) * 4 + step % 4;
        for (const lane of LANES) {
          if (settings[lane][inBar % 16] !== 'x') continue;
          const vel = inBar === 0 ? 1 : 0.7;
          const hit = hitStep ? { type: 'hit', lane, time, vel, step } : { type: 'hit', lane, time, vel };
          this.hits.push(hit); this.logHit(hit);
          if (settings.click) this.click(lane, time, vel);   // the ear check (?click=1): clicks on the grid over the track
        }
      },
      // hand fixes on a grid: nudge moves the grid against the audio, setOne relabels pos from this beat on; the rest
      // (tap, x2, half, reset) are the grid editor's and do nothing here
      fileFix(kind, arg, origin, at, from) {
        if (kind === 'nudge') {
          file.nudgeMs += Number(arg) || 0;
        } else if (kind === 'setOne') {
          const k = Math.round(from), n = file.pos.length, bpb = settings.bpb;
          for (let j = Math.max(0, Math.min(k, n - 1)); j < n; j++) file.pos[j] = (((j - k) % bpb) + bpb) % bpb + 1;
          this.fileBars();
        } else {
          warnOnce('fix:' + kind, `fix('${kind}') does nothing on a file grid: fix the grid in the grid editor`);
          return null;
        }
        this.fileRebook();
        const jump = { type: 'jump', at, kind, fromBeats: from, toBeats: this.baseBeats(at), origin };
        this.jumps.push(jump);
        if (this.jumps.length > JUMPS_KEPT) this.jumps.shift();
        return jump;
      },
      // after a nudge, setOne or seek: drop what was booked ahead and book again from the first sixteenth after
      // currentTime + one quantum (≥ 20 ms after the last click left sounding)
      fileRebook() {
        const ct = this.ctx.currentTime, lastKept = this.dropFuture(ct);
        let s = Math.max(0, Math.ceil(4 * file.warp.inv(this.trackMs(ct) + file.nudgeMs) - 1e-9));
        while (this.beatTime(s / 4) <= ct + QUANTUM || this.beatTime(s / 4) - lastKept < NO_DOUBLE) s++;
        file.step = s;
        this.schedule();
      },
      // jump the track to sec (transport, not a beat fix): the audio and the beats move together, logged as 'seek'
      seek(sec) {
        if (!file || !file.seg || !this.playing) return null;
        const at = this.now({ raw: true }), from = this.baseBeats(at);
        this.playFrom(Math.max(0, Number(sec) || 0)); this.fileRebook();
        const jump = { type: 'jump', at, kind: 'seek', fromBeats: from, toBeats: this.fileBeats(file.seg.at), origin: 'seek' };
        this.jumps.push(jump);
        if (this.jumps.length > JUMPS_KEPT) this.jumps.shift();
        return jump;
      },
      // ---------- the shared source (the apartment MVP, Task 1) ----------
      sharedStart() {
        shared.step = null; shared.lastBooked = -Infinity; shared.slewAt = null;
        if (!opts.sharedFeed && !shared.channel) {   // tests feed messages with sharedMessage()
          const ch = opts.channel || (typeof root.BroadcastChannel === 'function' ? new root.BroadcastChannel(SHARED_CHANNEL) : null);
          if (ch) { ch.onmessage = e => this.sharedMessage(e && e.data); shared.channel = ch; }
          else warnOnce('channel', 'shared source: BroadcastChannel is not available');
          // the relay socket too (task 2): the link takes over the channel and hears both, each message once
          if (!opts.channel && relayWantedHere()) {
            const self = this, mine = shared.channel;
            linkLib(L => {
              if (!L || !shared || !self.playing || shared.channel !== mine || shared.link) return;
              shared.link = L.create({ channel: mine || undefined });
              shared.link.onmessage = e => {
                const m = e && e.data;
                // the conductor's panic by the socket too (a page the channel does not reach has no channel for panic.js to hear)
                if (m && m.type === 'panic' && root.__panic && root.PanicLib) { const mode = root.PanicLib.panicMode(m); if (mode) root.__panic.set(mode); }
                self.sharedMessage(m);
              };
            });
          }
        }
        if (opts.badge !== false && queryParam('capture') !== '1' && root.document && root.document.body && !shared.badge) {
          const b = root.document.createElement('div');
          b.id = 'clockSharedBadge';
          b.style.cssText = 'position:fixed;left:8px;bottom:6px;z-index:2147483000;font:11px ui-monospace,Menlo,monospace;color:rgba(255,255,255,0.45);pointer-events:none';
          root.document.body.appendChild(b); shared.badge = b;
        }
        this.sharedBadge();
        if (useTimers) this.timer = setInterval(() => this.schedule(), 25);
        this.schedule();
      },
      sharedBadge() {
        if (!shared.badge) return;
        const s = shared.state === 'locked' ? 'shared' : shared.state === 'free-run' ? 'shared clock lost' : 'shared: waiting';
        if (shared.badge.textContent !== s) shared.badge.textContent = s;
      },
      sharedSetState(s, t) {
        if (shared.state === s) return;
        shared.state = s; shared.lost = s === 'free-run';
        shared.stateLog.push({ t, state: s }); if (shared.stateLog.length > 256) shared.stateLog.shift();
        this.sharedBadge();
      },
      sharedBeats(t) {
        const m = shared.model;
        if (!m) return -1;
        const b = m.B0 + (t - m.T0) * m.bpm / 60;
        return b >= 0 ? b : -1;
      },
      sharedTime(b) { const m = shared.model; return m.T0 + (b - m.B0) * 60 / m.bpm; },
      // a publisher time (page-independent ms) → this page's heard audio time (raw: no visual offset)
      sharedHeard(te) { return this.now({ raw: true }) - (epochNow() - te) / 1000; },
      // one message from the conductor (BroadcastChannel, or a test)
      sharedMessage(msg) {
        if (!shared || !msg || typeof msg !== 'object') return;
        // the conductor's knobs: their own message, or riding on a clock message; stored even before Play
        if (msg.type === 'knobs' || msg.type === 'clock') { const k = knobList(msg.knobs); if (k) { shared.knobs = k; shared.knobMsgs++; } }
        if (msg.type === 'faders' || msg.type === 'clock') { const f = knobList(msg.faders); if (f) shared.faders = f; }   // controls, stage 3
        // the conductor's levels (levels.js): kept for audio-in's ?audio=shared, intensity only, never the beat
        if (msg.type === 'levels') { if (Number.isFinite(msg.t) && Array.isArray(msg.bands)) { shared.levels = msg; shared.levelsAt = epochNow(); shared.levelsIn++; } return; }
        if (msg.type === 'button') { if (typeof this.onButton === 'function') this.onButton(msg); return; }   // the scene host's (controls, stage 2)
        if (msg.type === 'step') { if (typeof this.onStep === 'function') this.onStep(msg); return; }   // the scene host's (controls, stage 3)
        if (msg.type === 'faders') return;
        if (!this.ctx) return;
        if (msg.type === 'jump') return this.sharedJump(msg);
        if (msg.type !== 'clock' || !(msg.bpm > 0) || !Number.isFinite(msg.beats) || !Number.isFinite(msg.t)) return;
        if (shared.fixedOffset === null && Number.isFinite(msg.offsetMs)) this.setVisualOffset(msg.offsetMs);   // the conductor's Calibrate
        const hNow = this.now({ raw: true }), target = msg.beats + (hNow - this.sharedHeard(msg.t)) * msg.bpm / 60;
        shared.msgs++; shared.lastMsg = { t: msg.t, at: epochNow(), confidence: msg.confidence, state: msg.state };
        const bpb = msg.bpb > 0 ? msg.bpb : settings.bpb;
        if (bpb !== settings.bpb) settings.bpb = bpb;
        // the bar: this page's oneAt so that bar and beat-in-bar read as the publisher's
        if (Number.isInteger(msg.bar) && Number.isInteger(msg.beatInBar)) this.oneAt = Math.floor(msg.beats) - msg.bar * bpb - (msg.beatInBar - 1);
        if (!shared.model) {   // the first message: the flywheel starts on it
          shared.model = { T0: hNow, B0: target, bpm: msg.bpm }; shared.pending = 0; shared.slewAt = hNow; shared.lastErrMs = 0;
          settings.bpm = Math.round(msg.bpm * 100) / 100;
          this.sharedSetState('locked', hNow);
          return;
        }
        // the tempo locks at once (beats continuous now); the phase error slews, or jumps when over ¼ beat
        const m = shared.model, now = m.B0 + (hNow - m.T0) * m.bpm / 60;
        shared.model = { T0: hNow, B0: now, bpm: msg.bpm };
        settings.bpm = Math.round(msg.bpm * 100) / 100;
        const err = target - now;
        shared.lastErrMs = err * 60 / msg.bpm * 1000;
        this.sharedSetState('locked', hNow);
        if (Math.abs(err) <= SHARED_SLEW_MAX) { shared.pending = err; return; }
        shared.model.B0 = target; shared.pending = 0;
        this.sharedLogJump(hNow, 'shared', 'shared', now, target);
      },
      // a jump or hand fix on the conductor: the same jump here, at the publisher's time (so a flip lands on the same bar line)
      sharedJump(msg) {
        if (!shared.model || !Number.isFinite(msg.toBeats) || !Number.isFinite(msg.t)) return;
        const th = this.sharedHeard(msg.t), m = shared.model, from = m.B0 + (th - m.T0) * m.bpm / 60;
        shared.model = { T0: th, B0: msg.toBeats, bpm: m.bpm }; shared.pending = 0; shared.jumpsIn++;
        this.sharedLogJump(th, msg.kind || 'shared', msg.origin ? 'shared:' + msg.origin : 'shared', from, msg.toBeats);
      },
      sharedLogJump(at, kind, origin, from, to) {
        const jump = { type: 'jump', at, kind, fromBeats: from, toBeats: to, origin };
        this.jumps.push(jump);
        if (this.jumps.length > JUMPS_KEPT) this.jumps.shift();
        if (this.playing) this.sharedRebook();
        return jump;
      },
      // once per schedule(): lost after SHARED_LOST_MS without a message; the pending phase error slews
      sharedTick() {
        const m = shared.model;
        if (!m) return;
        const hNow = this.now({ raw: true });
        if (shared.lastMsg && epochNow() - shared.lastMsg.at > SHARED_LOST_MS) this.sharedSetState('free-run', hNow);
        if (shared.slewAt === null) shared.slewAt = hNow;
        const dt = Math.max(0, hNow - shared.slewAt); shared.slewAt = hNow;
        if (shared.pending) {
          const lim = SHARED_SLEW * dt * m.bpm / 60, step = Math.max(-lim, Math.min(lim, shared.pending));
          m.B0 += step; shared.pending -= step;
          if (Math.abs(shared.pending) < 1e-9) shared.pending = 0;
        }
      },
      // the page's patterns on the shared sixteenths, as on line; a step the slew moved into the past is skipped (never late)
      sharedSchedule() {
        this.sharedTick();
        if (!shared.model || !this.ctx) return;
        const ct = this.ctx.currentTime;
        if (shared.step === null) {
          const b = this.sharedBeats(ct + QUANTUM);
          if (b < 0) return;
          shared.step = Math.floor(b * 4) + 1;
        }
        for (let guard = 0; guard < 512; guard++) {
          const t = this.sharedTime(shared.step / 4);
          if (!Number.isFinite(t)) break;
          if (t <= shared.lastBooked + NO_DOUBLE || t < ct) { if (t < ct) shared.skipped++; shared.step++; continue; }
          if (t >= ct + this.bookAhead()) break;
          this.queueLineStep(shared.step, t); shared.lastBooked = t; shared.step++;
        }
        const old = ct - 1;
        this.hits = this.hits.filter(h => h.time > old);
        if (this.booked.length && this.booked[0].time < old) this.booked = this.booked.filter(c => c.time > old);
      },
      sharedRebook() {
        const ct = this.ctx.currentTime, lastKept = this.dropFuture(ct);
        shared.lastBooked = lastKept;
        const b = this.sharedBeats(ct + QUANTUM);
        if (b < 0) { shared.step = null; return; }
        let s = Math.floor(b * 4) + 1;
        for (let guard = 0; guard < 64; guard++) {
          const t = this.sharedTime(s / 4);
          if (t > ct + QUANTUM && t - lastKept >= NO_DOUBLE) break;
          s++;
        }
        shared.step = s;
        this.schedule();
      },
      // the conductor's pot row 1 (see the header): 8 values 0..1, null until known; knob(n) for n 1-8
      get knobs() { return shared ? shared.knobs.slice() : new Array(KNOBS).fill(null); },
      // ?clock=shared: the conductor's latest levels message and its age (ms), for audio-in's 'shared' source only
      get sharedLevels() { return shared && shared.levels ? { msg: shared.levels, ageMs: epochNow() - shared.levelsAt, n: shared.levelsIn } : null; },
      // a conductor wall time (ms) -> this page's audio time (s), raw: for a kick's own time (?audio=shared)
      heardAt(te) { return shared && this.ctx && Number.isFinite(te) ? this.sharedHeard(te) : null; },
      knob(n) { return shared && Number.isInteger(n) && n >= 1 && n <= KNOBS ? shared.knobs[n - 1] : null; },
      // the conductor's faders (controls, stage 3): 8 positions 0..1, null until known; fader(n) for n 1-8
      get faders() { return shared ? shared.faders.slice() : new Array(KNOBS).fill(null); },
      fader(n) { return shared && Number.isInteger(n) && n >= 1 && n <= KNOBS ? shared.faders[n - 1] : null; },
      // the beat knob's gain (see the header): 1 until knob n is known, 0 at the bottom, 3 at the top
      beatGain(n) { return beatGain(shared && Number.isInteger(n) && n >= 1 && n <= KNOBS ? shared.knobs[n - 1] : null); },
      get sharedState() {
        if (!shared) return null;
        return { state: shared.state, msgs: shared.msgs, jumpsIn: shared.jumpsIn, lost: shared.lost, skipped: shared.skipped,
          lastErrMs: shared.lastErrMs === null ? null : +shared.lastErrMs.toFixed(3), bpm: shared.model ? shared.model.bpm : null, states: shared.stateLog.slice(-16),
          offsetMs: this.offsetMs, offsetFrom: shared.fixedOffset !== null ? 'url' : 'publisher', link: shared.link ? shared.link.state : null };
      },

      // ---------- the line source (#173, PR 3b) ----------
      lineStart() {
        line.step = null; line.lastBooked = -Infinity;
        const go = lib => {
          if (!this.playing) return;
          if (!line.tracker) line.tracker = opts.tracker || lib.createTracker(opts.trackerOptions || {});
          if (!line.ours) line.ours = line.tracker;
          line.seenJumps = line.tracker.jumps.length;
          if (useTimers && !this.timer) this.timer = setInterval(() => this.schedule(), 25);
          if (opts.lineFeed) { line.status = 'feeding'; return; }   // tests push frames with lineFrame()
          if (line.input) this.attachInput(line.input);
          else {
            line.status = 'waiting';
            setTimeout(() => { if (this.playing && !line.input) this.openLineInput(); }, LINE_OWN_INPUT_MS);
          }
        };
        this.timer = 0;
        if (opts.tracker) { go(null); return; }
        const lib = trackerLibSync();
        if (lib) { go(lib); return; }
        line.status = 'loading';
        trackerLib().then(go, e => { line.status = 'error'; line.error = String((e && e.message) || e); warnOnce('tracker', 'line source: ' + line.error); });
      },
      // the input the tracker listens to: audio-in hands over its line/mic stream source; else openLineInput()
      attachInput(node) {
        if (!line || !node) return false;
        line.input = node;
        if (!this.ctx || !line.tracker || opts.lineFeed) return true;   // connected when the tracker is ready
        if (line.node) { try { node.connect(line.node); } catch (e) {} return true; }
        const lib = root.ClockTracker || trackerLibSync();
        if (!lib || !this.ctx.audioWorklet || typeof root.AudioWorkletNode !== 'function') {
          line.status = 'error'; line.error = 'AudioWorklet is not available'; warnOnce('worklet', 'line source: ' + line.error);
          return false;
        }
        line.status = 'starting';
        this.ctx.audioWorklet.addModule(lib.workletUrl()).then(() => {
          const w = line.node = new root.AudioWorkletNode(this.ctx, 'clock-tracker', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
          w.port.onmessage = e => this.lineFrame(e.data);
          const sink = this.ctx.createGain(); sink.gain.value = 0; w.connect(sink); sink.connect(this.ctx.destination);   // keeps it pulled, silent
          line.input.connect(w); line.status = 'listening';
        }).catch(e => { line.status = 'error'; line.error = String((e && e.message) || e); warnOnce('worklet', 'line source: ' + line.error); });
        return true;
      },
      // ?in=<label substring> (opts.inputLabel in tests): that input by deviceId, no chooser; no match (or no ?in=):
      // the browser's default input, as before, with a warning (line.device says what was opened)
      openLineInput() {
        const md = root.navigator && root.navigator.mediaDevices;
        const gum = opts.getUserMedia || (md && md.getUserMedia ? c => md.getUserMedia(c) : null);
        const enumerate = opts.enumerateDevices || (md && md.enumerateDevices ? () => md.enumerateDevices() : () => Promise.resolve([]));
        if (!gum) { line.status = 'error'; line.error = 'getUserMedia is not available'; return Promise.resolve(); }
        const CLEAN = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
        const want = opts.inputLabel !== undefined ? opts.inputLabel : queryParam('in');
        const pick = async () => {
          if (!want) return null;
          let devs = await enumerate();
          if (devs.length && devs.every(d => !d.label)) {   // labels stay empty until the page has mic permission once
            const s = await gum({ audio: CLEAN }); try { s.getTracks().forEach(t => t.stop()); } catch (e) {}
            devs = await enumerate();
          }
          const d = pickInput(devs, want);
          if (!d) warnOnce('in', `line source: no audio input matches "${want}" (inputs: ${devs.filter(x => x.kind === 'audioinput').map(x => x.label || '?').join(', ') || 'none'}); using the default input`);
          return d;
        };
        return pick().then(d => {
          line.device = { wanted: want || null, label: d ? d.label : null, deviceId: d ? d.deviceId : null, matched: !!d };
          return gum({ audio: d ? { deviceId: { exact: d.deviceId }, ...CLEAN } : CLEAN });
        }).then(s => { if (!line.input) this.attachInput(this.ctx.createMediaStreamSource(s)); })
          .catch(e => { line.status = 'error'; line.error = String((e && e.message) || e); warnOnce('input', 'line source: ' + line.error); });
      },
      // one analysis frame { t, flux, bands } (from the worklet, or a test): the tracker steps, its jumps rebook
      lineFrame(f) {
        if (!line || !line.tracker || !f) return;
        const tr = line.tracker;
        if (line.ours && line.ours !== tr) line.ours.push(f);   // a picked beat source: ours keeps listening underneath
        tr.push(f);
        for (const fn of line.taps) { try { fn(f); } catch (e) { warnOnce('tee', 'onTrackerFrame listener: ' + ((e && e.message) || e)); } }
        if (f.rise) for (const r of f.rise) { line.rises.push(r); if (line.rises.length > 4096) line.rises.shift(); }   // the rise probe (3c truths)
        // D4: a booked hold release lands at its bar line: back to the estimate's octave, the hold cleared
        const rel = line.holdRelease;
        if (rel && this.lineBeats(f.t) >= rel.atBeats) {
          const from = this.lineBeats(f.t);
          line.hold = null; line.holdRelease = null;
          if (tr.octaveLock) {   // (the tracker's own fix (c) may have let it go already: then nothing to do)
            tr.scaleTempo(rel.factor, f.t); if (tr.setOctaveLock) tr.setOctaveLock(null);
            const jump = { type: 'jump', at: f.t, kind: 'octave', fromBeats: from, toBeats: this.lineBeats(f.t), origin: rel.origin, release: rel.kind };
            this.jumps.push(jump);
            if (this.jumps.length > JUMPS_KEPT) this.jumps.shift();
            if (this.ctx && this.playing) this.lineRebook();
          }
        }
        this.lineTakeJumps();
        const L = line.stateLog;
        if (!L.length || L[L.length - 1].state !== tr.state) { L.push({ t: f.t, state: tr.state }); if (L.length > 256) L.shift(); }
      },
      // the model's own jumps (the tracker's, or the picked source's) into the clock's log, each rebooked
      lineTakeJumps() {
        const tr = line.tracker;
        while (line.seenJumps < tr.jumps.length) {   // counted before the rebook: lineRebook -> schedule() comes back here
          const j = tr.jumps[line.seenJumps++];
          const jump = { type: 'jump', at: j.at, kind: j.kind, fromBeats: j.fromBeats + line.offset, toBeats: j.toBeats + line.offset, origin: j.origin || 'tracker' };
          this.jumps.push(jump);
          if (this.jumps.length > JUMPS_KEPT) this.jumps.shift();
          if (this.ctx && this.playing) this.lineRebook();   // #95 MUST 2: tracker jumps rebook like hand fixes
        }
      },
      // the next bar line after model beat b, in model beats (the picked source's bar-line jumps and flips)
      lineNextBar(b) {
        const bpb = settings.bpb || 4, x = b + line.offset;
        return this.oneAt + (Math.floor((x - this.oneAt) / bpb + 1e-9) + 1) * bpb - line.offset;
      },
      // beatd's beat sources (see the header): every message is kept (the last per id); the picked one steers
      sourceMessage(m) {
        if (!line || !m || m.type !== 'source' || typeof m.id !== 'string' || !this.ctx) return false;
        if (![m.t, m.beats, m.bpm, m.confidence].every(Number.isFinite) || !(m.bpm > 0)) return false;
        const now = this.now({ raw: true }), s = { t: now - (epochNow() - m.t) / 1000, beats: m.beats, bpm: m.bpm, conf: m.confidence, state: m.state, at: now };
        if (line.sources.size >= 32 && !line.sources.has(m.id)) return false;
        line.sources.set(m.id, s);
        if (line.ext && line.extId === m.id && line.tracker === line.ext) { line.ext.source(s, now); this.lineTakeJumps(); }
        return true;
      },
      // the user's pick (the conductor, when it lands on a bar line): follow source id, or 'ours' again
      useSource(id, o = {}) {
        if (!line) return null;
        const origin = o.origin;
        if (!FIX_ORIGINS.includes(origin)) {
          this.fixRejected.push({ at: this.ctx ? this.now({ raw: true }) : null, kind: 'source', origin: origin === undefined ? null : origin });
          if (this.fixRejected.length > JUMPS_KEPT) this.fixRejected.shift();
          return null;
        }
        const prev = line.ext ? line.extId : 'ours';
        if (typeof id !== 'string' || id === prev || !this.ctx || !this.playing || !line.ours) return null;
        const lib = id === 'ours' ? null : (opts.extLib || extLibSync());
        if (id !== 'ours' && (!lib || typeof lib.createExtModel !== 'function')) { warnOnce('ext', 'beat source: clock-ext.js is not loaded'); return null; }
        const at = this.now({ raw: true }), from = this.baseBeats(at), leaving = line.tracker;
        // the hand's state of the model it leaves stays behind: hand-held mode, the octave hold, a booked flip or release
        if (leaving && leaving.held && leaving.handHold) leaving.handHold(false, at, 'source');
        if (leaving === line.ours && line.hold && leaving.octaveLock && leaving.scaleTempo) {   // ours listens on at its own octave
          leaving.scaleTempo(line.hold.kind === 'x2' ? 0.5 : 2, at); if (leaving.setOctaveLock) leaving.setOctaveLock(null);
        }
        line.hold = null; line.holdRelease = null; line.flipPending = null;
        if (id === 'ours') {
          line.ext = null; line.extId = null; line.tracker = line.ours;
          const ob = line.ours.hasModel === false ? NaN : line.ours.beatsAt(at) + line.offset;
          if (from >= 0 && Number.isFinite(ob)) line.offset += Math.round(from - ob);   // the whole beat count stays
        } else {
          line.ext = lib.createExtModel({ t: at, beats: from >= 0 ? from - line.offset : 0, bpm: settings.bpm || 120, id, nextBar: b => this.lineNextBar(b) });
          line.extId = id; line.tracker = line.ext;
          const s = line.sources.get(id);
          if (s) { line.ext.source(s, at); line.ext.align(at); }
          line.ext.jumps.length = 0;   // the pick is the one jump (below)
        }
        line.seenJumps = line.tracker.jumps.length;
        const to = this.baseBeats(at);
        const jump = { type: 'jump', at, kind: 'source', fromBeats: from, toBeats: to, origin, source: id, prev };
        this.jumps.push(jump);
        if (this.jumps.length > JUMPS_KEPT) this.jumps.shift();
        this.lineRebook();
        return jump;
      },
      get beatSource() { return line ? (line.ext ? line.extId : 'ours') : null; },
      lineBeats(t) {
        const tr = line.tracker;
        if (!tr || tr.hasModel === false) return -1;
        const b = tr.beatsAt(t) + line.offset;
        return Number.isFinite(b) && b >= 0 ? b : -1;
      },
      lineTime(b) { return line.tracker.timeOf(b - line.offset); },
      // book the page's patterns on the tracked sixteenths (from the first lock on), as fileSchedule does on a grid
      lineSchedule() {
        const tr = line.tracker;
        if (!tr || tr.hasModel === false || !this.ctx) return;
        if (tr === line.ext) { tr.tick(this.now({ raw: true })); this.lineTakeJumps(); }   // the picked source: lost check, slew, bar-line jumps
        const ct = this.ctx.currentTime;
        if (line.step === null) {
          if (tr.state === 'acquire') return;
          const b = this.lineBeats(ct + QUANTUM);
          if (b < 0) return;
          line.step = Math.floor(b * 4) + 1;
        }
        for (let guard = 0; guard < 512; guard++) {
          const t = this.lineTime(line.step / 4);
          if (!Number.isFinite(t)) break;
          if (t <= line.lastBooked + NO_DOUBLE) { line.step++; continue; }   // the grid sped up under a booked step: never twice
          if (t >= ct + this.bookAhead()) break;
          if (t < ct) { this.late++; this.lateMaxMs = Math.max(this.lateMaxMs, (ct - t) * 1000); }
          this.queueLineStep(line.step, t); line.lastBooked = t; line.step++;
        }
        if (tr.bpm > 0) settings.bpm = Math.round(tr.bpm * 100) / 100;   // page code that reads settings.bpm sees the tempo
        const old = ct - 1;
        this.hits = this.hits.filter(h => h.time > old);
        if (this.booked.length && this.booked[0].time < old) this.booked = this.booked.filter(c => c.time > old);
      },
      queueLineStep(step, time) {
        const n = settings.bpb * 4, inBar = (((step - 4 * this.oneAt) % n) + n) % n;
        for (const lane of LANES) {
          if (settings[lane][inBar % 16] !== 'x') continue;
          const vel = inBar === 0 ? 1 : 0.7;
          const hit = hitStep ? { type: 'hit', lane, time, vel, step } : { type: 'hit', lane, time, vel };
          this.hits.push(hit); this.logHit(hit);
          if (settings.click) this.click(lane, time, vel);   // the ear check (?click=1): clicks on the tracked beats
        }
      },
      // after a jump (tracker or hand): drop what was booked ahead, book again from the first sixteenth after
      // currentTime + one quantum (≥ 20 ms after the last click left sounding)
      lineRebook() {
        const ct = this.ctx.currentTime, lastKept = this.dropFuture(ct);
        line.lastBooked = lastKept;
        const b = this.lineBeats(ct + QUANTUM);
        if (b < 0) { line.step = null; return; }
        let s = Math.floor(b * 4) + 1;
        for (let guard = 0; guard < 64; guard++) {
          const t = this.lineTime(s / 4);
          if (t > ct + QUANTUM && t - lastKept >= NO_DOUBLE) break;
          s++;
        }
        line.step = s;
        this.schedule();
      },
      // restart (#188, 10 Nov sitting): the clock's tracker is replaced by a fresh one, as at start, so a wrong octave
      // hold, a bad tap tempo, the side and the tempo all start over without a page reload. Command layer only: the
      // tracker's code is unchanged. The worklet and its input stay connected (lineFrame feeds whatever line.tracker is
      // now), the onTrackerFrame listeners (the conductor's shadow) are kept, booked hits ahead are dropped, and the
      // clock re-acquires. Not a jump (nothing rewinds in the jump log); the caller logs it as a fix.
      lineRestart(origin, at) {
        if (line && line.ext && line.tracker === line.ext) {   // on a picked source: its hand state starts over, ours too
          const lib = opts.tracker ? null : (root.ClockTracker || trackerLibSync());
          if (lib && typeof lib.createTracker === 'function') line.ours = lib.createTracker(opts.trackerOptions || {});
          line.ext.restart(at);
          line.offset = Math.round(line.offset); line.flipPending = null; line.hold = null; line.holdRelease = null; this.taps = [];
          line.seenJumps = line.ext.jumps.length;
          const s = line.sources.get(line.extId);
          if (s) { line.ext.source(s, at); this.lineTakeJumps(); }
          if (this.ctx) this.lineRebook();
          return { type: 'restart', at, kind: 'restart', origin, source: line.extId };
        }
        if (!line || !line.tracker || opts.tracker) return null;   // an injected tracker (tests) cannot be made again
        const lib = root.ClockTracker || trackerLibSync();
        if (!lib || typeof lib.createTracker !== 'function') return null;
        line.tracker = lib.createTracker(opts.trackerOptions || {}); line.ours = line.tracker;
        line.seenJumps = 0; line.offset = 0; line.flipPending = null; line.hold = null; line.holdRelease = null; this.oneAt = 0; this.taps = [];
        if (this.ctx) line.lastBooked = this.dropFuture(this.ctx.currentTime);
        line.step = null;
        return { type: 'restart', at, kind: 'restart', origin };
      },
      // hand fixes on line (authority table in the header): the tracker keeps listening underneath
      lineFix(kind, arg, origin, at, from) {
        const r = this.lineFixInner(kind, arg, origin, at, from), tr = line.tracker;
        // hand-held mode: an accepted tap, flip, nudge or set-1 confirms the beat (enters hold, or re-anchors it); while
        // held it re-anchors with auto-hold off too (#244: a hand fix re-arms the one re-centre)
        if ((autoHold || (tr && tr.held)) && r && !r.rejected && HOLD_ON_FIX.includes(kind) && tr && tr.handHold) tr.handHold(true, at, kind);
        return r;
      },
      lineFixInner(kind, arg, origin, at, from) {
        const tr = line.tracker;
        if (!tr || tr.hasModel === false) return null;
        let to = from;
        if (kind === 'hold') {   // hand-held mode on / off (a toggle); not a jump, nothing rebooks
          if (!tr.handHold) return null;
          const on = !tr.held;
          if (!tr.handHold(on, at, 'hold')) return null;
          return { type: 'fix', at, kind: 'hold', on, origin };
        }
        if (kind === 'flip') {   // scheduled in the tracker: the jump (origin kept) is logged and rebooked by lineFrame
          if (!tr.flip) return null;
          if (autoHold && tr.handHold) tr.handHold(true, at, 'flip');   // hand-held mode first: it drops a booked tracker jump, so the flip is never refused
          const s = tr.flip(at, origin);
          if (!s) return null;
          const pending = { type: 'flip-scheduled', at, kind, atBeats: s.atBeat + line.offset, origin };
          line.flipPending = pending;
          return pending;
        }
        if (kind === 'nudge') {
          const d = (Number(arg) || 0) / 1000 * (tr.bpm || settings.bpm) / 60;
          line.offset += d; to = from + d;
        } else if (kind === 'x2' || kind === 'half') {
          // D4 (#188, the user 10 Nov): a second press of the held key releases the hold. The tempo goes back to the
          // octave it had before the press (the estimate's) at the next bar line, as jump { kind: 'octave', origin }
          // (beats continuous there: forward only). The hold this key set is cleared with setOctaveLock(null).
          if (line.hold && line.hold.kind === kind && tr.octaveLock) {
            if (line.holdRelease) return null;   // already booked for the bar line
            const bpb = settings.bpb || 4, atBeats = this.oneAt + (Math.floor((from - this.oneAt) / bpb + 1e-9) + 1) * bpb;
            line.holdRelease = { type: 'release-scheduled', at, kind, atBeats, origin, factor: kind === 'x2' ? 0.5 : 2 };
            return { ...line.holdRelease };
          }
          tr.scaleTempo(kind === 'x2' ? 2 : 0.5, at);   // beats continuous at `at`, octave locked
          line.hold = { kind, at, origin }; line.holdRelease = null;
        } else if (kind === 'setOne') {
          this.oneAt = Math.round(from);
        } else if (kind === 'reset') {
          line.offset -= Math.floor(from); this.oneAt = 0; to = from - Math.floor(from);
        } else if (kind === 'tap') {
          // D4 (the user 10 Nov 20:27): 1 to 3 taps move the beat only (phase, at the tracker's tempo). From 4 taps on
          // (the last TAPS_LINE_KEPT, less than TAP_GAP s apart) the tempo is the slope of a least-squares line of tap
          // time against tap number, the phase that line at the last tap: human jitter averages out. Only a missed or
          // a doubled tap (an interval more than TAP_OFF_MAX from the median) changes nothing and comes back as a
          // rejected fix { kind: 'tap', rejected: 'uneven', tapError, spreadPct } (the page flashes red); the count
          // starts again from this tap. A tap set sets tempo and phase and clears the octave hold
          if (this.taps.length && at - this.taps[this.taps.length - 1] > TAP_GAP) this.taps = [];
          this.taps.push(at); if (this.taps.length > TAPS_LINE_KEPT) this.taps.shift();
          const n = this.taps.length;
          let bpm = tr.bpm || settings.bpm, clears = false, tAt = at, tapSet = null;
          if (n >= TAPS_EVEN) {
            const iv = this.taps.slice(1).map((t, i) => t - this.taps[i]);
            const sorted = iv.slice().sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
            let worst = 0, off = 0;
            for (const d of iv) { const e = med > 0 ? Math.abs(d - med) / med : Infinity; if (!(e <= worst)) { worst = e; off = d - med; } }
            if (!(worst <= TAP_OFF_MAX)) {
              this.taps = [at];
              return { type: 'fix', at, kind: 'tap', rejected: 'uneven', tapError: off > 0 ? 'missed' : 'double',
                spreadPct: +(100 * worst).toFixed(1), taps: n, origin };
            }
            const mx = (n - 1) / 2, my = this.taps.reduce((s, t) => s + t, 0) / n;
            let sxx = 0, sxy = 0;
            this.taps.forEach((t, k) => { sxx += (k - mx) * (k - mx); sxy += (k - mx) * (t - my); });
            const slope = sxy / sxx;
            if (!(slope > 0)) return null;
            bpm = Math.max(30, Math.min(300, 60 / slope)); clears = true;
            tAt = my + slope * (n - 1 - mx);   // the line at the last tap
            tapSet = { taps: n, tapBpm: +bpm.toFixed(2) };
          }
          line.offset = Math.round(line.offset);   // the tap lands a whole beat; an earlier nudge's fraction goes
          tr.tap({ t: tAt, bpm });
          if (clears) { if (tr.setOctaveLock) tr.setOctaveLock(null); line.hold = null; line.holdRelease = null; }
          to = this.lineBeats(at);
          if (tapSet) {
            this.lineRebook();
            const jump = { type: 'jump', at, kind, fromBeats: from, toBeats: to, origin, ...tapSet };
            this.jumps.push(jump);
            if (this.jumps.length > JUMPS_KEPT) this.jumps.shift();
            return jump;
          }
        } else return null;
        this.lineRebook();
        const jump = { type: 'jump', at, kind, fromBeats: from, toBeats: to, origin };
        this.jumps.push(jump);
        if (this.jumps.length > JUMPS_KEPT) this.jumps.shift();
        return jump;
      },
      // a read-only tee of the tracker's input (#188 R3): fn gets every analysis frame the tracker gets, in order, after it;
      // the conductor page feeds a shadow ClockTracker that never sees fix(). → an unsubscribe function, or null off line
      onTrackerFrame(fn) {
        if (!line || typeof fn !== 'function') return null;
        line.taps.push(fn);
        return () => { const i = line.taps.indexOf(fn); if (i >= 0) line.taps.splice(i, 1); };
      },
      // __qa.tracker (#95 SHOULD 8): null on other sources
      // the QA truths' view of the line source (3c, experiments/clock-truth.html): the rise probe's times and the tracker
      get lineProbe() { return line ? { rises: line.rises, tracker: line.tracker, delayMs: lineDelayMs() } : null; },
      // auto-hold (see AUTO_HOLD_DEFAULT): v true / 'on' / 1 sets it, false / 'off' / 0 clears it, nothing toggles. A change
      // returns and logs (settingLog) { type: 'setting', kind: 'autoHold', on, at, origin }; no change returns null
      setAutoHold(v, origin) {
        const on = v === undefined || v === null ? !autoHold : (v === true || v === 'on' || v === 1);
        if (on === autoHold) return null;
        autoHold = on;
        const rec = { type: 'setting', kind: 'autoHold', on, at: this.ctx ? this.now({ raw: true }) : null, origin };
        this.settingLog.push(rec);
        if (this.settingLog.length > JUMPS_KEPT) this.settingLog.shift();
        return rec;
      },
      get autoHold() { return autoHold; },
      // read-only, for the conductor's corrections panel (17 Nov): which key holds the octave (line.hold), a release
      // booked for the bar line, a flip booked in the tracker, the set-1 beat, the taps in the current run. Copies only:
      // nothing here changes the clock. null off line
      get handState() {
        if (!line) return null;
        const sc = line.tracker && line.tracker.scheduled;
        return { octaveHold: line.hold ? { ...line.hold } : null, holdRelease: line.holdRelease ? { ...line.holdRelease } : null,
          flipDue: !!(sc && sc.kind === 'flip'), oneAt: this.oneAt, taps: this.taps.length };
      },
      // read-only (Saturday brief task 3): the node the line clock listens to, for the conductor's recording; null off
      // line or before the input is open
      get lineInputNode() { return line ? line.input || null : null; },
      get trackerState() {
        if (!line) return null;
        const s = line.tracker && line.tracker.snapshot ? line.tracker.snapshot() : { state: 'acquire', confidence: 0, octaveLock: null, bpm: 0, tapped: false, lastJump: null };
        return { ...s, source: line.ext ? line.extId : 'ours', autoHold, status: line.status, error: line.error, offsetBeats: +line.offset.toFixed(4), states: line.stateLog.slice(-16), device: line.device || null };
      },

      // a keydown from the page: Shift + a hand-fix key → fix(…, { origin: 'fix:key' }); anything else is ignored
      handFixKey(e) {
        if (!e || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return null;
        const tag = e.target && e.target.tagName;
        if (tag === 'TEXTAREA' || (tag === 'INPUT' && e.target.type === 'text')) return null;
        const m = FIX_KEYS[e.code];
        if (!m) return null;
        if (e.preventDefault) e.preventDefault();
        return this.fix(m[0], m[1], { origin: 'fix:key', eventTs: e.timeStamp });
      },
    };
    // the Shift hand-fix keys on the page (clocks the caller drives itself, timers:false, don't listen)
    if (useTimers && opts.keys !== false && typeof root.addEventListener === 'function') root.addEventListener('keydown', e => clock.handFixKey(e));
    if (shared && shared.fixedOffset !== null) clock.setVisualOffset(shared.fixedOffset);
    return clock;
  }

  // events and jumps as one list in time order, for a page's __qa.events
  function qaEvents(clock) {
    return [...(clock.hitLog || clock.events), ...clock.jumps].sort((a, b) => (a.type === 'jump' ? a.at : a.time) - (b.type === 'jump' ? b.at : b.time));
  }

  // the conductor side of ?clock=shared: publishes clock's output on the BroadcastChannel (at most every
  // SHARED_PUBLISH_MS) and every new jump as an event. opts.post(msg) and opts.epochNow() replace the channel and the
  // clock in tests; opts.timers false: the caller calls tick(). Nothing goes out before the clock has beats.
  function publish(clock, opts = {}) {
    let ch = null, link = null, stopped = false;
    let post = opts.post || (typeof root.BroadcastChannel === 'function' ? (ch = new root.BroadcastChannel(SHARED_CHANNEL), m => ch.postMessage(m)) : () => {});
    // the relay socket too (task 2): once the link is loaded every message goes to the channel and the socket
    if (!opts.post && relayWantedHere()) {
      linkLib(L => {
        if (!L || stopped) return;
        link = L.create({ channel: ch || undefined, answerPings: true });
        // a scene's offset report (the owner's call A): the conductor page logs it (pub.onOffset)
        // and beatd's beat sources (docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md task 3): the conductor page shows them (pub.onSource)
        link.onmessage = e => {
          const m = e && e.data;
          if (m && m.type === 'offset-report' && typeof pub.onOffset === 'function') pub.onOffset(m);
          else if (m && m.type === 'source' && typeof pub.onSource === 'function') pub.onSource(m);
        };
        post = m => link.postMessage(m);
      });
    }
    const now = opts.epochNow || epochNowDefault;
    const pub = {
      sent: 0, events: 0, last: -Infinity, timer: 0, seenJumps: clock.jumps ? clock.jumps.length : 0,
      knobs: null, knobsSent: 0, knobsDirty: false, knobsLast: -Infinity, faders: null, fadersSent: 0, fadersDirty: false, fadersLast: -Infinity,
      // the controller's pot row 1: 8 values (0..1 or null); a change goes out at once, or within 50 ms (20 Hz)
      setKnobs(values) {
        const k = knobList(values);
        if (!k || (this.knobs && k.every((x, i) => x === this.knobs[i]))) return false;
        this.knobs = k; this.knobsDirty = true;
        this.sendKnobs();
        return true;
      },
      sendKnobs() {
        const e = now();
        if (!this.knobsDirty || e - this.knobsLast < SHARED_PUBLISH_MS - 1) return null;
        const m = { type: 'knobs', v: 1, t: e, knobs: this.knobs.slice() };
        post(m); this.knobsSent++; this.knobsLast = e; this.knobsDirty = false;
        return m;
      },
      // the controller's faders (controls, stage 3): 8 positions (0..1 or null), as setKnobs
      setFaders(values) {
        const f = knobList(values);
        if (!f || (this.faders && f.every((x, i) => x === this.faders[i]))) return false;
        this.faders = f; this.fadersDirty = true;
        this.sendFaders();
        return true;
      },
      sendFaders() {
        const e = now();
        if (!this.fadersDirty || e - this.fadersLast < SHARED_PUBLISH_MS - 1) return null;
        const m = { type: 'faders', v: 1, t: e, faders: this.faders.slice() };
        post(m); this.fadersSent++; this.fadersLast = e; this.fadersDirty = false;
        return m;
      },
      // a relative knob (controls, stage 3): slot 'A' | 'B', its control 'knob1'-'knob12', the device's steps and the value's change
      step(slot, control, steps, delta) {
        if ((slot !== 'A' && slot !== 'B') || !/^knob([1-9]|1[0-2])$/.test(control) || !Number.isFinite(steps) || !Number.isFinite(delta)) return null;
        const m = { type: 'step', v: 1, t: now(), slot, control, steps, delta };
        post(m); this.steps++;
        return m;
      },
      steps: 0,
      tick() {
        if (this.knobsDirty) this.sendKnobs();   // a change held back by the 20 Hz limit (also before Play)
        if (this.fadersDirty) this.sendFaders();
        if (!clock.ctx || !clock.playing) return null;
        const e = now(), h = clock.now({ raw: true });
        for (; this.seenJumps < clock.jumps.length; this.seenJumps++) {   // every jump and hand fix, as it lands
          const j = clock.jumps[this.seenJumps];
          post({ type: 'jump', v: 1, t: e - (h - j.at) * 1000, kind: j.kind, origin: j.origin || null, fromBeats: j.fromBeats, toBeats: j.toBeats });
          this.events++;
        }
        if (e - this.last < SHARED_PUBLISH_MS - 1) return null;
        const r = clock.read({ raw: true });
        if (!(r.beats >= 0)) return null;
        const ts = clock.trackerState;
        const m = { type: 'clock', v: 1, t: e, beats: r.beats, bpm: r.bpm, phase: r.phase, bar: r.bar, beatInBar: r.beatInBar,
          bpb: clock.settings ? clock.settings.bpb : 4, confidence: r.confidence, state: ts && ts.state ? ts.state : 'locked', offsetMs: clock.visualOffsetMs || 0 };
        if (this.knobs) m.knobs = this.knobs.slice();   // a scene opened later gets them at once
        if (this.faders) m.faders = this.faders.slice();
        post(m); this.sent++; this.last = e;
        return m;
      },
      // the conductor's panic for every scene (panic.js listens): 'blackout' | 'calm' | 'clear', set outright in each window
      panic(mode) {
        if (mode !== 'blackout' && mode !== 'calm' && mode !== 'clear') return null;
        const m = { type: 'panic', v: 1, t: now(), mode };
        post(m); this.panics++;
        return m;
      },
      panics: 0,
      // the slot windows (slot.html, 19 Nov): slot 'A' | 'B' steps its scene by dir (-1 previous, +1 next); scenes ignore it
      slot(slot, dir) {
        if ((slot !== 'A' && slot !== 'B') || (dir !== 1 && dir !== -1)) return null;
        const m = { type: 'slot', v: 1, t: now(), slot, dir };
        post(m); this.slots++;
        return m;
      },
      slots: 0,
      // the controller's scene page (controls, stage 2): button n (1-4) of slot 'A' | 'B' pressed or released
      button(slot, n, down) {
        if ((slot !== 'A' && slot !== 'B') || !(n >= 1 && n <= 4)) return null;
        const m = { type: 'button', v: 1, t: now(), slot, n, down: !!down };
        post(m); this.buttons++;
        return m;
      },
      buttons: 0,
      stop() {
        clearInterval(this.timer); this.timer = 0; stopped = true;
        if (link) { try { link.close(); } catch (err) {} link = null; }
        if (ch) { try { ch.close(); } catch (err) {} ch = null; }
      },
      get link() { return link ? link.state : null; },
      onOffset: null,   // the conductor page: fn(report) for each scene's offset report (an 'offset' log record)
      onSource: null,   // the conductor page: fn(msg) for each beatd source message (the sources panel, 'source' log records)
      // the conductor's levels (levels.js), at most RATE_HZ (30) a second: the object on the channel, binary on the socket
      levelsLast: -Infinity, levelsSent: 0,
      levels(m) {
        if (!m || m.type !== 'levels') return null;
        const e = now();
        if (e - this.levelsLast < 1000 / 30 - 1) return null;
        post(m); this.levelsLast = e; this.levelsSent++;
        return m;
      },
    };
    if (opts.timers !== false) pub.timer = setInterval(() => pub.tick(), SHARED_PUBLISH_MS / 2);
    return pub;
  }

  const api = { create, publish, pickInput, qaEvents, parseGrid, makeWarp, TAU, LANES, BANDS, OFFSET_MIN, OFFSET_MAX, SHARED_CHANNEL, SHARED_LOST_MS, KNOBS, beatGain, BEAT_DEAD_ZONE, BEAT_GAIN_MAX };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Clock = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));   // node's `this` is module.exports
