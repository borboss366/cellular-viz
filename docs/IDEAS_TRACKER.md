# My visuals: the friend's tracking page (runbook)

The page the friend uses to keep track of their ideas for visuals: the list, five steps, the clip and stills, what was
said, references with a note on each, the tools they would like, and facts. The brief is
`docs/ideas-workspace/TRACKER_BRIEF.md`; the look and the words are the draft's (branch
`claude/ideas-tracker-draft`), ported, with no web font (the page never touches the internet).

**Built so far: pull request 1.** The server, the page, the data folder, the two keys, references, and the user's
link. Send, Build it and Finished **save** a numbered request in the visual's `visual.json`; nothing is sent to an agent
yet (pull request 2: `update.mjs`, the requests reaching the friend's terminal, the builder's state line). Clips and
stills come in pull request 3.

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
| `terminal`, `checkout`, `hc` | for pull request 2: the friend's terminal's hc name, the checkout it starts in, the path of `hc` | empty, empty, `~/.local/bin/hc` |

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
  visuals/<id>/media/           clips and stills of the builder's versions (from pull request 3)
  trash/<id>/                   what Remove took away, with its note beside it; empty it by hand (it counts toward 5 GB)
```

Every write goes to a temp file and is renamed, so nothing is ever half saved. Limits: 200 MB a file, 5 GB in all,
the bin included (a removed file takes room until the bin is emptied by hand). Pictures JPEG, PNG, WebP, GIF; videos MP4, MOV, WebM, told by their first
bytes, never by their name; no SVG, no HTML, no HEIC (Safari's picker usually hands an iPhone photo over as a JPEG). A video this
browser cannot play (an iPhone's HEVC in Chrome on a laptop, say) is offered as a download; nothing is converted.

## The two links

- **The friend's**: New idea, Build it, Send, "It's finished", references (add, a note, Remove: it asks first and moves
  the file to the bin), the tool checkboxes.
- **The user's**: the same page; a note, "Back to 'your look'", "A real scene". These change the page only; they start
  nothing. "A real scene" is his click, never an agent's.

## Tests

- `node --test qa/runner/test/ideas-tracker.test.mjs`: the parts, and the server over HTTP on 127.0.0.1: one test for
  each refusal (no cookie, a wrong key, Host, Origin, file kinds, sizes, ids, text length), a picture and a video kept
  over a restart, the git-clean fresh run.
- `node tools/ideas-tracker/click-checks.mjs`: the click test on the Mac (a muted headless Chrome of its own): every
  button on both links, 390 and 1280 px, light and dark. The box runs the same checks through Playwright
  (`qa/runner/test/ideas-tracker-click.test.mjs`).
