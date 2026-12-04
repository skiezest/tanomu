// Tanomu Window Control: lets a task's agent see and drive one window of another
// app on this Mac. Scop's main process runs it (resources/bin/Scop Window
// Control.app) and talks to it in JSON lines over stdio: one request per line
// in, one reply per line out, matched by `id`.
//
// It sees a window with ScreenCaptureKit (that window only, even when covered)
// and acts on it two ways:
// - background (default): events posted straight to the app's process, with the
//   window's number on them, so the user's own cursor never moves and their app
//   stays in front. Most AppKit apps take clicks this way; some ignore keys.
// - foreground: waits until the user stops typing, brings the window forward,
//   acts with real input, then puts the user's cursor and app back.
// Element actions (AXPress, AXValue) work without either.
//
// It re-launches itself with the responsibility for its permissions disclaimed,
// so macOS asks for Accessibility and Screen Recording on behalf of "Scop Window
// Control", not Scop. Scop is signed ad hoc on every install, which would void
// a grant made to Scop itself; this helper only changes when its source does.

import AppKit
import ApplicationServices
import Carbon.HIToolbox
import ScreenCaptureKit

// MARK: - Disclaiming responsibility

private typealias SetDisclaim = @convention(c) (UnsafeMutablePointer<posix_spawnattr_t?>, Int32) -> Int32
private let rtldDefault = UnsafeMutableRawPointer(bitPattern: -2)
private let childFlag = "SCOP_WINDOW_CHILD"
private var childPid: pid_t = 0

/// Runs this binary again as its own responsible process and waits for it. Returns only when that isn't possible.
private func runDisclaimed() {
  guard ProcessInfo.processInfo.environment[childFlag] == nil,
    let symbol = dlsym(rtldDefault, "responsibility_spawnattrs_setdisclaim"),
    let path = Bundle.main.executablePath
  else { return }
  let setDisclaim = unsafeBitCast(symbol, to: SetDisclaim.self)
  var attr: posix_spawnattr_t?
  posix_spawnattr_init(&attr)
  defer { posix_spawnattr_destroy(&attr) }
  guard setDisclaim(&attr, 1) == 0 else { return }
  var env = ProcessInfo.processInfo.environment
  env[childFlag] = "1"
  let argv: [UnsafeMutablePointer<CChar>?] = CommandLine.arguments.map { strdup($0) } + [nil]
  let envp: [UnsafeMutablePointer<CChar>?] = env.map { strdup("\($0.key)=\($0.value)") } + [nil]
  var pid: pid_t = 0
  guard posix_spawn(&pid, path, nil, &attr, argv, envp) == 0 else { return }
  childPid = pid
  for sig in [SIGTERM, SIGINT, SIGHUP] {
    signal(sig) { received in
      if childPid > 0 { kill(childPid, received) }
    }
  }
  var status: Int32 = 0
  while waitpid(pid, &status, 0) == -1 && errno == EINTR {}
  exit((status & 0x7f) == 0 ? (status >> 8) & 0xff : 1)
}

// MARK: - Output

private let outputLock = NSLock()

private func send(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object), let line = String(data: data, encoding: .utf8) else { return }
  outputLock.lock()
  FileHandle.standardOutput.write((line + "\n").data(using: .utf8)!)
  outputLock.unlock()
}

private struct Failure: Error {
  let message: String
  init(_ message: String) { self.message = message }
}

private func reply(_ id: Any, _ result: Result<[String: Any], Error>) {
  switch result {
  case .success(let value): send(["id": id, "ok": true, "result": value])
  case .failure(let error): send(["id": id, "ok": false, "error": (error as? Failure)?.message ?? error.localizedDescription])
  }
}

// MARK: - Permissions

private func access() -> [String: Any] {
  [
    "accessibility": AXIsProcessTrusted(),
    "screenRecording": CGPreflightScreenCaptureAccess(),
    "disclaimed": ProcessInfo.processInfo.environment[childFlag] != nil,
  ]
}

