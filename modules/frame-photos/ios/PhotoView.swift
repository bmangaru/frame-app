import ExpoModulesCore
import Photos
import UIKit

/// Shows one photo from your library, straight from Photos (no copies). A quick small version first,
/// then a sharp one sized for the screen.
class PhotoView: ExpoView {
  private let imageView = UIImageView()
  /// Small grey text that says why there's no picture, so a black box is never a mystery.
  private let status = UILabel()
  private var request: PHImageRequestID?
  var assetId = "" { didSet { if assetId != oldValue { load() } } }
  var maxPx: CGFloat = 2048 { didSet { if maxPx != oldValue { load() } } }
  var fit = false { didSet { imageView.contentMode = fit ? .scaleAspectFit : .scaleAspectFill } }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    imageView.contentMode = .scaleAspectFill
    imageView.clipsToBounds = true
    imageView.frame = bounds
    imageView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    // Keep the photo above anything React Native draws on this view (its background layer, say).
    imageView.layer.zPosition = 1
    addSubview(imageView)
    status.font = .systemFont(ofSize: 11, weight: .medium)
    status.textColor = UIColor(white: 1, alpha: 0.45)
    status.textAlignment = .center
    status.numberOfLines = 3
    status.layer.zPosition = 2
    status.text = "No photo id"
    addSubview(status)
  }

  private func say(_ text: String?) {
    status.text = text
    status.isHidden = text == nil
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil, imageView.image == nil { load() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    imageView.frame = bounds
    status.frame = bounds.insetBy(dx: 6, dy: 6)
    bringSubviewToFront(imageView)
    bringSubviewToFront(status)
  }

  private func load() {
    if let r = request { PHImageManager.default().cancelImageRequest(r) }
    imageView.image = nil
    guard !assetId.isEmpty else { return say("No photo id") }
    guard let a = Library.asset(assetId) else { return say("Photo not found") }
    say(nil)
    let o = PHImageRequestOptions()
    o.isNetworkAccessAllowed = true
    o.deliveryMode = .opportunistic
    o.resizeMode = .fast
    let long = CGFloat(max(a.pixelWidth, a.pixelHeight))
    let k = min(1, maxPx / max(1, long))
    let size = CGSize(width: CGFloat(a.pixelWidth) * k, height: CGFloat(a.pixelHeight) * k)
    let want = assetId
    request = PHImageManager.default().requestImage(for: a, targetSize: size, contentMode: .aspectFit, options: o) { [weak self] img, info in
      if (info?[PHImageCancelledKey] as? Bool) == true { return }
      let problem = (info?[PHImageErrorKey] as? NSError).map { "Couldn't load (\($0.domain) \($0.code))" }
      DispatchQueue.main.async {
        guard let self, self.assetId == want else { return }
        guard let img else {
          if let problem { self.say(problem) }
          return
        }
        self.say(nil)
        self.imageView.image = img
        self.bringSubviewToFront(self.imageView)
      }
    }
  }
}
