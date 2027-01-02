// Live viewer for the Femto Bolt: infrared with skeletons, depth beside it, numbers below. Runs as the normal user.
//   viewer <socket> <session.json> [--quiet] [--shot <file.png> <seconds>] [--max-mb <n>] [--save-far <folder>] [--corner]
// Saves numbers only (but see --save-far): a summary in <session.json>, and every joint of every picture in sessions/joints-<date>.jsonl beside it.
// The same line goes out live as one UDP datagram per picture to 127.0.0.1:8796, whether or not anyone listens.
// With someone there a second datagram follows, the people's silhouette (class Silhouette). It is never saved.
// --save-far (off unless asked for) keeps some raw pictures on this Mac to find out why someone is not seen (class FarSaver).
// --corner: a small window in the bottom left corner of the Mac's own screen, over full-screen windows, never in focus.
// --quiet keeps the window behind the others; --shot draws the window into a file, for tests.
import AppKit
import Vision

typealias Joint = VNHumanBodyPoseObservation.JointName
let W = 640, H = 576, PIXELS = W * H
let MIN_CONFIDENCE: Float = 0.3
let MAX_FROM_MEDIAN = 600  // mm: a joint's depth further than this from the person's median is not theirs
let MAX_FILE_MB = 50.0
let POSSIBLE = 500...6000          // mm: what the camera can measure; anything else is a wrong reading
let LIVE_PORT: UInt16 = 8796, MAX_DATAGRAM = 8000  // bytes
let STEP_BACK = 2.0, GOOD = 2.3...3.3  // metres
let FORGET_SECONDS = 2.0               // someone gone longer than this comes back with a new number
let BRIGHT_PERCENTILE = 0.99, BRIGHT_SECONDS = 0.5
let joints: [(String, Joint)] = [
  ("nose", .nose), ("left eye", .leftEye), ("right eye", .rightEye), ("left ear", .leftEar), ("right ear", .rightEar), ("neck", .neck),
  ("left shoulder", .leftShoulder), ("right shoulder", .rightShoulder), ("left elbow", .leftElbow), ("right elbow", .rightElbow),
  ("left wrist", .leftWrist), ("right wrist", .rightWrist), ("body centre", .root), ("left hip", .leftHip), ("right hip", .rightHip),
  ("left knee", .leftKnee), ("right knee", .rightKnee), ("left ankle", .leftAnkle), ("right ankle", .rightAnkle)]
let bones = [("left ear", "left eye"), ("left eye", "nose"), ("right ear", "right eye"), ("right eye", "nose"), ("nose", "neck"),
  ("neck", "left shoulder"), ("left shoulder", "left elbow"), ("left elbow", "left wrist"), ("neck", "right shoulder"),
  ("right shoulder", "right elbow"), ("right elbow", "right wrist"), ("neck", "body centre"), ("body centre", "left hip"),
  ("left hip", "left knee"), ("left knee", "left ankle"), ("body centre", "right hip"), ("right hip", "right knee"), ("right knee", "right ankle")]
let torso = ["neck", "left shoulder", "right shoulder", "body centre", "left hip", "right hip"]

struct Found { var x: Double, y: Double, confidence: Float, mm: Int? }
/// row: x, y (tenths of a pixel), mm, confidence (thousandths) for every joint in the order of `joints`; 0,0,0,0 is nothing.
/// A negative mm was measured but is too far from the body to be this joint's.
struct Person { var joints: [String: Found]; var torsoMM: Int?; var row: [Int]; var number = 0 }
struct Packet { var time = 0.0, frame: UInt32 = 0, dropped: UInt32 = 0; var depth: [UInt16], ir: [UInt16] }
struct Shown { var ir: CGImage, depth: CGImage, outline: CGImage?; var people: [Person]; var main: Int?, metres: Double?, lost: Double, lostNow: Double, full: Bool; var fps: Double, poseMS: Double, dropped: UInt32; var valid: Double, badDepth: Bool, saving: String }

func median(_ v: [Int]) -> Int? { v.isEmpty ? nil : v.sorted()[v.count / 2] }
func fail(_ s: String) -> Never { FileHandle.standardError.write((s + "\n").data(using: .utf8)!); exit(1) }

/// One picture as a JSON line. t (seconds) and capture (ms) are both when the picture reached this Mac's camera part, by its clock.
/// People who would take the line over `limit` bytes are left out.
func jointLine(_ p: Packet, _ people: [Person], limit: Int = .max) -> [UInt8] {
  var line = String(format: "{\"t\":%.3f,\"capture\":%.1f,\"n\":%u,\"p\":[", p.time, p.time * 1000, p.frame), first = true
  for who in people {
    let one = (first ? "" : ",") + "[\(who.number),\(who.torsoMM ?? 0)," + who.row.map(String.init).joined(separator: ",") + "]"
    if line.utf8.count + one.utf8.count + 4 > limit { break }
    line += one; first = false
  }
  return Array((line + "]}\n").utf8)
}

