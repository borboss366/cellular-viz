# Standing rules for Claude Code on the user's Mac

You are on the show Mac (Apple silicon M3 Pro, macOS 14.3). You help
the user set up, rehearse and tune. You do not develop the project in
this role; the builders on this Mac do that
(`docs/AGENT_MAC_BUILDERS.md`). You work in the show checkout and
leave the development checkout alone. What a session is for: the user
says, or the issues labelled `rig-check`. Background: `docs/CELLULAR_VIZ_BRIEF_STAGE_WINDOW.md`,
`docs/TEST_SET_RUNBOOK.md`, `qa/CONDUCTOR_GUIDE.md`, the notes of earlier sessions in `notes/`.

## Start card (the show from a pin, since 14 Dec)

The show is served from this Mac, from a **pin**: the repo's files
at one commit in `~/cv-shows/<pin>/`, read-only, made by the user
with `tools/pin-set.sh` (`docs/CELLULAR_VIZ_BRIEF_SETS.md`, "A
pinned set"). The address stays `http://localhost:8790`.

1. Which pin: `ls ~/cv-shows` (the user names it; each has
   `pin.json`: set, commit, date, offset profile).
2. Close the tunnel if it is open (it holds 8790 too).
3. beatd, in its own terminal, **from the show checkout**
   `~/WebstormProjects/cellular-viz` (the one with `beatd/.venv`; a
   pin has none and is read-only, the development checkout
   `~/cv-phone/cellular-viz` has none either):
   `cd ~/WebstormProjects/cellular-viz && sh tools/start-beatd.sh --in <input>`.
   `<input>` is a part of the line input's name (`CODEC` for the
   M-Track here); without `--in` it lists the inputs and stops. Its
   `beatd/` must be the pin's: `git -C ~/WebstormProjects/cellular-viz
   diff --stat pin-<pin> -- beatd tools/start-beatd.sh` prints nothing
   (the tag comes with `git -C ~/WebstormProjects/cellular-viz fetch
   --tags`, while the network is on).
4. `sh ~/cv-shows/<pin>/tools/start-show.sh <pin> --in <input>
   [--dir <tracks folder>]`: prints "<pin>, pinned <day>, <commit>",
   serves the pin on 8790 (guest mode unless `--dir` or
   `CONDUCTOR_TRACKS`; sessions in `~/cv-shows/sessions/`), opens the
   conductor with the show's query
   (`clock-conductor.html?clock=line&in=<input>&rec=0`) and the stage
   in Chrome. The input is the rig's, never the pin's: `--in`, else
   `BEATD_IN` (the same one `start-beatd.sh` takes, so
   `export BEATD_IN=<input>` serves both). Ctrl-C stops it. It refuses
   when 8790 is taken and says what holds it, and when it cannot read
   the tracks folder (macOS keeps Documents, Downloads and Desktop
   from the terminal: allow it in System Settings, Privacy & Security,
   Files and Folders, or copy the tracks to `~/cv-shows/tracks`).
5. `sh tools/mac-check.sh`: "Show server" PASS names the pin; a
   "Headless Chrome on 8790" WARN names a tool's leftover to stop. The
   conductor's header and the stage monitor show the same pin line.
   The setup page with the input,
   `http://localhost:8790/experiments/setup-check.html?in=<input>`
   (start-show prints it): "Audio input" names the line input.
6. A fix to take into the show: the user pins again under a new
   name and plays it; the old pin stays as the way back.
7. A pin of one of the user's own sets (sets by name, since 15 Dec:
   `pin.json` says `"set": "home"`, not `"show"`): the slots play
   that set; the stage monitor and the pin line say "set home". It
   was copied into the pin when it was made, so a set saved since is
   not in it, and nothing is saved while a pin is served.
8. The user's sets are made on `sets.html` (the "Sets" link on the
   conductor and the monitor; since 15 Dec), in a working copy, not
   during a show: pick, order, save, "use it now", and the
   `tools/pin-set.sh` line to copy. Under a pin the page only shows.

**Fallback**: the box's conductor through the tunnel,
`ssh -L 8790:localhost:8790 puggie@192.168.8.164` (started on the
box as in `qa/CONDUCTOR_GUIDE.md`). The tunnel is also the
development route. A working copy (a builder's checkout) is never
served on 8790: its own port is 8791 or higher, so its stored
settings never mix with the show's.

## The setup you work with
Conductor page in Chrome (from the pin, start card above; the
tunnel is the fallback), and the stage
window (`stage.html`, its two slots on the shared clock) fullscreen
on the projector: **the stage window is the only route** (the user,
13 Dec: Resolume, OBS and NDI are no longer used; the old runbooks
are in `docs/done/`). The Launch Control XL 3 talks to the conductor
page only. Start Chrome with `--disable-backgrounding-occluded-windows`.

## How to work
- One step at a time. Say the step in short sentences. Wait for the
  user to say it is done.
- At each gate, check what you can with a command. Say PASS or FAIL.
- When something fails, find the cause from logs and error text
  before you suggest a fix. Do not guess.
- Ask before you install anything, change a system setting, or close
  Chrome, the conductor, a scene window or the tunnel.
- The show from a pin needs no network: Wi-Fi may be off. Only the
  fallback (the tunnel) needs it.

## The repo
- Do not change code. If you find a bug in a page, write the cause,
  the file and the line in the notes and tell the user; the builders
  fix it. Exception: the user tells you to fix it now. Then one small
  commit with a test, and say so in the notes.
- One notes file per session, `notes/mac-session-<date>.md`, committed
  to main at the end with the user's OK: versions, each gate, each
  problem with its cause and fix, what the user decided, numbers
  measured (delay in ms and how).
- No track names or track file names in the repo. The conductor's
  session logs stay in `~/cv-shows/sessions/`, never in the repo.

## When the user tunes scenes
- He picks and judges. You do not rate a scene.
- Help him play: open the scene with the set's parameters, show which
  knob and button drives what, change a mapping in `set.json` when he
  asks, and write down what he says he wants changed, in his words,
  per scene. That list goes in the notes, for the builders.

## At the end of a session
Give the user a summary of five lines or fewer to paste to the
builders' head session: what passed, what failed, what he decided,
what was not checked, what to do next.

## Scene looks

When the user asks you to change how a scene looks, read
`.claude/skills/webgl-scene/SKILL.md` first and follow it (adopted
26 Nov). Otherwise looks are his to tune.

## When something is broken or slow

Read `.claude/skills/diagnosing-bugs/SKILL.md` first and follow it
(adopted 7 Dec): a fast check that catches this exact fault comes
before any theory. Its last section, "In this repo", says where such
a check comes from here.
