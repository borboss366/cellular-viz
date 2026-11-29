"""The child side of a source that runs in its own env (beat sources task 2): beatd starts it in that env's python,
from the repo root, and talks to it over stdin/stdout (the parent side is beatd/sources/child.py).

  <env python> -m beatd.child <module>:<Class> <id> [arg]      makes Class(arg, id=id), or Class(id=id) with no arg

Standard library only, and plain Python 3.10 (the trackers' envs).

The protocol: binary frames, each a header struct '<IB' (payload length, kind) and the payload. Little-endian.
  parent -> child
    b'S' start   json {"rate": rate}                        once, first
    b'F' feed    '<d' t_wall_ms, then the block as float32  in order
    b'R' read    '<Id' seq, now_wall_ms
  child -> parent
    b'A' answer  '<IQ' seq, frames fed so far, then json    the source's dict, or null; one per read it answers
    b'E' error   json {"call", "type", "text"}               the source raised in init, start, feed or read; the child
                                                             then exits 1
The threads: one reads stdin and only sorts the frames, so the pipe is always drained. Start and feeds go to a queue
that the feed thread works through in order; a read is answered by the answer thread (the main one) at once, under
the source's lock, so it waits for at most the one feed in progress, as in core.run. A read that comes while another
is being answered replaces any read still waiting (the parent wants only the newest one); reads before start has run
are not answered (the parent times them out). The class is imported after the stdin thread is up, so a slow import
(torch) does not leave the parent blocked on a full pipe.

stdin closing (the parent stopped or died) ends the child at once, with whatever feeds are still queued: a child never
outlives beatd. The source's own prints go to stderr (fd 1 is moved there), which the parent passes on to beatd's
stderr, prefixed with the source id.
"""
import array
import importlib
import json
import os
import queue
import struct
import sys
import threading

HEADER = struct.Struct('<IB')
FEED = struct.Struct('<d')
READ = struct.Struct('<Id')
ANSWER = struct.Struct('<IQ')
START, FEED_K, READ_K, ANSWER_K, ERROR_K = b'S'[0], b'F'[0], b'R'[0], b'A'[0], b'E'[0]


def pack(kind, body):
    return HEADER.pack(len(body), kind) + body


def read_exact(f, n):
    """n bytes from f, or None at the end of the stream"""
    buf = b''
    while len(buf) < n:
        b = f.read(n - len(buf))
        if not b:
            return None
        buf += b
    return buf


def read_frame(f):
    """-> (kind, payload), or None at the end of the stream"""
    h = read_exact(f, HEADER.size)
    if h is None:
        return None
    n, kind = HEADER.unpack(h)
    body = read_exact(f, n) if n else b''
    return None if body is None else (kind, body)


def samples_bytes(samples):
    """a block (array('f'), list, numpy array) -> little-endian float32 bytes"""
    a = samples if isinstance(samples, array.array) and samples.typecode == 'f' else array.array('f', samples)
    if sys.byteorder == 'big':
        a = array.array('f', a)
        a.byteswap()
    return a.tobytes()


def bytes_samples(raw):
    a = array.array('f')
    a.frombytes(raw)
    if sys.byteorder == 'big':
        a.byteswap()
    return a


def build(target, sid, arg):
    mod, _, cls = target.partition(':')
    if not mod or not cls:
        raise ValueError(f'{target!r}: give <module>:<Class>')
    c = getattr(importlib.import_module(mod), cls)
    return c(arg, id=sid) if arg else c(id=sid)


def main(argv):
    if len(argv) not in (2, 3):
        print('usage: python -m beatd.child <module>:<Class> <id> [arg]', file=sys.stderr)
        return 2
    target, sid, arg = argv[0], argv[1], argv[2] if len(argv) == 3 else ''
    # the protocol owns the real stdout; anything else written to fd 1 (a print, a C library) lands on stderr
    out = os.fdopen(os.dup(1), 'wb')
    os.dup2(2, 1)
    sys.stdout.reconfigure(line_buffering=True)     # a print reaches beatd now, not at an exit that skips flushing
    inp = sys.stdin.buffer
    wlock = threading.Lock()

    def send(kind, body):
        with wlock:
            out.write(pack(kind, body))
            out.flush()

    def fail(call, e):
        try:
            send(ERROR_K, json.dumps({'call': call, 'type': type(e).__name__, 'text': str(e)}).encode())
        except Exception:
            print(f'beatd.child: {call} raised {type(e).__name__}: {e}', file=sys.stderr, flush=True)
        os._exit(1)

    feeds = queue.Queue()
    wanted = threading.Condition()
    pending = []            # the newest read not yet answered, as [payload]

    def stdin_loop():
        while True:
            fr = read_frame(inp)
            if fr is None:
                os._exit(0)     # the parent stopped or died
            kind, body = fr
            if kind == READ_K:
                with wanted:
                    pending[:] = [body]
                    wanted.notify()
            else:
                feeds.put(fr)

    threading.Thread(target=stdin_loop, name='child-stdin', daemon=True).start()
    try:
        src = build(target, sid, arg)
    except Exception as e:
        fail('init', e)
    lock, started, fed = threading.Lock(), threading.Event(), [0]
    # a Lock is not fair: the feed thread would take it again before a waiting read. A read waiting is its turn next,
    # so it waits for at most the one feed in progress.
    turn, reading = threading.Condition(), [False]

    def feed_loop():
        while True:
            kind, body = feeds.get()
            call = 'start' if kind == START else 'feed'
            with turn:
                while reading[0]:
                    turn.wait()
            with lock:
                try:
                    if kind == START:
                        src.start(json.loads(body)['rate'])
                        started.set()
                    elif kind == FEED_K:
                        samples = bytes_samples(body[FEED.size:])
                        src.feed(samples, FEED.unpack_from(body)[0])
                        fed[0] += len(samples)
                except Exception as e:
                    fail(call, e)

    threading.Thread(target=feed_loop, name='child-feed', daemon=True).start()
    while True:
        with wanted:
            while not pending:
                wanted.wait()
            body = pending.pop()
        started.wait()
        seq, now_ms = READ.unpack(body)
        with turn:
            reading[0] = True
        with lock:
            try:
                st = src.read(now_ms)
                reply = json.dumps(st, default=float).encode()
            except Exception as e:
                fail('read', e)
            n = fed[0]
        with turn:
            reading[0] = False
            turn.notify_all()
        send(ANSWER_K, ANSWER.pack(seq, n) + reply)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