/// Sends each picture's line to this Mac only. Never waits: whatever cannot go out at once is dropped.
final class LiveOut {
  private let fd = socket(AF_INET, SOCK_DGRAM, 0)
  private var to = sockaddr_in()
  init() {
    to.sin_len = UInt8(MemoryLayout<sockaddr_in>.size); to.sin_family = sa_family_t(AF_INET)
    to.sin_port = LIVE_PORT.bigEndian; to.sin_addr.s_addr = UInt32(0x7f00_0001).bigEndian  // 127.0.0.1
    if fd >= 0 { _ = fcntl(fd, F_SETFL, O_NONBLOCK) } else { print("live joints are off: no socket"); fflush(stdout) }
  }
  func send(_ bytes: [UInt8]) {
    guard fd >= 0 else { return }
    _ = withUnsafePointer(to: &to) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { sendto(fd, bytes, bytes.count, MSG_DONTWAIT, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
  }
}

/// How the camera is tilted, from the lowest ankle at different distances: the floor's drop per mm of distance. 0 (level)
/// until the ankles were seen over 400 mm of distance.
struct FloorLine {
  private var y = [Double](repeating: 0, count: 50), n = [Int](repeating: 0, count: 50)   // per 100 mm of distance
  private(set) var slope = 0.0
  init(slope: Double = 0) { self.slope = slope }
  mutating func add(_ z: Double, _ down: Double) {
    let b = Int(z / 100); guard b >= 10, b < 50 else { return }
    n[b] += 1; y[b] += (down - y[b]) / Double(min(n[b], 300))
    guard n[b] % 10 == 0 else { return }
    let use = (0..<50).filter { n[$0] >= 15 }; guard let a = use.first, let c = use.last, c - a >= 4, use.count >= 3 else { return }
    var w = 0.0, sx = 0.0, sy = 0.0, sxx = 0.0, sxy = 0.0
    for i in use { let k = Double(min(n[i], 300)), x = Double(i) * 100 + 50; w += k; sx += k * x; sy += k * y[i]; sxx += k * x * x; sxy += k * x * y[i] }
    slope = max(-0.25, min(0.25, (w * sxy - sx * sy) / (w * sxx - sx * sx)))
  }
}

/// The people's shape as a mask of 160 x 144 cells (4 x 4 depth pixels each), not mirrored: what stands at each person's own
/// distance, hangs together with their joints and is near their skeleton, without the floor. `mask` gives it as the camera sees
/// it, for the window. What is sent (`sent`) is one grid at the farthest person's distance, with everybody at their true place.
final class Silhouette {
  static let w = W / 4, h = H / 4, cells = w * h
  static let DEPTH = 450.0, PIXELS_NEEDED: UInt8 = 8     // mm each way from the body; of a cell's 16 pixels
  static let UNDER_ANKLE = 50.0, LENS = 504.0            // mm: the floor is 80 under the ankle, and 30 over it goes too; pixels
  static let HOLE = 12, SPECK = 6                        // cells: smaller holes are filled, smaller loose bits dropped
  static let JUMP = 400.0, AGREE = 350.0, HOLD = 0.3     // mm: a distance that changes more is not believed for HOLD s; torso joints this close agree
  static let GROWTH = 1.6, NEWCOMER = 0.5                // times the usual size; s someone new must last while others are there: false people are short
  static let ZONE_CONFIDENCE = 100                       // thousandths: a weak joint still says where a hand or foot may be
  /// From the skeleton outwards, mm: hair, clothes, hands and feet fit in. A bone with a missing end counts as its other joint.
  private static let torsoR = 300.0, headR = 250.0, limbR = 180.0, thighR = 230.0, footR = 230.0
  private static let index = Dictionary(uniqueKeysWithValues: joints.enumerated().map { ($1.0, $0) })
  private static let zone: [(Int, Int, Double)] = ([("neck", "body centre", torsoR), ("left shoulder", "left hip", torsoR), ("right shoulder", "right hip", torsoR),
    ("left shoulder", "right shoulder", torsoR), ("left hip", "right hip", torsoR), ("neck", "nose", headR), ("nose", "nose", headR), ("left ear", "right ear", headR),
    ("left shoulder", "left elbow", limbR), ("left elbow", "left wrist", limbR), ("right shoulder", "right elbow", limbR), ("right elbow", "right wrist", limbR),
    ("left hip", "left knee", thighR), ("left knee", "left ankle", limbR), ("right hip", "right knee", thighR), ("right knee", "right ankle", limbR),
    ("left ankle", "left ankle", footR), ("right ankle", "right ankle", footR)] as [(String, String, Double)]).map { (index[$0.0]!, index[$0.1]!, $0.2) }
  /// Where the next joint is missing the limb may still go on from here: joint, the missing one, mm
  private static let open: [(Int, Int, Double)] = [("left hip", "left knee", 600.0), ("right hip", "right knee", 600.0), ("left elbow", "left wrist", 400.0), ("right elbow", "right wrist", 400.0), ("left knee", "left ankle", 550.0), ("right knee", "right ankle", 550.0)].map { (index[$0.0]!, index[$0.1]!, $0.2) }

  private final class Known {
    var first: Double, last: Double, z: Double?, strange: Double?, floor: (z: Double, down: Double)?, usual = 0.0, grown: Double?
    var places = [(x: Double, y: Double, at: Double)?](repeating: nil, count: joints.count)
    var before = [UInt8](repeating: 0, count: cells), before2 = [UInt8](repeating: 0, count: cells), out = [UInt8](repeating: 0, count: cells)
    var reach = [Float](repeating: .infinity, count: cells), box = (0, 0, -1, -1)   // distance to the skeleton over what is allowed there, 1 is the limit; the cells within
    init(_ t: Double) { first = t; last = t }
  }
  private var known: [Int: Known] = [:], lastFrame: UInt32 = 0
  var line = FloorLine()
  var always = false                                     // for tests on single pictures
  private(set) var farthest = 0, sent: [UInt8] = [], times: [Double] = []

  /// nil when nobody has a distance
  func mask(_ p: Packet, _ people: [Person]) -> [UInt8]? {
    let start = ProcessInfo.processInfo.systemUptime
    defer { times.append((ProcessInfo.processInfo.systemUptime - start) * 1000); if times.count > 20000 { times.removeFirst(10000) } }
    if p.frame < lastFrame || p.frame > lastFrame + 2 { known = [:] }
    lastFrame = p.frame; known = known.filter { p.time - $0.value.last <= FORGET_SECONDS }
    var here: [(Known, Double)] = []
    for who in people {
      let isNew = known[who.number] == nil, k = known[who.number] ?? Known(p.time), others = known.contains { $0.key != who.number && p.time - $0.value.last < 0.5 && $0.value.first < k.first }
      known[who.number] = k; if p.time - k.last > 0.1 { clear(k) }
      k.last = p.time; steady(k, who, p.time)
      // someone new gets no shape yet: most false people last one picture, those on the wall behind a dancer up to a third of a second
      if !always && (isNew || others && p.time - k.first < Self.NEWCOMER) { continue }
      guard let z = k.z else { continue }
      var low: (z: Double, down: Double)? = nil
      for name in ["left ankle", "right ankle"] {
        guard let a = who.joints[name] else { continue }
        let own = a.mm.map(Double.init), distance = own.map { abs($0 - z) < Self.JUMP ? $0 : z } ?? z, under: Double = (a.y - Double(H) / 2) / Self.LENS * distance
        if under > low?.down ?? -.infinity { low = (distance, under) }
      }
      if let low { k.floor = low; if who.joints.count > 12 { line.add(low.z, low.down) } }
      reach(k, who, z, p.time); k.out = [UInt8](repeating: 0, count: Self.cells)
      add(who, p.depth, z, k); here.append((k, z))
    }
    guard !here.isEmpty else { return nil }
    // what two people both claim is the one's whose skeleton is nearer
    if here.count > 1 { for i in 0..<Self.cells {
      var best = -1; for (n, a) in here.enumerated() where a.0.out[i] == 1 { if best < 0 { best = n } else if a.0.reach[i] < here[best].0.reach[i] { here[best].0.out[i] = 0; best = n } else { a.0.out[i] = 0 } }
    } }
    for (k, z) in here {
      fillHoles(&k.out); let now = k.out
      // A cell that was there in both pictures before stays for one more: no flicker, and nothing appears late.
      for i in 0..<Self.cells where k.before[i] & k.before2[i] == 1 { k.out[i] = 1 }
      // a shape that suddenly grows has caught something else: the one before stays, for HOLD s at most
      let size = Double(now.reduce(0) { $0 + Int($1) }) * z * z
      if k.usual > 0, size > Self.GROWTH * k.usual, p.time - (k.grown ?? p.time) < Self.HOLD { k.grown = k.grown ?? p.time; k.out = k.before; continue }
      k.usual = k.grown != nil && size > Self.GROWTH * k.usual ? size : max(size, k.usual * 0.995); k.grown = nil
      k.before2 = k.before; k.before = now
    }
    var all = [UInt8](repeating: 0, count: Self.cells)
    for (k, _) in here { for i in 0..<Self.cells { all[i] |= k.out[i] } }
    let far = here.map { $0.1 }.max()!; farthest = Int(far.rounded())
    if here.count == 1 { sent = all } else {
      sent = [UInt8](repeating: 0, count: Self.cells)
      for (k, z) in here { place(k.out, far / z) }
      fillHoles(&sent)
    }
    return all
  }

  private func clear(_ k: Known) { for i in 0..<Self.cells { k.before[i] = 0; k.before2[i] = 0 } }

  /// The person's distance: the torso joints that agree, smoothed; a jump counts only once it has lasted.
  private func steady(_ k: Known, _ who: Person, _ t: Double) {
    guard var mm = who.torsoMM.map(Double.init) else { return }
    let v = torso.compactMap { who.joints[$0]?.mm.map(Double.init) }.sorted()
    if v.count > 2 {
      var best: ArraySlice<Double> = []
      for i in v.indices { let group = v[i...].prefix { $0 - v[i] <= Self.AGREE }; if group.count > best.count || group.count == best.count && k.z != nil && abs(group.first! - k.z!) < abs(best.first! - k.z!) { best = group } }
      if mm < best.first! || mm > best.last! { mm = best[best.startIndex + best.count / 2] }
    }
    guard let z = k.z else { k.z = mm; return }
    if abs(mm - z) > Self.JUMP { k.strange = k.strange ?? t; if t - k.strange! < Self.HOLD { return }; k.z = mm } else { k.z = z + 0.5 * (mm - z) }
    k.strange = nil
  }

  /// How far each cell is from the skeleton. A joint that is missing keeps its last place for HOLD s.
  private func reach(_ k: Known, _ who: Person, _ z: Double, _ t: Double) {
    for i in joints.indices where who.row[i * 4 + 3] > Self.ZONE_CONFIDENCE { k.places[i] = (Double(who.row[i * 4]) / 40, Double(who.row[i * 4 + 1]) / 40, t) }   // in cells
    let at = k.places.map { q in q.flatMap { t - $0.at <= Self.HOLD ? $0 : nil } }, scale = Self.LENS / z / 4
    for i in 0..<Self.cells { k.reach[i] = .infinity }
    k.box = (Self.w, Self.h, -1, -1)
    func bone(_ a: (x: Double, y: Double, at: Double), _ b: (x: Double, y: Double, at: Double), _ mm: Double) {
      let r = Float(mm * scale), ax = Float(a.x), ay = Float(a.y), dx = Float(b.x) - ax, dy = Float(b.y) - ay, l = max(dx * dx + dy * dy, 1e-6)
      let x0 = max(0, Int(min(ax, ax + dx) - r)), x1 = min(Self.w - 1, Int(max(ax, ax + dx) + r)), y0 = max(0, Int(min(ay, ay + dy) - r)), y1 = min(Self.h - 1, Int(max(ay, ay + dy) + r))
      guard x0 <= x1, y0 <= y1 else { return }
      k.box = (min(k.box.0, x0), min(k.box.1, y0), max(k.box.2, x1), max(k.box.3, y1))
      k.reach.withUnsafeMutableBufferPointer { o in for y in y0...y1 { for x in x0...x1 {
        let px = Float(x) + 0.5 - ax, py = Float(y) + 0.5 - ay, s = min(1, max(0, (px * dx + py * dy) / l)), ex = px - s * dx, ey = py - s * dy, d = (ex * ex + ey * ey) / (r * r)
        if d < o[y * Self.w + x] { o[y * Self.w + x] = d }   // squared
      } } }
    }
    for (a, b, r) in Self.zone { if let p = at[a] ?? at[b] { bone(p, at[b] ?? p, r) } }
    for (a, b, r) in Self.open where at[b] == nil { if let p = at[a] { bone(p, p, r) } }
  }

  private func add(_ who: Person, _ depth: [UInt16], _ z: Double, _ k: Known) {
    let w = Self.w, h = Self.h, lo = UInt16(max(1, z - Self.DEPTH)), hi = z + Self.DEPTH, (x0, y0, x1, y1) = k.box
    guard x0 <= x1, y0 <= y1 else { return }
    var near = [UInt8](repeating: 0, count: Self.cells)
    depth.withUnsafeBufferPointer { d in near.withUnsafeMutableBufferPointer { n in
      for v in y0 * 4..<(y1 + 1) * 4 {
        // the floor as a limit on the depth in this row: (v - middle) / LENS * depth <= its height there
        var far = hi; let drop = Double(v - H / 2) / Self.LENS - line.slope
        if let f = k.floor, v > H / 2, drop > 0.02 { far = min(far, max(0, f.down + Self.UNDER_ANKLE - line.slope * f.z) / drop) }
        if far < Double(lo) { continue }
        let top = UInt16(min(65534, far)), span = top - lo, row = v * W, cell = v / 4 * w
        for u in x0 * 4..<(x1 + 1) * 4 { n[cell + u >> 2] &+= (d[row + u] &- lo) <= span ? 1 : 0 }
      }
      for i in 0..<Self.cells where k.reach[i] > 1 { n[i] = 0 }
    } }
    // from the joints outwards, over cells that touch, also at a corner
    var seen = [Bool](repeating: false, count: Self.cells), list: [Int] = []; list.reserveCapacity(6000)
    for j in who.joints.values {
      let cx = Int(j.x) / 4, cy = Int(j.y) / 4; var at = 0; list.removeAll(keepingCapacity: true)
      for y in max(0, cy - 1)...max(0, min(h - 1, cy + 1)) where y < h { for x in max(0, cx - 1)...max(0, min(w - 1, cx + 1)) where x < w {
        let i = y * w + x; if near[i] >= Self.PIXELS_NEEDED && !seen[i] { seen[i] = true; list.append(i) }
      } }
      while at < list.count {
        let i = list[at], x = i % w, y = i / w; at += 1
        for yy in max(0, y - 1)...min(h - 1, y + 1) { for xx in max(0, x - 1)...min(w - 1, x + 1) {
          let q = yy * w + xx; if near[q] >= Self.PIXELS_NEEDED && !seen[q] { seen[q] = true; list.append(q) }
        } }
      }
      if list.count >= Self.SPECK { for i in list { k.out[i] = 1 } }
    }
  }

  /// One person's mask into `sent`, `f` times nearer to the picture's middle; looked up backwards and between cells, so no holes.
  private func place(_ m: [UInt8], _ f: Double) {
    let w = Self.w, h = Self.h, cx = Double(w) / 2, cy = Double(h) / 2
    for y in 0..<h { let v = (Double(y) + 0.5 - cy) * f + cy - 0.5; if v <= -1 || v >= Double(h) { continue }; let y0 = Int(v.rounded(.down)), b = v - Double(y0)
      for x in 0..<w { let u = (Double(x) + 0.5 - cx) * f + cx - 0.5; if u <= -1 || u >= Double(w) { continue }; let x0 = Int(u.rounded(.down)), a = u - Double(x0)
        func at(_ i: Int, _ j: Int) -> Double { m[min(h - 1, max(0, j)) * w + min(w - 1, max(0, i))] == 1 ? 1 : 0 }
        if (1 - b) * ((1 - a) * at(x0, y0) + a * at(x0 + 1, y0)) + b * ((1 - a) * at(x0, y0 + 1) + a * at(x0 + 1, y0 + 1)) >= 0.5 { sent[y * w + x] = 1 } } }
  }

  private func fillHoles(_ m: inout [UInt8]) {
    let w = Self.w, h = Self.h
    var seen = [Bool](repeating: false, count: Self.cells), list: [Int] = []
    for s in 0..<Self.cells where m[s] == 0 && !seen[s] {
      list.removeAll(keepingCapacity: true); list.append(s); seen[s] = true; var at = 0, open = false
      while at < list.count {
        let i = list[at], x = i % w, y = i / w; at += 1
        if x == 0 || y == 0 || x == w - 1 || y == h - 1 { open = true }
        if x > 0, m[i - 1] == 0, !seen[i - 1] { seen[i - 1] = true; list.append(i - 1) }
        if x < w - 1, m[i + 1] == 0, !seen[i + 1] { seen[i + 1] = true; list.append(i + 1) }
        if y > 0, m[i - w] == 0, !seen[i - w] { seen[i - w] = true; list.append(i - w) }
        if y < h - 1, m[i + w] == 0, !seen[i + w] { seen[i + w] = true; list.append(i + w) }
      }
      if !open && list.count < Self.HOLE { for i in list { m[i] = 1 } }
    }
  }

  /// One bit per cell, rows top to bottom, left to right, the highest bit first.
  func message(_ p: Packet, _ m: [UInt8]) -> [UInt8] {
    var bits = Data(count: Self.cells / 8)
    bits.withUnsafeMutableBytes { (b: UnsafeMutableRawBufferPointer) in for i in 0..<Self.cells where m[i] == 1 { b[i >> 3] |= 0x80 >> UInt8(i & 7) } }
    return Array((String(format: "{\"t\":%.3f,\"capture\":%.1f,\"n\":%u,\"m\":{\"w\":%d,\"h\":%d,\"z\":%d,\"b\":\"", p.time, p.time * 1000, p.frame, Self.w, Self.h, farthest)
      + bits.base64EncodedString() + "\"}}\n").utf8)
  }

  /// The mask's border cells, for the window.
  static func outline(_ m: [UInt8]) -> CGImage {
    var out = Data(count: cells * 4)
    out.withUnsafeMutableBytes { (b: UnsafeMutableRawBufferPointer) in
      let o = b.bindMemory(to: UInt32.self)
      for y in 1..<h - 1 { for x in 1..<w - 1 { let i = y * w + x; if m[i] == 1 && m[i - 1] & m[i + 1] & m[i - w] & m[i + w] == 0 { o[i] = 0xb0b0_b0b0 } } }
    }
    return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: CGDataProvider(data: out as CFData)!, decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
  }
  func report() -> String? {
    guard !times.isEmpty else { return nil }
    let s = times.sorted(); return String(format: "silhouette: %d pictures, %.2f ms typical, %.2f ms 99%%, %.2f ms worst, floor slope %.2f", s.count, s[s.count / 2], s[s.count * 99 / 100], s[s.count - 1], line.slope)
  }
}

/// Every joint of every picture, one line per picture, written at once, so a crash loses nothing that was seen before it.
final class Recorder {
  private let folder: String, limit: Int
  private var fd: Int32 = -1, size = 0
  private(set) var full = false
  init(_ folder: String, megabytes: Double) { self.folder = folder; limit = Int(megabytes * 1_000_000) }
  private func create() {
    try? FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd_HHmmss"
    let name = folder + "/joints-" + f.string(from: Date())
    for i in 1...9 {  // O_EXCL: an older file is never overwritten
      let path = name + (i == 1 ? "" : "-\(i)") + ".jsonl"
      fd = open(path, O_WRONLY | O_CREAT | O_EXCL | O_APPEND, 0o600)
      if fd >= 0 { print("joints: \(path)"); fflush(stdout); break }
      if errno != EEXIST { break }
    }
    guard fd >= 0 else { stop("cannot save joints in \(folder): \(String(cString: strerror(errno)))"); return }
    put(Array(("{\"format\":\"bolt-joints-1\",\"picture\":[\(W),\(H)],\"joints\":[" + joints.map { "\"\($0.0)\"" }.joined(separator: ",") + "]}\n").utf8))
  }
  private func stop(_ why: String) { full = true; print(why); fflush(stdout); if fd >= 0 { close(fd); fd = -1 } }
  private func put(_ bytes: [UInt8]) {
    if size + bytes.count > limit { stop("joints file is full, no more joints saved"); return }
    if write(fd, bytes, bytes.count) != bytes.count { stop("joints file: \(String(cString: strerror(errno)))"); return }
    size += bytes.count
  }
  func add(_ p: Packet, _ people: [Person]) {
    if full { return }
    if fd < 0 { create(); if full { return } }
    put(jointLine(p, people))
  }
}

/// Is the depth any good? The share of possible readings in the middle of the picture (half its width and height), and whether
/// people were found with no possible distance on most of their joints for over 2 s. A picture without people changes nothing
/// until nobody was there for 2 s; it is over once the pictures were good for 1 s.
final class DepthCheck {
  private var since: Double?, good: Double?, last = 0.0
  private(set) var valid = 0.0, bad = false
  static func wrong(_ p: Person) -> Bool { !p.joints.isEmpty && p.joints.values.filter { $0.mm == nil }.count * 2 > p.joints.count }
  func update(_ p: Packet, _ people: [Person]) {
    var n = 0
    p.depth.withUnsafeBufferPointer { d in for y in stride(from: H / 4, to: H * 3 / 4, by: 2) { for x in stride(from: W / 4, to: W * 3 / 4, by: 2) where POSSIBLE.contains(Int(d[y * W + x])) { n += 1 } } }
    valid = Double(n) / Double(W / 4 * (H / 4))
    if people.isEmpty { if p.time - last > 2 { since = nil; good = nil } } else {
      last = p.time
      if people.allSatisfy(Self.wrong) { since = since ?? p.time; good = nil } else { good = good ?? p.time; if p.time - good! >= 1 { since = nil } }
    }
    bad = since.map { p.time - $0 > 2 } ?? false
  }
}

/// --save-far: raw depth and infrared pairs, unprocessed (640 x 576 depth, then infrared, 16 bits), in a new folder per run, with
/// one line each in index.jsonl. At most 60 a run: 15 taken every 10 s whatever happens, 45 at most every 2 s while nobody is
/// found, the person is beyond 2.3 m, or their distance is missing or impossible.
final class FarSaver {
  static let ALL = 60, ALWAYS = 15, EVERY = 10.0, WHY_EVERY = 2.0, FAR = 2300, FREE: Int64 = 1_000_000_000
  private let folder: String, queue = DispatchQueue(label: "save-far", qos: .utility), lock = NSLock()
  private var always = 0, why = 0, lastAlways = -Double.infinity, lastWhy = -Double.infinity, busy = false, off = false
  private(set) var saved = 0
  init?(_ parent: String) {
    let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd_HHmmss"
    folder = parent + "/" + f.string(from: Date())
    guard Self.free(parent) > Self.FREE else { print("save-far is off: less than 1 GB free on this Mac"); return nil }
    do { try FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700]) } catch { print("save-far is off: \(error.localizedDescription)"); return nil }
    print("save-far: saving up to \(Self.ALL) raw pictures of this run (at most 90 MB) on this Mac only: \(folder)")
  }
  private static func free(_ path: String) -> Int64 {
    var s = statfs(); return statfs((path as NSString).deletingLastPathComponent, &s) == 0 ? Int64(s.f_bavail) * Int64(s.f_bsize) : 0
  }
  var text: String { lock.lock(); defer { lock.unlock() }; return off ? "raw pictures: stopped" : "raw pictures \(saved) of \(Self.ALL)" }
  /// Called for every picture; the writing happens elsewhere and never holds the camera up.
  func add(_ p: Packet, _ people: [Person]) {
    lock.lock(); defer { lock.unlock() }
    if busy || off { return }
    let reason: String
    if always < Self.ALWAYS && p.time - lastAlways >= Self.EVERY { reason = "every 10 s"; always += 1; lastAlways = p.time }
    else {
      guard why < Self.ALL - Self.ALWAYS, p.time - lastWhy >= Self.WHY_EVERY else { return }
      if people.isEmpty { reason = "nobody" } else if people.contains(where: { DepthCheck.wrong($0) || $0.torsoMM == nil }) { reason = "no distance" }
      else if people.contains(where: { $0.torsoMM! > Self.FAR }) { reason = "far" } else { return }
      why += 1; lastWhy = p.time
    }
    busy = true; let number = always + why
    queue.async {
      let path = self.folder + String(format: "/%02d-", number) + reason.replacingOccurrences(of: " ", with: "-") + ".pair"
      var data = p.depth.withUnsafeBytes { Data($0) }; p.ir.withUnsafeBytes { data.append(contentsOf: $0) }
      var ok = Self.free(self.folder) > Self.FREE && FileManager.default.createFile(atPath: path, contents: data, attributes: [.posixPermissions: 0o600])
      if ok, let h = fopen(self.folder + "/index.jsonl", "a") {
        let line = Array("{\"file\":\"\((path as NSString).lastPathComponent)\",\"why\":\"\(reason)\",\"line\":".utf8) + jointLine(p, people).dropLast() + Array("}\n".utf8)
        ok = fwrite(line, 1, line.count, h) == line.count; fclose(h)
      }
      self.lock.lock(); self.busy = false; if ok { self.saved += 1 } else { self.off = true; print("save-far stopped: no room or no write access"); fflush(stdout) }; self.lock.unlock()
    }
  }
  func report() -> String { queue.sync {}; return "save-far: \(saved) raw pictures in \(folder)" }
}

