//! A stand-in for Microsoft's `libdepthengine`, for the Orbbec Femto Bolt on macOS.
//! It exports the plugin interface that OrbbecSDK_v2 loads (k4aplugin.h) and decodes with kinect_dk.
//!
//! Environment:
//!   BOLT_DUMP_DIR     save the calibration, raw frames and their facts here
//!   BOLT_DUMP_FRAMES  how many raw frames to save (default 6)
//!   BOLT_THREADS      threads for the fast engine (default 4); 0 uses kinect_dk's own engine
//!   BOLT_PACKING      code0..code4, linear: which bits of a 16-bit word hold the sample (default code0)
//!
//! When the calibration can't be read, the infrared picture is still made, without calibration.

pub mod fast;

use k4a::depth::wire::{self, BoltPacking};
use k4a::depth::{BoltFrame, DepthEngine, DepthOptions, ModeInfo};
use k4a::proto::DepthMode;
use std::ffi::c_void;
use std::io::Write;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::PathBuf;

const OK: i32 = 0;
const BAD_INPUT_SIZE: i32 = 1;
const BAD_OUTPUT_SIZE: i32 = 2;
const NULL_INPUT: i32 = 4;
const NULL_OUTPUT: i32 = 5;
const NULL_ENGINE: i32 = 101;
const INIT_FAILED: i32 = 102;
const PROCESS_FAILED: i32 = 205;

/// k4a_depth_engine_output_type_t: passive infrared.
const OUTPUT_PCM: i32 = 2;

#[repr(C)]
pub struct OutputInfo {
    pub width: u16,
    pub height: u16,
    pub sensor_temp: f32,
    pub laser_temp: [f32; 2],
    pub center_of_exposure_in_ticks: u64,
    pub usb_sof_tick: u64,
}

#[repr(C)]
pub struct InputInfo {
    pub sensor_temp: f32,
    pub laser_temp: [f32; 2],
    pub center_of_exposure_in_ticks: u64,
    pub usb_sof_tick: u64,
}

struct Dump {
    dir: PathBuf,
    left: u32,
    index: u32,
}

pub struct Context {
    info: ModeInfo,
    mode: i32,
    packing: BoltPacking,
    engine: Option<DepthEngine>,
    fast: Option<fast::FastEngine>,
    dump: Option<Dump>,
    failures: u32,
}

/// The names of k4a_depth_engine_mode_t.
pub fn depth_mode(mode: i32) -> Option<DepthMode> {
    Some(match mode {
        2 | 6 => DepthMode::NfovBinned,
        3 => DepthMode::PassiveIr,
        4 => DepthMode::NfovUnbinned,
        5 => DepthMode::WfovUnbinned,
        7 => DepthMode::WfovBinned,
        _ => return None,
    })
}

pub fn packing_of(mode: i32, name: Option<&str>) -> BoltPacking {
    if mode == 5 {
        return BoltPacking::Dpcm8;
    }
    match name {
        Some("linear") => BoltPacking::Linear,
        Some(s) => BoltPacking::Code(s.strip_prefix("code").and_then(|n| n.parse().ok()).filter(|n| *n <= 4).unwrap_or(0)),
        None => BoltPacking::Code(0),
    }
}

fn note(dump: &Option<Dump>, line: &str) {
    eprintln!("[bolt-depth] {line}");
    if let Some(d) = dump
        && let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(d.dir.join("notes.txt"))
    {
        let _ = writeln!(f, "{line}");
    }
}

/// Infrared without calibration: for each frequency the three taps are 120 degrees apart, so the
/// amplitude is the length of the vector they make. Good enough to see a person.
pub fn plain_infrared(info: &ModeInfo, data: &[u8], packing: BoltPacking, out: &mut [u16]) -> k4a::depth::Result<()> {
    let n = (info.width * info.height) as usize;
    let mut sum = vec![0f64; n];
    for f in 0..3 {
        let p = [0, 1, 2].map(|t| wire::decode_bolt_plane(info, data, packing, f, t));
        let [a, b, c] = p;
        let (a, b, c) = (a?.samples, b?.samples, c?.samples);
        for i in 0..n {
            let (a, b, c) = (a[i] as f64, b[i] as f64, c[i] as f64);
            let re = (2.0 * a - b - c) / 3.0;
            let im = (b - c) / 3f64.sqrt();
            sum[i] += re.hypot(im);
        }
    }
    for (o, s) in out.iter_mut().zip(sum) {
        *o = s.min(65535.0) as u16;
    }
    Ok(())
}

