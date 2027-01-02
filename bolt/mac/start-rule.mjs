// When a video may start: N people in view together for 3 s, each at 1.8 m or further. Reads the joints file the camera window is writing.
import fs from 'node:fs';
export const HOLD = 3, NEAR = 1800, FAR = 6000, SHARE = 0.85;   // s, mm, mm; the share of pictures that must have them: a joint set can drop out for a moment
/** rows: [t, how many people stand far enough], oldest first. */
export function ready(rows, n, hold = HOLD, share = SHARE) {
  const end = rows.at(-1)?.[0], use = rows.filter(r => r[0] > end - hold);
  return rows.length > 1 && rows[0][0] <= end - hold + 0.1 && use.length >= hold * 10 && use.filter(r => r[1] >= n).length >= share * use.length;
}
export const standing = p => p.filter(a => a[0] > 0 && a[1] >= NEAR && a[1] <= FAR).length;
/** Follows the file named in the viewer's log; poll() gives the rows of the last seconds. */
export function follow(viewerLog, since = Date.now()) {
  let file = null, at = 0, rest = '', rows = [];
  return function poll() {
    try {
      if (!file) { if (fs.statSync(viewerLog).mtimeMs < since - 1000) return rows; file = fs.readFileSync(viewerLog, 'utf8').match(/^joints: (.*)$/m)?.[1] || null; if (!file) return rows; }
      const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, b = Buffer.alloc(size - at); fs.readSync(fd, b, 0, b.length, at); fs.closeSync(fd); at = size;
      const lines = (rest + b.toString('utf8')).split('\n'); rest = lines.pop();
      for (const l of lines) { try { const d = JSON.parse(l); if (Array.isArray(d.p)) rows.push([d.t, standing(d.p)]); } catch {} }
      const last = rows.at(-1)?.[0]; rows = rows.filter(r => r[0] > last - 10);
      return last && Date.now() / 1000 - last > 1.5 ? [] : rows;   // the camera has stopped
    } catch { return rows; }
  };
}
