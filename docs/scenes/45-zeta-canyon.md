# 45 Zeta Canyon (`45-zeta-canyon`)

The scene's page (docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md, package A). Dated; no track, artist or people's names.

## State

Open as #592; the box passed it 41/41 on 2228eeb (25 Dec). Not in set.json or the test set.

## The user's brief (24 Dec, in his words; names taken out)

> New scene: 45 Zeta Canyon, the "canyon" look out of 11-riemann-show.html as its own scene on the scene host. The user's old grades: canyon with pulses beat the old canyon 5 to 0. Runs beside 44 Skate Park Three: own branch, own worktree, no shared file changed. PLAN FIRST: send the plan and three stills, then stop until the user OKs them.
> 
> Read first: .claude/skills/webgl-scene/SKILL.md, 11-riemann-show.html (sceneCanyon, canyonProg, bumpProg, RIPPLE_GLSL, bakeCanyon, bakeBumps), 16-hodge-kaleidoscope.mjs (raw WebGL pattern), docs/CELLULAR_VIZ_BRIEF_CONTROLS.md. It is a field, so raw WebGL2, not three.js.
> 
> Keep: the flight down the valley, a zero on each downbeat, rainbow colours from the phase, rings that lift the ground on the beat, the rings baked into a texture once a frame (without it the frame rate halved), the drums read 40 ms ahead.
> 
> Fix, with a before and after still of each:
> 1. White hills. The likely cause: canyonProg adds ring glow summed over 8 zeros and 3 rings, times the kick, times 1.45, with no limit and no tone map. Confirm it first. Then bound the ring sum and tone-map so that hills keep their colour. This fixes a fault in the look; do not dim the scene as a whole.
> 2. Black streaks near the horizon on the right: find out if the ray march misses the ground there.
> 3. The number labels: gone.
> 4. Math.random in the camera shake: seeded, on clock time.
> 5. The end of the flight (height 120) and a slot switch: no jump and no swing.
> 
> Controls, a proposal to improve: beat strength, flight speed (still one zero per downbeat, or say what changes), ring height, colour turn, camera height; buttons: big ring now, hold. The middle of every range is the normal look.
> 
> The plan must have: the five lines of the look, the file list, the controls with both ends, the tests (zeros on downbeats, clock jump, dispose, an init that throws, load time of the zeta bake against the one-second rule), and the cost against the 7 ms GPU gate at 1440p with half render scale.
> The three stills: 960x540, true frames, one of them at the moment that goes white today.
> 
> After the OK: build, the look loop (at most three rounds), the independent review, a PR with its experiment file and strip. Leave the testSet opt-in out until the user has seen the strip. Do not touch 11-riemann-show.html (its Ribbon is in the show; the rework is #525), set.json or test-set.json.

## The plan he OKed: the five lines of the look (24 Dec)


1. **Reference.** A drone flying low down a canyon at night, over a landscape lit by its own colour: the terrain is
   log|ζ(σ+it)|, the zeros are glowing pits on the line σ = ½, and the colours are the phase of ζ (domain colouring).
2. **Palette.** Background: the sky, near-black indigo #050510 to #140a24 at the horizon. The ground is the full phase
   rainbow at saturation 0.75 (it is the data), value 0.55 to 0.9 in contour bands of log 2. Accent: the pits'
   warm glow #ffbf73.
3. **Light.** A low key light from the front left. The bright things are the pits (small, warm), the ring crests (in
   the ground's own hue, raised by one hue step) and the snare's bands. The ridges keep their hue at their brightest;
   nothing goes white except a pit's core.
4. **Motion at three scales.** Beat: a ring rolls out of every pit, the ground lifts with it, and the hats prickle.
   Bar: one zero per downbeat (the flight), a bigger ring from each pit, the sway. Section: the hue turns once every
   4 bars, and over 30 zeros (30 bars) the flight goes down the valley and starts again under the veil.
5. **Kick and silence.** The kick lifts the rings, flares the ground and the pits (5 ms attack), and bobs the camera.
   With no beat (below confidence 0.4) these fade over a bar to the music's own energy (`beatWeight`, `energy.kick`).
   In silence the flight goes on at the clock's tempo, the rings stay low, and the canyon is dark but full.


## His rulings

- 24 Dec, the plan: build; drop the frame-wide flash on the downbeat (the pits keep theirs); fix the rainbow seam and bake the far ground; the controls as proposed (flight's top end puts a zero on beat 3 too; hold stops the flight over a zero).
- 24-25 Dec, review rounds of #592: the near ground's lift fades over 2-9 units from the camera (the pit under the camera keeps about 40 %), a look change for the light gate; the kick's light moved off the whole frame onto the crests, pits and rings; short stalls count as jumps; the downbeat flash and new rings start from the kick at or after the beat.
- 25 Dec: intensity on knob 4 as in 40 Hoop Masks; camera height moves to knob 5.

## Rig comments

- 25 Dec, Mac session: "for riemann canyon let's add the intensity similar to the one on the hoop masks". State: built in #592 (3cdf0d4; knob 4 in 2228eeb's line).

## Beat light (#598, 2 Jan)

- The user's word of 2 Jan: rework 45 for the beat-light rule (the beat never drives the whole screen's brightness).
  The kick no longer lights every ring crest (`CREST_K · kick` on all of them); it lights only the crest of this beat's
  ring, one band moving out from each pit. The crests' steady light, the pits, the lift and the camera's bob are as
  they were. One bar, beat on against off (`node tools/beat-light.mjs 45-zeta-canyon`): 0.036 → 0.023 of white.
  On hold for his look at the clips (the pull request's).
