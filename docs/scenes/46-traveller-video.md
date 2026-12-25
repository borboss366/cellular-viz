# 46 Traveller Video (`46-traveller-video`)

The scene's page (docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md, package A). Dated; no track, artist or people's names.

## State

Merged in #593 (25 Dec). Not in set.json or the test set.

## The user's brief (24 Dec, in his words; names taken out)

> New scene: 46 Traveller Video, the look of 15-traveller.html rebuilt on the scene host with 1970s and 80s analog video effects. 44 is Skate Park Three and 45 is Zeta Canyon; take the next free number if 46 is gone. Own branch, own worktree. PLAN FIRST: send the plan and four stills, then stop until the user OKs them.
> 
> Read first: .claude/skills/webgl-scene/SKILL.md, 15-traveller.html, 15-tsp-core.js, 42-cake-three.mjs and 43-shape-shifter-three.mjs (three.js on the host, render targets), docs/CELLULAR_VIZ_BRIEF_CONTROLS.md. Lines, cities and camera in three.js; the video effects as full-screen passes over it.
> 
> The idea: one glowing route through all the cities, which untangles itself on the beat. A bright traveller runs along it, one lap per bar, and lights each city he passes.
> 
> Keep: near-black ground, saturated neon that flows along the route, route swaps on the beat, the cut to a tangled route on the drop and its fast untangling.
> Change: route fills the frame (today it sits on the left), lines and cities thick enough to read across a room, the line itself pulses with the kick, slow camera drift with depth. All text goes: counter, length, check mark.
> 
> Three effects, one leading at a time:
> 1. Verse, light streaks: the traveller and the cities leave long trails that stretch towards the camera.
> 2. Build, bent scan lines: the picture is redrawn as horizontal glowing lines, lifted where it is bright and swinging in slow waves. More lift as the build grows.
> 3. Drop, video feedback: the last frame comes back slightly smaller, turned and shifted in colour, so the route repeats into a tunnel. The kick drives the turn and zoom, not the brightness.
> Finish: a little colour bleed on the edges. No noise, tape damage, fake date stamp or 4:3 frame.
> 
> Take care:
> - Feedback must never build up to white or fade to nothing. Bound it, and test it over 2,000 frames.
> - Trails and feedback depend on time, not on frame rate: same look at 60 and 120 fps.
> - A clock jump or slot switch clears the old frames cleanly. Resize and dispose free the render targets.
> - Never empty: once the route is solved, the traveller still runs, and a new map comes at a section change.
> - Seeded randomness only. The number of cities reaches the knob's value within two bars (today it is one city per beat).
> - 15-tsp-core.js is a plain script and the host loads modules: say in the plan how you reuse its maths without changing how page 15 works.
> 
> Controls, a proposal to improve: cities, streak length, line bend, tunnel depth, colour turn, camera; buttons: tangle now, new map, next effect, hold. The middle of every range is the normal look.
> 
> The plan must have: the five lines of the look, the file list, how sections choose the effect and what happens when no section is known, the controls with both ends, the tests, and the cost against the 7 ms GPU gate at 1440p with half render scale.
> The four stills, 960x540, true frames: the plain route, then one for each effect.
> 
> After the OK: build, the look loop (at most three rounds), the independent review, a PR with its experiment file and strip. Leave the testSet opt-in out until the user has seen the strip. Do not touch 15-traveller.html, set.json or test-set.json.

## The plan he OKed: the five lines of the look (24 Dec)


1. **Reference.** A neon transit map drawn by a 1980s music video's video synthesizer: one glowing route through
   every city, re-shot through three analog tricks of the era. Camera-into-monitor feedback (the tunnel), a 1970s
   scan processor's raster lines that rise where the picture is bright, and long-exposure light trails.
2. **Palette.** True black ground `#000000`. The route flows through cyan `#20e0ff`, violet `#8a4dff` and magenta
   `#ff2bd6`, the hue moving along it in tour order. Accent: amber-cream `#ffd080` for the city just lit and for
   the traveller's hot core.
3. **Light.** Everything emits; nothing is lit by a lamp. Brightest: the traveller and the city it just passed.
   Next: the line cores (thick, saturated). Then their soft glow. The ground stays black apart from the effects.
4. **Motion at three scales.**
   - Within a beat: the line and the cities pulse with the kick. A route swap (one 2-opt move) draws its two new
     edges in over ¼ beat. The traveller covers a quarter of its lap.
   - Across a bar: the traveller's lap, lighting each city as it passes. The cities it lit fade behind it, and the
     camera drifts slowly.
   - Across a section (16 bars): a new map at bar 0 that untangles on the beat, then streaks → scan lines → feedback.
     The drop cuts to a tangled route, which comes undone fast.
5. **Kick and silence.** The kick widens and brightens the line (width +70 %, decaying in about ⅛ s) and swells the
   cities. In feedback it pushes the tunnel's turn and zoom (a velocity, not brightness). With no beat, the streaks
   lead, the music's own kicks do the pulse, nothing cuts to a tangle, and the traveller keeps running on the clock.


## His rulings

- 24 Dec, the plan: build; a faint web of city edges fills the ground; the scan lines keep true black between the lines.
- 24-25 Dec, review rounds of #593: the guard for a scene's own check script split into its own PR (#596), so #593 holds new files only.
- 25 Dec, the extra edges: the route stays on top at every setting (graph edges at 30 % gain, no kick); edges fade in and out over a quarter beat; the knob gives 1 and 2 extra edges a city.

## Rig comments

- 25 Dec, Mac session: "all good, but it only shows the cycle - let's add the random edges to the graph that it does not visit, and make them dimmer". State: built in #593 (merged 25 Dec).
