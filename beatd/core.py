"""beatd's loop: every source's state to the relay, at most RATE_HZ a second per source, on wall time.

  { type: 'source', v: 1, id, t, beats, bpm, confidence, state }   (docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md task 2)

t is wall time in ms (time.time() * 1000: the same clock as the pages' performance.timeOrigin + performance.now() on
the same Mac). The relay passes it to every page; the conductor shows each source and steers from the one picked.
If beatd dies nothing else does: the pages, the conductor and our own tracker do not depend on it.
"""
import sys
import threading
import time

RATE_HZ = 20
RELAY_VERSION = 1
STATES = ('waiting', 'locked', 'free-run', 'lost')


def wall_ms():
    return time.time() * 1000.0


def message(source, state):
    """the relay message for one reading; checks its shape so a plug-in cannot send garbage"""
    m = {'type': 'source', 'v': RELAY_VERSION, 'id': source.id}
    for k in ('t', 'beats', 'bpm', 'confidence'):
        v = state.get(k)
        if not isinstance(v, (int, float)) or v != v:
            raise ValueError(f'{source.id}: {k} is not a number ({v!r})')
        m[k] = v
    if state.get('state') not in STATES:
        raise ValueError(f'{source.id}: state {state.get("state")!r} (one of {", ".join(STATES)})')
    m['state'] = state['state']
    return m


def sleep_until(target, clock=time.monotonic, sleep=time.sleep):
    """sleep until clock() reaches target. macOS stretches a sleep by up to half its length (timer coalescing: a
    50 ms sleep took up to 60 ms), so it sleeps half of what is left at a time, then the last millisecond"""
    while True:
        wait = target - clock()
        if wait <= 0.001:
            if wait > 0:
                sleep(wait)
            return
        sleep(wait / 2)


def run(sources, send, rate_hz=RATE_HZ, seconds=None, now=wall_ms, clock=time.monotonic, sleep=time.sleep, ensure=None,
        audio=None, log=None):
    """read every source rate_hz times a second and send its message; -> messages sent. send(msg) -> bool;
    ensure() (optional) reconnects the link and is called once per tick; seconds: stop after that long.

    audio (optional, beatd.audio): every source with needs_audio gets start(audio.rate), then feed(samples, t_wall_ms)
    for every block in order. A feeder thread does the feeding, so a slow feed never delays a reading by more than
    the one feed it waits for (each source has a lock: feed and read never run at once on one source). The loop ends
    when a file input has ended and every block was fed. A source that raises in feed or read is stopped with one
    stderr line; the others carry on. At the end, every source that has stop() gets it."""
    log = log or (lambda m: print(m, file=sys.stderr, flush=True))
    period, sent = 1.0 / max(1, min(RATE_HZ, rate_hz)), 0
    live = list(sources)
    locks = {id(s): threading.Lock() for s in live}
    dead = set()

    def kill(s, what, e):
        if id(s) not in dead:
            dead.add(id(s))
            log(f'beatd: {s.id}: stopped, {what} raised {type(e).__name__}: {e}')

    for s in live:
        s.start(audio.rate if audio is not None and getattr(s, 'needs_audio', False) else None)
    halt, feeder = threading.Event(), None
    if audio is not None:
        hungry = [s for s in live if getattr(s, 'needs_audio', False)]

        def feed():
            while not halt.is_set():
                b = audio.get(0.1)
                if b is None:
                    if audio.finished:
                        return
                    continue
                for s in hungry:
                    if id(s) in dead:
                        continue
                    with locks[id(s)]:
                        try:
                            s.feed(b.samples, b.t_ms)
                        except Exception as e:
                            kill(s, 'feed', e)

        audio.start()
        feeder = threading.Thread(target=feed, name='beatd-feed', daemon=True)
        feeder.start()
    try:
        start = next_tick = clock()
        while seconds is None or clock() - start < seconds:
            if feeder is not None and not feeder.is_alive():
                break
            if ensure is not None:
                ensure()
            tick, t = clock(), now()
            for s in live:
                if id(s) in dead:
                    continue
                with locks[id(s)]:
                    try:
                        st = s.read(t)
                        m = message(s, st) if st is not None else None
                    except Exception as e:
                        kill(s, 'read', e)
                        continue
                if m is not None and send(m):
                    sent += 1
            if len(dead) == len(live):
                log('beatd: every source has stopped')
                break
            # a reading up to 0.1 of a period late (the feeder holding the GIL) is made up, so the rate stays 20 a
            # second; a later one moves the schedule, so no two readings are ever closer than 0.9 of a period (45 ms)
            next_tick = next_tick + period if tick - next_tick <= 0.1 * period else tick + period
            if next_tick - clock() <= 0:   # behind (a stall): no burst to catch up, the next reading one period from now
                next_tick = clock() + period
            sleep_until(next_tick, clock, sleep)
    finally:
        halt.set()
        if feeder is not None:
            feeder.join(1.0)
        if audio is not None:
            audio.stop()
        for s in live:      # a source with a process of its own (sources/child.py) ends it here, so none outlives run
            if hasattr(s, 'stop'):
                try:
                    s.stop()
                except Exception as e:
                    log(f'beatd: {s.id}: stop raised {type(e).__name__}: {e}')
    return sent
