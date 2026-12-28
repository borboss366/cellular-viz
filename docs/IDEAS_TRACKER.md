# My visuals: the friend's tracking page (runbook)

The page the friend uses to keep track of their ideas for visuals: the list, five steps, the clip and stills, what was
said, references with a note on each, the tools they would like, and facts. The brief is
`docs/ideas-workspace/TRACKER_BRIEF.md`; the look and the words are the draft's (branch
`claude/ideas-tracker-draft`), ported, with no web font (the page never touches the internet).

**Built so far: pull requests 1 and 2.** The server, the page, the data folder, the keys, references and the user's
link (1). Then (2): Send, Build it and Finished save a numbered request in the visual's `visual.json`, and only then tell
the friend's builder through hc; the builder writes back with `update.mjs`; the builder's state in one line; "Play
it live". The page fetches its state every 5 s while it is seen. The clip maker comes in pull request 3.

## Start it

By hand, from the friend's checkout, in an hc terminal (the user, 27 Dec). It is never started from the user's own
checkouts, never in `~/cv-shows`, and nothing starts it with the Mac:

```sh
cd <the friend's checkout>
hc run --bg --name ideas-page "zsh -lic 'node tools/ideas-tracker/server.mjs'"
hc read ideas-page            # the two links
```

`node tools/ideas-tracker/server.mjs [--data <folder>] [--port <n>]` runs it in the foreground; Ctrl-C stops it.
`hc kill ideas-page` stops it in an hc terminal.

**The first start** makes the data folder (`~/cv-ideas-data/` unless `--data` names another), writes
`config.json` there with two new long random keys, listens on 127.0.0.1, and prints two links: the friend's and the
user's. To open the page from a phone, put this Mac's home network address in `address` and start it again.

## The config: `<data folder>/config.json`

| Field | What | First start |
|---|---|---|
| `address` | the one IP address it listens on; never one that means all of them (`0.0.0.0`, `::` in any spelling), never a name | `127.0.0.1` |
| `port` | not the show's port, not 8801 or 8802 (the phone clones') | `8830` |
| `keys.friend`, `keys.user` | the two links' keys; a new key means a new link | random, 43 characters |
| `userName` | the name the page shows for the user ("With …", "give it to …"); empty: "the owner" | empty |
| `keys.agent` | the builder's key for `update.mjs` (a header, never a link: it opens no page) | random; added once to a config from pull request 1, whose two links stay as they were |
| `terminal`, `checkout`, `hc` | the friend's builder: its hc terminal's name (1-32 of a-z 0-9 - _), the checkout it starts in, the path of `hc`. Empty terminal or checkout: requests are saved, nothing is sent, the line says "not set up" | empty, empty, `~/.local/bin/hc` |
| `playPort` | the workspace's own port (its `CLAUDE.local.md`), where the builder serves a prototype: "Play it live" links there while it answers. Not the show's, a phone clone's or this page's; 0: none | `0` |

The links carry the keys: they go to the friend and the user only, never into the repo, an issue or a chat with others.
Opening a link sets a cookie (`HttpOnly`, `SameSite=Lax`) and drops the key from the address; after that the page
opens by itself in that browser: from a bookmark, and from a link tapped in a chat app or on another site (that is
what Lax allows; the user, 28 Dec). Writes are still guarded by the `Origin` and `Host` checks, and no GET changes
anything but that cookie. A browser that never opened the long link gets a page saying to open it once.

## The data folder

Outside git, on purpose: nothing the friend adds may reach the public repo. The server refuses a data folder inside a
git checkout, and a test proves a fresh run leaves its checkout's `git status` clean.

```
~/cv-ideas-data/
  config.json
  visuals/<id>/visual.json      the visual: name, step, what was said, references, tools, facts, requests
  visuals/<id>/refs/            the friend's pictures and videos (names made by the server)
  visuals/<id>/media/           clips and stills of the builder's versions (update.mjs; a replaced clip goes to the bin)
  trash/<id>/                   what Remove took away, with its note beside it; empty it by hand (it counts toward 5 GB)
```

