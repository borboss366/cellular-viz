# 44 Skate Park Three (`44-skate-park-three`)

The scene's page (docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md, package A). Dated; no track, artist or people's names.

## State

Merged in #591 (24 Dec). In progress: the rider becomes a honey badger on a rocket (worker skate-badger). Not in set.json or the test set.

## The user's brief (24 Dec, in his words; names taken out)

> New scene: 44 Skate Park Three, the old 19-skate-park.html built again in three.js on the scene host. The user picked it on 24 Dec. PLAN FIRST: send the plan and three stills, then stop until the user OKs them.
> 
> Read first: .claude/skills/webgl-scene/SKILL.md (1, 1a, 2, 3, 5, 6), experiments/19-skate-park.html (the original; in trash/19-skate-park/ since 29 Dec, #703), 43-shape-shifter-three.mjs and 42-cake-three.mjs (house three.js pattern), docs/CELLULAR_VIZ_BRIEF_CONTROLS.md. Take 44 only if no other branch holds it.
> 
> What the user liked in 19: a slow glide along a glowing rail, the camera low and close behind, rare slow tricks. It beat 17 in both of his rounds. Keep that pace: glide 0.5 units a beat, a trick lasts 8 bars.
> What must be better: too much black. The guest DJ dislikes empty scenes. Most of the frame must carry something, on every track.
> 
> Scope of this PR: the torus track only.
> - The rail is a (p,q) torus knot on R 4, r 1.6: (2,3), (3,5), (5,8), a new one each 16-bar section, with a low 1-bar transfer.
> - Real meshes: a rail with a material and light, the torus as a surface with depth and not only a wireframe, a rider with a trail, and something behind and below it all. Propose what in the look.
> - The kick must be readable from the stills: light running along the rail and the beads, not a frame-wide flash.
> Free ride and morph come later, each its own PR. Shape the code so a track is one object (rail, surroundings, colours).
> 
> Controls, a proposal to improve: beat strength, glide speed, camera distance, surface (wire to solid), colour; buttons: trick now, next knot, hold knot. The middle of every range is the normal look.
> 
> Traps in 19, do not copy them:
> 1. The camera lag, the trail and the flash step per frame. Make them follow time, so 60 and 120 Hz look the same.
> 2. After a forward clock jump (a slot switch) place the rider and the camera at once: no transfer, no swing.
> 3. trickSchedule loops from bar 0 on every frame. Work it out from the current section.
> 4. No Math.random, no wall-clock time, no text on the canvas.
> 5. Keep one copy of any heavy shader function, or the start stalls (43 fell from 7.0 s to 1.4 s this way).
> 
> The plan must have: the five lines of the look, the file list, what is reused from 42 and 43 (do not build the #554 kit here), the controls with both ends, the tests (knot maths in its own -math.mjs, clock jump, dispose, an init that throws), the cost estimate against the 7 ms GPU gate at 1440p with half render scale, and what you would cut first.
> The three stills: a rough build at 960x540, one per knot, on true frames and not mock-ups.
> 
> After the OK: build, the look loop (at most three rounds), the independent review, then a PR with its experiment file and strip. Leave the testSet opt-in out until the user has seen the strip. Do not touch set.json, test-set.json or 19-skate-park.html. Do not dim or slow the scene to pass a gate.
> 
> ## Added by the user, 24 Dec: creative ideas from movie video effects
> "add some creative ideas with this scene based on movie video effects". The plan gets its own section: 5–8 ideas,
> each a film camera or post effect, not a copy of any one film's look or designs. For each:
> - what it does on this scene and when (beat, bar, trick, section change);
> - its cost;
> - whether it risks the light and flash gates;
> - which ones you'd put in this PR (two or three at most) and which you'd leave for later.
> Starting points, use them or not:
> - a dolly zoom (the background stretches while the rider stays the same size) through a trick's 8 bars;
> - slow motion around the trick's peak, with time slowed only for the rider and camera, never the clock;
> - motion blur or speed streaks along the rail on the glide;
> - depth of field with a rack focus from the rider to the knot on a section change;
> - anamorphic lens streaks from the rail's beads on the kick (local light, not a frame flash);
> - light trails from the rider's board that persist and fade;
> - a slight chromatic fringe at the frame's edge;
> - film grain and a vignette that also fill the black;
> - a crane move that rises to show the whole knot for one bar at a section change.
> The pace the user liked (slow glide, low camera close behind) stays the base; effects serve it. No effect is a
> frame-wide brightness change on the beat.

## The plan he OKed: the five lines of the look (24 Dec)


1. **Reference:** a night ride on a lit roller-coaster rail that winds round a dark glass doughnut, high above a city
   seen from the air at night. The camera stays low and close behind the rider, as in 19.
2. **Palette (the colour knob's middle):** rail amber #ff7a2a with a hot core #ffe0a0; torus deep violet glass #1a0c3a
   with its lattice lavender #8c7cff; city cells teal #1fc8b4; sky indigo #0a0620 to #1c0f3a near the horizon; accent
   white #fff2d0 for the beads and the rider. The background is true black only in the far corners and between the
   floor's cells.
3. **Light:** the rail is the light. It glows by itself and lights the glass (the rider carries a point light, and the
   kick sends a light running ahead). A dim cool key from above, and a sky that glows low on the horizon. Bright: the
   rail's core, the beads, the rider. Mid: the lattice, the sky band, the city. Dark: the glass body, the floor.
4. **Motion at three scales:** *beat:* a packet of light leaves the rider and runs ahead along the rail, lighting each
   bead it passes. *Bar:* the city below changes its prime (crossfade over half a bar), and the stars twinkle slowly.
   *Section (16 bars):* a new knot, (2,3) → (3,5) → (5,8), with a low 1-bar transfer, plus one 8-bar trick (lift,
   hang, a full roll, land) at bar 6 of the section. The glide is 0.5 units a beat throughout.
5. **Kick and silence:** the kick does two things: the light runs along the rail and through the beads, and the lattice
   brightens a little near the rider. There is no frame-wide flash. With no beat, the packets come from the music's own
   kicks (`energy.kick`, as in 43). The glide, the sections and the tricks still run on the clock, and the rail keeps
   its steady glow.


## His rulings

- 24 Dec, the plan: build; all four film effects in this PR (long-exposure trail, bead lens streaks on the kick, dolly zoom through the trick, slow motion at the trick's peak for the rider and camera only); the camera keeps a level horizon with a side offset.
- 24 Dec, review rounds of #591: the camera stays clear of every rail; the comet's and kick light's peaks restored with a slower attack (what still differs is listed in #591); the corner vignette goes to 0 (corners truly black); the light rows pushed to the box to judge.
- 25 Dec, the honey badger plan: build; the trick's roll timed so the badger's back faces the camera at the peak; the rider at 1.3× size.

## Rig comments

- 25 Dec, Mac session (the Mac's display, local tracks): "this thing that flies is a bit weird - make it a honey badger flying on a rocket similar to the one in a phone's rocket emoji". State: in progress (worker skate-badger, plan OKed; PR not yet open).
- 25 Dec, the honey badger (#601), from Mac videos of the trick and the glide: "both are good. approved". State: look approved; the PR waits for its review and the box.
- 25 Dec: "make the honey badger with the rocket a bit bigger and make him do some actions, wave the paw to the camera, shake paws, jam a bit". State: in progress in #601.
- 25 Dec, after the new videos: "he waves paws too fast. Make it 3 times slower". State: in progress in #601.
- 25 Dec: "the frequency of waving (between two waves in one waving session) is too much": one full back-and-forth per bar (4 beats). State: in progress in #601.
- 25 Dec, the newest wave (one back-and-forth per bar), from the Mac video: "this one is fine. Let's keep it". State: look approved; #601 waits for its review and the box.
- 26 Dec, #601's head in frame (round 5) and the 0.231 light at the default camera: accepted; #601 merged 26 Dec.
- 26 Dec, the Blender badger (#609, #626 stage 1), from the third stills set: it reads as a brown bear; the band should be a cold light grey at the cap (#b4b0a6), crown to tail, the fur black; at 60 px the code-built rider reads better, so every change is judged on the 60 px view from behind first; head flatter, ears smaller; pose crouched low, gripping, tail back; the hull paler and plainer at a distance. One more stage 1 round before stage 2. State: in progress in #626.
