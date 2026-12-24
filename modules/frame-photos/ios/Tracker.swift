import Photos
import UIKit
import Vision

/// Session tracking: follows the car and the boat from the photo you marked through the rest of the shoot.
///
/// Apple's object tracker (Vision) goes first. Burst photos are further apart than video frames and the
/// boat shrinks as it goes down the river, so when Vision isn't sure, a second search looks for the same
/// patch at a few sizes across a wide strip of the next photo.
enum Tracker {
  /// The size photos are looked at for tracking.
  static let visionPx: CGFloat = 1280
  static let searchPx = 240

  struct Gray {
    let w: Int, h: Int
    let px: [Float]
  }

  /// One thing being followed: its box, Vision's request for it, and the handler that has seen the photos so far.
  final class Follow {
    var box: CGRect
    var req: VNTrackObjectRequest
    var handler = VNSequenceRequestHandler()
    let kind: Kind
    init(box: CGRect, kind: Kind) {
      self.box = box
      self.kind = kind
      req = Tracker.request(for: box)
    }
    /// Start again from `box` on this photo (after the patch search found it).
    func reseed(_ box: CGRect, on cg: CGImage) {
      self.box = box
      req = Tracker.request(for: box)
      handler = VNSequenceRequestHandler()
      try? handler.perform([req], on: cg)
    }
  }

  /// `car` and `boat` are 0–1 with the top-left origin. Returns one result per photo (the first is the marked one).
  static func run(ids: [String], car: CGRect?, boat: CGRect?) -> [[String: Any]] {
    var out: [[String: Any]] = []
    let carT = car.map { Follow(box: $0, kind: .car) }
    let boatT = boat.map { Follow(box: $0, kind: .boat) }
    var prevGray: Gray?
    for (i, id) in ids.enumerated() {
      var ui: UIImage?
      Library.image(id, maxPx: visionPx, sync: true) { ui = $0 }
      guard let cg = ui.flatMap(upright) else {
        out.append([:])
        continue
      }
      let gray = grayOf(cg)
      var row: [String: Any] = [:]
      for (t, name) in [(carT, "car"), (boatT, "boat")] {
        guard let t else { continue }
        if i == 0 {
          // Vision starts from the box you marked, on this photo.
          try? t.handler.perform([t.req], on: cg)
          row[name] = arr(t.box)
          row[name + "Sure"] = 1.0
          continue
        }
        try? t.handler.perform([t.req], on: cg)
        let (box, sure, vision) = pick(t, prevGray: prevGray, gray: gray)
        row[name] = arr(box)
        row[name + "Sure"] = sure
        if vision, let obs = t.req.results?.first as? VNDetectedObjectObservation {
          t.req.inputObservation = obs
          t.box = box
        } else if sure >= 0.35 {
          t.reseed(box, on: cg)
        }
      }
      out.append(row)
      prevGray = gray
    }
    return out
  }

  enum Kind { case car, boat }

  static func request(for box: CGRect) -> VNTrackObjectRequest {
    let obs = VNDetectedObjectObservation(boundingBox: toVision(box))
    let r = VNTrackObjectRequest(detectedObjectObservation: obs)
    r.trackingLevel = .accurate
    return r
  }

  /// Vision's answer when it's sure and the box didn't jump; otherwise the patch search, whichever is better.
  /// The last value says whether Vision's answer was used.
  private static func pick(_ t: Follow, prevGray: Gray?, gray: Gray) -> (CGRect, Double, Bool) {
    let prev = t.box
    var vBox: CGRect?
    var vSure = 0.0
    if let obs = t.req.results?.first as? VNDetectedObjectObservation {
      vBox = fromVision(obs.boundingBox)
      vSure = Double(obs.confidence)
      // A jump in size that big between two shots isn't the same thing.
      if let b = vBox, b.width < prev.width * 0.4 || b.width > prev.width * 2.2 { vSure = min(vSure, 0.2) }
    }
    if let b = vBox, vSure >= 0.6 { return (b, vSure, true) }
    if let pg = prevGray, let found = search(prev: pg, box: prev, next: gray, kind: t.kind), found.1 > vSure {
      return (found.0, found.1, false)
    }
    if let b = vBox { return (b, vSure, true) }
    return (prev, 0, false)
  }

  // MARK: The patch search

