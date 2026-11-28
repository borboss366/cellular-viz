tracker: aubio
result: works
python: 3.10.22
install: 7
120 bpm: beats 116/119, median error 14.9, tempo 121.7
128 bpm: beats 124/127, median error 8.9, tempo 129.8
delay: -10
speed: 1139.1
notes: aubio git master ad5cf975 (0.5.0a0; PyPI 0.4.9 fails to compile with this clang), numpy 1.26.4; its _aubio.so links Homebrew's ffmpeg (/opt/homebrew/opt/ffmpeg), found by pkg-config at build time.
  Settings are the `aubio tempo` CLI defaults (python/lib/aubio/cmd.py: method default, buf 1024, hop 512, file rate 44100), fed one hop at a time as in python/demos/demo_tempo.py. Beat times come from get_last_s().
  With click.py's -60 dBFS noise floor the default silence gate (-90 dB) no longer drops beats; it was not tuned. Negative delay: the median beat is reported about 10 ms before its click, i.e. aubio predicts it.
