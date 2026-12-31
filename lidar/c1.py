#!/usr/bin/env python3
"""Reads a Slamtec RPLIDAR (C1, or an A1/A2/A3/S-series) and prints one JSON line a turn: {"t": seconds, "mm": [500
distances]}, 0 = no return.

    python3 lidar/c1.py [/dev/cu.usbserial-XXXX] [--baud N]     needs pyserial; without a port it takes the only USB one

On connect it finds the speed (BAUDS in turn, or --baud) by asking for the device info, prints the model, firmware and
hardware (never the serial number), asks for health, starts the motor the way Slamtec's SDK does for that model
(rplidar_sdk sl_lidar_driver.cpp: DTR off for all; for model major 2..5 the PWM command if the accessory board says it
drives the motor; for major 6 and up the motor speed command), then asks for the plain standard scan every model has.
Speeds from the SDK's ultra_simple: A1 115200, A2M8 115200, A2M7/A2M12/A3/S1 256000, S2/S3 1000000; the C1 460800.

The shape is bodies-scan.mjs's: beam i points at -180 + 0.72 i degrees, counter-clockwise seen from above (the device
counts clockwise, so its angles are turned round here). It asks for the standard scan: request A5 20, a 7-byte
descriptor, then 5 bytes a reading (Slamtec's protocol, sl_lidar_cmd.h in its SDK). 460800 baud is the C1's.
Written without the device: tested against a made-up one (qa/runner/test/lidar-c1.test.mjs). Counts go to stderr.
"""
import glob, json, sys, time

BEAMS, STEP, BAUD = 500, 0.72, 460800
BAUDS = (460800, 115200, 256000, 1000000)
HEAD = bytes((0xA5, 0x5A, 0x05, 0x00, 0x00, 0x40, 0x81))
INFO_HEAD = bytes((0xA5, 0x5A, 0x14, 0x00, 0x00, 0x00, 0x04))      # GET_INFO 0x50: 20 bytes, answer type 0x04
HEALTH_HEAD = bytes((0xA5, 0x5A, 0x03, 0x00, 0x00, 0x00, 0x06))    # GET_HEALTH 0x52: 3 bytes, answer type 0x06
ACC_HEAD = bytes((0xA5, 0x5A, 0x04, 0x00, 0x00, 0x00, 0xFF))       # GET_ACC_BOARD_FLAG 0xFF: 4 bytes
PWM = 660


def packet(cmd, payload=b""):
    """A request with a payload: A5 cmd size payload checksum (XOR of all bytes before it)."""
    out = bytes((0xA5, cmd, len(payload))) + payload
    c = 0
    for b in out:
        c ^= b
    return out + bytes((c,))


def model_name(model):
    """The model byte as the SDK reads it: major = model >> 4 (1..3 A-series, 4..5 C, 6..8 S, 9.. T)."""
    major, minor = model >> 4, model & 15
    if major < 4:
        return f"A{major}M{minor}"
    if major < 6:
        return f"C{major - 3}M{minor} (C series)"
    if major < 9:
        return f"S{major - 5}M{minor} (S series)"
    return f"T{major - 8}M{minor} (T series)"


def parse_info(b):
    """20 bytes -> (model, 'fw a.bb', hardware); the serial number is not kept."""
    fw = b[1] | (b[2] << 8)
    return b[0], f"{fw >> 8}.{fw & 255:02d}", b[3]


def parse_health(b):
    """3 bytes -> (status 0 good / 1 warning / 2 error, error code)."""
    return b[0], b[1] | (b[2] << 8)


def answer(s, head, size, wait=1.0):
    """Reads until head and size bytes after it arrive, or None after wait seconds."""
    buf, end = bytearray(), time.monotonic() + wait
    while time.monotonic() < end:
        buf += s.read(max(1, s.in_waiting))
        i = buf.find(head)
        if i >= 0 and len(buf) >= i + len(head) + size:
            return bytes(buf[i + len(head): i + len(head) + size])
    return None