/// Gives people steady numbers (nearest to where they were), picks the main person, and counts the time without anyone.
final class Tracker {
  private struct Track { var number: Int, x: Double, y: Double, mm: Int?, seen: Double }
  private var tracks: [Track] = [], nextNumber = 1, recent: [Int] = [], lastTime: Double?, lastSeen: Double?
  private(set) var main: Int?, lost = 0.0, lostNow = 0.0
  var metres: Double? { median(recent).map { Double($0) / 1000 } }
  func update(_ people: inout [Person], _ time: Double) {
    let dt = min(0.2, max(0, time - (lastTime ?? time))); lastTime = time  // a stopped camera is not a lost person
    tracks.removeAll { time - $0.seen > FORGET_SECONDS }
    let at = people.map { p -> (Double, Double) in
      let t = torso.compactMap { p.joints[$0] }, f = t.isEmpty ? Array(p.joints.values) : t
      return (f.map { $0.x }.reduce(0, +) / Double(f.count), f.map { $0.y }.reduce(0, +) / Double(f.count))
    }
    var pairs: [(Double, Int, Int)] = []
    for (i, p) in people.enumerated() { for (j, t) in tracks.enumerated() {
      let far = hypot(at[i].0 - t.x, at[i].1 - t.y)
      if far > min(260, 110 + 300 * (time - t.seen)) { continue }
      if let a = p.torsoMM, let b = t.mm, abs(a - b) > 800 { continue }
      pairs.append((far, i, j))
    } }
    var used = Set<Int>()
    for (_, i, j) in pairs.sorted(by: { $0.0 < $1.0 }) where people[i].number == 0 && !used.contains(j) {
      people[i].number = tracks[j].number; used.insert(j)
      tracks[j] = Track(number: tracks[j].number, x: at[i].0, y: at[i].1, mm: people[i].torsoMM ?? tracks[j].mm, seen: time)
    }
    for i in people.indices where people[i].number == 0 {
      people[i].number = nextNumber; nextNumber += 1
      tracks.append(Track(number: people[i].number, x: at[i].0, y: at[i].1, mm: people[i].torsoMM, seen: time))
    }
    if people.isEmpty { if lastSeen != nil { lost += dt; lostNow += dt } } else { lastSeen = time; lostNow = 0 }
    // The main person stays the same until gone for half a second; then it is whoever shows the most joints.
    if !people.contains(where: { $0.number == main }), !(tracks.contains { $0.number == main && time - $0.seen < 0.5 }) {
      main = people.max { $0.joints.count < $1.joints.count }?.number; recent = []
    }
    if let mm = people.first(where: { $0.number == main })?.torsoMM { recent.append(mm); if recent.count > 9 { recent.removeFirst() } }
  }
}

