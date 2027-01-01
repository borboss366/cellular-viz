//! The same made-up capture, once packed as the Azure Kinect sends it and once as the Bolt does, must give the
//! same depth and infrared. The Bolt path goes through the exported C interface, as OrbbecSDK_v2 calls it.
#[path = "../../kinect_dk/tests/common/mod.rs"]
mod common;

use depthengine::{InputInfo, OutputInfo, Plugin, k4a_register_plugin};
use k4a::depth::{DepthEngine, DepthOptions, ModeInfo};
use k4a::proto::DepthMode;
use std::mem::MaybeUninit;

/// Azure Kinect capture -> the Bolt's planes: 12-bit codes in 16-bit words, or the 8-bit planes without headers.
fn to_bolt(info: &ModeInfo, raw: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    for f in 0..3 {
        for t in 0..3 {
            let body = k4a::depth::wire::plane_body(info, raw, f, t).unwrap();
            if info.mode == DepthMode::WfovUnbinned {
                out.extend(body);
                continue;
            }
            let mut codes = Vec::new();
            for g in body.chunks_exact(8) {
                let w = u32::from_le_bytes(g[4..8].try_into().unwrap());
                for lane in 0..4 {
                    codes.push(((g[lane] as u16) << 4) | ((w >> (8 + 4 * lane)) & 0xf) as u16);
                }
                codes.push(((g[4] as u16) << 4) | ((w >> 24) & 0xf) as u16);
            }
            codes.truncate(info.sensor_pixels());
            out.extend(codes.iter().flat_map(|c| c.to_le_bytes()));
        }
    }
    out
}

fn plugin() -> Plugin {
    let mut p = MaybeUninit::<Plugin>::uninit();
    assert!(unsafe { k4a_register_plugin(p.as_mut_ptr()) });
    unsafe { p.assume_init() }
}

/// Through kinect_dk's own engine, for an exact comparison; tests/fast.rs covers the fast one.
fn run(mode: i32, blob: &mut [u8], data: &mut [u8]) -> Vec<u16> {
    // every test here sets the same value
    unsafe { std::env::set_var("BOLT_THREADS", "0") };
    let p = plugin();
    let mut ctx = std::ptr::null_mut();
    let null = std::ptr::null_mut();
    unsafe {
        assert_eq!((p.create)(&mut ctx, blob.len(), blob.as_mut_ptr().cast(), mode, 7, null, null, null), 0);
        let size = (p.output_frame_size)(ctx);
        let mut out = vec![0u16; size / 2];
        let mut input = InputInfo { sensor_temp: 41.5, laser_temp: [38.25, 0.0], center_of_exposure_in_ticks: 0, usb_sof_tick: 0 };
        let mut info = MaybeUninit::<OutputInfo>::uninit();
        let code = (p.process)(ctx, data.as_mut_ptr().cast(), data.len(), 0, out.as_mut_ptr().cast(), size, info.as_mut_ptr(), &mut input);
        assert_eq!(code, 0);
        let info = info.assume_init();
        assert_eq!(size, info.width as usize * info.height as usize * 4);
        (p.destroy)(&mut ctx);
        assert!(ctx.is_null());
        out
    }
}

#[test]
fn bolt_packing_gives_the_azure_kinect_result() {
    for (code, mode) in [(4, DepthMode::NfovUnbinned), (2, DepthMode::NfovBinned), (7, DepthMode::WfovBinned), (5, DepthMode::WfovUnbinned)] {
        let info = ModeInfo::of(mode);
        let mut blob = common::realistic_blob(&info, 1);
        let mut raw = common::random_frame(&info, 2);
        // The Bolt's code passes 0 for the second laser temperature.
        let f = info.raw_frame_bytes - 40;
        raw[f + 28..f + 32].copy_from_slice(&0f32.to_le_bytes());
        let mut e = DepthEngine::new(&blob, mode, DepthOptions::default()).unwrap();
        let n = e.pixel_count();
        let (mut d, mut ir) = (vec![0u16; n], vec![0u16; n]);
        e.process(&raw, Some(&mut d), Some(&mut ir)).unwrap();
        assert!(ir.iter().any(|&v| v > 0), "{mode:?}: the reference picture is empty");
        let out = run(code, &mut blob, &mut to_bolt(&info, &raw));
        assert!(out[..n] == d[..], "{mode:?}: depth differs");
        assert!(out[n..] == ir[..], "{mode:?}: infrared differs");
    }
}

#[test]
fn unreadable_calibration_still_gives_infrared() {
    let info = ModeInfo::of(DepthMode::NfovUnbinned);
    let raw = common::random_frame(&info, 3);
    let out = run(4, &mut [0u8; 64], &mut to_bolt(&info, &raw));
    let n = out.len() / 2;
    assert!(out[..n].iter().all(|&v| v == 0));
    assert!(out[n..].iter().any(|&v| v > 0));
}

#[test]
fn a_short_frame_is_black_and_does_not_crash() {
    let info = ModeInfo::of(DepthMode::NfovUnbinned);
    let out = run(4, &mut common::realistic_blob(&info, 1), &mut vec![1u8; 1000]);
    assert!(out.iter().all(|&v| v == 0));
}