def connect(open_port, port, bauds):
    """Tries each speed: stop, flush, ask for the info. -> (serial, baud, info) or (None, None, None)."""
    for baud in bauds:
        s = open_port(port, baud)
        try:
            s.dtr = False
        except (OSError, AttributeError):
            pass
        s.write(b"\xa5\x25"); time.sleep(0.05); s.reset_input_buffer()
        s.write(b"\xa5\x50")
        got = answer(s, INFO_HEAD, 20)
        if got:
            return s, baud, parse_info(got)
        s.close()
    return None, None, None


def start_motor(s, model):
    """As the SDK: DTR off (done at connect); major 2..5 the PWM command if the board drives the motor; 6+ the speed command."""
    major = model >> 4
    if 2 <= major < 6:
        s.write(packet(0xFF, b"\x00\x00\x00\x00"))
        flag = answer(s, ACC_HEAD, 4, 0.5)
        if flag and flag[0] & 1:
            s.write(packet(0xF0, bytes((PWM & 255, PWM >> 8)))); time.sleep(0.01)
            return "the PWM command"
        return "DTR (no motor board)"
    if major >= 6:
        s.write(packet(0xA8, bytes((600 & 255, 600 >> 8)))); time.sleep(0.01)
        return "the motor speed command"
    return "DTR"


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
    args = sys.argv[1:]
    bauds = BAUDS
    if "--baud" in args:
        i = args.index("--baud"); bauds = (int(args[i + 1]),); del args[i:i + 2]
    ports = args or [p for g in ("/dev/cu.usbserial*", "/dev/cu.SLAB*", "/dev/cu.wchusb*", "/dev/ttyUSB*") for p in glob.glob(g)]
    if len(ports) != 1:
        sys.exit("c1: name the port: " + (", ".join(ports) or "no USB serial port found: the cable may carry power only, or the board's driver is missing (ls /dev/cu.*)"))
    s, baud, info = connect(lambda p, b: serial.Serial(p, b, timeout=0.2), ports[0], bauds)
    if not s:
        sys.exit(f"c1: {ports[0]} is there but nothing answers at {', '.join(map(str, bauds))} baud: check the cable to the lidar's own board, then unplug it for 10 s")
    model, fw, hw = info
    print(f"c1: {model_name(model)} (model {model:#04x}), firmware {fw}, hardware {hw}, at {baud} baud", file=sys.stderr, flush=True)
    s.write(b"\xa5\x52"); h = answer(s, HEALTH_HEAD, 3)
    if h is None:
        print("c1: no health answer; going on", file=sys.stderr, flush=True)
    else:
        status, code = parse_health(h)
        if status == 2:
            sys.exit(f"c1: the lidar reports an error (code {code:#06x}): unplug it for 10 s and try again")
        print(f"c1: health {'good' if status == 0 else f'warning (code {code:#06x})'}", file=sys.stderr, flush=True)
    how = start_motor(s, model)
    print(f"c1: motor started by {how}", file=sys.stderr, flush=True)
    s.timeout = 1
    try:
        time.sleep(0.5)
        s.write(b"\xa5\x20")
        buf, end = bytearray(), time.monotonic() + 5
        while HEAD not in buf:
            buf += s.read(max(1, s.in_waiting))
            if time.monotonic() > end:
                sys.exit(f"c1: the scan request got no answer in 5 s (got {bytes(buf[:32]).hex(' ') or 'nothing'})")
        del buf[:buf.index(HEAD) + len(HEAD)]
        turn, count, told, first_turn, readings = [], 0, time.monotonic(), time.monotonic() + 3, 0
        while True:
            more = s.read(max(1, s.in_waiting)); now = time.monotonic()
            if not more:
                print("c1: nothing for 1 s", file=sys.stderr, flush=True); continue
            buf += more
            if first_turn and now > first_turn:
                sys.exit("c1: readings but no full turn in 3 s: the motor is not turning" if readings else "c1: no readings in 3 s after the scan started: the motor is not turning or the scan stopped")
            for first, deg, mm in nodes(buf):
                readings += 1
                if first and turn:
                    first_turn = 0
                if first and len(turn) > 50:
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
