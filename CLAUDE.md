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
opened it; after the builder's fixes, a second review, whose
findings go to the user to decide: "The independent review" in
`docs/AGENT_MAC_BUILDERS.md`.

One team writes to this repo, from the Mac; `docs/TEAMS.md` has the
rules and their reasons. Every pull request gets the box's QA run
before the user merges it.

Current work (11 Dec): what a scene can be told and which control
tells it, `docs/CELLULAR_VIZ_BRIEF_CONTROLS.md`. The show set runs
on the scene host (`docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md`, stage 2
done). After the controls: sets the user builds himself,
`docs/CELLULAR_VIZ_BRIEF_SETS.md`; it does not start until he says.
Older briefs in `docs/` are history unless one of these or the user
names them.
`experiments/clock-tracker.js` is closed to changes.