private func requestAccess() -> [String: Any] {
  if !AXIsProcessTrusted() {
    _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
  }
  if !CGPreflightScreenCaptureAccess() { _ = CGRequestScreenCaptureAccess() }
  return access()
}

private func requireAccessibility() throws {
  if !AXIsProcessTrusted() {
    throw Failure("Tanomu Window Control needs Accessibility: System Settings › Privacy & Security › Accessibility.")
  }
}

// MARK: - Windows

private struct WindowInfo {
  let id: CGWindowID
  let pid: pid_t
  let app: String
  let title: String
  /// Global display coordinates, top-left origin: the space CGEvents use.
  let bounds: CGRect
  let onScreen: Bool

  var json: [String: Any] {
    var value: [String: Any] = [
      "id": Int(id), "pid": Int(pid), "app": app, "title": title,
      "x": bounds.minX, "y": bounds.minY, "width": bounds.width, "height": bounds.height, "onScreen": onScreen,
    ]
    if let bundle = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier { value["bundleId"] = bundle }
    return value
  }
}

private func parseWindow(_ entry: [String: Any]) -> WindowInfo? {
  guard (entry[kCGWindowLayer as String] as? Int) == 0,
    let id = entry[kCGWindowNumber as String] as? Int,
    let pid = entry[kCGWindowOwnerPID as String] as? Int,
    let boundsDict = entry[kCGWindowBounds as String] as? NSDictionary,
    let bounds = CGRect(dictionaryRepresentation: boundsDict),
    bounds.width >= 40, bounds.height >= 40
  else { return nil }
  return WindowInfo(
    id: CGWindowID(id), pid: pid_t(pid),
    app: entry[kCGWindowOwnerName as String] as? String ?? "",
    title: entry[kCGWindowName as String] as? String ?? "",
    bounds: bounds,
    onScreen: entry[kCGWindowIsOnscreen as String] as? Bool ?? false)
}

private func listWindows() -> [WindowInfo] {
  let entries = CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  let own = getpid()
  return entries.compactMap(parseWindow).filter { $0.pid != own && !$0.app.isEmpty }
}

private func window(_ id: CGWindowID) throws -> WindowInfo {
  let entries = CGWindowListCopyWindowInfo([.optionIncludingWindow], id) as? [[String: Any]] ?? []
  guard let info = entries.compactMap(parseWindow).first(where: { $0.id == id }) else {
    throw Failure("Window \(id) is gone. List windows again and open the one you want.")
  }
  return info
}

// MARK: - Capture

private var shareable: (content: SCShareableContent, at: Date)?
private let shareableLock = NSLock()

private func scWindow(_ id: CGWindowID, fresh: Bool, done: @escaping (Result<SCWindow, Error>) -> Void) {
  shareableLock.lock()
  let cached = shareable
  shareableLock.unlock()
  if !fresh, let cached, Date().timeIntervalSince(cached.at) < 5, let found = cached.content.windows.first(where: { $0.windowID == id }) {
    return done(.success(found))
  }
  SCShareableContent.getExcludingDesktopWindows(true, onScreenWindowsOnly: false) { content, error in
    guard let content else {
      return done(.failure(Failure(CGPreflightScreenCaptureAccess()
        ? "Couldn't list windows to capture: \(error?.localizedDescription ?? "unknown error")."
        : "Tanomu Window Control needs Screen Recording: System Settings › Privacy & Security › Screen & System Audio Recording.")))
    }
    shareableLock.lock()
    shareable = (content, Date())
    shareableLock.unlock()
    guard let found = content.windows.first(where: { $0.windowID == id }) else {
      return done(fresh ? .failure(Failure("Window \(id) can't be captured (it may be minimized or closed).")) : .failure(Failure("retry")))
    }
    done(.success(found))
  }
}

