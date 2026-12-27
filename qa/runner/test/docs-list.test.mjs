// The pages the box's tests read (docs/TEAMS.md "A docs-only pull request", #659 review 2): a docs-only pull
// request skips the box unless it touches one of them, so that list must name every repo .md file a test here
// reads, and nothing else. This reads the tests as text and resolves each path the way the test builds it,
// from the test's own folder. A .md name it cannot resolve but that names a page in the repo fails too, so a
// new way of writing a path is noticed, not missed. A name built at run time (a template with ${...}) is not
// seen: a test that reads pages that way states them with path.join instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(TEST_DIR, '../../..');
const LIST_PAGE = path.join(REPO, 'docs', 'TEAMS.md');

// Tests that name a page only as sample text (file lists fed to a function), never reading it. Only the
// "cannot resolve" net skips them; a path they really build and read still counts.
const SAMPLE_TEXT = {
  'test-set.test.mjs': 'pull request file lists for qa/runner/test-set.mjs',
  'self-update.test.mjs': 'changed-file lists and a made-up repo in a temp folder',
  'scene-merge-check.test.mjs': 'pull request file lists for the merge check',
};

function trackedPages() {
  const r = spawnSync('git', ['ls-files', '-z', '--', '*.md'], { cwd: REPO, encoding: 'utf8' });
  if (r.status === 0) return new Set(r.stdout.split('\0').filter(Boolean));
  // No git (a copied tree): every .md on disk outside node_modules.
  const out = new Set();
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (e.name.endsWith('.md')) out.add(path.relative(REPO, p).split(path.sep).join('/'));
  } };
  walk(REPO);
  return out;
}

/** The pages listed under "A docs-only pull request": the bullets after "gets the run:". */
export function listedPages(text) {
  const start = text.indexOf('**A docs-only pull request**');
  if (start < 0) throw new Error('TEAMS: no "A docs-only pull request" section');
  const from = text.indexOf('gets the run:', start);
  const to = text.indexOf('A pull request that makes a test read', from);
  if (from < 0 || to < 0) throw new Error('TEAMS: the list of pages the box reads has lost its frame');
  return [...text.slice(from, to).matchAll(/`([^`\s]+\.md)`/g)].map(m => m[1]);
}

const STR = /^(['"])((?:(?!\1)[^\\\n])*)\1$|^`([^`$\\]*)`$/;

/** Split a call's argument text at top-level commas. */
function splitArgs(s) {
  const out = []; let depth = 0, q = null, cur = '';
  for (const ch of s) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** From `open` (the index of a '('), the index just past its matching ')', or -1. */
function closeParen(src, open) {
  let depth = 0, q = null;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"' || ch === '`') q = ch;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return i + 1;
  }
  return -1;
}

/** A path expression -> its value (a string), or undefined when it is not one this can follow. */
function evalPath(expr, env, dir) {
  const e = expr.trim().replace(/\s+/g, ' ');
  const s = e.match(STR); if (s) return s[2] ?? s[3];
  if (e === 'path.dirname(fileURLToPath(import.meta.url))') return dir;
  if (Object.hasOwn(env, e)) return env[e];
  let m = e.match(/^(?:fileURLToPath\()?new URL\((.*), import\.meta\.url\)\)?$/);
  if (m) { const rel = evalPath(m[1], env, dir); return rel === undefined ? undefined : path.resolve(dir, rel); }
  m = e.match(/^path\.(join|resolve)\((.*)\)$/);
  if (m && closeParen(e, e.indexOf('(')) === e.length) {
    const parts = splitArgs(m[2]).map(a => evalPath(a, env, dir));
    if (!parts.length || parts.some(p => p === undefined) || !path.isAbsolute(parts[0])) return undefined;
    return path[m[1]](...parts);
  }
  return undefined;
}

const moduleCache = new Map();
/** The folder constants of a module: `const X = <path expression>`, and what it imports from local modules. */
function moduleEnv(file) {
  file = path.resolve(file);
  if (moduleCache.has(file)) return moduleCache.get(file);
  const env = {}; moduleCache.set(file, env);
  const src = fs.readFileSync(file, 'utf8'), dir = path.dirname(file);
  for (const m of src.matchAll(/^import \* as (\w+) from '(\.[^']+)'/gm)) {
    const sub = path.resolve(dir, m[2]);
    if (fs.existsSync(sub)) for (const [k, v] of Object.entries(moduleEnv(sub))) if (!k.includes('.')) env[`${m[1]}.${k}`] = v;
  }
  for (const m of src.matchAll(/^import \{([^}]+)\} from '(\.[^']+)'/gm)) {
    const sub = path.resolve(dir, m[2]);
    if (!fs.existsSync(sub)) continue;
    const subEnv = moduleEnv(sub);
    for (const n of m[1].split(',')) { const [a, b = a] = n.trim().split(/\s+as\s+/); if (Object.hasOwn(subEnv, a)) env[b] = subEnv[a]; }
  }
  for (const m of src.matchAll(/^(?:export )?const (\w+) = ([^;\n]+);?$/gm)) {
    const v = evalPath(m[2], env, dir);
    if (typeof v === 'string' && path.isAbsolute(v)) env[m[1]] = v;
  }
  return env;
}

