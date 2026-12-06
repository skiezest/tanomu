// Finds the code point of SF Symbols in SF Pro, for the Aqua scene's icons (aqua.js's SF table).
//
// SF Pro from developer.apple.com/fonts (in /Library/Fonts) carries the SF Symbols as private-use glyphs, so a page
// can set them as text, at the text's weight, drawn as vectors. The font doesn't name them, so this draws each named
// symbol with AppKit and finds the glyph that matches it, comparing the two shapes on a 32px grid.
//
//   swiftc -O video/peek/sf-codepoints.swift -o /tmp/sf-codepoints && /tmp/sf-codepoints tray star paperplane
//
// prints each name, its code point and how far the best match was (a few tens is a match; check anything high by
// eye). Code points are stable across SF Pro releases.
import AppKit
import CoreText

let N = 32

/// Draws into an alpha bitmap, crops to the ink, samples it onto an N×N grid (aspect kept), plus the aspect itself.
func shape(_ draw: (CGContext) -> Void, _ w: Int, _ h: Int) -> [Float]? {
  guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
  draw(ctx)
  let raw = ctx.data!.bindMemory(to: UInt8.self, capacity: w * h * 4)
  let alpha = (0..<(w * h)).map { raw[$0 * 4 + 3] }
  var x0 = w, y0 = h, x1 = -1, y1 = -1
  for y in 0..<h { for x in 0..<w where alpha[y * w + x] > 60 { x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y) } }
  if x1 < 0 { return nil }
  let bw = x1 - x0 + 1, bh = y1 - y0 + 1, s = max(bw, bh)
  var out = [Float](repeating: 0, count: N * N + 1)
  for j in 0..<N {
    for i in 0..<N {
      let sx = x0 + (bw - s) / 2 + (i * s + s / 2) / N, sy = y0 + (bh - s) / 2 + (j * s + s / 2) / N
      if sx >= 0 && sx < w && sy >= 0 && sy < h { out[j * N + i] = Float(alpha[sy * w + sx]) / 255 }
    }
  }
  out[N * N] = Float(bw) / Float(bh) * 4
  return out
}

let size: CGFloat = 60
let config = NSImage.SymbolConfiguration(pointSize: size, weight: .regular, scale: .medium)
var wanted = [(String, [Float])]()
for name in CommandLine.arguments.dropFirst() {
  guard let img = NSImage(systemSymbolName: name, accessibilityDescription: nil)?.withSymbolConfiguration(config) else {
    print(name, "is not an SF Symbol on this Mac")
    continue
  }
  let drawn = shape({ ctx in
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
    img.draw(in: CGRect(x: 4, y: 4, width: img.size.width, height: img.size.height))
    NSGraphicsContext.restoreGraphicsState()
  }, Int(img.size.width) + 8, Int(img.size.height) + 8)
  if let drawn { wanted.append((name, drawn)) }
}

let file = URL(fileURLWithPath: "/Library/Fonts/SF-Pro.ttf") as CFURL
guard let descriptors = CTFontManagerCreateFontDescriptorsFromURL(file) as? [CTFontDescriptor], let first = descriptors.first else {
  fatalError("SF Pro is not installed (developer.apple.com/fonts)")
}
let tag = { (s: String) -> Int in s.unicodeScalars.reduce(0) { ($0 << 8) | Int($1.value) } }
let regular = CTFontDescriptorCreateCopyWithAttributes(first, [kCTFontVariationAttribute: [tag("wght"): 400, tag("wdth"): 100, tag("opsz"): 17]] as CFDictionary)
let font = CTFontCreateWithFontDescriptor(regular, size, nil)

var best = [String: (Float, UInt32)]()
for cp in UInt32(0x100000)...UInt32(0x10FFFD) {
  var units = Array(String(UnicodeScalar(cp)!).utf16)
  var glyphs = [CGGlyph](repeating: 0, count: units.count)
  guard CTFontGetGlyphsForCharacters(font, &units, &glyphs, units.count), glyphs[0] != 0 else { continue }
  var glyph = glyphs[0]
  let box = CTFontGetBoundingRectsForGlyphs(font, .default, &glyph, nil, 1)
  guard box.width > 1, box.height > 1, let drawn = shape({ ctx in
    ctx.setFillColor(red: 0, green: 0, blue: 0, alpha: 1)
    var at = CGPoint(x: -box.minX + 6, y: -box.minY + 6)
    CTFontDrawGlyphs(font, &glyph, &at, 1, ctx)
  }, Int(box.width) + 12, Int(box.height) + 12) else { continue }
  for (name, target) in wanted {
    var d: Float = 0
    for k in 0..<target.count { let e = target[k] - drawn[k]; d += e * e }
    if d < (best[name]?.0 ?? .infinity) { best[name] = (d, cp) }
  }
}
for (name, _) in wanted {
  if let (d, cp) = best[name] { print(name, String(format: "0x%x", cp), String(format: "%.1f", d)) }
}
