// The test set (the user, 29 Nov, via Orchestrator): scene PRs merge by themselves when the box's test-pr.sh passes,
// and their scene goes into experiments/test-set.json; the show set (experiments/set.json) changes only by hand, when
// the user promotes a scene. This file decides which PRs may merge by themselves and writes the test set's new text.
// Pure functions, node-tested in qa/runner/test/test-set.test.mjs; the CLI is what test-pr.sh calls, always from the
// runner's own copy (never from the PR it tests).
//
// A PR may merge by itself only when ALL of these hold (anything else: the result is posted, nobody merges, as before):
//   - its qa/experiments/<PR>.json has "testSet": { "name": "...", "page": "NN-name.html", "query": { ... } }
//     (the opt-in, and the scene's entry; query as in set.json); the page is in the PR and not in set.json
//   - every file it changes is one of
//       experiments/NN-*.html|.mjs|.js|.json  added, or changed when it is not part of the show set (below)
//       qa/experiments/<PR>.json             its own QA file
//       qa/runner/test/*.test.mjs            added, or changed when every experiments/ file it names, in main and in
//                                            the PR, is a NN- file outside the show set (a scene's own test)
//   - nothing is removed or renamed
// So it never touches set.json, test-set.json, platform code (clock.js, the conductor, slot/set, audio-in, panic, the
// controller, qa/*.mjs, the runner, beatd, tools, docs) or a test of them.
// The show set: the pages of set.json and every experiments/ file they name, and the files those name, and so on (a
// scene page names its modules, a module its imports). Changing any of them changes the show: never by itself.
//
//   node qa/runner/test-set.mjs check <pr> <files.tsv> <root> <set.json> [<test-set.json>]
//        files.tsv: "<status>\t<path>" per line (GitHub's pull files: added, modified, removed, renamed, ...);
//        root: the PR's checkout, with origin/main fetched (for the main side of a changed test).
//        -> "yes\t<entry json>" or "no\t<reason>; <reason>..." (exit 0 both)
//   node qa/runner/test-set.mjs add <test-set.json> <entry json>   -> the new text of test-set.json (stdout)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const SCENE_FILE = /^experiments\/(\d\d-[A-Za-z0-9._-]+\.(?:html|mjs|js|json))$/;
const SCENE_PAGE = /^\d\d-[A-Za-z0-9._-]+\.html$/;
const TEST_FILE = /^qa\/runner\/test\/[A-Za-z0-9._-]+\.test\.mjs$/;
const NAMED = /experiments\/([A-Za-z0-9][A-Za-z0-9._-]*\.(?:html|mjs|js|json))/g;
const SIBLING = /['"`](?:\.\/)?([A-Za-z0-9][A-Za-z0-9._-]*\.(?:html|mjs|js|json))['"`]/g;

/** the experiments/ file names a text names: "experiments/x.mjs" anywhere, or a quoted 'x.mjs' / './x.mjs' (a page's
 *  own imports and script tags). More names than real imports is the safe side: it only keeps a PR from merging. */
export function namedFiles(text) {
  const out = new Set();
  for (const re of [NAMED, SIBLING]) for (const m of String(text).matchAll(re)) out.add(m[1]);
  return out;
}

/** the show set: set.json's pages, then every experiments/ file one of them names, transitively.
 *  read(name) -> the file's text, or null when there is none */
export function showFiles(set, read) {
  const todo = (set && Array.isArray(set.scenes) ? set.scenes : []).map(s => s && s.page).filter(Boolean);
  const seen = new Set();
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    const text = read(f);
    if (text == null) continue;
    seen.add(f);
    for (const g of namedFiles(text)) if (!seen.has(g)) todo.push(g);
  }
  return seen;
}

/**
 * may this PR merge by itself into the test set?
 *   pr: number; files: [{ status, path }]; set: set.json (main's); qaJson: the PR's qa/experiments/<pr>.json (parsed,
 *   or null); read(name): an experiments/ file of the PR's checkout; readTest(path, side): a test file's text, side
 *   'pr' or 'main' (null when missing); validate(set): set.js's validate
 *   -> { ok: true, entry } or { ok: false, reasons: [...] }
 */
