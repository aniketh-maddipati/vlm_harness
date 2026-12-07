// Single-pair SigLIP 2 Core ML memory & latency probe for A1 (production cpu+ne pair, optional Metal Edit budget).
//   swiftc -O Tools/vision-router/shipping/siglip_mem.swift -o /Volumes/T7/Lumina/tmp-argon/siglip_mem
//   siglip_mem [--dir <coreml>] [--thumbs <dir>] [--text SiglipText|SiglipText-int8] [--edit-mb 0|450|962] [--hold] [--no-models]
import Foundation
import CoreML
import CoreGraphics
import ImageIO
import Metal
import Darwin

struct VecFile: Decodable {
  var files: [String]
  var text_ids: [[Int]]
}

func nowMs() -> Double { CFAbsoluteTimeGetCurrent() * 1000.0 }

func memStats() -> (physMB: Double, peakPhysMB: Double, rssMB: Double) {
  var vm = task_vm_info_data_t()
  var cnt = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
  let kr = withUnsafeMutablePointer(to: &vm) {
    $0.withMemoryRebound(to: integer_t.self, capacity: Int(cnt)) {
      task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &cnt)
    }
  }
  let phys = kr == KERN_SUCCESS ? Double(vm.phys_footprint) / 1_048_576.0 : -1
  let peak = kr == KERN_SUCCESS ? Double(vm.ledger_phys_footprint_peak) / 1_048_576.0 : -1
  var basic = mach_task_basic_info()
  var bcnt = mach_msg_type_number_t(MemoryLayout<mach_task_basic_info>.size / MemoryLayout<natural_t>.size)
  let kr2 = withUnsafeMutablePointer(to: &basic) {
    $0.withMemoryRebound(to: integer_t.self, capacity: Int(bcnt)) {
      task_info(mach_task_self_, task_flavor_t(MACH_TASK_BASIC_INFO), $0, &bcnt)
    }
  }
  let rss = kr2 == KERN_SUCCESS ? Double(basic.resident_size) / 1_048_576.0 : -1
  return (phys, peak, rss)
}

func thermalName() -> String {
  switch ProcessInfo.processInfo.thermalState {
  case .nominal: return "nominal"
  case .fair: return "fair"
  case .serious: return "serious"
  case .critical: return "critical"
  @unknown default: return "unknown"
  }
}

func pct(_ xs: [Double], _ p: Double) -> Double {
  guard !xs.isEmpty else { return 0 }
  let s = xs.sorted()
  return s[min(s.count - 1, Int(Double(s.count) * p))]
}

func pilBilinear(_ img: CGImage) -> CVPixelBuffer? {
  let W = img.width, H = img.height
  guard let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4,
                            space: CGColorSpaceCreateDeviceRGB(),
                            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
  ctx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))
  guard let src = ctx.data else { return nil }
  let sp = src.assumingMemoryBound(to: UInt8.self), srcRow = ctx.bytesPerRow
  func weights(_ inSize: Int, _ outSize: Int) -> [(Int, [Float])] {
    let scale = Float(inSize) / Float(outSize), fs = max(scale, 1), support = 1 * fs, ss = 1 / fs
    return (0..<outSize).map { xx in
      let center = (Float(xx) + 0.5) * scale
      let xmin = max(0, Int(center - support + 0.5)), xmax = min(inSize, Int(center + support + 0.5))
      var w = (xmin..<xmax).map { x -> Float in let v = abs((Float(x) - center + 0.5) * ss); return v < 1 ? 1 - v : 0 }
      let sum = w.reduce(0, +); if sum > 0 { w = w.map { $0 / sum } }
      return (xmin, w)
    }
  }
  let wx = weights(W, 224), wy = weights(H, 224)
  var tmp = [UInt8](repeating: 0, count: 224 * H * 3)
  for y in 0..<H {
    for (xx, (x0, w)) in wx.enumerated() {
      for c in 0..<3 {
        var a: Float = 0
        for (i, wv) in w.enumerated() { a += wv * Float(sp[y * srcRow + (x0 + i) * 4 + c]) }
        tmp[(y * 224 + xx) * 3 + c] = UInt8(max(0, min(255, (a + 0.5).rounded(.down))))
      }
    }
  }
  var pb: CVPixelBuffer?
  CVPixelBufferCreate(nil, 224, 224, kCVPixelFormatType_32BGRA,
                      [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary, &pb)
  guard let p = pb else { return nil }
  CVPixelBufferLockBaseAddress(p, []); defer { CVPixelBufferUnlockBaseAddress(p, []) }
  let dp = CVPixelBufferGetBaseAddress(p)!.assumingMemoryBound(to: UInt8.self), dstRow = CVPixelBufferGetBytesPerRow(p)
  for (yy, (y0, w)) in wy.enumerated() {
    for x in 0..<224 {
      for c in 0..<3 {
        var a: Float = 0
        for (i, wv) in w.enumerated() { a += wv * Float(tmp[((y0 + i) * 224 + x) * 3 + c]) }
        dp[yy * dstRow + x * 4 + (2 - c)] = UInt8(max(0, min(255, (a + 0.5).rounded(.down))))
      }
      dp[yy * dstRow + x * 4 + 3] = 255
    }
  }
  return p
}

