# The Bolt's camera window and dance.sh, on the Mac

The Femto Bolt's side of the Flow Lab dancer: picture, skeletons and silhouette from the camera, sent to `../bridge.mjs`.
Source only. It runs from `~/femto-bolt/live`, not from here.

| File | What it does |
|---|---|
| `bolt_stream.cpp` | Reads depth and infrared from the camera and hands them to the viewer over a Unix socket. The only part that runs as root. |
| `viewer.swift` | The camera window. Finds people with Apple Vision (19 joints), cuts out their silhouettes, each at its own distance, sends both to UDP 127.0.0.1:8796, saves the joints. |
| `start.sh` | Camera and window alone: `start.sh [5\|15\|25\|30] [--save-far]` |
| `dance.sh` | Everything: bridge, scene full screen in a Chrome of its own, small camera window. `--video [5-90]` also records the scene, `--people 1-6` starts that only once so many people stand there, `--music [input]` lets the scene follow music through a microphone or other sound input, `--no-sound` leaves the sound out of the video. |
| `video.mjs`, `start-rule.mjs` | The recorder behind `--video`, and when it starts. |
| `music.mjs` | Behind `--music`. |
| `build.sh` | Builds the two programs. |
| `analyse.py`, `deep.py` | How well a saved dance was followed. `deep.py` needs numpy. |
| `test_analyse.py` | Checks `analyse.py` on a made-up dance. |

## Needs

- An Apple Silicon Mac with Xcode's command line tools, Node 22 or newer, Google Chrome. `--music` needs python3. ffmpeg is used for the video if it is there.
- `~/femto-bolt/depth`: OrbbecSDK v2 built for macOS with a depth engine (`OrbbecSDK_v2/`, `build/`). Not in this repository.
- `~/femto-bolt/flow`: a checkout of this repository (`experiments/`, `bolt/`), for the bridge and the scene.

## Build and run

    mkdir -p ~/femto-bolt/live && cp bolt/mac/* ~/femto-bolt/live/
    ~/femto-bolt/live/build.sh
    ~/femto-bolt/live/dance.sh

The camera needs the Mac's password (sudo). Stop with Cmd+Q in the scene or Ctrl+C in the Terminal.

Joints, logs, videos and the raw pictures of `--save-far` stay on the Mac, under `~/femto-bolt/live`. They don't belong in this repository.
