// The pin line on the conductor and the monitor (docs/CELLULAR_VIZ_BRIEF_SETS.md, "A pinned set"; the user's ruling 3,
// 14 Dec): what this server serves, read over the server from its /api/pin (qa/conduct-serve.mjs), never baked into
// the pages. "party-dec, pinned 14 Dec, a1b2c3d"; a working copy or the box: "not pinned, a1b2c3d" / "not pinned, box".
// Sets by name (stage 3): a set in use other than the show set is named after it: "..., set home".
// Served by anything without /api/pin (the QA viewer, a static server): no line.
//
//   PinLine.text(info) -> the words, or '' for an answer that is not a pin answer
//   PinLine.show(el, fetchFn = fetch) -> Promise: el.textContent = the words; hidden when there are none
//   PinLine.watch(el, ms = 5000) -> the timer: show now and every ms (the set in use changes with "use it now")
(function (root) {
  'use strict';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const short = c => (typeof c === 'string' && /^[0-9a-f]{7,40}$/.test(c) ? c.slice(0, 7) : null);
  const setOf = info => (typeof info.setInUse === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(info.setInUse) && info.setInUse !== 'show' ? `, set ${info.setInUse}` : '');
  function text(info) {
    if (!info || typeof info !== 'object') return '';
    if (info.pinned === true) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(info.date || ''), day = m ? `${+m[3]} ${MONTHS[+m[2] - 1]}` : '?';
      return `${String(info.name)}, pinned ${day}, ${short(info.commit) || '?'}${setOf(info)}`;
    }
    if (info.pinned === false) return `not pinned, ${short(info.commit) || (typeof info.label === 'string' && info.label ? info.label : '?')}${setOf(info)}`;
    return '';
  }
  async function show(el, fetchFn) {
    const f = fetchFn || (root.fetch && root.fetch.bind(root));
    let t = '';
    try { const r = await f('/api/pin', { cache: 'no-store' }); if (r.ok) t = text(await r.json()); } catch (e) { t = ''; }
    if (el) { el.textContent = t; el.hidden = !t; el.title = t ? 'what this server serves (/api/pin): a pin of tools/pin-set.sh, or a working copy' : ''; }
    return t;
  }
  function watch(el, ms) {
    show(el);
    return root.setInterval ? root.setInterval(() => show(el), ms || WATCH_MS) : null;
  }
  const WATCH_MS = 5000;
  const api = { text, show, watch, WATCH_MS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PinLine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
