// The stage window (docs/CELLULAR_VIZ_BRIEF_STAGE_WINDOW.md, the user, 2 Dec): one page, fullscreen on the projector,
// that holds both slots and mixes them itself, so no window capture sits between the scene and the projector.
// stage.html has two layers, each the slot page as it is: an iframe on slot.html?slot=A and one on slot.html?slot=B,
// both the size of the window, B over A. Everything a slot does (stepping, its cover, its knobs, panic, ?set=test) stays
// in the slot; the stage only sets each layer's level:
//   - { type: 'mix', v: 1, a, b } on the shared clock's channel (the conductor, when fader 1 or 5 moves): the levels,
//     0 to 1 (clamped; a missing, NaN or non-number value keeps that layer's level); other types and versions ignored
//   - { type: 'mix-ask', v: 1 } is sent on load, so a reloaded stage gets the present levels from the conductor
//   - a level is the layer's opacity, eased linearly over EASE_MS (about 30 ms) so a fader does not step; the ease
//     starts from where the level is, so it never overshoots
//   - B adds its light to A (mix-blend-mode: plus-lighter, how two layers of light mix on a projector); ?blend=over puts
//     B over A as plain opacity
//   - a layer at level 0 keeps running (opacity 0, never display:none or visibility:hidden), so it is there the moment
//     its fader comes up
// Start values with no message yet: A 1, B 0; ?a= and ?b= set them. ?sceneA=N / ?sceneB=N (1-based) start a slot on
// scene N (the slot's ?scene=). Every other query key goes to both slots as it is (?set=test, ?in=<label>, ...).
// The monitor (worker 3's stage-monitor.html) is opened by W or the button with win.open('stage-monitor.html',
// 'stage-monitor', MONITOR.features: a popup window) and reads window.__stage = { levels: { a, b } (applied), target: { a, b }, blend, layers: { A, B } }.
//   StageLib.parseQuery(search) -> { blend: 'plus' | 'over', a, b, pass: [[key, value]], scene: { A, B } }
//   StageLib.clamp(x) -> x in 0..1, or null for anything but a finite number
//   StageLib.mixLevels(msg) -> { a?, b? } (the valid levels of a mix v1 message), else null
//   StageLib.slotSrc(slot, q) -> 'slot.html?slot=A&...'
//   StageLib.ramp(level, to, t) / eased(ramp, t): the linear ease
//   StageLib.create({ doc, win, search, channel, now, raf, setInterval, clearInterval, setTimeout, clearTimeout })
//     -> { levels, target, blend, layers, onMessage(msg), tick(t), onKey(e), giveFocus(), passKey(e), qa, stop() }
// No click on the stage after setup (the user, 10 Dec). A click still goes fullscreen, then gives the focus back to the
// scene in front (the slot with the higher level); a key the stage's own page hears that is not F or W goes on to that
// scene as the same keydown / keyup, so a scene's keys work after a click. W opens the monitor only before F: opening a
// window ends the stage's fullscreen (measured on the Mac, 13 Dec), so during the show it does nothing.
(function (root) {
  'use strict';
  const SLOTS = ['A', 'B'];
  const BLENDS = { plus: 'plus-lighter', over: 'normal' };
  const EASE_MS = 30, IDLE_MS = 1000, HOOK_MS = 250;
  const START = { a: 1, b: 0 };
  // a window, not a tab: window.open(url, name) alone opens a tab, which hides the stage (its rAF stops, fullscreen
  // ends). The features make it a popup window on the laptop's screen, at the monitor's size
  // The key is W, not M: M is the conductor's Mark, and whichever window has the focus takes the key (3 Dec). W is
  // bound nowhere else: not in the conductor (conductor.mjs pageKey, with or without Shift), not in clock.js FIX_KEYS
  // (Shift + A H D F R L 1 0 , .), not in panic.js (B, `) and not in a scene of the set (z x c v t d l [ ]).
  const MONITOR = { url: 'stage-monitor.html', name: 'stage-monitor', features: 'popup,width=1280,height=400', key: 'w' };
  // the stage's own query keys; the rest goes to both slots ('slot' and 'scene' are per slot)
  const OWN = ['blend', 'a', 'b', 'sceneA', 'sceneB', 'slot', 'scene'];

  const clamp = x => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : null);
  function pairs(search) {
    const s = String(search || '').replace(/^\?/, ''), out = [];
    if (!s) return out;
    for (const part of s.split('&')) {
      if (!part) continue;
      const i = part.indexOf('='), k = i < 0 ? part : part.slice(0, i), v = i < 0 ? '' : part.slice(i + 1);
      try { out.push([decodeURIComponent(k.replace(/\+/g, ' ')), decodeURIComponent(v.replace(/\+/g, ' '))]); } catch (e) { /* a broken escape: skipped */ }
    }
    return out;
  }
  function parseQuery(search) {
    const q = pairs(search), get = k => { const p = q.filter(x => x[0] === k).pop(); return p ? p[1].trim() : ''; };
    const level = (k, def) => { const s = get(k), v = s === '' ? null : clamp(Number(s)); return v === null ? def : v; };
    const scene = k => { const n = parseInt(get(k), 10); return Number.isInteger(n) && n >= 1 ? n : null; };
    return { blend: get('blend') === 'over' ? 'over' : 'plus', a: level('a', START.a), b: level('b', START.b),
      scene: { A: scene('sceneA'), B: scene('sceneB') }, pass: q.filter(x => !OWN.includes(x[0])) };
  }
  /** a channel message -> the levels it sets ({ a?, b? }), or null when it is not a mix v1 with a valid level */
  function mixLevels(msg) {
    if (!msg || typeof msg !== 'object' || msg.type !== 'mix' || msg.v !== 1) return null;
    const out = {}, a = clamp(msg.a), b = clamp(msg.b);
    if (a !== null) out.a = a;
    if (b !== null) out.b = b;
    return a === null && b === null ? null : out;
  }
  function slotSrc(slot, q) {
    const e = encodeURIComponent, parts = [`slot=${slot}`];
    if (q.scene && q.scene[slot]) parts.push(`scene=${q.scene[slot]}`);
    for (const [k, v] of q.pass || []) parts.push(v === '' ? e(k) : `${e(k)}=${e(v)}`);
    return `slot.html?${parts.join('&')}`;
  }
  // the linear ease: from the level where it is now to the target over EASE_MS; never past the target
  const ramp = (from, to, t, ms = EASE_MS) => ({ from, to, t0: t, ms });
  function eased(r, t) {
    const k = r.ms > 0 ? (t - r.t0) / r.ms : 1;
    if (!(k < 1)) return r.to;
    if (!(k > 0)) return r.from;
    return r.from + (r.to - r.from) * k;
  }

  function create(o) {
    const doc = o.doc, win = o.win, q = parseQuery(o.search !== undefined ? o.search : (win && win.location && win.location.search));
    const now = o.now || (() => (root.performance ? root.performance.now() : Date.now()));
    const raf = o.raf || (f => root.requestAnimationFrame(f)), caf = o.caf || (h => root.cancelAnimationFrame && root.cancelAnimationFrame(h));
    const setI = o.setInterval || ((f, ms) => root.setInterval(f, ms)), clearI = o.clearInterval || (h => root.clearInterval(h));
    const setT = o.setTimeout || ((f, ms) => root.setTimeout(f, ms)), clearT = o.clearTimeout || (h => root.clearTimeout(h));
    const holder = doc.getElementById('layers') || doc.body, button = doc.getElementById('monitor');
    const levels = { a: q.a, b: q.b }, target = { a: q.a, b: q.b };
    const ramps = { a: ramp(q.a, q.a, now(), 0), b: ramp(q.b, q.b, now(), 0) };
    const shown = { a: null, b: null };   // the opacity last written, so a still level writes nothing
    let mixes = 0, ignored = 0, asks = 0, passed = 0, frames = 0, stopped = false, rafId = null, idleT = null, monitor = null;
    const hooked = typeof WeakSet === 'function' ? new WeakSet() : null;

    const layers = {};
    for (const slot of SLOTS) {
      const f = doc.createElement('iframe');
      f.setAttribute('allow', 'autoplay; microphone');   // slot.html gives its scene the same; a frame can only pass on what it has
      f.setAttribute('title', `slot ${slot}`);
      f.className = 'layer';
      f.id = `layer${slot}`;
      f.src = slotSrc(slot, q);
      holder.appendChild(f);
      layers[slot] = f;
    }
    if (layers.B.style) layers.B.style.mixBlendMode = BLENDS[q.blend];

    function paint() {
      for (const [k, slot] of [['a', 'A'], ['b', 'B']]) {
        if (shown[k] === levels[k]) continue;
        shown[k] = levels[k];
        if (layers[slot].style) layers[slot].style.opacity = String(levels[k]);
      }
    }
    function tick(t) {
      frames++;
      levels.a = eased(ramps.a, t);
      levels.b = eased(ramps.b, t);
      paint();
    }
    function loop(t) { if (stopped) return; tick(typeof t === 'number' ? t : now()); rafId = raf(loop); }

    function onMessage(msg) {
      const l = mixLevels(msg);
      if (!l) { if (msg && msg.type === 'mix') ignored++; return false; }
      mixes++;
      const t = now();
      for (const k of ['a', 'b']) {
        if (l[k] === undefined || l[k] === target[k]) continue;
        ramps[k] = ramp(eased(ramps[k], t), l[k], t);
        target[k] = l[k];
      }
      return true;
    }
    function ask() {
      if (!o.channel || typeof o.channel.postMessage !== 'function') return false;
      try { o.channel.postMessage({ type: 'mix-ask', v: 1 }); asks++; return true; } catch (e) { return false; }
    }

    function fullscreen() {
      const el = doc.documentElement;
      if (doc.fullscreenElement || !el || !el.requestFullscreen) return;
      try { const p = el.requestFullscreen(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
    }
    function openMonitor() {
      try { monitor = win.open(MONITOR.url, MONITOR.name, MONITOR.features); } catch (e) { monitor = null; }
      return monitor;
    }
    function onKey(e) {
      if (!e || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
      const k = String(e.key || '').toLowerCase();
      if (k === 'f') fullscreen();
      // opening a window ends the stage's fullscreen (measured on the Mac, 13 Dec): during the show W does nothing; the
      // monitor is opened at setup, before F (the user's rule, 10 Dec: no click on the stage after setup)
      else if (k === MONITOR.key) { if (!doc.fullscreenElement) openMonitor(); }
      else return false;
      if (e.preventDefault) e.preventDefault();
      return true;
    }
    // the scene in front: the slot with the higher level (A on a tie), and its scene's window
    function front() { return (target.b > target.a ? 'B' : 'A'); }
    function sceneWindow(slot) {
      let w = null, s = null;
      try { w = layers[slot].contentWindow; } catch (e) { w = null; }
      try { const f = w && w.document && w.document.querySelector('iframe.scene'); s = f ? f.contentWindow : null; } catch (e) { s = null; }
      return s || w;
    }
    // a click takes the focus to the stage's own page, where only F and W are heard (10 Dec: Aurora's Z and X went
    // nowhere after a click): the focus goes back to the scene in front, as slot.js gives it on a load
    function giveFocus() {
      const w = sceneWindow(front());
      try { if (w && w.focus) { w.focus(); return true; } } catch (e) {}
      return false;
    }
    // a key the stage's own page hears that is not its own (F, W) goes on to the scene in front, then the focus does too
    function passKey(e) {
      if (!e || e.ctrlKey || e.metaKey || e.altKey) return false;
      const w = sceneWindow(front());
      let sent = false;
      try {
        const K = w && w.KeyboardEvent, d = w && w.document;
        if (K && d) {
          d.dispatchEvent(new K(e.type, { key: e.key, code: e.code, keyCode: e.keyCode, which: e.which, shiftKey: !!e.shiftKey,
            repeat: !!e.repeat, location: e.location || 0, bubbles: true, cancelable: true }));
          sent = true; passed++;
        }
      } catch (e2) { sent = false; }
      if (sent && e.type === 'keydown') giveFocus();
      return sent;
    }
    function onStageKey(e) { if (!onKey(e) && e && e.type === 'keydown') passKey(e); }
    function onStageKeyUp(e) { if (!e || String(e.key || '').toLowerCase() === 'f' || String(e.key || '').toLowerCase() === MONITOR.key) return; passKey(e); }
    // the slots and their scenes take the focus (slot.js focuses each new scene), so F and W are heard in every frame
    // of the stage: each layer's window and its current scene's window, hooked once each
    function hookFrames() {
      if (!hooked) return;
      for (const slot of SLOTS) {
        let w = null;
        try { w = layers[slot].contentWindow; } catch (e) { w = null; }
        const wins = [w];
        try { const s = w && w.document && w.document.querySelector('iframe.scene'); if (s) wins.push(s.contentWindow); } catch (e) {}
        for (const x of wins) {
          if (!x || hooked.has(x)) continue;
          try { x.addEventListener('keydown', onKey, true); hooked.add(x); } catch (e) {}
        }
      }
    }
    // no cursor and no button after IDLE_MS without movement; the button only before fullscreen
    function wake() {
      if (doc.body && doc.body.classList) doc.body.classList.remove('idle');
      if (idleT !== null) clearT(idleT);
      idleT = setT(() => { idleT = null; if (doc.body && doc.body.classList) doc.body.classList.add('idle'); }, IDLE_MS);
    }
    const onFs = () => { if (doc.body && doc.body.classList) doc.body.classList.toggle('fs', !!doc.fullscreenElement); };

    if (win && win.addEventListener) { win.addEventListener('keydown', onStageKey, true); win.addEventListener('keyup', onStageKeyUp, true); }
    if (doc.addEventListener) {
      doc.addEventListener('click', e => { if (button && e && e.target === button) return; fullscreen(); giveFocus(); });
      doc.addEventListener('mousemove', wake);
      doc.addEventListener('fullscreenchange', onFs);
    }
    if (button && button.addEventListener) button.addEventListener('click', e => { if (e && e.stopPropagation) e.stopPropagation(); openMonitor(); });
    if (o.channel) o.channel.onmessage = e => onMessage(e && e.data);
    const hookI = setI(hookFrames, HOOK_MS);
    paint();
    wake();
    ask();
    rafId = raf(loop);

    const api = {
      levels, target, blend: q.blend, layers,
      onMessage, tick, onKey, ask, openMonitor, giveFocus, passKey,
      get qa() {
        return { levels: { ...levels }, target: { ...target }, blend: q.blend, mixes, ignored, asks, frames, passed,
          src: { A: layers.A.src, B: layers.B.src }, monitorOpen: !!(monitor && !monitor.closed) };
      },
      stop() { stopped = true; if (rafId !== null) caf(rafId); clearI(hookI); if (idleT !== null) clearT(idleT); },
    };
    return api;
  }

  const api = { SLOTS, BLENDS, EASE_MS, IDLE_MS, START, MONITOR, clamp, parseQuery, mixLevels, slotSrc, ramp, eased, create };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StageLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