private func capture(_ id: CGWindowID, maxEdge: Double, quality: Double, done: @escaping (Result<[String: Any], Error>) -> Void) {
  func shoot(_ target: SCWindow) {
    let filter = SCContentFilter(desktopIndependentWindow: target)
    let frame = target.frame
    let scale = Double(filter.pointPixelScale)
    let fit = min(1, maxEdge / max(frame.width * scale, frame.height * scale, 1))
    let config = SCStreamConfiguration()
    config.width = max(1, Int((frame.width * scale * fit).rounded()))
    config.height = max(1, Int((frame.height * scale * fit).rounded()))
    config.showsCursor = false
    config.ignoreShadowsSingleWindow = true
    SCScreenshotManager.captureImage(contentFilter: filter, configuration: config) { image, error in
      guard let image else { return done(.failure(Failure("Capture failed: \(error?.localizedDescription ?? "no image")."))) }
      let rep = NSBitmapImageRep(cgImage: image)
      guard let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: quality]) else {
        return done(.failure(Failure("Couldn't encode the capture.")))
      }
      done(.success([
        "data": jpeg.base64EncodedString(), "imageWidth": image.width, "imageHeight": image.height,
        "width": frame.width, "height": frame.height,
      ]))
    }
  }
  scWindow(id, fresh: false) { result in
    switch result {
    case .success(let target): shoot(target)
    case .failure(let error) where (error as? Failure)?.message == "retry":
      scWindow(id, fresh: true) { retried in
        switch retried {
        case .success(let target): shoot(target)
        case .failure(let error): done(.failure(error))
        }
      }
    case .failure(let error): done(.failure(error))
    }
  }
}

// MARK: - Accessibility elements

private typealias GetWindow = @convention(c) (AXUIElement, UnsafeMutablePointer<CGWindowID>) -> AXError
private let axGetWindow: GetWindow? = dlsym(rtldDefault, "_AXUIElementGetWindow").map { unsafeBitCast($0, to: GetWindow.self) }

private func attribute<T>(_ element: AXUIElement, _ name: String) -> T? {
  var value: CFTypeRef?
  guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
  return value as? T
}

private func frame(of element: AXUIElement) -> CGRect? {
  guard let position: AXValue = attribute(element, kAXPositionAttribute), let size: AXValue = attribute(element, kAXSizeAttribute) else { return nil }
  var point = CGPoint.zero
  var extent = CGSize.zero
  AXValueGetValue(position, .cgPoint, &point)
  AXValueGetValue(size, .cgSize, &extent)
  return CGRect(origin: point, size: extent)
}

/// The AX element of a CG window: by its number where macOS tells, else by frame.
private func axWindow(_ info: WindowInfo) -> AXUIElement? {
  let app = AXUIElementCreateApplication(info.pid)
  // Chromium and Electron apps only build their tree when asked.
  AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  let windows: [AXUIElement] = attribute(app, kAXWindowsAttribute) ?? []
  if let getWindow = axGetWindow {
    for candidate in windows {
      var number: CGWindowID = 0
      if getWindow(candidate, &number) == .success, number == info.id { return candidate }
    }
  }
  return windows.first { frame(of: $0).map { abs($0.minX - info.bounds.minX) < 2 && abs($0.minY - info.bounds.minY) < 2 } ?? false }
}

private let interactiveRoles: Set<String> = [
  "AXButton", "AXCheckBox", "AXRadioButton", "AXPopUpButton", "AXMenuButton", "AXComboBox", "AXTextField",
  "AXTextArea", "AXSecureTextField", "AXSearchField", "AXLink", "AXMenuItem", "AXSlider", "AXIncrementor",
  "AXDisclosureTriangle", "AXTab", "AXRow", "AXCell", "AXSwitch", "AXSegmentedControl",
]

/// Elements of the last read, per window, so an action can name one by its number.
private var readElements: [CGWindowID: [AXUIElement]] = [:]

