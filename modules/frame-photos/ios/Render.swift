import CoreImage
import ImageIO
import Photos
import UIKit
import UniformTypeIdentifiers

/// Saves a crop or a proof copy: cuts the full-size photo with Core Image, adds the Frame look, draws the
/// date stamp or the proof lines, writes the caption and keywords into the file, and saves it to Photos
/// (HEIC, in a Frame album) and, for crops, to iCloud Drive › Frame › <size> (JPEG, for the PC).
enum Render {
  static let ctx = CIContext(options: [.cacheIntermediates: false])
  /// The biggest a proof copy gets on its long side: plenty to see why, and light on memory.
  static let proofMax: CGFloat = 3000

  struct Job {
    let id: String
    let rect: CGRect?          // 0–1, top-left origin; nil = the whole photo (proofs)
    let out: CGSize?           // exact pixels; nil = natural size
    let look: (profile: String, strength: Double)?
    let lookAuto: Bool
    let stamp: (text: String, x: CGFloat, y: CGFloat, align: String, px: CGFloat, middle: Bool)?
    let shapes: [[String: Any]]
    let keepPlace: Bool
    let caption: String
    let keywords: [String]
    let album: String?
    let suffix: String
    let driveFolder: String?
    /// "jpeg" saves a plain sRGB JPEG to Photos (the Photos widget), anything else HEIC.
    let format: String
    /// How white the date stamp is (0–1) and how dark its shadow (0–1). Sent from the app so they can change with a quick update.
    let stampWhite: CGFloat
    let stampShadow: CGFloat

    init(_ d: [String: Any]) throws {
      guard let id = d["id"] as? String else { throw FrameError("No photo to save") }
      self.id = id
      if let r = d["rect"] as? [Double], r.count == 4 { rect = CGRect(x: r[0], y: r[1], width: r[2], height: r[3]) } else { rect = nil }
      if let w = d["outW"] as? Double, let h = d["outH"] as? Double, w > 0, h > 0 { out = CGSize(width: w, height: h) } else { out = nil }
      if let l = d["look"] as? [String: Any], let p = l["profile"] as? String { look = (p, (l["strength"] as? Double) ?? 100) } else { look = nil }
      lookAuto = (d["lookAuto"] as? Bool) ?? false
      if let s = d["stamp"] as? [String: Any], let text = s["text"] as? String, let at = s["at"] as? [Double], at.count == 2 {
        stamp = (text, CGFloat(at[0]), CGFloat(at[1]), (s["align"] as? String) ?? "right", CGFloat((s["px"] as? Double) ?? 40), (s["anchor"] as? String) == "middle")
      } else { stamp = nil }
      shapes = (d["shapes"] as? [[String: Any]]) ?? []
      keepPlace = (d["keepPlace"] as? Bool) ?? true
      caption = (d["caption"] as? String) ?? ""
      keywords = (d["keywords"] as? [String]) ?? []
      album = d["album"] as? String
      suffix = (d["suffix"] as? String) ?? ""
      driveFolder = d["driveFolder"] as? String
      format = (d["format"] as? String) ?? "heic"
      let st = d["stamp"] as? [String: Any]
      stampWhite = CGFloat((st?["white"] as? Double) ?? 1)
      stampShadow = CGFloat((st?["shadow"] as? Double) ?? 0.65)
    }
  }

  /// Runs a job. Resolves with the new photo's ids, the iCloud Drive file name, and the look it used.
  static func run(_ json: String) throws -> [String: Any] {
    guard let data = json.data(using: .utf8), let d = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw FrameError("Couldn't read the save request") }
    let job = try Job(d)
    guard let asset = Library.asset(job.id) else { throw FrameError("That photo isn't in your library anymore") }
    var source: CIImage?
    Library.full(asset) { source = $0 }
    guard var img = source else { throw FrameError("Couldn't open the full-size photo (is it still downloading from iCloud?)") }
    let props = img.properties
    let W = img.extent.width, H = img.extent.height

    // 1. Cut out the crop (Core Image counts up from the bottom, the crop from the top).
    if let r = job.rect {
      let cut = CGRect(x: r.minX * W, y: (1 - r.minY - r.height) * H, width: r.width * W, height: r.height * H).integral.intersection(img.extent)
      img = img.cropped(to: cut).transformed(by: CGAffineTransform(translationX: -cut.minX, y: -cut.minY))
    }

