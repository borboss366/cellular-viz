# Catch-up: what slipped in December, and how to close it

Owner, 25 Dec, on the user's word ("want to fix all that slipping").
**Status: live.** Nothing here is a new feature. It is the list of
things that fell behind while a lot got built fast (Flow Lab's
split and controls, three.js, eight new scenes, the box without its
agent), each with one fix and a way to tell it is closed.

The pattern behind most of them: **work moves faster than what
records and checks it.** The user's words stay in a chat; a merge
goes ahead of a check that was asked for; a copy is made a fifth
time because the shared part was "next".

## The list

| # | What slipped | Evidence | Fix | Issue |
|---|---|---|---|---|
| 1 | The user's rig comments live only in a head's chat | The long session of 24 to 25 Dec has no notes on main; its comments show only as lines in #592, #593, #599 | Package A | new |
| 2 | Briefs for new scenes are outside the repo | #591, #592, #593, #595: "the brief and the plan are in the head's task folder" | Package A | new |
| 3 | Merges ahead of a check that was asked for | #567 and #569 merged before the owner's review and the rig; #508 before the box's result | Package B | new |
| 4 | The box runs old runner code after a merge | `update-runner` is by hand; three pull requests (#568, #572, #578) needed it and nobody can see from the repo whether it ran | Package D | #517 |
| 5 | The three.js plumbing is copied in five scenes | `trackGL` in 42, 43, 44, 46 and 47; the kit was due at the second | Package C | #554 |
| 6 | Scenes pump the whole screen on the beat | The user's finding of 25 Dec; flash notices of 80 to 100 % on 43, 44, 45 | Package E | #598 |
| 7 | Flow Lab has two layouts | fade on fader 4 from the show set, on knob 1 from the sets page | Package E | #579 |
| 8 | The reviewer may be on the builder's model | #592, #593, #595 are signed "Independent review (Claude)"; #595 was built by Claude Code | Package B | new |
| 9 | The open list has drifted again | 17 issues labelled `next`; #517, #518 and #562 look done or overtaken and are open | Package A | (owner) |
| 10 | Rig checks pile up | #521, #522, #523, #588 open; the fluid's hitch fix judged on the Mac's screen, "the look on the wall is still to be seen" | Package F | those |
| 11 | "Would fail" rows nobody reads | 43 and 44 report a frame-time or whole-frame row that would fail, report-only; 43's first frame takes 1.66 s on the box | Package D | new |
| 12 | The Mac's test run is always red | 8 box-only Chromium tests fail on every Mac run (#205), so "8 fail" is read past | Package D | #205 |
| 13 | A builder's server was left open on the home network | a LAN-bound `http.server` from 21 Dec, found and stopped on 24 Dec | Package B | new |
| 14 | Flow Lab's ends were not run on the box after the engine fix | #569 shows the box before the fix and the Mac after | Package D | #526 |

## The packages, in order

Each is small. A and B are words, not code, and take an hour; they
stop the list growing while the rest is done.

### A. Put the words in the repo (the owner and the head, today)

- **The session of 24 to 25 Dec is written down** as
  `notes/mac-session-2026-12-25.md` from the head's own record: one
  line per comment, with the scene, the user's words, and its state
  (built in #N, in progress, not started, his decision needed).
- **A page per scene,** `docs/scenes/<id>.md`, short: the user's
  brief in his words, the plan he OKed, his rulings, and his rig
  comments as they come, each dated. Started for 44, 45, 46 and 47
  from the briefs in the head's task folder; older scenes get one
  the next time they are touched. A scene's pull request names its
  page. No track, artist or people's names, as everywhere.
- **The owner triages the issues:** closes what is done, and `next`
  means "will be started within a week", at most seven at a time.
  The rest go to `later`.

*Closed when:* a new chat with only the repo can say what the user
asked of scene 47 and what he said about it at the rig.

### B. Four rules into `docs/AGENT_MAC_BUILDERS.md` (in this pull request)

1. **What the user says at the rig is in the repo the same day.**
2. **A hold is a label.** When the owner or the user asks for a
   look before the merge, the builder puts `hold` on the pull
   request and says in its first line what it waits for. The user
   sees the label in the list; nobody has to remember.
3. **The reviewer is on another model than the builder, and the
   review says both** in its first line. Built with the `carbon`
   template: reviewed by Claude. Built by Claude Code: reviewed by
   Gemini. A review that cannot say so is not the independent one.
4. **A worker stops what it started.** Servers, tunnels and scratch
   checkouts end with the task, and the report's last lines list
   what is still listening (`lsof -iTCP -sTCP:LISTEN`), or "nothing".
   A test server is bound to 127.0.0.1 unless the task is a phone
   preview.

### C. The three.js kit (#554), one worker

Before any new three.js scene. `experiments/host/three-kit.js`: the
GL tracker, the render target with its checks and fallback, the
final pass, the guard on a late compile, taken from 42 and 43 as
they are. Then 42, 43, 44, 46 and 47 use it, one scene per commit,
each proven by its own stills and gates. The skill's section 1a
points at the kit.

*Closed when:* `function trackGL` appears once in `experiments/`.

### D. The box tells the truth by itself (one worker)

- **The runner updates itself:** when `main` has moved under `qa/`
  or the pages the box serves and the queue is idle, it runs
  `update-runner`, and every result comment says which commit of
  the runner made it. (#517)
- **A busy GPU is "busy, will retry", never a FAIL.** (#144)
- **Box-only tests skip on the Mac** with the reason, so a Mac run
  is green or really red. (#205)
- **Rows that "would fail"** are listed in the result comment under
  their own heading for every scene. For three.js scenes the owner
  proposes: frame time at the default scale is a gate, as for every
  other scene; the user decides.
- **Flow Lab's full ends run** on the box on main, once; and #562
  closed with a line on whether a pixel-measured gate moved after
  #572.

### E. The look rules catch up with the scenes

- **#598:** the measured row for whole-screen brightness on the
  beat, then the audit table of every scene in both sets. The user
  marks each: leave, or rework. #599 (Flow Lab) is the first rework
  and waits for his look.
- **#579:** one layout for Flow Lab; the scene may ask for fader 4
  in its own layout, and the maps in `set.json` go.

### F. One session at the projector (the user, when he has it)

One script, written by the owner when A to E are in, that closes
every open rig check in one evening: the fluid on the wall (hitch,
lock, the ten controls, #579's layout), Lenia's backbeat (#588),
the five weak scenes (#521), fade lag (#522), the scenes changed for
#598, and the new scenes with the highest flash notices first. The
helper's notes go into each scene's page (package A).

## What this brief does not do

No new scene, no new control, no change to a gate's limit. The
clip player, the tags, the Photo Factory, gestures and the spin
recipes wait behind it; they are not slipping, they are not started.