private func readWindow(_ info: WindowInfo) throws -> [String: Any] {
  try requireAccessibility()
  guard let root = axWindow(info) else { throw Failure("This window shows no accessibility elements. Use x and y from a screenshot instead.") }
  var found: [AXUIElement] = []
  var rows: [[String: Any]] = []
  func visit(_ element: AXUIElement, depth: Int) {
    guard depth < 40, found.count < 400 else { return }
    let role: String = attribute(element, kAXRoleAttribute) ?? ""
    var actions: CFArray?
    AXUIElementCopyActionNames(element, &actions)
    let pressable = ((actions as? [String]) ?? []).contains(kAXPressAction)
    if interactiveRoles.contains(role) || pressable, let box = frame(of: element), box.width > 0, box.height > 0 {
      let title: String = attribute(element, kAXTitleAttribute) ?? ""
      let label: String = attribute(element, kAXDescriptionAttribute) ?? ""
      let value = attribute(element, kAXValueAttribute).map { String(describing: $0 as Any) } ?? ""
      let enabled: Bool = attribute(element, kAXEnabledAttribute) ?? true
      found.append(element)
      rows.append([
        "index": found.count, "role": role, "title": title.isEmpty ? label : title,
        "value": role == "AXSecureTextField" ? "" : String(value.prefix(80)), "enabled": enabled,
        "x": box.minX - info.bounds.minX, "y": box.minY - info.bounds.minY, "width": box.width, "height": box.height,
      ])
    }
    let children: [AXUIElement] = attribute(element, kAXChildrenAttribute) ?? []
    for child in children { visit(child, depth: depth + 1) }
  }
  visit(root, depth: 0)
  readElements[info.id] = found
  return ["elements": rows]
}

private func element(_ info: WindowInfo, _ index: Int) throws -> AXUIElement {
  guard let list = readElements[info.id], index >= 1, index <= list.count else {
    throw Failure("No element \(index): read the window first, then use a number from that list.")
  }
  return list[index - 1]
}

private func press(_ info: WindowInfo, _ index: Int) throws -> [String: Any] {
  try requireAccessibility()
  let target = try element(info, index)
  let result = AXUIElementPerformAction(target, kAXPressAction as CFString)
  guard result == .success else { throw Failure("The element didn't accept a press (AX error \(result.rawValue)). Click it at its x and y instead.") }
  return ["pressed": index]
}

private func setValue(_ info: WindowInfo, _ index: Int, _ text: String) throws -> [String: Any] {
  try requireAccessibility()
  let target = try element(info, index)
  AXUIElementSetAttributeValue(target, kAXFocusedAttribute as CFString, kCFBooleanTrue)
  let result = AXUIElementSetAttributeValue(target, kAXValueAttribute as CFString, text as CFString)
  guard result == .success else { throw Failure("The element's value can't be set (AX error \(result.rawValue)). Click it and type instead.") }
  return ["set": index]
}

// MARK: - Input

private enum Mode: String { case background, foreground }

private typealias SetWindowLocation = @convention(c) (CGEvent, CGPoint) -> Void
private let setWindowLocation: SetWindowLocation? = dlsym(rtldDefault, "CGEventSetWindowLocation").map { unsafeBitCast($0, to: SetWindowLocation.self) }
private let source = CGEventSource(stateID: .privateState)

private func field(_ raw: UInt32) -> CGEventField { CGEventField(rawValue: raw)! }

/// Seconds since the user last pressed a key, clicked or moved the pointer.
private func userIdleSeconds() -> Double {
  CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!)
}

/// Waits for a pause in the user's own input before taking the foreground, so their keystrokes never land in the wrong app.
private func waitForUser() throws {
  let deadline = Date().addingTimeInterval(12)
  while userIdleSeconds() < 1.5 {
    if Date() > deadline { throw Failure("The user is using the Mac right now. Try again in a moment, or use background mode.") }
    usleep(150_000)
  }
}

