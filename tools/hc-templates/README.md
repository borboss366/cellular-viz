# herdr-core templates

Roles a head can start with `hc run <name> "<task>"`. herdr-core reads
them from `~/.config/herdr-core/templates/`, not from here; this folder
is where they are kept and changed.

To install or update one on the Mac:

    mkdir -p ~/.config/herdr-core/templates
    cp tools/hc-templates/reviewer.md ~/.config/herdr-core/templates/
    hc templates

`reviewer.md` has `command: REPLACE-ME`. After copying, the user puts
there the command that starts his reviewing agent interactively on
the model he chose (10 Dec: Gemini 4 Neon). The command is his
machine's and his account's, so it is not written in the repo.

`drafter.md` is installed the same way and has the same
`command: REPLACE-ME`. It runs on the user's Antigravity CLI (`agy`),
whose built-in image generator draws the frames (a Nano Banana model;
which one is the CLI's choice, `--model` only picks the agent that
briefs it). So its command is the reviewer's: the user copies that
line. A head starts it with

    hc run --bg --name drafts-<scene> --cwd <its clone> drafter "<task>"

and the task names the job (describe a reference, or draw style
frames), the folder under `out/` for the results, and the address
to report to.

`carbon.md` builds one three.js scene on Gemini 4 Carbon, and only
when the user names Carbon in his prompt (24 Dec; the rules are in
`docs/AGENT_MAC_BUILDERS.md`, "Head and workers"). It is installed the
same way, with `command: REPLACE-ME`; the installed command is the
reviewer's line with only the model changed to Carbon's. It commits on
its branch and does not push: the head checks the work and opens the
pull request. A head starts it with

    hc run --bg --name <scene> --cwd <its worktree> carbon "<task>"

A reference for job A is a folder of frames. They come from
`tools/fetch-reference.sh <link> <scene>` (the user's decision of
11 Dec: a tool fetches, so he does not have to), or from files the
user put in `out/drafts/<scene>/ref/` himself. The rules for the
tool are in `docs/AGENT_MAC_BUILDERS.md`, "A reference from a
link". Nothing fetched is ever committed.