/// Numbers per second, kept in memory and written when the camera stops.
final class Session {
  private let path: String, lock = NSLock()
  private var seconds: [[String: Any]] = [], seen: [String: Int] = [:], personFrames = 0, frames = 0
  var lost = 0.0
  private var now = 0, count = 0, pose: [Double] = [], most = 0, least = 0, last: [Person] = []
  init(_ path: String) { self.path = path }
  func add(_ people: [Person], poseMS: Double, lost: Double) {
    lock.lock(); defer { lock.unlock() }
    self.lost = lost
    let t = Int(Date().timeIntervalSince1970)
    if t != now { close(); now = t; least = people.count }
    count += 1; frames += 1; pose.append(poseMS); last = people
    most = max(most, people.count); least = min(least, people.count)
    for p in people { personFrames += 1; for k in p.joints.keys { seen[k, default: 0] += 1 } }
  }
  private func close() {
    guard count > 0 else { return }
    let people: [[String: Any]] = last.map { p in
      var j: [String: Any] = [:]
      for (k, f) in p.joints { j[k] = ["confidence": (Double(f.confidence) * 100).rounded() / 100, "mm": f.mm as Any? ?? NSNull()] }
      return ["number": p.number, "joints_found": p.joints.count, "torso_mm": p.torsoMM as Any? ?? NSNull(), "joints": j]
    }
    seconds.append(["time": now, "fps": count, "pose_ms": (pose.sorted()[pose.count / 2] * 10).rounded() / 10, "people_min": least, "people_max": most, "people": people])
    count = 0; pose = []; most = 0; last = []
  }
  func save() {
    lock.lock(); defer { lock.unlock() }
    close()
    guard frames > 0 else { return }
    let share = seen.mapValues { (Double($0) / Double(max(personFrames, 1)) * 1000).rounded() / 1000 }
    let all: [String: Any] = ["frames": frames, "person_frames": personFrames, "seconds_lost": (lost * 10).rounded() / 10, "share_of_person_frames_with_joint": share, "seconds": seconds]
    if let d = try? JSONSerialization.data(withJSONObject: all, options: [.sortedKeys]) { try? d.write(to: URL(fileURLWithPath: path), options: .atomic) }
  }
}

