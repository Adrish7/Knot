// Makes the phone's icons from the Mac one. iOS rounds the corners itself and shows anything
// transparent as black, so the tile is enlarged to the edges and its corners are filled in.
import AppKit

let root = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : ".")
let source = NSBitmapImageRep(data: try! Data(contentsOf: root.appendingPathComponent("public/icon.png")))!
let size = source.pixelsWide
let middle = size / 2
let left = (0..<middle).first { source.colorAt(x: $0, y: middle)!.alphaComponent > 0.95 }! + 6 // past the tile's rim
let top = (0..<middle).first { source.colorAt(x: middle, y: $0)!.alphaComponent > 0.95 }! + 6
let right = (middle..<size).last { source.colorAt(x: $0, y: middle)!.alphaComponent > 0.95 }! - 6
let bottom = (middle..<size).last { source.colorAt(x: middle, y: $0)!.alphaComponent > 0.95 }! - 6
let ground = source.colorAt(x: left + 14, y: middle)!.usingColorSpace(.sRGB)!

for side in [180, 512] {
  let context = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
  context.interpolationQuality = .high
  context.setFillColor(ground.cgColor)
  context.fill(CGRect(x: 0, y: 0, width: side, height: side))
  let scale = CGFloat(side) / CGFloat(min(right - left, bottom - top))
  context.draw(source.cgImage!, in: CGRect(x: -CGFloat(left) * scale, y: -CGFloat(size - bottom) * scale, width: CGFloat(size) * scale, height: CGFloat(size) * scale))
  let png = NSBitmapImageRep(cgImage: context.makeImage()!).representation(using: .png, properties: [:])!
  try! png.write(to: root.appendingPathComponent("phone/public/icon-\(side).png"))
}
