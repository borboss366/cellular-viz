// Stored settings, checked on load (docs/CELLULAR_VIZ_BRIEF_SETS.md stage 2; the user's ruling 4, 14 Dec). localStorage
// is per origin, so every pin served on the show's port (http://localhost:8790) shares it: a value one pin stored can
// meet another pin's code. Every key a show page reads back is listed here with what this code accepts; a bad or
// unknown value is dropped to the default with one line (console.warn, and the page's notice when it has one), never a
// crash and never a silent wrong value. A stored value only restores where something starts after a reload: the
// controller's next message replaces it (the controller is the one source of truth for values).
//
//   StoredLib.read(storage, key, { warn, say }) -> the value, or the key's default; an absent key is the default, quietly
//   StoredLib.KEYS[key] = { what, check(text) -> { value } | { value, dropped: 'why' } , fallback }
//
// Pages that load this file: clock-conductor.html (and midi-controller.js through it), audition.html (13-flow-lab.html did
// until Flow Lab moved onto the scene host; its saved looks are no longer read, the key's check stays for old storage).
// audio-in.js and the scene host's sessionStorage (host/values.js, host/map.js) run in every scene page, which does
// not load this file: they keep their own check of the same rule, and qa/runner/test/stored.test.mjs holds the two
// to the same answers.
(function (root) {
  'use strict';
  const OFFSET_MIN = -100, OFFSET_MAX = 500, KNOB_TURN_MIN = 8, KNOB_TURN_MAX = 512, KNOB_TURN = 96;
  const PROFILE_NAME = /^[\w .-]{1,40}$/, AUDITION_RE = /^audition-\d{8}-\d{6}$/, SCENE_PAGE = /^\d{2}-[a-z0-9-]+\.html$/;
  const VERDICTS = ['keep', 'maybe', 'drop'], NOTE_MAX = 500, DEVICE_MAX = 200, FLOW_SAVED_MAX = 12;
  const num = x => typeof x === 'number' && Number.isFinite(x);
  const obj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const parse = text => { try { return { v: JSON.parse(text) }; } catch (e) { return null; } };

  const oneOf = (vals, fallback) => ({ fallback, check: t => (vals.includes(t) ? { value: t } : { value: fallback, dropped: `not one of ${vals.join(', ')}` }) });

  const KEYS = {
    'cellular-viz.conductor.autoHold': { what: 'auto-hold on the conductor', ...oneOf(['on', 'off'], 'off') },
    'cellular-viz.conductor.knobTurn': {
      what: 'the knob turn (steps for a full turn)', fallback: KNOB_TURN,
      check: t => { const n = Number(t); return /^\d+$/.test(String(t)) && n >= KNOB_TURN_MIN && n <= KNOB_TURN_MAX ? { value: n } : { value: KNOB_TURN, dropped: `not a whole number from ${KNOB_TURN_MIN} to ${KNOB_TURN_MAX}` }; },
    },
    'cellular-viz.conductor.faders': {
      what: 'the faders the conductor remembers', fallback: null,
      check: t => {
        const p = parse(t), none = new Array(8).fill(null);
        if (!p || !Array.isArray(p.v) || p.v.length !== 8) return { value: none, dropped: 'not a list of 8' };
        const v = p.v.map(x => (num(x) && x >= 0 && x <= 1 ? x : null)), bad = p.v.filter((x, i) => x !== null && v[i] === null).length;
        return bad ? { value: v, dropped: `${bad} position(s) not from 0 to 1` } : { value: v };
      },
    },
    'conductor.profiles': {
      what: 'the offset profiles', fallback: {},
      check: t => {
        const p = parse(t);
        if (!p || !obj(p.v)) return { value: {}, dropped: 'not an object of profiles' };
        const out = {}, bad = [];
        for (const [n, x] of Object.entries(p.v)) {
          if (PROFILE_NAME.test(n) && obj(x) && num(x.offsetMs) && x.offsetMs >= OFFSET_MIN && x.offsetMs <= OFFSET_MAX) out[n] = { offsetMs: Math.round(x.offsetMs) };
          else bad.push(PROFILE_NAME.test(n) ? n : '(a bad name)');
        }
        return bad.length ? { value: out, dropped: `profile(s) ${bad.join(', ')}: a name of letters, digits, space . _ - and offsetMs from ${OFFSET_MIN} to ${OFFSET_MAX}` } : { value: out };
      },
    },
    'cellular-viz.lcxl3.page': { what: 'the controller page', ...oneOf(['beat', 'scene'], 'beat') },
    'cellular-viz.audioIn.device': {
      what: 'the audio input', fallback: null,
      check: t => (typeof t === 'string' && t.trim() && t.length <= DEVICE_MAX ? { value: t } : { value: null, dropped: `not a device name (1 to ${DEVICE_MAX} characters)` }),
    },
    'audition.verdicts': {
      what: 'the audition verdicts', fallback: {},
      check: t => {
        const p = parse(t);
        if (!p || !obj(p.v)) return { value: {}, dropped: 'not an object of verdicts' };
        const out = {}, bad = [];
        for (const [page, x] of Object.entries(p.v)) {
          const ok = SCENE_PAGE.test(page) && obj(x) && (x.verdict === null || x.verdict === undefined || VERDICTS.includes(x.verdict))
            && (x.note === undefined || (typeof x.note === 'string' && x.note.length <= NOTE_MAX));
          if (ok) out[page] = x; else bad.push(page);
        }
        return bad.length ? { value: out, dropped: `verdict(s) for ${bad.length} page(s)` } : { value: out };
      },
    },
    'audition.stamp': {
      what: 'the audition stamp', fallback: null,
      check: t => { const p = parse(t); return p && typeof p.v === 'string' && AUDITION_RE.test(p.v) ? { value: p.v } : { value: null, dropped: 'not audition-YYYYMMDD-HHMMSS' }; },
    },
    'flowlab.saved': {
      what: "Flow Lab's saved looks", fallback: [],
      check: t => {
        const p = parse(t);
        if (!p || !Array.isArray(p.v)) return { value: [], dropped: 'not a list' };
        // what 13-flow-lab.html read from a look with no guard: forces, obstacles and sources as lists (every preset
        // has all three), at least one palette colour (eff.palette[ci % length]), each obstacle's place and size, the
        // music's kick / snare / downbeat actions (read on every hit), and each source's colour index, rate and place
        // (a band, or x, y, r) (second review #532)
        const good = R => obj(R) && typeof R.name === 'string' && R.name.length <= 80 && obj(R.params) && Object.values(R.params).every(num)
          && Array.isArray(R.palette) && R.palette.length > 0 && R.palette.every(c => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c))
          && ['forces', 'obstacles', 'sources'].every(k => Array.isArray(R[k]) && R[k].every(obj))
          && R.forces.every(f => typeof f.type === 'string') && R.obstacles.every(o => num(o.x) && num(o.y) && num(o.r))
          && obj(R.music) && ['kick', 'snare', 'downbeat'].every(k => typeof R.music[k] === 'string')
          && R.sources.every(s => Number.isInteger(s.c) && s.c >= 0 && num(s.rate) && (s.band === 'top' || s.band === 'bottom' || (num(s.x) && num(s.y) && num(s.r))));
        const v = p.v.filter(good).slice(-FLOW_SAVED_MAX), bad = p.v.length - p.v.filter(good).length;
        return bad ? { value: v, dropped: `${bad} saved look(s) this Flow Lab cannot play` } : { value: v };
      },
    },
  };

  /** the stored value of a listed key, checked; absent (or storage blocked) is the default, quietly */
  function read(storage, key, { warn = (typeof console !== 'undefined' ? m => console.warn(m) : () => {}), say = null } = {}) {
    const k = KEYS[key];
    if (!k) throw new Error(`stored.js: ${key} is not a listed key`);
    let text = null;
    try { text = storage ? storage.getItem(key) : null; } catch (e) { text = null; }
    if (text === null || text === undefined) return typeof k.fallback === 'object' && k.fallback !== null ? JSON.parse(JSON.stringify(k.fallback)) : k.fallback;
    const r = k.check(text);
    if (r.dropped) {
      const line = `stored setting ${key} (${k.what}): ${r.dropped}; dropped to the default`;
      try { warn(line); } catch (e) { /* no console */ }
      if (say) try { say(line); } catch (e) { /* no notice */ }
    }
    return r.value;
  }

  const api = { KEYS, read, OFFSET_MIN, OFFSET_MAX, KNOB_TURN, KNOB_TURN_MIN, KNOB_TURN_MAX, DEVICE_MAX };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StoredLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
