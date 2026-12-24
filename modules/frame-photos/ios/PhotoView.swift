import ExpoModulesCore
import Photos
import UIKit

/// Shows one photo from your library, straight from Photos (no copies). A quick small version first,
/// then a sharp one sized for the screen.
class PhotoView: ExpoView {
  private let imageView = UIImageView()
  private var request: PHImageRequestID?
  var assetId = "" { didSet { if assetId != oldValue { load() } } }
  var maxPx: CGFloat = 2048 { didSet { if maxPx != oldValue { load() } } }
  var fit = false { didSet { imageView.contentMode = fit ? .scaleAspectFit : .scaleAspectFill } }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    imageView.contentMode = .scaleAspectFill
    imageView.clipsToBounds = true
    addSubview(imageView)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    imageView.frame = bounds
  }

  private func load() {
    if let r = request { PHImageManager.default().cancelImageRequest(r) }
    imageView.image = nil
    guard !assetId.isEmpty, let a = Library.asset(assetId) else { return }
    let o = PHImageRequestOptions()
    o.isNetworkAccessAllowed = true
    o.deliveryMode = .opportunistic
    o.resizeMode = .fast
    let long = CGFloat(max(a.pixelWidth, a.pixelHeight))
    let k = min(1, maxPx / max(1, long))
    let size = CGSize(width: CGFloat(a.pixelWidth) * k, height: CGFloat(a.pixelHeight) * k)
    let want = assetId
    request = PHImageManager.default().requestImage(for: a, targetSize: size, contentMode: .aspectFit, options: o) { [weak self] img, _ in
      DispatchQueue.main.async {
        guard let self, self.assetId == want, let img else { return }
        self.imageView.image = img
      }
    }
  }
}
