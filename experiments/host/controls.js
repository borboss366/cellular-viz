// The page's controls, as the three new-style pages wire them: the macro sliders, the trigger buttons and keys,
// Play / Mute / Fullscreen, the BPM slider, and each frame's controls object (the knobs through the pick-up, else
// the sliders / ?macroN; the macro named 'intensity' through the module's intensityOf; the beat gain).
// Every listener goes through on(), so dispose() removes them all.
//
// The controls seam: an adapter's controls(ctx) is called once, with ctx { clock, params, scene, now, knob(n, fallback)
// (knob n through its own pick-up, else fallback), press(i, holdMs), release(i), setMacro(i, v), sync() }, and returns
// { frame(c, t), event(ev) }, both optional. frame gets this frame's controls after the host's and returns them (it
// may add or change fields). event gets every raw input before the host acts on it: { type: 'macro', i, v, via
// 'slider' | 'qa' }, { type: 'press' | 'release', i, holdMs, via 'button' | 'key' | 'qa', e }, { type: 'down' | 'up',
// i, via 'button', e } (pointerdown; pointerup, pointercancel, pointerleave) and { type: 'keyup', key, e }; it returns
// true when it handled one, and the host then does nothing more with it. Only a scene with the seam gets the release
// listeners; one without it runs exactly as before.
// The route (#575): route(fn) is set once by createButtons (host/map.js); fn({ type: 'press' | 'release', i }) returns
// true when the host takes trigger i itself (a declared switch: the host flips its value). Asked after the seam and
// never for via 'controller', which is the host's own press, so a switch told through its trigger cannot loop.
import { knobOr, beatGainOf, pickupCreate } from './knobs.js';

