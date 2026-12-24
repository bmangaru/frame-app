import Foundation

/// Frame's iCloud: the shared state file (hidden, outside Documents) and the folders you see in
/// iCloud Drive › Frame (inside Documents). Never call these on the main thread: finding the iCloud
/// folder can take a moment.
enum Cloud {
  static let fm = FileManager.default

  static var on: Bool { fm.ubiquityIdentityToken != nil }

  static var container: URL? { fm.url(forUbiquityContainerIdentifier: nil) }

  private static var stateURL: URL? {
    container?.appendingPathComponent("State", isDirectory: true).appendingPathComponent("frame-state.json")
  }

  /// iCloud Drive › Frame › <folder>
  static func driveFolder(_ folder: String) -> URL? {
    container?.appendingPathComponent("Documents", isDirectory: true).appendingPathComponent(folder, isDirectory: true)
  }

  // MARK: The shared state

  static func readState() -> String {
    guard let url = stateURL else { return "" }
    // Not downloaded to this device yet: ask for it, and read it next time.
    if !fm.fileExists(atPath: url.path) {
      try? fm.startDownloadingUbiquitousItem(at: url)
      return ""
    }
    var text = ""
    var err: NSError?
    NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &err) { u in
      text = (try? String(contentsOf: u, encoding: .utf8)) ?? ""
    }
    return text
  }

  static func writeState(_ text: String) throws {
    guard let url = stateURL else { throw FrameError("iCloud isn't on") }
    try write(Data(text.utf8), to: url)
  }

  // MARK: iCloud Drive › Frame

  static func writeDrive(folder: String, name: String, data: Data) throws {
    guard let dir = driveFolder(folder) else { throw FrameError("iCloud Drive isn't on") }
    try write(data, to: dir.appendingPathComponent(name))
  }

  static func deleteDrive(folder: String, name: String) {
    guard let url = driveFolder(folder)?.appendingPathComponent(name), fm.fileExists(atPath: url.path) else { return }
    var err: NSError?
    NSFileCoordinator().coordinate(writingItemAt: url, options: .forDeleting, error: &err) { u in
      try? fm.removeItem(at: u)
    }
  }

  /// A size was renamed: its folder follows.
  static func renameDrive(_ old: String, _ new: String) {
    guard let from = driveFolder(old), let to = driveFolder(new), fm.fileExists(atPath: from.path), !fm.fileExists(atPath: to.path) else { return }
    var err: NSError?
    NSFileCoordinator().coordinate(writingItemAt: from, options: .forMoving, writingItemAt: to, options: .forReplacing, error: &err) { a, b in
      try? fm.moveItem(at: a, to: b)
    }
  }

  private static func write(_ data: Data, to url: URL) throws {
    try fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    var err: NSError?
    var failure: Error?
    NSFileCoordinator().coordinate(writingItemAt: url, options: .forReplacing, error: &err) { u in
      do { try data.write(to: u, options: .atomic) } catch { failure = error }
    }
    if let e = err ?? failure { throw e }
  }
}
