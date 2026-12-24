import ImageIO
import UIKit
import UniformTypeIdentifiers

/// "Open in Frame" from the share button in Photos. It reads when each photo was taken and its size,
/// leaves a note for Frame in the shared App Group, and Frame opens straight on that photo next time it
/// comes to the front. (Apple doesn't let a share extension open its app by itself, so it's one tap on
/// Frame after this.)
class ShareViewController: UIViewController {
  private let group = "group.com.brianmangaru.frame"
  private let title1 = UILabel()
  private let line = UILabel()
  private let icon = UIImageView()
  private let done = UIButton(type: .system)

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor(white: 0, alpha: 0.35)
    let card = UIView()
    card.backgroundColor = UIColor(red: 0x1A / 255, green: 0x1F / 255, blue: 0x27 / 255, alpha: 1)
    card.layer.cornerRadius = 22
    card.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(card)

    let teal = UIColor(red: 0x4F / 255, green: 0xD1 / 255, blue: 0xC5 / 255, alpha: 1)
    icon.image = UIImage(systemName: "crop", withConfiguration: UIImage.SymbolConfiguration(pointSize: 30, weight: .semibold))
    icon.tintColor = teal
    title1.text = "Sending to Frame…"
    title1.font = .systemFont(ofSize: 20, weight: .bold)
    title1.textColor = UIColor(red: 0xF2 / 255, green: 0xF4 / 255, blue: 0xF7 / 255, alpha: 1)
    line.text = " "
    line.font = .systemFont(ofSize: 15)
    line.textColor = UIColor(red: 0x9A / 255, green: 0xA4 / 255, blue: 0xB2 / 255, alpha: 1)
    line.numberOfLines = 0
    line.textAlignment = .center
    done.setTitle("Done", for: .normal)
    done.titleLabel?.font = .systemFont(ofSize: 17, weight: .bold)
    done.backgroundColor = teal
    done.setTitleColor(UIColor(red: 0x0E / 255, green: 0x11 / 255, blue: 0x16 / 255, alpha: 1), for: .normal)
    done.layer.cornerRadius = 14
    done.addTarget(self, action: #selector(finish), for: .touchUpInside)

    let stack = UIStackView(arrangedSubviews: [icon, title1, line, done])
    stack.axis = .vertical
    stack.alignment = .center
    stack.spacing = 12
    stack.setCustomSpacing(20, after: line)
    stack.translatesAutoresizingMaskIntoConstraints = false
    card.addSubview(stack)
    NSLayoutConstraint.activate([
      card.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      card.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      card.widthAnchor.constraint(equalToConstant: 320),
      stack.topAnchor.constraint(equalTo: card.topAnchor, constant: 24),
      stack.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -20),
      stack.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 20),
      stack.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -20),
      done.heightAnchor.constraint(equalToConstant: 50),
      done.widthAnchor.constraint(equalTo: stack.widthAnchor),
    ])
    read()
  }

  /// Reads each shared photo's date and size, then leaves the note for Frame.
  private func read() {
    let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }.filter { $0.hasItemConformingToTypeIdentifier(UTType.image.identifier) }
    var found: [[String: Double]] = []
    let wait = DispatchGroup()
    let lock = NSLock()
    for p in providers {
      wait.enter()
      p.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { url, _ in
        defer { wait.leave() }
        guard let url, let info = Self.info(url) else { return }
        lock.lock()
        found.append(info)
        lock.unlock()
      }
    }
    wait.notify(queue: .main) {
      let store = UserDefaults(suiteName: self.group) ?? .standard
      var inbox = (store.array(forKey: "frame.inbox") as? [[String: Double]]) ?? []
      inbox.append(contentsOf: found.sorted { ($0["t"] ?? 0) < ($1["t"] ?? 0) })
      store.set(Array(inbox.suffix(20)), forKey: "frame.inbox")
      if found.isEmpty {
        self.title1.text = "Couldn't read that photo"
        self.line.text = "Try again from the Photos app."
      } else {
        self.title1.text = "Sent to Frame"
        self.line.text = "Open Frame and it's ready to crop, keep or reject."
      }
    }
  }

  /// When the photo was taken (from its camera details) and its size in pixels.
  private static func info(_ url: URL) -> [String: Double]? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
          let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [String: Any] else { return nil }
    let w = (props[kCGImagePropertyPixelWidth as String] as? Double) ?? 0
    let h = (props[kCGImagePropertyPixelHeight as String] as? Double) ?? 0
    let exif = props[kCGImagePropertyExifDictionary as String] as? [String: Any] ?? [:]
    guard let text = exif[kCGImagePropertyExifDateTimeOriginal as String] as? String else { return nil }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    var stamp = text
    if let offset = exif["OffsetTimeOriginal"] as? String {
      f.dateFormat = "yyyy:MM:dd HH:mm:ssXXXXX"
      stamp += offset
    } else {
      f.dateFormat = "yyyy:MM:dd HH:mm:ss"
      f.timeZone = .current
    }
    guard let date = f.date(from: stamp) else { return nil }
    return ["t": date.timeIntervalSince1970 * 1000, "w": w, "h": h]
  }

  @objc private func finish() {
    extensionContext?.completeRequest(returningItems: nil)
  }
}
