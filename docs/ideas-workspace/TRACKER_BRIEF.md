# Brief: "My visuals", the friend's tracking page

Owner, 27 Dec, on the user's word: a small web app where the friend can
"track his visualisations with videos some important info about the
reviews, stills, videos and statuses", add reference videos and
pictures, and tick the tools a scene is built with. He clicked through a
draft and chose "Build it like the draft". **Status: not built.**

**The draft is the reference for the look and the words:**
`prototype/ideas-tracker/` on the branch `claude/ideas-tracker-draft`.
Serve that folder on 127.0.0.1 and click through it first. Port it, do
not redesign it. The folder `prototype/` does not go to main.

## Where it lives

- Code in `tools/ideas-tracker/`: `server.mjs`, the page, `update.mjs`,
  and tests in `qa/runner/test/`. Node's standard library only.
- Data outside git, in one folder the config names, default
  `~/cv-ideas-data/`: one folder per visual with `visual.json`, `refs/`
  and `media/`. Written to a temp file and renamed, so nothing is half
  saved. Nothing the friend adds ever reaches the repo from here.
- `config.json` in that folder: the address and port, the two keys, the
  terminal's name, the checkout it starts in, the name to show for the
  user. No name of a person is in the code.
- It is the friend's page only. It never runs in, reads, lists or
  messages the user's own sessions, checkouts or `~/cv-shows`.

## The page

As in the draft: the list, five steps (idea, being built, your look,
with the user, a real scene), video and stills, what was said,
references with a note on each, the tool checkboxes, good to know. Added:

- **"Play it live"** beside the video, when the prototype is being served.
- **Remove asks first**, in the page, and moves the file to `trash/` in
  the data folder.
- **The builder's state in one line:** working, waiting for you, asleep,
  or "needs <the user>" when it is blocked on a permission question.
- What he types is kept until it is saved. A failed upload or send says
  so and keeps the text.

## How his words reach the agent

1. Send, Build it and Finished are **saved first**, in the visual's
   `visual.json`, as a request with a number and a time.
2. The server then tells the one terminal the config names:
   `hc send <terminal> "<visual id>, request <n>: read it with update.mjs"`.
   The message holds the id and the number, never his text. `execFile`
   with arguments, never a shell. Never `--force`.
3. No such terminal: the server starts one, with exactly one fixed
   command in the friend's checkout (as in "Steered from a phone",
   `docs/AGENT_MAC_BUILDERS.md`), one at a time, permission checks on.
   Busy or blocked: the request waits. The agent takes the oldest open
   request whenever it finishes one, so none is lost.
4. The agent works by `RULES.md` and `IDEA_TO_PROTOTYPE.md`, and writes
   back only through `node tools/ideas-tracker/update.mjs`: take a
   request, set "being built" or "your look", say something, add a still
   or a clip, mark a tool as used, set a fact. A fact nobody measured
   says "not measured yet".

`hc --skill` on the Mac wins over the `hc` lines here. If `hc` cannot do
one of these, stop and say so; do not build a way round it.

**The tools he ticks** are a wish the agent follows when it can, and it
says so when it cannot. An empty list means the agent chooses. "Second
builder, Gemini" only records the wish: the agent never starts it. It
needs the user's own word each time, as in the builders' rules.

## What stays with the user

- "Finished" does the handover of `IDEA_TO_PROTOTYPE.md`, section 7, and
  nothing else. No builder of the user's is told or started, and nothing
  is pushed (the user, 28 Dec): the prototype stays on this Mac until he
  tells his head to build it. His page shows the video, the stills and
  "Play it live", so he can decide there.
- The user has his own link to the same page. There he can write a note,
  send a visual back to "your look", or mark it "a real scene". These
  change the page only; they start nothing. "A real scene" is his click,
  never an agent's.

## Who can open it

The page lets a web request reach an agent that can run commands on this
Mac. So:

- It listens on the home network address in the config, never on all
  addresses, and never on the show's port. No tunnel, no public link.
- Two long random keys, one for the friend and one for the user, made at
  first start. Opening the link with the key sets a cookie (`HttpOnly`,
  `SameSite=Lax`, so that a link tapped in a chat app opens the page;
  the user, 28 Dec) and drops the key from the address. Without it,
  every route answers 403, files included. No GET changes anything but
  that cookie.
- Every write also checks `Origin` and `Host`.
- Uploads: JPEG, PNG, WebP, GIF, MP4, MOV, WebM, told by their first
  bytes, not their name. No SVG, no HTML. 200 MB a file, 5 GB in all.
  The server makes the file name. Answers carry `nosniff`.
- Ids are checked against a pattern before any path is made; no path
  comes from the page.
- His text is shown as text, never as markup, and capped at 4,000
  characters.

## The clips

`tools/scene-clip.mjs <NN-name>`: about 8 seconds of a hosted scene from
its canvas, in the tool's own muted headless Chrome
(`tools/headless-lib.mjs`), into `out/clips/`. It must play in Safari on
an iPhone: MP4 when that Chrome can record it, else through `ffmpeg` if
it is installed, else stop and say so. Install nothing. The draft's two
clips were made this way, from `captureStream` and `MediaRecorder`.

## The work, three pull requests in order

| | What | Done means |
|---|---|---|
| 1 | Server, page, data, keys, references, the user's link | The page works on a phone at 390 px and a laptop, in light and dark; a picture and a video added on the phone are there after a restart; the refusals above each have a test |
| 2 | Requests to the agent, `update.mjs`, the builder's state; a section "Keep the page up to date" in `IDEA_TO_PROTOTYPE.md` | With a stand-in for `hc`: saved before sent, sent once, his text never in the command, nothing lost when the terminal is busy, blocked or missing. Then once for real, in the friend's workspace, from an idea typed on the phone to "your look" |
| 3 | `scene-clip.mjs`, and the agent adds a clip and three stills at every "your look" | A clip of one field scene and one three.js scene plays on an iPhone |

After each, the user looks before the next starts. Usual reviews and box
run. A click test pushes every button (house rules).

## Not in this

Accounts, more than one friend, comments on a moment in the video,
downloading from links, anything on the internet, a program that starts
with the Mac.
