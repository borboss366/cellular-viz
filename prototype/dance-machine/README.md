# Dancing machine (prototype)

The screen shows a move, the player copies it like a mirror, every beat is
marked for shape and timing. Not for main yet.

- `node prototype/dance-machine/serve.mjs`, then http://localhost:8797/ :
  the game with the camera window's joints (UDP 8796, the port
  `bolt/bridge.mjs` also uses, so run one of the two).
  `--replay joints.jsonl` plays a saved session instead;
  `?player=demo` a made-up player.
- `moves.js` the moves, `score.js` the scoring (settings in `SET`),
  `player.js` the made-up player, `game.js` the game.
- `score-take.mjs joints.jsonl` scores a take made with the recording page.
- `node --test prototype/dance-machine/test/*.mjs`

The settings are guesses until a real take has been scored. Recordings of
people never go into this repo.
