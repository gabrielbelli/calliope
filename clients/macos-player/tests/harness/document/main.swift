// Drives player/document.swift from a test: what a selection becomes, with no window and no sound.
// Usage: harness <file> [--png out.png]  — the file is a queue file (.json, .md, .txt).
// Prints {"drawn", "blocks": [...], "chunks": [{"text", "words", "at", "pause"}]}; --png draws the
// page as the reader lays it out, in an image and not on a screen.
import AppKit

let arguments = CommandLine.arguments
guard arguments.count > 1, let selected = Selected(contentsOf: arguments[1]) else { exit(2) }
let blocks = selected.blocks()
let passage = Passage(blocks: blocks)
let drawn = passage.drawn.string as NSString
let chunks = passage.chunks(language: english)
let report: [String: Any] = [
    "drawn": passage.drawn.string,
    "blocks": blocks.map { block -> [String: Any] in
        ["kind": "\(block.kind)", "text": block.text, "quoted": block.quoted,
         "bold": block.runs.filter { $0.style.contains(.bold) }.map(\.text),
         "italic": block.runs.filter { $0.style.contains(.italic) }.map(\.text)]
    },
    "chunks": chunks.map { chunk -> [String: Any] in
        ["text": chunk.text, "words": chunk.words, "pause": chunk.pause,
         "at": chunk.wordRanges.map { drawn.substring(with: $0) }]
    },
]
print(String(data: try! JSONSerialization.data(withJSONObject: report, options: [.sortedKeys]), encoding: .utf8)!)

if arguments.count > 3, arguments[2] == "--png" {
    let view = NSTextView(usingTextLayoutManager: false)
    view.frame = NSRect(x: 0, y: 0, width: 560, height: 10)
    view.textContainerInset = NSSize(width: 26, height: 20)
    view.textContainer?.lineFragmentPadding = 0
    view.backgroundColor = .white
    view.appearance = NSAppearance(named: .aqua)
    view.isVerticallyResizable = true
    let text = NSMutableAttributedString(attributedString: passage.drawn)
    text.addAttribute(.foregroundColor, value: NSColor.black, range: NSRange(location: 0, length: text.length))
    view.textStorage?.setAttributedString(text)
    view.layoutManager?.ensureLayout(for: view.textContainer!)
    view.sizeToFit()
    let image = view.bitmapImageRepForCachingDisplay(in: view.bounds)!
    view.cacheDisplay(in: view.bounds, to: image)
    try! image.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: arguments[3]))
}
