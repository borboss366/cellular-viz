// 56 · The Night Shift, station: the slicer (docs/PHOTO_FACTORY_SEAMS.md, "5. Station"; the list of stations in order is
// experiments/56-night-shift-stations.mjs). A frame over the photo belt with a guillotine blade: it comes down on the beat
// after the print stopped under it (the belt steps on beats 1 and 3, so the blade falls on 2 or 4): a comb of four knives,
// one on each line between two strips, drops through the print and cuts it into five strips that ride apart. Between
// prints the blade taps on the kick.
// The seam's four entries: name, bars, start(piece), draw(piece, beat). A piece is the print's strips as the belt carries
// it ({ u, slot, w (its width), cut, place, gap, shake, stop, fixed }, from wholePiece in the maths); beat is the station's clock
// ({ st: beats since the piece stood under it (< 0 before, 99 past), dust: the kick's dust, strike: the beat's cap }).
// start(piece): the piece as this station leaves it. draw(piece, beat): poses the machine (when it was made with a kit)
// and returns the piece as it is shown now. Without a kit (node's tests) it is maths only.
import { LAYOUT, STEP_DX, STRIPS, smooth } from './56-night-shift-math.mjs';

export const name = 'slicer', bars = 0.5;
export const GAP = 0.014;
const CUT_LINE = 0.003;   // the strips' gap riding apart, and the hairline right after the cut
// the comb at rest clears the tallest print on the belt (0.1 + its border); down, its knives' tips touch the belt
const REST = 0.135, DROP = 0.128;
// the blade: 0 up .. 1 down; down over the fifth of a beat before the cut, up slowly after it
export const bladeOf = st => Math.max(0, st < 0.8 ? 0 : st < 1 ? smooth(0.8, 1, st) : 1 - smooth(1.1, 1.8, st));

// at: its place along the belt (the list gives it)
export function createStation(kit, at) {
  // the strips ride apart as the piece moves on from the blade
  const start = p => ({ ...p, cut: true, fixed: false, place: p.place.slice(), gap: Math.max(CUT_LINE, GAP * smooth(at + 0.3, at + 2, p.u)) });
  let blade = null, knives = null, lamp = null, foot = null;
  if (kit) {
    const { part, mesh, box, ball, toon, basic, hex, group } = kit, x = LAYOUT.x0 + at * STEP_DX, y = LAYOUT.photoY;
    part(x - 0.075, y + 0.07, 0.02, 0.012, 0.14, 0.03, group); part(x + 0.075, y + 0.07, 0.02, 0.012, 0.14, 0.03, group);
    part(x, y + 0.14, 0.02, 0.17, 0.022, 0.04, group);
    blade = kit.child(x, y + REST, 0.11);
    mesh(box, toon(hex.steelHi), 0, 0.02, 0, 0.15, 0.012, 0.006, blade);   // the comb's back
    knives = [1, 2, 3, 4].map(() => {
      const k = kit.child(0, 0, 0); blade.add(k);
      mesh(box, toon(hex.blade), 0, 0, 0, 0.005, 0.03, 0.004, k);
      mesh(box, basic('#ffffff'), 0, -0.0135, 0.003, 0.005, 0.003, 0.002, k);   // the edge's highlight
      return k;
    });
    lamp = mesh(ball, basic(hex.amber), x + 0.06, y + 0.14, 0.05, 0.014, 0.014, 0.01, group);
    foot = [x, y + 0.01];
  }
  function draw(p, beat) {
    const st = p ? beat.st : -1, down = bladeOf(st);
    if (blade) {
      blade.position.y = LAYOUT.photoY + REST - Math.max(down, 0.12 * beat.dust) * DROP;
      if (p) knives.forEach((k, i) => { k.position.x = (i + 1 - STRIPS / 2) * p.w / STRIPS; });   // on the lines between the strips
      lamp.material.color.set(kit.hex.amber).multiplyScalar(p && Math.abs(p.u - at) < 1.5 ? 1 : 0.12);
    }
    // dust from the blade's foot for a beat after the cut
    const dust = st >= 1 && st < 2.2 ? { x: foot ? foot[0] : 0, y: foot ? foot[1] : 0, t: st - 1 } : null;
    if (!p) return { piece: p, dust };
    return { piece: st >= 1 ? start(p) : p, blade: down, dust };
  }
  return { name, bars, at, start, draw };
}
