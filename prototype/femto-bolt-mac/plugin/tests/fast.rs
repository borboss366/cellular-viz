//! The fast engine against kinect_dk's, on a made-up room (a tilted wall, a nearer person, noise) and on pure noise.
#[path = "../../kinect_dk/tests/common/mod.rs"]
mod common;
use common::Rng;
use depthengine::fast::FastEngine;
use k4a::depth::calib::Blob;
use k4a::depth::mode::MODULATION_FREQ_10KHZ;
use k4a::depth::wire::{BoltPacking, Footer};
use k4a::depth::{BoltFrame, DepthEngine, DepthOptions, ModeInfo, stages};
use k4a::proto::DepthMode;
use std::time::Instant;

const TEMPS: (f32, f32) = (41.5, 38.25);

fn encode(v: f64) -> u16 {
    let m = v.abs().round().min(16320.0) as u32;
    let c = if m < 128 { m } else { let e = 32 - m.leading_zeros() - 8; ((e + 1) << 7) | ((m >> e) & 127) };
    (c | if v < 0.0 && c > 0 { 1024 } else { 0 }) as u16
}

/// Runs the maths backwards: a distance and a brightness per pixel -> nine planes of codes.
fn room(info: &ModeInfo, blob: &[u8], seed: u64, noise: f64) -> Vec<u16> {
    let b = Blob::new(blob).unwrap();
    let cal = info.calibration_mode.unwrap();
    let (w, h) = (info.width, info.height);
    let t = Footer { center_of_exposure_ticks: 0, sensor_temp_c: TEMPS.0, laser_temp0_c: TEMPS.1, laser_temp1_c: 0.0, usb_sof_tick: 0 };
    let mut r = Rng(seed);
    let (sw, sh) = (info.sensor_width as usize, info.sensor_height as usize);
    let mut out = vec![0u16; 9 * sw * sh];
    for f in 0..3usize {
        let spatial = b.spatial_temp(cal, f as u8).unwrap();
        let p0 = b.p0_table(cal, f as u8).unwrap();
        let caps = b.global_temp(cal, f as u8).unwrap();
        let gain: [f64; 3] = std::array::from_fn(|i| stages::temp_poly(&caps[i].amplitude_coeff, &t));
        let off: [f64; 3] = std::array::from_fn(|i| stages::temp_poly(&caps[i].phase_coeff, &t));
        let basis = stages::demod_basis(&gain, &off, 0).unwrap();
        // the smallest taps that the basis turns into (R, I): its pseudo-inverse
        let (rr, ii, ri) = (0..3).fold((0.0, 0.0, 0.0), |s, k| (s.0 + basis.r[k].powi(2), s.1 + basis.i[k].powi(2), s.2 + basis.r[k] * basis.i[k]));
        let det = rr * ii - ri * ri;
        let range = stages::unambiguous_range_mm(MODULATION_FREQ_10KHZ[f]);
        for y in 0..sh {
            for x in 0..sw {
                let (ox, oy) = (x as u32 * w / sw as u32, y as u32 * h / sh as u32);
                let (u, v) = (ox as f64 / w as f64, oy as f64 / h as f64);
                let person = ((u - 0.5) / 0.12).powi(2) + ((v - 0.55) / 0.4).powi(2) < 1.0;
                let (mm, amp) = if person { (2200.0 + 60.0 * v, 260.0) } else { (3200.0 + 500.0 * u, 120.0 - 100.0 * v) };
                let phase = mm / range * std::f64::consts::TAU;
                let theta = stages::spatial_theta(&spatial, TEMPS.0 as f64, p0.phase_rad[(oy * w + ox) as usize] as f64, oy, ox);
                let (re, im) = (amp * (phase - theta).cos(), amp * (phase - theta).sin());
                let (a, c) = ((re * ii - im * ri) / det, (im * rr - re * ri) / det);
                for k in 0..3 {
                    let s = a * basis.r[k] + c * basis.i[k] + noise * r.d(-1.0, 1.0);
                    out[(f * 3 + k) * sw * sh + y * sw + x] = encode(s);
                }
            }
        }
    }
    out
}

struct Diff { both: usize, one: usize, over: usize, worst: u16, ir: u16 }

