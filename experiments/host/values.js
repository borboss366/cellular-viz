// Controls, stage 3 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "Positions"): the values a hosted scene's knobs and faders
// hold, under the set's map (?map; host/map.js resolveMap places them).
//   - A knob runs in relative mode: the conductor sends { type: 'step', slot, control: 'knob1'-'knob12', steps, delta }
//     (clock.onStep) and the host holds the value: a range moves by delta (steps over the conductor's knob turn) from
//     where the scene has it, clamped to 0..1, with no end stop to run into; a choice keeps a position 0..1 cut into as
//     many parts as it has values and is told the value of its part. Kept in the slot window's sessionStorage per
//     scene, so a scene switched out and back, or reloaded, gets them again.
//   - A fader is where it is: its value is the conductor's position for it (clock.fader(n): the slot's 2nd to 4th
//     fader, slot B's half in), taken at once when the scene starts. Null until the conductor knows it.
//   - A value never touched is null: the scene keeps its own (its macro, its option, its default), as before.
// The scene reads them as it read the controller's knobs: install() answers the clock's knobs, knob(n) and beatGain(n)
// for the page with the scene's ranges by their place (beat = 1; the *Knob options host/map.js wrote), so the page's
// own code (Hodge's dive, Neon Lines' thickness, every beat gain) needs no change. That list carries held: true; the
// pick-ups (host/knobs.js and the two pages' own) let such a value through at once: the host has no stale knob to hide.
//   createValues({ resolved, mod, clock, Clock, params, adapter, scene, slot, store, key, now, changed }) ->
//     { message(m), of(name), shown(name), table(), install(), touched }
import { VIRTUAL } from './map.js';
export const CHANGED_MS = 100;   // the slot window hears of a turned knob at most this often (its display text)
const unit = x => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : null);

export function createValues({ resolved, mod, clock, Clock, params = {}, adapter = {}, scene = null, slot = null, store = null, key = '', now = () => 0, changed = () => {} }) {
  const decl = new Map((mod.CONTROLS || []).map(c => [c.name, c]));
  const on = resolved.list.filter(x => x.control && (x.control.startsWith('knob') || x.control.startsWith('fader')) && (x.kind === 'range' || x.kind === 'choice'));
  const byControl = new Map(on.filter(x => x.control.startsWith('knob')).map(x => [x.control, x]));
  const macros = (mod.MACROS || []).map(m => m.name);
  // only this scene's knob values from 0 to 1 come back (a map changed since, or another pin's value: dropped with a
  // line; stored settings are checked on load, sets stage 2)
  let heldText = null, held = null; try { heldText = store ? store.getItem(key) : null; held = JSON.parse(heldText ?? '{}'); } catch (e) { held = null; }
  const warnHeld = why => { try { console.warn(`stored setting ${key} (knob values): ${why}; dropped to the default`); } catch (e) { /* no console */ } };
  if (!held || typeof held !== 'object' || Array.isArray(held)) { if (heldText !== null) warnHeld('not an object of values'); held = {}; }
  const keptHeld = Object.entries(held).filter(([n, v]) => byControl.has((on.find(x => x.name === n) || {}).control) && typeof v === 'number' && v >= 0 && v <= 1);
  if (Object.keys(held).length > keptHeld.length) warnHeld(`${Object.keys(held).length - keptHeld.length} value(s) this scene does not take`);
  held = Object.fromEntries(keptHeld);
  let lastChanged = -Infinity, pending = null;

  const choiceOf = (x, pos) => { const vs = decl.get(x.name).values; return vs[Math.min(vs.length - 1, Math.floor(unit(pos) * vs.length))]; };
  // a range's value now: a fader's position, a knob's held value, or null (the scene's own)
  function of(name) {
    const x = on.find(y => y.name === name);
    if (!x || x.kind !== 'range') return null;
    if (x.fader) { let v = null; try { v = clock.fader(x.fader); } catch (e) { v = null; } return unit(v); }
    return name in held ? held[name] : null;
  }
  // what the monitor and the display show: a range's value (null: untouched), a choice's value
  const shown = name => { const x = on.find(y => y.name === name); return !x ? null : x.kind === 'choice' ? (name in held ? choiceOf(x, held[name]) : null) : of(name); };
  // where a range starts when its knob is first turned: what the scene has now
  function start(x) {
    const i = macros.indexOf(x.name);
    if (i >= 0 && params.macro && Number.isFinite(params.macro[i])) return unit(params.macro[i]);
    const d = decl.get(x.name);
    // a choice: the scene's own value when its params name one (Flow Lab's ?recipe=ink), else the declared default,
    // as createButtons starts a choice on a button (map.js)
    if (x.kind === 'choice') { const k = d.values.indexOf(d.values.includes(params[x.name]) ? params[x.name] : d.default); return (k + 0.5) / d.values.length; }
    return unit(d.default) ?? 0.5;
  }
  function tellChoice(x) {
    const v = choiceOf(x, held[x.name]);
    if (adapter.set && adapter.set(x.name, v, scene)) return;
  }
  function notify() {
    const t = now();
    if (t - lastChanged >= CHANGED_MS) { lastChanged = t; changed(); return; }
    if (pending === null) pending = setTimeout(() => { pending = null; lastChanged = now(); changed(); }, CHANGED_MS);
  }
  function message(m) {
    if (!m || m.type !== 'step' || m.slot !== (slot || 'A')) return false;
    const x = byControl.get(m.control), d = Number(m.delta);
    if (!x || !Number.isFinite(d)) return false;
    const before = x.kind === 'choice' ? choiceOf(x, held[x.name] ?? start(x)) : null;
    held[x.name] = Math.max(0, Math.min(1, (x.name in held ? held[x.name] : start(x)) + Math.max(-1, Math.min(1, d))));
    try { if (store) store.setItem(key, JSON.stringify(held)); } catch (e) { /* not kept */ }
    if (x.kind === 'choice' && choiceOf(x, held[x.name]) !== before) tellChoice(x);
    api.touched++;
    notify();
    return true;
  }
  // the scene's ranges by their place (beat = 1), for the page's *Knob options: the values above, held: true
  function table() {
    const t = new Array(VIRTUAL).fill(null);
    for (const x of on) if (x.kind === 'range' && x.virt >= 1 && x.virt <= VIRTUAL) t[x.virt - 1] = of(x.name);
    t.held = true;
    return t;
  }
  // the clock answers the page's knob reads with the table (only this page's clock; the conductor's knobs stay
  // there for the scenes not on the host)
  function install() {
    Object.defineProperty(clock, 'knobs', { get: table, configurable: true, enumerable: true });
    clock.knob = n => (Number.isInteger(n) && n >= 1 && n <= VIRTUAL ? table()[n - 1] : null);
    clock.beatGain = n => Clock.beatGain(Number.isInteger(n) && n >= 1 && n <= VIRTUAL ? table()[n - 1] : null);
    clock.onStep = m => message(m);
    return api;
  }
  // a choice kept from before a reload: told once, after the scene's init
  function restore() { for (const x of on) if (x.kind === 'choice' && x.name in held) tellChoice(x); }
  const api = { message, of, shown, table, install, restore, touched: 0, dispose() { if (pending !== null) { clearTimeout(pending); pending = null; } } };
  return api;
}
