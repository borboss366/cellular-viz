#!/usr/bin/env node
// tools/blender/47-tiger/leaf_texels.mjs: how many of the sheet's pixels each leaf gets (stage 4, #656: the variants
// put three times the islands in the fronts' quarter). For each node of a leaves.glb: the sheet's pixels along the
// leaf's length (its UV area over its own area, as a length: sqrt, times the leaf's length 1), the colour sheet's and
// the beads' map's. Against it, the most a leaf is long on the screen: the front layer's longest leaf at 960x540.
//   node tools/blender/47-tiger/leaf_texels.mjs [<leaves.glb>]   (default experiments/assets/47/leaves.glb)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, accessorValues } from './quantize.mjs';
import { layoutOf, halfH } from '../../../experiments/47-tiger-leaves-math.mjs';
import { leafNode } from '../../../experiments/47-tiger-leaves-glb.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** → { node: { px: sheet pixels along the leaf (2048 sheet), tris } } for a leaves.glb's bytes */
export function texels(buf, sheetPx = 2048) {
  const { json: G, bin } = readGlb(buf), out = {};
  for (const n of G.nodes) {
    if (n.mesh === undefined || !/^leaf_/.test(n.name || '')) continue;
    let uvA = 0, A = 0;
    for (const p of G.meshes[n.mesh].primitives) {
      const P = accessorValues(G, bin, p.attributes.POSITION).data, U = accessorValues(G, bin, p.attributes.TEXCOORD_0).data, I = accessorValues(G, bin, p.indices).data;
      for (let t = 0; t < I.length; t += 3) {
        const [a, b, c] = [I[t], I[t + 1], I[t + 2]];
        const e1 = [0, 1, 2].map(k => P[3 * b + k] - P[3 * a + k]), e2 = [0, 1, 2].map(k => P[3 * c + k] - P[3 * a + k]);
        const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        A += Math.hypot(...cr) / 2;
        uvA += Math.abs((U[2 * b] - U[2 * a]) * (U[2 * c + 1] - U[2 * a + 1]) - (U[2 * c] - U[2 * a]) * (U[2 * b + 1] - U[2 * a + 1])) / 2;
      }
    }
    out[n.name] = { px: Math.sqrt(uvA / A) * sheetPx };
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || path.join(REPO, 'experiments/assets/47/leaves.glb');
  const T = texels(fs.readFileSync(file));
  // the front layer's longest leaf on the screen: its length over the frame's height at its depth, times 540
  const front = layoutOf(1).filter(l => l.layer <= 1), longest = Math.max(...front.map(l => (l.len / (2 * halfH(l.z))) * 540));
  const rows = Object.entries(T).filter(([n]) => !n.includes('_light')).sort();
  for (const [n, t] of rows) console.log(`${n}: ${t.px.toFixed(0)} sheet px along the leaf (the beads' map: ${(t.px / 2).toFixed(0)})`);
  const min = Math.min(...rows.map(([, t]) => t.px));
  console.log(`the front leaves: ${min.toFixed(0)} sheet px at the least; the longest front leaf ${longest.toFixed(0)} px of the frame's 540 rows (1080p at render scale 0.5); ${path.relative(REPO, file)}`);
  // each leaf of the front two layers on its own node (the scene's pick: leafNode), its sheet pixels over its pixels
  // in the frame as drawn: 1080p at render scale 0.5 is 540 rows (review 1 of #691: this halved them once more).
  // Under 1, the sheet is stretched on it
  const variants = 1 + Math.max(0, ...Object.keys(T).map(n => +(n.match(/_v(\d)$/) || [0, 0])[1])), has = n => !!T[n];
  const ratios = front.map(l => ({ l, n: leafNode(l, has, variants), screen: (l.len / (2 * halfH(l.z))) * 540 })).map(r => ({ ...r, k: T[r.n].px / r.screen }));
  const under = ratios.filter(r => r.k < 1).sort((a, b) => a.k - b.k);
  console.log(`the front two layers: ${front.length} leaves; ${under.length} get fewer sheet pixels than they cover in the frame as drawn (540 rows)` +
    (under.length ? ` (the least ${under[0].k.toFixed(2)}: ${under[0].n}, ${under[0].screen.toFixed(0)} px on the screen, ${T[under[0].n].px.toFixed(0)} sheet px)` : ''));
}
