"""beatd's sources, one file per tracker, all with the same three calls (see fake.py): the fake, madmom, and aubio
and beatnet (each in its own env, as a child process: sources/child.py) so far; the non-audio sources (the DJ software
helper, link players) come as more files here, named by a short fixed id."""
from . import aubio
from .fake import FakeMetronome
from .madmom import MadmomSource
from . import beatnet

KINDS = {'fake': FakeMetronome, 'madmom': MadmomSource, 'aubio': aubio.source, 'beatnet': beatnet.make}


def make(spec):
    """'fake:128' or 'fake:128@fake-b' -> a source. kind[:arg][@id]; the id is what the conductor shows and logs."""
    name, _, sid = spec.partition('@')
    kind, _, arg = name.partition(':')
    if kind not in KINDS:
        raise ValueError(f'unknown source {kind!r} (known: {", ".join(sorted(KINDS))})')
    sid = sid or kind
    if not sid.replace('-', '').isalnum() or len(sid) > 16:
        raise ValueError(f'source id {sid!r}: letters, digits and - only, at most 16')
    if kind == 'fake':
        return FakeMetronome(bpm=float(arg) if arg else 120.0, id=sid)
    return KINDS[kind](arg, id=sid)
