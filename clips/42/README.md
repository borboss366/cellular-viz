# 42 Cake Three on the camera kit (#622 stage 3): stills before and after

`main.png` is main at c34d0336; `branch.png` is mac/camkit-42 (42's camera on the kit). Each is the contact
sheet of `node tools/scene-strip.mjs 42-cake-three --port 0` (22 frames, 960x540: bar 5 locked, no beat, every
range at both ends). The `-quarter.jpg` files are the same sheets at a quarter size.

**Identical.** All 22 frames are the same pixel for pixel. Each frame was decoded with
`ffmpeg -i <frame>.png -f rawvideo -pix_fmt rgb24 -` and the sha256 of the bytes compared, main against the branch:
22 of 22 the same.
