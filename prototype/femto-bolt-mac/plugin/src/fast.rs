//! The same depth maths as kinect_dk's `DepthEngine`, arranged for speed: 32-bit floats, loops the compiler can
//! vectorise, no sine or cosine per frame, and few threads, because a show runs beside it.
//! `tests/fast.rs` holds it to the reference.

use k4a::depth::calib::{Blob, SpatialTemp};
use k4a::depth::mode::MODULATION_FREQ_10KHZ;
use k4a::depth::stages::{self, AB_SCALE, ConfidenceParams, FilterParams};
use k4a::depth::wire::Footer;
use k4a::depth::{DepthError, ModeInfo, Result, WireFormat};
use rayon::prelude::*;
use std::f32::consts::TAU;

/// The rotation tables are made again when the sensor's temperature has moved this far, in degrees C.
const TEMP_STEP: f32 = 0.25;
const SATURATED: u16 = 1024;
/// Rows a thread takes at a time.
const STRIP: usize = 24;

struct Frequency {
    captures: [k4a::depth::calib::GlobalTemp; 3],
    spatial: SpatialTemp,
    p0: Vec<f32>,
    cos: Vec<f32>,
    sin: Vec<f32>,
    // this frame: the unit phase vector, the amplitude scaled for the filter, the filtered phase
    ux: Vec<f32>,
    uy: Vec<f32>,
    ab: Vec<f32>,
    phase: Vec<f32>,
}

pub struct FastEngine {
    info: ModeInfo,
    w: usize,
    h: usize,
    filter: FilterParams,
    confidence: ConfidenceParams,
    code: Vec<f32>,
    freq: Vec<Frequency>,
    cos_map: Vec<f32>,
    outside: Vec<u8>,
    table_temp: f32,
    invalid: Vec<u8>,
    valid_before: Vec<u8>,
    z: Vec<f32>,
    pool: std::sync::Arc<rayon::ThreadPool>,
}

/// atan2 as a turn in [0, 1), within about 2e-6 of a turn (0.002 mm at 198 MHz).
#[inline(always)]
fn turn(y: f32, x: f32) -> f32 {
    let (ax, ay) = (x.abs(), y.abs());
    let (lo, hi) = if ax < ay { (ax, ay) } else { (ay, ax) };
    let t = lo / if hi > 0.0 { hi } else { 1.0 };
    let s = t * t;
    // Abramowitz and Stegun 4.4.49, |error| <= 2e-8 rad before rounding
    let p = 0.002_866_225_7_f32;
    let p = p * s - 0.016_165_737;
    let p = p * s + 0.042_909_614;
    let p = p * s - 0.075_289_64;
    let p = p * s + 0.106_562_64;
    let p = p * s - 0.142_088_99;
    let p = p * s + 0.199_935_51;
    let p = p * s - 0.333_331_45;
    let a = (p * s + 1.0) * t;
    let a = if ax < ay { TAU / 4.0 - a } else { a };
    let a = if x < 0.0 { TAU / 2.0 - a } else { a };
    let a = if y < 0.0 { TAU - a } else { a };
    let a = a / TAU;
    if a >= 1.0 { a - 1.0 } else { a }
}

/// e^x for x in [-5, 0], relative error under 1e-5.
#[inline(always)]
fn exp_neg(x: f32) -> f32 {
    let x = x * (1.0 / 16.0);
    let e = 1.0 + x * (1.0 + x * (0.5 + x * (1.0 / 6.0 + x * (1.0 / 24.0 + x * (1.0 / 120.0)))));
    let e = e * e;
    let e = e * e;
    let e = e * e;
    e * e
}

