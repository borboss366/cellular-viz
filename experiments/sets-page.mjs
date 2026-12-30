// The sets page's logic (docs/CELLULAR_VIZ_BRIEF_SETS.md, "The page: sets.html", stage 4): pick, order, save, pin.
// No DOM here except the preview's frame (createPreview), so node's tests run all of it. sets.html draws it.
//
// The page writes no file. It talks to the page server through stage 3's calls only (qa/conduct-serve.mjs):
//   GET /api/sets, GET|PUT /api/sets/<name>, POST /api/sets/<name>/use, and GET /api/pin for the pin line.
// The controller stays the single source of truth for values: a set's options and map are only the starting layout,
// and an entry keeps the map and options it was loaded with, untouched (a hand-written map survives a save here).
//
//   cards(catalogue) / filterCards(cards, { q, notSeen })   the catalogue's scenes as cards, searched and filtered
//   previewUrl(card, options)   the scene's address for the preview: its own query and options, then PREVIEW_RIG over
//                               them (the metronome, no audio input, no relay, muted, the clean stage), so a preview
//                               never joins the show's relay or shared clock and never sends anything to the stage
//   choiceValue(card, options, name) / otherOptions(card, options)   what an entry's row shows: a choice's value (its
//                               old name too: Flow Lab's preset), and the options left for the tag
//   createModel(catalogue)      the set being built: load, add, remove, move, clear, setOption, setMap, text, dirty
//   saveSet / useSet            the server calls; useSet saves first when there are unsaved changes, and uses nothing
//                               when the save is refused
//   refusalLines(status, body)  a refusal in words, every reason as the server gave it
//   pinCommand(name, date)      the tools/pin-set.sh line to copy (the page never pins: no git from a browser click)
//   keptSeenText(card, date)    the set.json line and the pull request's sentence for a scene looked at and kept
//   createPreview(host, doc)    one preview frame at a time; the old one's WebGL context is lost on purpose, then the
//                               frame is blanked and removed before the next is made (the slot's three steps)
import { nameProblem } from './sets.mjs';

