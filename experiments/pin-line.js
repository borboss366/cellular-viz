// The pin line on the conductor and the monitor (docs/CELLULAR_VIZ_BRIEF_SETS.md, "A pinned set"; the user's ruling 3,
// 14 Dec): what this server serves, read over the server from its /api/pin (qa/conduct-serve.mjs), never baked into
// the pages. "party-dec, pinned 14 Dec, a1b2c3d"; a working copy or the box: "not pinned, a1b2c3d" / "not pinned, box".
// Served by anything without /api/pin (the QA viewer, a static server): no line.
//
//   PinLine.text(info) -> the words, or '' for an answer that is not a pin answer
//   PinLine.show(el, fetchFn = fetch) -> Promise: el.textContent = the words; hidden when there are none
(function (root) {
  'use strict';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const short = c => (typeof c === 'string' && /^[0-9a-f]{7,40}$/.test(c) ? c.slice(0, 7) : null);
  function text(info) {
    if (!info || typeof info !== 'object') return '';
    if (info.pinned === true) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(info.date || ''), day = m ? `${+m[3]} ${MONTHS[+m[2] - 1]}` : '?';
      return `${String(info.name)}, pinned ${day}, ${short(info.commit) || '?'}`;
    }
    if (info.pinned === false) return `not pinned, ${short(info.commit) || (typeof info.label === 'string' && info.label ? info.label : '?')}`;
    return '';
  }
  async function show(el, fetchFn) {
    const f = fetchFn || (root.fetch && root.fetch.bind(root));
    let t = '';
    try { const r = await f('/api/pin', { cache: 'no-store' }); if (r.ok) t = text(await r.json()); } catch (e) { t = ''; }
    if (el) { el.textContent = t; el.hidden = !t; el.title = t ? 'what this server serves (/api/pin): a pin of tools/pin-set.sh, or a working copy' : ''; }
    return t;
  }
  const api = { text, show };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PinLine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
