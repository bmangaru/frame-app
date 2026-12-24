import ExpoModulesCore
import Photos
import UIKit

private let group = "group.com.brianmangaru.frame"

/// Frame's native side. Library.swift: your photos and Frame's albums. Render.swift: saving crops and
/// proofs. Look.swift: the Frame look. Tracker.swift: session tracking. Cloud.swift: iCloud.
/// PhotoView.swift: showing a photo. FrameAppDelegate.swift: background prep.
public class FramePhotosModule: Module {
  private var changes: Watcher?

  public func definition() -> ModuleDefinition {
    Name("FramePhotos")
    Events("onLibrary")

    OnCreate {
      self.changes = Watcher { [weak self] in self?.sendEvent("onLibrary", [:]) }
    }

    OnDestroy {
      self.changes?.stop()
    }

    // ---------------- Photos access ----------------

    /// "full", "limited", "denied" or "ask".
    Function("access") { () -> String in
      return Library.status()
    }

    AsyncFunction("askAccess") { (promise: Promise) in
      Library.ask { status in
        if status == "full" || status == "limited" { self.changes?.start() }
        promise.resolve(status)
      }
    }

    /// For "limited" access: lets you pick more photos for Frame to see.
    AsyncFunction("pickMore") { (promise: Promise) in
      guard let top = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow?.rootViewController }).first else { return promise.resolve(nil) }
      PHPhotoLibrary.shared().presentLimitedLibraryPicker(from: top) { _ in promise.resolve(nil) }
    }.runOnQueue(.main)

    // ---------------- Your photos ----------------

    /// Photos taken after `sinceMs` (0 = all), oldest first.
    AsyncFunction("photos") { (sinceMs: Double) -> [[String: Any]] in
      self.changes?.start()
      return Library.list(sinceMs: sinceMs)
    }

    /// This device's ids for keys from your other device.
    AsyncFunction("localIds") { (keys: [String]) -> [String: String] in
      return Library.localIds(keys)
    }

    AsyncFunction("addToAlbum") { (album: String, ids: [String]) in
      try Library.add(ids, to: album)
    }

    AsyncFunction("removeFromAlbum") { (album: String, ids: [String]) in
      try Library.remove(ids, from: album)
    }

    /// A size was renamed: its album and its iCloud Drive folder follow.
    AsyncFunction("renameSize") { (old: String, new: String) in
      try? Library.renameAlbum(old, new)
      Cloud.renameDrive(old, new)
    }

    /// Moves photos to Recently Deleted. iOS asks you first; resolves false if you said no.
    AsyncFunction("deletePhotos") { (ids: [String], promise: Promise) in
      Library.delete(ids) { ok in promise.resolve(ok) }
    }

    // ---------------- Saving crops and proofs ----------------

    AsyncFunction("render") { (json: String) -> [String: Any] in
      return try Render.run(json)
    }

    AsyncFunction("lookPreview") { (id: String, profile: String, strength: Double, maxPx: Double) -> String in
      return Render.lookPreview(id: id, profile: profile, strength: strength, maxPx: CGFloat(maxPx))
    }

    /// Which look Auto picks for a photo (from background prep when it already looked).
    AsyncFunction("autoLook") { (id: String, key: String) -> String in
      if let known = Prep.looks()[key] { return known }
      return Render.autoProfile(id: id)
    }

    // ---------------- Session tracking ----------------

    /// json: { ids, car: [x,y,w,h] | null, boat: [x,y,w,h] | null }. One result per photo.
    AsyncFunction("track") { (json: String) -> [[String: Any]] in
      guard let data = json.data(using: .utf8), let d = try JSONSerialization.jsonObject(with: data) as? [String: Any], let ids = d["ids"] as? [String] else { return [] }
      let box = { (v: Any?) -> CGRect? in
        guard let r = v as? [Double], r.count == 4 else { return nil }
        return CGRect(x: r[0], y: r[1], width: r[2], height: r[3])
      }
      return Tracker.run(ids: ids, car: box(d["car"]), boat: box(d["boat"]))
    }

    // ---------------- iCloud ----------------

    Function("cloudOn") { () -> Bool in
      return Cloud.on
    }

    AsyncFunction("readState") { () -> String in
      return Cloud.readState()
    }

    AsyncFunction("writeState") { (text: String) in
      try Cloud.writeState(text)
    }

    AsyncFunction("deleteDrive") { (folder: String, name: String) in
      Cloud.deleteDrive(folder: folder, name: name)
    }

    // ---------------- Open in Frame ----------------

    /// Photos sent from the share button since last time, once: [{ t, w, h }].
    Function("takeInbox") { () -> String in
      let store = UserDefaults(suiteName: group) ?? .standard
      let items = store.array(forKey: "frame.inbox") ?? []
      store.removeObject(forKey: "frame.inbox")
      guard let data = try? JSONSerialization.data(withJSONObject: items) else { return "[]" }
      return String(data: data, encoding: .utf8) ?? "[]"
    }

    // ---------------- Showing a photo ----------------

    View(PhotoView.self) {
      Prop("assetId") { (view: PhotoView, id: String) in
        view.assetId = id
      }
      Prop("maxPx") { (view: PhotoView, px: Double) in
        view.maxPx = CGFloat(px)
      }
      Prop("fit") { (view: PhotoView, fit: Bool) in
        view.fit = fit
      }
    }
  }
}

/// Tells JavaScript when your library changes (new photos after a shoot), at most every 2 seconds.
final class Watcher: NSObject, PHPhotoLibraryChangeObserver {
  private let tell: () -> Void
  private var on = false
  private var pending = false

  init(_ tell: @escaping () -> Void) {
    self.tell = tell
    super.init()
  }

  func start() {
    guard !on, PHPhotoLibrary.authorizationStatus(for: .readWrite) == .authorized || PHPhotoLibrary.authorizationStatus(for: .readWrite) == .limited else { return }
    on = true
    PHPhotoLibrary.shared().register(self)
  }

  func stop() {
    if on { PHPhotoLibrary.shared().unregisterChangeObserver(self) }
    on = false
  }

  func photoLibraryDidChange(_ changeInstance: PHChange) {
    guard !pending else { return }
    pending = true
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
      self.pending = false
      self.tell()
    }
  }
}
