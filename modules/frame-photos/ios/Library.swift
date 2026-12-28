import Photos
import UIKit

/// Your photo library: access, the list of photos, their iCloud ids, Frame's albums, and deleting.
enum Library {
  static let folderName = "Frame"
  static let rejectedName = "Rejected"
  static let proofMark = "Rejected proof"

  // MARK: Access

  static func status() -> String {
    switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
    case .authorized: return "full"
    case .limited: return "limited"
    case .denied, .restricted: return "denied"
    case .notDetermined: return "ask"
    @unknown default: return "ask"
    }
  }

  static func ask(_ done: @escaping (String) -> Void) {
    PHPhotoLibrary.requestAuthorization(for: .readWrite) { _ in done(status()) }
  }

  // MARK: Listing

  /// Photos (no videos or screenshots, and none of Frame's own crops or proofs), oldest first.
  static func list(sinceMs: Double) -> [[String: Any]] {
    let opts = PHFetchOptions()
    var preds = [NSPredicate(format: "mediaType == %d", PHAssetMediaType.image.rawValue)]
    if sinceMs > 0 { preds.append(NSPredicate(format: "creationDate > %@", Date(timeIntervalSince1970: sinceMs / 1000) as NSDate)) }
    opts.predicate = NSCompoundPredicate(andPredicateWithSubpredicates: preds)
    opts.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: true)]
    let made = framesOwn()
    var assets: [PHAsset] = []
    PHAsset.fetchAssets(with: opts).enumerateObjects { a, _, _ in
      if a.mediaSubtypes.contains(.photoScreenshot) || made.contains(a.localIdentifier) { return }
      assets.append(a)
    }
    return infos(assets)
  }

  /// What JavaScript needs to know about each photo: ids, when, size and where.
  static func infos(_ assets: [PHAsset]) -> [[String: Any]] {
    let keys = cloudKeys(assets.map { $0.localIdentifier })
    return assets.map { (a: PHAsset) -> [String: Any] in
      var d: [String: Any] = [
        "id": a.localIdentifier,
        "key": keys[a.localIdentifier] ?? a.localIdentifier,
        "t": (a.creationDate?.timeIntervalSince1970 ?? 0) * 1000,
        "w": a.pixelWidth,
        "h": a.pixelHeight,
      ]
      if let c = a.location?.coordinate {
        d["lat"] = c.latitude
        d["lon"] = c.longitude
      }
      return d
    }
  }

  /// Photos by id, in the order given (ones that are gone are left out).
  static func infos(ids: [String]) -> [[String: Any]] {
    let found = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
    var byId: [String: PHAsset] = [:]
    found.enumerateObjects { (a: PHAsset, _: Int, _: UnsafeMutablePointer<ObjCBool>) in byId[a.localIdentifier] = a }
    return infos(ids.compactMap { byId[$0] })
  }

  // MARK: Albums

  /// Favorites, then your own albums (inside folders too), with how many photos each has.
  static func albums() -> [[String: Any]] {
    var out: [[String: Any]] = []
    let photosOnly = PHFetchOptions()
    photosOnly.predicate = NSPredicate(format: "mediaType == %d", PHAssetMediaType.image.rawValue)
    photosOnly.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
    func add(_ c: PHAssetCollection) {
      let assets = PHAsset.fetchAssets(in: c, options: photosOnly)
      if assets.count == 0 { return }
      var d: [String: Any] = ["id": c.localIdentifier, "name": c.localizedTitle ?? "Album", "count": assets.count]
      if let cover = assets.firstObject?.localIdentifier { d["cover"] = cover }
      out.append(d)
    }
    PHAssetCollection.fetchAssetCollections(with: .smartAlbum, subtype: .smartAlbumFavorites, options: nil)
      .enumerateObjects { (c: PHAssetCollection, _: Int, _: UnsafeMutablePointer<ObjCBool>) in add(c) }
    func walk(_ list: PHFetchResult<PHCollection>) {
      list.enumerateObjects { (c: PHCollection, _: Int, _: UnsafeMutablePointer<ObjCBool>) in
        if let album = c as? PHAssetCollection { add(album) }
        else if let folder = c as? PHCollectionList { walk(PHCollection.fetchCollections(in: folder, options: nil)) }
      }
    }
    walk(PHCollectionList.fetchTopLevelUserCollections(with: nil))
    return out
  }

  /// Every photo in one album, oldest first.
  static func albumPhotos(_ id: String) -> [[String: Any]] {
    guard let c = PHAssetCollection.fetchAssetCollections(withLocalIdentifiers: [id], options: nil).firstObject else { return [] }
    let o = PHFetchOptions()
    o.predicate = NSPredicate(format: "mediaType == %d", PHAssetMediaType.image.rawValue)
    o.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: true)]
    var assets: [PHAsset] = []
    PHAsset.fetchAssets(in: c, options: o).enumerateObjects { (a: PHAsset, _: Int, _: UnsafeMutablePointer<ObjCBool>) in assets.append(a) }
    return infos(assets)
  }

  /// Crops and proofs Frame saved (on this or your other device): everything in Frame's crop albums,
  /// plus the proof copies in Rejected. Your originals in Memories and Rejected aren't included.
  static func framesOwn() -> Set<String> {
    guard let folder = findFolder() else { return [] }
    var out = Set<String>()
    PHCollection.fetchCollections(in: folder, options: nil).enumerateObjects { c, _, _ in
      guard let album = c as? PHAssetCollection else { return }
      let title = album.localizedTitle ?? ""
      // Your own photos live in these two; everything else in the Frame folder Frame made.
      if title == "Memories" || title == rawName { return }
      let assets = PHAsset.fetchAssets(in: album, options: nil)
      assets.enumerateObjects { a, _, _ in
        if title == rejectedName {
          // Only the proof copies; the rejected originals stay photos.
          let name = PHAssetResource.assetResources(for: a).first?.originalFilename ?? ""
          if name.contains(proofMark) { out.insert(a.localIdentifier) }
        } else {
          out.insert(a.localIdentifier)
        }
      }
    }
    return out
  }

  // MARK: iCloud ids (the same on iPhone and iPad)

  static func cloudKeys(_ ids: [String]) -> [String: String] {
    var out: [String: String] = [:]
    let lib = PHPhotoLibrary.shared()
    var i = 0
    while i < ids.count {
      let chunk = Array(ids[i..<min(ids.count, i + 400)])
      for (local, result) in lib.cloudIdentifierMappings(forLocalIdentifiers: chunk) {
        if case .success(let cloud) = result { out[local] = cloud.stringValue }
      }
      i += 400
    }
    return out
  }

  /// This device's ids for keys from the other device. Keys that are already local ids work too.
  static func localIds(_ keys: [String]) -> [String: String] {
    var out: [String: String] = [:]
    let clouds = keys.map { PHCloudIdentifier(stringValue: $0) }
    for (cloud, result) in PHPhotoLibrary.shared().localIdentifierMappings(for: clouds) {
      if case .success(let local) = result { out[cloud.stringValue] = local }
    }
    let missing = keys.filter { out[$0] == nil }
    if !missing.isEmpty {
      PHAsset.fetchAssets(withLocalIdentifiers: missing, options: nil).enumerateObjects { a, _, _ in out[a.localIdentifier] = a.localIdentifier }
    }
    return out
  }

  static func asset(_ id: String) -> PHAsset? {
    PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject
  }

  /// "IMG_1479", from the file name the photo was taken with.
  static func stem(_ a: PHAsset) -> String {
    let res = PHAssetResource.assetResources(for: a)
    let name = (res.first(where: { $0.type == .photo }) ?? res.first)?.originalFilename ?? "Photo"
    return (name as NSString).deletingPathExtension
  }

  // MARK: Pictures

  /// A picture of the photo, the right way up, no bigger than `maxPx` on its long side.
  static func image(_ id: String, maxPx: CGFloat, sync: Bool = false, _ done: @escaping (UIImage?) -> Void) {
    guard let a = asset(id) else { return done(nil) }
    let o = PHImageRequestOptions()
    o.isNetworkAccessAllowed = true
    o.deliveryMode = .highQualityFormat
    o.resizeMode = .fast
    o.isSynchronous = sync
    let long = CGFloat(max(a.pixelWidth, a.pixelHeight))
    let k = min(1, maxPx / max(1, long))
    let size = CGSize(width: CGFloat(a.pixelWidth) * k, height: CGFloat(a.pixelHeight) * k)
    PHImageManager.default().requestImage(for: a, targetSize: size, contentMode: .aspectFit, options: o) { img, _ in done(img) }
  }

  /// The whole photo at full size, the right way up, with its own color profile and details (date, place).
  static func full(_ a: PHAsset, _ done: @escaping (CIImage?) -> Void) {
    let o = PHImageRequestOptions()
    o.isNetworkAccessAllowed = true
    o.version = .current
    o.deliveryMode = .highQualityFormat
    o.isSynchronous = true
    PHImageManager.default().requestImageDataAndOrientation(for: a, options: o) { data, _, _, _ in
      guard let data, let ci = CIImage(data: data, options: [.applyOrientationProperty: true]) else { return done(nil) }
      done(ci.transformed(by: CGAffineTransform(translationX: -ci.extent.minX, y: -ci.extent.minY)))
    }
  }

  // MARK: Frame's folder and albums

  private static var albumCache: [String: String] = [:]

  static func findFolder() -> PHCollectionList? {
    var found: PHCollectionList?
    PHCollectionList.fetchTopLevelUserCollections(with: nil).enumerateObjects { c, _, stop in
      if let list = c as? PHCollectionList, list.localizedTitle == folderName {
        found = list
        stop.pointee = true
      }
    }
    return found
  }

  static func folder() throws -> PHCollectionList {
    if let f = findFolder() { return f }
    var id = ""
    try PHPhotoLibrary.shared().performChangesAndWait {
      id = PHCollectionListChangeRequest.creationRequestForCollectionList(withTitle: folderName).placeholderForCreatedCollectionList.localIdentifier
    }
    guard let f = PHCollectionList.fetchCollectionLists(withLocalIdentifiers: [id], options: nil).firstObject else { throw FrameError("Couldn't make the Frame folder in Photos") }
    return f
  }

  /// One of Frame's albums (inside the Frame folder), made the first time it's needed.
  static func album(_ name: String) throws -> PHAssetCollection {
    if let id = albumCache[name], let a = PHAssetCollection.fetchAssetCollections(withLocalIdentifiers: [id], options: nil).firstObject { return a }
    let f = try folder()
    var found: PHAssetCollection?
    PHCollection.fetchCollections(in: f, options: nil).enumerateObjects { c, _, stop in
      if let a = c as? PHAssetCollection, a.localizedTitle == name {
        found = a
        stop.pointee = true
      }
    }
    if found == nil {
      var id = ""
      try PHPhotoLibrary.shared().performChangesAndWait {
        let req = PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: name)
        let placeholder = req.placeholderForCreatedAssetCollection
        id = placeholder.localIdentifier
        PHCollectionListChangeRequest(for: f)?.addChildCollections([placeholder] as NSArray)
      }
      found = PHAssetCollection.fetchAssetCollections(withLocalIdentifiers: [id], options: nil).firstObject
    }
    guard let album = found else { throw FrameError("Couldn't make the \(name) album in Photos") }
    albumCache[name] = album.localIdentifier
    return album
  }

  static func add(_ ids: [String], to name: String) throws {
    guard !ids.isEmpty else { return }
    let album = try album(name)
    let assets = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
    try PHPhotoLibrary.shared().performChangesAndWait {
      PHAssetCollectionChangeRequest(for: album)?.addAssets(assets)
    }
  }

  static func remove(_ ids: [String], from name: String) throws {
    guard !ids.isEmpty else { return }
    let album = try album(name)
    let assets = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
    try PHPhotoLibrary.shared().performChangesAndWait {
      PHAssetCollectionChangeRequest(for: album)?.removeAssets(assets)
    }
  }

  /// Frame's album of untouched originals (the photos themselves, not copies).
  static let rawName = "Raw photos"

  /// An album in the Frame folder by name, without making one.
  static func existingAlbum(_ name: String) -> PHAssetCollection? {
    guard let folder = findFolder() else { return nil }
    var found: PHAssetCollection?
    PHCollection.fetchCollections(in: folder, options: nil).enumerateObjects { (c: PHCollection, _: Int, stop: UnsafeMutablePointer<ObjCBool>) in
      if let a = c as? PHAssetCollection, a.localizedTitle == name {
        found = a
        stop.pointee = true
      }
    }
    return found
  }

  /// Renames an album only if it exists and the new name isn't taken (so it never makes a second one).
  static func renameIfFree(_ old: String, _ new: String) -> Bool {
    guard existingAlbum(new) == nil, let album = existingAlbum(old) else { return false }
    do {
      try PHPhotoLibrary.shared().performChangesAndWait {
        PHAssetCollectionChangeRequest(for: album)?.title = new
      }
    } catch {
      return false
    }
    albumCache[old] = nil
    albumCache[new] = album.localIdentifier
    return true
  }

  static func renameAlbum(_ old: String, _ new: String) throws {
    let album = try album(old)
    try PHPhotoLibrary.shared().performChangesAndWait {
      PHAssetCollectionChangeRequest(for: album)?.title = new
    }
    albumCache[old] = nil
    albumCache[new] = album.localIdentifier
  }

  /// Moves photos to Recently Deleted. iOS asks you to confirm first; false if you said no.
  static func delete(_ ids: [String], _ done: @escaping (Bool) -> Void) {
    let assets = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
    guard assets.count > 0 else { return done(true) }
    PHPhotoLibrary.shared().performChanges({ PHAssetChangeRequest.deleteAssets(assets) }) { ok, _ in done(ok) }
  }
}

struct FrameError: LocalizedError {
  let text: String
  init(_ text: String) { self.text = text }
  var errorDescription: String? { text }
}