private func activate(_ info: WindowInfo) {
  let app = AXUIElementCreateApplication(info.pid)
  if let target = axWindow(info) {
    AXUIElementSetAttributeValue(target, kAXMainAttribute as CFString, kCFBooleanTrue)
    AXUIElementPerformAction(target, kAXRaiseAction as CFString)
  }
  AXUIElementSetAttributeValue(app, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
  NSRunningApplication(processIdentifier: info.pid)?.activate()
}

/// Brings the window forward for `body`, then gives the user back their app and pointer.
private func inForeground(_ info: WindowInfo, _ body: () throws -> Void) throws {
  try waitForUser()
  let previous = NSWorkspace.shared.frontmostApplication
  let pointer = CGEvent(source: nil)?.location
  activate(info)
  usleep(300_000)
  defer {
    usleep(150_000)
    if let pointer {
      CGWarpMouseCursorPosition(pointer)
      CGAssociateMouseAndMouseCursorPosition(1)
    }
    if let previous, previous.processIdentifier != info.pid {
      AXUIElementSetAttributeValue(AXUIElementCreateApplication(previous.processIdentifier), kAXFrontmostAttribute as CFString, kCFBooleanTrue)
      previous.activate()
    }
  }
  try body()
}

private func deliver(_ event: CGEvent, _ info: WindowInfo, _ mode: Mode) {
  if mode == .foreground { event.post(tap: .cghidEventTap) } else { event.postToPid(info.pid) }
}

private func mouseEvent(_ type: CGEventType, _ info: WindowInfo, _ local: CGPoint, _ button: CGMouseButton, clicks: Int64, mode: Mode) -> CGEvent? {
  let global = CGPoint(x: info.bounds.minX + local.x, y: info.bounds.minY + local.y)
  guard let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: global, mouseButton: button) else { return nil }
  event.setIntegerValueField(.mouseEventClickState, value: clicks)
  if mode == .background {
    // The window under the pointer, and the one that should handle the event: without them the app hit-tests the real pointer.
    event.setIntegerValueField(field(91), value: Int64(info.id))
    event.setIntegerValueField(field(92), value: Int64(info.id))
    setWindowLocation?(event, local)
  }
  return event
}

private func checkPoint(_ info: WindowInfo, _ x: Double, _ y: Double) throws -> CGPoint {
  guard x >= 0, y >= 0, x <= info.bounds.width, y <= info.bounds.height else {
    throw Failure("(\(Int(x)), \(Int(y))) is outside the window, which is \(Int(info.bounds.width)) × \(Int(info.bounds.height)) points.")
  }
  return CGPoint(x: x, y: y)
}

private func click(_ info: WindowInfo, x: Double, y: Double, right: Bool, count: Int, mode: Mode) throws -> [String: Any] {
  try requireAccessibility()
  let point = try checkPoint(info, x, y)
  let (down, up, button): (CGEventType, CGEventType, CGMouseButton) = right ? (.rightMouseDown, .rightMouseUp, .right) : (.leftMouseDown, .leftMouseUp, .left)
  let act = {
    if mode == .foreground, let move = mouseEvent(.mouseMoved, info, point, button, clicks: 0, mode: mode) {
      deliver(move, info, mode)
      usleep(40_000)
    }
    for n in 1...max(1, min(3, count)) {
      if let event = mouseEvent(down, info, point, button, clicks: Int64(n), mode: mode) { deliver(event, info, mode) }
      usleep(35_000)
      if let event = mouseEvent(up, info, point, button, clicks: Int64(n), mode: mode) { deliver(event, info, mode) }
      usleep(60_000)
    }
  }
  if mode == .foreground { try inForeground(info, act) } else { act() }
  return ["mode": mode.rawValue]
}

