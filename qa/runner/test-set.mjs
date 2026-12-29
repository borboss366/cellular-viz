// The test set (the user, 29 Nov, via Orchestrator; docs/TEAMS.md "The test set", #359): a pull request that only
// adds a new scene outside the show set merges by itself when the box's test-pr.sh passes, and its scene goes into
// experiments/test-set.json; the show set (experiments/set.json) changes only by hand, when the user promotes a scene.
// A scene not promoted within 7 days is removed, files and entry, by one pull request the user merges
// (qa/test-set-prune.sh). This file holds the decisions; test-pr.sh and test-set-prune.sh do the GitHub calls.
// Pure functions, node-tested in qa/runner/test/test-set.test.mjs; the CLI always runs from the runner's own copy
// (never from the pull request it decides about).
//
// A pull request merges by itself only when ALL of these hold (anything else: the result is posted, the user merges):
//   - its qa/experiments/<PR>.json has "testSet", the opt-in and the scene's entry (query as in set.json), either
//       { "name": "...", "page": "scene.html", "query": { "s": "NN-name", ... } }   a scene on the scene host (#374,
//         29 Nov: new scenes use scene.html?s=<name> and ship no page of their own); the PR adds experiments/NN-name.mjs
//     and the scene is not in set.json (scene.html with the same s, or a page of its name). Only scenes on the host:
//     a page scene ("page": "NN-name.html") merges by hand since 13 Dec (the catalogue, docs/CELLULAR_VIZ_BRIEF_SETS.md)
//   - every file it changes is ADDED (a new file; nothing changed, removed or renamed), and is one of
//       experiments/NN-*.html|.mjs|.js|.json    the scene's own files (no folders)
//       qa/experiments/<PR>.json               its own QA file
//       qa/runner/test/*.test.mjs              the scene's own tests
//       experiments/stills/<s>.jpg             the scene's still for the catalogue (its own name only)
//     and, since 27 Dec (the user's option a, docs/TEAMS.md "The test set"), with NN the scene's own number and
//     NN-name its module's name:
//       experiments/assets/NN/<file>.glb|json|jpg|webp   its models and pictures (one folder deep)
//       docs/scenes/NN-name.md                         its brief and page
//       tools/blender/NN-*.py                          the Blender scripts that made its files
//       tools/blender/NN-<name>/<file>                 or a folder of them (44's, 47's), one level, text files only
//     only when NN is no other scene's number on main: no experiments/NN-*.mjs|html, assets/NN/ or tools/blender/NN-*
//     there, counting every file of main's, even one the PR adds too (numberTaken; asked for any of these three)
//   - every file it adds is a plain file in git (mode 100644 or 100755): no symlink, no gitlink (a submodule)
//   - its files in experiments/assets/ and tools/blender/ are within the sizes (docs/BLENDER_FILES.md, the user
//     27 Dec): at most SIZE.FILE a file and SIZE.SCENE a scene number (#651), read from the tested commit in git (ls-tree),
//     never from an asset's .json; a size that cannot be read refuses. Over them, the user decides. The same check on
//     a PR number, for a merge by the head: node qa/runner/test-set.mjs check-size <PR>; it counts toward the
//     scene's SIZE.SCENE the files of its number already in the commit too (a follow-up PR to a scene on main)
//     The catalogue of scenes (experiments/scenes.json) is not in git since #555: it is made where it is needed, so a
//     scene PR never touches it, and a PR that adds or changes it is not a scene PR
// So it never touches set.json, test-set.json, a file that exists (shared code, the conductor, the clock, slot/set,
// beatd, the runner, other docs, another scene, a test): a change to an existing scene merges by hand.
//
//   node qa/runner/test-set.mjs check <pr> <files.tsv> <root> <set.json>
//        files.tsv: "<status>\t<path>" per line (GitHub's pull files); root: the PR's checkout
//        -> "yes\t<entry json>" or "no\t<reason>; <reason>..." (exit 0 both)
//   node qa/runner/test-set.mjs add <test-set.json> <entry json> [<pr> <YYYY-MM-DD>]
//        -> test-set.json's new text (stdout); the entry gets "pr" and "added" (the day it merged: the 7-day clock)
//   node qa/runner/test-set.mjs stale <test-set.json> <YYYY-MM-DD today> [<days>, default 7]
//        -> one line per scene added <days> or more days before today: "<pr>\t<key>\t<added>\t<name>"
//           (an entry without "pr" or "added", put in by hand, is never stale); key: sceneKey below
//   node qa/runner/test-set.mjs remove <test-set.json> <key>...      -> the new text without those scenes
//   node qa/runner/test-set.mjs stills <root> <key>...      -> the catalogue stills of those scenes that are on disk
//   node qa/runner/test-set.mjs unused <root> <path>...
//        -> per path "remove\t<path>", or "keep\t<path>\t<a file that still names it>" when an experiments/ or
//           qa/runner/test/ file outside the list names it (a later scene that reuses a module keeps it)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
export const DAYS = 7;
// a name starts with a letter or digit (after NN-) and holds no '..' (review 2 of #640: in every list, not only the new one)
const SCENE_FILE_RE = /^experiments\/\d\d-[A-Za-z0-9][A-Za-z0-9._-]*\.(?:html|mjs|js|json)$/, TEST_FILE_RE = /^qa\/runner\/test\/[A-Za-z0-9][A-Za-z0-9._-]*\.test\.mjs$/;
const SCENE_FILE = { test: p => SCENE_FILE_RE.test(p) && !p.includes('..') }, TEST_FILE = { test: p => TEST_FILE_RE.test(p) && !p.includes('..') };
/** a TSV of "status<TAB>path" lines (GitHub's PR files, as test-pr.sh and check-size write them) -> [{ status, path }] */
export const parseFiles = text => String(text).split('\n').filter(Boolean).map(l => { const [status, ...p] = l.split('\t'); return { status, path: p.join('\t') }; });
/** a plain file in git: a blob of mode 100644 or 100755 (not a symlink 120000, not a gitlink 160000) */
export const PLAIN = new Set(['100644', '100755']);
const STILL = /^experiments\/stills\/(\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*)\.jpg$/;
// a scene's own files outside experiments/ (27 Dec, option a): NN its number, name its module's name (NN-name). A name
// starts with a letter or digit and holds no '..' (review 1 of #640)
const OWN_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ownName = x => OWN_FILE.test(x) && !x.includes('..');
export function sceneOwnFile(p, name) {
  if (!HOST_NAME.test(String(name || ''))) return false;
  const nn = name.slice(0, 2), parts = String(p).split('/');
  if (parts.some(x => x === '' || x === '.' || x.includes('..'))) return false;
  const rest = (x, re) => x.startsWith(`${nn}-`) && ownName(x.slice(3)) && re.test(x);
  if (parts.length === 4 && parts[0] === 'experiments' && parts[1] === 'assets' && parts[2] === nn) return ownName(parts[3]) && /\.(?:glb|json|jpg|webp)$/.test(parts[3]);
  if (parts.length === 3 && parts[0] === 'docs' && parts[1] === 'scenes') return parts[2] === `${name}.md`;
  // a script, or a folder of them (44's, 47's); a node helper goes in the folder (the user, 27 Dec: not flat)
  if (parts.length === 3 && parts[0] === 'tools' && parts[1] === 'blender') return rest(parts[2], /\.py$/);
  if (parts.length === 4 && parts[0] === 'tools' && parts[1] === 'blender') return rest(parts[2], HOST_NAME) && ownName(parts[3]) && /\.(?:py|mjs|js|sh|html|json|md|txt)$/.test(parts[3]);
  return false;
}
/** NN's place is taken on main: a scene of that number (experiments/NN-*.mjs|html), its assets or its Blender files.
 *  mainFiles: main's paths (all of them count, even one the PR adds too: a stale branch re-adding them, review 2 of
 *  #640). null mainFiles: unknown, so taken */
