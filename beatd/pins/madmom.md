tracker: madmom
result: works
python: 3.10.22
install: 9
120 bpm: beats 119/119, median error 10.0, tempo 120.0
128 bpm: beats 127/127, median error 2.5, tempo 128.0
delay: 0
speed: 29.7
notes: madmom 0.17.dev0 from github.com/CPJKU/madmom at 27f032e8947204902c675e5e341a3faf5dc86dae (2024-08-25, NumPy 2 fixes); PyPI 0.16.1 not used.
Settings are `DBNBeatTracker online` (bin/DBNBeatTracker + io_arguments in madmom/processors.py): its parser defaults, fps 100, 44.1 kHz, frame 2048, hop 441, fed as madmom.audio.signal.Stream does; tempo is what the madmom source reports: the reported beats fitted by beatd/tempo.py (task 6; it was the DBN's own `tempo`, 60 / its last gap, 127.7 at 128 bpm).
install 9 s reused pip's cached madmom wheel; the first uncached build took 23 s of pip.
