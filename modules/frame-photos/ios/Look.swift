import CoreImage
import CoreImage.CIFilterBuiltins

/// The Frame look: Brian's set color grade, built from the sunset, haze and clear grades made for his
/// photos. "Somewhat realistic" but punchy: lifted shadows, gentle contrast, more color, light sharpening.
/// Strength 100 is his usual; it scales every part together.
enum FrameLook {
  struct P {
    let shadows, highlights, contrast, clarity, vib, sat, warm, cool: Double
  }

  /// Built in, and used until the app sends its own numbers (see `set`).
  static let profiles: [String: P] = [
    "sunset": P(shadows: 0.38, highlights: 0.30, contrast: 0.20, clarity: 0.20, vib: 0.30, sat: 1.10, warm: 1.20, cool: 0),
    "haze": P(shadows: 0.18, highlights: 0.22, contrast: 0.22, clarity: 0.30, vib: 0.35, sat: 1.14, warm: 1.0, cool: 2.5),
    "clear": P(shadows: 0.26, highlights: 0.22, contrast: 0.18, clarity: 0.18, vib: 0.28, sat: 1.08, warm: 1.0, cool: 0),
  ]

  // MARK: Tuning from the app

  /// Numbers the app sent (src/look.ts), kept on this device so background prep uses them too.
  /// Anything missing falls back to the built-in value, so an older app can't break the look.
  private static let key = "frame.lookTune"
  private static var tune: [String: Any] = load()

  private static func load() -> [String: Any] {
    guard let text = UserDefaults.standard.string(forKey: key), let data = text.data(using: .utf8),
          let d = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [:] }
    return d
  }

  /// Called by the app at start: the grade's numbers as JSON.
  static func set(_ json: String) {
    guard let data = json.data(using: .utf8), let d = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
    tune = d
    UserDefaults.standard.set(json, forKey: key)
  }

  /// A tuning number, or the built-in one.
  private static func n(_ name: String, _ fallback: Double) -> Double {
    return (tune[name] as? NSNumber)?.doubleValue ?? fallback
  }

  /// A profile: the app's numbers where it sent them, the built-in ones otherwise.
  static func profile(_ name: String) -> P? {
    let base = profiles[name]
    guard let d = (tune["profiles"] as? [String: Any])?[name] as? [String: Any] else { return base }
    func v(_ k: String, _ fb: Double?) -> Double? { (d[k] as? NSNumber)?.doubleValue ?? fb }
    guard let shadows = v("shadows", base?.shadows), let highlights = v("highlights", base?.highlights), let contrast = v("contrast", base?.contrast),
          let clarity = v("clarity", base?.clarity), let vib = v("vib", base?.vib), let sat = v("sat", base?.sat),
          let warm = v("warm", base?.warm), let cool = v("cool", base?.cool) else { return base }
    return P(shadows: shadows, highlights: highlights, contrast: contrast, clarity: clarity, vib: vib, sat: sat, warm: warm, cool: cool)
  }

  static func apply(_ input: CIImage, profile name: String, strength: Double) -> CIImage {
    guard let p = profile(name), strength > 0 else { return input }
    let k = min(1.5, strength / 100)
    let extent = input.extent
    let long = Float(max(extent.width, extent.height))
    var img = input.clampedToExtent()

    // Shadows up, highlights down, over areas rather than edges.
    let sh = CIFilter.highlightShadowAdjust()
    sh.inputImage = img
    sh.shadowAmount = Float(min(1, p.shadows * n("shadowsScale", 1.4) * k))
    sh.highlightAmount = Float(max(0.3, 1 - p.highlights * n("highlightsScale", 0.9) * k))
    sh.radius = long * Float(n("shadowRadius", 0.01))
    img = sh.outputImage ?? img

    // Clarity: a wide, soft unsharp mask brings out the trees and the water without crunchy edges.
    let cl = CIFilter.unsharpMask()
    cl.inputImage = img
    cl.radius = long * Float(n("clarityRadius", 0.012))
    cl.intensity = Float(p.clarity * n("clarityScale", 0.9) * k)
    img = cl.outputImage ?? img

    // Gentle contrast and color.
    let cc = CIFilter.colorControls()
    cc.inputImage = img
    cc.contrast = Float(1 + p.contrast * n("contrastScale", 0.35) * k)
    cc.saturation = Float(1 + (p.sat - 1) * k)
    cc.brightness = Float(n("brightness", 0) * k)
    img = cc.outputImage ?? img

    let vb = CIFilter.vibrance()
    vb.inputImage = img
    vb.amount = Float(p.vib * n("vibScale", 1.1) * k)
    img = vb.outputImage ?? img

    // Sunsets get a little warmer; hazy skies lose some of their grey-blue.
    if p.warm != 1 || p.cool > 0 {
      let t = CIFilter.temperatureAndTint()
      t.inputImage = img
      t.neutral = CIVector(x: 6500, y: 0)
      let shift = (p.warm - 1) * n("warmKelvin", 2500) - p.cool * n("coolKelvin", 120)
      t.targetNeutral = CIVector(x: CGFloat(6500 + shift * k), y: 0)
      img = t.outputImage ?? img
    }

    // Light sharpening on fine detail, so zoomed crops stay crisp.
    let sp = CIFilter.sharpenLuminance()
    sp.inputImage = img
    sp.sharpness = Float(n("sharpen", 0.35) * min(1, k))
    sp.radius = Float(n("sharpenRadius", 1.2))
    img = sp.outputImage ?? img

    return img.cropped(to: extent)
  }

  /// Picks sunset, haze or clear from the sky half of the photo.
  static func auto(_ img: CIImage, _ ctx: CIContext) -> String {
    let e = img.extent
    let sky = CGRect(x: e.minX, y: e.midY, width: e.width, height: e.height / 2) // Core Image counts up from the bottom
    let avg = CIFilter.areaAverage()
    avg.inputImage = img
    avg.extent = sky
    guard let out = avg.outputImage, let srgb = CGColorSpace(name: CGColorSpace.sRGB) else { return "clear" }
    var px = [UInt8](repeating: 0, count: 4)
    ctx.render(out, toBitmap: &px, rowBytes: 4, bounds: CGRect(x: 0, y: 0, width: 1, height: 1), format: .RGBA8, colorSpace: srgb)
    let r = Double(px[0]), g = Double(px[1]), b = Double(px[2])
    let hi = max(r, g, b), lo = min(r, g, b)
    let sat = hi > 0 ? (hi - lo) / hi : 0
    let light = (r + g + b) / 3
    if r > b * n("sunsetRedOverBlue", 1.08) && r > n("sunsetRedMin", 90) { return "sunset" }
    if sat < n("hazeSatMax", 0.18) && light > n("hazeLightMin", 120) { return "haze" }
    return "clear"
  }
}
