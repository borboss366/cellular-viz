# Femto Bolt on macOS: a stand-in depth engine (experiment)

Orbbec's SDK skips the Femto Bolt on macOS because Microsoft's depth engine has no Mac build. This folder
replaces that one library. Not for main, not part of the show.

- `plugin/`: a library with the same interface as the depth engine. It decodes with [kinect_dk](https://github.com/ndepalma/kinect_dk) (MIT).
- `patches/`: `kinect_dk.patch` adds the Bolt's frame layout; `orbbec-sdk-v2.patch` removes the two macOS checks in [OrbbecSDK_v2](https://github.com/orbbec/OrbbecSDK_v2) (MIT).
- `capture/`: a small program that streams for a few seconds and saves pictures. No firmware path.
- `prebuilt/`: the library from `plugin/`, built in the cloud for Apple Silicon, for a Mac without Rust.
- `setup-mac.sh`: fetches both at fixed commits and builds in `~/femto-bolt/depth`. `run.sh` there needs sudo, since macOS holds the camera otherwise.

It works (2 Jan 2027, M3 Pro, camera firmware 1.1.3, USB 3): depth and infrared at 640x576. The Bolt's words hold
the Azure Kinect's 12-bit code in their low bits, and its calibration has the same format.

`plugin/src/fast.rs` does the same maths as kinect_dk in 32-bit floats and few threads (`BOLT_THREADS`, default 4;
0 uses kinect_dk's own engine). On made-up frames the two agree within 1 mm (`cargo test --release` in `plugin/`).

Raw frames, pictures and the calibration stay on the Mac, never in the repo.
