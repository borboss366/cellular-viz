# 58 New Year Snow (`58-new-year-snow`): the brief

Owner, 31 Dec, on the user's word. **Status (31 Dec, evening): hosted, `scene.html?s=58-new-year-snow`, in the show set with `bodies=1` on the user's word ("just do it like with all other scenes and put it"); the prototype stays the reference.** The port: `experiments/58-new-year-snow.mjs` and `-math.mjs`, files in `experiments/assets/58/` (the prototype's bytes, `assets.json`), scripts in `tools/blender/58-*.py`; the wind's shaders and the gesture are 52's (imported); the presence eddy is the bodies adapter's `eddy` option (`host/bodies.js`), asked for by this scene's `HOST.bodies` only. Measured before the user stopped the proof work: beat-light one-bar gap 0.008 (`tools/beat-light.mjs`, limit 0.03); the flash rows were not run. If 58 is taken, use the
next free number. Read `docs/scenes/52-falling-leaves.md` first: the wind, the input and the port's traps are there.

## The user's requests

- 31 Dec: "make a new year scene similar to the falling leaves but with snowflakes falling and some nice view of the
  european old town on ny in the back"
- 31 Dec, on the prototype: "yes all good pass it - want to put it on the wall in today ny eve with lidar =)". On his Mac
  the page runs at 120 fps (alone).

## Tonight: the shortest way to the wall

**The real lidar has not been tried.** #731 and #732 turn scans into people and people into wind, but nothing read the
device. This branch adds that last piece (`lidar/`), written without the device and tested only on made-up bytes and
recorded or made-up scans. Whether the user has a C1 in hand, and which model it is, is not confirmed: ask him first.

The prototype takes people by itself, so tonight needs **no port, no pin and no merge**. In a worktree of this branch:

1. `python3 -m venv ~/cv-lidar-venv && ~/cv-lidar-venv/bin/pip install pyserial`
2. Without the device first: `node lidar/bridge.mjs --from fake:cross`. Open `http://localhost:8794/snow/?bodies=1`: a
   wake of snow follows two made-up people. Stop it.
3. The lidar on USB: `ls /dev/cu.*`, then `node lidar/bridge.mjs --from c1 --python ~/cv-lidar-venv/bin/python3`
   (`--serial /dev/cu...` if it finds more than one). It prints scans a second every 10 s: about 10 is right.
4. Open `http://localhost:8794/`: the room as dots seen from above. Set "Turn" so that the wall lies along the bottom, drag a
   rectangle over the floor in front of the wall (its red edge is the wall), walk to the picture's left and check that
   your dot is near L; if not, "Swap left and right". It is saved in `~/.cv-lidar-area.json`.
   **Leave the room empty for ten seconds after a start or a turn**, so that it learns the walls.
5. `http://localhost:8794/snow/?bodies=1` on the projector: "Line in" for the music (`&in=<part of the input's name>` picks
   the input), "Hide", then F for full screen. With no music leave the built-in beat on; a silent line input reads as a breakdown.

If the lidar does not answer, the same page without `?bodies=1` still works, with the mouse. Use a port of its own; leave the show on 8790 alone.

**Look at these on the device, they may be wrong:** the baud rate (460800 is the C1's; other models differ), that the
motor starts with the scan request, that the angle is not mirrored (step 4 shows it), and the height: at leg height a
person is two legs, which the tracker joins. Eight or more people close together was never tried.

## What exists

`prototype/58-new-year-snow/` (does not go to main):

| file | what it is |
|---|---|
| `stills.jpg` | the reference: falling, the breakdown, the drop, the whirl |
| `new-year-snow.js` | the scene, the same interface as 52's prototype (`stroke`, `click`), and `midnight`, `firework` |
| `new-year-snow-math.js` | the camera, knobs, strokes, the clock's time |
| `night.jpg`, `warm.jpg`, `fairy.jpg` | the town, 1920x1080, one picture for each kind of light |
| `fire.jpg` | R what fireworks light up, G where the sky is (the fireworks' mask) |
| `lights.json` | the bulbs the camera sees and the clock's place, out of Blender |
| `flakes.jpg` | six crystals, R the ice, G the ridges |
| `58-town.py`, `58-haze.py`, `58-flakes.py` | how they were made (Blender 5.3.1). Our own town, no real building |

New outside the prototype, meant for main:

| file | what it is |
|---|---|
| `lidar/c1.py` | the device's bytes to `{ t, mm[500] }`, one JSON line a turn |
| `lidar/bridge.mjs`, `lidar/view.html` | scans to `bodies` as server-sent events on this machine; the viewer with the rectangle |
| `experiments/host/bodies-live.js`, a few lines in `experiments/scene-host.js` | `?bodies=1` on any hosted scene with a gesture (52, 53, this one): the same adapter as `?walkers=`. Off by default |
| `qa/runner/test/lidar-c1.test.mjs` | the three of them together, without the device |

## The look: five lines

1. **Reference.** A snowy European old town square on New Year's Eve: gabled houses, a tree, market huts, a clock tower.
2. **Palette.** Deep blue night, amber windows, white crystals; the fireworks are the only other colours.
3. **Light.** The town lights itself and warms the flakes that pass its lamps. It stays dimmer than the snow.
4. **Motion.** Kick: a ring of air. Breakdown: the snow hangs, the town dims, the clock runs from 23:55 to midnight.
   Drop: it strikes twelve, fireworks, a whirl of snow.
5. **Kick and silence.** A kick turns the crystals in its ring to the viewer and lights one bulb in four. With no beat it snows.

## After tonight: the port

**The look in the prototype is the reference. Port it, do not redesign it.** One module on the scene host as 53, with the
`wind` gesture, 52's `musicStep` for breakdown and drop, and 52's list for loading, `flipY`, clock jumps and dispose.

- **The flight differs from 52's**: 128 x 128 flakes, about one in twelve a crystal (a plate, as a leaf), the rest specks
  with one drag; no shadows, no MSAA, no depth; a flake blown out at one side comes in at the other. The wind is 52's,
  unchanged: take it from `52-leaf-flight.mjs`. The plan says whether `FLY` becomes a setting there or stays here.
- **Camera**: looks at height 3.1, not 2.4 (`CAM` and `58-town.py`: change both or neither). The picture is 11.79 m wide.
- **Knobs**: beat 1, amount 2, town 3, colour 4 (ice, gold, many colours); wind, breeze, fall, size, fireworks, intensity.
  Buttons: midnight, firework, puff. The middle of each is the look as built.
- **Traps**: no `pow` of a negative base, no `smoothstep` with its ends swapped (checked here by hand).

## Measured, and not

In a software renderer, 480x270, 1.5 s: with kicks against without, the frame's mean differs by at most 0.021 (limit
0.03); in the drop 0.049, from the fireworks' light on the town, at most 0.009 from one frame to the next at 30 a second. No NaN, no GL error.

Not measured: the flash rows, clipping, frame time beside a second scene, real music, the projector, an hour-long run, the lidar.
