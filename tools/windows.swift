// Lists an app's windows: id, layer, on screen, title, width, height (separated by the unit separator, 0x1F). Used by tools/snapshot.sh.
import CoreGraphics
import Foundation

let owner = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "IINA"
let list = CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as? [[String: Any]] ?? []
for w in list where (w[kCGWindowOwnerName as String] as? String) == owner {
  let b = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
  let on = (w[kCGWindowIsOnscreen as String] as? Bool) == true ? 1 : 0
  print([w[kCGWindowNumber as String] ?? 0, w[kCGWindowLayer as String] ?? 0, on, w[kCGWindowName as String] ?? "",
         b["Width"] ?? 0, b["Height"] ?? 0].map { "\($0)" }.joined(separator: "\u{1F}"))
}
