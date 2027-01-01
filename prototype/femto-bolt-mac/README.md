# Femto Bolt on macOS: a stand-in depth engine (experiment)

Orbbec's SDK skips the Femto Bolt on macOS because Microsoft's depth engine has no Mac build. This folder
replaces that one library. Not for main, not part of the show.

- `plugin/`: a library with the same interface as the depth engine. It decodes with [kinect_dk](https://github.com/ndepalma/kinect_dk) (MIT).
- `patches/`: `kinect_dk.patch` adds the Bolt's frame layout; `orbbec-sdk-v2.patch` removes the two macOS checks in [OrbbecSDK_v2](https://github.com/orbbec/OrbbecSDK_v2) (MIT).
- `capture/`: a small program that streams for a few seconds and saves pictures. No firmware path.
- `prebuilt/`: the library from `plugin/`, built in the cloud for Apple Silicon, for a Mac without Rust.
- `setup-mac.sh`: fetches both at fixed commits and builds in `~/femto-bolt/depth`. `run.sh` there needs sudo, since macOS holds the camera otherwise.

Tested: the same made-up capture packed both ways gives the same depth and infrared (`cargo test --release` in `plugin/`).
**Not known until a real frame is read:** which bits of a 16-bit word hold the sample (`BOLT_PACKING`), and whether the
calibration has the Azure Kinect's format. Raw frames and the calibration stay on the Mac, never in the repo.
