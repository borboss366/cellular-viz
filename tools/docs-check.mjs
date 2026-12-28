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
  { path: 'out', reason: 'tool output (scene strips, stills), gitignored', builtWhenNeeded: true },
  { path: 'app/slopbot/main.mjs', reason: "Puggie's worker, in Puggie's own repo (docs/BOX.md history)" },
  // Bare names of files that live outside git.
  { path: 'pin.json', reason: 'written into a pinned set folder by tools/pin-set.mjs', builtWhenNeeded: true },
  { path: 'state.json', reason: "the box runner's state, in RUNNER_STATE", builtWhenNeeded: true },
  { path: 'corpus-map.json', reason: 'private, on the box only (R9)', builtWhenNeeded: true },
  { path: 'three.js', reason: "the library's name, not a file" },
  { path: 'CODING_STANDARDS.md', reason: 'the code-review skill: read it "when it exists"' },
  { path: 'CONTRIBUTING.md', reason: 'the code-review skill: read it "when it exists"' },
  { path: 'GLOSSARY.md', reason: 'the diagnosing-bugs skill: read it "if it exists"' },
];

const EXT = /\.(md|mjs|cjs|js|json|sh|html|py|txt|yml|yaml|glb|blend|png|jpg|webp|css|ts|toml|lock|service|env)$/i;
const PLACEHOLDER_PART = /[*<>{}$]|^\.\.\.$|^NN($|[-.])/;
const TRAIL = /[*>}.,:;)\]'"!?]+$/;

/** One page's text -> [{ line, path }]: every word that may be a repo path (see the top of this file). */
export function pathsIn(text, tops) {
  const out = [];
  // A word may start with ./ and holds path characters and placeholders; never one that follows a word
  // character, '/', '~', ':' or '@' (a URL, a home or absolute path, user@host).
  const tok = /(?<![\w/~:@.-])(?:\.\/)?([\w.<{*$][\w./@+<>{}*$,-]*)/g;
  text.split('\n').forEach((l, i) => {
    for (const m of l.matchAll(tok)) {
      let p = m[1];
      // Markdown around a path: **x**, *x*, <x>, {x}. Inner placeholders (<scene>, {a,b}) stay.
      for (let w; (w = p.match(/^(\*+|<|\{)(.*?)(\*+|>|\})([.,:;)]*)$/)) && ({ '<': '>', '{': '}' }[w[1]] ?? w[1]) === w[3] && !/[<>{}*]/.test(w[2]);) p = w[2] + w[4];
      p = p.replace(/^\*+/, '');
      while (TRAIL.test(p) && !/\/\.\.\.$/.test(p)) p = p.replace(TRAIL, '');
      if (!p || /^\.+$/.test(p)) continue;
      if (p.includes('/')) {
        const top = p.slice(0, p.indexOf('/'));
        if (tops.has(top) || EXT.test(p.replace(/\/$/, ''))) out.push({ line: i + 1, path: p });
      } else if (EXT.test(p) && /^[\w-][\w.-]*$/.test(p) && !/^\d/.test(p)) out.push({ line: i + 1, path: p, bare: true });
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
  for (const f of tracked) for (let i = f.indexOf('/'); i > 0; i = f.indexOf('/', i + 1)) { dirs.add(f.slice(0, i)); names.add(f.slice(f.lastIndexOf('/', i - 1) + 1, i)); }
  const tops = new Set([...dirs].filter(d => !d.includes('/')));
  // A path names a file (no trailing '/') or a folder (with or without one).
  const inGit = p => p.endsWith('/') ? dirs.has(p.slice(0, -1)) : files.has(p) || dirs.has(p);
  // A known entry covers its path and anything under it (out covers out/strips/<NN-name>.png).
  const knownFor = p => known.find(k => { const q = p.replace(/\/$/, ''); return q === k.path || q.startsWith(k.path + '/'); });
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
    for (const { line, path: p, bare } of pathsIn(fs.readFileSync(abs, 'utf8'), tops)) {
      checked++;
      if (knownFor(p) || (own && !bare && inGit(own + p))) continue;
      if (bare) { if (!PLACEHOLDER_PART.test(p) && !names.has(p)) problems.push(`${page}:${line}: ${p} is the name of no file in git: ${todo}`); continue; }
      const parts = p.replace(/\/$/, '').split('/'), at = parts.findIndex(x => PLACEHOLDER_PART.test(x));
      if (at >= 0) {
        const parent = parts.slice(0, at).join('/');
        if (parent && !dirs.has(parent)) problems.push(`${page}:${line}: ${p}: the folder ${parent}/ before the placeholder is not in git: ${todo}`);
        continue;
      }
      if (!tops.has(parts[0])) { problems.push(`${page}:${line}: ${p}: ${parts[0]}/ is not a top folder of the repo: ${todo}`); continue; }
      if (!inGit(p)) problems.push(`${page}:${line}: ${p} is not in git: ${todo}`);
    }
  }
  for (const k of known) if (!k.builtWhenNeeded && inGit(k.path))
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
