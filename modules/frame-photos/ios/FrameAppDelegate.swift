import BackgroundTasks
import ExpoModulesCore
import Photos
import UIKit

/// Background prep: while your phone charges, iOS lets Frame look at photos you took since it last
/// opened, so they're ready when you open it after a shoot. It warms up Photos' own cache of the
/// screen-sized pictures and works out which look Auto would pick. (Grouping into shoots and tracking
/// happen the moment you open Frame; they need what you marked.)
public class FrameAppDelegate: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: Prep.id, using: nil) { task in
      guard let task = task as? BGProcessingTask else { return task.setTaskCompleted(success: false) }
      Prep.handle(task)
    }
    return true
  }

  public func applicationDidEnterBackground(_ application: UIApplication) {
    Prep.schedule()
  }
}

enum Prep {
  static let id = "com.brianmangaru.frame.prep"
  static let group = UserDefaults(suiteName: "group.com.brianmangaru.frame") ?? .standard
  private static let lastKey = "frame.prep.last"
  private static let cache = PHCachingImageManager()

  static func schedule() {
    let req = BGProcessingTaskRequest(identifier: id)
    req.requiresExternalPower = true
    req.requiresNetworkConnectivity = false
    req.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
    try? BGTaskScheduler.shared.submit(req)
  }

  static func handle(_ task: BGProcessingTask) {
    schedule()
    var stopped = false
    task.expirationHandler = { stopped = true }
    DispatchQueue.global(qos: .utility).async {
      guard PHPhotoLibrary.authorizationStatus(for: .readWrite) == .authorized || PHPhotoLibrary.authorizationStatus(for: .readWrite) == .limited else {
        return task.setTaskCompleted(success: true)
      }
      let since = group.double(forKey: lastKey)
      // The newest ones only: that's the shoot you're about to sort.
      let photos = Array(Library.list(sinceMs: since).suffix(150))
      var looks = (group.dictionary(forKey: "frame.prep.looks") as? [String: String]) ?? [:]
      let o = PHImageRequestOptions()
      o.isNetworkAccessAllowed = true
      o.deliveryMode = .highQualityFormat
      let assets = PHAsset.fetchAssets(withLocalIdentifiers: photos.compactMap { $0["id"] as? String }, options: nil)
      var list: [PHAsset] = []
      assets.enumerateObjects { a, _, _ in list.append(a) }
      cache.startCachingImages(for: list, targetSize: CGSize(width: 2048, height: 2048), contentMode: .aspectFit, options: o)
      for p in photos {
        if stopped { break }
        guard let pid = p["id"] as? String, let key = p["key"] as? String else { continue }
        if looks[key] == nil { looks[key] = Render.autoProfile(id: pid) }
      }
      group.set(looks, forKey: "frame.prep.looks")
      if !stopped, let last = photos.last?["t"] as? Double { group.set(last, forKey: lastKey) }
      task.setTaskCompleted(success: !stopped)
    }
  }

  /// Looks picked in the background, by photo key.
  static func looks() -> [String: String] {
    (group.dictionary(forKey: "frame.prep.looks") as? [String: String]) ?? [:]
  }
}
