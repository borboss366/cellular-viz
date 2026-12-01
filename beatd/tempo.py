"""A steady tempo from a source's beat times (beat sources task 6, docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md).

  t = Tempo(); t.add(beat_ms) for every beat, in order; t.bpm -> None before the second beat, else the fitted tempo

Why: a tracker that places beats on a 10 ms grid (madmom) makes the plain last gap jump by a whole grid step, about 2 %
at 128 bpm. The average gap over the last WINDOW beats cancels those steps: over 7 gaps of 46 or 47 frames the span is
328 or 329 frames, 128.05 or 127.66 bpm.

The rule, gap by gap (a gap is the time from the previous beat to this one; the period is the fit's average gap):
  - The fit holds the last WINDOW - 1 gaps that entered it, so the last WINDOW beats while no gap was odd; the period
    is their mean, which is (newest - oldest) / gaps when they are in a row. Until there are 3 beats it is the plain
    last gap (the one gap there is), as before.
  - A gap is odd when it is more than ODD (12 %) away from the current period: |gap - period| > ODD * period. An odd
    gap does not enter the fit: the fit, and so the period, stay exactly as they were.
  - Two odd gaps in a row agree with each other when the second is within ODD of the first: |b - a| <= ODD * a, the
    same 12 %. RUN (2) of them in a row that agree are a tempo change: the fit restarts from them alone, so the new
    tempo is read on the second beat of the new tempo (within 3 beats of the change).
  - One exception, the added beat. A beat madmom adds between two true beats splits one period into two short gaps:
    both odd, summing to one period. When two odd gaps in a row sum to within ODD of the period, they are a split
    period, not a change, and neither enters the fit. If they also agree with each other (an added beat near the
    middle, 230 + 240 ms at 128 bpm), they could equally be the first two beats of a doubled tempo, so the next gap
    decides: a third odd gap that agrees with them is the change (the fit restarts from the three), anything else
    means they were one split period and are dropped.
  - Any other pair of odd gaps that do not agree (a beat moved late, say, 1.3 + 0.7 periods) is not a change: the
    older is dropped and the newer waits to see if the next gap agrees with it.

The two single faults, at period P:
  - A dropped beat (one doubled gap, about 2P): odd, so it does not enter the fit; the next gap is P, not odd, so the
    doubled gap stays alone and is never taken as a change. The period does not move on it.
  - An added beat (one halved gap, two gaps x and P - x): both odd while the added beat is more than 12 % of a period
    from both true beats, and their sum is P, so they are a split period: neither enters the fit and the fit does not
    restart, whether or not x and P - x agree. (An added beat within 12 % of a true beat leaves one gap that is not
    odd and enters the fit, moving the period by at most 12 % / 7, and one tiny gap that is odd alone.)
  Neither moves the period, and neither restarts the fit. Two dropped beats in a row (2P, 2P) do agree and do not sum
  to P: that is the tracker switching to half tempo, and it is followed as a change.

A step smaller than ODD (120 -> 128 bpm is 6.25 % in period) is not odd: its gaps enter the fit as they come and the
average moves to the new tempo over the window, all the way once the fit holds only new gaps (WINDOW - 1 beats).
The three numbers are the brief's, not tuned to any recording.
"""
import collections

WINDOW = 8   # beats kept: the brief's "the last 8 beats"
ODD = 0.12   # a gap further than this from the period is odd; the same 12 % says when two odd gaps agree (the brief)
RUN = 2      # odd gaps in a row that agree make a tempo change: the brief's "two in a row"


def off(gap, ref):
    """more than ODD away from ref"""
    return abs(gap - ref) > ODD * ref


class Tempo:
    def __init__(self):
        self.last = None
        self.gaps = collections.deque(maxlen=WINDOW - 1)  # the gaps in the fit, ms
        self.period = None
        self.odd = []       # the latest odd gaps in a row, not yet resolved
        self.restarts = 0   # tempo changes taken (window restarted), for tests and logs

    @property
    def bpm(self):
        return None if self.period is None else 60000.0 / self.period

    def add(self, t_ms):
        if self.last is None:
            self.last = t_ms
            return
        gap, self.last = t_ms - self.last, t_ms
        if gap <= 0:    # not a beat after the last one; a source reports at most one beat per frame
            return
        if self.period is None or not off(gap, self.period):
            self.odd = []
            self.gaps.append(gap)
        else:
            self.take_odd(gap)
        self.period = sum(self.gaps) / len(self.gaps)

    def take_odd(self, gap):
        run = self.odd + [gap]
        agree = all(not off(b, a) for a, b in zip(run, run[1:]))
        if not agree:
            # a split period whose halves differ, a moved beat, or a lone odd gap: the newer one waits alone
            self.odd = [gap]
            return
        # a pair summing to one period may be a split period; only a third that agrees makes it a doubled tempo
        split = len(run) == 2 and not off(sum(run), self.period)
        if len(run) >= RUN and not split:
            self.restart(run)
        else:
            self.odd = run

    def restart(self, run):
        self.gaps.clear()
        self.gaps.extend(run)
        self.odd = []
        self.restarts += 1
