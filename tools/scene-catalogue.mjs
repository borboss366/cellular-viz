// tools/scene-catalogue.mjs: the catalogue of every scene that can be played, served as experiments/scenes.json
// (docs/CELLULAR_VIZ_BRIEF_SETS.md, "One catalogue of scenes", stage 1). Made from the scene modules themselves, never by
// hand, and never committed (#555: a made file every scene changed put every two scene pull requests in conflict); it
// is made where it is needed: the page server at start (qa/conduct-serve.mjs), a pin into its folder
// (tools/pin-set.mjs), the box's runner into its checkout, the tests in a node of their own
// (qa/runner/test/fixtures/catalogue.mjs). qa/runner/test/scene-catalogue.test.mjs holds that it runs clean on the tree.
//
//   node tools/scene-catalogue.mjs            write experiments/scenes.json (gitignored), for a plain static server
//   node tools/scene-catalogue.mjs --print    the JSON on stdout, nothing written
//
// What is a scene, in this order:
//   - hosted (layout "host"): every experiments/NN-name.mjs the scene host can run, i.e. that exports HOST (its adapter)
//     or has an entry in host/adapters.js's ADAPTERS, and exports createScene. Opened as scene.html?s=NN-name.
//   - fixed layout (layout "fixed"): a page not on the host that the show set plays (set.json), one
//     scene per page; the values its set lines give are its options (Riemann's scene). Picked and ordered, not
//     remapped, until hosted.
//   Nothing outside experiments/ is looked at, so trash/ is never in it.
// Per scene: its address (s, or page + query), title, one line of what it is, its declared controls with the place the
// scene's own layout gives each, the options it takes with their defaults (its adapter's detail, as host/options.js parses them, then the module's
// DETAIL), its gestures (a scene that takes them: what a set's "pad" line may name, #653), its still, and seen.
//   title: the name a set in the repo gives it, else HOST.title without its number ("39 · Psy Pulse" -> "Psy Pulse");
//          a fixed page's: its <title> without the number
//   line: the "reference" line of the look in the module's header (skill section 1), else the sentence on its "The
//         look" line, else null (no guess)
//   seen: true when the show set (set.json) plays it: the user has looked at it and kept it. Everything else is false.
//   still: experiments/stills/<id>.jpg (320 px wide) when that file exists, else null (tools/scene-stills.mjs makes them)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EXP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'experiments');
const OUT = path.join(EXP, 'scenes.json');
const SCENE_FILE = /^(\d\d-[a-z0-9-]+)\.mjs$/;
const NOT_SCENES = /-(math|host)$/;   // a scene's maths and a hosted adapter split out of its module are not scenes

// Hodge's module reads window.Dive (16-dive.js, a classic script on its page): the same stand-in as the proofs'
globalThis.Dive = createRequire(path.join(EXP, 'x.js'))('./16-dive.js');

const oneLine = s => String(s || '').replace(/\s+/g, ' ').trim();
const clip = (s, n = 160) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n - 1) > 40 ? s.lastIndexOf(' ', n - 1) : n - 1) + '…');