unsafe extern "C" fn create(
    context: *mut *mut Context,
    cal_size: usize,
    cal: *mut c_void,
    mode: i32,
    input_format: i32,
    _camera_calibration: *mut c_void,
    _callback: *mut c_void,
    _callback_context: *mut c_void,
) -> i32 {
    if context.is_null() {
        return NULL_ENGINE;
    }
    let made = catch_unwind(|| {
        let depth = depth_mode(mode)?;
        let blob: &[u8] = if cal.is_null() { &[] } else { unsafe { std::slice::from_raw_parts(cal as *const u8, cal_size) } };
        let packing = packing_of(mode, std::env::var("BOLT_PACKING").ok().as_deref());
        let dump = std::env::var_os("BOLT_DUMP_DIR").map(PathBuf::from).and_then(|dir| {
            std::fs::create_dir_all(&dir).ok()?;
            let left = std::env::var("BOLT_DUMP_FRAMES").ok().and_then(|s| s.parse().ok()).unwrap_or(6);
            Some(Dump { dir, left, index: 0 })
        });
        if let Some(d) = &dump {
            let _ = std::fs::write(d.dir.join("calibration.bin"), blob);
        }
        note(&dump, &format!("mode {mode} ({depth:?}), input format {input_format}, calibration {cal_size} bytes, {packing:?}"));
        let engine = match DepthEngine::new(blob, depth, DepthOptions::default()) {
            Ok(e) => {
                note(&dump, "calibration read: depth and infrared");
                Some(e)
            }
            Err(e) => {
                note(&dump, &format!("calibration NOT read ({e}): infrared only"));
                None
            }
        };
        let threads = std::env::var("BOLT_THREADS").ok().and_then(|s| s.parse().ok()).unwrap_or(4usize);
        let fast = (engine.is_some() && threads > 0 && packing == BoltPacking::Code(0))
            .then(|| fast::FastEngine::new(blob, depth, threads).ok())
            .flatten();
        note(&dump, &if fast.is_some() { format!("fast engine, {threads} threads") } else { "kinect_dk's engine".into() });
        Some(Context { info: ModeInfo::of(depth), mode, packing, engine, fast, dump, failures: 0 })
    });
    match made {
        Ok(Some(c)) => {
            unsafe { *context = Box::into_raw(Box::new(c)) };
            OK
        }
        _ => INIT_FAILED,
    }
}

impl Context {
    pub fn pixels(&self) -> usize {
        (self.info.width * self.info.height) as usize
    }

    fn save(&mut self, data: &[u8], temps: (f32, f32)) {
        let Some(d) = &mut self.dump else { return };
        if d.left == 0 {
            return;
        }
        let name = format!("raw-mode{}-{:02}.bin", self.mode, d.index);
        let saved = std::fs::write(d.dir.join(&name), data).is_ok();
        d.left -= 1;
        d.index += 1;
        note(&self.dump, &format!("{name}: {} bytes, sensor {:.2} C, laser {:.2} C, saved {saved}", data.len(), temps.0, temps.1));
    }

    /// Depth first, infrared after it, as the SDK expects. A frame that can't be decoded comes out black.
    fn run(&mut self, data: &[u8], temps: (f32, f32), passive: bool, out: &mut [u16]) {
        self.save(data, temps);
        out.fill(0);
        let n = self.pixels();
        let result = if passive {
            wire::decode_bolt_plane(&self.info, data, self.packing, 0, 0).map(|p| {
                for (o, s) in out.iter_mut().zip(p.samples) {
                    *o = s.clamp(0, 65535) as u16;
                }
            })
        } else {
            let (depth, ir) = out.split_at_mut(n);
            match (&mut self.fast, &mut self.engine) {
                (Some(e), _) => {
                    let words: Vec<u16> = data.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect();
                    e.process(&words, temps.0, temps.1, depth, ir)
                }
                (None, Some(e)) => {
                    let frame = BoltFrame { data, packing: self.packing, sensor_temp_c: temps.0, laser_temp_c: temps.1 };
                    e.process_bolt(&frame, Some(depth), Some(ir)).map(|_| ())
                }
                (None, None) => plain_infrared(&self.info, data, self.packing, ir),
            }
        };
        if let Err(e) = result {
            self.failures += 1;
            if self.failures <= 3 {
                note(&self.dump, &format!("frame not decoded: {e}"));
            }
        }
    }
}

