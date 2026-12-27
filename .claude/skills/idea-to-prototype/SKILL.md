---
name: idea-to-prototype
description: Turn a friend's idea for a visual (words, a picture, a clip) into a playable prototype scene, show it, change it with them, and hand it over. Only in the ideas workspace (docs/IDEAS_WORKSPACE.md), never in a builder's session.
---

# From an idea to a prototype

For the ideas workspace only. If no `CLAUDE.local.md` here and no
`CLAUDE.md` in a folder above says this is it, stop and use `webgl-scene` instead. Read
`docs/IDEAS_WORKSPACE.md` first: it says what you may do and how to talk
to the friend.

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
   If this checkout has a `CLAUDE.local.md`, copy it into the new one.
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
   note that says this is the ideas workspace has them), from its top folder:
   `python3 -m http.server <port> --bind <address>`. One prototype at a
   time on that port; stop your own older server first.
2. Open the link yourself in a muted headless browser. Then give it:
   `http://<address>:<port>/experiments/scene.html?s=<NN-name>&clock=metronome&audio=clock`
3. Say in one message: the link, "press Play", what to look at, and
   which knobs to try. Add a picture if where they read can show one.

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
3. Check what will be public: `git diff --stat origin/main...HEAD` shows
   new files of this idea only, and no names, music or borrowed
   pictures are in them, or in the commit messages.
4. `git push -u origin idea/<name>`. No pull request.
5. Open one issue, "Prototype: <Name>", label `needs-user`: two
   sentences on what it is, the branch, a link to its page and its
   picture on that branch. No names of people.
6. Tell the friend it is with the user now, and that the user decides
   whether and when it becomes a scene. Ask what is next.