    // 2. Scale to the size it saves at.
    var size = job.out ?? img.extent.size
    if job.rect == nil, max(size.width, size.height) > proofMax {
      let k = proofMax / max(size.width, size.height)
      size = CGSize(width: (size.width * k).rounded(), height: (size.height * k).rounded())
    }
    size = CGSize(width: max(1, size.width.rounded()), height: max(1, size.height.rounded()))
    let sx = size.width / img.extent.width, sy = size.height / img.extent.height
    if abs(sx - 1) > 0.0005 || abs(sy - 1) > 0.0005 {
      let lz = CIFilter(name: "CILanczosScaleTransform")!
      lz.setValue(img, forKey: kCIInputImageKey)
      lz.setValue(sy, forKey: kCIInputScaleKey)
      lz.setValue(sx / sy, forKey: kCIInputAspectRatioKey)
      img = (lz.outputImage ?? img.transformed(by: CGAffineTransform(scaleX: sx, y: sy)))
    }
    img = img.cropped(to: CGRect(origin: .zero, size: size))

    // 3. The Frame look.
    var used: [String: Any] = [:]
    if let look = job.look {
      let profile = job.lookAuto ? FrameLook.auto(img, ctx) : look.profile
      img = FrameLook.apply(img, profile: profile, strength: look.strength)
      used = ["profile": profile, "strength": look.strength]
    }

    // 4. Into pixels, keeping wide color.
    let space = CGColorSpace(name: CGColorSpace.displayP3) ?? CGColorSpaceCreateDeviceRGB()
    guard var cg = ctx.createCGImage(img, from: CGRect(origin: .zero, size: size), format: .RGBA8, colorSpace: space) else { throw FrameError("Couldn't make the picture") }

    // 5. The date stamp, or the proof lines.
    if job.stamp != nil || !job.shapes.isEmpty {
      cg = draw(on: cg, size: size, job: job)
    }

    // 6. Files with the caption, keywords, date (and place, if kept).
    let meta = metadata(from: props, job: job, asset: asset)
    var ext = "HEIC"
    var photo: Data?
    if job.format == "jpeg" {
      // The Photos widget: a plain sRGB JPEG, like the ones that worked from the PC.
      ext = "JPG"
      photo = encode(toSRGB(cg), type: UTType.jpeg, quality: 0.95, meta: meta)
    } else {
      photo = encode(cg, type: UTType.heic, quality: 0.9, meta: meta)
    }
    if photo == nil {
      ext = "JPG"
      photo = encode(cg, type: UTType.jpeg, quality: 0.93, meta: meta)
    }
    guard let heic = photo else { throw FrameError("Couldn't write the file") }

    // 7. Into Photos, in its Frame album, dated like the original.
    let name = Library.stem(asset) + job.suffix
    let albumRef = try job.album.map { try Library.album($0) }
    var newId = ""
    try PHPhotoLibrary.shared().performChangesAndWait {
      let req = PHAssetCreationRequest.forAsset()
      let o = PHAssetResourceCreationOptions()
      o.originalFilename = name + "." + ext
      req.addResource(with: .photo, data: heic, options: o)
      req.creationDate = asset.creationDate
      if job.keepPlace { req.location = asset.location }
      if let placeholder = req.placeholderForCreatedAsset {
        newId = placeholder.localIdentifier
        if let albumRef { PHAssetCollectionChangeRequest(for: albumRef)?.addAssets([placeholder] as NSArray) }
      }
    }
    let key = Library.cloudKeys([newId])[newId] ?? newId

