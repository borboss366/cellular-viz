#!/usr/bin/env node
// Rules that name a file that does not exist (docs-checks, 28 Dec): reads CLAUDE.md, the rule pages in docs/ and
// the skills' SKILL.md, and fails on a repo path one of them names that is not in git. Not the briefs: they name
// files still to be built. Run by hand by whoever opens a docs pull request (docs/TEAMS.md "A docs-only pull
// request"); never from a node test on the real pages, which would make every rule page one the box reads. Its
// own test, qa/runner/test/docs-check.test.mjs, uses made-up pages in a temp repo.
//   node tools/docs-check.mjs [--root <repo>]
// What counts as a path: a word with a '/' whose first part is a top folder of the repo, or that ends in a file
// extension (so a misspelled folder fails too); and a bare file name with an extension, which must be the name
// of some file in git. A part like <scene>, *, {a,b}, NN or ... is a placeholder: then the folder before it must
// be in git.
// Simple Markdown is read (emphasis, strike-through, <…> and {…} around a path, :line and #anchor after it).
// A prefix pattern (#671): a path with no placeholder part whose last part ends in one * with no extension
// (qa/runner/x*, written without a leading *) passes when some file in git starts with it (qa/runner/x), where it
// used to be checked as the path qa/runner/x. Every other * is emphasis, taken off as before, and a placeholder path
// ending in * (qa/<scene>/x*) is checked as a placeholder path, as before.
// Exotic Markdown is not read, so not checked (#671; docs-check.test.mjs pins what the tool does on each): a path in
// an HTML tag (<code>qa/x.md</code>, <kbd>qa/x.md</kbd>), **bold** inside a path part (qa/**x**.md: read as a
// placeholder, only qa/ is checked), and an unclosed trailing underscore (x.md_: not read as a name). Write a path
// plainly in backticks and it is checked.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const RULE_PAGES = ['CLAUDE.md', 'docs/AGENT_CC_MAC.md', 'docs/AGENT_MAC_BUILDERS.md', 'docs/BOX.md',
  'docs/TEAMS.md', 'docs/WORK_STRETCH.md', 'docs/ROADMAP.md', 'docs/TEST_SET_RUNBOOK.md'];

// Paths a rule page may name that are not in git, each with its reason. `builtWhenNeeded`: made on the machine
// when needed and never committed, so it is fine for it to exist. Any other entry whose file is now in git fails:
// take it off the list. A file on an open pull request goes here as { path, reason: 'on #N until that merges' }.
export const KNOWN = [
  { path: 'tools/fetch-reference.sh', reason: '#516, not built yet' },
  { path: 'experiments/scenes.json', reason: 'built when needed by the catalogue, not in git', builtWhenNeeded: true },
  { path: 'beatd/.venv', reason: "the trackers' Python environment, made from the pin file on the Mac", builtWhenNeeded: true },
  { path: 'out/strips', reason: "tools/scene-strip.mjs's output, gitignored (out/)", builtWhenNeeded: true },
  { path: 'app/slopbot/main.mjs', reason: "Puggie's worker, in Puggie's own repo (docs/BOX.md history)" },
  // Bare names of files that live outside git.
  { path: 'pin.json', reason: 'written into a pinned set folder by tools/pin-set.mjs', builtWhenNeeded: true },
  { path: 'state.json', reason: "the box runner's state, in RUNNER_STATE", builtWhenNeeded: true },
  { path: 'corpus-map.json', reason: 'private, on the box only (R9)', builtWhenNeeded: true },
  { path: 'three.js', reason: "the library's name, not a file" },
  { path: '30-neon-rain.html', reason: 'the webgl-scene skill: an example of a scene file name' },
  { path: 'qa-viewer-proxy.socket', reason: 'a unit on the box that no file in the repo holds (found by this check, 28 Dec; #669)' },
  { path: 'CODING_STANDARDS.md', reason: 'the code-review skill: read it "when it exists"' },
  { path: 'CONTRIBUTING.md', reason: 'the code-review skill: read it "when it exists"' },
  { path: 'GLOSSARY.md', reason: 'the diagnosing-bugs skill: read it "if it exists"' },
];

const EXT = /\.(md|mjs|cjs|js|json|jsonl|sh|html|py|txt|yml|yaml|glb|blend|png|jpg|webp|svg|css|ts|toml|lock|service|timer|socket|containerfile|env)$/i;
const PLACEHOLDER_PART = /[*<>{}$]|^\.\.\.$|^NN($|[-.])/;
const TRAIL = /[.,:;)\]'"!?]+$/;
const CLEAN_PART = /^[\w.@+-]+$/;
const CLOSER = { '<': '>', '{': '}' };