impl FastEngine {
    /// For the three modes with 16-bit words. WFOV unbinned stays with kinect_dk.
    pub fn new(blob: &[u8], mode: k4a::proto::DepthMode, threads: usize) -> Result<Self> {
        let info = ModeInfo::of(mode);
        let (Some(cal), WireFormat::E12) = (info.calibration_mode, info.wire_format) else {
            return Err(DepthError::Unsupported("fast engine: mode"));
        };
        let (w, h) = (info.width as usize, info.height as usize);
        let n = w * h;
        let blob = Blob::new(blob)?;
        let mut freq = Vec::new();
        let mut offset = None;
        for f in 0..3u8 {
            let spatial = blob.spatial_temp(cal, f)?;
            let p0 = blob.p0_table(cal, f)?;
            if (spatial.n_rows as usize, spatial.n_cols as usize) != (h, w) || (p0.n_rows as usize, p0.n_cols as usize) != (h, w) {
                return Err(DepthError::Calibration("grid does not match mode"));
            }
            if spatial.frequency_raw_10khz as u32 != MODULATION_FREQ_10KHZ[f as usize] {
                return Err(DepthError::Calibration("frequency does not match"));
            }
            let o = (spatial.offset_cols as u32, spatial.offset_rows as u32);
            if *offset.get_or_insert(o) != o {
                return Err(DepthError::Calibration("frequencies disagree on depth window offset"));
            }
            let captures = blob.global_temp(cal, f)?.try_into().map_err(|_| DepthError::Calibration("need one GLOBAL_TEMP per tap"))?;
            let z = || vec![0f32; n];
            freq.push(Frequency { captures, spatial, p0: p0.phase_rad, cos: z(), sin: z(), ux: z(), uy: z(), ab: z(), phase: z() });
        }
        let outside = match blob.fov_mask(cal)? {
            Some(m) if (m.width as usize, m.height as usize) == (w, h) => m.outside_map(),
            Some(_) => return Err(DepthError::Calibration("FOV mask does not match mode")),
            None => vec![0; n],
        };
        let cos_map = stages::lens_cos_map(&blob.geometry()?, offset.expect("three frequencies"), info.grid_bin, (info.width, info.height))?;
        // All 11-bit codes: sign, 3 exponent bits, 7 mantissa bits. The saturation mark reads 0.
        let code = (0..2048u32)
            .map(|c| {
                let (e, m) = ((c >> 7) & 7, c & 127);
                let v = if e > 0 { (128 + m) << (e - 1) } else { m } as f32;
                if c >> 10 == 1 { -v } else { v }
            })
            .collect();
        Ok(Self {
            info,
            w,
            h,
            filter: FilterParams::for_mode(mode).expect("a ToF mode"),
            confidence: ConfidenceParams::default(),
            code,
            freq,
            cos_map: cos_map.iter().map(|&c| c.max(0.0) as f32).collect(),
            outside,
            table_temp: f32::NAN,
            invalid: vec![0; n],
            valid_before: vec![0; n],
            z: vec![0.0; n],
            pool: rayon::ThreadPoolBuilder::new()
                .num_threads(threads)
                .thread_name(|i| format!("bolt-depth-{i}"))
                .build()
                .map_err(|_| DepthError::Unsupported("no threads"))?
                .into(),
        })
    }

    pub fn process(&mut self, words: &[u16], sensor_c: f32, laser_c: f32, depth: &mut [u16], ir: &mut [u16]) -> Result<()> {
        let (need, got) = (9 * self.info.sensor_pixels(), words.len());
        if got < need {
            return Err(DepthError::FrameTooShort { need: need * 2, got: got * 2 });
        }
        let pool = self.pool.clone();
        pool.install(|| self.frame(words, sensor_c, laser_c, depth, ir))
    }

    fn tables(&mut self, sensor_c: f32) {
        if (sensor_c - self.table_temp).abs() < TEMP_STEP {
            return;
        }
        self.table_temp = sensor_c;
        let w = self.w;
        for f in &mut self.freq {
            let Frequency { spatial, p0, cos, sin, .. } = f;
            cos.par_chunks_mut(w).zip(sin.par_chunks_mut(w)).enumerate().for_each(|(row, (c, s))| {
                // the correction is a straight line along a row, added to P0
                let at = |col| stages::spatial_theta(spatial, sensor_c as f64, 0.0, row as u32, col);
                let (a, slope) = (at(0), at(1) - at(0));
                for x in 0..w {
                    let (sn, cs) = (p0[row * w + x] as f64 + a + slope * x as f64).sin_cos();
                    (c[x], s[x]) = (cs as f32, sn as f32);
                }
            });
        }
    }

