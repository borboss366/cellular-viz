// Evidence for a failing flash row (report-only; the user via Orchestrator, 1 Dec). qa/check-shared.mjs keeps the
// frames around the worst moment of a failing general or red flash row (qa/flash-worker.mjs, init.evidence: 1 s before
// to 1 s after the worst frame, the worst 10° window at full analysis resolution and the whole frame at half), and on
// failure writes, per row, into <out>/evidence-flash/ (or evidence-red/):
//   clip.webm, clip-quarter.webm   the 2 s at real speed and at quarter speed, the worst window outlined
//   plot.svg                       the worst window's mean L and 3 single pixels inside it, their flashes marked
//   heat.png                       flashes in the trailing 1 s per pixel at the worst frame (0..4: the gate needs 4)
//   evidence.md                    the numbers: flashes of the window mean (the same 10 % rule), its peak-to-peak
//                                  swing, the pixels, the viewing geometry
// plus controls/ (qa/flash-controls.mjs): a 5 Hz on/off and a drifting grating through the same worker code.
// Pure functions except the clip (Chromium's MediaRecorder) and the file writes. Nothing here feeds a gate row.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const STEP = 0.1, DARK = 0.8;   // the worker's transition rule: a move of >= 0.10 with the darker state < 0.80
const num = x => typeof x === 'number' && Number.isFinite(x);
const r2 = x => +x.toFixed(2), r3 = x => +x.toFixed(3);

/** the worker's per-pixel rule on one series [{t, v}] -> transition times; a flash is every second transition */
export function transitions(series) {
  const out = []; let A = null, B = null, D = 0;
  for (const { t, v: L } of series) {
    if (A === null) { A = L; B = L; continue; }
    if (D === 0) {
      if (L < A) A = L; if (L > B) B = L;
      if (L - A >= STEP && A < DARK) { D = 1; A = L; out.push(t); }
      else if (B - L >= STEP && L < DARK) { D = -1; A = L; out.push(t); }
    } else if (D > 0) { if (L > A) A = L; else if (A - L >= STEP && L < DARK) { D = -1; A = L; out.push(t); } }
    else { if (L < A) A = L; else if (L - A >= STEP && A < DARK) { D = 1; A = L; out.push(t); } }
  }
  return out;
}
export const flashesOf = trs => trs.filter((_, i) => i % 2 === 1);

/** the 10° window's geometry at a fov: analysis px, 1440p px, and centimetres at 1 m from the screen */
export function geometry(fov, ww, wh, AW = 640) {
  const rad = d => d * Math.PI / 180, screen = 2 * Math.tan(rad(fov / 2)) * 100, w = screen * ww / AW, h = w * wh / ww;
  return { fov, ww, wh, w1440: ww * 4, h1440: wh * 4, screenCm: r2(screen), winCm: [+w.toFixed(1), +h.toFixed(1)], exact10Cm: +(2 * Math.tan(rad(5)) * 100).toFixed(1),
    text: `At fov ${fov}° (the screen seen ${fov}° wide), the 10° window is ${ww}×${wh} of ${AW}×${AW * 9 / 16} analysis px (${ww * 4}×${wh * 4} at 1440p), ${(ww / AW * 100).toFixed(0)} % of the screen's width. ` +
      `Seen from 1 m, the screen is ${screen.toFixed(1)} cm wide and the window ${w.toFixed(1)} × ${h.toFixed(1)} cm; an exact 10° at the centre is ${(2 * Math.tan(rad(5)) * 100).toFixed(1)} cm.` };
}

