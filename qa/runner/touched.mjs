// Which pages a pull request touches, from its file list (GitHub's pulls/N/files: { filename, status }), and where
// the shared gates open a page in a build's tree. Pure, so the runner's poll and its tests share one rule.
//
// A fixed page is touched when its experiments/NN-name.html is added or changed; a removed page never starts a build
// (#567 deletes 13-flow-lab.html). A hosted scene is touched when one of the files its checks.json entry names under
// "files" changes, removed ones included (the scene changed). The file list comes from checks.json, the runner's own
// trusted copy, not from the catalogue: the catalogue is not in git (#555) and is made by importing the PR's modules,
// which the poll must not do.
import fs from 'node:fs';
import path from 'node:path';

export const PAGE_FILE_RE = /^experiments\/(\d\d-[a-z0-9-]+)\.html$/;
export const REMOVED = 'removed';

// "13-flow-lab-*.mjs" → a test on a name directly under experiments/; one * stands for one or more characters, no "/"
function nameTest(pattern) {
  if (typeof pattern !== 'string' || !pattern || pattern.includes('/') || pattern.split('*').length > 2) return () => false;
  const star = pattern.indexOf('*');
  if (star < 0) return n => n === pattern;
  const head = pattern.slice(0, star), tail = pattern.slice(star + 1);
  return n => !n.includes('/') && n.length > head.length + tail.length && n.startsWith(head) && n.endsWith(tail);
}

/** files: [{ filename, status, previous_filename? }]; checks: checks.json's map → the pages to build, in first-seen order */
export function pagesTouched(files, checks = {}) {
  const owners = Object.entries(checks || {})
    .filter(([, c]) => c && Array.isArray(c.files))
    .map(([page, c]) => ({ page, tests: c.files.map(nameTest) }));
  const out = new Set();
  for (const f of files || []) {
    const name = String((f && f.filename) || '');
    const m = name.match(PAGE_FILE_RE);
    if (m) { if (f.status !== REMOVED) out.add(m[1]); continue; }
    // a renamed file counts by both names: renaming a listed file away changes the scene as removing it does
    for (const n of [name, String((f && f.previous_filename) || '')]) {
      if (!n.startsWith('experiments/')) continue;
      const base = n.slice('experiments/'.length);
      for (const o of owners) if (o.tests.some(t => t(base))) out.add(o.page);
    }
  }
  return [...out];
}

/**
 * Where the shared gates open a page in a build's experiments/ folder: its own NN-name.html when it has one (as
 * before), else the scene host when the scene is a module there (scene.html?s=NN-name), else its .html anyway (the
 * shared check then fails on the missing page and says so, as it did before).
 * → { page: 'NN-name' | 'scene', query: '' | 's=NN-name' }
 */
export function sharedTarget(experimentsDir, page) {
  const has = f => fs.existsSync(path.join(experimentsDir, f));
  if (has(`${page}.html`)) return { page, query: '' };
  if (has(`${page}.mjs`) && has('scene.html')) return { page: 'scene', query: `s=${page}` };
  return { page, query: '' };
}

/** the page's own check: its checks.json entry (map), else check-NN.mjs by the page number, in tree/qa → { script, args } | null */
export function checkFor(tree, page, map = {}) {
  const c = (map && map[page]) || { script: `check-${page.slice(0, 2)}.mjs`, args: [] };
  if (!/^[\w.-]+\.mjs$/.test(c.script)) return null;
  const p = path.join(tree, 'qa', c.script);
  return fs.existsSync(p) ? { script: p, args: (c.args || []).map(String) } : null;
}