export const PREVIEW_RIG = Object.freeze({ clock: 'metronome', audio: 'clock', relay: '0', muted: '1', capture: '1' });
// the rig's keys a catalogue query or an entry's options could carry; the preview drops them before PREVIEW_RIG
const RIG_DROP = ['clock', 'audio', 'in', 'relay', 'muted', 'capture', 'map', 'device'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function cards(catalogue) {
  const list = (catalogue && Array.isArray(catalogue.scenes)) ? catalogue.scenes : [];
  return list.map(c => ({
    id: c.id, title: c.title || c.id, line: typeof c.line === 'string' && c.line ? c.line : null,
    still: typeof c.still === 'string' && c.still ? c.still : null, seen: c.seen === true,
    layout: c.layout, page: c.page, query: c.query || {},
    // a fixed page's listed values: the one option the page lets you pick; the same for a hosted scene that declares no
    // controls, and for an option a hosted scene also declares as a choice (Flow Lab's recipe: the address says where
    // the entry starts, the control changes it on the stage)
    options: Array.isArray(c.options) ? c.options : [],
    // stage 5: the declared controls a hosted scene's map places (null: none declared, a fixed layout)
    controls: Array.isArray(c.controls) ? c.controls : null,
    // the gestures a "pad" map line may name (controls stage 4, #653), [] for none
    gestures: Array.isArray(c.gestures) ? c.gestures : [],
    choices: (c.options || []).filter(o => Array.isArray(o.values) && o.values.length > 1
      && (c.layout === 'fixed' || !Array.isArray(c.controls) || c.controls.some(x => x && x.name === o.name && x.kind === 'choice'))).map(o => ({ name: o.name, values: o.values.slice() })),
    oldOptions: c.oldOptions && typeof c.oldOptions === 'object' ? { ...c.oldOptions } : {},
  }));
}

// an entry's value for one of its card's choices: under the choice's own name, else under an old name the scene still
// reads (Flow Lab's preset, now recipe: an entry saved before stage 5 shows its recipe, not "default"); undefined: none
export function choiceValue(card, options, name) {
  const o = options || {};
  if (Object.prototype.hasOwnProperty.call(o, name)) return o[name];
  for (const [was, now] of Object.entries((card && card.oldOptions) || {})) if (now === name && Object.prototype.hasOwnProperty.call(o, was)) return o[was];
  return undefined;
}
// an entry's options its card does not show as a choice (shown as a tag), old names of a choice left out
export function otherOptions(card, options) {
  const shown = new Set(((card && card.choices) || []).map(c => c.name)), old = (card && card.oldOptions) || {};
  return Object.entries(options || {}).filter(([k]) => !shown.has(k) && !shown.has(old[k]));
}

export function filterCards(list, { q = '', notSeen = false } = {}) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter(c => {
    if (notSeen && c.seen) return false;
    const hay = `${c.title} ${c.line || ''} ${c.id}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}

export function previewUrl(card, options = {}) {
  const q = {};
  for (const [k, v] of Object.entries({ ...(card.query || {}), ...(options || {}) })) if (!RIG_DROP.includes(k) && v !== null && v !== undefined) q[k] = String(v);
  Object.assign(q, PREVIEW_RIG);
  return `${card.page}?${new URLSearchParams(q).toString()}`;
}

// ---------- the set being built ----------
export function createModel(catalogue) {
  const byId = new Map(cards(catalogue).map(c => [c.id, c]));
  let name = '', from = null, readOnly = false, entries = [], saved = '[]', nextKey = 1;
  const wrap = entry => ({ key: nextKey++, entry });
  const body = () => JSON.stringify(entries.map(e => e.entry));
  const m = {
    // file: a set file ({ name, scenes }); from: the name it was read as; readOnly: under a pin (the server saves nothing)
    load(file, { as = null, readOnly: ro = false } = {}) {
      const scenes = file && Array.isArray(file.scenes) ? file.scenes : [];
      entries = scenes.map(e => wrap(e));   // the loaded object itself: its map and options are never rewritten
      name = as || (file && file.name) || '';
      from = as || (file && file.name) || null;
      readOnly = !!ro;
      saved = body();
    },
    // the show set (set.json's form) as a set's entries ({ s, options?, map? }), to start a set of your own from: it can
    // be changed here and saved under another name ("save as"); "show" itself is never saved (the server refuses it)
    loadShow(show, { readOnly: ro = false } = {}) {
      const scenes = (show && show.scenes) || [];
      const file = { name: 'show', scenes: scenes.map(l => showEntry(l, byId)).filter(Boolean) };
      m.load(file, { as: 'show', readOnly: ro });
    },
    get name() { return name; },
    set name(v) { name = String(v || ''); },
    get from() { return from; },
    get readOnly() { return readOnly; },
    get entries() { return entries.map(e => ({ key: e.key, entry: e.entry, card: byId.get(e.entry.s) || null })); },
    get dirty() { return !readOnly && (body() !== saved || (from !== null && name !== from)); },
    add(id) { if (readOnly || !byId.has(id)) return false; entries.push(wrap({ s: id })); return true; },
    remove(i) { if (readOnly || i < 0 || i >= entries.length) return false; entries.splice(i, 1); return true; },
    // every entry out at once, to start small (from the show set: then Save as)
    clear() { if (readOnly || !entries.length) return false; entries = []; return true; },
    move(i, j) {
      if (readOnly || i < 0 || i >= entries.length || j < 0 || j >= entries.length || i === j) return false;
      const [e] = entries.splice(i, 1); entries.splice(j, 0, e); return true;
    },
    // a listed value (or null for its default) of a scene with choices; a new object for that entry only, the rest kept as loaded
    setOption(i, opt, value) {
      if (readOnly || !entries[i]) return false;
      const card = byId.get(entries[i].entry.s), c = card && card.choices.find(x => x.name === opt);
      if (!c || (value !== null && !c.values.includes(value))) return false;
      const old = entries[i].entry, options = { ...(old.options || {}) };
      // an old name of this option (an entry saved before the scene renamed it: Flow Lab's preset) goes with the pick
      for (const [was, now] of Object.entries(card.oldOptions || {})) if (now === opt) delete options[was];
      if (value === null) delete options[opt]; else options[opt] = value;
      const next = { ...old };
      if (Object.keys(options).length) next.options = options; else delete next.options;
      entries[i] = { key: entries[i].key, entry: next };
      return true;
    },
    // stage 5: the entry's map as the page made it (sets-map.mjs place: differences only); undefined: no map, the
    // scene's own layout. A new object for that entry only, the rest kept as loaded
    setMap(i, map) {
      if (readOnly || !entries[i]) return false;
      const next = { ...entries[i].entry };
      if (map === undefined) delete next.map; else next.map = map;
      entries[i] = { key: entries[i].key, entry: next };
      return true;
    },
    file(as = name) { return { name: as, scenes: entries.map(e => e.entry) }; },
    text(as = name) { return JSON.stringify(m.file(as)); },
    markSaved(as) { from = as; name = as; saved = body(); },
  };
  return m;
}

// a show line ({ name, page, query, map? }) -> a set entry ({ s, options?, map? }), or null when the catalogue has no
// such scene. Options are the catalogue's own names only (a fixed page's *Knob numbers are the rig's, resolveSet).
function showEntry(line, byId) {
  const q = line.query || {};
  const card = line.page === 'scene.html' ? byId.get(q.s) : [...byId.values()].find(c => c.page === line.page);
  if (!card) return null;
  const e = { s: card.id }, opts = {};
  for (const o of card.options) {
    if (q[o.name] === undefined || q[o.name] === null) continue;
    if (Array.isArray(o.values) && !o.values.includes(String(q[o.name]))) continue;
    opts[o.name] = String(q[o.name]);
  }
  if (Object.keys(opts).length) e.options = opts;
  if (line.map && typeof line.map === 'object') e.map = { ...line.map };
  return e;
}

// ---------- the server ----------
async function answer(r) {
  let body = null;
  try { body = await r.json(); } catch { body = null; }
  return { ok: r.ok, status: r.status, body };
}

export async function saveSet(model, as, { fetch: f = globalThis.fetch } = {}) {
  const name = String(as || '');
  const p = nameProblem(name);
  if (p) return { ok: false, status: 0, lines: [p] };
  if (model.readOnly && name === model.from) return { ok: false, status: 0, lines: [`${name} is read-only here`] };
  let a;
  try { a = await answer(await f(`/api/sets/${name}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: model.text(name) })); }
  catch (e) { return { ok: false, status: 0, lines: [`no answer from the page server: ${e.message}`] }; }
  if (!a.ok) return { ok: false, status: a.status, lines: refusalLines(a.status, a.body) };
  model.markSaved(name);
  return { ok: true, status: a.status, lines: [`saved ${name}: ${a.body && a.body.scenes} scenes`] };
}

