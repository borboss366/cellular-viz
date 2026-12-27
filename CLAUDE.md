# cellular-viz

Scenes that move with music on a projector, played live by the user
with a controller. Read your role's rules before you do anything:

- On the user's Mac, helping him set up, rehearse and tune:
  `docs/AGENT_CC_MAC.md`
- On the user's Mac, building (Claude Code under herdr):
  `docs/AGENT_MAC_BUILDERS.md`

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
before the user merges it.

First, until it is closed (25 Dec): the catch-up,
`docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md`; its habits (five since 25 Dec) are in
`docs/AGENT_MAC_BUILDERS.md`.

Current work (21 Dec): the fluid. Flow Lab is split into an engine,
moved onto the scene host and given its controls:
`docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md`. The open list is the
repo's issues (labels `next`, `needs-user`, `rig-check`, `later`);
an issue names its brief. On trial since 27 Dec, for the open work on
47 and 52: work in stretches, with one decision page for the user
(`docs/WORK_STRETCH.md`). Built and still the reference for how
things work: the scene host, the controls and the sets
(`docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md`,
`docs/CELLULAR_VIZ_BRIEF_CONTROLS.md`,
`docs/CELLULAR_VIZ_BRIEF_SETS.md`). Other briefs in `docs/` are history unless an issue or
the user names them.
`experiments/clock-tracker.js` is closed to changes.