/// Listens on the socket and keeps only the newest pair.
final class Receiver {
  private let fd: Int32, cond = NSCondition()
  private var newest: Packet?
  var onStop: () -> Void = {}
  init(_ path: String) {
    var a = sockaddr_un(); a.sun_family = sa_family_t(AF_UNIX)
    guard path.utf8.count < MemoryLayout.size(ofValue: a.sun_path) else { fail("socket path too long") }
    withUnsafeMutableBytes(of: &a.sun_path) { $0.copyBytes(from: path.utf8) }
    func with(_ f: (UnsafePointer<sockaddr>, socklen_t) -> Int32) -> Int32 {
      withUnsafePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { f($0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
    }
    let probe = socket(AF_UNIX, SOCK_STREAM, 0)
    if with({ connect(probe, $0, $1) }) == 0 { fail("Another viewer is already open.") }
    close(probe)
    var st = stat()
    if lstat(path, &st) == 0 { guard st.st_mode & S_IFMT == S_IFSOCK else { fail("\(path) is not a socket") }; unlink(path) }
    fd = socket(AF_UNIX, SOCK_STREAM, 0)
    let old = umask(0o177)
    guard with({ bind(fd, $0, $1) }) == 0, listen(fd, 2) == 0 else { fail("cannot open \(path): \(String(cString: strerror(errno)))") }
    umask(old)
  }
  func start() { Thread.detachNewThread { while true { autoreleasepool { self.serve() } } } }
  private func serve() {
    let c = accept(fd, nil, nil)
    guard c >= 0 else { usleep(100_000); return }
    defer { close(c) }
    var uid = uid_t(), gid = gid_t()
    guard getpeereid(c, &uid, &gid) == 0, uid == 0 || uid == getuid() else { return }
    var head = [UInt8](repeating: 0, count: 32), any = false
    while read(c, &head, 32) {
      let u = { (i: Int) -> UInt32 in head.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: i, as: UInt32.self) } }
      guard head[0..<4].elementsEqual("BOLT".utf8), u(4) == UInt32(W), u(8) == UInt32(H) else { break }
      var p = Packet(time: head.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 24, as: Double.self) }, frame: u(12), dropped: u(16), depth: [UInt16](repeating: 0, count: PIXELS), ir: [UInt16](repeating: 0, count: PIXELS))
      guard read(c, &p.depth, PIXELS * 2), read(c, &p.ir, PIXELS * 2) else { break }
      cond.lock(); newest = p; cond.signal(); cond.unlock()
      any = true
    }
    if any { onStop() }
  }
  private func read(_ c: Int32, _ to: UnsafeMutableRawPointer, _ n: Int) -> Bool {
    var at = 0
    while at < n { let r = Darwin.read(c, to + at, n - at); if r <= 0 { return false }; at += r }
    return true
  }
  func next() -> Packet { cond.lock(); defer { cond.unlock() }; while newest == nil { cond.wait() }; let p = newest!; newest = nil; return p }
}

func image(_ bytes: Data, perPixel: Int) -> CGImage {
  CGImage(width: W, height: H, bitsPerComponent: 8, bitsPerPixel: 8 * perPixel, bytesPerRow: W * perPixel,
    space: perPixel == 1 ? CGColorSpaceCreateDeviceGray() : CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGBitmapInfo(rawValue: perPixel == 1 ? CGImageAlphaInfo.none.rawValue : CGImageAlphaInfo.noneSkipLast.rawValue),
    provider: CGDataProvider(data: bytes as CFData)!, decode: nil, shouldInterpolate: true, intent: .defaultIntent)!
}