    fn frame(&mut self, words: &[u16], sensor_c: f32, laser_c: f32, depth: &mut [u16], ir: &mut [u16]) -> Result<()> {
        self.tables(sensor_c);
        let (w, h, n) = (self.w, self.h, self.w * self.h);
        let strip = STRIP * w;
        let bin = self.info.host_bin == 2;
        let plane = self.info.sensor_pixels();
        let temps =
            Footer { center_of_exposure_ticks: 0, sensor_temp_c: sensor_c, laser_temp0_c: laser_c, laser_temp1_c: 0.0, usb_sof_tick: 0 };
        self.invalid.copy_from_slice(&self.outside);

        // 1. three taps -> unit phase vector and amplitude, rotated by the calibration
        let code = &self.code[..2048];
        let scale = AB_SCALE as f32;
        let mut weight = [0f32; 3];
        let mut first = None;
        for (fi, f) in self.freq.iter_mut().enumerate() {
            let gain = f.captures.each_ref().map(|c| stages::temp_poly(&c.amplitude_coeff, &temps));
            let off = f.captures.each_ref().map(|c| stages::temp_poly(&c.phase_coeff, &temps));
            let basis = stages::demod_basis(&gain, &off, if bin { 2 } else { 0 })?;
            weight[fi] = (basis.ab_scale / *first.get_or_insert(basis.ab_scale)) as f32;
            let (br, bi) = (basis.r.map(|v| v as f32), basis.i.map(|v| v as f32));
            let taps = [0, 1, 2].map(|t| &words[(fi * 3 + t) * plane..(fi * 3 + t + 1) * plane]);
            let (cos, sin) = (&f.cos, &f.sin);
            (f.ux.par_chunks_mut(strip), f.uy.par_chunks_mut(strip), f.ab.par_chunks_mut(strip), self.invalid.par_chunks_mut(strip))
                .into_par_iter()
                .enumerate()
                .for_each(|(ci, (ux, uy, ab, inv))| {
                    let base = ci * strip;
                    let mut tap = [vec![0f32; w], vec![0f32; w], vec![0f32; w]];
                    for y in 0..ux.len() / w {
                        let (o, at) = (y * w, base + y * w);
                        let inv = &mut inv[o..o + w];
                        for (t, src) in tap.iter_mut().zip(taps) {
                            if bin {
                                let row = (at / w) * 2 * self.info.sensor_width as usize;
                                let sw = self.info.sensor_width as usize;
                                let (a, b) = (&src[row..row + sw], &src[row + sw..row + 2 * sw]);
                                for x in 0..w {
                                    let four = [a[2 * x], a[2 * x + 1], b[2 * x], b[2 * x + 1]].map(|v| v & 0xfff);
                                    t[x] = four.iter().map(|&v| code[v as usize & 2047]).sum();
                                    inv[x] |= 2 * four.contains(&SATURATED) as u8;
                                }
                            } else {
                                for ((t, &v), inv) in t.iter_mut().zip(&src[at..at + w]).zip(inv.iter_mut()) {
                                    *t = code[v as usize & 2047];
                                    *inv |= 2 * (v & 0xfff == SATURATED) as u8;
                                }
                            }
                        }
                        let [a, b, c] = [&tap[0][..w], &tap[1][..w], &tap[2][..w]];
                        let (cs, sn) = (&cos[at..at + w], &sin[at..at + w]);
                        let (ux, uy, ab) = (&mut ux[o..o + w], &mut uy[o..o + w], &mut ab[o..o + w]);
                        for x in 0..w {
                            let r0 = a[x] * br[0] + b[x] * br[1] + c[x] * br[2];
                            let i0 = a[x] * bi[0] + b[x] * bi[1] + c[x] * bi[2];
                            let r = r0 * cs[x] - i0 * sn[x];
                            let i = r0 * sn[x] + i0 * cs[x];
                            let amp = (r * r + i * i).sqrt();
                            let k = if amp > 0.0 { 1.0 / amp } else { 0.0 };
                            ux[x] = r * k;
                            uy[x] = i * k;
                            ab[x] = amp * scale;
                        }
                    }
                });
        }

        // 2. the joint-bilateral filter on the phase vector, a whole row at a time per neighbour
        let p = &self.filter;
        let half = (p.window / 2) as isize;
        let mut kernel = Vec::new();
        for dy in -half..=half {
            for dx in -half..=half {
                let r2 = (dx * dx + dy * dy) as f64;
                kernel.push((dy, dx, (-r2 / (2.0 * p.gaussian_sigma * p.gaussian_sigma)).exp()));
            }
        }
        let total: f64 = kernel.iter().map(|k| k.2).sum();
        let low = p.low_ab as f32;
        let falloff = (-0.5 * p.exp_term) as f32;
        let edge = (p.edge_threshold - 1.0) as f32;
        for f in &mut self.freq {
            let (ux, uy, ab) = (&f.ux[..], &f.uy[..], &f.ab[..]);
            f.phase.par_chunks_mut(strip).zip(self.invalid.par_chunks_mut(strip)).enumerate().for_each(|(ci, (phase, inv))| {
                let (mut sx, mut sy, mut agree) = (vec![0f32; w], vec![0f32; w], vec![0f32; w]);
                for yy in 0..phase.len() / w {
                    let y = ci * STRIP + yy;
                    let c = y * w;
                    let (cx, cy, ca) = (&ux[c..c + w], &uy[c..c + w], &ab[c..c + w]);
                    sx.fill(0.0);
                    sy.fill(0.0);
                    agree.fill(1.0);
                    for &(dy, dx, kw) in &kernel {
                        let kw = (kw / total) as f32;
                        let inner = dx.abs() <= 1 && dy.abs() <= 1 && (dx, dy) != (0, 0);
                        let ny = y as isize + dy;
                        // the columns whose neighbour lies inside the frame
                        let (from, to) = ((-dx).max(0) as usize, (w as isize - dx.max(0)) as usize);
                        if ny < 0 || ny >= h as isize {
                            if inner {
                                agree.iter_mut().for_each(|a| *a += 1.0);
                            }
                            continue;
                        }
                        if inner {
                            agree[..from].iter_mut().for_each(|a| *a += 1.0);
                            agree[to..].iter_mut().for_each(|a| *a += 1.0);
                        }
                        let m = to - from;
                        let nb = (ny as usize * w) as isize + from as isize + dx;
                        let nb = nb as usize;
                        let (nx, nyv, na) = (&ux[nb..nb + m], &uy[nb..nb + m], &ab[nb..nb + m]);
                        let (cx, cy, ca) = (&cx[from..to], &cy[from..to], &ca[from..to]);
                        let (sx, sy, ag) = (&mut sx[from..to], &mut sy[from..to], &mut agree[from..to]);
                        let count = if inner { 1.0 } else { 0.0 };
                        if (dx, dy) == (0, 0) {
                            for x in 0..m {
                                sx[x] += cx[x] * ca[x] * kw;
                                sy[x] += cy[x] * ca[x] * kw;
                            }
                            continue;
                        }
                        for x in 0..m {
                            let cosd = cx[x] * nx[x] + cy[x] * nyv[x];
                            ag[x] += cosd * count;
                            let e = exp_neg(falloff * (1.0 - cosd));
                            let wt = if (ca[x] <= low) | (na[x] <= low) { 1.0 } else { e };
                            let k = na[x] * kw * wt;
                            sx[x] += nx[x] * k;
                            sy[x] += nyv[x] * k;
                        }
                    }
                    let (phase, inv) = (&mut phase[yy * w..(yy + 1) * w], &mut inv[yy * w..(yy + 1) * w]);
                    for x in 0..w {
                        phase[x] = turn(sy[x], sx[x]);
                    }
                    for x in 0..w {
                        inv[x] |= ((agree[x] < edge) & (ca[x] > low)) as u8;
                    }
                }
            });
        }

        // 3. the wrap all three frequencies agree on, the distance from the two high ones, and the confidence
        let range = MODULATION_FREQ_10KHZ.map(|f| stages::unambiguous_range_mm(f) as f32);
        let per = range.map(|r| 1.0 / r);
        let search = stages::wrap_search_count(&MODULATION_FREQ_10KHZ);
        let sq = MODULATION_FREQ_10KHZ.map(|f| (f as f32) * (f as f32));
        let (k0, k1) = (sq[0] / (sq[0] + sq[1]), sq[1] / (sq[0] + sq[1]));
        let apart = self.confidence.max_high_freq_disagreement_mm as f32;
        let weak = self.confidence.min_amplitude as f32 * scale;
        let (p0, p1, p2) = (&self.freq[0].phase[..], &self.freq[1].phase[..], &self.freq[2].phase[..]);
        let (a0, a1, a2) = (&self.freq[0].ab[..], &self.freq[1].ab[..], &self.freq[2].ab[..]);
        let ir_scale = (2.0 / 3.0) / scale;
        let (cos_map, outside) = (&self.cos_map, &self.outside);
        (self.z.par_chunks_mut(strip), self.invalid.par_chunks_mut(strip), ir[..n].par_chunks_mut(strip)).into_par_iter().enumerate().for_each(
            |(ci, (z, inv, ir))| {
                let at = ci * strip;
                let m = z.len();
                let (p0, p1, p2) = (&p0[at..at + m], &p1[at..at + m], &p2[at..at + m]);
                let (a0, a1, a2) = (&a0[at..at + m], &a1[at..at + m], &a2[at..at + m]);
                let (cos_map, outside) = (&cos_map[at..at + m], &outside[at..at + m]);
                for x in 0..m {
                    let (w0, w1, w2) = (p0[x] * range[0], p1[x] * range[1], p2[x] * range[2]);
                    let (mut res, mut b0, mut b1) = (f32::INFINITY, 0f32, 0f32);
                    for n2 in 0..search {
                        let cand = w2 + n2 as f32 * range[2];
                        // floor(v + 0.5) has a vector instruction; round() does not
                        let d0 = w0 + ((cand - w0) * per[0] + 0.5).floor() * range[0];
                        let d1 = w1 + ((cand - w1) * per[1] + 0.5).floor() * range[1];
                        let e = (cand - d0) * (cand - d0) + (cand - d1) * (cand - d1);
                        let better = e < res;
                        res = if better { e } else { res };
                        b0 = if better { d0 } else { b0 };
                        b1 = if better { d1 } else { b1 };
                    }
                    z[x] = (k0 * b0 + k1 * b1) * cos_map[x];
                    let least = a0[x].min(a1[x]).min(a2[x]);
                    inv[x] |= (((b0 - b1).abs() > apart) | (least < weak)) as u8;
                    let sum = (a0[x] * weight[0] + a1[x] * weight[1] + a2[x] * weight[2]) * ir_scale;
                    let v = (sum + 0.5).min(65535.0) as u16;
                    ir[x] = if outside[x] != 0 { 0 } else if inv[x] & 2 != 0 { u16::MAX } else { v };
                }
            },
        );

        // 4. drop points far from the depth of their neighbours, then write millimetres
        self.valid_before.copy_from_slice(&self.invalid);
        let (z, bad) = (&self.z[..], &self.valid_before[..]);
        let (avg, min) = (self.confidence.outlier_avg_mm as f32, self.confidence.outlier_min_mm as f32);
        depth[..n].par_chunks_mut(strip).enumerate().for_each(|(ci, out)| {
            let (mut lo, mut hi) = (vec![0f32; w], vec![0f32; w]);
            for yy in 0..out.len() / w {
                let y = ci * STRIP + yy;
                lo.fill(f32::INFINITY);
                hi.fill(f32::NEG_INFINITY);
                for ny in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                    for dx in -1isize..=1 {
                        if ny == y && dx == 0 {
                            continue;
                        }
                        let (from, to) = ((-dx).max(0) as usize, (w as isize - dx.max(0)) as usize);
                        let nb = (ny * w) as isize + from as isize + dx;
                        let (nb, m) = (nb as usize, to - from);
                        let (nz, nbad) = (&z[nb..nb + m], &bad[nb..nb + m]);
                        let (lo, hi) = (&mut lo[from..to], &mut hi[from..to]);
                        for x in 0..m {
                            let ok = nbad[x] == 0;
                            lo[x] = lo[x].min(if ok { nz[x] } else { f32::INFINITY });
                            hi[x] = hi[x].max(if ok { nz[x] } else { f32::NEG_INFINITY });
                        }
                    }
                }
                let (z, bad) = (&z[y * w..(y + 1) * w], &bad[y * w..(y + 1) * w]);
                let out = &mut out[yy * w..(yy + 1) * w];
                for x in 0..w {
                    let (dmin, dmax) = ((z[x] - lo[x]).abs(), (z[x] - hi[x]).abs());
                    let lonely = lo[x] > hi[x];
                    let far = !lonely & ((dmin + dmax) * 0.5 > avg) & (dmin > min);
                    let v = (z[x] + 0.5).clamp(0.0, 65535.0) as u16;
                    out[x] = if (bad[x] != 0) | far { 0 } else { v };
                }
            }
        });
        Ok(())
    }
}