  /// Looks for `box` from the previous photo in the next one, at sizes from 110% down to 50%
  /// (the boat gets smaller as it moves away). Returns the box and how well it matched (0–1).
  static func search(prev: Gray, box: CGRect, next: Gray, kind: Kind) -> (CGRect, Double)? {
    let tw = Int((box.width * CGFloat(prev.w)).rounded()), th = Int((box.height * CGFloat(prev.h)).rounded())
    guard tw >= 6, th >= 4 else { return nil }
    let tx = Int((box.minX * CGFloat(prev.w)).rounded()), ty = Int((box.minY * CGFloat(prev.h)).rounded())
    guard tx >= 0, ty >= 0, tx + tw <= prev.w, ty + th <= prev.h else { return nil }
    let scales: [CGFloat] = kind == .boat ? [1.1, 1.0, 0.92, 0.85, 0.78, 0.7, 0.62, 0.55, 0.5] : [1.06, 1.0, 0.95]
    let rx = kind == .boat ? next.w : Int(Double(next.w) * 0.15)
    let ry = Int(Double(next.h) * (kind == .boat ? 0.12 : 0.1))
    var best: (score: Double, x: Int, y: Int, w: Int, h: Int) = (-2, 0, 0, 0, 0)
    for s in scales {
      let sw = max(6, Int((CGFloat(tw) * s).rounded())), sh = max(4, Int((CGFloat(th) * s).rounded()))
      guard let t = template(prev, x: tx, y: ty, w: tw, h: th, toW: sw, toH: sh) else { continue }
      let cx = tx + tw / 2 - sw / 2, cy = ty + th / 2 - sh / 2
      let x0 = max(0, cx - rx), x1 = min(next.w - sw, cx + rx)
      let y0 = max(0, cy - ry), y1 = min(next.h - sh, cy + ry)
      if x1 < x0 || y1 < y0 { continue }
      let n = Double(sw * sh)
      for y in stride(from: y0, through: y1, by: 1) {
        for x in stride(from: x0, through: x1, by: 1) {
          var sum = 0.0, sq = 0.0, dot = 0.0
          for j in 0..<sh {
            let row = (y + j) * next.w + x, k = j * sw
            for i in 0..<sw {
              let v = Double(next.px[row + i])
              sum += v
              sq += v * v
              dot += v * Double(t[k + i])
            }
          }
          let sd = (max(1e-6, sq - sum * sum / n)).squareRoot()
          let score = dot / sd
          if score > best.score { best = (score, x, y, sw, sh) }
        }
      }
    }
    guard best.score > -2 else { return nil }
    let r = CGRect(x: CGFloat(best.x) / CGFloat(next.w), y: CGFloat(best.y) / CGFloat(next.h), width: CGFloat(best.w) / CGFloat(next.w), height: CGFloat(best.h) / CGFloat(next.h))
    return (r, max(0, min(1, best.score)))
  }

  /// The patch, resampled to `toW × toH`, with its average taken out and its length set to 1.
  private static func template(_ g: Gray, x: Int, y: Int, w: Int, h: Int, toW: Int, toH: Int) -> [Float]? {
    var t = [Float](repeating: 0, count: toW * toH)
    var mean: Float = 0
    for j in 0..<toH {
      let sy = min(g.h - 1, y + Int(Float(j) * Float(h) / Float(toH)))
      for i in 0..<toW {
        let sx = min(g.w - 1, x + Int(Float(i) * Float(w) / Float(toW)))
        let v = g.px[sy * g.w + sx]
        t[j * toW + i] = v
        mean += v
      }
    }
    mean /= Float(t.count)
    var norm: Float = 0
    for i in 0..<t.count {
      t[i] -= mean
      norm += t[i] * t[i]
    }
    norm = norm.squareRoot()
    guard norm > 1e-3 else { return nil }
    for i in 0..<t.count { t[i] /= norm }
    return t
  }

  // MARK: Pictures

  private static func upright(_ ui: UIImage) -> CGImage? {
    if ui.imageOrientation == .up, let cg = ui.cgImage { return cg }
    let r = UIGraphicsImageRenderer(size: ui.size, format: { let f = UIGraphicsImageRendererFormat(); f.scale = 1; return f }())
    return r.image { _ in ui.draw(at: .zero) }.cgImage
  }

  /// A small grey copy for the patch search.
  static func grayOf(_ cg: CGImage) -> Gray {
    let w = searchPx
    let h = max(1, Int((CGFloat(cg.height) * CGFloat(w) / CGFloat(cg.width)).rounded()))
    var bytes = [UInt8](repeating: 0, count: w * h)
    let space = CGColorSpaceCreateDeviceGray()
    bytes.withUnsafeMutableBytes { buf in
      if let c = CGContext(data: buf.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: space, bitmapInfo: CGImageAlphaInfo.none.rawValue) {
        c.interpolationQuality = .medium
        c.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
      }
    }
    return Gray(w: w, h: h, px: bytes.map { Float($0) })
  }

  // Vision counts up from the bottom; Frame counts down from the top.
  private static func toVision(_ r: CGRect) -> CGRect { CGRect(x: r.minX, y: 1 - r.minY - r.height, width: r.width, height: r.height) }
  private static func fromVision(_ r: CGRect) -> CGRect { CGRect(x: r.minX, y: 1 - r.minY - r.height, width: r.width, height: r.height) }
  private static func arr(_ r: CGRect) -> [Double] { [Double(r.minX), Double(r.minY), Double(r.width), Double(r.height)] }
}
