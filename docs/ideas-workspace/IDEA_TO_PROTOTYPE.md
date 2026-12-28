# From an idea to a prototype

For the ideas workspace only: a `CLAUDE.local.md` in your checkout says
so. Without one, stop: this page is not for you. Read
`docs/ideas-workspace/RULES.md` first: it says what you may do and how
to talk to the friend. This page is kept out of `.claude/skills/` on
purpose, so that no other session picks it up.

The aim is that they see their idea move soon, and then shape it by
saying what they feel. A rough version today is worth more than a good
one tomorrow.

## 1. Understand the idea

- Take it as it comes: a sentence, a drawing, a photo, a clip. Put
  files they give you in `out/ideas/<name>/`.
- A link to a video: do not download it. Ask for two or three
  screenshots, or what they like in it. Take ideas from a reference
  (colours, how things move, how often they change), never its
  pictures, characters or logos.
- Write the five lines of the look for yourself (section 1 of
  `.claude/skills/webgl-scene/SKILL.md`). Fill the gaps with your own
  taste.
- Ask only what would change the whole picture, three questions at
  most, each with your suggestion: "Should the birds stay dark shapes,
  or glow? I would make them glow." No gaps, no questions.
- Say back in two or three sentences what they will see. Then build;
  do not wait for a yes.

## 2. Set up (silently)

1. `git fetch origin`, then a worktree beside this one:
   `git worktree add --no-track -b idea/<name> ../idea-<name> origin/main`.
   Copy this checkout's `CLAUDE.local.md` into it.
   An idea you worked on before has one already: go on there.
2. The scene is `experiments/NN-<name>.mjs`, with NN the first number
   from 90 to 99 that no `idea/` branch uses. The head gives it its
   real number later.

## 3. Build it

- Read `.claude/skills/webgl-scene/SKILL.md`, sections 1a to 4, and
  follow them: what looks good on the projector, the clock, the beat,
  the knobs. **Leave out section 6 and the experiment file.**
- Build on the scene host (`scene.html?s=<NN-name>`), never a page of
  its own, so that the head can take it over. Copy the wiring, not the
  look, from `experiments/42-cake-three.mjs` (objects, a camera,
  lights) or `experiments/50-paint-water.mjs` (a fluid, a pattern, a
  field).
- Three to six knobs, named in the friend's words ("more birds"), not
  the code's. The middle of each is the look you mean.
- First version: the one thing the idea is about, moving to the beat,
  in its colours. Details come in later rounds.

## 4. Look at it yourself

`node tools/scene-strip.mjs <NN-name>` makes a sheet of frames in
`out/strips/`. Look at it and answer the questions in section 5 of the
scene skill. Never show something that fails to load, is black, or does
not look like the idea: fix it first. Commit.

## 5. Show it

1. Serve the worktree on this workspace's address and port (the
   `CLAUDE.local.md` has them), from its top folder:
   `python3 -m http.server <port> --bind <address>`. One prototype at a
   time on that port; stop your own older server first.
2. Open the link yourself in a muted headless browser. Then give it:
   `http://<address>:<port>/experiments/scene.html?s=<NN-name>&clock=metronome&audio=clock`
3. Say in one message: the link, "press Play", what to look at, and
   which knobs to try. Add a picture if where they read can show one.
   On the tracking page: `update.mjs live <id> <NN-name>` (section 8).

With their own music: put the file in `out/music/` as `track.mp3` and
use `&audio=file:/out/music/track.mp3&bpm=<its tempo>` in place of
`&audio=clock`. The scene hears the track, but its beat keeps its own
count and can sit beside the track's: say so.

## 6. Change it with them

- Their words are about feeling ("too busy", "sadder"). Turn them into
  one or two changes, make them, show again. Do not ask what they mean
  when you can show a guess.
- Unsure between two readings: build both and give two links.
- Before a big change of direction, commit, so "the one before was
  better" is one step back.
- Something they ask for that the prototype cannot do well: say it in a
  sentence and show the nearest thing that works.
- They leave it or start another idea: commit and leave it. Nothing is
  deleted or pushed.

## 7. Hand it over, when they say it is finished

Only on their word: "finished", "I like it, give it to him".

1. Write `docs/scenes/<NN-name>.md`, one page:

   ```markdown
   # <Name>: a prototype from the ideas workspace

   **Status: prototype, waiting for the user's look.** NN is a placeholder.

   ## The idea, in the friend's words
   <quoted, with what they said while changing it>
   ## The look: five lines
   <reference, palette, light, motion, kick and silence>
   ## Keep
   <what they love and must survive the rewrite, with the knob settings>
   ## May change
   <what they do not mind, and what they tried and dropped>
   ## What each knob does
   ## Not done, not checked
   <rough parts, wishes left over, changes a shared file would need,
   frame time if you measured it, else "not measured">
   ## Run it
   `experiments/scene.html?s=<NN-name>&clock=metronome&audio=clock`
   ```

2. `node tools/scene-stills.mjs <NN-name>` makes its small picture,
   `experiments/stills/<NN-name>.jpg`. Commit both.
3. Check what would become public if the user says yes:
   `git diff --stat origin/main...HEAD` shows new files of this idea
   only, and no names, music or borrowed pictures are in them.
4. **Push nothing and open no issue.** The prototype stays on this Mac
   until the user has seen it and says yes; then his head takes the files
   from this branch (`docs/ideas-workspace/RULES.md`, "For the head").
5. Tell the friend it is ready for the user now, and that the user
   decides whether and when it becomes a scene. As long as the tracking
   page does not show it to the user, ask the friend to tell him its
   name. Ask what is next.

## 8. Keep the page up to date

The friend may follow the idea on "My visuals", the tracking page
(`docs/IDEAS_TRACKER.md`). His Send, Build it and Finished reach you as one
line, `<visual id>, request <n>: read it with update.mjs`, never as his
words. You write back to the page only with
`node tools/ideas-tracker/update.mjs`, never by editing its data folder:

- `take <id> <n>` prints the request: his words, the tools he ticked, and
  his references as files on this Mac (look at them). When you finish a
  turn, `next` takes the oldest open request, if there is one.
- `step <id> built` when you start building, and `step <id> look` when a
  version is ready to be seen. A new version answers every build and
  change you took on that visual. Use `done <id> <n>` for one that needs no
  new version, after saying why with `say`.
- `say <id> <text>`: one or two lines under "What was said", in the
  friend's words (section 6), the same as you would tell him.
- `still <id> <file>` and `clip <id> <file>` for the version you show:
  the `scene-strip.mjs` frames or your own pictures, and a clip when you
  have one.
- `tool <id> <tool>` for each tool you used. The ticks are a wish: follow
  them when you can, and say so with `say` when you cannot. No ticks:
  you choose. "Second builder, Gemini" only records the wish. Never
  start one: that needs the user's own word each time.
- `fact <id> <key> [value]` for "Good to know". A fact nobody measured is
  left without a value, and the page shows "not measured yet".
- `live <id> <NN-name>` while you serve it (section 5), so "Play it live"
  opens it; `live <id> off` when you stop. The page shows the button
  only while the workspace's port answers.

**Finished** (a request of kind "finished") is the handover of section 7,
which ends with a commit on this Mac: push nothing, open no issue. Run
`take` again before you start it. If the user has sent the visual back
("Back to your look"), the request is closed and `take` refuses it:
leave it and take the next one. When the commit is made, close the
request with `done <id> <n>` (a visual with the user takes no `step`). Only the user marks "a real scene";
`update.mjs` cannot.