// the module's header: its leading // lines, the comment marks taken off
function header(src) {
  const out = [];
  for (const l of src.split('\n')) { if (!l.startsWith('//')) break; out.push(l.replace(/^\/\/ ?/, '')); }
  return out;
}
function lineOf(src) {
  const h = header(src);
  const ref = h.findIndex(l => /^\s*reference\s{2,}/.test(l));
  if (ref >= 0) {
    let s = h[ref].replace(/^\s*reference\s+/, '');
    for (let i = ref + 1; i < h.length && /^\s{8,}\S/.test(h[i]); i++) s += ' ' + h[i].trim();   // its wrapped lines
    return clip(oneLine(s.split(/(?<=[a-z)])[.;] /)[0]));
  }
  const at = h.findIndex(l => /^The look\b[^:]*:\s*\S/.test(l));
  if (at >= 0) {
    let s = h[at].replace(/^The look\b[^:]*:\s*/, '');
    for (let i = at + 1; i < h.length && /^\S/.test(h[i]) && !/[.:]$/.test(s.trim()); i++) s += ' ' + h[i].trim();   // its sentence
    return clip(oneLine(s.split(/(?<=[a-z)])[.;] /)[0]).replace(/\.$/, ''));
  }
  return null;   // no reference line in the header: the catalogue says so rather than guess
}
// the options a hosted scene takes, as host/options.js parses them from the address: its adapter's detail first
// ([key, lo, hi, default(, 'real')] a number, [key, true|false] a switch, [key, 'text'(, [choices])] text), then the
// module's DETAIL entries the adapter does not list
function optionsOf(adapter, mod) {
  const out = [], seen = new Set();
  for (const d of (adapter && adapter.detail) || []) {
    if (!Array.isArray(d) || typeof d[0] !== 'string' || seen.has(d[0])) continue;
    seen.add(d[0]);
    if (typeof d[1] === 'number') out.push({ name: d[0], type: d[4] === 'real' ? 'real' : 'int', min: d[1], max: d[2], default: d[3] });
    else if (typeof d[1] === 'boolean') out.push({ name: d[0], type: 'switch', default: d[1] });
    else out.push({ name: d[0], type: 'text', ...(Array.isArray(d[2]) ? { values: d[2] } : {}), default: d[1] === undefined ? null : d[1] });
  }
  for (const d of mod.DETAIL || []) {
    if (!d || typeof d.name !== 'string') continue;
    // an adapter's text option left empty ('' = not given) means the scene's own default: DETAIL's
    const same = out.find(x => x.name === d.name);
    if (same && same.type === 'text' && same.default === '' && d.default !== undefined) { Object.assign(same, { ...(d.type ? { type: d.type } : {}), default: d.default }); continue; }
    if (seen.has(d.name)) continue;
    seen.add(d.name);
    out.push({ name: d.name, ...(d.type ? { type: d.type } : {}), ...(d.values ? { values: d.values } : {}), default: d.default === undefined ? null : d.default });
  }
  return out;
}
// a title's number off: "39 · Psy Pulse", "16a · 27 Neon Lines" and a bare "27 Neon Lines" -> the name
const noNumber = t => oneLine(String(t || '').replace(/^\d+[a-z]?\s*·\s*/, '').replace(/^\d+[a-z]?\s+(?=\S)/, ''));
// the name the show set gives it (the one the user knows), else its adapter's title without the number. Never from
// test-set.json: the box writes that file on main by itself without making the catalogue again
const titleOf = (named, host, s) => named || noNumber((host && host.title) || s);

function readSet(file) {
  try { return JSON.parse(fs.readFileSync(path.join(EXP, file), 'utf8')); } catch { return null; }
}

