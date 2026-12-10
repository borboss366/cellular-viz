# cellular-viz

Scenes that move with music on a projector, played live by the user
with a controller. Read your role's rules before you do anything:

- On the user's Mac, helping him set up, rehearse and tune:
  `docs/AGENT_CC_MAC.md`
- On the user's Mac, building (Claude Code under herdr):
  `docs/AGENT_MAC_BUILDERS.md`
- On the box (testing, and the work the box owns):
  `docs/AGENT_PUGGIE.md`

If the `hc` command works where you run (herdr-core: the Herdr app,
the phones), you start helpers that build as `hc` terminals the user
can see, never as sub-agents inside your own session. How:
"A worker is a terminal the user can see" in
`docs/AGENT_MAC_BUILDERS.md`, and `hc --skill`.

A pull request that changes code gets one independent review, by
an agent on another model, started and answered by the builder that
opened it: "The independent review" in
`docs/AGENT_MAC_BUILDERS.md`.

Two teams write to this repo. `docs/TEAMS.md` says who owns which
files and which open task. Every pull request gets the box's QA run
before the user merges it.

The guest DJ session was on 22 Nov; a rehearsal follows in early
December. The brief is `docs/CELLULAR_VIZ_BRIEF_OWNER.md`. Its task 3
comes first and has its own brief:
`docs/CELLULAR_VIZ_BRIEF_BEAT_SERVER.md` (tasks 1 to 6 are merged;
task 7, the show runs from the Mac, is next). After it:
`docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md`.
`experiments/clock-tracker.js` is closed to changes.