/** a snapshot (decoded) -> the numbers and series for the plot */
export function analyse(s, AW) {
  const [ww, wh] = s.win, area = ww * wh, t0 = s.t;
  const times = s.frames.map(f => r3(f.t - t0));
  const mean = s.frames.map(f => { let a = 0; for (const v of f.w) a += v; return a / area / 255; });
  const ser = vals => vals.map((v, i) => ({ t: times[i], v }));
  const mTr = transitions(ser(mean)), mFl = flashesOf(mTr);
  const last = (arr) => arr.filter(t => t > -1 && t <= 0);
  const span = (vals, pick = () => true) => { const v = vals.filter((_, i) => pick(times[i])); return v.length ? Math.max(...v) - Math.min(...v) : 0; };
  // the heat at the worst frame inside the window: the gate's own share (pixels with >= 4 flashes in the trailing 1 s)
  const heatAt = (x, y) => s.heat[(s.at[1] + y) * AW + s.at[0] + x];
  let full = 0; for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) if (heatAt(x, y) >= 4) full++;
  // three pixels inside the window: the most flashes at the worst frame, then the largest swing, at least 6 px apart
  const cand = [];
  for (let y = 0; y < wh; y += 2) for (let x = 0; x < ww; x += 2) {
    let lo = 255, hi = 0; for (const f of s.frames) { const v = f.w[y * ww + x]; if (v < lo) lo = v; if (v > hi) hi = v; }
    cand.push({ x, y, heat: heatAt(x, y), swing: (hi - lo) / 255 });
  }
  cand.sort((a, b) => b.heat - a.heat || b.swing - a.swing);
  const pix = [];
  for (const c of cand) { if (pix.every(p => Math.hypot(p.x - c.x, p.y - c.y) >= 6)) pix.push(c); if (pix.length === 3) break; }
  for (const p of pix) {
    p.series = s.frames.map(f => f.w[p.y * ww + p.x] / 255);
    p.flashes = flashesOf(transitions(ser(p.series)));
    p.inLast1s = last(p.flashes).length;
    p.at1440 = [(s.at[0] + p.x) * 4, (s.at[1] + p.y) * 4];
  }
  const dur = times.length > 1 ? times[times.length - 1] - times[0] : 0;
  return {
    t: s.t, at1440: [s.at[0] * 4, s.at[1] * 4], frames: times.length, durS: r2(dur), fps: dur > 0 ? +((times.length - 1) / dur).toFixed(1) : null,
    times, mean, pix,
    meanFlashes: mFl, meanFlashCount: mFl.length, meanFlashesLast1s: last(mFl).length,
    meanP2P: r3(span(mean)), meanP2PLast1s: r3(span(mean, t => t > -1 && t <= 0)),
    pixelShare4: r3(full / area),
  };
}

/** the plot: window mean L (black) and the 3 pixels (colours) over the snapshot, flashes marked, the worst frame at 0 */
export function plotSvg(a, title) {
  const W = 960, H = 400, L = 56, R = 16, T = 34, B = 44, cols = ['#d62728', '#1f77b4', '#2ca02c'];
  const t0 = a.times[0] ?? -1, t1 = a.times[a.times.length - 1] ?? 1, X = t => L + (t - t0) / Math.max(1e-6, t1 - t0) * (W - L - R), Y = v => T + (1 - v) * (H - T - B);
  const line = (vals, c, w) => `<polyline fill="none" stroke="${c}" stroke-width="${w}" points="${vals.map((v, i) => `${X(a.times[i]).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>`;
  const marks = (ts, c, y) => ts.map(t => `<path d="M${X(t).toFixed(1)} ${y} l-4 -8 h8 z" fill="${c}"/>`).join('');
  const esc = s => String(s).replace(/[<>&]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch]);
  const g = [];
  for (const v of [0, 0.2, 0.4, 0.6, 0.8, 1]) g.push(`<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#ddd"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11">${v.toFixed(1)}</text>`);
  for (let t = Math.ceil(t0 * 4) / 4; t <= t1 + 1e-9; t += 0.25) g.push(`<line x1="${X(t)}" x2="${X(t)}" y1="${T}" y2="${H - B}" stroke="#eee"/><text x="${X(t)}" y="${H - B + 16}" text-anchor="middle" font-size="11">${t.toFixed(2)}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>` +
    `<text x="${L}" y="20" font-size="13">${esc(title)}</text>${g.join('')}` +
    `<line x1="${X(0)}" x2="${X(0)}" y1="${T}" y2="${H - B}" stroke="#000" stroke-dasharray="4 3"/>` +
    a.pix.map((p, i) => line(p.series, cols[i], 1.2) + marks(p.flashes, cols[i], H - B - 2)).join('') +
    line(a.mean, '#000', 2.5) + marks(a.meanFlashes, '#000', T + 10) +
    `<text x="${(W + L) / 2}" y="${H - 8}" text-anchor="middle" font-size="12">s from the worst frame (dashed) · black: window mean L, ▼ top: its flashes · colours: single pixels, ▼ bottom: their flashes</text>` +
    `<text x="14" y="${(H) / 2}" font-size="12" transform="rotate(-90 14 ${H / 2})">L (linear)</text></svg>\n`;
}

// a minimal PNG writer (RGB 8-bit), with its own CRC-32
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = buf => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
export function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1); }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
export const HEAT_COLOURS = [[0, 0, 0], [40, 60, 160], [0, 150, 150], [230, 200, 0], [230, 30, 30]];
/** flashes per pixel in the trailing 1 s at the worst frame (0..4), the window outlined in white */
export function heatPng(heat, AW, AH, at, win) {
  const rgb = new Uint8Array(AW * AH * 3);
  for (let i = 0; i < AW * AH; i++) { const c = HEAT_COLOURS[Math.min(4, heat[i])]; rgb[i * 3] = c[0]; rgb[i * 3 + 1] = c[1]; rgb[i * 3 + 2] = c[2]; }
  const [x0, y0] = at, [ww, wh] = win, set = (x, y) => { if (x >= 0 && y >= 0 && x < AW && y < AH) { const k = (y * AW + x) * 3; rgb[k] = rgb[k + 1] = rgb[k + 2] = 255; } };
  for (let x = x0; x < x0 + ww; x++) { set(x, y0); set(x, y0 + wh - 1); }
  for (let y = y0; y < y0 + wh; y++) { set(x0, y); set(x0 + ww - 1, y); }
  return png(AW, AH, rgb);
}

