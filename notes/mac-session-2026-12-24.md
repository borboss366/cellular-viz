# Mac session 24 Dec: Flow Lab #578 (steps sized to the frame, vortex lock 0.6) judged by the user

Script: the show helper's `flow578-rig-demo` task. #578 head 776b43a, compared with main b66f5f2. Two plain exports
(`git archive`) in `~/cv-demo/` (deleted afterwards), not pins and not the builders' checkouts. No code changed.

**Changed by the user's word:** judged on the **Mac's own display**, not the projector, and with music from the Mac
through **BlackHole 2ch**, not the M-Track. The look on the wall is still to be seen.

## The steps
| Step | Result |
|---|---|
| 0 Setup | PASS. `origin/pr-578` = 776b43a, `origin/main` = b66f5f2. Nothing on 8790, no tunnel. 8792 was held by a leftover `python3 -m http.server 8792` bound to the LAN address (started 21 Dec, cwd `~/cv-phone2/wt-cake-three`, a builder's worktree served to the LAN); stopped on the user's word. `conduct-serve.mjs --guest --sessions ~/cv-demo/sessions`: #578 on 8791, main on 8792, each "conductor on http://127.0.0.1:879x/ (not pinned; guest, no tracks; …)"; `scene.html` 200 on both. Neither printed a scene-catalogue line (no error either) |
| 1 Vortex, metronome, 120 BPM | A (#578): "looks smooth and good". Stutter: "hard to tell but the first one looks smoother". A on the beat (one pair a beat): yes |
| 1 Vortex, 100 BPM | A: "looks fine". B (main): "seems fine. maybe a little really not noticable with the eye" |
| 1 Vortex, 140 BPM | A: fine. B: "yes small stutters" |
| 1 Ink, 140 BPM | A: fine. B: "has some stutters" |
| 2 Vortex with music | beatd from the show checkout (its `beatd/` and `tools/start-beatd.sh` equal #578's and main's), `--in BlackHole`, relay 8791: "audio 'BlackHole 2ch', 2 ch -> mono, 44100 Hz", "connected". Mac output set by the user to Multi-Output Device. Conductor `clock-conductor.html?clock=line&in=BlackHole&rec=0` on 8791 (no tracks in guest mode: the music came from the user's own player); stage `stage.html?sceneA=15&in=BlackHole` on 8791 (scene 15 = Flow Lab vortex). Holds the beat: "reacts fine". Stutter: no. Lock 0.6: **"keep it"**. Ink/kh with music: "all good" (unclear whether played) |
| 3 Finish | PASS. beatd and both servers stopped; `lsof` on 8791/8792 LISTEN: nothing; `refs/remotes/origin/pr-578` deleted; `~/cv-demo` deleted on the user's OK |

## Numbers (from the music run's conductor log, read before it was deleted)
- About 9.5 min of music; madmom "locked" 2012 of 2082 source frames (97 %); BPM while locked: median 117.3
  (p10 92.7, p90 157.9); confidence median 0.15 (low).
- beatd's "only exact zeros for 2 s" warning came after the music stopped, just before it was stopped.

## What the user decided
- Keep vortex's lock 0.6.
- In his words: "keep it. anyway the main source of updates when i ran it with dj"; "so far we do the main stuff -
  all of the tuning will be added later" (the real judgement and the tuning come at the DJ rig).

## Not checked
- The projector (the look on the wall), the M-Track line input, the slowest speed third (speed knob under 1/3, the
  known +12 % limit), and ink/kh with music for certain.

## For the builders
- #578 is judged good on the Mac's screen: smooth at 100, 120 and 140 BPM, on the beat, lock 0.6 kept. Main
  stutters visibly at 140 (vortex and ink).
- A builder's leftover `http.server` on 8792 (LAN-bound, from 21 Dec) was found and stopped: test servers should be
  stopped when their task ends.
- `scene.html` has no prompt to start the clock: the page "just shows vortex", and the user had to find ▶ Play in the
  panel. And the conductor has no way to open the stage; a stage URL by hand (`stage.html?sceneA=N`) was needed
  outside start-show.