export async function catalogue() {
  const { ADAPTERS } = await import(pathToFileURL(path.join(EXP, 'host', 'adapters.js')).href);
  const { checkControls, suggested } = await import(pathToFileURL(path.join(EXP, 'host', 'map.js')).href);
  const { gesturesOf } = await import(pathToFileURL(path.join(EXP, 'host', 'gestures.js')).href);
  const show = readSet('set.json');
  const showHosted = new Set(((show && show.scenes) || []).filter(e => e.page === 'scene.html').map(e => e.query && e.query.s));
  // the name the show set gives a scene, when one line plays it; several lines (Flow Lab ink, vortex, kh: one scene, three
  // recipes) give it none, and its title is its adapter's
  const hostedLines = ((show && show.scenes) || []).filter(e => e && e.page === 'scene.html' && e.query && e.query.s);
  const names = new Map(hostedLines.filter(e => hostedLines.filter(x => x.query.s === e.query.s).length === 1).map(e => [e.query.s, oneLine(e.name)]));
  const stillOf = id => (fs.existsSync(path.join(EXP, 'stills', `${id}.jpg`)) ? `stills/${id}.jpg` : null);
  const scenes = [];

  for (const f of fs.readdirSync(EXP).sort()) {
    const m = SCENE_FILE.exec(f);
    if (!m || NOT_SCENES.test(m[1])) continue;
    const s = m[1], src = fs.readFileSync(path.join(EXP, f), 'utf8');
    if (!/export\s+(function|const)\s+createScene\b/.test(src) && !/export\s*\{[^}]*\bcreateScene\b/.test(src)) continue;
    const mod = await import(pathToFileURL(path.join(EXP, f)).href);
    const adapter = mod.HOST !== undefined ? mod.HOST : (Object.prototype.hasOwnProperty.call(ADAPTERS, s) ? ADAPTERS[s] : undefined);
    if (adapter === undefined || typeof mod.createScene !== 'function') continue;   // a module with no adapter is not on the host
    // a CONTROLS that does not check is an error in the scene, said as checkControls says it (review #509), not a null
    const bad = mod.CONTROLS === undefined ? null : checkControls(mod.CONTROLS);
    if (bad) throw new Error(`${s}.mjs: CONTROLS: ${bad}`);
    const controls = mod.CONTROLS === undefined ? null : mod.CONTROLS;
    const layout = controls ? suggested(controls) : {};
    const placeOf = name => Object.keys(layout).filter(k => layout[k] === name);
    scenes.push({
      id: s, layout: 'host', page: 'scene.html', query: { s },
      title: titleOf(names.get(s), adapter, s), line: lineOf(src),
      controls: controls ? controls.map(c => ({ name: c.name, label: c.label, kind: c.kind, ...(c.values ? { values: c.values } : {}),
        ...(c.default !== undefined ? { default: c.default } : {}), ...(c.amount === true ? { amount: true } : {}), ...(c.fader4 === true ? { fader4: true } : {}), on: placeOf(c.name) })) : null,
      options: optionsOf(adapter, mod),
      // the gestures a set's "pad" line may name (controls stage 4, #653): only a scene that takes them (gesture())
      ...(gesturesOf(mod).length && mod.default && typeof mod.default.gesture === 'function' ? { gestures: gesturesOf(mod) } : {}),
      // old option names the scene still reads, as { old: new } (HOST.oldOptions: Flow Lab's preset -> recipe), so a
      // user's set saved with the old name is checked and written under the new one (experiments/sets.mjs)
      ...(adapter && adapter.oldOptions && typeof adapter.oldOptions === 'object' ? { oldOptions: { ...adapter.oldOptions } } : {}),
      seen: showHosted.has(s), still: stillOf(s),
    });
  }

  // fixed layout: the pages a set in the repo plays that are not on the host, one scene per page; the set lines' query
  // values are its options (Riemann Ribbon's scene: ribbon)
  const fixed = new Map();
  for (const [set, data] of [['set.json', show]]) {
    for (const e of (data && data.scenes) || []) {
      if (!e || e.page === 'scene.html' || typeof e.page !== 'string' || !/^[\w-]+\.html$/.test(e.page)) continue;
      const id = e.page.replace(/\.html$/, '');
      if (!fixed.has(id)) {
        let src = ''; try { src = fs.readFileSync(path.join(EXP, e.page), 'utf8'); } catch { /* a missing page: the test says so */ }
        const t = /<title>([^<]*)<\/title>/i.exec(src);
        fixed.set(id, { id, layout: 'fixed', page: e.page, query: {}, title: t ? noNumber(t[1]) : id, line: null, controls: null,
          options: new Map(), seen: false, still: stillOf(id) });
      }
      const x = fixed.get(id);
      if (set === 'set.json') x.seen = true;
      for (const [k, v] of Object.entries(e.query || {})) {
        if (v === null || /Knob$/.test(k)) continue;   // a knob's number is the slot's, not an option
        if (!x.options.has(k)) x.options.set(k, new Set());
        x.options.get(k).add(String(v));
      }
    }
  }
  for (const x of fixed.values()) x.options = [...x.options].sort(([a], [b]) => a.localeCompare(b)).map(([name, vs]) => ({ name, values: [...vs].sort(), default: null }));
  scenes.push(...[...fixed.values()].sort((a, b) => a.id.localeCompare(b.id)));
  return {
    version: 1,
    about: 'Every scene that can be played (docs/CELLULAR_VIZ_BRIEF_SETS.md). Made by tools/scene-catalogue.mjs from the scene modules and the show set, never committed; do not edit by hand: run the script. layout "host": scene.html?s=<id>, its controls declared; "fixed": a page not on the host, picked and ordered, not remapped. seen: the show set plays it.',
    scenes,
  };
}

const text = c => JSON.stringify(c, null, 2) + '\n';

// run as a script (realpath both sides: a temp folder on macOS is /var, which is a link to /private/var)
const isMain = () => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && isMain()) {
  const arg = process.argv[2] || '';
  if (arg && arg !== '--print') { console.error(`scene-catalogue: unknown option ${arg} (--print, or nothing to write the file)`); process.exit(2); }
  const made = text(await catalogue());
  if (arg === '--print') process.stdout.write(made);
  else { fs.writeFileSync(OUT, made); console.log(`wrote ${path.relative(process.cwd(), OUT)}: ${JSON.parse(made).scenes.length} scenes`); }
}