/** base64 strings from the page -> typed arrays */
export function decode(raw) {
  if (!raw) return null;
  const u8 = b => new Uint8Array(Buffer.from(b, 'base64'));
  const one = s => s && { ...s, heat: u8(s.heat), frames: s.frames.map(f => ({ t: f.t, w: u8(f.w), h: u8(f.h) })) };
  return { AW: raw.AW, AH: raw.AH, flash: one(raw.flash), red: one(raw.red) };
}

/** the clip through Chromium's MediaRecorder (no ffmpeg on the box): the half-res frames in display gamma, the window
 *  outlined, at real speed (slow 1) or slowed down; -> Buffer (webm) */
export async function renderClip(browser, s, AW, AH, { slow = 1, label = '' } = {}) {
  const page = await browser.newPage({ viewport: { width: AW + 20, height: AH + 20 } });
  try {
    await page.setContent(`<canvas id="c" width="${AW}" height="${AH}"></canvas>`);
    const data = { frames: s.frames.map(f => ({ t: f.t, h: Buffer.from(f.h).toString('base64') })), hw: s.half[0], hh: s.half[1], AW, AH, box: [s.at[0], s.at[1], s.win[0], s.win[1]], t0: s.t, slow, label };
    const b64 = await page.evaluate(async d => {
      const c = document.getElementById('c'), g = c.getContext('2d'), tmp = new OffscreenCanvas(d.hw, d.hh), tg = tmp.getContext('2d'), img = tg.createImageData(d.hw, d.hh);
      const lut = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) { const L = i / 255; lut[i] = Math.round(255 * (L <= 0.0031308 ? 12.92 * L : 1.055 * L ** (1 / 2.4) - 0.055)); }
      const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'], type = types.find(t => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(c.captureStream(60), { mimeType: type, videoBitsPerSecond: 6e6 }), chunks = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      const stopped = new Promise(r => { rec.onstop = r; });
      g.imageSmoothingEnabled = false; g.fillStyle = '#000'; g.fillRect(0, 0, d.AW, d.AH);
      rec.start(250);
      const start = performance.now(), f0 = d.frames[0].t;
      for (const f of d.frames) {
        const due = start + (f.t - f0) * 1000 * d.slow;
        while (performance.now() < due) await new Promise(r => requestAnimationFrame(r));
        const bin = atob(f.h);
        for (let i = 0; i < bin.length; i++) { const v = lut[bin.charCodeAt(i)], k = i * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255; }
        tg.putImageData(img, 0, 0); g.drawImage(tmp, 0, 0, d.AW, d.AH);
        g.strokeStyle = '#ff2020'; g.lineWidth = 2; g.strokeRect(d.box[0] + 1, d.box[1] + 1, d.box[2] - 2, d.box[3] - 2);
        g.fillStyle = '#000'; g.fillRect(0, 0, 260, 20); g.fillStyle = '#fff'; g.font = '13px sans-serif';
        g.fillText(`${d.label} t ${(f.t - d.t0).toFixed(2)} s${d.slow !== 1 ? ` (1/${d.slow} speed)` : ''}`, 6, 14);
      }
      await new Promise(r => setTimeout(r, 300)); rec.stop(); await stopped;
      const buf = new Uint8Array(await new Blob(chunks, { type }).arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, data);
    return Buffer.from(b64, 'base64');
  } finally { await page.close().catch(() => {}); }
}

/** the markdown for one snapshot (numbers only, no names) */
export function evidenceMd(key, a, geo, files, controls) {
  const name = key === 'red' ? 'red flash' : 'general flash';
  const L = [`# Flash evidence: ${name} (report-only)`, '',
    `Worst frame at t ${a.t} s, window corner ${a.at1440.join(',')} (1440p px). ${a.frames} frames over ${a.durS} s (${a.fps ?? '-'} fps), 1 s before to 1 s after it.`, '',
    `**Viewing geometry.** ${geo.text}`, '',
    '| number | value |', '|---|---|',
    `| pixels with >= 4 flashes in the trailing 1 s, at the worst frame (the gate's share) | ${(100 * a.pixelShare4).toFixed(1)} % of the window |`,
    `| flashes of the window mean (the same 10 % rule), whole clip | ${a.meanFlashCount} |`,
    `| flashes of the window mean in the trailing 1 s | ${a.meanFlashesLast1s} (4 or more: the window as a whole flashes) |`,
    `| peak-to-peak swing of the window mean, whole clip | ${a.meanP2P} |`,
    `| peak-to-peak swing of the window mean, trailing 1 s | ${a.meanP2PLast1s} |`,
    ...a.pix.map((p, i) => `| pixel ${i + 1} at ${p.at1440.join(',')} (1440p): flashes in the trailing 1 s / whole clip | ${p.inLast1s} / ${p.flashes.length} |`),
    '', 'Files: ' + files.map(f => `[${f}](${f})`).join(' · '), ''];
  if (controls && controls.length) {
    L.push('## Controls (the same worker code, synthetic frames)', '', '| control | expected | general flash failing frames | worst share | flashes of the window mean, trailing 1 s | mean swing |', '|---|---|---|---|---|---|');
    for (const c of controls) L.push(`| ${c.name} | ${c.expect} | ${c.fail} | ${(100 * c.worst).toFixed(1)} % | ${c.a ? c.a.meanFlashesLast1s : '-'} | ${c.a ? c.a.meanP2PLast1s : '-'} |`);
    L.push('', 'Plots and heat maps of the controls are in [../controls/](../controls/).', '');
  }
  return L.join('\n');
}

/** everything for a failing run: controls (qa/flash-controls.mjs, passed in) once, then per failing row its folder;
 *  -> { rows: { flash?, red? }: { dir, a, files, notes }, controls } */
export async function writeEvidence({ browser, raw, out, fov, controls = null, log = () => {} }) {
  const ev = decode(raw);
  if (!ev) return null;
  let ctl = null;
  if (controls) {
    ctl = []; const cdir = path.join(out, 'controls'); fs.mkdirSync(cdir, { recursive: true });
    for (const [kind, meta] of Object.entries(controls.CONTROLS)) {
      try {
        const { R, evidence } = controls.runControl(kind, { AW: ev.AW, AH: ev.AH, fov });
        const s = evidence && evidence.flash, a = s ? analyse(s, ev.AW) : null;
        if (a) {
          fs.writeFileSync(path.join(cdir, `${kind}-plot.svg`), plotSvg(a, `control: ${meta.name}`));
          fs.writeFileSync(path.join(cdir, `${kind}-heat.png`), heatPng(s.heat, ev.AW, ev.AH, s.at, s.win));
        }
        ctl.push({ kind, name: meta.name, expect: meta.expect, fail: R.flashFail, worst: R.worst.flash.v, a });
      } catch (e) { log(`control ${kind}: ${e.message}`); }
    }
  }
  const rows = {};
  for (const key of ['flash', 'red']) {
    const s = ev[key];
    if (!s || !s.frames.length) continue;
    const dir = path.join(out, `evidence-${key}`); fs.mkdirSync(dir, { recursive: true });
    const a = analyse(s, ev.AW), geo = geometry(fov, s.win[0], s.win[1], ev.AW), files = [], notes = [];
    for (const [slow, name] of [[1, 'clip.webm'], [4, 'clip-quarter.webm']]) {
      try { fs.writeFileSync(path.join(dir, name), await renderClip(browser, s, ev.AW, ev.AH, { slow, label: key })); files.push(name); }
      catch (e) { notes.push(`${name} not made: ${String(e && e.message || e).split('\n')[0].slice(0, 160)}`); }
    }
    fs.writeFileSync(path.join(dir, 'plot.svg'), plotSvg(a, `${key === 'red' ? 'red' : 'general'} flash: worst 10° window at ${a.at1440.join(',')} (1440p), t ${a.t} s`)); files.push('plot.svg');
    fs.writeFileSync(path.join(dir, 'heat.png'), heatPng(s.heat, ev.AW, ev.AH, s.at, s.win)); files.push('heat.png');
    fs.writeFileSync(path.join(dir, 'evidence.md'), evidenceMd(key, a, geo, files, ctl) + (notes.length ? `\n${notes.map(n => `- ${n}`).join('\n')}\n` : ''));
    rows[key] = { dir: `evidence-${key}`, a, files: [...files, 'evidence.md'], notes, geo };
  }
  return { rows, controls: ctl };
}

/** the report-only check.md row's detail for one evidence folder */
export const evidenceDetail = (r, ctl) => `${r.dir}/: ${r.files.join(', ')}${r.notes.length ? ` (${r.notes.join('; ')})` : ''} · window mean: ${r.a.meanFlashesLast1s} flashes in the trailing 1 s (10 % rule), swing ${r.a.meanP2PLast1s} · pixels >= 4 flashes: ${(100 * r.a.pixelShare4).toFixed(1)} %` +
  (ctl ? ` · controls: ${ctl.map(c => `${c.kind} ${c.fail ? 'fails' : 'passes'} (mean ${c.a ? c.a.meanFlashesLast1s : '-'} flashes/1 s)`).join(', ')}` : '') + ` · ${r.geo.text}`;