export function numberTaken(nn, mainFiles) {
  if (!Array.isArray(mainFiles)) return 'main\'s files did not read';
  const hit = mainFiles.find(f => (new RegExp(`^experiments/${nn}-[^/]+\\.(?:mjs|html)$`).test(f) || f.startsWith(`experiments/assets/${nn}/`) || f.startsWith(`tools/blender/${nn}-`)));
  return hit ? `${hit} is on main` : null;
}
const NAMED = /experiments\/([A-Za-z0-9][A-Za-z0-9._-]*\.(?:html|mjs|js|json))/g;
const SIBLING = /['"`](?:\.\/)?([A-Za-z0-9][A-Za-z0-9._-]*\.(?:html|mjs|js|json))['"`]/g;

/** the experiments/ file names a text names: "experiments/x.mjs" anywhere, or a quoted 'x.mjs' / './x.mjs' (a page's
 *  own imports and script tags). More names than real imports is the safe side: a file is kept, not removed. */
export function namedFiles(text) {
  const out = new Set();
  for (const re of [NAMED, SIBLING]) for (const m of String(text).matchAll(re)) out.add(m[1]);
  return out;
}

/**
 * may this pull request merge by itself into the test set?
 *   pr: number; files: [{ status, path }]; set: set.json (main's); qaJson: the PR's qa/experiments/<pr>.json
 *   (parsed, or null); validate(set): set.js's validate
 *   -> { ok: true, entry } or { ok: false, reasons: [...] }
 */
/** a scene's identity in a set: its page, or for the scene host "scene.html:s=<name>" (two hosted scenes share the
 *  page). No glob characters, so test-set-prune.sh can pass it unquoted. */
export const HOST_PAGE = 'scene.html';
export const sceneKey = s => (s && s.page === HOST_PAGE && s.query && typeof s.query.s === 'string' ? `${HOST_PAGE}:s=${s.query.s}` : s && s.page);
// the scene host's own name rule (experiments/host/options.js SCENE_NAME): NN-name, lower case, no path
export const HOST_NAME = /^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;

// the sizes (docs/BLENDER_FILES.md, #638: "6 MB a file and 12 MB a scene"); MB read as 10^6 bytes, the stricter way
export const SIZE = { FILE: 6e6, SCENE: 12e6 };
const SIZED = p => p.startsWith('experiments/assets/') || p.startsWith('tools/blender/');
// MB rounded up, so a file one byte over reads as over; the bytes beside it in a reason
export const mb = n => (Math.ceil(n / 1e4) / 100).toFixed(2);
/** the files a size counts for: every one the PR does not remove, under experiments/assets/ and tools/blender/ (review 2:
 *  check-size also sizes a changed or renamed asset; classify refuses those anyway) */
export const sizedFiles = files => files.filter(f => f && f.status !== 'removed' && SIZED(f.path)).map(f => f.path);
/**
 * The size check. files: [{ status, path }]; sizes: { path: bytes } (or a Map) from the commit in git.
 * -> { ok, rows: [{ path, size }], total, scenes, reasons }; a size that is missing or not a whole number refuses.
 * SIZE.SCENE holds per scene number (#651: two 7 MB scenes in one PR are not one 14 MB scene); scenes is
 * [{ nn, total, files }] in number order, nn null for sized files with no number, which count as one group of their own;
 * total null for a group with a file whose size could not be read (that file refuses; the other groups are still checked)
 */
export function sizeCheck(files, sizes, others = []) {
  const get = p => (sizes instanceof Map ? sizes.get(p) : sizes && Object.prototype.hasOwnProperty.call(sizes, p) ? sizes[p] : undefined);
  const rows = [], reasons = [];
  let total = 0;
  for (const p of sizedFiles(files)) {
    const n = get(p);
    if (!Number.isSafeInteger(n) || n < 0) { rows.push({ path: p, size: null }); reasons.push(`${p}: its size could not be read from git, so the user decides`); continue; }
    rows.push({ path: p, size: n }); total += n;
    if (n > SIZE.FILE) reasons.push(`${p}: ${mb(n)} MB (${n} bytes), over the ${mb(SIZE.FILE)} MB a file (docs/BLENDER_FILES.md): the user decides`);
  }
  // the scene's files the PR does not touch (already on main): they count toward the scene, not as the PR's files
  for (const p of others) {
    const n = get(p);
    if (!Number.isSafeInteger(n) || n < 0) { rows.push({ path: p, size: null, kept: true }); reasons.push(`${p}: its size could not be read from git, so the user decides`); continue; }
    rows.push({ path: p, size: n, kept: true }); total += n;
  }
  const by = new Map();
  for (const r of rows) {
    const nn = NUMBER(r.path) ?? null, g = by.get(nn) || { nn, total: 0, files: 0 };
    g.files++; if (r.size === null) g.total = null; else if (g.total !== null) g.total += r.size; by.set(nn, g);
  }
  const scenes = [...by.values()].sort((a, b) => (a.nn === null) - (b.nn === null) || String(a.nn).localeCompare(String(b.nn)));
  // a group with an unread file has no total (null, its own reason above); every other group is still held to 12 MB
  for (const g of scenes) if (g.total !== null && g.total > SIZE.SCENE) reasons.push(`${g.nn === null ? 'the files with no scene number' : `scene ${g.nn}'s files`} in experiments/assets/ and tools/blender/: ${mb(g.total)} MB (${g.total} bytes) together, over the ${mb(SIZE.SCENE)} MB a scene (docs/BLENDER_FILES.md): the user decides`);
  return { ok: !reasons.length, rows, total, scenes, reasons };
}
/** paths at rev, from git ls-tree -r -l --full-tree: path -> { mode, size } (size null for a gitlink). null when git
 *  fails: the caller refuses (fail closed, review 2 of #640) */
export function gitTree(root, rev, paths) {
  const out = new Map();
  if (!paths.length) return out;
  const r = spawnSync('git', ['-C', root, 'ls-tree', '-r', '-l', '-z', '--full-tree', rev, '--', ...paths], { encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0 || typeof r.stdout !== 'string') return null;
  for (const rec of r.stdout.split('\0')) {
    const m = /^(\d+) (?:blob|commit) [0-9a-f]+ +(\d+|-)\t(.+)$/s.exec(rec);
    if (m) out.set(m[3], { mode: m[1], size: m[2] === '-' ? null : Number(m[2]) });
  }
  return out;
}
/** the sizes of the plain files in a tree (a symlink or gitlink has none, so it is "not read" and refuses) */
export function sizesOf(tree) {
  const out = new Map();
  for (const [p, e] of tree || []) if (PLAIN.has(e.mode)) out.set(p, e.size);
  return out;
}
export const gitSizes = (root, rev, paths) => sizesOf(gitTree(root, rev, paths));
// the numbers (NN) of the sized files a PR touches, and the other files of those numbers in a commit's tree (review 3
// of #640: 3 MB added to a scene holding 10 MB on main is 13 MB, over the 12 MB a scene)
const NUMBER = p => (/^experiments\/assets\/(\d\d)\//.exec(p) || /^tools\/blender\/(\d\d)-/.exec(p) || [])[1];
export function sceneOthers(treePaths, files) {
  const mine = new Set(files.map(f => f && f.path)), nns = new Set(sizedFiles(files).map(NUMBER).filter(Boolean));
  return [...treePaths].filter(p => SIZED(p) && nns.has(NUMBER(p)) && !mine.has(p)).sort();
}
export const SCENE_DIRS = ['experiments/assets', 'tools/blender'];

export function classify({ pr, files, set, qaJson, validate, sizes, mainFiles, modes }) {
  // the opt-in first: a pull request that does not ask for the test set gets one short line, not a list of its files
  if (!qaJson || !qaJson.testSet || typeof qaJson.testSet !== 'object') {
    return { ok: false, reasons: [`not a test-set PR (no "testSet" in qa/experiments/${pr}.json)`] };
  }
  const reasons = [];
  const own = `qa/experiments/${pr}.json`;
  if (!files.length) reasons.push('no files');
  const sceneName = qaJson.testSet.page === HOST_PAGE ? qaJson.testSet.query && qaJson.testSet.query.s : String(qaJson.testSet.page || '').replace(/\.html$/, '');
  for (const { status, path: p } of files) {
    if (status !== 'added') { reasons.push(`${p}: ${status} (the test set takes new files only; a change merges by hand)`); continue; }
    const still = STILL.exec(p);
    if (still) { if (still[1] !== sceneName) reasons.push(`${p}: a still of another scene`); continue; }
    if (!SCENE_FILE.test(p) && p !== own && !TEST_FILE.test(p) && !sceneOwnFile(p, sceneName)) reasons.push(`${p}: not a scene file`);
  }
  // every added file a plain blob at the tested commit (modes: path -> git mode); a symlink, a gitlink or a mode not
  // read refuses (review 2 of #640: fail closed)
  const modeOf = p => (modes instanceof Map ? modes.get(p) : modes && Object.prototype.hasOwnProperty.call(modes, p) ? modes[p] : undefined);
  for (const { status, path: p } of files) {
    if (status !== 'added') continue;
    const m = modeOf(p);
    if (!PLAIN.has(m)) reasons.push(`${p}: ${m === '120000' ? 'a symlink' : m === '160000' ? 'a gitlink (a submodule)' : m === undefined ? 'its mode could not be read from git' : `mode ${m}`} (the test set takes plain files only)`);
  }
  // assets, the page and Blender files under NN only when NN is this scene's alone (review 1 of #640: 44-fake into 44's
  // folders; review 3: its docs/scenes/44-fake.md too)
  const placed = files.filter(f => f.status === 'added' && sceneOwnFile(f.path, sceneName));
  if (placed.length) {
    const why = numberTaken(String(sceneName).slice(0, 2), mainFiles);
    if (why) reasons.push(`${placed[0].path}: number ${String(sceneName).slice(0, 2)} belongs to another scene (${why}); its assets, page and Blender files merge by hand`);
  }
  // the sizes: from the tested commit (test-pr.sh's check reads them with gitSizes); none given refuses a sized file
  for (const r of sizeCheck(files, sizes).reasons) reasons.push(r);
  const ts = qaJson.testSet;
  const entry = { name: ts.name, page: ts.page };
  if (ts.query !== undefined) entry.query = ts.query;
  if (typeof ts.name !== 'string' || !ts.name.trim()) reasons.push('testSet.name: the scene\'s name');
  const added = p => files.some(f => f.status === 'added' && f.path === p);
  const inShow = key => (set.scenes || []).some(s => s && sceneKey(s) === key);
  if (ts.page === HOST_PAGE) {
    // a hosted scene: its module is the scene; the host page exists already, so the PR adds only the module
    const s = ts.query && ts.query.s;
    if (typeof s !== 'string' || !HOST_NAME.test(s)) reasons.push(`testSet.query.s: the scene module's name, like 30-name (is ${JSON.stringify(s)})`);
    else {
      if (!added(`experiments/${s}.mjs`)) reasons.push(`testSet.query.s ${s}: experiments/${s}.mjs is not a module this PR adds`);
      if (inShow(sceneKey(ts)) || inShow(`${s}.html`)) reasons.push(`testSet.query.s ${s} is in set.json (the show set)`);
    }
  } else {
    // 13 Dec (sets, stage 1): the test set takes scenes on the host only; the catalogue lists a page scene only through
    // the show set, so a new page scene merges by hand
    reasons.push(`testSet.page ${JSON.stringify(ts.page)}: page scenes merge by hand (the test set takes scene.html with query.s)`);
  }
  for (const e of validate({ version: 1, scenes: [entry] })) reasons.push(`testSet: ${e.replace(/^scenes\[0\]\.?/, '')}`);
  return reasons.length ? { ok: false, reasons } : { ok: true, entry };
}

/** test-set.json's text with entry added (the same scene already there, by sceneKey: its entry is replaced, in place) */
export function addScene(testSet, entry) {
  const t = JSON.parse(JSON.stringify(testSet));
  if (!Array.isArray(t.scenes)) t.scenes = [];
  const i = t.scenes.findIndex(s => s && sceneKey(s) === sceneKey(entry));
  if (i >= 0) t.scenes[i] = entry; else t.scenes.push(entry);
  return formatSet(t);
}

/** test-set.json's text without those scenes (keys: sceneKey, a page or scene.html:s=<name>) */
export function removeScenes(testSet, keys) {
  const drop = new Set(keys);
  return formatSet({ ...testSet, scenes: (testSet.scenes || []).filter(s => !(s && drop.has(sceneKey(s)))) });
}

/** the scenes added days or more days before today (YYYY-MM-DD, UTC days); entries without pr or added never */
export function staleScenes(testSet, today, days = DAYS) {
  const day = s => (/^\d{4}-\d\d-\d\d$/.test(String(s)) ? Date.parse(`${s}T00:00:00Z`) : NaN);
  const now = day(today);
  if (!Number.isFinite(now)) throw new Error(`not a day: ${today}`);
  return (testSet.scenes || []).filter(s => s && Number.isInteger(s.pr) && Number.isFinite(day(s.added)) && now - day(s.added) >= days * 864e5);
}

/** which of paths are still named by another file (others: { path: text }, the files outside paths) */
export function stillNamed(paths, others, own = {}) {
  // a scene's model or picture (experiments/assets/NN/...) is kept when another file names its path (53 loading 52's);
  // and a file kept for that names what it loads in turn (own: the texts of paths), until nothing more is kept
  const names = (text, p) => p.startsWith('experiments/assets/') ? String(text).includes(p.slice('experiments/'.length)) : p.startsWith('experiments/') && namedFiles(text).has(path.posix.basename(p));
  const by = {};
  for (let more = true; more;) {
    more = false;
    for (const p of paths) {
      if (by[p]) continue;
      const o = Object.keys(others).find(k => names(others[k], p)) || paths.find(k => k !== p && by[k] && own[k] !== undefined && names(own[k], p));
      if (o) { by[p] = o; more = true; }
    }
  }
  return paths.map(p => (by[p] ? { path: p, keep: true, by: by[p] } : { path: p, keep: false }));
}

/**
 * The qa-ready result a test-set merge waits for (the user, 1 Dec, #427): the general flash row is a notice, so the
 * shared gates no longer stop a scene that only flickers in texture, but a scene with a notice waits for the user's
 * look. comments: the PR's comments [{ body }]; sha: the commit test-pr tested. The runner's comment for that commit
 * ("**qa-ready: PASS** viz-N-k on `<7>`", marker <!-- qa-ready ... -->) must be a PASS without a "**Flash notice:**"
 * line. The newest such comment counts. -> { ok, why }
 */
export function qaVerdict(comments, sha) {
  const short = String(sha || '').slice(0, 7);
  if (!/^[0-9a-f]{7}$/.test(short)) return { ok: false, why: 'no commit to look for' };
  const mine = (Array.isArray(comments) ? comments : []).filter(c => c && typeof c.body === 'string'
    && c.body.includes('<!-- qa-ready ') && c.body.includes(` on \`${short}\``));
  const last = mine[mine.length - 1];
  if (!last) return { ok: false, why: `no qa-ready result on ${short} yet (the shared gates); add runner-test again after it, or the user merges` };
  if (!/^\*\*qa-ready: PASS\*\*/.test(last.body)) return { ok: false, why: `the qa-ready run on ${short} failed` };
  if (last.body.includes('**Flash notice:**')) {
    const m = last.body.match(/\*\*Flash notice:\*\* (.+?)\.(?: |$)/m);   // "61.9 % of a window [set]. General ..."
    return { ok: false, why: `flash notice on ${short} (${m ? m[1].trim() : 'see the result'}): the user looks before it merges` };
  }
  return { ok: true, why: `qa-ready PASS on ${short}, no flash notice` };
}

/**
 * A PR on hold never merges by itself (the user, 29 Dec; found on #724: the box's merge did not read labels, so a new
 * scene on hold for his look could join the test set before he saw it). labels: the PR's label names, or null when
 * they could not be read (then it refuses too). -> { ok, why }
 */
export function holdVerdict(labels) {
  if (!Array.isArray(labels)) return { ok: false, why: "the PR's labels did not read: the user merges" };
  if (labels.includes('hold')) return { ok: false, why: 'the PR is on hold (it waits for the user): the user merges it' };
  return { ok: true, why: 'not on hold' };
}

/** a set file's text in set.json's layout: one key per line, one scene per line (a promotion's diff is one line) */
export function formatSet(t) {
  const fmt = v => v && typeof v === 'object' && !Array.isArray(v)
    ? (Object.keys(v).length ? `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${fmt(x)}`).join(', ')} }` : '{}')
    : JSON.stringify(v);
  const { scenes = [], ...rest } = t;
  const top = Object.entries(rest).map(([k, v]) => `  ${JSON.stringify(k)}: ${fmt(v)}`);
  const list = scenes.map(s => `    ${fmt(s)}`);
  top.push(`  "scenes": [${list.length ? `\n${list.join(',\n')}\n  ` : ''}]`);
  return `{\n${top.join(',\n')}\n}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...a] = process.argv.slice(2);
  const SetLib = require('../../experiments/set.js');
  const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const need = (t, f) => { if (!t) { console.error(`${f} did not read`); process.exit(1); } return t; };
  const write = text => {
    const errs = SetLib.validate(JSON.parse(text), { allowEmpty: true });
    if (errs.length) { console.error('the new test-set.json has problems: ' + errs.join('; ')); process.exit(1); }
    process.stdout.write(text);
  };
  if (cmd === 'check') {
    const [pr, tsv, root, setFile] = a;
    const files = parseFiles(fs.readFileSync(tsv, 'utf8'));
    const set = readJson(setFile);
    if (!set) { console.log('no\tmain\'s set.json did not read'); process.exit(0); }
    // the checkout is the tested commit (test-pr.sh: checkout --detach "$SHA"): sizes and symlinks come from its HEAD;
    // main's files from origin/main, which test-pr.sh fetches just before
    // one read of the tree: modes for every added file, sizes from the same (null when git failed: all refuse)
    const tree = gitTree(root, 'HEAD', files.filter(f => f.status !== 'removed').map(f => f.path));
    const sizes = sizesOf(tree), modes = new Map([...(tree || [])].map(([p, e]) => [p, e.mode]));
    const ls = spawnSync('git', ['-C', root, 'ls-tree', '-r', '--name-only', '-z', 'origin/main', '--', 'experiments', 'tools/blender'], { encoding: 'utf8', maxBuffer: 64 << 20 });
    const mainFiles = ls.status === 0 ? ls.stdout.split('\0').filter(Boolean) : null;
    const r = classify({ pr: Number(pr), files, set, qaJson: readJson(path.join(root, 'qa/experiments', `${pr}.json`)), validate: s => SetLib.validate(s), sizes, mainFiles, modes });
    console.log(r.ok ? `yes\t${JSON.stringify(r.entry)}` : `no\t${r.reasons.slice(0, 5).join('; ')}${r.reasons.length > 5 ? `; and ${r.reasons.length - 5} more` : ''}`);
  } else if (cmd === 'check-size') {
    // node qa/runner/test-set.mjs check-size <PR>   (in a clone of the repo; gh signed in)
    //   reads the PR's files and head commit from GitHub, fetches pull/<PR>/head, and the sizes from that commit;
    //   prints each file, its size, the scene's total and PASS or the reasons. Exit 0 PASS, 1 refused, 2 not read.
    //   --files <tsv> --rev <commit>: the same on a list (status<TAB>path a line) and a commit here, no GitHub
    const opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
    const pr = a[0], repo = process.env.TEST_SET_REPO || 'borboss366/cellular-viz', root = process.cwd();
    let files, rev = opt('--rev');
    const sh = (c, args) => spawnSync(c, args, { encoding: 'utf8', maxBuffer: 64 << 20 });
    if (opt('--files')) {
      try { files = parseFiles(fs.readFileSync(opt('--files'), 'utf8')); }
      catch { console.log('check-size: the file list did not read'); process.exit(2); }
    } else {
      if (!/^\d+$/.test(String(pr || ''))) { console.error('usage: test-set.mjs check-size <PR> [--files <tsv> --rev <commit>]'); process.exit(2); }
      const head = sh('gh', ['api', `repos/${repo}/pulls/${pr}`, '--jq', '.head.sha']), list = sh('gh', ['api', '--paginate', `repos/${repo}/pulls/${pr}/files?per_page=100`, '--jq', '.[] | [.status, .filename] | @tsv']);
      if (head.status !== 0 || list.status !== 0 || !/^[0-9a-f]{40}$/.test(head.stdout.trim())) { console.log(`check-size #${pr}: the PR did not read from GitHub, so the user decides`); process.exit(2); }
      rev = head.stdout.trim();
      files = parseFiles(list.stdout);
      if (sh('git', ['cat-file', '-e', `${rev}^{commit}`]).status !== 0 && sh('git', ['fetch', '-q', 'origin', `+pull/${pr}/head:refs/remotes/origin/pr/${pr}`]).status !== 0) {
        console.log(`check-size #${pr}: pull/${pr}/head did not fetch, so the user decides`); process.exit(2);
      }
    }
    if (!rev) { console.error('check-size: --files needs --rev'); process.exit(2); }
    // one read of the commit's scene folders: the PR's files and the rest of its scene's (review 3 of #640)
    const tree = gitTree(root, rev, [...new Set([...SCENE_DIRS, ...sizedFiles(files)])]);
    const r = sizeCheck(files, sizesOf(tree), sceneOthers(tree ? tree.keys() : [], files));
    console.log(`check-size${pr && /^\d+$/.test(pr) ? ` #${pr}` : ''} at ${rev.slice(0, 8)} (at most ${mb(SIZE.FILE)} MB a file, ${mb(SIZE.SCENE)} MB a scene):`);
    for (const x of r.rows) console.log(`  ${x.size === null ? '      ?' : mb(x.size).padStart(7)} MB  ${x.path}${x.kept ? '  (the scene\'s, not in the PR)' : ''}`);
    const kept = r.rows.filter(x => x.kept).length, n = r.rows.length;
    if (r.scenes.length > 1) for (const g of r.scenes) console.log(`  ${g.total === null ? '      ?' : mb(g.total).padStart(7)} MB  ${g.nn === null ? 'with no scene number' : `scene ${g.nn}`} (${g.files} file${g.files === 1 ? '' : 's'})`);
    // an unread file anywhere: no sum together either ('?'), as for its scene
    console.log(`  ${r.rows.some(x => x.size === null) ? '      ?' : mb(r.total).padStart(7)} MB  together (${n} file${n === 1 ? '' : 's'}${kept ? `, ${kept} of them already in the scene` : ''})${r.scenes.length > 1 ? `; ${mb(SIZE.SCENE)} MB holds per scene` : ''}`);
    if (r.ok) console.log('PASS'); else { for (const x of r.reasons) console.log(`REFUSED: ${x}`); }
    process.exit(r.ok ? 0 : 1);
  } else if (cmd === 'qa') {
    // node qa/runner/test-set.mjs qa <sha> <comments.json>  ->  "yes\t<why>" or "no\t<why>" (exit 0 both)
    // comments.json: one JSON object per line ({ body }), as gh api --paginate --jq '... | tojson' writes them
    let text = '';
    try { text = fs.readFileSync(a[1], 'utf8'); } catch { /* none */ }
    const comments = text.split('\n').filter(l => l.trim()).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const r = qaVerdict(comments, a[0]);
    console.log(`${r.ok ? 'yes' : 'no'}\t${r.why}`);
  } else if (cmd === 'hold') {
    // node qa/runner/test-set.mjs hold <labels.txt>  ->  "yes\t<why>" or "no\t<why>" (exit 0 both)
    // labels.txt: one label name per line, as gh api --jq '.[].name' writes them; a missing file refuses
    let labels = null;
    try { labels = fs.readFileSync(a[0], 'utf8').split('\n').map(s => s.trim()).filter(Boolean); } catch { /* refused below */ }
    const r = holdVerdict(labels);
    console.log(`${r.ok ? 'yes' : 'no'}\t${r.why}`);
  } else if (cmd === 'add') {
    const t = need(readJson(a[0]), a[0]);
    const entry = JSON.parse(a[1]);
    if (a[2] !== undefined) entry.pr = Number(a[2]);
    if (a[3] !== undefined) entry.added = a[3];
    write(addScene(t, entry));
  } else if (cmd === 'stale') {
    const t = need(readJson(a[0]), a[0]);
    for (const s of staleScenes(t, a[1], a[2] !== undefined ? Number(a[2]) : DAYS)) console.log([s.pr, sceneKey(s), s.added, String(s.name || '').replace(/[^\x20-\x7e]/g, '?')].join('\t'));
  } else if (cmd === 'remove') {
    write(removeScenes(need(readJson(a[0]), a[0]), a.slice(1)));
  } else if (cmd === 'stills') {
    // the catalogue's stills of these scenes (keys as stale prints them), the ones on disk: the prune removes them too
    const [root, ...keys] = a;
    for (const k of keys) {
      const m = /^scene\.html:s=(\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(k);
      const p = m && `experiments/stills/${m[1]}.jpg`;
      if (p && fs.existsSync(path.join(root, p))) console.log(p);
    }
  } else if (cmd === 'unused') {
    const [root, ...paths] = a;
    const others = {};
    const drop = new Set(paths);
    for (const dir of ['experiments', 'qa/runner/test']) {
      let names = [];
      try { names = fs.readdirSync(path.join(root, dir)); } catch { /* none */ }
      for (const n of names) {
        const p = `${dir}/${n}`;
        // the two lists are not users of a file: test-set.json, and a catalogue made in this clone (gitignored, #555)
        if (drop.has(p) || !/\.(?:html|mjs|js|json)$/.test(n) || p === 'experiments/test-set.json' || p === 'experiments/scenes.json') continue;
        try { others[p] = fs.readFileSync(path.join(root, p), 'utf8'); } catch { /* a folder */ }
      }
    }
    const own = {};
    for (const p of paths) { try { own[p] = fs.readFileSync(path.join(root, p), 'utf8'); } catch { /* gone */ } }
    for (const r of stillNamed(paths, others, own)) console.log(r.keep ? `keep\t${r.path}\t${r.by}` : `remove\t${r.path}`);
  } else {
    console.error('usage: test-set.mjs check <pr> <files.tsv> <root> <set.json> | check-size <pr> [--files <tsv> --rev <commit>] | qa <sha> <comments.json> | hold <labels.txt> | add <test-set.json> <entry> [<pr> <day>] | stale <test-set.json> <day> [<days>] | remove <test-set.json> <page>... | stills <root> <key>... | unused <root> <path>...');
    process.exit(2);
  }
}
