// The result of a qa-ready build, posted once on its PR, as test-pr.sh does for runner-test (user, 30 Nov).
// The runner calls postResult after each experiment build of a labelled PR (never for a daily run or a swipe-only job):
// the verdict, the gate count, every failed gate with its value, the report-only rows that would fail, and the links
// to the box viewer. A hidden marker with the build id keeps it to one comment per build, also across restarts.
//
//   RUNNER_PR_COMMENT=0     no comments
//   RUNNER_VIEWER_URL       the viewer's address in the links (default http://192.168.8.164:8787)
export const VIEWER_DEFAULT = 'http://192.168.8.164:8787';
export const MAX_FAILED = 20;        // failed gates listed; the rest are counted
export const MAX_WOULD_FAIL = 40;    // report-only rows listed (all of a scene's, in practice: 44 had 8)
export const MAX_VALUE = 300;        // characters of a gate's value
export const marker = id => `<!-- qa-ready ${id} -->`;

const enc = s => String(s).split('/').map(encodeURIComponent).join('/');
const cut = (s, n = MAX_VALUE) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 3) + '...' : t; };
const viewerOf = v => String(v || VIEWER_DEFAULT).replace(/\/+$/, '');

/** report-only rows of a check.md that would fail: `| name | ℹ️ | would fail · … |` */
export function wouldFailRows(md) {
  if (typeof md !== 'string') return [];
  const out = [];
  for (const line of md.split('\n')) {
    const m = line.match(/^\| (.+?) \| ℹ️ \| would fail(?: · )?(.*)\|$/);
    if (m) out.push({ name: m[1].trim(), value: m[2].trim() || null });
  }
  return out;
}

/**
 * the flash notices of a check.md (the user, 1 Dec, #427): general flash rows shown ⚠️ with "flash notice: <share> of a
 * window" → [{ name, share, value }]. They never fail a run; the comment names them on its first lines, and a scene
 * with one does not join the test set by itself (qa/runner/test-set.mjs qaVerdict reads this line).
 */
export const NOTICE_LINE = '**Flash notice:**';
export function flashNotices(md) {
  if (typeof md !== 'string') return [];
  const out = [];
  for (const line of md.split('\n')) {
    const m = line.match(/^\| (.+?) \| ⚠️ \| flash notice: ([^·|]+?) · (.*)\|$/);
    if (m) out.push({ name: m[1].trim(), share: m[2].trim(), value: m[3].trim() });
  }
  return out;
}

/** viewer links of a build: its round on the PR's page, its check.md, its swipe */
export function linksFor(b, viewer) {
  const v = viewerOf(viewer), out = [];
  if (b.report) out.push(['report', `${v}/report/${enc(b.report)}`]);
  if (b.pr) out.push(['build', `${v}/builds/${encodeURIComponent(b.kind || 'viz')}/${encodeURIComponent(b.pr)}#round-${encodeURIComponent(b.round ?? 1)}`]);
  if (typeof b.swipe === 'string' && b.swipe.startsWith('/')) out.push(['swipe', `${v}${b.swipe}`]);
  return out;
}

/** PASS only when there are gates and every one passed */
export const verdictOf = b => (Array.isArray(b.gates) && b.gates.length && b.gates.every(g => g && g.ok) && b.status !== 'failed' ? 'PASS' : 'FAIL');