    // 8. iCloud Drive › Frame › <size>, as a JPEG your PC can use as a wallpaper.
    var file = ""
    // The photo is already safe in Photos, so a problem here (iCloud Drive off) only skips the PC copy.
    if let folder = job.driveFolder, let jpeg = encode(toSRGB(cg), type: UTType.jpeg, quality: 0.92, meta: meta),
       (try? Cloud.writeDrive(folder: folder, name: name + ".jpg", data: jpeg)) != nil {
      file = name + ".jpg"
    }
    var result: [String: Any] = ["id": newId, "key": key, "file": file]
    if !used.isEmpty { result["look"] = used }
    return result
  }

  // MARK: Drawing

  private static func color(_ hex: String, _ alpha: CGFloat = 1) -> UIColor {
    var v: UInt64 = 0
    Scanner(string: hex.replacingOccurrences(of: "#", with: "")).scanHexInt64(&v)
    return UIColor(red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255, blue: CGFloat(v & 0xFF) / 255, alpha: alpha)
  }

  private static func draw(on cg: CGImage, size: CGSize, job: Job) -> CGImage {
    let fmt = UIGraphicsImageRendererFormat()
    fmt.scale = 1
    fmt.opaque = true
    fmt.preferredRange = .extended
    let short = min(size.width, size.height)
    let image = UIGraphicsImageRenderer(size: size, format: fmt).image { r in
      let c = r.cgContext
      UIImage(cgImage: cg).draw(in: CGRect(origin: .zero, size: size))
      let P = { (p: [Double]) -> CGPoint in CGPoint(x: CGFloat(p[0]) * size.width, y: CGFloat(p[1]) * size.height) }
      for s in job.shapes {
        let kind = s["kind"] as? String ?? ""
        let col = color(s["color"] as? String ?? "#FFFFFF")
        let w = CGFloat((s["w"] as? Double) ?? 0.004) * short
        if kind == "line", let a = s["a"] as? [Double], let b = s["b"] as? [Double], a.count == 2, b.count == 2 {
          let path = UIBezierPath()
          path.move(to: P(a))
          path.addLine(to: P(b))
          path.lineWidth = max(2, w)
          path.lineCapStyle = .round
          if (s["dash"] as? Bool) == true { path.setLineDash([w * 3, w * 2.4], count: 2, phase: 0) }
          c.setShadow(offset: .zero, blur: w * 1.5, color: UIColor(white: 0, alpha: 0.6).cgColor)
          col.setStroke()
          path.stroke()
        } else if kind == "box", let q = s["r"] as? [Double], q.count == 4 {
          let rect = CGRect(x: CGFloat(q[0]) * size.width, y: CGFloat(q[1]) * size.height, width: CGFloat(q[2]) * size.width, height: CGFloat(q[3]) * size.height)
          let path = UIBezierPath(roundedRect: rect, cornerRadius: w * 2)
          path.lineWidth = max(2, w)
          c.setShadow(offset: .zero, blur: w * 1.5, color: UIColor(white: 0, alpha: 0.6).cgColor)
          col.setStroke()
          path.stroke()
        } else if kind == "label", let at = s["at"] as? [Double], at.count == 2, let text = s["text"] as? String {
          c.setShadow(offset: .zero, blur: 0, color: nil)
          let px = CGFloat((s["size"] as? Double) ?? 0.03) * short
          let font = UIFont.systemFont(ofSize: px, weight: .bold)
          let str = NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: col])
          let ts = str.size()
          let pad = px * 0.35
          var x = P(at).x
          let align = s["align"] as? String ?? "left"
          if align == "center" { x -= ts.width / 2 } else if align == "right" { x -= ts.width }
          let y = P(at).y - ts.height
          let bg = UIBezierPath(roundedRect: CGRect(x: x - pad, y: y - pad * 0.6, width: ts.width + pad * 2, height: ts.height + pad * 1.2), cornerRadius: pad)
          UIColor(red: 14 / 255, green: 17 / 255, blue: 22 / 255, alpha: 0.85).setFill()
          bg.fill()
          str.draw(at: CGPoint(x: x, y: y))
        }
      }
      if let st = job.stamp {
        c.setShadow(offset: .zero, blur: 0, color: nil)
        let shadow = NSShadow()
        shadow.shadowColor = UIColor(white: 0, alpha: job.stampShadow)
        shadow.shadowOffset = CGSize(width: 0, height: st.px * 0.08)
        shadow.shadowBlurRadius = st.px * 0.25
        let str = NSAttributedString(string: st.text, attributes: [
          .font: UIFont.systemFont(ofSize: st.px, weight: .semibold),
          .foregroundColor: UIColor(white: 1, alpha: job.stampWhite),
          .kern: st.px * 0.02,
          .shadow: shadow,
        ])
        let ts = str.size()
        var x = st.x * size.width
        if st.align == "center" { x -= ts.width / 2 } else if st.align == "right" { x -= ts.width }
        // A dragged stamp is placed by its middle; a set spot by the bottom of the text.
        let y = st.middle ? st.y * size.height - ts.height / 2 : st.y * size.height - ts.height
        str.draw(at: CGPoint(x: min(max(0, x), size.width - ts.width), y: min(max(0, y), size.height - ts.height)))
      }
    }
    return image.cgImage ?? cg
  }

  // MARK: Files

  private static func metadata(from props: [String: Any], job: Job, asset: PHAsset) -> [String: Any] {
    var meta: [String: Any] = [:]
    var exif = (props[kCGImagePropertyExifDictionary as String] as? [String: Any]) ?? [:]
    exif[kCGImagePropertyExifPixelXDimension as String] = nil
    exif[kCGImagePropertyExifPixelYDimension as String] = nil
    if exif[kCGImagePropertyExifDateTimeOriginal as String] == nil, let date = asset.creationDate {
      let f = DateFormatter()
      f.dateFormat = "yyyy:MM:dd HH:mm:ss"
      exif[kCGImagePropertyExifDateTimeOriginal as String] = f.string(from: date)
    }
    meta[kCGImagePropertyExifDictionary as String] = exif
    var tiff = (props[kCGImagePropertyTIFFDictionary as String] as? [String: Any]) ?? [:]
    tiff[kCGImagePropertyTIFFOrientation as String] = 1
    if !job.caption.isEmpty { tiff[kCGImagePropertyTIFFImageDescription as String] = job.caption }
    meta[kCGImagePropertyTIFFDictionary as String] = tiff
    meta[kCGImagePropertyOrientation as String] = 1
    if job.keepPlace, let gps = props[kCGImagePropertyGPSDictionary as String] { meta[kCGImagePropertyGPSDictionary as String] = gps }
    var iptc: [String: Any] = [:]
    if !job.caption.isEmpty { iptc[kCGImagePropertyIPTCCaptionAbstract as String] = job.caption }
    if !job.keywords.isEmpty { iptc[kCGImagePropertyIPTCKeywords as String] = job.keywords }
    if !iptc.isEmpty { meta[kCGImagePropertyIPTCDictionary as String] = iptc }
    return meta
  }

  /// The same picture in plain sRGB (colors converted, not just relabeled), for Windows.
  static func toSRGB(_ cg: CGImage) -> CGImage {
    guard let srgb = CGColorSpace(name: CGColorSpace.sRGB),
          let c = CGContext(data: nil, width: cg.width, height: cg.height, bitsPerComponent: 8, bytesPerRow: 0, space: srgb, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { return cg }
    c.interpolationQuality = .high
    c.draw(cg, in: CGRect(x: 0, y: 0, width: cg.width, height: cg.height))
    return c.makeImage() ?? cg
  }

  static func encode(_ cg: CGImage, type: UTType, quality: Double, meta: [String: Any]) -> Data? {
    let data = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(data as CFMutableData, type.identifier as CFString, 1, nil) else { return nil }
    var props = meta
    props[kCGImageDestinationLossyCompressionQuality as String] = quality
    CGImageDestinationAddImage(dest, cg, props as CFDictionary)
    return CGImageDestinationFinalize(dest) ? data as Data : nil
  }

  // MARK: Previews

  /// A screen-sized picture with the Frame look, for the before/after screen. Returns a file URL.
  static func lookPreview(id: String, profile: String, strength: Double, maxPx: CGFloat) -> String {
    var ui: UIImage?
    Library.image(id, maxPx: maxPx, sync: true) { ui = $0 }
    guard let ui, let cgIn = ui.cgImage else { return "" }
    let input = CIImage(cgImage: cgIn)
    let chosen = profile == "auto" ? FrameLook.auto(input, ctx) : profile
    let out = FrameLook.apply(input, profile: chosen, strength: strength)
    guard let cg = ctx.createCGImage(out, from: input.extent), let data = encode(cg, type: UTType.jpeg, quality: 0.85, meta: [:]) else { return "" }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("frame-look-\(chosen)-\(Int(strength))-\(abs(id.hashValue)).jpg")
    try? data.write(to: url)
    return url.absoluteString
  }

  /// Which look Auto would pick for this photo.
  static func autoProfile(id: String) -> String {
    var ui: UIImage?
    Library.image(id, maxPx: 512, sync: true) { ui = $0 }
    guard let cg = ui?.cgImage else { return "clear" }
    return FrameLook.auto(CIImage(cgImage: cg), ctx)
  }
}