export function classify({ pr, files, set, qaJson, read, readTest, validate }) {
  const reasons = [];
  // the opt-in first: a PR that does not ask for the test set gets one short line, not a list of its files
  if (!qaJson || !qaJson.testSet || typeof qaJson.testSet !== 'object') {
    return { ok: false, reasons: [`not a test-set PR (no "testSet" in qa/experiments/${pr}.json)`] };
  }
  const show = showFiles(set, read);
  const setPages = new Set((set.scenes || []).map(s => s.page));
  const own = `qa/experiments/${pr}.json`;
  if (!files.length) reasons.push('no files');
  for (const { status, path: p } of files) {
    if (status !== 'added' && status !== 'modified') { reasons.push(`${p}: ${status} (only added or changed files)`); continue; }
    const sm = SCENE_FILE.exec(p);
    if (sm) {
      if (status === 'modified' && show.has(sm[1])) reasons.push(`${p}: part of the show set (set.json)`);
      continue;
    }
    if (p === own) continue;
    if (TEST_FILE.test(p)) {
      if (status === 'added') continue;
      for (const side of ['main', 'pr']) {
        const names = [...namedFiles(readTest(p, side) || '')];
        const bad = names.filter(n => !/^\d\d-/.test(n) || show.has(n));
        if (!names.length) reasons.push(`${p}: a changed test that names no scene file (${side})`);
        else if (bad.length) reasons.push(`${p}: a changed test of ${bad.slice(0, 3).join(', ')} (${side})`);
      }
      continue;
    }
    reasons.push(`${p}: not a scene file`);
  }
  const ts = qaJson.testSet;
  const entry = { name: ts.name, page: ts.page };
  if (ts.query !== undefined) entry.query = ts.query;
  if (typeof ts.name !== 'string' || !ts.name.trim()) reasons.push('testSet.name: the scene\'s name');
  if (typeof ts.page !== 'string' || !SCENE_PAGE.test(ts.page)) reasons.push(`testSet.page: a scene page like 30-name.html (is ${JSON.stringify(ts.page)})`);
  else {
    if (setPages.has(ts.page)) reasons.push(`testSet.page ${ts.page} is in set.json (the show set)`);
    if (read(ts.page) == null) reasons.push(`testSet.page ${ts.page}: no such page in the PR`);
  }
  for (const e of validate({ version: 1, scenes: [entry] })) reasons.push(`testSet: ${e.replace(/^scenes\[0\]\.?/, '')}`);
  return reasons.length ? { ok: false, reasons } : { ok: true, entry };
}

/** test-set.json's text with entry added (a page already there: its entry is replaced, in place) */
export function addScene(testSet, entry) {
  const t = JSON.parse(JSON.stringify(testSet));
  if (!Array.isArray(t.scenes)) t.scenes = [];
  const i = t.scenes.findIndex(s => s && s.page === entry.page);
  if (i >= 0) t.scenes[i] = entry; else t.scenes.push(entry);
  return formatSet(t);
}

/** a set file's text in set.json's layout */
export function formatSet(t) {
  // set.json's layout: one key per line, one scene per line, so a promotion's diff is one line
  const fmt = v => v && typeof v === 'object' && !Array.isArray(v)
    ? (Object.keys(v).length ? `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${fmt(x)}`).join(', ')} }` : '{}')
    : JSON.stringify(v);
  const { scenes, ...rest } = t;
  const top = Object.entries(rest).map(([k, v]) => `  ${JSON.stringify(k)}: ${fmt(v)}`);
  const list = scenes.map(s => `    ${fmt(s)}`);
  top.push(`  "scenes": [${list.length ? `\n${list.join(',\n')}\n  ` : ''}]`);
  return `{\n${top.join(',\n')}\n}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...a] = process.argv.slice(2);
  const SetLib = require('../../experiments/set.js');
  const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  if (cmd === 'check') {
    const [pr, tsv, root, setFile] = a;
    const files = fs.readFileSync(tsv, 'utf8').split('\n').filter(Boolean).map(l => { const [status, ...p] = l.split('\t'); return { status, path: p.join('\t') }; });
    const set = readJson(setFile);
    if (!set) { console.log('no\tmain\'s set.json did not read'); process.exit(0); }
    const read = name => { try { return fs.readFileSync(path.join(root, 'experiments', name), 'utf8'); } catch { return null; } };
    const readTest = (p, side) => {
      if (side === 'pr') { try { return fs.readFileSync(path.join(root, p), 'utf8'); } catch { return null; } }
      try { return execFileSync('git', ['-C', root, 'show', `origin/main:${p}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
    };
    const r = classify({ pr: Number(pr), files, set, qaJson: readJson(path.join(root, 'qa/experiments', `${pr}.json`)), read, readTest, validate: s => SetLib.validate(s) });
    console.log(r.ok ? `yes\t${JSON.stringify(r.entry)}` : `no\t${r.reasons.slice(0, 5).join('; ')}${r.reasons.length > 5 ? `; and ${r.reasons.length - 5} more` : ''}`);
  } else if (cmd === 'add') {
    const t = readJson(a[0]);
    if (!t) { console.error('test-set.json did not read'); process.exit(1); }
    const next = addScene(t, JSON.parse(a[1]));
    const errs = SetLib.validate(JSON.parse(next), { allowEmpty: true });
    if (errs.length) { console.error('the new test-set.json has problems: ' + errs.join('; ')); process.exit(1); }
    process.stdout.write(next);
  } else {
    console.error('usage: test-set.mjs check <pr> <files.tsv> <root> <set.json> | add <test-set.json> <entry json>');
    process.exit(2);
  }
}
