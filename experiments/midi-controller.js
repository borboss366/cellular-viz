// The controller (docs/CELLULAR_VIZ_BRIEF_NOVATION.md D1–D3; docs/LCXL3_MAC_BRIEF.md Job 2): a Novation Launch Control
// XL 3 in DAW mode drives the clock's hand fixes, and its LEDs and display show the clock. Bytes are the ones checked
// on the hardware on 15 Nov (experiments/lcxl3.map.json, notes/lcxl3-hardware-check.md); a node test keeps the
// constants below equal to the map.
//
// Ports: the input and output whose name contains "DAW" (CoreMIDI: "LCXL3 1 DAW Out" / "LCXL3 1 DAW In"). In DAW mode
// the device's standalone MIDI port is silent (hardware check), so Resolume can't read the device while this holds
// DAW mode. The bridge (the orchestrator's decision, 15 Nov): the 8 faders (ch16 CC 5–12) and pot rows 2 and 3 (ch16 CC
// 21–36) go out unchanged on a virtual output, by default the macOS IAC Driver bus (the first output named "IAC"), and
// Resolume listens to that bus only. The page's own controls (both button rows, pot row 1, Shift) never go out. The
// choice of bus is kept by name in storage (localStorage on the page). ctl.bridge: 'off' (no such port), 'on', or
// 'degraded' (the bus is there but the device isn't connected in DAW Mixer / Control, so nothing reaches it).
// Lower button row (D2), ch1 CC 45–52, 7F press / 00 release:
//   tap · flip · ÷2 · ×2 · nudge −10 · nudge +10 · set 1 · restart (fires after a 1 s hold; its LED flashes red while
//   held, a release before 1 s does nothing). ÷2 / ×2 pressed again release the hold (clock.js D4, not here).
// Every press is clock.fix(kind, arg, { origin: 'fix:controller', eventTs }) with the MIDI event's timeStamp (the
// performance.now() clock, as a key's). Upper row (hand-held mode, docs/CELLULAR_VIZ_BRIEF_HOLD.md), ch1 CC 37 and 38:
// button 1 = hold (clock.fix('hold'), a toggle; LED green while held, amber while held and holdSuspect, dark when not
// held), button 2 = auto-hold (opts.toggleAutoHold(origin) when the page keeps the choice, else
// clock.fix('autoHold'); LED green when on, dark when off). The two slot windows (19 Nov; one half of the device per
// slot, the user 20 Nov 15:47): upper buttons 3 / 4 (CC 39 / 40) = slot A previous / next, 7 / 8 (CC 43 / 44) = slot
// B previous / next, each press opts.onSlot('A' | 'B', -1 | 1) (the conductor sends it on the shared clock's channel,
// Clock.publish slot()); no clock fix, no LED. Upper buttons 5 / 6 (CC 41 / 42) = the previous / next beat source (the
// user, 27 Nov; beat sources task 3): each press opts.onSource(-1 | 1), lit yellow / orange with the ring SysEx while the
// page gives onSource (the audition page reads the same two buttons when it is open); Shift is not used yet; the faders
// and pot rows 2–3 go to the bridge.
// Pot row 1 (ch16 CC 13–20, absolute 0–127; the fix list, 19 Nov 22:00): the page's own knobs, never bridged. Each
// value is kept in ctl.knobs (8 entries, 0..1 = value / 127, null until that pot moves) and handed to
// opts.onKnob(n 1–8, value, all 8); the conductor publishes them to the scenes on the shared clock (clock.js
// Clock.publish setKnobs, a scene reads clock.knob(n)). Absolute is the device's default for row 1 (hardware check);
// nothing here switches it.
// Faders (the stage window, docs/CELLULAR_VIZ_BRIEF_STAGE_WINDOW.md; ch16 CC 5-12, absolute 0-127): still bridged
// unchanged, every one of them, and also kept in ctl.faders (8 entries, the raw 0..127, null until that fader moves)
// and handed to opts.onFader(n 1-8, raw, all 8), with or without a bus. The page picks the ones it mixes with (the
// conductor: fader 1 = slot A's level, 5 = slot B's; conductor.mjs). The device reports a fader only when it moves.
// LEDs (D3), from the page's own read() and trackerState, diffed, at most 20 Hz: the tap button lights in the first
// quarter of each beat, green locked / amber acquiring / red free-run (steady before the first lock: no beats to
// flash on), dark with no tracker. The beat flashes are booked ahead with MIDIOutput.send(bytes, timestamp): Chrome
// slows the timer to ~1 Hz when the window is covered (Resolume in front; seen 15 Nov), so each tick books every beat
// up to twice the longest recent tick gap ahead (150 ms … 1.1 s). A rejected tap flashes it
// red for 0.6 s. Display (SysEx only; without SysEx the LEDs still work): line 1 BPM + state, line 2 confidence +
// the last fix, on the stationary target 35h.
// The Mode button opens the device's Mode Select page: the buttons then pick Custom Modes (ch7 CC30 ≠ 1, 2) and send
// no CCs, and only Mode closes it. On such a report this sets DAW Mixer back (ch7 CC30 1), the lamp says degraded and
// the display "PRESS MODE". Hot-plug: every statechange re-resolves the ports by name; a new output gets DAW mode, the mode query and
// every LED and display line again (the device powers up in standalone mode). stop() (the page's pagehide) cancels the
// display, darkens the LEDs and sends DAW mode off.
// Encoder LEDs (the user, 20 Nov: "highlight the active knobs on the controller"): pot row 1's eight rings show which
// knobs the slot windows' scenes use: slot A's active knobs blue, slot B's orange, the rest dark. ctl.setControls(bySlot)
// takes the conductor's latest controls per slot ({ A: { controls: [{ knob, name }] }, B: ... }, slot.js's controls
// messages); each ring is SysEx F0 00 20 29 02 15 01 53 <cc> R G B F7 (Programmer's Reference v1.0, RGB 0-127), sent
// only when its colour changes: on setControls, on a fresh output (connect, replug) and after the Mode Select page.
// No SysEx, or a send that throws: logged once (opts.log, else console.warn), the knobs and the clock carry on.
// The scene-change buttons (the user, 20 Nov Mac session): upper 3 / 4 and 7 / 8 (SLOT_CCS, CC 39 / 40 / 43 / 44) are a
// steady purple (SLOT_BUTTON_RGB) with the same SysEx, in the same batch as the rings; dark on stop. Rings verified on
// the LCXL3 on 20 Nov (Mac session 4: knobs 1-3 blue, 5 orange, the rest dark).
//
//   const ctl = MidiController.create({ clock, navigator, lastFix: () => 'tap', onStatus: s => ... });
//   ctl.start()  → Promise; asks requestMIDIAccess({ sysex: true }), else without SysEx, else status 'no-midi'
//   ctl.stop()   → leaves DAW mode (safe to call twice)
//   ctl.status   → 'off' | 'no-midi' | 'no-device' | 'connected' | 'mode-select'; ctl.sysex → boolean
//   ctl.bridge   → 'off' | 'on' | 'degraded' (opts.onBridge(state, portName)); ctl.bridgePort → its name or null
//   ctl.faders   → 8 raw fader values (0..127, null until moved); opts.onFader(n, raw, all) on each move
//   ctl.bridgePorts() → the outputs the bridge may use (every output but the device's); ctl.setBridgePort(name)
// Panic (the user, 3 Dec; notes/mac-session-2026-12-02.md "the panic buttons"): Record (ch1 CC 118) = blackout, Play
// (CC 116) = calm, each press opts.onPanic(mode) and nothing on release. The page owns the toggle: the conductor's
// panic(mode) (the same path as its B / ` / Clear) clears when that mode is already on and switches when the other one
// is. The LEDs follow opts.panicMode() (the page's current 'blackout' | 'calm' | 'clear', wherever it was set) on every
// tick: Record red while blackout, Play green while calm, else dark; dark on stop. Without onPanic both stay untouched.
//   ctl.panic → the mode the LEDs last showed ('clear' until the page reports one)
// The lower row's two pages (controls, stage 2; docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "The buttons"), only on a page that
// gives opts.onSceneButton (the conductor): Page up (ch1 CC 106) = the beat page, the hand fixes above, byte for byte as
// before; Page down (CC 107) = the scene page: lower buttons 1-4 are slot A's scene's, 5-8 slot B's, each press and
// release opts.onSceneButton(n 1-8, down) and never a clock fix. The beat page at start; the page is kept in storage
// (PAGE_KEY), so a reload keeps it. The lit page button (white) says which page is on, and the display names it for
// PAGE_SHOW_MS. A page change lets go of what a held lower button holds (a scene button gets its release, a restart
// being held is dropped). On the scene page a button lights in its slot's colour (setControls' buttons, slot.js):
// dim when something is on it, full while a switch on it is on, dark with nothing (SysEx RGB; without SysEx the
// palette's blue / orange and white for on).
//   ctl.page → 'beat' | 'scene'
// Relative knobs (controls, stage 3; docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "Positions"), only on a page that gives
// opts.onStep (the conductor): on a fresh output the three knob rows go relative (B6 45 / 48 / 49 7F; verified on the
// hardware, row 1 15 Nov, rows 2 and 3 11 Dec), and back to absolute on stop. The device then sends steps, never a
// position: ch16 CC 77-84 (row 1), 85-92 (row 2), 93-100 (row 3), value - 64 = the step, +-1 to +-4 (faster turns,
// bigger steps). Each one goes to opts.onStep(row 1-3, column 1-8, steps). And, so that what read the absolute knobs
// before still works:
//   - row 1: ctl.knobs keeps a position built from the steps (each step 1 / opts.knobTurn, KNOB_TURN by default; a knob
//     not turned yet starts at the middle, 0.5) and hands it to opts.onKnob as before: the scenes not on the scene host
//     read it (their beat on knob 1, their *Knob options). It stops at 0 and 1, as the absolute knob did.
//   - rows 2 and 3 (the Resolume route): the bridge sends each as its old absolute CC (21-36), a position 0-127 built
//     from the steps (one step = 1; a knob not turned yet starts at 64), kept in storage (ROWS_KEY) across a reload.
//     Resolume sees the same CCs as before; the end stop at 0 and 127 is Resolume's range.
// The rings of rows 2 and 3 light as row 1's (setControls: a control's row, 1-3), by the same SysEx on CC 21-36.
// ctl.show(line1, line2, refresh): the display shows a control's name and value for SHOW_MS after the last touch, then the clock;
// with refresh, only new words for a show still on (not longer, not over a page change's name).
// Include with <script src="midi-controller.js"></script>; node's tests load it with require.
(function (root) {
  'use strict';

  const BUTTON_CH = 0xB0, FLASH_CH = 0xB1, FEATURE_CH = 0xB6, QUERY_CH = 0xB7;
  const LOWER = [45, 46, 47, 48, 49, 50, 51, 52];
  // the upper row's used buttons (hand-held mode): hold, auto-hold
  const UPPER = [37, 38], HOLD_CC = 37, AUTO_HOLD_CC = 38;
  // the slot windows' buttons, one half of the device per slot (20 Nov): CC -> [slot, dir]; upper 3 / 4 = slot A,
  // 7 / 8 = slot B (upper 5 / 6, CC 41 / 42: the audition page's, not here)
  const SLOT_CCS = { 39: ['A', -1], 40: ['A', 1], 43: ['B', -1], 44: ['B', 1] };
  // the beat source picker (27 Nov): upper 5 / 6 = previous / next source, warm colours apart from the slot buttons'
  // purple and the rings' blue / orange (B is [127, 40, 0]): 5 yellow, 6 a lighter orange than slot B's rings
  const SOURCE_CCS = { 41: -1, 42: 1 };
  const SOURCE_BUTTON_RGB = { 41: [127, 120, 0], 42: [127, 64, 0] };
  const SOURCE_BUTTON_CCS = [41, 42];
  // panic (3 Dec): the transport buttons, apart from both rows; CC -> the mode it asks the page for
  const RECORD_CC = 118, PLAY_CC = 116, PANIC_CCS = { 118: 'blackout', 116: 'calm' }, PANIC_LED_CCS = [RECORD_CC, PLAY_CC];
  const COLOUR = { off: 0, red: 5, amber: 9, green: 21 };
  const POT_CH = 0xBF, BRIDGE_CCS = [[5, 12], [21, 36]], BRIDGE_DEFAULT = /IAC/, DEVICE_PORT = /LCXL3/;
  const KNOB_CCS = [13, 20], KNOBS = 8;   // pot row 1: the page's knobs (not bridged)
  const FADER_CCS = [5, 12], FADERS = 8;   // the faders: bridged, and reported to the page (the stage's mix)
  const BRIDGE_KEY = 'cellular-viz.lcxl3.bridgePort';
  const DAW_ON = [0x9F, 0x0C, 0x7F], DAW_OFF = [0x9F, 0x0C, 0x00];
  const MODE_CC = 30, MODE_MIXER = 1, MODE_CONTROL = 2;
  const SYSEX = [0xF0, 0x00, 0x20, 0x29, 0x02, 0x15], DISPLAY_TARGET = 0x35, DISPLAY_CHARS = 16;
  // the lower row, left to right (D2)
  const ACTIONS = [['tap'], ['flip'], ['half'], ['x2'], ['nudge', -10], ['nudge', 10], ['setOne'], ['restart']];
  const STATE_COLOUR = { locked: COLOUR.green, acquire: COLOUR.amber, 'free-run': COLOUR.red };
  const STATE_TEXT = { locked: 'LOCK', acquire: 'ACQ', 'free-run': 'FREE' };
  // the tap LED is on for the first quarter of a beat
  const BEAT_ON = 0.25, TICK_MS = 50, DISPLAY_MS = 250, REJECT_MS = 600, RESTART_HOLD_MS = 1000;
  const AHEAD_MIN_MS = 150, AHEAD_MAX_MS = 1100, GAPS_KEPT = 8;
  // setting DAW Mixer back is echoed as CC30 1 even while the Mode Select page stays open, so the lamp keeps saying
  // "press MODE" this long after the last report of another mode
  const MODE_SELECT_MS = 3000;

  const ascii = s => [...String(s)].map(c => c.charCodeAt(0)).filter(b => b >= 0x20 && b <= 0x7E).slice(0, DISPLAY_CHARS);
  const displayConfig = cfg => [...SYSEX, 0x04, DISPLAY_TARGET, cfg, 0xF7];
  const displayText = (field, s) => [...SYSEX, 0x06, DISPLAY_TARGET, field, ...ascii(s), 0xF7];
  // the encoder rings (see the header): RGB 0-127 per slot; blue and orange, never a red / green pair
  const KNOB_RGB = { A: [0, 24, 127], B: [127, 40, 0], off: [0, 0, 0] };
  // the scene-change buttons (see the header): a magenta-leaning purple, apart from the blue rings
  const SLOT_BUTTON_RGB = [100, 0, 127];
  const SLOT_BUTTON_CCS = Object.keys(SLOT_CCS).map(Number).sort((a, b) => a - b);
  const LED_RGB = 0x53;
  // the two pages of the lower row (see the header)
  const PAGE_CCS = { 106: 'beat', 107: 'scene' }, PAGE_LED_CCS = [106, 107], PAGE_KEY = 'cellular-viz.lcxl3.page', PAGE_SHOW_MS = 1500, PAGE_LIT = 3;
  const BUTTON_DIM = 0.25, BUTTON_PALETTE = { A: 45, B: 9, on: 3 };
  // relative knobs (see the header): the three rows' switches, their step CCs, the pivot, the bridge's rows 2-3
  const RELATIVE_ON = [[FEATURE_CH, 0x45, 0x7F], [FEATURE_CH, 0x48, 0x7F], [FEATURE_CH, 0x49, 0x7F]];
  const RELATIVE_OFF = RELATIVE_ON.map(([a, b]) => [a, b, 0x00]);
  const STEP_CCS = [77, 100], PIVOT = 64, STEP_MAX = 4, ROWS = 3, RINGS = KNOBS * ROWS, ABS_ROW2 = 21;
  const KNOB_TURN = 64, ROWS_KEY = 'cellular-viz.lcxl3.rows23', SHOW_MS = 1500;
  /** the conductor's controls per slot -> the lower row's 8 lights on the scene page: null (nothing) | { slot, on } */
  function buttonLights(bySlot) {
    const out = new Array(8).fill(null);
    for (const s of ['A', 'B']) {
      const c = bySlot && bySlot[s], lo = s === 'A' ? 1 : 5;
      for (const b of (c && Array.isArray(c.buttons) ? c.buttons : [])) if (b && Number.isInteger(b.button) && b.button >= lo && b.button < lo + 4) out[b.button - 1] = { slot: s, on: b.on === true };
    }
    return out;
  }
  /** one scene-page light as bytes: RGB SysEx (dim / full slot colour, off) or, without SysEx, the palette */
  function buttonLed(cc, light, sysex) {
    if (!sysex) return [BUTTON_CH, cc, !light ? COLOUR.off : light.on ? BUTTON_PALETTE.on : BUTTON_PALETTE[light.slot]];
    return encoderLed(cc, !light ? KNOB_RGB.off : KNOB_RGB[light.slot].map(x => (light.on ? x : x * BUTTON_DIM)));
  }
  const clamp7 = x => Math.max(0, Math.min(127, Math.round(Number(x) || 0)));
  const encoderLed = (cc, rgb) => [...SYSEX, 0x01, LED_RGB, cc, clamp7(rgb[0]), clamp7(rgb[1]), clamp7(rgb[2]), 0xF7];
  /** the conductor's controls per slot -> the rings' colours, row 1's 8 then rows 2 and 3 (index (row - 1) * 8 + knob - 1;
   *  a control without a row is row 1): slot A's knobs blue, B's orange */
  function knobColours(bySlot, rows = 1) {
    const out = new Array(KNOBS * rows).fill(KNOB_RGB.off);
    for (const s of ['B', 'A']) {   // A last: a knob both claim shows A's colour
      const c = bySlot && bySlot[s], list = Array.isArray(c) ? c : (c && Array.isArray(c.controls) ? c.controls : []);
      for (const x of list) {
        const r = x && x.row === undefined ? 1 : x && x.row;
        if (x && Number.isInteger(x.knob) && x.knob >= 1 && x.knob <= KNOBS && Number.isInteger(r) && r >= 1 && r <= rows) out[(r - 1) * KNOBS + x.knob - 1] = KNOB_RGB[s];
      }
    }
    return out;
  }

  /** the faders and pot rows 2–3, the controls the bridge passes to Resolume */
  const forwarded = data => !!data && data.length === 3 && data[0] === POT_CH && BRIDGE_CCS.some(([a, b]) => data[1] >= a && data[1] <= b);

  /** one inbound message → { type: 'button', index (0–7 lower row), down } | { type: 'upper', which, down } |
   *  { type: 'knob', index (0–7, pot row 1), value (0..1) } | { type: 'fader', index (0–7), value (raw 0..127) } |
   *  { type: 'panic', mode ('blackout' | 'calm'), down } | { type: 'mode', value } |
   *  { type: 'step', row (1-3), index (0-7), steps (value - 64, +-1 to +-4) } (a knob in relative mode) | null */
  function decode(data) {
    if (!data || data.length < 3) return null;
    const [st, cc, v] = data;
    if (st === POT_CH && cc >= FADER_CCS[0] && cc <= FADER_CCS[1]) return { type: 'fader', index: cc - FADER_CCS[0], value: Math.max(0, Math.min(127, v)) };
    if (st === POT_CH && cc >= KNOB_CCS[0] && cc <= KNOB_CCS[1]) return { type: 'knob', index: cc - KNOB_CCS[0], value: Math.max(0, Math.min(127, v)) / 127 };
    if (st === POT_CH && cc >= STEP_CCS[0] && cc <= STEP_CCS[1]) {
      const steps = Math.max(-STEP_MAX, Math.min(STEP_MAX, v - PIVOT)), k = cc - STEP_CCS[0];
      return steps ? { type: 'step', row: Math.floor(k / KNOBS) + 1, index: k % KNOBS, steps } : null;
    }
    if (st === BUTTON_CH && LOWER.includes(cc)) return { type: 'button', index: LOWER.indexOf(cc), down: v > 0 };
    if (st === BUTTON_CH && UPPER.includes(cc)) return { type: 'upper', which: cc === HOLD_CC ? 'hold' : 'autoHold', down: v > 0 };
    if (st === BUTTON_CH && SLOT_CCS[cc]) return { type: 'slot', slot: SLOT_CCS[cc][0], dir: SLOT_CCS[cc][1], down: v > 0 };
    if (st === BUTTON_CH && SOURCE_CCS[cc]) return { type: 'source', dir: SOURCE_CCS[cc], down: v > 0 };
    if (st === BUTTON_CH && PANIC_CCS[cc]) return { type: 'panic', mode: PANIC_CCS[cc], down: v > 0 };
    if (st === BUTTON_CH && PAGE_CCS[cc]) return { type: 'page', page: PAGE_CCS[cc], down: v > 0 };
    if (st === FEATURE_CH && cc === MODE_CC) return { type: 'mode', value: v };
    return null;
  }

  /**
   * what each lower-row and used upper-row LED shows: { [cc]: [status, cc, index] }; the tap LED is null while it
   * flashes on the beats (booked ahead by the controller, not diffed).
   * view: { playing, state, beats, phase, rejecting, restartHeld, held, holdSuspect, autoHold, panic }; Record / Play
   * (CC 118 / 116) are in the answer too: Record red while panic is 'blackout', Play green while 'calm', else dark
   */
  function leds(view) {
    const out = {};
    for (const cc of [...LOWER, ...UPPER]) out[cc] = [BUTTON_CH, cc, COLOUR.off];
    if (view.held) out[HOLD_CC] = [BUTTON_CH, HOLD_CC, view.holdSuspect ? COLOUR.amber : COLOUR.green];
    if (view.autoHold) out[AUTO_HOLD_CC] = [BUTTON_CH, AUTO_HOLD_CC, COLOUR.green];
    out[RECORD_CC] = [BUTTON_CH, RECORD_CC, view.panic === 'blackout' ? COLOUR.red : COLOUR.off];
    out[PLAY_CC] = [BUTTON_CH, PLAY_CC, view.panic === 'calm' ? COLOUR.green : COLOUR.off];
    const tap = LOWER[0], restart = LOWER[7];
    if (view.rejecting) out[tap] = [FLASH_CH, tap, COLOUR.red];
    else if (view.playing && STATE_COLOUR[view.state]) out[tap] = view.beats >= 0 ? null : [BUTTON_CH, tap, STATE_COLOUR[view.state]];
    if (view.restartHeld) out[restart] = [FLASH_CH, restart, COLOUR.red];
    if (view.page) for (const cc of PAGE_LED_CCS) out[cc] = [BUTTON_CH, cc, PAGE_CCS[cc] === view.page ? PAGE_LIT : COLOUR.off];
    return out;
  }

  /** the display's two lines (16 characters each at most) */
  function displayLines(view) {
    if (view.modeSelect) return ['PRESS MODE', 'TO CLOSE MENU'];
    if (view.pageShow) return view.page === 'scene' ? ['SCENE PAGE', 'A 1-4  B 5-8'] : ['BEAT PAGE', 'HAND FIXES'];
    if (Array.isArray(view.show)) return view.show;
    const bpm = view.playing && Number.isFinite(view.bpm) && view.bpm > 0 ? view.bpm.toFixed(1) : '---.-';
    const state = view.playing ? STATE_TEXT[view.state] || 'WAIT' : 'STOP';
    const conf = Number.isFinite(view.confidence) ? Math.round(Math.max(0, Math.min(1, view.confidence)) * 100) : 0;
    return [`${bpm} BPM ${state}`.slice(0, DISPLAY_CHARS), `C${conf}% ${view.lastFix || ''}`.trim().slice(0, DISPLAY_CHARS)];
  }

  function create(opts) {
    const o = opts || {};
    const clock = o.clock, nav = o.navigator || root.navigator;
    const perfNow = o.perfNow || (() => root.performance.now());
    const setI = o.setInterval || ((f, ms) => root.setInterval(f, ms)), clearI = o.clearInterval || (h => root.clearInterval(h));
    const setT = o.setTimeout || ((f, ms) => root.setTimeout(f, ms)), clearT = o.clearTimeout || (h => root.clearTimeout(h));
    const lastFix = o.lastFix || (() => '');
    const storage = o.storage || null;
    let bridgeOut = null, bridgeWant = null;
    try { bridgeWant = storage ? storage.getItem(BRIDGE_KEY) : null; } catch (e) { /* storage blocked: the default bus */ }
    let access = null, input = null, output = null, timer = null, holdTimer = null, stopped = false;
    let knobSent = {}, controls = {}, ledWarned = false;
    // the source buttons light only on a page that picks sources with them (the conductor gives onSource)
    const sourceCcs = () => (typeof o.onSource === 'function' ? SOURCE_BUTTON_CCS : []);
    // Record / Play light only on a page that takes panic from them (the conductor gives onPanic)
    const panicCcs = () => (typeof o.onPanic === 'function' ? PANIC_LED_CCS : []);
    // the two pages: only a page that takes the scene buttons pages (the conductor gives onSceneButton)
    const paging = typeof o.onSceneButton === 'function', pageCcs = () => (paging ? PAGE_LED_CCS : []);
    let page = 'beat', sceneSent = {}, pageShowUntil = -1e9, bookedUntil = -1e9;
    const sceneHeld = new Set();
    try { if (paging && storage && storage.getItem(PAGE_KEY) === 'scene') page = 'scene'; } catch (e) { /* storage blocked: the beat page */ }
    const ledCcs = () => [...LOWER, ...UPPER, ...panicCcs(), ...pageCcs()];
    // relative knobs (see the header): only a page that takes the steps switches the rows
    const relative = typeof o.onStep === 'function', rings = relative ? ROWS : 1;
    const turn = Number.isFinite(o.knobTurn) && o.knobTurn > 0 ? o.knobTurn : KNOB_TURN;
    let rows23 = new Array(KNOBS * 2).fill(null), showLines = null, showUntil = -1e9;
    try { const r = JSON.parse((storage && storage.getItem(ROWS_KEY)) || 'null'); if (Array.isArray(r) && r.length === KNOBS * 2) rows23 = r.map(x => (Number.isInteger(x) && x >= 0 && x <= 127 ? x : null)); } catch (e) { /* not kept */ }
    // the page's panic mode, read on every tick so a mode set by its keys or buttons shows too; never in the way
    function panicMode() {
      try { const m = o.panicMode ? o.panicMode() : 'clear'; return m === 'blackout' || m === 'calm' ? m : 'clear'; } catch (e) { return 'clear'; }
    }
    const warn = msg => { if (ledWarned) return; ledWarned = true; try { (o.log || (m => root.console && root.console.warn(m)))(msg); } catch (e) { /* never in the way */ } };
    let ledSent = {}, linesSent = [], bookedBeat = null, lastTickAt = null, gaps = [], lastDisplayAt = -1e9, rejectUntil = -1e9, modeSelectUntil = -1e9, restartHeld = false;
    const ctl = { status: 'off', sysex: false, sent: 0, bridge: 'off', bridgePort: null, forwarded: 0, start, stop, tick, bridgePorts, setBridgePort,
      knobs: new Array(KNOBS).fill(null), faders: new Array(FADERS).fill(null), setControls, ledBatches: 0, ledError: null, panic: 'clear', page,
      relative, rows23: () => rows23.slice(), show };

    function setStatus(s) {
      if (ctl.status === s) return;
      ctl.status = s;
      if (o.onStatus) o.onStatus(s);
      bridgeState();
    }
    function bridgeState() {
      const b = !bridgeOut ? 'off' : ctl.status === 'connected' ? 'on' : 'degraded', name = bridgeOut ? bridgeOut.name : null;
      if (ctl.bridge === b && ctl.bridgePort === name) return;
      ctl.bridge = b; ctl.bridgePort = name;
      if (o.onBridge) o.onBridge(b, name);
    }
    function bridgePorts() {
      if (!access) return [];
      return [...access.outputs.values()].filter(p => !DEVICE_PORT.test(p.name || '') && p.state !== 'disconnected').map(p => p.name);
    }
    function setBridgePort(name) {
      bridgeWant = name || null;
      try { if (storage) { if (bridgeWant) storage.setItem(BRIDGE_KEY, bridgeWant); else storage.removeItem(BRIDGE_KEY); } } catch (e) { /* not kept */ }
      resolve();
    }
    // the chosen bus by name, else the first IAC bus; never one of the device's own ports
    function resolveBridge() {
      const ok = [...access.outputs.values()].filter(p => !DEVICE_PORT.test(p.name || '') && p.state !== 'disconnected');
      bridgeOut = (bridgeWant && ok.find(p => p.name === bridgeWant)) || ok.find(p => BRIDGE_DEFAULT.test(p.name || '')) || null;
      bridgeState();
    }
    function send(bytes, at) {
      if (!output) return;
      if (bytes[0] === 0xF0 && !ctl.sysex) return;
      try { if (at === undefined) output.send(bytes); else output.send(bytes, at); ctl.sent++; } catch (e) { /* a port that vanished mid-send: the next statechange resolves it */ }
    }
    // the encoder rings and the purple scene-change buttons: only those whose colour changed; one batch, never per
    // frame. Never throws.
    function knobLeds() {
      if (!output) return 0;
      if (!ctl.sysex) { if (Object.values(controls).some(c => c)) warn('LCXL3: the encoder LEDs need SysEx (allow it for this page); the knobs work without'); return 0; }
      const colours = knobColours(controls, rings);
      const want = [...colours.map((rgb, i) => [KNOB_CCS[0] + i, rgb]), ...SLOT_BUTTON_CCS.map(cc => [cc, SLOT_BUTTON_RGB]),
        ...sourceCcs().map(cc => [cc, SOURCE_BUTTON_RGB[cc]])];
      let n = 0;
      for (const [cc, rgb] of want) {
        const key = rgb.join(',');
        if (knobSent[cc] === key) continue;
        try { output.send(encoderLed(cc, rgb)); ctl.sent++; knobSent[cc] = key; n++; }
        catch (e) { ctl.ledError = String(e && e.message || e); warn(`LCXL3: encoder LED send failed (${ctl.ledError}); the knobs work without`); return n; }
      }
      if (n) ctl.ledBatches++;
      return n;
    }
    /** the conductor's latest controls per slot ({ A, B }): the active knobs light, the rest go dark */
    function setControls(bySlot) {
      controls = { A: bySlot && bySlot.A ? bySlot.A : null, B: bySlot && bySlot.B ? bySlot.B : null };
      return knobLeds();
    }
    // a fresh output (start, replug): DAW mode, the surface mode asked for, and every LED and line sent again
    function enter() {
      send(DAW_ON);
      if (relative) for (const m of RELATIVE_ON) send(m);
      send([QUERY_CH, MODE_CC, 0]);
      ledSent = {}; linesSent = []; lastDisplayAt = -1e9; bookedBeat = null; knobSent = {}; sceneSent = {}; ctl.ledError = null;
      if (ctl.sysex) send(displayConfig(0x01));
      knobLeds();
    }
    function fix(kind, arg, eventTs) {
      const j = clock.fix(kind, arg, { origin: 'fix:controller', eventTs });
      if (kind === 'tap' && j && j.rejected) rejectUntil = perfNow() + REJECT_MS;
      return j;
    }
    // the scene page: each press and release to the page, once (a second press of a held button is not sent)
    function sceneButton(n, down) {
      if (down === sceneHeld.has(n)) return;
      if (down) sceneHeld.add(n); else sceneHeld.delete(n);
      try { o.onSceneButton(n, down); } catch (err) { /* the page's trouble never stops the controller */ }
    }
    // a page change: what a held lower button holds is let go; the lower row's lights start again on the new page
    function setPage(p) {
      if (p === page) return;
      for (const n of [...sceneHeld]) sceneButton(n, false);
      if (restartHeld) { restartHeld = false; if (holdTimer !== null) { clearT(holdTimer); holdTimer = null; } }
      for (const cc of LOWER) {
        if (ledSent[cc] && ledSent[cc].startsWith(String(FLASH_CH))) send([FLASH_CH, cc, COLOUR.off]);
        if (page === 'scene' && sceneSent[cc]) send(buttonLed(cc, null, ctl.sysex));
        delete ledSent[cc];
      }
      sceneSent = {}; bookedBeat = null;
      page = ctl.page = p;
      try { if (storage) storage.setItem(PAGE_KEY, p); } catch (e) { /* not kept */ }
      pageShowUntil = perfNow() + PAGE_SHOW_MS; showUntil = -1e9; lastDisplayAt = -1e9;   // the page's name wins over a control's
    }
    // the scene page's lights, only those that changed; the tap button's also after the beat flashes booked ahead
    function sceneLeds(now) {
      buttonLights(controls).forEach((light, i) => {
        const cc = LOWER[i], bytes = buttonLed(cc, light, ctl.sysex), key = bytes.join(',');
        if (sceneSent[cc] === key) return;
        send(bytes); if (i === 0 && bookedUntil > now) send(bytes, bookedUntil + 1);
        sceneSent[cc] = key;
      });
    }
    function onButton(index, down, eventTs) {
      if (paging && page === 'scene') return sceneButton(index + 1, down);
      const [kind, arg] = ACTIONS[index];
      if (kind !== 'restart') { if (down) fix(kind, arg, eventTs); return; }
      if (down && !restartHeld) {
        restartHeld = true;
        holdTimer = setT(() => { holdTimer = null; restartHeld = false; fix('restart', undefined, eventTs); }, RESTART_HOLD_MS);
      } else if (!down && restartHeld) {
        restartHeld = false;
        if (holdTimer !== null) { clearT(holdTimer); holdTimer = null; }
      }
    }
    // the upper row: hold (a toggle in the clock) and auto-hold (the page keeps the choice when it gives toggleAutoHold)
    function onUpper(which, down, eventTs) {
      if (!down) return;
      if (which === 'hold') return clock.fix('hold', undefined, { origin: 'fix:controller', eventTs });
      if (o.toggleAutoHold) return o.toggleAutoHold('fix:controller');
      return clock.fix('autoHold', undefined, { origin: 'fix:controller', eventTs });
    }
    function onMessage(e) {
      if (bridgeOut && forwarded(e && e.data)) {
        try { bridgeOut.send([...e.data]); ctl.forwarded++; } catch (err) { bridgeOut = null; bridgeState(); }
      }
      const m = decode(e && e.data);
      if (!m) return;
      if (m.type === 'fader') {   // after the bridge has sent it on: the page's mix (the stage window) reads it too
        ctl.faders[m.index] = m.value;
        if (o.onFader) { try { o.onFader(m.index + 1, m.value, ctl.faders.slice()); } catch (err) { /* the page's trouble never stops the bridge */ } }
        return;
      }
      if (m.type === 'button') return onButton(m.index, m.down, e.timeStamp);
      if (m.type === 'upper') return onUpper(m.which, m.down, e.timeStamp);
      if (m.type === 'page') { if (m.down && paging) setPage(m.page); return; }   // Page up / down: the lower row's pages
      if (m.type === 'slot') { if (m.down && o.onSlot) o.onSlot(m.slot, m.dir); return; }   // upper 3/4, 7/8: the slot windows
      if (m.type === 'source') { if (m.down && o.onSource) o.onSource(m.dir); return; }   // upper 5/6: the beat source
      if (m.type === 'panic') {   // Record / Play: the page's panic (it clears or switches); the LED follows on the next tick
        if (m.down && o.onPanic) { try { o.onPanic(m.mode); } catch (err) { /* the page's trouble never stops the controller */ } }
        return;
      }
      if (m.type === 'knob') {   // pot row 1: kept and handed to the page (the scenes' knobs), never bridged
        ctl.knobs[m.index] = m.value;
        if (o.onKnob) o.onKnob(m.index + 1, m.value, ctl.knobs.slice());
        return;
      }
      if (m.type === 'step') return onStep(m);
      // the Mode Select page (or a Custom Mode) took the surface: set DAW Mixer back; the user has to close the page
      if (m.value !== MODE_MIXER && m.value !== MODE_CONTROL) {
        modeSelectUntil = perfNow() + MODE_SELECT_MS;
        setStatus('mode-select');
        send([FEATURE_CH, MODE_CC, MODE_MIXER]);
      }
      ledSent = {}; linesSent = []; knobSent = {}; sceneSent = {};   // the rings go out again on the next tick
    }
    // a relative knob (see the header): row 1's position for the old readers, rows 2-3's absolute CC for the bridge, the step to the page
    function onStep(m) {
      if (!relative) return;
      if (m.row === 1) {
        const v0 = ctl.knobs[m.index] === null ? 0.5 : ctl.knobs[m.index];
        const v = Math.max(0, Math.min(1, v0 + m.steps / turn));
        if (v !== ctl.knobs[m.index]) { ctl.knobs[m.index] = v; if (o.onKnob) { try { o.onKnob(m.index + 1, v, ctl.knobs.slice()); } catch (err) { /* never in the way */ } } }
      } else {
        const k = (m.row - 2) * KNOBS + m.index, v = clamp7((rows23[k] === null ? PIVOT : rows23[k]) + m.steps);
        if (v !== rows23[k]) {
          rows23[k] = v;
          try { if (storage) storage.setItem(ROWS_KEY, JSON.stringify(rows23)); } catch (err) { /* not kept */ }
          if (bridgeOut) { try { bridgeOut.send([POT_CH, ABS_ROW2 + k, v]); ctl.forwarded++; } catch (err) { bridgeOut = null; bridgeState(); } }
        }
      }
      try { o.onStep(m.row, m.index + 1, m.steps); } catch (err) { /* the page's trouble never stops the controller */ }
    }
    // a control's name and value on the display for SHOW_MS after the last touch (the page's words, 16 characters a line);
    // refresh: new words for what is showing now (a value the slot reported late), never longer and never over the page's name
    function show(line1, line2, refresh = false) {
      if (refresh && perfNow() >= showUntil) return;
      showLines = [String(line1 || '').slice(0, DISPLAY_CHARS), String(line2 || '').slice(0, DISPLAY_CHARS)];
      if (!refresh) { showUntil = perfNow() + SHOW_MS; pageShowUntil = -1e9; }
      lastDisplayAt = -1e9;
    }
    const daw = ports => { for (const p of ports.values()) if (/DAW/.test(p.name || '') && p.state !== 'disconnected') return p; return null; };
    function resolve() {
      if (stopped || !access) return;
      const i = daw(access.inputs), out = daw(access.outputs);
      if (input && input !== i) input.onmidimessage = null;
      if (i && i !== input) i.onmidimessage = onMessage;
      input = i;
      if (!out) { output = null; ledSent = {}; linesSent = []; knobSent = {}; sceneSent = {}; setStatus('no-device'); return resolveBridge(); }
      if (out !== output) { output = out; enter(); }
      if (ctl.status !== 'mode-select') setStatus('connected');
      resolveBridge();
    }

    function view() {
      const playing = !!clock.playing, r = playing ? clock.read() : {}, ts = clock.trackerState || {};
      const h = ts.held || null;
      return { playing, state: ts.state, beats: r.beats, phase: r.phase, bpm: r.bpm, confidence: r.confidence, lastFix: lastFix(),
        rejecting: perfNow() < rejectUntil, restartHeld, modeSelect: ctl.status === 'mode-select',
        held: !!(h && h.on), holdSuspect: !!(h && h.on && h.suspect), autoHold: !!clock.autoHold, panic: panicMode(),
        page: paging ? page : undefined, pageShow: paging && perfNow() < pageShowUntil, show: perfNow() < showUntil ? showLines : null };
    }
    // the tap LED's flashes, booked on the device's clock for every beat in the look-ahead not booked yet
    function bookBeats(v, now) {
      const period = 60000 / v.bpm, colour = STATE_COLOUR[v.state], base = Math.floor(v.beats), tap = LOWER[0];
      if (!(period > 0)) return;
      if (bookedBeat !== null && base < bookedBeat - 2) bookedBeat = null;   // a restart or a big jump back
      const ahead = Math.min(AHEAD_MAX_MS, Math.max(AHEAD_MIN_MS, 2 * Math.max(0, ...gaps)));
      if (bookedBeat === null && v.phase < BEAT_ON) {   // inside a beat's window already: on now, off at its end
        send([BUTTON_CH, tap, colour]); send([BUTTON_CH, tap, COLOUR.off], now + (BEAT_ON - v.phase) * period);
      }
      if (bookedBeat === null) bookedBeat = base;
      for (let n = 1; (n - v.phase) * period <= ahead; n++) {
        const k = base + n, at = now + (n - v.phase) * period;
        if (k <= bookedBeat) continue;
        send([BUTTON_CH, tap, colour], at); send([BUTTON_CH, tap, COLOUR.off], at + BEAT_ON * period);
        bookedBeat = k; bookedUntil = Math.max(bookedUntil, at + BEAT_ON * period);
      }
    }
    // one frame: only what changed goes out; the display at most every DISPLAY_MS
    function tick() {
      if (!output) return;
      const now = perfNow();
      if (lastTickAt !== null) { gaps.push(now - lastTickAt); if (gaps.length > GAPS_KEPT) gaps.shift(); }
      lastTickAt = now;
      if (ctl.status === 'mode-select' && now >= modeSelectUntil) setStatus('connected');
      const v = view(), want = leds(v);
      ctl.panic = v.panic;
      for (const cc of ledCcs()) {
        if (page === 'scene' && LOWER[0] <= cc && cc <= LOWER[7]) continue;   // the scene page's lights, below
        const m = want[cc];
        if (m === null) {
          if (ledSent[cc] && ledSent[cc].startsWith(String(FLASH_CH))) send([FLASH_CH, cc, COLOUR.off]);
          bookBeats(v, now); ledSent[cc] = 'beats'; continue;
        }
        if (ledSent[cc] === 'beats') bookedBeat = null;
        const key = m.join(',');
        if (ledSent[cc] === key) continue;
        // a flash keeps going under a static colour on some palettes: clear it first (index 0 on the flash channel)
        if (ledSent[cc] && ledSent[cc].startsWith(String(FLASH_CH)) && m[0] !== FLASH_CH) send([FLASH_CH, cc, COLOUR.off]);
        send(m); ledSent[cc] = key;
      }
      if (page === 'scene') sceneLeds(now);
      if (!ctl.sysex) return;
      if (!ctl.ledError && Object.keys(knobSent).length < KNOBS * rings + SLOT_BUTTON_CCS.length + sourceCcs().length) knobLeds();   // only after Mode Select cleared them: nothing per frame
      const lines = displayLines(v);
      if (now - lastDisplayAt < DISPLAY_MS || (lines[0] === linesSent[0] && lines[1] === linesSent[1])) return;
      lastDisplayAt = now;
      lines.forEach((s, f) => { if (s !== linesSent[f]) send(displayText(f, s)); });
      send(displayConfig(0x7F));
      linesSent = lines;
    }

    async function start() {
      if (!nav || typeof nav.requestMIDIAccess !== 'function') return setStatus('no-midi');
      try { access = await nav.requestMIDIAccess({ sysex: true }); }
      catch (e) { try { access = await nav.requestMIDIAccess(); } catch (e2) { access = null; } }
      if (stopped) return;
      if (!access) return setStatus('no-midi');
      ctl.sysex = !!access.sysexEnabled;
      access.onstatechange = () => resolve();
      resolve();
      timer = setI(tick, TICK_MS);
    }
    function stop() {
      if (stopped) return;
      stopped = true;
      if (timer !== null) { clearI(timer); timer = null; }
      if (holdTimer !== null) { clearT(holdTimer); holdTimer = null; }
      if (access) access.onstatechange = null;
      if (input) input.onmidimessage = null;
      if (output) {
        if (ctl.sysex) send(displayConfig(0x00));
        for (const cc of LOWER) { send([FLASH_CH, cc, COLOUR.off]); send([BUTTON_CH, cc, COLOUR.off]); if (page === 'scene' && ctl.sysex) send(encoderLed(cc, KNOB_RGB.off)); }
        for (const cc of [...UPPER, ...panicCcs(), ...pageCcs()]) send([BUTTON_CH, cc, COLOUR.off]);
        if (ctl.sysex) for (const cc of [...Array.from({ length: KNOBS * rings }, (_, i) => KNOB_CCS[0] + i), ...SLOT_BUTTON_CCS, ...sourceCcs()]) send(encoderLed(cc, KNOB_RGB.off));
        if (relative) for (const m of RELATIVE_OFF) send(m);
        send(DAW_OFF);
      }
      setStatus('off');
      bridgeOut = null; bridgeState();
    }
    return ctl;
  }

  const api = { create, decode, forwarded, leds, displayLines, encoderLed, knobColours, buttonLights, buttonLed,
    MAP: { KNOB_RGB, LED_RGB, SYSEX, SLOT_BUTTON_RGB, SLOT_BUTTON_CCS, LOWER, UPPER, HOLD_CC, AUTO_HOLD_CC, COLOUR, FLASH_CH, BUTTON_CH, FEATURE_CH, QUERY_CH, DAW_ON, DAW_OFF, MODE_CC, DISPLAY_TARGET, ACTIONS, BEAT_ON, RESTART_HOLD_MS, POT_CH, BRIDGE_CCS, BRIDGE_KEY, KNOB_CCS, FADER_CCS, SLOT_CCS,
      SOURCE_CCS, SOURCE_BUTTON_RGB, SOURCE_BUTTON_CCS, RECORD_CC, PLAY_CC, PANIC_CCS, PANIC_LED_CCS, PAGE_CCS, PAGE_LED_CCS, PAGE_KEY, PAGE_LIT, BUTTON_DIM, BUTTON_PALETTE,
      RELATIVE_ON, RELATIVE_OFF, STEP_CCS, PIVOT, STEP_MAX, ROWS, RINGS, ABS_ROW2, KNOB_TURN, ROWS_KEY, SHOW_MS } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MidiController = api;
})(typeof window !== 'undefined' ? window : globalThis);