func cgImage(_ url: URL) -> CGImage? {
  guard let s = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
  return CGImageSourceCreateImageAtIndex(s, 0, nil)
}

func emit(_ obj: [String: Any]) {
  let d = try! JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys])
  print(String(data: d, encoding: .utf8)!)
  fflush(stdout)
}

// Parse CLI flags
var dirPath = NSString(string: "~/LuminaEvidence/vision-router/coreml").expandingTildeInPath
var thumbsPath = NSString(string: "~/LuminaEvidence/vision-router/thumbs").expandingTildeInPath
var textName = "SiglipText"
var editMB = 0
var hold = false
var noModels = false

let argv = CommandLine.arguments
var idx = 1
while idx < argv.count {
  switch argv[idx] {
  case "--dir": idx += 1; dirPath = argv[idx]
  case "--thumbs": idx += 1; thumbsPath = argv[idx]
  case "--text": idx += 1; textName = argv[idx]
  case "--edit-mb": idx += 1; editMB = Int(argv[idx]) ?? 0
  case "--hold": hold = true
  case "--no-models": noModels = true
  default: break
  }
  idx += 1
}

// Optionally allocate real non-zero Metal shared buffers to hold Lumina's Edit canvas + tiles + export budget
var metalBuffers: [MTLBuffer] = []
if editMB > 0 {
  guard let dev = MTLCreateSystemDefaultDevice() else {
    fputs("No Metal device\n", stderr); exit(1)
  }
  var rem = editMB
  var seed: UInt8 = 1
  while rem > 0 {
    let chunkMB = min(16, rem)
    let bytes = chunkMB * 1_048_576
    guard let buf = dev.makeBuffer(length: bytes, options: .storageModeShared) else {
      fputs("Failed to allocate Metal buffer\n", stderr); exit(1)
    }
    // Touch every 4 KB page with varied non-zero bytes so macOS cannot zero-compress or leave pages unfaulted
    let ptr = buf.contents().assumingMemoryBound(to: UInt8.self)
    var off = 0
    while off < bytes {
      ptr[off] = seed
      ptr[off + 64] = seed &+ 37
      ptr[off + 128] = seed &+ 91
      seed &+= 1
      off += 4096
    }
    metalBuffers.append(buf)
    rem -= chunkMB
  }
}

var imgModel: MLModel? = nil
var txtModel: MLModel? = nil
var pbs: [CVPixelBuffer] = []
var vec: VecFile? = nil
var imgLoadMs = 0.0, txtLoadMs = 0.0, imgCompileMs = 0.0, txtCompileMs = 0.0
var imgTimes: [Double] = [], txtTimes: [Double] = []
var imgFirstMs = 0.0, txtFirstMs = 0.0

