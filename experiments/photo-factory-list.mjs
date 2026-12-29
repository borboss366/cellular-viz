// The Photo Factory's list seam (docs/PHOTO_FACTORY_SEAMS.md, "The list"): the one shape every source of pictures
// gives a factory scene, and its check. A file on disk, the folder, the inbox and a test all give
//   { v: 1, items: [{ id, kind: 'photo' | 'video', src, text, w, h }] }
// and the scene knows nothing else about where a picture came from. Plain module: node's tests and the scenes import it.
//
// What crosses in from outside is checked here, once, before a scene uses it: a list that is not this shape is refused
// whole (ListError); a bad item is skipped and counted, the rest still play (one bad upload never stops the factory).

export const LIST_VERSION = 1;
/** the kinds an item can be */
export const KIND = /** @type {const} */ ({ photo: 'photo', video: 'video' });
export const KINDS = Object.values(KIND);
export const MAX_TEXT = 80, MAX_ITEMS = 500, MAX_SIDE = 16384;
export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export class ListError extends Error {
  constructor(message, context = {}) { super(message); this.name = 'ListError'; this.context = context; }
}

/** the guest's line as it is drawn: control characters and line breaks removed, spaces folded, at most 80 letters
 *  (counted as characters a person sees, so a cut never splits an emoji's halves). It is only ever drawn as text into a
 *  picture, never put into a page as HTML, so markup stays as its letters. */
export function cleanText(s) {
  if (typeof s !== 'string') return '';
  // C0, DEL, C1, and the bidirectional overrides (a line that reverses the text after it on the wall)
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(t).slice(0, MAX_TEXT).join('').trim();
}

/** a picture address the scene may load: a file beside the list, a path on the list's own server, or http(s). Never
 *  another scheme (javascript:, data:, file:), a '..' step, a backslash, or a protocol-relative '//host'. */
export function srcProblem(src) {
  if (typeof src !== 'string' || !src || src.length > 2048) return 'src: not a non-empty string under 2048 characters';
  if (/[\\\s\u0000-\u001f]/.test(src)) return 'src: a backslash, a space or a control character';
  if (src.startsWith('//')) return 'src: protocol-relative';
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(src);
  if (scheme && !/^https?$/i.test(scheme[1])) return `src: scheme ${scheme[1]}: is not http or https`;
  const pathPart = src.replace(/^https?:\/\/[^/]*/i, '').split(/[?#]/)[0];
  if (pathPart.split('/').some(p => p === '..' || p === '.' || /^%2e%2e$/i.test(p) || /^\.%2e$|^%2e\.$/i.test(p))) return "src: a '.' or '..' step";
  return null;
}

/** one item -> its problem, or null */
export function itemProblem(it) {
  if (!it || typeof it !== 'object' || Array.isArray(it)) return 'not an object';
  if (typeof it.id !== 'string' || !ID_RE.test(it.id)) return 'id: letters, digits, _ and -, at most 64';
  if (!KINDS.includes(it.kind)) return `kind: one of ${KINDS.join(', ')}`;
  const s = srcProblem(it.src); if (s) return s;
  for (const k of ['w', 'h']) if (!Number.isInteger(it[k]) || it[k] < 1 || it[k] > MAX_SIDE) return `${k}: a whole number of pixels, 1 to ${MAX_SIDE}`;
  if (it.text !== undefined && typeof it.text !== 'string') return 'text: not a string';
  return null;
}

/** a parsed list -> { items, skipped: [{ index, id, why }] }. Throws ListError when it is not a list of this version.
 *  Items come back clean: only the six fields, the text cleaned, in the list's order; a repeated id is skipped. */
export function checkList(list) {
  if (!list || typeof list !== 'object' || Array.isArray(list)) throw new ListError('the list is not an object');
  if (list.v !== LIST_VERSION) throw new ListError(`the list's version is ${JSON.stringify(list.v)}, not ${LIST_VERSION}`, { v: list.v });
  if (!Array.isArray(list.items)) throw new ListError('the list has no items array');
  const items = [], skipped = [], seen = new Set();
  list.items.forEach((it, index) => {
    const id = it && typeof it.id === 'string' ? it.id : null;
    if (index >= MAX_ITEMS) return skipped.push({ index, id, why: `past the first ${MAX_ITEMS}` });
    const why = itemProblem(it) || (seen.has(it.id) ? 'id: repeated' : null);
    if (why) return skipped.push({ index, id, why });
    seen.add(it.id);
    items.push({ id: it.id, kind: it.kind, src: it.src, text: cleanText(it.text), w: it.w, h: it.h });
  });
  return { items, skipped };
}

/** fetch a list and check it; each item's src is made absolute against the list's own address, so the scene loads
 *  pictures from wherever the list came from. A failed fetch or a list that is not JSON is a ListError. */
export async function loadList(url, fetchFn = globalThis.fetch) {
  let res;
  try { res = await fetchFn(url, { cache: 'no-store' }); } catch (e) { throw new ListError(`the list did not load: ${e.message}`, { url }); }
  if (!res.ok) throw new ListError(`the list answered ${res.status}`, { url, status: res.status });
  let json;
  try { json = await res.json(); } catch { throw new ListError('the list is not JSON', { url }); }
  const { items, skipped } = checkList(json);
  return { items: items.map(it => ({ ...it, src: new URL(it.src, url).href })), skipped };
}