export function createControls({ win, doc, mod, adapter, params, clock, state, now, extraControls = null, values = null }) {
  const { default: scene, MACROS, TRIGGERS, intensityOf } = mod;
  const $ = id => (doc && typeof doc.getElementById === 'function' ? doc.getElementById(id) : null);
  const offs = [];
  const on = (target, type, fn, opts) => {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn, opts); offs.push(() => target.removeEventListener(type, fn, opts));
  };
  const picks = pickupCreate();
  const keys = TRIGGERS.map(t => String(t.key || '').toLowerCase()).join('');

  // the sliders and buttons the pages write by hand, built from MACROS and TRIGGERS into #macros and #triggers
  function build() {
    const box = $('macros'), tbox = $('triggers');
    if (box && typeof doc.createElement === 'function') MACROS.forEach((m, i) => {
      const n = i + 1, row = doc.createElement('div'); row.className = 'row';
      const label = doc.createElement('label'); label.htmlFor = 'm' + n; label.textContent = `${n} ${m.name}`;
      const input = doc.createElement('input'); input.id = 'm' + n; input.type = 'range'; input.min = '0'; input.max = '1'; input.step = '0.01';
      const out = doc.createElement('output'); out.id = 'm' + n + 'Out';
      row.appendChild(label); row.appendChild(input); row.appendChild(out); box.appendChild(row);
    });
    if (tbox && typeof doc.createElement === 'function') TRIGGERS.forEach((t, i) => {
      const b = doc.createElement('button'); b.id = 't' + (i + 1); b.textContent = `${t.key} ${t.label}`; tbox.appendChild(b);
    });
  }

  let seam = null;
  const handled = ev => !!(seam && typeof seam.event === 'function' && seam.event(ev));
  let routeFn = null;
  const routed = (type, i, via) => via !== 'controller' && !!(routeFn && routeFn({ type, i }));
  const applyMacro = (i, v) => { params.macro[i - 1] = Math.max(0, Math.min(1, +v)); sync(); return params.macro[i - 1]; };
  function setMacro(i, v, via = 'qa') {
    if (!(i >= 1 && i <= MACROS.length)) return null;
    if (handled({ type: 'macro', i, v: +v, via })) return params.macro[i - 1];
    return applyMacro(i, v);
  }
  const press = (i, holdMs = 0) => scene.press(i, holdMs, now());
  const release = i => (typeof scene.release === 'function' ? scene.release(i, now()) : false);
  const pressTrigger = (i, holdMs = 0, via = 'qa', e) => (handled({ type: 'press', i, holdMs, via, e }) || routed('press', i, via) ? true : press(i, holdMs));
  const releaseTrigger = (i, via = 'qa', e) => (handled({ type: 'release', i, via, e }) || routed('release', i, via) ? true : release(i));
  function sync() {
    for (let i = 1; i <= MACROS.length; i++) {
      const s = $('m' + i), o = $('m' + i + 'Out');
      if (s) s.value = params.macro[i - 1];
      if (o) o.textContent = params.macro[i - 1].toFixed(2);
    }
    const b = $('bpm'), bo = $('bpmOut'), mu = $('mute');
    if (b) b.value = params.bpm;
    if (bo) bo.textContent = String(params.bpm);
    if (mu && mu.classList) mu.classList.toggle('on', params.muted);
  }

  function wire() {
    for (let i = 1; i <= MACROS.length; i++) on($('m' + i), 'input', e => setMacro(i, parseFloat(e.target.value), 'slider'));
    for (let i = 1; i <= TRIGGERS.length; i++) on($('t' + i), 'click', e => pressTrigger(i, 0, 'button', e));
    const typing = e => e.target && (e.target.tagName === 'TEXTAREA' || (e.target.tagName === 'INPUT' && e.target.type === 'text'));
    on(win, 'keydown', e => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (typing(e)) return;
      const k = keys.indexOf(e.key.toLowerCase());
      if (k >= 0) { e.preventDefault(); pressTrigger(k + 1, 0, 'key', e); }
    });
    if (seam && typeof seam.event === 'function') {
      for (let i = 1; i <= TRIGGERS.length; i++) {
        on($('t' + i), 'pointerdown', e => handled({ type: 'down', i, via: 'button', e }));
        for (const t of ['pointerup', 'pointercancel', 'pointerleave']) on($('t' + i), t, e => handled({ type: 'up', i, via: 'button', e }));
      }
      on(win, 'keyup', e => { if (!typing(e)) handled({ type: 'keyup', key: e.key, e }); });
    }
    on($('bpm'), 'input', e => { params.bpm = parseFloat(e.target.value); sync(); });
    const play = $('play');
    on(play, 'click', () => {
      if (clock.playing) { clock.stop(); play.textContent = '▶ Play'; }
      else { clock.start(); state.clockStart = now(); if (typeof scene.reset === 'function') scene.reset(); play.textContent = '■ Stop'; }
    });
    on($('mute'), 'click', () => { params.muted = !params.muted; clock.setMuted(params.muted); sync(); });
    on($('full'), 'click', () => {
      const w = $('wrap');
      if (!w) return;
      (doc.fullscreenElement ? doc.exitFullscreen() : w.requestFullscreen()).catch(() => {});
    });
  }

  // this frame's controls (#85 contract); state.ctlNow is what __qa shows
  // controls, stage 3: a held macro that the scene reads from its own macro table (params.macro, or the page's own
  // sliders behind the seam: Hodge, Neon Lines, Lattice Gas' tempo) moves that table as its slider would, once per change
  const pushed = {};
  function controls(t) {
    const c = {};
    MACROS.forEach((m, i) => {
      // controls, stage 3: a macro on a knob or a fader (host/values.js) once it has a value; else as before
      const held = values ? values.of(m.name) : null;
      if (held !== null && m.name !== 'intensity' && !(adapter.knobs && m.name in adapter.knobs) && pushed[m.name] !== held) { pushed[m.name] = held; setMacro(i + 1, held, 'controller'); }
      if (held !== null) c[m.name] = m.name === 'intensity' ? intensityOf(held) : held;
      else if (m.name === 'intensity') c.intensity = intensityOf(params.macro[i]);
      else if (adapter.knobs && m.name in adapter.knobs) c[m.name] = knobOr(clock, picks, params[m.name + 'Knob'], params.macro[i]);
      else c[m.name] = params.macro[i];
    });
    c.beatGain = state.qaBeatG !== null ? state.qaBeatG : beatGainOf(clock, params.beatKnob, params.beatGain);
    if (extraControls) Object.assign(c, extraControls(t));
    return (state.ctlNow = seam && typeof seam.frame === 'function' ? seam.frame(c, t) : c);
  }

  if (typeof adapter.controls === 'function') {
    const own = {};   // the seam's knobs have their own pick-up, apart from the macros'
    const knob = (n, fallback) => knobOr(clock, own[n] || (own[n] = pickupCreate()), n, fallback);
    seam = adapter.controls({ clock, params, scene, now, knob, press, release, setMacro: applyMacro, sync }) || null;
  }
  build(); wire();
  const route = fn => { routeFn = typeof fn === 'function' ? fn : null; };
  return { setMacro, pressTrigger, releaseTrigger, route, sync, controls, dispose() { while (offs.length) offs.pop()(); } };
}
