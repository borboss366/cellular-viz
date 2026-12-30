// The set launcher's logic (the apartment MVP, Task 2): set.json -> one URL and one window per scene. set.html uses
// it in the browser (window.SetLib); node's tests require it.
//   set.json: { version: 1, defaults: { clock, audio, in, capture, ... }, window: { width, height, bar? },
//               scenes: [{ name, page: 'NN-name.html', query?: { key: value | null } }] }
//   validate(set, opts)      -> [] or the problems, in words; opts.allowEmpty: an empty scenes list is fine (test-set.json,
//                            the test set's file before its first scene, qa/runner/test-set.mjs)
//   buildUrl(set, scene, over) -> 'NN-name.html?clock=shared&audio=line&in=BlackHole&capture=1' (relative to set.html);
//                            over (optional) wins over the defaults and the scene's own query, e.g. { in: 'USB Audio' }
//                            from set.html's input field (Saturday brief task 2: one input label for every scene)
//   mapOption(map)           -> the entry's map as the page's one ?map= option (host/map.js reads it): control.name pairs
//                            joined by _, '-' for null: { knob2: 'dive', knob4: null } -> 'knob2.dive_knob4.-'. One option,
//                            so "the map wins over an old *Knob option" is decided in one place on the page; only
//                            unreserved characters, so it reads plainly in the address bar and the box's logs.
//                            buildUrl adds it to every entry on the scene host (scene.html), empty when the entry has
//                            no map (the scene's own layout); other pages, and a hosted entry that still names its
//                            own *Knob params and no map (the test set's), keep their *Knob params
//   MOVED                    pages that moved onto the scene host: { 'old-page.html': 'NN-name' }. buildUrl opens an entry
//                            that still names one (an old set file, an old copy of set.json) as scene.html?s=NN-name with
//                            its query as it is: the scene reads its old options itself (13-flow-lab.mjs OLD_OPTIONS)
//   queryIn(search)          -> the ?in= value of a location.search ('' when there is none)
//   windowFeatures(set, i, n, screen) -> the window.open features: a popup whose CONTENT is window.width x height
//                            (Chrome's width/height set the content, not the outer window). With n (the scene count)
//                            and screen ({ availLeft, availTop, availWidth, availHeight }, e.g. window.screen), window i
//                            goes on an even diagonal of the available area: outer size = width x (height + bar), bar
//                            default 63 (Chrome's title + address bar, pt), left = availLeft + i * (availWidth -
//                            outerW) / (n - 1), top the same; n = 1: availLeft/availTop; never left/above the area.
//                            On the show Mac (1728x1079 from y 38, 960x540 + 63, 3 scenes): {0,38} {384,276} {768,514}
//                            (mac session 18 Nov). Without n and screen: the old 40 px cascade from 0,0.
//   windowName(i)            -> a fixed name per slot, so opening a scene again reuses its window
//   SLOTS, slotUrl(slot, inLabel), slotWindowName(slot) -> the two slot windows (slot.html, 19 Nov): 'A' starts on
//                            scene 1, 'B' on scene 2; 'slot.html?slot=A' (+ '&in=<label>' from set.html's field)
(function (root) {
  const PAGE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.html$/;   // a page next to set.html: no folders, no other sites
  const KEY = /^[A-Za-z][A-Za-z0-9_-]*$/;
  const scalar = v => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
  // controls, stages 1-4 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md): a map names knob1-12, fader2-4, button1-4 and the pad
  // (stage 4, #653: "pad": one of the scene's gestures; the scene host checks the name when the page loads)
  const HOST_PAGE = 'scene.html', MAP_CONTROL = /^(?:knob(?:[1-9]|1[0-2])|fader[2-4]|button[1-4]|pad)$/, MAP_NAME = /^[a-z][a-zA-Z0-9]*$/;
  // a hosted entry gets ?map=, but one that still names its own *Knob params (the test set's scenes, which declare no
  // CONTROLS yet) is opened as before
  const mapped = sc => sc.page === HOST_PAGE && (sc.map !== undefined || !Object.keys(sc.query || {}).some(k => k !== 'beatKnob' && /Knob$/.test(k)));
  // pages that moved onto the scene host (see the header); the old page file is gone
  const MOVED = { '13-flow-lab.html': '13-flow-lab' };
  const moved = sc => (sc && Object.prototype.hasOwnProperty.call(MOVED, sc.page) ? Object.assign({}, sc, { page: HOST_PAGE, query: Object.assign({ s: MOVED[sc.page] }, sc.query || {}) }) : sc);
  const mapOption = map => Object.entries(map || {}).map(([k, v]) => `${k}.${v === null ? '-' : v}`).join('_');

  function validate(set, opts) {
    const allowEmpty = !!(opts && opts.allowEmpty);
    const errs = [];
    if (!set || typeof set !== 'object') return ['set.json is not an object'];
    if (set.version !== 1) errs.push(`version must be 1 (is ${JSON.stringify(set.version)})`);
    const checkQuery = (q, where) => {
      if (q === undefined) return;
      if (!q || typeof q !== 'object' || Array.isArray(q)) { errs.push(`${where}: must be an object`); return; }
      for (const [k, v] of Object.entries(q)) {
        if (!KEY.test(k)) errs.push(`${where}: bad key "${k}"`);
        if (v !== null && !scalar(v)) errs.push(`${where}.${k}: must be a string, number, true/false or null`);
      }
    };
    checkQuery(set.defaults, 'defaults');
    if (set.window !== undefined) {
      const w = set.window || {};
      for (const k of ['width', 'height']) if (w[k] !== undefined && !(Number.isInteger(w[k]) && w[k] >= 320 && w[k] <= 7680)) errs.push(`window.${k}: a whole number from 320 to 7680`);
      if (w.bar !== undefined && !(Number.isInteger(w.bar) && w.bar >= 0 && w.bar <= 200)) errs.push('window.bar: a whole number from 0 to 200');
    }
    if (!Array.isArray(set.scenes) || (!set.scenes.length && !allowEmpty)) errs.push('scenes: a list with at least one scene');
    else set.scenes.forEach((s, i) => {
      if (!s || typeof s !== 'object') { errs.push(`scenes[${i}]: must be an object`); return; }
      if (typeof s.page !== 'string' || !PAGE.test(s.page)) errs.push(`scenes[${i}].page: a page in this folder, like scene.html (is ${JSON.stringify(s.page)})`);
      if (s.name !== undefined && typeof s.name !== 'string') errs.push(`scenes[${i}].name: must be text`);
      checkQuery(s.query, `scenes[${i}].query`);
      if (s.map !== undefined) {
        const at = `scenes[${i}].map`;
        if (s.page !== HOST_PAGE) errs.push(`${at}: only a scene on the scene host (${HOST_PAGE}) has a map; this page reads *Knob params`);
        else if (!s.map || typeof s.map !== 'object' || Array.isArray(s.map)) errs.push(`${at}: must be an object like { "knob2": "speed" }`);
        else for (const [k, v] of Object.entries(s.map)) {
          if (!MAP_CONTROL.test(k)) errs.push(`${at}.${k}: a map names knob1-knob12, fader2-fader4, button1-button4 and pad (fader1 is the slot's level)`);
          if (v !== null && !(typeof v === 'string' && MAP_NAME.test(v))) errs.push(`${at}.${k}: a control's name like "speed", or null for nothing`);
        }
      }
    });
    return errs;
  }

  function buildUrl(set, scene, over) {
    scene = moved(scene);
    if (!scene || typeof scene.page !== 'string' || !PAGE.test(scene.page)) throw new Error(`not a page in this folder: ${scene && scene.page}`);
    const q = Object.assign({}, (set && set.defaults) || {}, scene.query || {}, mapped(scene) ? { map: mapOption(scene.map) } : {}, over || {});
    const parts = [];
    for (const [k, v] of Object.entries(q)) {
      if (v === null || v === undefined || !KEY.test(k)) continue;
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
    return parts.length ? `${scene.page}?${parts.join('&')}` : scene.page;
  }

  function windowFeatures(set, i, n, screen) {
    const win = (set && set.window) || {};
    const w = win.width || 1920, h = win.height || 1080, bar = Number.isFinite(win.bar) ? win.bar : 63;
    i = i || 0;
    if (!(n >= 1) || !screen || typeof screen !== 'object') {
      const off = 40 * i;
      return `popup=yes,width=${w},height=${h},left=${off},top=${off}`;
    }
    const num = (v, d) => (Number.isFinite(v) ? v : d);
    const x0 = num(screen.availLeft, 0), y0 = num(screen.availTop, 0);
    const aw = num(screen.availWidth, w), ah = num(screen.availHeight, h + bar);
    const stepX = n > 1 ? Math.max(0, aw - w) / (n - 1) : 0, stepY = n > 1 ? Math.max(0, ah - (h + bar)) / (n - 1) : 0;
    const left = Math.round(x0 + i * stepX), top = Math.round(y0 + i * stepY);
    return `popup=yes,width=${w},height=${h},left=${left},top=${top}`;
  }
  const windowName = i => `cellular-viz-set-${i}`;
  const SLOTS = ['A', 'B'];
  const slotUrl = (slot, inLabel) => `slot.html?slot=${slot}` + (inLabel ? `&in=${encodeURIComponent(String(inLabel))}` : '');
  const slotWindowName = slot => `cellular-viz-slot-${slot}`;
  function queryIn(search) {
    const m = /[?&]in=([^&#]*)/.exec(String(search || ''));
    if (!m) return '';
    try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).trim(); } catch (e) { return ''; }
  }

  const api = { validate, buildUrl, mapOption, MOVED, moved, windowFeatures, windowName, queryIn, PAGE, SLOTS, slotUrl, slotWindowName };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SetLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