fn compare(mode: DepthMode, blob: &[u8], words: &[u16]) -> Diff {
    let info = ModeInfo::of(mode);
    let n = (info.width * info.height) as usize;
    let bytes: Vec<u8> = words.iter().flat_map(|v| v.to_le_bytes()).collect();
    let (mut d, mut i, mut fd, mut fi) = (vec![0u16; n], vec![0u16; n], vec![0u16; n], vec![0u16; n]);
    let mut slow = DepthEngine::new(blob, mode, DepthOptions::default()).unwrap();
    let frame = BoltFrame { data: &bytes, packing: BoltPacking::Code(0), sensor_temp_c: TEMPS.0, laser_temp_c: TEMPS.1 };
    slow.process_bolt(&frame, Some(&mut d), Some(&mut i)).unwrap();
    FastEngine::new(blob, mode, 2).unwrap().process(words, TEMPS.0, TEMPS.1, &mut fd, &mut fi).unwrap();
    let mut r = Diff { both: 0, one: 0, over: 0, worst: 0, ir: 0 };
    for k in 0..n {
        // kinect_dk forgets that a pixel was saturated when its filter also calls it an edge; the fast engine does not
        if fi[k] != u16::MAX {
            r.ir = r.ir.max(i[k].abs_diff(fi[k]));
        }
        match (d[k] > 0, fd[k] > 0) {
            (true, true) => {
                r.both += 1;
                let e = d[k].abs_diff(fd[k]);
                r.worst = r.worst.max(e);
                r.over += (e > 1) as usize;
            }
            (false, false) => {}
            _ => r.one += 1,
        }
    }
    r
}

#[test]
fn a_room_reads_the_same() {
    for mode in [DepthMode::NfovUnbinned, DepthMode::NfovBinned, DepthMode::WfovBinned] {
        let info = ModeInfo::of(mode);
        let n = (info.width * info.height) as usize;
        let blob = common::realistic_blob(&info, 1);
        let r = compare(mode, &blob, &room(&info, &blob, 5, 3.0));
        println!("{mode:?}: {} with depth in both of {n}, {} in one only, {} off by more than 1 mm, worst {}, infrared within {}", r.both, r.one, r.over, r.worst, r.ir);
        assert!(r.both > n / 2, "{mode:?}: the made-up room has too little depth ({} of {n})", r.both);
        assert!(r.one * 10_000 < n && r.over * 10_000 < n && r.ir <= 1);
    }
}

#[test]
fn noise_and_saturation_read_the_same() {
    let mode = DepthMode::NfovUnbinned;
    let info = ModeInfo::of(mode);
    let blob = common::realistic_blob(&info, 1);
    let mut r = Rng(9);
    let words: Vec<u16> = (0..9 * info.sensor_pixels()).map(|_| { let v = r.next(); if v % 997 == 0 { 1024 } else { (v >> 20) as u16 & 2047 } }).collect();
    let d = compare(mode, &blob, &words);
    println!("noise: {} both, {} in one only, {} over 1 mm, infrared within {}", d.both, d.one, d.over, d.ir);
    assert!(d.ir <= 1);
    assert!(d.one * 1000 < (info.width * info.height) as usize);
}

#[test]
#[ignore]
fn cost() {
    let mode = DepthMode::NfovUnbinned;
    let info = ModeInfo::of(mode);
    let blob = common::realistic_blob(&info, 1);
    let words = room(&info, &blob, 5, 3.0);
    let bytes: Vec<u8> = words.iter().flat_map(|v| v.to_le_bytes()).collect();
    let n = (info.width * info.height) as usize;
    let (mut d, mut i) = (vec![0u16; n], vec![0u16; n]);
    let mut slow = DepthEngine::new(&blob, mode, DepthOptions::default()).unwrap();
    let frame = BoltFrame { data: &bytes, packing: BoltPacking::Code(0), sensor_temp_c: TEMPS.0, laser_temp_c: TEMPS.1 };
    let best = |name: &str, f: &mut dyn FnMut()| {
        f();
        let ms = (0..8).map(|_| { let t = Instant::now(); f(); t.elapsed().as_secs_f64() * 1e3 }).fold(f64::INFINITY, f64::min);
        println!("{name}: {ms:.1} ms");
    };
    best("kinect_dk, all threads", &mut || { slow.process_bolt(&frame, Some(&mut d), Some(&mut i)).unwrap(); });
    for threads in [1, 2, 4] {
        let mut e = FastEngine::new(&blob, mode, threads).unwrap();
        best(&format!("fast, {threads} threads"), &mut || e.process(&words, TEMPS.0, TEMPS.1, &mut d, &mut i).unwrap());
    }
}
