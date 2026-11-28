tracker: aubio
result: works
python: 3.10.22
install: 7
120 bpm: beats 21/119, median error 5.1, tempo 121.7
128 bpm: beats 38/127, median error 2.8, tempo 129.8
delay: 3
speed: 2146.3
notes: aubio git master ad5cf975 (0.5.0a0; PyPI 0.4.9 fails to compile with this clang), numpy 1.26.4; its _aubio.so links Homebrew's ffmpeg (/opt/homebrew/opt/ffmpeg), found by pkg-config at build time.
  Settings are the `aubio tempo` CLI defaults (python/lib/aubio/cmd.py: method default, buf 1024, hop 512, file rate 44100), fed one hop at a time as in python/demos/demo_tempo.py. Beat times come from get_last_s().
  The low counts come from aubio's default silence gate (-90 dB, src/tempo/tempo.c:94). It drops any beat reported during a digitally silent block, which is most of the time between clicks. The gate was left at its default, not tuned.