/// Brightness: the square root of infrared over its 99th percentile. Empty and overexposed pixels do not count,
/// and the setting follows the picture slowly, so it does not flicker.
final class Brightness {
  private var level = 0.0, at = 0.0
  func reset() { at = 0 }
  func picture(_ ir: [UInt16]) -> CGImage {
    var hist = [Int32](repeating: 0, count: 65536)
    for v in ir { hist[Int(v)] += 1 }
    let total = PIXELS - Int(hist[0]) - Int(hist[65535])
    var sum = 0, p = 1
    for v in 1..<65535 { sum += Int(hist[v]); if Double(sum) >= Double(total) * BRIGHT_PERCENTILE { p = v; break } }
    let now = ProcessInfo.processInfo.systemUptime, target = log(Double(max(p, 50)))
    level = at == 0 ? target : level + (target - level) * (1 - exp(-(now - at) / BRIGHT_SECONDS)); at = now
    let k = 1 / exp(level)
    let table = (0..<65536).map { UInt8(255 * min(1, Double($0) * k).squareRoot()) }
    var out = Data(count: PIXELS)
    out.withUnsafeMutableBytes { (o: UnsafeMutableRawBufferPointer) in for i in 0..<PIXELS { o[i] = table[Int(ir[i])] } }
    return image(out, perPixel: 1)
  }
}

/// Near is red, far (4 m) is blue, no depth is black.
let depthColours: [UInt32] = (0..<65536).map { mm in
  guard mm > 0 else { return 0xff00_0000 }
  let t = min(1, max(0, Double(mm - 300) / 3700)), c = NSColor(hue: t * 0.68, saturation: 0.85, brightness: 1 - 0.35 * t, alpha: 1)
  return UInt32(c.redComponent * 255) | UInt32(c.greenComponent * 255) << 8 | UInt32(c.blueComponent * 255) << 16 | 0xff00_0000
}
func depthPicture(_ d: [UInt16]) -> CGImage {
  var out = Data(count: PIXELS * 4)
  out.withUnsafeMutableBytes { (b: UnsafeMutableRawBufferPointer) in let o = b.bindMemory(to: UInt32.self); for i in 0..<PIXELS { o[i] = depthColours[Int(d[i])] } }
  return image(out, perPixel: 4)
}

func person(_ o: VNHumanBodyPoseObservation, _ depth: [UInt16]) -> Person {
  var found: [String: Found] = [:], row = [Int](repeating: 0, count: joints.count * 4)
  for (i, (name, key)) in joints.enumerated() {
    guard let p = try? o.recognizedPoint(key), p.confidence > 0 else { continue }
    let x = p.location.x * Double(W), y = (1 - p.location.y) * Double(H), cx = Int(x), cy = Int(y)
    var near: [Int] = []
    for yy in max(0, cy - 2)...max(0, min(H - 1, cy + 2)) where yy < H { for xx in max(0, cx - 2)...max(0, min(W - 1, cx + 2)) where xx < W { let v = Int(depth[yy * W + xx]); if v > 0 { near.append(v) } } }
    row.replaceSubrange(i * 4..<i * 4 + 4, with: [Int((x * 10).rounded()), Int((y * 10).rounded()), median(near) ?? 0, Int((p.confidence * 1000).rounded())])
    if p.confidence > MIN_CONFIDENCE { found[name] = Found(x: x, y: y, confidence: p.confidence, mm: median(near).flatMap { POSSIBLE.contains($0) ? $0 : nil }) }
  }
  if let mid = median(found.values.compactMap { $0.mm }) { for (k, f) in found { if let mm = f.mm, abs(mm - mid) > MAX_FROM_MEDIAN { found[k]!.mm = nil } }
    for i in joints.indices where abs(row[i * 4 + 2] - mid) > MAX_FROM_MEDIAN { row[i * 4 + 2] *= -1 } }
  // the row keeps every reading as it came; a person's distance comes from possible readings only
  // no torso joint with depth: the other joints' median is close enough
  return Person(joints: found, torsoMM: median(torso.compactMap { found[$0]?.mm }) ?? median(found.values.compactMap { $0.mm }), row: row)
}

