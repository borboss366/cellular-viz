tracker: beatnet
result: works
python: 3.10.22
install: 26
120 bpm: beats 118/119, median error 0.0, tempo 120.0
128 bpm: beats 100/127, median error 5.0, tempo 125.0
delay: 40
speed: 0.3
notes: BeatNet 1.2.0 at git 81cedd4beeb7235262db80969a0c9ce9a48a0ed4 (PyPI 1.1.3 pins numba==0.54.1, no py3.10), madmom 0.17.dev0 at git 27f032e8947204902c675e5e341a3faf5dc86dae; install time is with pip's wheel cache warm.
  Settings: README "Usage example 3" BeatNet(1, mode='online', inference_model='PF') with its own constants (22050 Hz, hop 20 ms, window 64 ms, fps 50); fed one hop per block through its LOG_SPECT, BDA and particle filter, same beats as its whole-file process() (checked, 0 ms difference). Tempo: no tempo output, so 60/median interval of the last 30 s.
  speed counts CPU of all torch threads (about 16 s wall per 60 s run, 10 cores busy); the particle filter is the cost. PF seeded with np.random.seed(1) as BeatNet does at import, for repeatable runs.