// "use it now": unsaved changes are saved first; a refused save uses nothing
export async function useSet(model, { fetch: f = globalThis.fetch } = {}) {
  const lines = [];
  let name = model.from;
  if (model.dirty) {
    const s = await saveSet(model, model.name, { fetch: f });
    lines.push(...s.lines);
    if (!s.ok) return { ok: false, status: s.status, lines: ['not used: the save was refused', ...lines] };
    name = model.from;
  }
  if (!name) return { ok: false, status: 0, lines: ['save the set first: it has no name yet'] };
  let a;
  try { a = await answer(await f(`/api/sets/${name}/use`, { method: 'POST' })); }
  catch (e) { return { ok: false, status: 0, lines: [...lines, `no answer from the page server: ${e.message}`] }; }
  if (!a.ok) return { ok: false, status: a.status, lines: [...lines, ...refusalLines(a.status, a.body)] };
  return { ok: true, status: a.status, lines: [...lines, `in use: ${a.body && a.body.inUse}; the slots take it at their next step`] };
}

export function refusalLines(status, body) {
  const head = `refused (${status})`;
  if (!body || typeof body !== 'object') return [head];
  const out = [`${head}: ${body.error === 'set' ? 'the set has problems' : String(body.error || 'no reason given')}`];
  for (const p of Array.isArray(body.problems) ? body.problems : []) out.push(`- ${p}`);
  return out;
}

// ---------- pin and kept seen: text to copy ----------
export function dayTag(date = new Date()) { return `${MONTHS[date.getMonth()]}${date.getDate()}`; }
export function pinCommand(name, date = new Date()) {
  const set = nameProblem(name) && name !== 'show' ? '<set>' : name;
  return `sh tools/pin-set.sh ${set} ${set === '<set>' ? '<pin-name>' : `${set}-${dayTag(date)}`}`;
}

export function keptSeenText(card, date = new Date()) {
  const line = { name: card.title, page: card.page, query: { ...(card.query || {}) } };
  const when = `${date.getDate()} ${MONTHS[date.getMonth()][0].toUpperCase()}${MONTHS[date.getMonth()].slice(1)}`;
  return `${JSON.stringify(line)}\n\nPromote ${card.title} to the show set: looked at and kept on ${when}. Add the line above to experiments/set.json (its place in the order is yours).`;
}

// ---------- the preview: one frame at a time ----------
export function dropFrame(f) {
  if (!f) return;
  let w = null;
  try { w = f.contentWindow; } catch (e) { w = null; }
  if (w) {
    try {
      const c = w.document.getElementById('c');
      for (const t of ['webgl2', 'webgl']) {
        const g = c && c.getContext ? c.getContext(t) : null;
        if (g) { const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); break; }
      }
    } catch (e) { /* a page without a WebGL #c */ }
  }
  try { f.src = 'about:blank'; } catch (e) {}
  try { if (f.remove) f.remove(); else if (f.parentNode) f.parentNode.removeChild(f); } catch (e) {}
}

export function createPreview(host, doc = host.ownerDocument) {
  let frame = null, url = null, shown = 0;
  return {
    show(u) {
      dropFrame(frame); frame = null;
      const f = doc.createElement('iframe');
      f.className = 'preview';
      f.setAttribute('allow', "microphone 'none'; camera 'none'");
      f.setAttribute('title', 'preview');
      f.src = u;
      host.appendChild(f);
      frame = f; url = u; shown++;
      return f;
    },
    stop() { dropFrame(frame); frame = null; url = null; },
    get url() { return url; },
    get frame() { return frame; },
    get shown() { return shown; },
  };
}