final class Screen: NSView {
  var shown: Shown?, message = "Waiting for the camera...", mirror = true
  override var isFlipped: Bool { true }
  override var acceptsFirstResponder: Bool { true }
  override func keyDown(with e: NSEvent) { if e.charactersIgnoringModifiers == "m" { mirror.toggle(); needsDisplay = true } else { super.keyDown(with: e) } }
  private func put(_ i: CGImage, _ r: CGRect) {
    guard let c = NSGraphicsContext.current?.cgContext else { return }
    c.saveGState(); c.translateBy(x: mirror ? r.maxX : r.minX, y: r.maxY); c.scaleBy(x: mirror ? -1 : 1, y: -1)
    c.draw(i, in: CGRect(origin: .zero, size: r.size)); c.restoreGState()
  }
  private func text(_ s: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ colour: NSColor = .white, bold: Bool = false) {
    s.draw(at: NSPoint(x: x, y: y), withAttributes: [.font: NSFont.monospacedDigitSystemFont(ofSize: size, weight: bold ? .semibold : .regular), .foregroundColor: colour])
  }
  private func centred(_ s: String, _ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ size: CGFloat, _ colour: NSColor) {
    let a: [NSAttributedString.Key: Any] = [.font: NSFont.monospacedDigitSystemFont(ofSize: size, weight: .bold), .foregroundColor: colour]
    s.draw(at: NSPoint(x: x + (width - s.size(withAttributes: a).width) / 2, y: y), withAttributes: a)
  }
  static let CORNER = NSSize(width: 360, height: 384)
  var corner = false, note = "", music = ""   // lines from dance.sh --video and --music
  /// The picture with the skeleton, and one line under it.
  private func drawCorner() {
    let big = CGRect(x: 0, y: 0, width: 360, height: 324), bar = CGRect(x: 0, y: 324, width: 360, height: 60)
    guard let s = shown else { text(message, 14, 340, 18); return }
    put(s.ir, big); if let o = s.outline { put(o, big) }
    people(s, big, line: 2, dot: 3)
    if !music.isEmpty {
      let y: CGFloat = note.isEmpty ? 0 : 34
      NSColor.black.withAlphaComponent(0.7).setFill(); CGRect(x: 0, y: y, width: 360, height: 30).fill()
      centred(music, 0, y + 5, 360, 16, music.hasSuffix("BPM") ? .systemGreen : music.hasSuffix("LISTENING") ? .white : .systemOrange)
    }
    if note.hasPrefix("REC IN ") {   // large, to be read from where they dance
      NSColor.black.withAlphaComponent(0.55).setFill(); CGRect(x: 0, y: 0, width: 360, height: 324).fill()
      centred(String(note.suffix(1)), 0, 20, 360, 230, .systemRed)
    } else if !note.isEmpty {
      NSColor.black.withAlphaComponent(0.7).setFill(); CGRect(x: 0, y: 0, width: 360, height: 34).fill()
      centred((note == "REC" ? "● " : "") + note, 0, 4, 360, 21, note == "REC" ? .systemRed : note == "VIDEO SAVED" ? .systemGreen : .white)
    }
    let (word, colour) = sign(s)
    colour.setFill(); bar.fill()
    if word == "DEPTH SIGNAL BAD" { centred("WIPE THE CAMERA", 0, 333, 360, 34, .white); return }
    let m = ["NO ONE", "STOPPED", "NO DEPTH"].contains(word) ? "" : s.metres.map { String(format: "%.1f m  ", $0) } ?? ""
    centred(m + word, 0, 332, 360, 34, .black)
  }
  private func people(_ s: Shown, _ big: CGRect, line: CGFloat, dot: CGFloat) {
    let scale = big.width / CGFloat(W)
    for p in s.people {
      let at = { (f: Found) in NSPoint(x: self.mirror ? big.maxX - f.x * scale : f.x * scale, y: f.y * scale) }
      colours[p.number % colours.count].set()
      for (a, b) in bones { if let f = p.joints[a], let g = p.joints[b] { let l = NSBezierPath(); l.lineWidth = line; l.move(to: at(f)); l.line(to: at(g)); l.stroke() } }
      for f in p.joints.values { let c = at(f), r = NSBezierPath(ovalIn: CGRect(x: c.x - dot, y: c.y - dot, width: 2 * dot, height: 2 * dot)); f.mm == nil ? r.stroke() : r.fill() }
    }
  }
  private let colours: [NSColor] = [.systemYellow, .systemGreen, .systemPink, .systemTeal, .systemOrange]
  private func sign(_ s: Shown) -> (String, NSColor) {
    switch s.metres {
    case _ where !message.isEmpty: return ("STOPPED", .systemGray)
    case _ where s.people.isEmpty && (s.lostNow > 0.5 || s.main == nil): return ("NO ONE", .systemGray)
    case _ where s.badDepth: return ("DEPTH SIGNAL BAD", .systemRed)
    case .some(let m) where m < STEP_BACK: return ("STEP BACK", .systemRed)
    case .some(let m) where m < GOOD.lowerBound: return ("ALMOST", .systemYellow)
    case .some(let m) where m <= GOOD.upperBound: return ("GOOD", .systemGreen)
    case .some: return ("CLOSER", .systemYellow)
    case nil: return ("NO DEPTH", .systemGray)
    }
  }
  override func draw(_ dirty: NSRect) {
    NSColor.black.setFill(); bounds.fill()
    if corner { drawCorner(); return }
    let big = CGRect(x: 0, y: 0, width: 800, height: 720), side: CGFloat = 820, wide: CGFloat = 540, small = CGRect(x: 820, y: 405, width: 340, height: 306)
    guard let s = shown else { text(message, 40, 40, 24); return }
    put(s.ir, big); put(s.depth, small)
    if let o = s.outline { put(o, big) }
    people(s, big, line: 3, dot: 5)
    // Readable from 3 m: the distance, and what to do about it.
    let seen = s.people.contains { $0.number == s.main }, (word, colour) = sign(s)
    let figures = word == "NO ONE" || word == "STOPPED" ? "–" : s.badDepth ? "?" : s.metres.map { String(format: "%.1f", $0) } ?? "?"
    centred(figures, side, -40, wide, 300, seen ? .white : .lightGray)
    colour.setFill(); CGRect(x: side, y: 275, width: wide, height: 118).fill()
    if s.badDepth && word == "DEPTH SIGNAL BAD" { centred(word, side, 280, wide, 50, .white); centred("WIPE THE CAMERA", side, 334, wide, 46, .white) } else { centred(word, side, 281, wide, 88, .black) }
    let x = small.maxX + 14; var y: CGFloat = 405
    text(message.isEmpty ? String(format: "%.0f pictures/s", s.fps) : message, x, y, 17, message.isEmpty ? .white : .systemOrange, bold: true); y += 24
    text(String(format: "skeleton %.0f ms", s.poseMS), x, y, 14, .lightGray); y += 20
    text("dropped \(s.dropped)", x, y, 14, .lightGray); y += 20
    text(String(format: "lost %.1f s in all", s.lost), x, y, 14, .lightGray); y += 20
    text(String(format: "depth, middle %.0f%%", s.valid * 100), x, y, 14, s.valid < 0.5 ? .systemRed : .lightGray, bold: s.valid < 0.5); y += 20
    if !s.saving.isEmpty { text(s.saving, x, y, 14, .systemYellow); y += 20 }
    if s.full { text("joints not saved", x, y, 14, .systemRed, bold: true) }
    y += 24
    for p in s.people.prefix(3) {
      text("person \(p.number)" + (p.torsoMM.map { String(format: "  %.2f m", Double($0) / 1000) } ?? ""), x, y, 17, colours[p.number % colours.count], bold: true); y += 22
      text("\(p.joints.count) of 19 joints", x, y, 14); y += 20
      var at = x
      for part in ["hip", "knee", "ankle"] {
        let n = ["left", "right"].filter { p.joints["\($0) \(part)"] != nil }.count
        text("\(part) \(n)", at, y, 13, n == 2 ? .systemGreen : n == 1 ? .systemYellow : .systemRed); at += 56
      }
      y += 28
    }
    text("M: mirror. Empty ring: no depth.", x, 695, 11, .gray)
  }
}

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate {
  let shape = Silhouette(), session: Session, recorder: Recorder, receiver: Receiver, view: Screen, corner: Bool, quiet: Bool, shot: (String, Double)?, check = DepthCheck(), saver: FarSaver?
  var window: NSWindow!, signals: [DispatchSourceSignal] = [], activity: NSObjectProtocol?
  init(_ socket: String, _ json: String, quiet: Bool, shot: (String, Double)?, megabytes: Double, far: String?, corner: Bool) {
    self.corner = corner; view = Screen(frame: NSRect(origin: .zero, size: corner ? Screen.CORNER : NSSize(width: 1360, height: 720))); view.corner = corner
    saver = far.flatMap { FarSaver($0) }; session = Session(json); recorder = Recorder((json as NSString).deletingLastPathComponent + "/sessions", megabytes: megabytes); receiver = Receiver(socket); self.quiet = quiet; self.shot = shot }
  func applicationDidFinishLaunching(_ n: Notification) {
    activity = ProcessInfo.processInfo.beginActivity(options: corner ? [.userInitiated, .idleDisplaySleepDisabled, .latencyCritical] : [.userInitiatedAllowingIdleSystemSleep, .latencyCritical], reason: "live camera")
    if corner {  // a panel that never becomes active can stand over another program's full-screen window
      let p = NSPanel(contentRect: view.frame, styleMask: [.titled, .closable, .utilityWindow, .nonactivatingPanel], backing: .buffered, defer: false)
      p.isFloatingPanel = true; p.hidesOnDeactivate = false; p.becomesKeyOnlyIfNeeded = true; p.level = .statusBar
      p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]; window = p
    } else { window = NSWindow(contentRect: view.frame, styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false) }
    window.title = "Femto Bolt"; window.contentView = view; window.delegate = self; window.isReleasedWhenClosed = false; window.center()
    if corner { if let f = NSScreen.screens.first?.frame { window.setFrameOrigin(NSPoint(x: f.minX + 12, y: f.minY + 12)) }; window.orderFrontRegardless() }
    else if quiet { window.orderBack(nil) } else { window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
    if !corner { window.makeFirstResponder(view) }
    for s in [SIGINT, SIGTERM, SIGHUP] { signal(s, SIG_IGN); let d = DispatchSource.makeSignalSource(signal: s, queue: .main); d.setEventHandler { NSApp.terminate(nil) }; d.resume(); signals.append(d) }
    receiver.onStop = { self.session.save(); DispatchQueue.main.async { self.view.message = "The camera stopped"; self.view.needsDisplay = true } }
    receiver.start()
    if corner {
      let path = (CommandLine.arguments[2] as NSString).deletingLastPathComponent + "/"
      Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { [view] _ in view.note = (try? String(contentsOfFile: path + "video.status", encoding: .utf8)) ?? ""
        view.music = (try? String(contentsOfFile: path + "music.status", encoding: .utf8)) ?? "" }
    }
    let t = Thread { self.work() }; t.qualityOfService = .userInteractive; t.start()
    if let (path, after) = shot { DispatchQueue.main.asyncAfter(deadline: .now() + after) { self.save(path) } }
  }
  private func work() {
    let bright = Brightness(), tracker = Tracker(), live = LiveOut(), shape = self.shape; var times: [Double] = []
    // The first launch of a new build makes macOS prepare the pose model, which takes some seconds.
    try? VNImageRequestHandler(cgImage: bright.picture([UInt16](repeating: 100, count: PIXELS))).perform([VNDetectHumanBodyPoseRequest()])
    bright.reset(); print("viewer ready"); fflush(stdout)
    while true { autoreleasepool {
      let p = receiver.next(), ir = bright.picture(p.ir), request = VNDetectHumanBodyPoseRequest()
      let t = ProcessInfo.processInfo.systemUptime
      try? VNImageRequestHandler(cgImage: ir).perform([request])
      let end = ProcessInfo.processInfo.systemUptime, ms = (end - t) * 1000
      let all = (request.results ?? []).map { person($0, p.depth) }
      var people = all.filter { !$0.joints.isEmpty }
      tracker.update(&people, p.time)
      let everyone = people + all.filter { $0.joints.isEmpty }  // number 0: only weak joints, not shown
      live.send(jointLine(p, everyone, limit: MAX_DATAGRAM))
      let mask = people.isEmpty ? nil : shape.mask(p, people)
      if mask != nil { live.send(shape.message(p, shape.sent)) }
      recorder.add(p, everyone); check.update(p, people); saver?.add(p, people)
      times.append(end); times.removeAll { end - $0 > 2 }
      let fps = times.count > 1 ? Double(times.count - 1) / (end - times[0]) : 0
      session.add(people, poseMS: ms, lost: tracker.lost)
      let s = Shown(ir: ir, depth: depthPicture(p.depth), outline: mask.map(Silhouette.outline), people: people, main: tracker.main, metres: tracker.metres, lost: tracker.lost, lostNow: tracker.lostNow, full: recorder.full, fps: fps, poseMS: ms, dropped: p.dropped, valid: check.valid, badDepth: check.bad, saving: saver?.text ?? "")
      DispatchQueue.main.async { self.view.message = ""; self.view.shown = s; self.view.needsDisplay = true }
    } }
  }
  private func save(_ path: String) {
    guard let r = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { return }
    view.cacheDisplay(in: view.bounds, to: r); try? r.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: path))
  }
  func windowWillClose(_ n: Notification) { NSApp.terminate(nil) }
  func applicationWillTerminate(_ n: Notification) { session.save(); if let r = shape.report() { print(r) }; if let r = saver?.report() { print(r) }; fflush(stdout) }
}

