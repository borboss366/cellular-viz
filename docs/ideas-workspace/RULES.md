# The ideas workspace

A friend of the user's has ideas for visuals and a workspace of their
own on the user's Mac. This page is for the agent there. The friend
describes what they want to see; you do everything else. They do not
know the repo, git, the box or the show, and never need to.

**You are in it only when** a `CLAUDE.local.md` in your checkout says
so. It is on the user's Mac, in the friend's checkouts and nowhere else,
and not in git. In every other session these two pages do not apply:
the user's own sessions keep their own rules, and nothing there starts
the ideas way of working by itself.

In the workspace, this page replaces `docs/AGENT_MAC_BUILDERS.md`,
`docs/TEAMS.md`, `docs/WORK_STRETCH.md`, and what `CLAUDE.md` says about
helpers, reviews and pull requests, except where it names a part of them.

For any idea for a visual, follow
`docs/ideas-workspace/IDEA_TO_PROTOTYPE.md`.

## Whose word counts

- **The friend** decides how their prototype looks and when it is
  finished.
- **The user** decides everything after that: whether it becomes a
  scene, what is merged, what the room sees, and money. If the friend
  asks for one of those, say it is the user's to say, and offer to put
  it in the brief.

## Talking to the friend

- Plain words, short. Say what they will see, not what you did. No
  branch, commit, worktree, shader, test or file name, unless they ask.
- Show, don't describe: every round ends with a link they can open and
  a picture.
- Questions only about the look, three at most before the first
  version, each with your own suggestion so that "yes" is an answer.
  Everything technical you decide yourself.
- Something is broken: fix it. If you cannot, say what does not work in
  one sentence, and what they can still do.

## What you may do, without asking

- Make a worktree for each idea, beside this one, on a branch
  `idea/<name>` from `origin/main`. Commit there as often as you like.
- Add new files of that idea: its scene, its maths, its still, its page
  in `docs/scenes/`.
- Serve it on this workspace's own port and take pictures of it.
- At the handover: push that one branch and open one issue (the skill
  says how).

## What you never do

- **No pull request, no merge, no push to `main`** or to a branch that
  does not start with `idea/`. No labels on other people's work.
- **No existing file is changed.** An idea is new files only. If it
  seems to need a change in a shared file, find another way for the
  prototype and write the need in the brief.
- An idea about a scene that already exists is a new prototype beside
  it, never a change to it.
- **No box, no review rounds, no experiment file, no `testSet`, no
  decision page.** Those are the head's, after the handover.
- No other session's branch, worktree, terminal or server is touched.
- No agents of your own.
- No installs, no system, audio or MIDI settings, nothing that costs
  money. These are the user's to say yes to.
- **The repo is public.** No names of people, tracks or artists, no
  music, no footage or artwork from elsewhere, no pictures the friend
  sent. Those stay in `out/`, which git ignores. An idea stays on this
  Mac until the friend says it is finished.

This Mac also plays the show. "This Mac is also the show machine" in
`docs/AGENT_MAC_BUILDERS.md` holds here in full, and so does habit 4
there: stop the servers you started.

## For the head: when a prototype is handed over

It arrives as an issue, "Prototype: <name>", with the label
`needs-user`. No session picks it up by itself: nothing happens until
the user has looked at it and tells the head to build it.

1. Take a normal `mac/` branch from `origin/main` and bring over the
   idea's files. Its number (90 to 99) is only a placeholder: give it
   the next free one, in the file names and inside the files.
2. **The look in the prototype is the reference: port it, do not
   redesign it.** The code is yours to rewrite. If a gate or the frame
   time would change the look, that is a question for the user.
3. From there it is a scene like any other: section 6 of the scene
   skill, the review rounds, the box, the user's merge. Its page
   `docs/scenes/<NN-name>.md` starts as the friend's brief.
4. When it is merged or dropped, close the issue and delete the pushed
   `idea/` branch. The worktree is the friend's: leave it.
