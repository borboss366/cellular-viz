// The pages the box's tests read (docs/TEAMS.md "A docs-only pull request", #659 review 2): a docs-only pull
// request skips the box unless it touches one of them, so that list must name every repo .md file a test here
// reads, and nothing else. This reads the tests as text and works out each path the way the test builds it,
// from the test's own folder. It fails closed: every string in a test that ends in .md must either be part of a
// path it could follow, or be a name on LOOSE_OK, or sit in a SAMPLE_TEXT file. So a new way of writing a path
// fails here with a line to fix, instead of slipping by (#669 review 1).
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

// Tests that name pages only as sample text (file lists fed to a function), never reading them. The loose
// check skips them; a path they really build and follow still counts as read.
const SAMPLE_TEXT = {
  'test-set.test.mjs': 'pull request file lists for qa/runner/test-set.mjs',
  'self-update.test.mjs': 'changed-file lists and a made-up repo in a temp folder',
  'scene-merge-check.test.mjs': 'pull request file lists for the merge check',
  'docs-list.test.mjs': "this check's own expected lists for its fixtures",
  'docs-check.test.mjs': 'made-up rule pages in a temp repo',
};

// File names a test may use for its own made-up files (temp run folders, sample builds, a temp repo), matched
// against the last part of the string. None of them is a page on the list.
const LOOSE_OK = {
  'check.md': "the runner's check report, written into temp run folders and named in sample builds",
  'report.md': "the runner's run report, written into temp run folders",
  'a.md': 'a file committed in a temp repo (runner.test.mjs, commitPaths)',
  'b.md': 'a file committed in a temp repo (runner.test.mjs, commitPaths)',
};
// A string with whitespace in it is prose (a test's title or a message), not a path: no test here reads a file
// whose path has a space in it.
const isProse = text => /\s/.test(text);

// ---- a small lexer: comments and regex literals blanked, string contents filled, strings kept aside ----

/** From an opening quote at i, the index just past its closing quote (backslash escapes, `${}` in templates). */
function skipQuoted(src, i) {
  const q = src[i];
  for (let k = i + 1; k < src.length; k++) {
    const c = src[k];
    if (c === '\\') { k++; continue; }
    if (c === q) return k + 1;
    if (q !== '`' && c === '\n') return k;          // an unclosed string ends at the line
    if (q === '`' && c === '$' && src[k + 1] === '{') {
      let depth = 0;
      for (k++; k < src.length; k++) {
        if (src[k] === "'" || src[k] === '"' || src[k] === '`') { k = skipQuoted(src, k) - 1; continue; }
        if (src[k] === '{') depth++;
        else if (src[k] === '}' && --depth === 0) break;
      }
    }
  }
  return src.length;
}

