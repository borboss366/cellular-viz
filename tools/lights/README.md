# tools/lights: a Cololight PRO by hand

- `cololight.mjs`: a small client for a Cololight PRO (the hexagon) over UDP port 8900, with pycololight 3.0.0's
  protocol (`client.py`). One socket for the client's life. It holds `on(b)`, `off(b)`, `colour(r, g, b)`,
  `state()` and `close()`, the pure packet builders, the flash cap and a drift-free schedule. The lights output
  will import this module.
- `cololight-test.mjs`: the CLI below.
- Results go in `notes/mac-session-2026-12-22-cololight.md` (a template). Never commit the light's IP, its MAC, its
  name or serial, or details of the network.

The whole light shows one colour: there is no per-panel control. There is no brightness command of its own either:
brightness is the last byte of the on command.

## Run

```sh
node tools/lights/cololight-test.mjs --host <ip> state           # on, brightness, colour, and the raw reply
node tools/lights/cololight-test.mjs --host <ip> on [b]          # b 1-100, default 100
node tools/lights/cololight-test.mjs --host <ip> off
node tools/lights/cololight-test.mjs --host <ip> bright <1-100>
node tools/lights/cololight-test.mjs --host <ip> colour r g b    # 0-255 each
node tools/lights/cololight-test.mjs --host <ip> white | warm    # 255,255,255 | 255,140,0
node tools/lights/cololight-test.mjs --host <ip> rate            # 2, 5, 10, 20, 30 Hz, 5 s each (--hz, --step-seconds)
node tools/lights/cololight-test.mjs --host <ip> beat --bpm 120 --seconds 20
node tools/lights/cololight-test.mjs --host <ip> latency         # page on http://127.0.0.1:8792/ (--port 8793 or 0)
```

`--verbose` prints each packet's bytes; `--port-light` changes the light's port (8900).

- **rate** alternates dim white 170,170,170 and warm amber 255,140,0, two colours matched in brightness. It prints
  each step as it starts, and how late the Mac's sends were, so a slow Mac is not taken for a slow light. Watch for
  the step where the light stops showing each change.
- **beat** sets brightness 100 on each beat and 25 150 ms later (or half a beat, if that is shorter).
- **latency** serves a page with a big square. Each second the tool sends one packet (the light goes white or deep
  red) and, in the same tick, flips the square (white or black, numbered). Film the screen and the light together
  in slow motion and count the frames from the square changing to the light changing. The screen's own lag is not
  in the count, so the light's real lag is at least that number.
- rate, beat and latency read the light's state first. They put it back when they end or on Ctrl+C. A second
  Ctrl+C leaves at once.
  - A Ctrl+C before the first test packet leaves the light untouched.
  - A light that reported brightness 0 while on goes back on at 1, the lowest the on command takes.
  - A light that did not answer is left steady warm at 100.
- Each step, and the beat run, lasts its whole time: the last pulse is held to the end of its period.

## Safety: the flash cap

The user's rule (22 Dec) is to cap anything that fully flashes at 3 Hz. A state's luminance is its brightness/100
times the sRGB relative luminance of its colour; off is 0. A change between two states is a **full flash** when the
darker state is below 80 % of the brighter. Examples:
- on/off is a full flash.
- The beat's 100 → 25 is a full flash.
- White ↔ amber is a full flash (ratio 0.40).
- The rate pair is not (both ≈ 0.40, matched by sRGB maths, not measured on the light).

`assertFlashRate` in `cololight.mjs` refuses a full flash that repeats more than 3 times a second. Every scheduled
command calls it before its first packet, and no flag skips it. So `beat` takes at most 180 BPM. A one-line
photosensitivity warning is printed before rate, beat and latency. Rate also says that its pair is matched by maths,
not measured: if the 2 Hz step reads as a flash, stop it.

## Tests

`node --test qa/runner/test/cololight.test.mjs`. It checks the packet bytes, the counter, the state parse (on made-up
replies), the cap, the schedule, and the latency page. It talks only to a fake light on 127.0.0.1.