private func drag(_ info: WindowInfo, from: (Double, Double), to: (Double, Double), mode: Mode) throws -> [String: Any] {
  try requireAccessibility()
  let start = try checkPoint(info, from.0, from.1)
  let end = try checkPoint(info, to.0, to.1)
  let act = {
    if let event = mouseEvent(.leftMouseDown, info, start, .left, clicks: 1, mode: mode) { deliver(event, info, mode) }
    let steps = 12
    for step in 1...steps {
      let t = Double(step) / Double(steps)
      let point = CGPoint(x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t)
      if let event = mouseEvent(.leftMouseDragged, info, point, .left, clicks: 1, mode: mode) { deliver(event, info, mode) }
      usleep(16_000)
    }
    if let event = mouseEvent(.leftMouseUp, info, end, .left, clicks: 1, mode: mode) { deliver(event, info, mode) }
  }
  if mode == .foreground { try inForeground(info, act) } else { act() }
  return ["mode": mode.rawValue]
}

private func scroll(_ info: WindowInfo, x: Double, y: Double, dx: Int32, dy: Int32, mode: Mode) throws -> [String: Any] {
  try requireAccessibility()
  let point = try checkPoint(info, x, y)
  let act = {
    if let move = mouseEvent(.mouseMoved, info, point, .left, clicks: 0, mode: mode) { deliver(move, info, mode) }
    // Pixel deltas, in a few steps so apps that smooth scrolling see a gesture, not a jump.
    let steps: Int32 = 4
    for _ in 0..<steps {
      guard let event = CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 2, wheel1: -dy / steps, wheel2: -dx / steps, wheel3: 0) else { continue }
      event.location = CGPoint(x: info.bounds.minX + point.x, y: info.bounds.minY + point.y)
      if mode == .background {
        event.setIntegerValueField(field(91), value: Int64(info.id))
        event.setIntegerValueField(field(92), value: Int64(info.id))
      }
      deliver(event, info, mode)
      usleep(16_000)
    }
  }
  if mode == .foreground { try inForeground(info, act) } else { act() }
  return ["mode": mode.rawValue]
}

// Keys

private let modifierKeys: [(CGEventFlags, CGKeyCode)] = [
  (.maskCommand, CGKeyCode(kVK_Command)), (.maskShift, CGKeyCode(kVK_Shift)),
  (.maskAlternate, CGKeyCode(kVK_Option)), (.maskControl, CGKeyCode(kVK_Control)),
]

/// Characters → the key (and shift/option) that types them on the current keyboard layout.
private var keyMap: [Character: (CGKeyCode, CGEventFlags)] = [:]

private func buildKeyMap() {
  var map: [Character: (CGKeyCode, CGEventFlags)] = ["\n": (CGKeyCode(kVK_Return), []), "\r": (CGKeyCode(kVK_Return), []), "\t": (CGKeyCode(kVK_Tab), [])]
  let sources = [TISCopyCurrentKeyboardLayoutInputSource(), TISCopyCurrentASCIICapableKeyboardLayoutInputSource()].compactMap { $0?.takeRetainedValue() }
  guard let layoutData = sources.lazy.compactMap({ TISGetInputSourceProperty($0, kTISPropertyUnicodeKeyLayoutData) }).first else {
    keyMap = map
    return
  }
  let data = Unmanaged<CFData>.fromOpaque(layoutData).takeUnretainedValue() as Data
  let states: [(UInt32, CGEventFlags)] = [(0, []), (UInt32(shiftKey >> 8) & 0xff, .maskShift), (UInt32(optionKey >> 8) & 0xff, .maskAlternate), (UInt32((shiftKey | optionKey) >> 8) & 0xff, [.maskShift, .maskAlternate])]
  data.withUnsafeBytes { raw in
    guard let layout = raw.baseAddress?.assumingMemoryBound(to: UCKeyboardLayout.self) else { return }
    for (state, flags) in states {
      for code in 0..<128 {
        var dead: UInt32 = 0
        var length = 0
        var chars = [UniChar](repeating: 0, count: 4)
        let status = UCKeyTranslate(layout, UInt16(code), UInt16(kUCKeyActionDown), state, UInt32(LMGetKbdType()), OptionBits(kUCKeyTranslateNoDeadKeysBit), &dead, 4, &length, &chars)
        guard status == noErr, length == 1, let scalar = Unicode.Scalar(chars[0]), scalar.value >= 32 else { continue }
        let character = Character(scalar)
        if map[character] == nil { map[character] = (CGKeyCode(code), flags) }
      }
    }
  }
  keyMap = map
}