const REGEX_AFTER = /[(,=:[!&|?{};+\-*%<>~^]/;
/** -> { code, strings }: `code` is `src` with comments and regex literals as spaces and each string's inside as
 *  'x' (same length, same lines), so a search over it never matches inside a string or a comment. */
export function lex(src) {
  const code = src.split(''), strings = [];
  const fill = (a, b, ch) => { for (let k = a; k < b; k++) if (code[k] !== '\n') code[k] = ch; };
  let prev = '', i = 0;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '/') { const e = src.indexOf('\n', i); const end = e < 0 ? src.length : e; fill(i, end, ' '); i = end; continue; }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? src.length : e + 2; fill(i, end, ' '); i = end; continue; }
    if (c === "'" || c === '"' || c === '`') {
      const end = skipQuoted(src, i), raw = src.slice(i + 1, end - 1);
      strings.push({ start: i, end, quote: c, value: c === '`' && raw.includes('${') ? null : raw.replace(/\\(.)/g, '$1'), raw });
      fill(i + 1, end - 1, 'x'); i = end; prev = 'a'; continue;
    }
    if (c === '/' && (prev === '' || REGEX_AFTER.test(prev) || /\b(return|typeof|in|of|case)\s*$/.test(src.slice(Math.max(0, i - 10), i)))) {
      let k = i + 1, cls = false;
      for (; k < src.length && src[k] !== '\n'; k++) {
        if (src[k] === '\\') { k++; continue; }
        if (src[k] === '[') cls = true; else if (src[k] === ']') cls = false;
        else if (src[k] === '/' && !cls) break;
      }
      k++; while (/[a-z]/.test(src[k] ?? '')) k++;
      fill(i, k, ' '); i = k; prev = 'a'; continue;
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return { code: code.join(''), strings };
}

const OPEN = { '(': ')', '[': ']', '{': '}' };
/** In lexed code, from an opening bracket at i, the index just past its match, or -1. */
function closeOf(code, i) {
  const stack = [];
  for (let k = i; k < code.length; k++) {
    const c = code[k];
    if (c === "'" || c === '"' || c === '`') { k = skipQuoted(code, k) - 1; continue; }
    if (OPEN[c]) stack.push(OPEN[c]);
    else if (c === ')' || c === ']' || c === '}') { if (stack.pop() !== c) return -1; if (!stack.length) return k + 1; }
  }
  return -1;
}

/** In lexed code, the end of the expression starting at i: a top-level ',' ';' or line end, or a closing bracket. */
function exprEnd(code, i) {
  for (let k = i; k < code.length; k++) {
    const c = code[k];
    if (c === "'" || c === '"' || c === '`') { k = skipQuoted(code, k) - 1; continue; }
    if (OPEN[c]) { const e = closeOf(code, k); if (e < 0) return code.length; k = e - 1; continue; }
    if (c === ',' || c === ';' || c === ')' || c === ']' || c === '}') return k;
    if (c === '\n' && code.slice(i, k).trim() && !/^\s*[.?:+]/.test(code.slice(k + 1))) return k;
  }
  return code.length;
}

/** Top-level comma ranges of code[a, b). */
function splitAt(code, a, b) {
  const out = []; let from = a;
  for (let k = a; k < b; k++) {
    const c = code[k];
    if (c === "'" || c === '"' || c === '`') { k = skipQuoted(code, k) - 1; continue; }
    if (OPEN[c]) { const e = closeOf(code, k); if (e < 0 || e > b) return null; k = e - 1; continue; }
    if (c === ',') { out.push([from, k]); from = k + 1; }
  }
  if (code.slice(from, b).trim()) out.push([from, b]);
  return out;
}

// ---- one module: its imports, its constants, and the value of a path expression ----

const PATH_OPS = ['join', 'resolve', 'dirname'];
const moduleCache = new Map();

/** A module (a test, or a local module it imports) -> its lexed text, bindings and exports. */
function loadModule(file) {
  file = path.resolve(file);
  if (moduleCache.has(file)) return moduleCache.get(file);
  const src = fs.readFileSync(file, 'utf8'), { code, strings } = lex(src);
  const m = { file, dir: path.dirname(file), src, code, strings, byStart: new Map(strings.map(s => [s.start, s])),
    pathNs: new Set(), fns: {}, env: {}, ambiguous: new Set() };
  moduleCache.set(file, m);
  for (const im of code.matchAll(/\bimport\s+([^'"`;]*?)\s*from\s*(?=['"])/g)) {
    const spec = m.byStart.get(im.index + im[0].length)?.value;
    if (spec == null) continue;
    const clause = im[1], named = clause.match(/\{([^}]*)\}/)?.[1] ?? '';
    const ns = clause.replace(/\{[^}]*\}/, '').replace(/\*\s*as\s*/, '').split(',').map(s => s.trim()).filter(Boolean);
    const pairs = named.split(',').map(s => s.trim()).filter(Boolean).map(s => { const [a, b = a] = s.split(/\s+as\s+/); return [a, b]; });
    if (spec === 'node:path' || spec === 'path') {
      for (const n of ns) m.pathNs.add(n);
      for (const [a, b] of pairs) if (PATH_OPS.includes(a)) m.fns[b] = a;
    } else if (spec === 'node:url' || spec === 'url') {
      for (const [a, b] of pairs) if (a === 'fileURLToPath') m.fns[b] = 'fileURLToPath';
    } else if (spec.startsWith('.')) {
      const sub = path.resolve(m.dir, spec);
      if (!fs.existsSync(sub) || !/\.(mjs|js|cjs)$/.test(sub)) continue;
      const se = loadModule(sub).env;
      for (const n of ns) for (const [k, v] of Object.entries(se)) if (!k.includes('.')) m.env[`${n}.${k}`] = v;
      for (const [a, b] of pairs) if (se[a]) m.env[b] = se[a];
    }
  }
  // Every `const|let|var NAME = …` (any indent, several per statement). A name declared twice is ambiguous:
  // nothing that uses it is followed, so what it names goes to the loose check.
  const seen = new Map();
  for (const d of code.matchAll(/\b(?:const|let|var)\s+/g)) {
    let k = d.index + d[0].length;
    for (;;) {
      const nm = code.slice(k).match(/^([A-Za-z_$][\w$]*)\s*=\s*/);
      if (!nm) break;
      const a = k + nm[0].length, b = exprEnd(code, a);
      seen.set(nm[1], (seen.get(nm[1]) ?? 0) + 1);
      if (seen.get(nm[1]) > 1) { m.ambiguous.add(nm[1]); delete m.env[nm[1]]; }
      else { const v = evalAt(m, a, b, {}); if (v) m.env[nm[1]] = v; }
      if (code[b] !== ',') break;
      k = b + 1; while (/\s/.test(code[k])) k++;
    }
  }
  return m;
}

const trimRange = (code, a, b) => { while (a < b && /\s/.test(code[a])) a++; while (b > a && /\s/.test(code[b - 1])) b--; return [a, b]; };
const urlResolve = (rel, base) => {
  const dir = base.endsWith('/') ? base : path.dirname(base) + '/';
  return path.resolve(dir, rel) + (/(^|\/)\.{0,2}$/.test(rel) || rel.endsWith('/') ? '/' : '');
};

/** code[a, b) -> { v, uses } or null. v: a string (a path or a name), { url } or an array of strings; uses: the
 *  starts of the strings it was built from. `scope` binds loop and helper variables. */
function evalAt(m, a, b, scope) {
  [a, b] = trimRange(m.code, a, b);
  const code = m.code, e = code.slice(a, b);
  if (!e) return null;
  const s = m.byStart.get(a);
  if (s && s.end === b) return s.value == null ? null : { v: s.value, uses: [a] };
  if (/^\(/.test(e) && closeOf(code, a) === b) return evalAt(m, a + 1, b - 1, scope);
  if (e === 'import.meta.url') return { v: { url: m.file }, uses: [] };
  if (e === 'import.meta.dirname') return { v: m.dir, uses: [] };
  if (e === 'import.meta.filename') return { v: m.file, uses: [] };
  if (/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)?$/.test(e)) {
    if (Object.hasOwn(scope, e)) return scope[e];
    return m.ambiguous.has(e) ? null : m.env[e] ?? null;
  }
  if (e[0] === '[' && closeOf(code, a) === b) {
    const parts = splitAt(code, a + 1, b - 1);
    if (!parts) return null;
    const vals = parts.map(([x, y]) => evalAt(m, x, y, scope));
    if (vals.some(v => !v || typeof v.v !== 'string')) return null;
    return { v: vals.map(v => v.v), uses: vals.flatMap(v => v.uses) };
  }
  const pn = e.match(/^(.*)\.pathname$/s);
  if (pn) { const u = evalAt(m, a, a + pn[1].length, scope); return u && u.v.url ? { v: u.v.url.replace(/(.)\/$/, '$1'), uses: u.uses } : null; }
  const call = e.match(/^(new\s+URL|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)\s*\(/);
  if (!call) return null;
  const open = a + call[0].length - 1;
  if (closeOf(code, open) !== b) return null;
  const parts = splitAt(code, open + 1, b - 1);
  if (!parts) return null;
  const args = parts.map(([x, y]) => evalAt(m, x, y, scope));
  if (args.some(v => !v)) return null;
  const uses = args.flatMap(v => v.uses), vals = args.map(v => v.v);
  const callee = call[1].replace(/\s+/g, ' ');
  const [ns, fn] = callee.includes('.') ? callee.split('.') : [null, callee];
  const op = ns ? (m.pathNs.has(ns) && PATH_OPS.includes(fn) ? fn : null) : m.fns[fn] ?? (callee === 'new URL' ? 'URL' : null);
  if (op === 'URL') {
    if (vals.length !== 2 || typeof vals[0] !== 'string' || !vals[1]?.url) return null;
    return { v: { url: urlResolve(vals[0], vals[1].url) }, uses };
  }
  if (op === 'fileURLToPath') return vals[0]?.url ? { v: vals[0].url.replace(/(.)\/$/, '$1'), uses } : null;
  if (!op || !vals.length || vals.some(v => typeof v !== 'string')) return null;
  if (op === 'dirname') return { v: path.dirname(vals[0]), uses };
  if (!path.isAbsolute(vals[0])) return null;
  return { v: path[op](...vals), uses };
}

// ---- one test file: what it reads, and the .md strings nothing explained ----

/** The loops in a module: for (const v of <array>) <body>, with the range of the body. */
function loopsOf(m) {
  const out = [];
  for (const l of m.code.matchAll(/\bfor\s*\(\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s+of\s+/g)) {
    const head = m.code.lastIndexOf('(', l.index + l[0].length), headEnd = closeOf(m.code, head);
    if (headEnd < 0) continue;
    const list = evalAt(m, l.index + l[0].length, headEnd - 1, {});
    let k = headEnd; while (/\s/.test(m.code[k] ?? '')) k++;
    const end = m.code[k] === '{' ? closeOf(m.code, k) : exprEnd(m.code, k);
    out.push({ name: l[1], items: Array.isArray(list?.v) ? list.v : null, uses: list?.uses ?? [], from: headEnd, to: end < 0 ? m.code.length : end });
  }
  return out;
}

/** Helpers: const NAME = (v) => …  /  function NAME(v) { … }, with the range of the body and its parameter. */
function helpersOf(m) {
  const out = {};
  for (const h of m.code.matchAll(/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*\(?\s*([A-Za-z_$][\w$]*)\s*\)?\s*=>\s*|\bfunction\s+([A-Za-z_$][\w$]*)\s*\(\s*([A-Za-z_$][\w$]*)\s*\)\s*/g)) {
    const at = h.index + h[0].length;
    const end = m.code[at] === '{' ? closeOf(m.code, at) : exprEnd(m.code, at);
    out[h[1] ?? h[3]] = { param: h[2] ?? h[4], from: at, to: end < 0 ? m.code.length : end };
  }
  return out;
}

/** One test file -> { reads: absolute paths it builds (ending in .md), loose: [{ text, line }] }. */
export function scanTest(file) {
  const m = loadModule(file), { code } = m;
  const loops = loopsOf(m), helpers = helpersOf(m);
  const reads = new Set(), taken = new Set();
  const note = r => { for (const u of r.uses) taken.add(u); const p = typeof r.v === 'string' ? r.v : r.v?.url; if (typeof p === 'string' && p.endsWith('.md')) reads.add(p.replace(/\/$/, '')); };

  // Every scope a position can be in: the product of the loop variables around it, plus a helper's parameter.
  const scopesAt = (pos, extra = {}) => {
    let scopes = [{ ...extra }];
    for (const l of loops) if (pos >= l.from && pos < l.to && l.items) {
      scopes = scopes.flatMap(s => l.items.map(it => ({ ...s, [l.name]: { v: it, uses: l.uses } })));
    }
    return scopes;
  };
  const tryCall = (a, b, scopes) => { for (const s of scopes) { const r = evalAt(m, a, b, s); if (r) note(r); } };

  const calleeRe = /\b(new\s+URL|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)\s*\(/g;
  for (const c of code.matchAll(calleeRe)) {
    const a = c.index, open = a + c[0].length - 1, b = closeOf(code, open);
    if (b < 0) continue;
    const name = c[1];
    if (Object.hasOwn(helpers, name)) {
      const h = helpers[name], parts = splitAt(code, open + 1, b - 1) ?? [];
      if (!parts.length) continue;
      for (const s of scopesAt(a)) {
        const arg = evalAt(m, parts[0][0], parts[0][1], s);
        if (!arg) continue;
        for (const inner of code.slice(h.from, h.to).matchAll(calleeRe)) {
          const ia = h.from + inner.index, ib = closeOf(code, ia + inner[0].length - 1);
          if (ib > 0) tryCall(ia, ib, scopesAt(ia, { [h.param]: arg }));
        }
      }
      continue;
    }
    tryCall(a, b, scopesAt(a));
  }

  const loose = [];
  for (const s of m.strings) {
    const text = s.value ?? s.raw;
    if (!text.endsWith('.md') || taken.has(s.start)) continue;
    loose.push({ text, line: m.src.slice(0, s.start).split('\n').length });
  }
  return { reads: [...reads], loose };
}

// ---- the check ----

function trackedPages(repo) {
  const r = spawnSync('git', ['ls-files', '-z', '--', '*.md'], { cwd: repo, encoding: 'utf8' });
  if (r.status === 0) return new Set(r.stdout.split('\0').filter(Boolean));
  // No git (a copied tree): every .md on disk outside node_modules.
  const out = new Set();
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (e.name.endsWith('.md')) out.add(path.relative(repo, p).split(path.sep).join('/'));
  } };
  walk(repo);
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

/** The whole check over a folder of tests -> problems, each a line saying what to do. */
export function checkList({ repo, testDir, listed, tracked, sampleText = SAMPLE_TEXT, looseOk = LOOSE_OK }) {
  const rel = p => path.relative(repo, p).split(path.sep).join('/');
  const read = new Map(), problems = [];
  for (const name of fs.readdirSync(testDir).filter(n => /\.(mjs|js|cjs)$/.test(n)).sort()) {
    const { reads, loose } = scanTest(path.join(testDir, name));
    for (const p of reads) { const r = rel(p); if (tracked.has(r)) (read.get(r) ?? read.set(r, []).get(r)).push(name); }
    if (Object.hasOwn(sampleText, name)) continue;
    for (const l of loose) if (!isProse(l.text) && !Object.hasOwn(looseOk, l.text.split('/').pop()))
      problems.push(`${name}:${l.line}: '${l.text}' ends in .md but this check cannot tell which file it is: build the path with path.join from a folder constant, or add it to LOOSE_OK or SAMPLE_TEXT in docs-list.test.mjs with the reason`);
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
  const problems = checkList({ repo: REPO, testDir: TEST_DIR, listed, tracked: trackedPages(REPO) });
  assert.deepEqual(problems, [], '\n' + problems.join('\n'));
});

// A made-up repo: <tmp>/qa/runner/test/<the fixture>, with the pages it names. Each fixture line is one way of
// writing a path; docs-list-forms.mjs holds the ones to follow, docs-list-slips.mjs the ones that must fail.
function fakeRepo(fixture, pages) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-list-'));
  const testDir = path.join(t, 'qa', 'runner', 'test');
  fs.mkdirSync(testDir, { recursive: true });
  fs.copyFileSync(path.join(TEST_DIR, 'fixtures', fixture), path.join(testDir, 'forms.test.mjs'));
  return { t, testDir, tracked: new Set(pages) };
}

test('docs-list: the forms a test writes a path in all resolve from the test\'s own folder', () => {
  moduleCache.clear();
  const { t, testDir } = fakeRepo('docs-list-forms.mjs', []);
  try {
    const { reads, loose } = scanTest(path.join(testDir, 'forms.test.mjs'));
    assert.deepEqual(reads.map(p => path.relative(t, p).split(path.sep).join('/')).sort(),
      ['C/D.md', 'G.md', 'H/I.md', 'docs/A.md', 'docs/J.md', 'docs/K.md', 'docs/L.md', 'docs/M.md', 'docs/N.md', 'docs/O.md',
        'qa/E.md', 'qa/F.md', 'qa/P.md', 'qa/Q.md', 'qa/experiments/B.md']);
    assert.deepEqual(loose.map(l => l.text), ['check.md'], 'a temp file stays loose (LOOSE_OK lets it be)');
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
});

test('docs-list: a path it cannot follow fails, one line per string (#669 review 1 probes)', () => {
  moduleCache.clear();
  const { t, testDir, tracked } = fakeRepo('docs-list-slips.mjs', ['docs/ROADMAP.md']);
  try {
    const problems = checkList({ repo: t, testDir, listed: [], tracked });
    assert.deepEqual(problems.map(p => p.match(/^forms\.test\.mjs:(\d+): '[^']*ROADMAP\.md' ends in \.md but this check cannot tell/)?.[1]),
      ['7', '8', '10', '11', '13'], problems.join('\n'));
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
});

test('docs-list: an unlisted read, a listed page no test reads, and a listed page not in the repo all fail', () => {
  moduleCache.clear();
  const { t, testDir } = fakeRepo('docs-list-forms.mjs', []);
  try {
    const tracked = new Set(['docs/A.md', 'docs/Z.md']);
    assert.deepEqual(checkList({ repo: t, testDir, listed: ['docs/Z.md', 'docs/GONE.md'], tracked }), [
      'docs/A.md is read by forms.test.mjs but not listed in docs/TEAMS.md "A docs-only pull request": add it there',
      'docs/Z.md is listed in docs/TEAMS.md "A docs-only pull request" but no test in qa/runner/test reads it any more: remove the entry',
      'docs/GONE.md is listed in docs/TEAMS.md "A docs-only pull request" but is not in the repo: fix or remove the entry',
    ]);
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
});
