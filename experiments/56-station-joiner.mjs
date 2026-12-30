// 56 · The Night Shift, station: the joiner (docs/PHOTO_FACTORY_SEAMS.md, "5. Station"; the list:
// experiments/56-night-shift-stations.mjs). A box over the photo belt with two eyes and a glue nozzle. As the strips come
// near it they close up in the WRONG order; under it the nozzle glues them, everybody stops for one beat and looks ("!",
// then "?"), it shakes, and the strips slide into the right order: whole again. The seam's entries and the piece's and
// the beat's shape: the slicer's header.
import { LAYOUT, STEP_DX, STRIPS, WRONG, smooth, mix, clamp01 } from './56-night-shift-math.mjs';

export const name = 'joiner', bars = 0.5;

export function createStation(kit, at) {
  const right = Array.from({ length: STRIPS }, (_, i) => i);
  const start = p => ({ ...p, cut: false, fixed: true, place: right.slice(), gap: 0, shake: 0, stop: 0 });
  let eyes = null, nozzle = null, glue = null, bang = null, huh = null;
  if (kit) {
    const { part, mesh, box, ball, toon, basic, hex, group, eye, sign } = kit, x = LAYOUT.x0 + at * STEP_DX, y = LAYOUT.photoY;
    part(x, y + 0.155, 0.02, 0.15, 0.045, 0.05, group);
    part(x, (y + 0.178 + 1) / 2, -0.1, 0.012, 1 - y - 0.178, 0.02, group);
    eyes = [eye(x - 0.03, y + 0.157, 0.06, 0.016), eye(x + 0.03, y + 0.157, 0.06, 0.016)];
    nozzle = kit.child(x, y + 0.118, 0.1);
    mesh(box, toon(hex.steelHi), 0, 0, 0, 0.018, 0.03, 0.012, nozzle);
    glue = mesh(ball, basic(hex.glue), 0, -0.019, 0.004, 0.012, 0.012, 0.01, nozzle);
    bang = sign('!', x - 0.11, y + 0.165); huh = sign('?', x + 0.1, y + 0.165);
  }
  function draw(p, beat) {
    let piece = p, stop = 0, st = -1;
    if (p && p.cut) {
      st = beat.st;
      if (st >= 99) piece = start(p);
      else {
        // closing up in the wrong order over the last three steps before it
        const wrongT = smooth(at - 3, at - 0.6, p.u);
        // under it: beat 0-1 everybody stops, 1-1.5 it shakes, 1.5-2 the strips change places
        const fixT = st >= 0 ? smooth(1.5, 2, st) : 0;
        stop = st >= 0 && st < 1.5 ? 1 - smooth(1.2, 1.5, st) : 0;
        const shake = st >= 1 && st < 1.5 ? Math.sin((st - 1) * Math.PI * 6) * (1 - smooth(1.3, 1.5, st)) : 0;
        piece = fixT >= 1 ? start(p) : { ...p, place: right.map(i => mix(mix(i, WRONG.indexOf(i), wrongT), i, fixT)), gap: p.gap * (1 - wrongT), shake, stop };
      }
    }
    if (nozzle) {
      const gluing = st >= 0 && st < 2 ? Math.sin(Math.PI * clamp01(st / 2)) : 0;
      nozzle.position.y = LAYOUT.photoY + 0.118 - 0.022 * Math.max(gluing, 0.25 * beat.dust);
      glue.visible = gluing > 0.05;
      bang.visible = stop > 0.5; huh.visible = stop > 0.5 && st > 0.5;
      kit.lookAt(eyes, beat.look);
    }
    return { piece, stop };
  }
  return { name, bars, at, start, draw };
}