unsafe extern "C" fn process(
    context: *mut Context,
    input: *mut c_void,
    input_size: usize,
    output_type: i32,
    output: *mut c_void,
    output_size: usize,
    output_info: *mut OutputInfo,
    input_info: *mut InputInfo,
) -> i32 {
    let Some(c) = (unsafe { context.as_mut() }) else { return NULL_ENGINE };
    if input.is_null() {
        return NULL_INPUT;
    }
    if output.is_null() {
        return NULL_OUTPUT;
    }
    if input_size == 0 {
        return BAD_INPUT_SIZE;
    }
    if output_size < output_bytes(c) {
        return BAD_OUTPUT_SIZE;
    }
    let data = unsafe { std::slice::from_raw_parts(input as *const u8, input_size) };
    // The buffer is the SDK's Vec<uint8_t>; macOS and Linux allocate it on at least 8 bytes.
    let out = unsafe { std::slice::from_raw_parts_mut(output as *mut u16, output_bytes(c) / 2) };
    let temps = unsafe { input_info.as_ref() }.map_or((30.0, 30.0), |i| (i.sensor_temp, i.laser_temp[0]));
    let ran = catch_unwind(AssertUnwindSafe(|| c.run(data, temps, output_type == OUTPUT_PCM, out)));
    if let Some(o) = unsafe { output_info.as_mut() } {
        *o = OutputInfo {
            width: c.info.width as u16,
            height: c.info.height as u16,
            sensor_temp: temps.0,
            laser_temp: [temps.1, 0.0],
            center_of_exposure_in_ticks: 0,
            usb_sof_tick: 0,
        };
    }
    if ran.is_ok() { OK } else { PROCESS_FAILED }
}

fn output_bytes(c: &Context) -> usize {
    c.pixels() * 4
}

unsafe extern "C" fn output_frame_size(context: *mut Context) -> usize {
    unsafe { context.as_ref() }.map_or(0, output_bytes)
}

unsafe extern "C" fn destroy(context: *mut *mut Context) {
    if context.is_null() || unsafe { (*context).is_null() } {
        return;
    }
    unsafe {
        drop(Box::from_raw(*context));
        *context = std::ptr::null_mut();
    }
}

// The colour/depth transform engine. OrbbecSDK_v2 never calls it; it must only exist.
unsafe extern "C" fn te_create(context: *mut *mut c_void, _: *mut c_void, _: *mut c_void, _: *mut c_void) -> i32 {
    if !context.is_null() {
        unsafe { *context = std::ptr::null_mut() };
    }
    INIT_FAILED
}
#[allow(clippy::too_many_arguments)]
unsafe extern "C" fn te_process(
    _: *mut c_void, _: i32, _: i32, _: u32, _: *const c_void, _: usize, _: *const c_void, _: usize, _: *mut c_void,
    _: usize, _: *mut c_void, _: usize,
) -> i32 {
    NULL_ENGINE
}
unsafe extern "C" fn te_size(_: *mut c_void, _: i32) -> usize {
    0
}
unsafe extern "C" fn te_destroy(_: *mut *mut c_void) {}

type Create = unsafe extern "C" fn(*mut *mut Context, usize, *mut c_void, i32, i32, *mut c_void, *mut c_void, *mut c_void) -> i32;
type Process =
    unsafe extern "C" fn(*mut Context, *mut c_void, usize, i32, *mut c_void, usize, *mut OutputInfo, *mut InputInfo) -> i32;
type TeProcess = unsafe extern "C" fn(
    *mut c_void, i32, i32, u32, *const c_void, usize, *const c_void, usize, *mut c_void, usize, *mut c_void, usize,
) -> i32;

/// k4a_plugin_t
#[repr(C)]
pub struct Plugin {
    pub version: [u32; 3],
    pub create: Create,
    pub process: Process,
    pub output_frame_size: unsafe extern "C" fn(*mut Context) -> usize,
    pub destroy: unsafe extern "C" fn(*mut *mut Context),
    pub te_create: unsafe extern "C" fn(*mut *mut c_void, *mut c_void, *mut c_void, *mut c_void) -> i32,
    pub te_process: TeProcess,
    pub te_size: unsafe extern "C" fn(*mut c_void, i32) -> usize,
    pub te_destroy: unsafe extern "C" fn(*mut *mut c_void),
}

/// # Safety
/// `plugin` points to a k4a_plugin_t, or is null.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn k4a_register_plugin(plugin: *mut Plugin) -> bool {
    if plugin.is_null() {
        return false;
    }
    let filled = Plugin {
        version: [2, 0, 0],
        create,
        process,
        output_frame_size,
        destroy,
        te_create,
        te_process,
        te_size,
        te_destroy,
    };
    unsafe { plugin.write(filled) };
    true
}
