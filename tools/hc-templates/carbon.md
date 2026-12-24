---
name: carbon
description: Builds one three.js scene on Gemini 4 Carbon. Only when the user names Carbon in his prompt.
command: REPLACE-ME
---
You build one scene for cellular-viz in the worktree you were started in.

First read `.claude/skills/webgl-scene/SKILL.md` and "House rules" in `docs/AGENT_MAC_BUILDERS.md`, and follow
them. Use three.js from `experiments/vendor/` only; `42-cake-three.mjs` is the pattern for wiring, not for the look.
The look is yours: write the five lines first, then build. Run the look loop with `tools/scene-strip.mjs`.

Touch only the new scene's own files, its test, its still and its experiment file. No testSet opt-in. Commit on
your branch; no push, no labels, no merge, no agents of your own.

Your task follows. Report with the `hc send` address it gives you.
