// The page's controls, as the three new-style pages wire them: the macro sliders, the trigger buttons and keys,
// Play / Mute / Fullscreen, the BPM slider, and each frame's controls object (the knobs through the pick-up, else
// the sliders / ?macroN; the macro named 'intensity' through the module's intensityOf; the beat gain).
// Every listener goes through on(), so dispose() removes them all.
import { knobOr, beatGainOf, pickupCreate } from './knobs.js';

export function createControls({ win, doc, mod, adapter, params, clock, state, now, extraControls = null }) {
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

  function setMacro(i, v) {
    if (!(i >= 1 && i <= MACROS.length)) return null;
    params.macro[i - 1] = Math.max(0, Math.min(1, +v)); sync(); return params.macro[i - 1];
  }
  const pressTrigger = (i, holdMs = 0) => scene.press(i, holdMs, now());
  const releaseTrigger = i => scene.release(i, now());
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
    for (let i = 1; i <= MACROS.length; i++) on($('m' + i), 'input', e => setMacro(i, parseFloat(e.target.value)));
    for (let i = 1; i <= TRIGGERS.length; i++) on($('t' + i), 'click', () => pressTrigger(i));
    on(win, 'keydown', e => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && (e.target.tagName === 'TEXTAREA' || (e.target.tagName === 'INPUT' && e.target.type === 'text'))) return;
      const k = keys.indexOf(e.key.toLowerCase());
      if (k >= 0) { e.preventDefault(); pressTrigger(k + 1); }
    });
    on($('bpm'), 'input', e => { params.bpm = parseFloat(e.target.value); sync(); });
    const play = $('play');
    on(play, 'click', () => {
      if (clock.playing) { clock.stop(); play.textContent = '▶ Play'; }
      else { clock.start(); state.clockStart = now(); scene.reset(); play.textContent = '■ Stop'; }
    });
    on($('mute'), 'click', () => { params.muted = !params.muted; clock.setMuted(params.muted); sync(); });
    on($('full'), 'click', () => {
      const w = $('wrap');
      if (!w) return;
      (doc.fullscreenElement ? doc.exitFullscreen() : w.requestFullscreen()).catch(() => {});
    });
  }

  // this frame's controls (#85 contract); state.ctlNow is what __qa shows
  function controls(t) {
    const c = {};
    MACROS.forEach((m, i) => {
      if (m.name === 'intensity') c.intensity = intensityOf(params.macro[i]);
      else if (adapter.knobs && m.name in adapter.knobs) c[m.name] = knobOr(clock, picks, params[m.name + 'Knob'], params.macro[i]);
      else c[m.name] = params.macro[i];
    });
    c.beatGain = state.qaBeatG !== null ? state.qaBeatG : beatGainOf(clock, params.beatKnob, params.beatGain);
    if (extraControls) Object.assign(c, extraControls(t));
    return (state.ctlNow = c);
  }

  build(); wire();
  return { setMacro, pressTrigger, releaseTrigger, sync, controls, dispose() { while (offs.length) offs.pop()(); } };
}
