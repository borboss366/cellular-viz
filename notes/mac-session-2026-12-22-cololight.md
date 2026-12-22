# Mac session 22 Dec: a Cololight PRO test (template)

Results of `tools/lights/cololight-test.mjs` (how to run it: `tools/lights/README.md`). A blank template: fill a copy
during the session. **Never commit the light's IP address, its MAC, its name or serial, or details of the home
network**: write them in a local copy only, or leave them as `<ip>` / `<mac>` when the filled notes are committed.

## The light
| Field | Value |
|---|---|
| Date, time | |
| IP address | `<ip>` (not committed) |
| App / firmware version, if shown | |
| Where it hangs, distance from the Mac | |

## state
`node tools/lights/cololight-test.mjs --host <ip> state`
| Field | Value |
|---|---|
| Answered (yes / timeout / error text) | |
| on, brightness, colour or effect | |
| raw reply (hex; blank out the last 14 bytes, the MAC) | |

## Single commands
| Command | What the light did | Looked right? |
|---|---|---|
| `on` | | |
| `off` | | |
| `bright 25` | | |
| `colour 255 0 0` | | |
| `white` | | |
| `warm` | | |

## rate (dim white 170,170,170 ↔ warm amber 255,140,0, 5 s a step)
Did the 2 Hz step read as a flash? (if yes: stopped there, and why) :
| Step | Sends late by (median / max ms, from the tool) | Kept up? (each change visible, no stalls, no merging) |
|---|---|---|
| 2 Hz | | |
| 5 Hz | | |
| 10 Hz | | |
| 20 Hz | | |
| 30 Hz | | |

**Max rate that keeps up:**

## beat (`--bpm 120 --seconds 20`)
| Field | Value |
|---|---|
| Pulse on the beat, steady? | |
| Missed or doubled pulses | |
| Other BPM tried (≤ 180) | |

## latency
| Field | Value |
|---|---|
| Camera, slow-motion fps | |
| Screen used (and its refresh rate) | |
| Browser | |

| Flip (packet k on the square) | Frames from square change to light change | ms (frames ÷ fps × 1000) |
|---|---|---|
| | | |
| | | |
| | | |
| | | |
| | | |

**Measured lag (median, ms):**
The count is light minus screen: the screen's own lag (the browser's paint and the display, often 1-3 frames at
60 Hz) is not in it, so the light's true lag is at least this.

## Notes
-