/** the comment body for a finished build line (qa/builds.json); md: its check.md text; head: the PR's head sha now */
export const WOULD_FAIL_HEADING = '**Report-only, would fail (not gated):**';
export function commentFor(b, { viewer, md, head, now = new Date(), runner = null } = {}) {
  const gates = Array.isArray(b.gates) ? b.gates : [], ok = gates.filter(g => g && g.ok).length;
  const failed = gates.filter(g => !g || !g.ok), verdict = verdictOf(b), wf = wouldFailRows(md);
  // the would-fail count on the first line, so a PASS with rows that would fail is not read as clean (catch-up #11)
  const L = [`**qa-ready: ${verdict}** ${b.id} on \`${b.commit}\`: ${ok}/${gates.length} gates${typeof md === 'string' ? `, ${wf.length} report-only row${wf.length === 1 ? '' : 's'} would fail` : ''}`, ''];
  const notices = flashNotices(md);
  if (notices.length) {
    const label = n => { const v = n.name.match(/^\[([^\]]+)\] /); return v ? ` [${v[1]}]` : ''; };
    L.push(`${NOTICE_LINE} ${notices.map(n => `${n.share}${label(n)}`).join(', ')}. General flash is report-only (#427): `
      + 'the user looks at the scene; it does not join the test set by itself.', '');
  }
  if (head && b.commit && !String(head).startsWith(String(b.commit))) L.push(`This result is for \`${b.commit}\`. The PR's head is now \`${String(head).slice(0, 7)}\`.`, '');
  if (!gates.length) L.push('No gates were recorded. See the report.', '');
  if (failed.length) {
    L.push('**Failed:**');
    for (const g of failed.slice(0, MAX_FAILED)) L.push(`- ${cut(g && g.name, 200)}${g && g.value ? `: ${cut(g.value)}` : ''}`);
    if (failed.length > MAX_FAILED) L.push(`- and ${failed.length - MAX_FAILED} more (see the report)`);
    L.push('');
  }
  // under their own heading for every scene, also when there are none (catch-up #11): the reader sees they were read
  if (typeof md === 'string') {
    L.push(WOULD_FAIL_HEADING);
    if (!wf.length) L.push('- none');
    for (const r of wf.slice(0, MAX_WOULD_FAIL)) L.push(`- ${cut(r.name, 200)}${r.value ? `: ${cut(r.value)}` : ''}`);
    if (wf.length > MAX_WOULD_FAIL) L.push(`- and ${wf.length - MAX_WOULD_FAIL} more (see the report)`);
    L.push('');
  }
  const links = linksFor(b, viewer);
  if (links.length) { L.push('**Box viewer (LAN):**'); for (const [k, u] of links) L.push(`- ${k}: ${u}`); L.push(''); }
  const when = now.toISOString().slice(0, 16).replace('T', ' ');
  // which runner code made this result (#517): the runner's own commit, read when it started
  L.push(`qa/runner on the box at runner \`${runner ? String(runner).slice(0, 7) : 'unknown'}\`, ${when} UTC. Status: ${b.status || '?'}${b.waitingOn ? `, waiting on ${b.waitingOn}` : ''}.`);
  L.push(marker(b.id), '<!-- pi -->', '');
  return L.join('\n');
}

/**
 * Post a build's result on its PR once. existing(pr, since) → [{body, url}]; post(pr, body) → url; head(pr) → sha.
 * Never throws: a failure is logged and the build goes on as before. Returns {how: 'posted'|'found'|'skipped'|'error', url?}.
 */
export async function postResult({ b, viewer, md, existing, post, head, log = () => {}, now = new Date(), runner = null }) {
  if (!b || !b.id || !b.pr || b.kind === 'daily') return { how: 'skipped' };
  try {
    const since = b.started || new Date(now - 7 * 864e5).toISOString();
    const mark = marker(b.id);
    const found = (await existing(b.pr, since)).find(c => typeof c.body === 'string' && c.body.includes(mark));
    if (found) return { how: 'found', url: found.url };
    let h = null;
    try { h = head ? await head(b.pr) : null; } catch (e) { log(`result comment for ${b.id}: head of #${b.pr} not read: ${e.message}`); }
    const url = await post(b.pr, commentFor(b, { viewer, md, head: h, now, runner }));
    return { how: 'posted', url };
  } catch (e) {
    log(`result comment for ${b.id} on #${b.pr} not posted: ${e.message}`);
    return { how: 'error' };
  }
}
