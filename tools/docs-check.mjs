#!/usr/bin/env node
// Rules that name a file that does not exist (docs-checks, 28 Dec): reads CLAUDE.md, the rule pages in docs/ and
// the skills' SKILL.md, and fails on a repo path one of them names that is not in git. Not the briefs: they name
// files still to be built. Run by hand by whoever opens a docs pull request (docs/TEAMS.md "A docs-only pull
// request"); never from a node test on the real pages, which would make every rule page one the box reads. Its
// own test, qa/runner/test/docs-check.test.mjs, uses made-up pages in a temp repo.
//   node tools/docs-check.mjs [--root <repo>]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const RULE_PAGES = ['CLAUDE.md', 'docs/AGENT_CC_MAC.md', 'docs/AGENT_MAC_BUILDERS.md', 'docs/BOX.md',
  'docs/TEAMS.md', 'docs/WORK_STRETCH.md', 'docs/ROADMAP.md', 'docs/TEST_SET_RUNBOOK.md'];

// Paths a rule page may name that are not in git, each with its reason. `builtWhenNeeded`: made on the machine
// when needed and never committed, so it is fine for it to exist. Any other entry whose file is now in git fails:
// take it off the list. `pattern`: a form, not a file (matched whole against the path).
export const KNOWN = [
  { path: 'tools/fetch-reference.sh', reason: '#516, not built yet' },
  { path: 'experiments/scenes.json', reason: 'built when needed by the catalogue, not in git', builtWhenNeeded: true },
  { path: 'beatd/.venv', reason: "the trackers' Python environment, made from the pin file on the Mac", builtWhenNeeded: true },
  { pattern: /(^|\/)NN(-[\w-]+)?(\.\w+)?(\/|$)/, reason: 'a form for any scene number (NN-name.md, assets/NN/), not a file' },
  // A file on an open pull request: { path, reason: 'on #N until that merges' }; it fails once merged.
];

/** The top folders of the repo: a token counts as a repo path only when it starts with one of them. */
function topFolders(tracked) {
  const s = new Set();
  for (const f of tracked) if (f.includes('/')) s.add(f.slice(0, f.indexOf('/')));
  return s;
}

const TRAIL = /[.,:;)\]'"!?]+$/;
const PLACEHOLDER = /[*<>{}$]|\.\.\./;

/** One page's text -> [{ line, path }] of the repo paths it names. */
export function pathsIn(text, tops) {
  const out = [];
  const lines = text.split('\n');
  const tok = /(?<![\w/.~:@-])((?:\.?[\w-]+)\/[\w./@+-]*)/g;
  lines.forEach((l, i) => {
    for (const m of l.matchAll(tok)) {
      let p = m[1].replace(TRAIL, '').replace(/:\d+(-\d+)?$/, '').replace(TRAIL, '');
      const top = p.slice(0, p.indexOf('/'));
      if (!tops.has(top) || PLACEHOLDER.test(l.slice(m.index, m.index + m[0].length + 1))) continue;
      out.push({ line: i + 1, path: p.replace(/\/+$/, '') + (p.endsWith('/') ? '/' : '') });
    }
  });
  return out;
}

function gitFiles(root) {
  const r = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`docs-check: git ls-files failed in ${root}: ${r.stderr.trim()}`);
  return r.stdout.split('\0').filter(Boolean);
}

/** -> problems, each one line saying the page, the line, the path and what to do. */
export function check({ root, known = KNOWN, pages = RULE_PAGES }) {
  const tracked = gitFiles(root), files = new Set(tracked);
  const dirs = new Set(); for (const f of tracked) for (let i = f.indexOf('/'); i > 0; i = f.indexOf('/', i + 1)) dirs.add(f.slice(0, i));
  const tops = topFolders(tracked);
  const inGit = p => files.has(p.replace(/\/$/, '')) || dirs.has(p.replace(/\/$/, ''));
  const knownFor = p => known.find(k => (k.path && k.path === p.replace(/\/$/, '')) || (k.pattern && k.pattern.test(p)));
  const skills = fs.existsSync(path.join(root, '.claude', 'skills'))
    ? fs.readdirSync(path.join(root, '.claude', 'skills')).map(d => `.claude/skills/${d}/SKILL.md`).filter(f => fs.existsSync(path.join(root, f))).sort()
    : [];
  const problems = [];
  for (const page of [...pages, ...skills]) {
    const abs = path.join(root, page);
    if (!fs.existsSync(abs)) { problems.push(`${page}: the page itself is missing: fix RULE_PAGES in tools/docs-check.mjs`); continue; }
    for (const { line, path: p } of pathsIn(fs.readFileSync(abs, 'utf8'), tops)) {
      if (inGit(p) || knownFor(p)) continue;
      problems.push(`${page}:${line}: ${p} is not in git: fix the path, or list it in KNOWN in tools/docs-check.mjs with the reason`);
    }
  }
  for (const k of known) if (k.path && !k.builtWhenNeeded && inGit(k.path))
    problems.push(`tools/docs-check.mjs KNOWN: ${k.path} is in git now (${k.reason}): take it off the list`);
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--root');
  const root = at > 0 ? path.resolve(process.argv[at + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const problems = check({ root });
  for (const p of problems) console.log(p);
  console.log(problems.length ? `docs-check: ${problems.length} problem(s)` : 'docs-check: ok');
  process.exit(problems.length ? 1 : 0);
}