Every write goes to a temp file and is renamed, so nothing is ever half saved. Limits: 200 MB a file, 5 GB in all,
the bin included (a removed file takes room until the bin is emptied by hand). Pictures JPEG, PNG, WebP, GIF; videos MP4, MOV, WebM, told by their first
bytes, never by their name; no SVG, no HTML, no HEIC (Safari's picker usually hands an iPhone photo over as a JPEG). A video this
browser cannot play (an iPhone's HEVC in Chrome on a laptop, say) is offered as a download; nothing is converted.

## How a request reaches the builder

1. Send, Build it and Finished are saved first, as a request with a number and a time.
2. The server asks hc for the terminal's state, `hc get <terminal> --json`, and then:
   - idle or done: `hc send <terminal> "<id>, request <n>: read it with update.mjs"`;
   - no such terminal (or it finished): `hc run --bg --no-parent --name <terminal> --cwd <checkout> claude "<the same
     line>"`, the line being its first task (`hc --skill`: a send to an agent that is still starting can be lost);
   - working, blocked or in error: nothing. The request waits; the server tries again every 30 s, and the builder
     takes the oldest open request itself (`update.mjs next`) whenever it finishes one.
   Every call is `execFile` with arguments, never a shell, never `--force`; his words are never in it. A request is
   handed to hc at most once (marked before the call); only a refusal hc gives before typing anything (blocked, no such
   terminal) frees it again.
3. The builder works by `docs/ideas-workspace/RULES.md` and `IDEA_TO_PROTOTYPE.md` (section 8, "Keep the page up to
   date") and writes back only with `node tools/ideas-tracker/update.mjs`, which talks to this server with
   `keys.agent`: the server stays the one writer, and a still or a clip gets the same checks as the friend's uploads.

The line under "My visuals" says what hc says of the terminal: working, waiting for you, asleep (no terminal: a request
starts one), or "needs <the user>" when it is blocked on a permission question or in error. To look yourself:
`hc get <terminal>`, `hc read <terminal>`.

A build or a change not answered yet keeps "It's finished" off, on the page and in the server. "Back to 'your look'"
on the user's link closes the open Finished request; the builder never takes a closed one. Finished is the handover of
`IDEA_TO_PROTOTYPE.md`, section 7, which ends with a commit on this Mac: nothing is pushed (#673).

## The two links

- **The friend's**: New idea, Build it, Send, "It's finished", references (add, a note, Remove: it asks first and moves
  the file to the bin), the tool checkboxes.
- **The user's**: the same page; a note, "Back to 'your look'", "A real scene". These change the page only; they start
  nothing. "A real scene" is his click, never an agent's.

## Tests

- `node --test qa/runner/test/ideas-tracker.test.mjs`: the parts, and the server over HTTP on 127.0.0.1: one test for
  each refusal (no cookie, a wrong key, Host, Origin, file kinds, sizes, ids, text length), a picture and a video kept
  over a restart, the git-clean fresh run.
- `node --test qa/runner/test/ideas-tracker-builder.test.mjs`: the requests, hc and `update.mjs`, with a stand-in for
  hc (no real terminal is started or typed into): saved before sent, sent once, his words in no argument, nothing lost
  when the terminal is busy, blocked or missing, one terminal started at a time, the state line, every `update.mjs`
  command and its refusals, "Play it live", and the whole story (idea to a real scene, sent back once on the way).
- `node tools/ideas-tracker/click-checks.mjs`: the click test on the Mac (a muted headless Chrome of its own): every
  button on both links, 390 and 1280 px, light and dark, the page fetching what the builder changed while words are
  typed and a clip plays, and the whole story in the page's own words on both links. The box runs the same checks
  through Playwright (`qa/runner/test/ideas-tracker-click.test.mjs`).