private func keyEvent(_ code: CGKeyCode, down: Bool, flags: CGEventFlags, text: String? = nil) -> CGEvent? {
  guard let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down) else { return nil }
  event.flags = flags
  if let text {
    let units = Array(text.utf16)
    event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
  }
  return event
}

/// Presses a key with modifiers the way a keyboard does: each modifier goes down first (apps like Screen Sharing watch those), then the key.
private func pressKey(_ code: CGKeyCode, flags: CGEventFlags, info: WindowInfo, mode: Mode, text: String? = nil) {
  var held: CGEventFlags = []
  for (flag, key) in modifierKeys where flags.contains(flag) {
    held.insert(flag)
    if let event = keyEvent(key, down: true, flags: held) {
      event.type = .flagsChanged
      deliver(event, info, mode)
    }
  }
  if let event = keyEvent(code, down: true, flags: flags, text: text) { deliver(event, info, mode) }
  usleep(8_000)
  if let event = keyEvent(code, down: false, flags: flags, text: text) { deliver(event, info, mode) }
  for (flag, key) in modifierKeys.reversed() where flags.contains(flag) {
    held.remove(flag)
    if let event = keyEvent(key, down: false, flags: held) {
      event.type = .flagsChanged
      deliver(event, info, mode)
    }
  }
}

private func requireTyping() throws {
  try requireAccessibility()
  if IsSecureEventInputEnabled() { throw Failure("A password field has secure input on, so macOS blocks typed keys. Ask the user to type it.") }
}

private func key(_ info: WindowInfo, code: Int, flags: UInt64, mode: Mode) throws -> [String: Any] {
  try requireTyping()
  let act = { pressKey(CGKeyCode(code), flags: CGEventFlags(rawValue: flags), info: info, mode: mode) }
  if mode == .foreground { try inForeground(info, act) } else { act() }
  return ["mode": mode.rawValue]
}

private func type(_ info: WindowInfo, text: String, mode: Mode) throws -> [String: Any] {
  try requireTyping()
  // The layout lookup (TIS) must run on the main thread.
  if keyMap.isEmpty { DispatchQueue.main.sync { buildKeyMap() } }
  var unmapped = 0
  let act = {
    for character in text {
      if let (code, flags) = keyMap[character] {
        pressKey(code, flags: flags, info: info, mode: mode, text: String(character))
      } else {
        unmapped += 1
        pressKey(CGKeyCode(kVK_Space), flags: [], info: info, mode: mode, text: String(character))
      }
      usleep(12_000)
    }
  }
  if mode == .foreground { try inForeground(info, act) } else { act() }
  return ["mode": mode.rawValue, "unmapped": unmapped]
}

/// Puts text on the clipboard and presses ⌘V (Screen Sharing sends the clipboard to the other Mac), then restores the user's clipboard.
private func paste(_ info: WindowInfo, text: String, mode: Mode) throws -> [String: Any] {
  try requireTyping()
  let board = NSPasteboard.general
  let saved: [[NSPasteboard.PasteboardType: Data]] = (board.pasteboardItems ?? []).map { item in
    Dictionary(uniqueKeysWithValues: item.types.compactMap { kind in item.data(forType: kind).map { (kind, $0) } })
  }
  board.clearContents()
  board.setString(text, forType: .string)
  let ours = board.changeCount
  let act = {
    // Give a remote-screen app time to send the new clipboard across.
    usleep(mode == .foreground ? 500_000 : 250_000)
    pressKey(CGKeyCode(kVK_ANSI_V), flags: .maskCommand, info: info, mode: mode)
  }
  defer {
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
      guard board.changeCount == ours else { return }
      board.clearContents()
      let items = saved.map { entries -> NSPasteboardItem in
        let item = NSPasteboardItem()
        for (kind, data) in entries { item.setData(data, forType: kind) }
        return item
      }
      if !items.isEmpty { board.writeObjects(items) }
    }
  }
  if mode == .foreground { try inForeground(info, act) } else { act() }
  return ["mode": mode.rawValue]
}