/** One test file -> { reads: absolute .md paths it builds, loose: .md literals no path expression took }. */
export function scanTest(file) {
  file = path.resolve(file);
  const src = fs.readFileSync(file, 'utf8'), dir = path.dirname(file), env = moduleEnv(file);
  const reads = new Set(), taken = [];
  const take = (from, to, value) => { taken.push([from, to]); if (typeof value === 'string' && value.endsWith('.md')) reads.add(value); };

  // Small read helpers: const read = f => fs.readFileSync(path.join(REPO, f), ...)
  const helpers = {};
  for (const m of src.matchAll(/const (\w+) = \(?(\w+)\)? => fs\.readFileSync\(path\.(?:join|resolve)\((\w+(?:\.\w+)?), \2\)/g))
    if (env[m[3]]) helpers[m[1]] = env[m[3]];

  // Loops over names: for (const f of ['a.md', ...]) { ... path.join(QA, f) ... read(f) ... }
  const loopVars = [];
  for (const m of src.matchAll(/for \(const (\w+) of \[([^\]]*)\]\)/g)) {
    const items = splitArgs(m[2]).map(a => evalPath(a, {}, dir));
    if (items.some(i => i === undefined)) continue;
    const open = src.indexOf('(', m.index), bodyAt = closeParen(src, open);
    const bodyEnd = src[bodyAt + 1] === '{' || src.slice(bodyAt).trimStart()[0] === '{'
      ? (() => { let d = 0; for (let i = src.indexOf('{', bodyAt); i < src.length; i++) { if (src[i] === '{') d++; if (src[i] === '}' && --d === 0) return i + 1; } return src.length; })()
      : src.indexOf('\n', bodyAt);
    loopVars.push({ name: m[1], items, from: m.index, to: bodyEnd, listFrom: m.index, listTo: m.index + m[0].length });
  }
  const loopFor = at => loopVars.filter(l => at >= l.from && at < l.to);

  const calls = [...src.matchAll(/path\.(?:join|resolve)\(|new URL\(/g)];
  for (const c of calls) {
    const open = c.index + c[0].length - 1, end = closeParen(src, open);
    if (end < 0) continue;
    const expr = src.slice(c.index, end);
    const loops = loopFor(c.index).filter(l => new RegExp(`\\b${l.name}\\b`).test(expr));
    if (!loops.length) {
      const v = evalPath(expr, env, dir);
      if (v !== undefined) take(c.index, end, v);
      continue;
    }
    for (const l of loops) for (const item of l.items) {
      const v = evalPath(expr, { ...env, [l.name]: item }, dir);
      if (v !== undefined) { take(c.index, end, v); take(l.listFrom, l.listTo, null); }
    }
  }
  for (const [name, base] of Object.entries(helpers)) {
    for (const m of src.matchAll(new RegExp(`\\b${name}\\(([^()]*)\\)`, 'g'))) {
      const arg = m[1].trim();
      const loops = loopFor(m.index).filter(l => l.name === arg);
      const values = loops.length ? loops.flatMap(l => l.items) : [evalPath(arg, {}, dir)];
      if (values.some(v => v === undefined)) continue;
      for (const v of values) take(m.index, m.index + m[0].length, path.join(base, v));
      for (const l of loops) take(l.listFrom, l.listTo, null);
    }
  }

  const loose = [];
  for (const m of src.matchAll(/'([^'\\\n]*\.md)'|"([^"\\\n]*\.md)"|`([^`$\\\n]*\.md)`/g)) {
    if (taken.some(([a, b]) => m.index >= a && m.index < b)) continue;
    loose.push({ text: m[1] ?? m[2] ?? m[3], line: src.slice(0, m.index).split('\n').length, dirs: Object.values(env) });
  }
  return { reads: [...reads], loose };
}

const rel = p => path.relative(REPO, p).split(path.sep).join('/');

/** The whole check over a folder of tests -> problems, each a line saying what to do. */
export function checkList({ testDir, listed, tracked }) {
  const read = new Map(), problems = [];
  for (const name of fs.readdirSync(testDir).filter(n => n.endsWith('.mjs')).sort()) {
    const { reads, loose } = scanTest(path.join(testDir, name));
    for (const p of reads) { const r = rel(p); if (tracked.has(r)) (read.get(r) ?? read.set(r, []).get(r)).push(name); }
    if (Object.hasOwn(SAMPLE_TEXT, name)) continue;
    for (const l of loose) {
      const hit = [l.text, ...l.dirs.map(d => rel(path.resolve(d, l.text)))].find(c => tracked.has(c));
      if (hit) problems.push(`${name}:${l.line}: names ${hit} in a way this check cannot follow: build the path with path.join from a folder constant, or add the file to SAMPLE_TEXT in docs-list.test.mjs with the reason`);
    }
  }
  for (const [page, by] of read) if (!listed.includes(page))
    problems.push(`${page} is read by ${by.join(', ')} but not listed in docs/TEAMS.md "A docs-only pull request": add it there`);
  for (const page of listed) {
    if (!tracked.has(page)) problems.push(`${page} is listed in docs/TEAMS.md "A docs-only pull request" but is not in the repo: fix or remove the entry`);
    else if (!read.has(page)) problems.push(`${page} is listed in docs/TEAMS.md "A docs-only pull request" but no test in qa/runner/test reads it any more: remove the entry`);
  }
  return problems;
}

test('docs-list: every page the tests read is on TEAMS.md\'s docs-only list, and the list holds nothing else', () => {
  const listed = listedPages(fs.readFileSync(LIST_PAGE, 'utf8'));
  const problems = checkList({ testDir: TEST_DIR, listed, tracked: trackedPages() });
  assert.deepEqual(problems, [], '\n' + problems.join('\n'));
});

test('docs-list: the forms a test writes a path in all resolve from the test\'s own folder', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-list-'));
  try {
    const testDir = path.join(t, 'qa', 'runner', 'test');
    fs.mkdirSync(testDir, { recursive: true });
    const f = path.join(testDir, 'forms.test.mjs');
    fs.copyFileSync(path.join(TEST_DIR, 'fixtures', 'docs-list-forms.mjs'), f);
    const { reads, loose } = scanTest(f);
    assert.deepEqual(reads.map(p => path.relative(t, p).split(path.sep).join('/')).sort(),
      ['C/D.md', 'G.md', 'docs/A.md', 'qa/E.md', 'qa/F.md', 'qa/experiments/B.md']);
    assert.deepEqual(loose.map(l => l.text), ['check.md'], 'a temp file stays loose (and harmless unless it names a repo page)');
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
});