if !noModels {
  let dir = URL(fileURLWithPath: dirPath)
  let thumbs = URL(fileURLWithPath: thumbsPath)
  let v = try JSONDecoder().decode(VecFile.self, from: Data(contentsOf: dir.appendingPathComponent("vectors.json")))
  vec = v

  let tc0 = nowMs()
  let imgCompiled = try MLModel.compileModel(at: dir.appendingPathComponent("SiglipImage.mlpackage"))
  imgCompileMs = nowMs() - tc0
  let tc1 = nowMs()
  let txtCompiled = try MLModel.compileModel(at: dir.appendingPathComponent(textName + ".mlpackage"))
  txtCompileMs = nowMs() - tc1
  defer {
    try? FileManager.default.removeItem(at: imgCompiled)
    try? FileManager.default.removeItem(at: txtCompiled)
  }

  let cfg = MLModelConfiguration()
  cfg.computeUnits = .cpuAndNeuralEngine

  let tl0 = nowMs()
  let im = try MLModel(contentsOf: imgCompiled, configuration: cfg)
  imgLoadMs = nowMs() - tl0
  imgModel = im

  let tl1 = nowMs()
  let tm = try MLModel(contentsOf: txtCompiled, configuration: cfg)
  txtLoadMs = nowMs() - tl1
  txtModel = tm

  pbs = v.files.compactMap { cgImage(thumbs.appendingPathComponent($0)).flatMap(pilBilinear) }
  for (i, pb) in pbs.enumerated() {
    let inp = try MLDictionaryFeatureProvider(dictionary: ["image": MLFeatureValue(pixelBuffer: pb)])
    let t = nowMs()
    _ = try im.prediction(from: inp)
    let dt = nowMs() - t
    if i == 0 { imgFirstMs = dt } else { imgTimes.append(dt) }
  }
  for rep in 0..<4 {
    for (i, ids) in v.text_ids.enumerated() {
      let a = try MLMultiArray(shape: [1, 64], dataType: .int32)
      for (j, val) in ids.enumerated() { a[j] = NSNumber(value: val) }
      let inp = try MLDictionaryFeatureProvider(dictionary: ["input_ids": MLFeatureValue(multiArray: a)])
      let t = nowMs()
      _ = try tm.prediction(from: inp)
      let dt = nowMs() - t
      if rep == 0 && i == 0 { txtFirstMs = dt } else { txtTimes.append(dt) }
    }
  }
  // Drop decoded pixel buffers after indexing so resident footprint reflects steady-state app (models + Edit buffers only)
  pbs.removeAll()
}

let m0 = memStats()
emit([
  "phase": "ready",
  "text_model": noModels ? "none" : textName,
  "edit_mb": editMB,
  "img_compile_ms": round(imgCompileMs * 10) / 10,
  "txt_compile_ms": round(txtCompileMs * 10) / 10,
  "img_load_ms": round(imgLoadMs * 10) / 10,
  "txt_load_ms": round(txtLoadMs * 10) / 10,
  "img_first_ms": round(imgFirstMs * 100) / 100,
  "img_p50_ms": round(pct(imgTimes, 0.5) * 100) / 100,
  "img_p95_ms": round(pct(imgTimes, 0.95) * 100) / 100,
  "txt_first_ms": round(txtFirstMs * 100) / 100,
  "txt_p50_ms": round(pct(txtTimes, 0.5) * 100) / 100,
  "txt_p95_ms": round(pct(txtTimes, 0.95) * 100) / 100,
  "phys_mb": round(m0.physMB * 10) / 10,
  "peak_phys_mb": round(m0.peakPhysMB * 10) / 10,
  "rss_mb": round(m0.rssMB * 10) / 10,
  "thermal": thermalName()
])

if hold {
  _ = readLine()
  // Re-touch buffers and run a quick text query under concurrency to verify resident models + Metal buffers are active
  var sum: UInt64 = 0
  for b in metalBuffers {
    sum &+= UInt64(b.contents().assumingMemoryBound(to: UInt8.self)[0])
  }
  var cTxt: [Double] = []
  if let tm = txtModel, let v = vec {
    for ids in v.text_ids.prefix(5) {
      let a = try MLMultiArray(shape: [1, 64], dataType: .int32)
      for (j, val) in ids.enumerated() { a[j] = NSNumber(value: val) }
      let inp = try MLDictionaryFeatureProvider(dictionary: ["input_ids": MLFeatureValue(multiArray: a)])
      let t = nowMs()
      _ = try tm.prediction(from: inp)
      cTxt.append(nowMs() - t)
    }
  }
  let m1 = memStats()
  emit([
    "phase": "done",
    "buf_check": sum,
    "concurrent_txt_p50_ms": round(pct(cTxt, 0.5) * 100) / 100,
    "phys_mb": round(m1.physMB * 10) / 10,
    "peak_phys_mb": round(m1.peakPhysMB * 10) / 10,
    "rss_mb": round(m1.rssMB * 10) / 10,
    "thermal": thermalName()
  ])
}