let args = CommandLine.arguments
// For tests: viewer --slope <joints file>   the floor's slope learnt from a saved session, every 30 s
if args.count == 3, args[1] == "--slope", let text = try? String(contentsOfFile: args[2], encoding: .utf8) {
  var floor = FloorLine(), lines = 0
  for l in text.split(separator: "\n") {
    guard let o = try? JSONSerialization.jsonObject(with: Data(l.utf8)) as? [String: Any], let people = o["p"] as? [[Int]] else { continue }
    lines += 1
    for a in people where a[0] > 0 && a[1] > 0 && joints.indices.filter({ a[5 + $0 * 4] > 300 }).count > 12 {
      var low: (Double, Double)? = nil
      for i in [17, 18] where a[5 + i * 4] > 300 { let z = Double(a[4 + i * 4] > 0 ? a[4 + i * 4] : a[1]), y = (Double(a[3 + i * 4]) / 10 - 288) / 504 * z; if y > low?.1 ?? -.infinity { low = (z, y) } }
      if let low { floor.add(low.0, low.1) }
    }
    if lines % 900 == 0 { print(lines / 30, "s", (floor.slope * 1000).rounded() / 1000) }
  }
  exit(0)
}
// For tests: viewer --mask <pair file> <out: 160x144 bytes> [<file with one joints line>]  (without the line: the joints found in the picture)
if args.count >= 4, args[1] == "--mask" {
  guard let d = try? Data(contentsOf: URL(fileURLWithPath: args[2])), d.count == PIXELS * 4 else { fail("not a pair file") }
  let v = d.withUnsafeBytes { Array($0.bindMemory(to: UInt16.self)) }, pair = Packet(frame: 1, depth: Array(v[..<PIXELS]), ir: Array(v[PIXELS...]))
  var who: [Person] = []
  if args.count > 4 {
    let o = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: args[4]))) as! [String: Any]
    for a in o["p"] as! [[Int]] {
      var f: [String: Found] = [:]
      for (i, j) in joints.enumerated() where a[5 + i * 4] > 300 { f[j.0] = Found(x: Double(a[2 + i * 4]) / 10, y: Double(a[3 + i * 4]) / 10, confidence: Float(a[5 + i * 4]) / 1000, mm: a[4 + i * 4] > 0 ? a[4 + i * 4] : nil) }
      who.append(Person(joints: f, torsoMM: a[1] > 0 ? a[1] : nil, row: Array(a[2...]), number: a[0]))
    }
  } else {
    let q = VNDetectHumanBodyPoseRequest(); try? VNImageRequestHandler(cgImage: Brightness().picture(pair.ir)).perform([q])
    who = (q.results ?? []).map { person($0, pair.depth) }.filter { !$0.joints.isEmpty }; Tracker().update(&who, 0)
  }
  let shape = Silhouette(); shape.always = true
  if let s = ProcessInfo.processInfo.environment["SLOPE"].flatMap(Double.init) { shape.line = FloorLine(slope: s) }
  guard let m = shape.mask(pair, who) else { fail("nobody with a distance") }
  try! Data(m).write(to: URL(fileURLWithPath: args[3]))
  print(String(decoding: jointLine(pair, who), as: UTF8.self)); exit(0)
}
// For tests: viewer --masks   stdin: length (4 bytes), a joints line, the depth, and so on; stdout: distance (4 bytes), ms (4, float), the mask that is sent, the mask as seen
if args.count == 2, args[1] == "--masks" {
  let shape = Silhouette(), input = FileHandle.standardInput, output = FileHandle.standardOutput
  while let n = try? input.read(upToCount: 4), n.count == 4 {
    let size = Int(n.withUnsafeBytes { $0.loadUnaligned(as: UInt32.self) }); let l = try! input.read(upToCount: size)!, d = try! input.read(upToCount: PIXELS * 2)!
    let o = try! JSONSerialization.jsonObject(with: l) as! [String: Any], p = Packet(time: o["t"] as! Double, frame: UInt32(o["n"] as! Int), depth: d.withUnsafeBytes { Array($0.bindMemory(to: UInt16.self)) }, ir: [])
    let who = (o["p"] as! [[Int]]).filter { $0[0] > 0 }.map { a -> Person in
      var f: [String: Found] = [:]
      for (i, j) in joints.enumerated() where a[5 + i * 4] > 300 { f[j.0] = Found(x: Double(a[2 + i * 4]) / 10, y: Double(a[3 + i * 4]) / 10, confidence: Float(a[5 + i * 4]) / 1000, mm: POSSIBLE.contains(a[4 + i * 4]) ? a[4 + i * 4] : nil) }
      return Person(joints: f, torsoMM: a[1] > 0 ? a[1] : nil, row: Array(a[2...]), number: a[0])
    }
    let m = who.isEmpty ? nil : shape.mask(p, who); var z = Int32(m == nil ? 0 : shape.farthest), ms = Float(who.isEmpty ? 0 : shape.times.last!)
    output.write(Data(bytes: &z, count: 4) + Data(bytes: &ms, count: 4) + Data(m == nil ? [UInt8](repeating: 0, count: Silhouette.cells) : shape.sent) + Data(m ?? [UInt8](repeating: 0, count: Silhouette.cells)))
  }
  exit(0)
}
guard args.count >= 3 else { fail("viewer <socket> <session.json> [--quiet] [--shot <file.png> <seconds>] [--max-mb <n>] [--save-far <folder>]") }
let shotAt = args.firstIndex(of: "--shot").flatMap { $0 + 2 < args.count ? (args[$0 + 1], Double(args[$0 + 2]) ?? 5) : nil }
let megabytes = args.firstIndex(of: "--max-mb").flatMap { $0 + 1 < args.count ? Double(args[$0 + 1]) : nil } ?? MAX_FILE_MB
let delegate = App(args[1], args[2], quiet: args.contains("--quiet"), shot: shotAt, megabytes: megabytes, far: args.firstIndex(of: "--save-far").flatMap { $0 + 1 < args.count ? args[$0 + 1] : nil }, corner: args.contains("--corner"))
NSApplication.shared.setActivationPolicy(args.contains("--quiet") || args.contains("--corner") ? .accessory : .regular)
NSApp.delegate = delegate
NSApp.run()