/** A word as written -> the path inside it: markdown emphasis (*x*, **x**, _x_, __x__, mixed or not closed)
 *  and a wrapping <x> or {x} taken off, and a trailing :line, :line:col, :a-b or #anchor (dots allowed). A <…>
 *  or {…} that closes before the first '/' is a placeholder (<scene>/runs) and stays. */
const SUFFIX = /(:\d+){1,2}(-\d+)?$|#[\w.-]*$/;
export function unwrap(word) {
  let p = word;
  const trail = () => { while (TRAIL.test(p) && !/(^|\/)\.\.\.$/.test(p)) p = p.replace(TRAIL, ''); };
  for (let before = null; before !== p;) {
    before = p;
    trail(); p = p.replace(SUFFIX, ''); trail();
    p = p.replace(/^\*+/, '').replace(/\*+$/, '');
    if (/^_+/.test(p) && /_+$/.test(p)) p = p.replace(/^_+/, '').replace(/_+$/, '');
    const close = CLOSER[p[0]];
    if (close) {
      const c = p.indexOf(close), sl = p.indexOf('/');
      if (sl >= 0 && (c < 0 || c > sl)) { p = p.slice(1); trail(); p = p.replace(SUFFIX, ''); if (p.endsWith(close)) p = p.slice(0, -1); }
    }
  }
  return p;
}

/** A word as written and its path (unwrap's) -> is it a prefix pattern (qa/runner/x*, #671)? One * at its end,
 *  none at its start, nothing else taken off but trailing punctuation, a last part with no extension, and no
 *  placeholder part anywhere. */
function prefixPattern(word, p) {
  const w = word.replace(TRAIL, '');   // qa/runner/x*: in prose too
  if (/^\*/.test(w) || !/[^*/]\*$/.test(w) || w.slice(0, -1) !== p || !p.includes('/')) return false;
  // a placeholder anywhere (qa/<scene>/x*, <RUNNER_HOME>/qa/<id>/x*) is main's placeholder path, checked as before
  return !EXT.test(p.slice(p.lastIndexOf('/') + 1)) && !p.split('/').some(x => PLACEHOLDER_PART.test(x));
}

