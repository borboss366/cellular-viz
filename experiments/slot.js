// The slot windows (the user, 19 Nov 23:01: "start with two windows"; owner brief amendment 3, without the relay:
// the show runs in Chrome windows, where the BroadcastChannel reaches every window). slot.html?slot=A|B shows ONE scene
// of set.json at full window in an iframe (the scene's own URL: set.json's defaults, then the scene's query, then
// in=<label>; so capture=1 and the knob links stay) and steps through the set on a command:
//   - { type: 'slot', v: 1, slot: 'A' | 'B', dir: -1 | 1 } on the shared clock's channel (the conductor's
//     Clock.publish slot(); the controller's upper buttons 3/4 = slot A previous/next, 7/8 = slot B)
//   - the left / right arrow keys (or Page Up / Page Down) in the slot window, also while the scene has the focus;
//     no scene in the set uses them (checked 19 Nov)
// On a switch a black cover goes up at once, the old scene's frame is removed (its WebGL context lost first, so many
// switches do not pile contexts up), the new one loads, and the cover comes down when the scene's shared clock reports
// "locked" (__qa.sharedClock, audio-in) or after READY_MS at the latest. The panic state is kept: a scene loaded during
// a blackout or calm gets it at once (its __panic.set), and a blackout keeps the cover black.
// The iframe has allow="autoplay; microphone": the scene's AudioContext (its clock) may start without a key press when
// Chrome runs with --autoplay-policy=no-user-gesture-required (the runbook's start command).
// The knobs per slot (the user, 20 Nov 15:34: "lock the knobs per slot and the scene decides what to do with them"):
// set.json numbers every *Knob param (beatKnob, diveKnob, pulseKnob, ...) 1-4, the slot's own four knobs. Slot A uses
// them as written (the controller's top-row knobs 1-4, above fader 1); slot B adds 4 (knobs 5-8, above fader 5).
// "Open all scenes" and a scene opened alone use the numbers as written. On every switch (and when the conductor asks
// with { type: 'controls-ask', v: 1 }) the slot sends { type: 'controls', v: 1, slot, scene, controls: [{ knob, name }] }
// on the channel: the scene's knobs, named after the param (beatKnob -> beat), for the conductor's line and LEDs.
// Sets stage 6: the message also says where the scene is in the set, at (1-based; null after "use it now" until the
// slot's next step, when its place in the new set is not known) of n, and steps: how many steps this window has taken
// (a load or a reload is 0; #550 review: the conductor names the scene on a step only), and t: when it was sent, on the
// Mac's clock (Date.now, the same for every window), w: this window's name (made on load) and n: the message's number in
// it (the conductor drops a copy that is older: by n within one window, by t for the relay's stored copy from another),
// for the controller's display.
// A hosted scene adds buttons: [{ button (1-8), name, kind, on }] (controls, stage 2), sent again on each press.
// Controls, stage 3: a hosted scene's knobs carry their row (1-3), control (knob1-12) and value, and its faders come as
// faders: [{ fader (1-8), name, control, value }]; sent again when a knob turns (the conductor's display).
//   SlotLib.parseSlot(search) -> 'A' | 'B' (default 'A'); startIndex(slot, search, n) -> A: 0, B: 1, ?scene=N (1-based)
//   SlotLib.step(i, dir, n), slotCommand(msg, slot) -> -1 | 1 | 0, keyDir(e) -> -1 | 1 | 0
//   SlotLib.slotKnobs(set, scene, slot) -> { [param]: 'N' } (the *Knob params, slot B + 4); controls(set, scene, slot)
//     -> [{ knob, name }] by knob
//   SlotLib.create({ doc, win, set, setName, slot, start, inLabel, over, channel, onSet, now, setTimeout, clearTimeout, setInterval, clearInterval })
//     over: query keys on top of each scene's URL; null removes a key (the OBS route's ?obs=1 used it until 13 Dec)
//     setName: the set's name for the monitor and __qa ('show' when not given)
//     onSet(name): called for the server's { type: 'set', name } ("use it now", sets by name stage 3), even for the
//       set it has (saved anew); slot.html loads that set and calls useSet. The relay's late copy (a page that joins
//       after the call) only when it names another set, and never in a slot with addressSet
//     addressSet: true when the slot's address named its set (?set=<name> or ?set=test): kept on a reload
//     -> { show(i), step(dir), useSet(set, name), onMessage(msg), onKey(e), qa, stop() }
//   useSet(set, name): this slot steps through another set from now on, without reloading the scene it plays: the
//     user, 15 Dec, "it keeps playing until the next step". When that scene (the same address) is in the new set, the
//     slot's place becomes it (the nearest to its old place when it is there twice) and the steps go on from there;
//     when it is not, the next step opens the slot's start scene of the new set (A the 1st, B the 2nd) and the
//     previous step the one before that. The clock, the cover and panic are not touched.
//   SlotLib.sameScene(urlA, urlB): the same page with the same query, in any key order
// Include after set.js (SetLib). Node's tests require it with SetLib passed in.
(function (root) {
  'use strict';
  const SLOT_NAMES = ['A', 'B'];
  const READY_MS = 2500, POLL_MS = 50, SWITCHES_KEPT = 64;
  const KEYS = { ArrowLeft: -1, ArrowRight: 1, PageUp: -1, PageDown: 1 };
  // the knobs per slot (see the header): a *Knob param, the slot's four knobs, and where each slot's knobs start
  const KNOB_PARAM = /^([a-z][A-Za-z0-9]*)Knob$/, SLOT_KNOBS = 4, KNOB_OFFSET = { A: 0, B: 4 };

  function param(search, name) {
    const m = new RegExp(`[?&]${name}=([^&#]*)`).exec(String(search || ''));
    if (!m) return '';
    try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).trim(); } catch (e) { return ''; }
  }
  const parseSlot = search => (param(search, 'slot').toUpperCase() === 'B' ? 'B' : 'A');
  const step = (i, dir, n) => (n > 0 ? (((i + dir) % n) + n) % n : 0);
  function startIndex(slot, search, n) {
    const k = parseInt(param(search, 'scene'), 10);
    if (Number.isInteger(k) && k >= 1) return step(k - 1, 0, n);
    return step(SLOT_NAMES.indexOf(slot), 0, n);
  }
  /** a channel message -> the step for this slot (-1 | 1), else 0 */
  function slotCommand(msg, slot) {
    if (!msg || typeof msg !== 'object' || msg.type !== 'slot' || msg.slot !== slot) return 0;
    return msg.dir === 1 || msg.dir === -1 ? msg.dir : 0;
  }
  /** a keydown -> -1 | 1 | 0 (no modifier, no repeat, not while typing) */
  function keyDir(e) {
    if (!e || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return 0;
    const tag = e.target && e.target.tagName;
    if (tag === 'TEXTAREA' || (tag === 'INPUT' && e.target.type === 'text')) return 0;
    return KEYS[e.key] || 0;
  }
  const PANIC = { blackout: 'blackout', calm: 'calm', clear: 'off' };
  /** a scene's address with its query keys in order, so the same scene in two sets compares equal */
  function sceneKey(u) {
    const s = String(u || ''), i = s.indexOf('?');
    return i < 0 ? s : s.slice(0, i) + '?' + s.slice(i + 1).split('&').filter(Boolean).sort().join('&');
  }
  const sameScene = (a, b) => sceneKey(a) === sceneKey(b);

  /** the scene's *Knob params (set.json's defaults, then the scene's query) as this slot's knob numbers */
  function slotKnobs(set, scene, slot) {
    const q = Object.assign({}, (set && set.defaults) || {}, (scene && scene.query) || {}), out = {};
    const off = KNOB_OFFSET[slot] || 0;
    for (const [k, v] of Object.entries(q)) {
      if (!KNOB_PARAM.test(k) || v === null || v === undefined) continue;
      const n = parseInt(v, 10);
      out[k] = Number.isInteger(n) && n >= 1 && n <= SLOT_KNOBS ? String(n + off) : String(v);
    }
    return out;
  }
  /** the scene's knobs in this slot: [{ knob (1-8), name }] by knob (names from the params: beatKnob -> beat) */
  function controls(set, scene, slot) {
    const out = [];
    for (const [k, v] of Object.entries(slotKnobs(set, scene, slot))) {
      const n = parseInt(v, 10);
      if (Number.isInteger(n) && n >= 1 && n <= 8) out.push({ knob: n, name: KNOB_PARAM.exec(k)[1] });
    }
    return out.sort((a, b) => a.knob - b.knob);
  }

  function create(o) {
    const SetLib = o.SetLib || root.SetLib;
    const doc = o.doc, slot = o.slot === 'B' ? 'B' : 'A';
    let set = o.set, n = set.scenes.length, setName = typeof o.setName === 'string' && o.setName ? o.setName : 'show';
    // the scene on stage: its set, entry, name and address (it stays when useSet changes the set under it)
    let cur = null, pending = false, steps = 0;
    const wallNow = o.wallNow || (() => Date.now());
    // this window's name and its messages' numbers (#550 review 5: the conductor orders one window's copies by them)
    const windowId = o.windowId || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    let sent = 0;
    const now = o.now || (() => (root.performance ? root.performance.now() : Date.now()));
    const setT = o.setTimeout || ((f, ms) => root.setTimeout(f, ms)), clearT = o.clearTimeout || (h => root.clearTimeout(h));
    const setI = o.setInterval || ((f, ms) => root.setInterval(f, ms)), clearI = o.clearInterval || (h => root.clearInterval(h));
    const readyMs = o.readyMs || READY_MS, pollMs = o.pollMs || POLL_MS;
    const stage = doc.getElementById('stage') || doc.body, cover = doc.getElementById('cover');
    let index = step(Number.isInteger(o.start) ? o.start : SLOT_NAMES.indexOf(slot), 0, n);
    let frame = null, token = 0, poll = null, deadline = null, loading = false, panicMode = 'off', loads = 0, lost = 0;
    const switches = [], sets = [];
    const urlIn = (st, i) => SetLib.buildUrl(st, st.scenes[i], Object.assign(slotKnobs(st, st.scenes[i], slot), o.inLabel ? { in: o.inLabel } : {}, o.over || {}));
    const url = i => urlIn(set, i);
    let controlsSent = 0;
    // a scene on the scene host says its knobs itself (host/map.js: its window's __controls, slot B's half in): its
    // set entry has a map, not *Knob params. Until it has started, the entry's *Knob params (the beat) stand in
    function pageControls() {
      try {
        const c = frame && frame.contentWindow && frame.contentWindow.__controls;
        return c && Array.isArray(c.controls) ? c.controls.filter(x => x && Number.isInteger(x.knob)).map(x => ({ knob: x.knob, row: x.row || 1, name: x.name, control: x.control, value: x.value }))
          .sort((a, b) => a.row - b.row || a.knob - b.knob) : null;
      } catch (e) { return null; }
    }
    function pageFaders() {
      try {
        const c = frame && frame.contentWindow && frame.contentWindow.__controls;
        return c && Array.isArray(c.controls) ? c.controls.filter(x => x && Number.isInteger(x.fader)).map(x => ({ fader: x.fader, name: x.name, control: x.control, value: x.value })) : [];
      } catch (e) { return []; }
    }
    const knobsNow = () => pageControls() || (cur ? controls(cur.set, cur.entry, slot) : controls(set, set.scenes[index], slot));
    // controls, stage 2: the scene's buttons (1-8, slot B's half in) and whether each is lit (a switch on; the pad's while held, #653), for the
    // conductor's lower-row lights on the scene page; none until the scene runs
    function pageButtons() {
      try {
        const c = frame && frame.contentWindow && frame.contentWindow.__controls;
        return c && Array.isArray(c.buttons) ? c.buttons.filter(x => x && Number.isInteger(x.button)).map(x => ({ button: x.button, name: x.name, kind: x.kind, on: (x.kind === 'switch' && x.value === true) || (x.kind === 'gesture' && x.lit === true) })) : [];
      } catch (e) { return []; }
    }
    // the scene's knobs and buttons to the conductor (its controls line, the LEDs)
    function sendControls() {
      if (!o.channel || typeof o.channel.postMessage !== 'function') return null;
      const m = { type: 'controls', v: 1, slot, scene: cur ? cur.name : (set.scenes[index].name || set.scenes[index].page), at: pending ? null : index + 1, of: n, steps, w: windowId, n: ++sent, t: wallNow(), controls: knobsNow(), buttons: pageButtons(), faders: pageFaders() };
      try { o.channel.postMessage(m); controlsSent++; } catch (e) { return null; }
      return m;
    }
    const setCover = on => { if (cover && cover.classList) cover.classList.toggle('on', !!on); };
    const coverOn = () => !!(cover && cover.classList && cover.classList.contains('on'));
    if (doc.title !== undefined) doc.title = `slot ${slot}`;

    function onKey(e) {
      const d = keyDir(e);
      if (!d) return false;
      if (e.preventDefault) e.preventDefault();
      if (e.stopPropagation) e.stopPropagation();
      api.step(d);
      return true;
    }
    function onLost() { if (!loading) lost++; }
    // the old scene: its main WebGL context lost first (contexts do not pile up over many switches), then removed
    function teardown(f) {
      if (!f) return;
      let w = null;
      try { w = f.contentWindow; } catch (e) { w = null; }
      if (w) {
        try { w.removeEventListener('keydown', onKey, true); w.removeEventListener('cv-controls', sendControls); } catch (e) {}
        try { w.document.removeEventListener('webglcontextlost', onLost, true); } catch (e) {}
        try {
          const c = w.document.getElementById('c');
          for (const t of ['webgl2', 'webgl']) {
            const g = c && c.getContext ? c.getContext(t) : null;
            if (g) { const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); break; }
          }
        } catch (e) { /* a scene without a WebGL #c */ }
      }
      try { f.src = 'about:blank'; } catch (e) {}
      try { if (f.remove) f.remove(); else if (f.parentNode) f.parentNode.removeChild(f); } catch (e) {}
    }
    function stopWaiting() {
      if (poll !== null) { clearI(poll); poll = null; }
      if (deadline !== null) { clearT(deadline); deadline = null; }
    }
    function ready(sw, timedOut) {
      stopWaiting();
      loading = false;
      if (timedOut) sw.timeout = true; else sw.lockedAt = now();
      setCover(panicMode === 'blackout');
      if (pageControls()) sendControls();   // a hosted scene's own knobs, now that it runs
    }
    function locked(w) {
      try { const s = w && w.__qa && w.__qa.sharedClock; return !!(s && s.state === 'locked'); } catch (e) { return false; }
    }
    function show(i) {
      index = step(i, 0, n); pending = false;
      const my = ++token, sw = { i: index, set: setName, name: set.scenes[index].name || set.scenes[index].page, url: url(index), t0: now(), loadAt: null, lockedAt: null, timeout: false };
      cur = { set, entry: set.scenes[index], name: sw.name, url: sw.url };
      switches.push(sw); if (switches.length > SWITCHES_KEPT) switches.shift();
      setCover(true); loading = true;   // black at once: no flash of the old or a half-drawn scene
      stopWaiting();
      teardown(frame); frame = null;
      const f = doc.createElement('iframe');
      f.setAttribute('allow', 'autoplay; microphone');
      f.setAttribute('title', `slot ${slot}: ${sw.name}`);
      f.className = 'scene';
      f.addEventListener('load', () => {
        if (my !== token) return;
        let w = null;
        try { w = f.contentWindow; } catch (e) { w = null; }
        if (!w || (w.location && w.location.href === 'about:blank')) return;
        sw.loadAt = now(); loads++;
        try { w.addEventListener('keydown', onKey, true); w.addEventListener('cv-controls', sendControls); } catch (e) {}   // a button press: the lights again
        try { w.document.addEventListener('webglcontextlost', onLost, true); } catch (e) {}
        try { if (panicMode !== 'off' && w.__panic && w.__panic.set) w.__panic.set(panicMode); } catch (e) {}
        try { if (w.focus) w.focus(); } catch (e) {}
        if (locked(w)) { ready(sw, false); return; }
        poll = setI(() => { if (my === token && locked(w)) ready(sw, false); }, pollMs);
      });
      deadline = setT(() => { if (my === token && loading) ready(sw, true); }, readyMs);
      f.src = sw.url;
      stage.appendChild(f);
      frame = f;
      sendControls();
      return sw;
    }
    function useSet(next, name) {
      if (!next || !Array.isArray(next.scenes) || !next.scenes.length) throw new Error('useSet: a set with scenes');
      const at = cur ? cur.url : null, hits = [];
      next.scenes.forEach((_, j) => { if (at && sameScene(urlIn(next, j), at)) hits.push(j); });
      set = next; n = next.scenes.length; setName = typeof name === 'string' && name ? name : 'show';
      if (hits.length) { index = hits.reduce((b, j) => (Math.abs(j - index) < Math.abs(b - index) ? j : b), hits[0]); pending = false; }
      else { pending = true; index = step(SLOT_NAMES.indexOf(slot), 0, n); }
      sets.push({ t: now(), set: setName, found: !pending, index: pending ? null : index });
      if (sets.length > SWITCHES_KEPT) sets.shift();
      return { set: setName, kept: !!cur, found: !pending, index: pending ? null : index };
    }
    function onMessage(msg) {
      // review #536: a fresh "use it now" always loads (the same name again: the set was saved anew); a late one (the
      // relay's replay to a page that joins) only when this slot was not opened on a set by its address, and only
      // when it names another set than this slot's
      if (msg && msg.type === 'set' && typeof msg.name === 'string') {
        if (typeof o.onSet === 'function' && (!msg.late || (!o.addressSet && msg.name !== setName))) o.onSet(msg.name);
        return;
      }
      const d = slotCommand(msg, slot);
      if (d) { api.step(d); return; }
      if (msg && msg.type === 'controls-ask') { sendControls(); return; }
      if (msg && msg.type === 'panic' && PANIC[msg.mode]) {
        panicMode = PANIC[msg.mode];
        if (panicMode === 'blackout') setCover(true);
        else if (!loading) setCover(false);
      }
    }
    const api = {
      show, onMessage, onKey, useSet,
      // from a scene the new set does not have: next is the slot's start scene, previous the one before it
      step(dir) { steps++; return show(pending ? (dir > 0 ? index : step(index, -1, n)) : step(index, dir, n)); },
      get frame() { return frame; },
      get qa() {
        return { slot, set: setName, index: pending ? null : index, scene: cur ? cur.name : (set.scenes[index].name || set.scenes[index].page), url: cur ? cur.url : url(index), n, loading, coverOn: coverOn(),
          panicMode, loads, lost, controls: knobsNow(), controlsSent, frames: stage && stage.querySelectorAll ? stage.querySelectorAll('iframe').length : null,
          switches: switches.map(s => ({ ...s })), sets: sets.map(s => ({ ...s })) };
      },
      stop() { stopWaiting(); token++; teardown(frame); frame = null; },
    };
    if (o.win && o.win.addEventListener) o.win.addEventListener('keydown', onKey, true);
    if (o.channel) o.channel.onmessage = e => onMessage(e && e.data);
    return api;
  }

  const api = { SLOT_NAMES, READY_MS, KEYS, KNOB_OFFSET, SLOT_KNOBS, parseSlot, startIndex, step, slotCommand, keyDir, slotKnobs, controls, sameScene, create };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SlotLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
