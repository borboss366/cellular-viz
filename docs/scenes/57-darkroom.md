# 57 The Darkroom (`57-darkroom`)

The scene's page (habit 1, `docs/AGENT_MAC_BUILDERS.md`). Dated; no track, artist or people's names.

## State

29 Dec: built as a hosted scene (`scene.html?s=57-darkroom`), its pull request on hold for the user's look. It is
one of the Photo Factory's two versions (#515, `docs/CELLULAR_VIZ_BRIEF_PHOTO_FACTORY.md`): the user asked for "something
gorgeous with shaders" beside the cartoon factory (56), and on 29 Dec picked this direction ("Darkroom") from three
mock-ups (branch `mac/factory-looks-stills`). Not in `set.json`; the test set only if its experiment file opts in and
the box passes it.

It reads only the Photo Factory's list (`docs/PHOTO_FACTORY_SEAMS.md`, "The list"). For now that list is the made test
pictures and the made test clip in `experiments/assets/photo-factory/`. When the inbox comes (the brief's step 6), the
list's address moves; nothing else in the scene changes.

## The look: five lines (the skill's section 1)

1. **Reference.** A print coming up in the developer tray under a red safelight, filmed very close.
2. **Palette.** Black liquid. Safelight `#c81e1e` as a dim edge light. Amber `#ffb46a` for the glints and the
   caustics. Every other colour comes from the pictures.
3. **Light.** One low lamp across the surface, from the left: long thin glints on the ripples, caustics on the
   tray's floor, deep black between.
4. **Motion.** Beat: a drop falls beside the picture. Bar: the pigment currents turn. One picture's life, 8 bars at
   the defaults: its colours swirl in as threads (2 bars), fold together and lock into the picture on a downbeat
   (1 bar), hold (4 bars), pour off (1 bar). What pours off becomes the pigment that the next picture's threads
   start from, so each guest is painted from the one before. The old picture's threads fade into that pigment by
   the end of its leave, and the next picture's grow out of it, so nothing jumps at a turn.
5. **Kick and silence.** A drop lands beside the picture. Its ring bends the light around the print, never across it.
   Below the beat's confidence the drops come from the music's energy instead (each rise of the kick band, weighted
   as the beat fades, and scaled by the beat knob as the kicks are). No music: a slow swell, and a drop now and then.

## The finished picture (the brief's rules, and how each is held)

- **As sent while it holds.** The final pass draws the picture where it lies, with no displacement at all. It is a
  separate branch, so the currents never touch it (`qa/runner/test/darkroom57.test.mjs` checks the branch in the
  source; in a browser, two frames of one hold have identical pixels over the print while the tray moves).
- **No colour change.** One scale for the peak light, 0.88 on every channel (`M.PEAK`). In the browser check, the
  test card's bars come out at their colour × 0.88, to within 3 levels.
- **No flash.** The hold is the same pixels from its first frame to its last. The line fades in and out over a beat.
- **At most 60 % of the height.** 56 % when the shape allows, less for a wide one, uncropped (`M.printRect`).
- **The waves never cross it.** A sponge at the print's edge absorbs them, and the drops land beside it
  (`M.dropAt`, with a margin).
- **A video plays clear.** On each turn, its first frame arrives as the threads, even when it stayed loaded from
  the turn before. In the hold it plays from the
  start, once, muted, at most 10 s, with no water over it. If it is longer than the hold, it stops at the hold's end.
- **The line** is drawn as text into a canvas, never as HTML; markup arrives as its letters.
- **A picture late for its turn** (not ready on the turn's first frame: a slow load, a late list, a jump of the
  clock) never appears at full light in one frame, in any phase. When it is ready it arrives as threads and locks
  over two beats, then holds as sent. One still not ready when the leave starts stays out for that turn.

## Controls

| Control | 0 | 1 |
|---|---|---|
| `hold` | 4 bars (the default, the brief's) | 8 bars; a change takes effect at the next turn, never cutting a picture |
| `wild` (knob 2) | slow, calm currents | strong currents |
| `drops` (knob 3) | no rings | high rings |
| `light` (knob 4) | a dim lamp | a bright lamp: more glints and caustics |
| `intensity` | exposure 0.6 | exposure 1.4 |

Actions: `drop` (a drop beside the picture), `next` (skip the picture due next: the one after it comes at the next
turn). Pressed any number of times, it never brings back the picture just shown.

Page option `?only=<id>`: that item of the list alone, every turn (rehearsal, and the box's runs of the bright card and
the clip). An id the list does not have means the whole list.

## Building it

Raw WebGL2, since it is a field (the skill's section 1a): the stable-fluids solver and the paint as optical density
from 50 Paint Water (copied into 57; 50 is not changed), a wave equation, caustics from the surface's curvature, one
shaded pass of the tray, a bloom chain, and the final pass. The picture and its line are composited after the sRGB
encode, so nothing converts their colour. Render scale 0.5 by default; the picture is drawn at the full resolution.

Bugs found by the look loop, kept here because the next scene would make them too:
- The wave speed must keep c·dt/dx under 0.7. At 0.94 the 2-D scheme blew up, and the glints vanished wherever a
  drop had fallen.
- A texture read inside a branch has no gradients at the branch's edge: the picture's edge pixels showed the whole
  picture's average colour. The final pass works out the gradients before any branch (`textureGrad`).
- A wave clamp applied each step sharpens into a hard step, and the caustics draw it as lines. The print absorbs
  the waves in a graded sponge instead.

## Clips

`mac/factory-darkroom-clips`: one picture's whole life (the face made of circles) and the strip. Made test pictures
only.