/** One page's text -> [{ line, path, bare?, prefix? }]: every word that may be a repo path (see the top of this file). */
export function pathsIn(text, tops) {
  const out = [];
  // A word may start with ./ and holds path characters, placeholders and markdown; never one that follows a
  // word character, '/', ':' or '@', nor a single '~' (a URL, a home or absolute path, user@host; ~~x~~ is
  // strike-through and counts), nor inside a placeholder
  // that follows a '/' (~/cv-shows/<pin>/tools/x.sh is not ours).
  const tok = /(?<![\w/:@.-])(?<!(?:^|[^~])~)(?<!\/[<{])(?:\.\/)?([\w.<{*$][\w./@+<>{}*$,:#-]*)/g;
  text.split('\n').forEach((l, i) => {
    for (const m of l.matchAll(tok)) {
      if (m[1].includes('://')) continue;                       // a URL
      const p = unwrap(m[1]);
      if (!p || /^\.+$/.test(p) || /^\.\w+$/.test(p)) continue;  // dots, or an extension on its own (.md)
      if (p.includes('/')) {
        const top = p.slice(0, p.indexOf('/'));
        const second = p.split('/')[1] ?? '';
        if (tops.has(top) || EXT.test(p.replace(/\/$/, '')) || (PLACEHOLDER_PART.test(top) && tops.has(second))) out.push({ line: i + 1, path: p, ...(prefixPattern(m[1], p) ? { prefix: true } : {}) });
      } else if (EXT.test(p)) out.push({ line: i + 1, path: p, bare: true });
    }
  });
  return out;
}

function gitFiles(root) {
  const r = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`docs-check: git ls-files failed in ${root}: ${r.stderr.trim()}`);
  return r.stdout.split('\0').filter(Boolean);
}

/** -> { problems, checked, pages }: each problem one line saying the page, the line, the path and what to do. */
export function check({ root, known = KNOWN, pages = RULE_PAGES }) {
  const tracked = gitFiles(root), files = new Set(tracked), names = new Set(tracked.map(f => f.split('/').pop()));
  const dirs = new Set();
  for (const f of tracked) for (let i = f.indexOf('/'); i > 0; i = f.indexOf('/', i + 1)) dirs.add(f.slice(0, i));
  const tops = new Set([...dirs].filter(d => !d.includes('/')));
  // A path names a file (no trailing '/') or a folder (with or without one).
  const inGit = p => p.endsWith('/') ? dirs.has(p.slice(0, -1)) : files.has(p) || dirs.has(p);
  // A known entry matches its whole path only (a folder before a placeholder is matched the same way).
  const knownFor = p => known.find(k => k.path === p.replace(/\/$/, ''));
  // A bare known name is "in git" when a file of that name is anywhere in git, as a bare name is checked.
  const knownInGit = k => (k.path.includes('/') ? inGit(k.path) : names.has(k.path));
  const skillsDir = path.join(root, '.claude', 'skills');
  const skills = fs.existsSync(skillsDir)
    ? fs.readdirSync(skillsDir).map(d => `.claude/skills/${d}/SKILL.md`).filter(f => fs.existsSync(path.join(root, f))).sort()
    : [];
  const problems = [];
  let checked = 0;
  const todo = `fix the path, or list it in KNOWN in tools/docs-check.mjs with the reason`;
  for (const page of [...pages, ...skills]) {
    const abs = path.join(root, page);
    if (!fs.existsSync(abs)) { problems.push(`${page}: the page itself is missing: fix RULE_PAGES in tools/docs-check.mjs`); continue; }
    // A skill names its own files from its folder (scripts/x.sh in .claude/skills/<name>/).
    const own = page.startsWith('.claude/skills/') ? path.posix.dirname(page) + '/' : null;
    for (const { line, path: p, bare, prefix } of pathsIn(fs.readFileSync(abs, 'utf8'), tops)) {
      checked++;
      if (knownFor(p) || (own && !bare && inGit(own + p))) continue;
      const parts = p.replace(/\/$/, '').split('/'), at = parts.findIndex(x => PLACEHOLDER_PART.test(x));
      // Fail closed: a part that is neither a plain name nor a placeholder is reported, never skipped.
      const odd = parts.find(x => !CLEAN_PART.test(x) && !PLACEHOLDER_PART.test(x));
      if (odd !== undefined) { problems.push(`${page}:${line}: ${p}: cannot read this path (the part "${odd}"): write it plainly, or ${todo.replace('fix the path, or ', '')}`); continue; }
      // qa/runner/x*: some file in git starts with qa/runner/x (#671)
      if (prefix) { if (!tracked.some(f => f.startsWith(p) || (own && f.startsWith(own + p)))) problems.push(`${page}:${line}: ${p}*: no file in git starts with ${p}: ${todo}`); continue; }
      if (bare) { if (at < 0 && !names.has(p)) problems.push(`${page}:${line}: ${p} is the name of no file in git: ${todo}`); continue; }
      // <RUNNER_HOME>/qa/x.sh: a placeholder for a checkout, then a repo path, checked like any other.
      let q = parts;
      if (at === 0) {
        q = parts.slice(1);
        if (!q.length || !tops.has(q[0])) { problems.push(`${page}:${line}: ${p}: starts with a placeholder and no repo path follows, so nothing in it can be checked: name the folder, or ${todo.replace('fix the path, or ', '')}`); continue; }
      }
      const shown = at === 0 ? `${p}: ${q.join('/')}` : p, slash = p.endsWith('/') ? '/' : '';
      const at2 = q.findIndex(x => PLACEHOLDER_PART.test(x));
      if (at2 > 0) {
        const parent = q.slice(0, at2).join('/');
        if (!dirs.has(parent) && !knownFor(parent) && !(own && dirs.has(own + parent))) problems.push(`${page}:${line}: ${p}: the folder ${parent}/ before the placeholder is not in git: ${todo}`);
        continue;
      }
      if (!tops.has(q[0])) { problems.push(`${page}:${line}: ${p}: ${q[0]}/ is not a top folder of the repo: ${todo}`); continue; }
      if (!inGit(q.join('/') + slash)) problems.push(`${page}:${line}: ${shown}${slash && at === 0 ? '/' : ''} is not in git: ${todo}`);
    }
  }
  for (const k of known) if (!k.builtWhenNeeded && knownInGit(k))
    problems.push(`tools/docs-check.mjs KNOWN: ${k.path} is in git now (${k.reason}): take it off the list`);
  return { problems, checked, pages: pages.length + skills.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--root');
  const root = at > 0 ? path.resolve(process.argv[at + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { problems, checked, pages } = check({ root });
  for (const p of problems) console.log(p);
  console.log(`docs-check: ${problems.length ? `${problems.length} problem(s)` : 'ok'}, ${checked} paths on ${pages} pages`);
  process.exit(problems.length ? 1 : 0);
}