private func focus(_ info: WindowInfo) throws -> [String: Any] {
  try requireAccessibility()
  activate(info)
  return [:]
}

// MARK: - Requests

private let inputQueue = DispatchQueue(label: "scop.window.input")

private func number(_ request: [String: Any], _ key: String) -> Double? {
  (request[key] as? NSNumber)?.doubleValue
}

private func handle(_ request: [String: Any]) {
  let id = request["id"] ?? NSNull()
  let command = request["cmd"] as? String ?? ""
  let mode = Mode(rawValue: request["mode"] as? String ?? "") ?? .background
  let target = { () throws -> WindowInfo in
    guard let raw = number(request, "window") else { throw Failure("Missing window.") }
    return try window(CGWindowID(raw))
  }
  let x = number(request, "x") ?? 0
  let y = number(request, "y") ?? 0

  switch command {
  case "status":
    reply(id, .success(access()))
  case "request":
    DispatchQueue.main.async { reply(id, .success(requestAccess())) }
  case "windows":
    reply(id, .success(["windows": listWindows().map(\.json)]))
  case "window":
    reply(id, Result { try target().json })
  case "capture":
    guard let raw = number(request, "window") else { return reply(id, .failure(Failure("Missing window."))) }
    capture(CGWindowID(raw), maxEdge: number(request, "maxEdge") ?? 1600, quality: number(request, "quality") ?? 0.7) { reply(id, $0) }
  default:
    // Input runs one request at a time, off the main thread, so captures keep flowing while it sleeps between events.
    inputQueue.async {
      reply(id, Result {
        switch command {
        case "read": return try readWindow(try target())
        case "press": return try press(try target(), Int(number(request, "index") ?? 0))
        case "setValue": return try setValue(try target(), Int(number(request, "index") ?? 0), request["text"] as? String ?? "")
        case "click": return try click(try target(), x: x, y: y, right: request["button"] as? String == "right", count: Int(number(request, "count") ?? 1), mode: mode)
        case "drag": return try drag(try target(), from: (x, y), to: (number(request, "toX") ?? x, number(request, "toY") ?? y), mode: mode)
        case "scroll": return try scroll(try target(), x: x, y: y, dx: Int32(number(request, "dx") ?? 0), dy: Int32(number(request, "dy") ?? 0), mode: mode)
        case "key": return try key(try target(), code: Int(number(request, "keyCode") ?? -1), flags: UInt64(number(request, "flags") ?? 0), mode: mode)
        case "type": return try type(try target(), text: request["text"] as? String ?? "", mode: mode)
        case "paste": return try paste(try target(), text: request["text"] as? String ?? "", mode: mode)
        case "focus": return try focus(try target())
        default: throw Failure("Unknown command \(command).")
        }
      })
    }
  }
}

// MARK: - Main

runDisclaimed()
setvbuf(stdout, nil, _IOLBF, 0)
DispatchQueue.main.async { buildKeyMap() }

Thread.detachNewThread {
  while let line = readLine(strippingNewline: true) {
    guard let data = line.data(using: .utf8), let request = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
    handle(request)
  }
  // Scop closed the pipe: it quit or no longer needs us.
  exit(0)
}

send(["ready": true, "access": access()])
dispatchMain()
