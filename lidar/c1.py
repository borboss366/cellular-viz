#!/usr/bin/env python3
"""Reads a Slamtec RPLIDAR C1 and prints one JSON line a turn: {"t": seconds, "mm": [500 distances]}, 0 = no return.

    python3 lidar/c1.py [/dev/cu.usbserial-XXXX]      needs pyserial; without a port it takes the only USB serial one

The shape is bodies-scan.mjs's: beam i points at -180 + 0.72 i degrees, counter-clockwise seen from above (the device
counts clockwise, so its angles are turned round here). It asks for the standard scan: request A5 20, a 7-byte
descriptor, then 5 bytes a reading (Slamtec's protocol, sl_lidar_cmd.h in its SDK). 460800 baud is the C1's.
Written without the device: tested against a made-up one (qa/runner/test/lidar-c1.test.mjs). Counts go to stderr.
"""
import glob, json, sys, time

BEAMS, STEP, BAUD = 500, 0.72, 460800
HEAD = bytes((0xA5, 0x5A, 0x05, 0x00, 0x00, 0x40, 0x81))


def nodes(buf):
    """Takes whole readings off the front of buf: (starts a turn, degrees, mm). A byte out of step is skipped."""
    n = len(buf)
    # the two start bits differ, the check bit is 1, the angle is under 360
    good = lambda i: (buf[i] & 1) != ((buf[i] >> 1) & 1) and buf[i + 1] & 1 and ((buf[i + 1] >> 1) | (buf[i + 2] << 7)) < 23040
    out, i = [], 0
    while n - i >= 5:
        if not all(good(j) for j in range(i, min(i + 20, n - 4), 5)):   # this reading and the next three, where they are here
            i += 1
            continue
        a, b = buf[i], buf[i + 1]
        out.append((bool(a & 1), ((b >> 1) | (buf[i + 2] << 7)) / 64.0, (buf[i + 3] | (buf[i + 4] << 8)) / 4.0))
        i += 5
    del buf[:i]
    return out


def scan_of(turn):
    """One turn's readings -> 500 beams: each takes the reading nearest its angle, if one is within a beam and a half."""
    best = [(1.5 * STEP, 0)] * BEAMS
    for deg, mm in turn:
        at = ((180.0 - deg) % 360.0) / STEP       # -deg, counted from -180
        for i in (int(at) - 1, int(at), int(at) + 1, int(at) + 2):
            off = abs(at - i) * STEP
            if off < best[i % BEAMS][0]:
                best[i % BEAMS] = (off, int(round(mm)))
    return [mm for _, mm in best]


def main():
    import serial
    ports = sys.argv[1:] or [p for g in ("/dev/cu.usbserial*", "/dev/cu.SLAB*", "/dev/cu.wchusb*", "/dev/ttyUSB*") for p in glob.glob(g)]
    if len(ports) != 1:
        sys.exit("c1: name the port: " + (", ".join(ports) or "no USB serial port found (ls /dev/cu.*)"))
    s = serial.Serial(ports[0], BAUD, timeout=1)
    try:
        try: s.dtr = False                         # the motor runs with DTR off, as Slamtec's SDK sets it
        except OSError: pass
        s.write(b"\xa5\x25"); time.sleep(0.1); s.reset_input_buffer()
        s.write(b"\xa5\x20")
        buf, end = bytearray(), time.monotonic() + 5
        while HEAD not in buf:
            buf += s.read(max(1, s.in_waiting))
            if time.monotonic() > end:
                sys.exit(f"c1: no scan from {ports[0]} in 5 s (got {bytes(buf[:32]).hex(' ') or 'nothing'})")
        del buf[:buf.index(HEAD) + len(HEAD)]
        turn, count, told = [], 0, time.monotonic()
        while True:
            more = s.read(max(1, s.in_waiting)); now = time.monotonic()
            if not more:
                print("c1: nothing for 1 s", file=sys.stderr, flush=True); continue
            buf += more
            for first, deg, mm in nodes(buf):
                if first and len(turn) > 100:
                    print(json.dumps({"t": round(now, 4), "mm": scan_of(turn)}, separators=(",", ":")), flush=True); count += 1
                if first:
                    turn = []
                turn.append((deg, mm))
            if now - told > 10:
                print(f"c1: {count / (now - told):.1f} turns a second", file=sys.stderr, flush=True); count, told = 0, now
    except (KeyboardInterrupt, BrokenPipeError):
        pass
    finally:
        try: s.write(b"\xa5\x25")
        except Exception: pass


if __name__ == "__main__":
    main()
