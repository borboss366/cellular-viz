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
