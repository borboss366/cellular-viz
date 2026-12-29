// 56 · The Night Shift: the stations on the photo belt, in order (docs/PHOTO_FACTORY_SEAMS.md, "5. Station"). A station
// is added, removed or moved by its own file and one line here; the belt, the press, the centre and the wall do not
// change. `at` is its place along the belt in steps from the left (the trip is TRIP steps; keep 3 steps between two).
// This first look has the slicer and the joiner; the bath and the inspector come one a pull request.
import * as slicer from './56-station-slicer.mjs';
import * as joiner from './56-station-joiner.mjs';

export const STATIONS = [
  { module: slicer, at: 4 },
  { module: joiner, at: 16 },
];
