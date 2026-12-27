# cellular-viz

Scenes that move with music on a projector, played live by the user
with a controller. Read your role's rules before you do anything:

- On the user's Mac, helping him set up, rehearse and tune:
  `docs/AGENT_CC_MAC.md`
- On the user's Mac, building (Claude Code under herdr):
  `docs/AGENT_MAC_BUILDERS.md`
- In the ideas workspace of the user's friend (a
  `CLAUDE.local.md` here or a `CLAUDE.md` in a folder above says so): `docs/IDEAS_WORKSPACE.md`. It
  replaces the builders' rules and what this page says about helpers,
  reviews and pull requests.

The box is a test machine with no agent of its own since 11 Dec:
`docs/BOX.md`. The Mac builders look after it.

If the `hc` command works where you run (herdr-core: the Herdr app,
the phones), you start helpers that build as `hc` terminals the user
can see, never as sub-agents inside your own session. How:
"A worker is a terminal the user can see" in
`docs/AGENT_MAC_BUILDERS.md`, and `hc --skill`.

A pull request that changes code gets an independent review, by
an agent on another model, started and answered by the builder that
opened it; three rounds (review, fixes, review, fixes, review).
The builder does everything the first two find, "to consider"
included; the third review's findings go to the user to decide: "The
independent review" in `docs/AGENT_MAC_BUILDERS.md`.

One team writes to this repo, from the Mac; `docs/TEAMS.md` has the
rules and their reasons. Every pull request gets the box's QA run
before the user merges it, except one that changes only `.md` files
the box's tests do not read ("A docs-only pull request" there).

Current work (27 Dec): the tiger's jungle in 47 (#609) and the falling
leaves in 52, with the mouse gesture 52 needs (#514). On trial for
these two: work in stretches, with one decision page for the user
(`docs/WORK_STRETCH.md`). The open list is the repo's issues (labels
`next`, `needs-user`, `rig-check`, `leftover`, `later`); an issue
names its brief.

The briefs in `docs/`, by state (27 Dec). An issue or the user can
name any of them; otherwise read only what your task needs:

- **Open:** `docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md` (what is left: #598
  and the session at the projector; its habits are in
  `docs/AGENT_MAC_BUILDERS.md`),
  `docs/CELLULAR_VIZ_BRIEF_BLENDER_TIGER.md` (47, #609; on #632 until
  that merges),
  `docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md` (#622),
  `docs/CELLULAR_VIZ_BRIEF_BLENDER_BADGER.md` (#609),
  `docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md` (#526: its stir gesture
  and the look at the rig).
- **Built, the reference for how things work:**
  `docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md`,
  `docs/CELLULAR_VIZ_BRIEF_CONTROLS.md` (its stage 4 is open, #514),
  `docs/CELLULAR_VIZ_BRIEF_SETS.md`, and `docs/BLENDER_FILES.md` for
  where Blender files live (on #638 until that merges).
- **Not started or parked, not to be picked up without the user:**
  `docs/CELLULAR_VIZ_BRIEF_PHOTO_FACTORY.md` (#515),
  `docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_SPIN.md` (#526),
  `docs/CELLULAR_VIZ_BRIEF_AUTO_CALIBRATE.md`,
  `docs/CELLULAR_VIZ_BRIEF_RELAY_AFTER_OBS.md`,
  `docs/CELLULAR_VIZ_BRIEF_FLASH_GATE.md` (#527),
  `docs/PROPOSAL_THREE_FRAME_GATE.md` (his to decide), and the lidar's
  two, `docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md` and
  `docs/CELLULAR_VIZ_BRIEF_LIDAR_LEAVES.md` (52's page wins over both).
- **Every other brief is history**; most stay in `docs/` because
  comments in the code name them. `docs/done/` is history too.
  A scene's own page is `docs/scenes/<id>.md`, and it wins over an
  older brief on the same scene.

`experiments/clock-tracker.js` is closed to changes.
