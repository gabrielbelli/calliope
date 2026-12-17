// What was selected, as a document: headings, paragraphs, lists, quotes, tables and code.
//
// THE READER USED TO SHOW ONE FLAT STRING, because a string was all that reached it. Every
// application that shows formatted text also puts formatted text on the pasteboard, so the
// structure was there and was thrown away one step too early. Here it is read back -- from HTML,
// from RTF, from Markdown, or from the shape of plain text -- into one list of blocks, and that
// list makes both halves of what the player does: what is drawn and what is said.
//
// DRAWN AND SAID ARE NOT THE SAME WORDS, which is why a block knows both. A code block, a bullet
// and a URL are worth seeing and are noise read aloud; a heading needs a full stop to be said as
// a sentence and looks wrong wearing one.
//
// NO PARSER OF OUR OWN where the system has one: Foundation reads Markdown (AttributedString) and
// repairs HTML (XMLDocument's tidy). NSAttributedString(html:) is deliberately not used -- it is
// WebKit, it fetches the images the markup names, and reading a selection aloud must not tell a
// web server that somebody did.
import AppKit
import NaturalLanguage

// MARK: - The model

struct TextStyle: OptionSet {
    let rawValue: Int
    static let bold = TextStyle(rawValue: 1)
    static let italic = TextStyle(rawValue: 2)
    static let code = TextStyle(rawValue: 4)
    static let strike = TextStyle(rawValue: 8)
}

struct TextRun {
    var text: String
    var style: TextStyle = []
}

struct Block {
    enum Kind: Equatable {
        case paragraph
        case heading(Int)
        /// `marker` is what is drawn in the margin, nil for an item's second paragraph.
        case item(depth: Int, marker: String?)
        case code
        case cell(table: Int, row: Int, column: Int, columns: Int, header: Bool)
    }

    var kind: Kind
    var quoted = false
    var runs: [TextRun]
    /// False for a line that sat directly under the previous one, with no blank line between.
    var spaced = true

    var text: String { runs.map(\.text).joined() }
    var isBlank: Bool { text.allSatisfy(\.isWhitespace) }
}

/// A selection as it reached the player, in every form the application offered it.
struct Selected {
    var text = ""
    var html: String?
    var rtf: Data?
    /// Said to be Markdown by whoever sent it, so it is not a guess.
    var markdown = false
    /// Said not to be anything but text.
    var plain = false

    /// The queue file: JSON from the daemon and the command line, or bare text by extension.
    init?(contentsOf path: String) {
        guard let data = FileManager.default.contents(atPath: path) else { return nil }
        let kind = (path as NSString).pathExtension.lowercased()
        if kind == "json" {
            guard let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
            text = body["text"] as? String ?? ""
            html = body["html"] as? String
            rtf = (body["rtf"] as? String).flatMap { Data(base64Encoded: $0) }
            markdown = body["markdown"] as? Bool ?? false
            plain = body["plain"] as? Bool ?? false
        } else {
            guard let plain = String(data: data, encoding: .utf8) else { return nil }
            text = plain
            markdown = ["md", "markdown"].contains(kind)
        }
    }

    /// The richest reading of the selection that still has something to say.
    ///
    /// HTML ONLY WHEN IT HAS STRUCTURE. A code editor copies coloured <span>s: following those
    /// would show Markdown source as source, when the plain text beside it says what it means.
    /// And a selection that is nothing but code is read as text, because somebody who selects
    /// code and presses Speak has asked for the code.
    func blocks() -> [Block] {
        if plain { return plainBlocks(text) }
        var readings: [() -> [Block]] = []
        if markdown {
            readings.append { markdownBlocks(text, declared: true) }
        } else {
            if let html, hasStructure(html) {
                let blocks = htmlBlocks(html)
                if !blocks.isEmpty, blocks.allSatisfy({ $0.kind == .code }) { return plainBlocks(text) }
                readings.append { blocks }
            }
            if let rtf { readings.append { rtfBlocks(rtf) } }
            if looksLikeMarkdown(text) { readings.append { markdownBlocks(text, declared: false) } }
        }
        for reading in readings {
            let blocks = reading()
            if blocks.contains(where: { $0.kind != .code && !$0.isBlank }) { return blocks }
        }
        return plainBlocks(text)
    }
}

// MARK: - Plain text

private func matches(_ pattern: String, _ text: String) -> Int {
    guard let regex = try? NSRegularExpression(pattern: pattern, options: [.anchorsMatchLines]) else { return 0 }
    return regex.numberOfMatches(in: text, range: NSRange(text.startIndex..., in: text))
}

private func groups(_ pattern: String, _ text: String) -> [String]? {
    guard let regex = try? NSRegularExpression(pattern: pattern),
          let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) else { return nil }
    return (0..<match.numberOfRanges).map { Range(match.range(at: $0), in: text).map { String(text[$0]) } ?? "" }
}

/// Whether unlabelled text is Markdown source. ONE STRONG SIGN OR TWO WEAK ONES: a dash at the
/// start of a line is also how people write dialogue and shell prints options, so a single one
/// decides nothing.
///
/// SOURCE CODE IS FULL OF THOSE SIGNS: "# Load the settings" is a comment, "handlers[name](event)"
/// a call and "[[ -f x ]]" a test. So a "#" line is a heading only with a blank line under it or
/// more than one "#", and text that reads like code is not Markdown unless it fences its code.
func looksLikeMarkdown(_ text: String) -> Bool {
    if matches(#"^ {0,3}(```|~~~)"#, text) > 0 { return true }
    let code = matches(#"[;{}]\s*$|^\s*(def|class|import|from|const|let|var|function|func|return|public|private|static|if|elif|else|for|while|fi|done|export|echo|#include|#!)\b.*[=(:\[]|^\s*(import|from) [\w.]+( import .+)?$|^\s*[a-z][\w.-]*:(\s|$)"#, text)
    if code >= 2, code * 4 >= matches(#"^.*\S"#, text) { return false }
    let strong = [#"^ {0,3}#{2,6} +\S"#, #"^ {0,3}# +\S.*(\n[ \t]*(\n|\z)|\z)"#, #"(?<![\w\])])\[[^\]\n]+\]\([^)\s]+\)"#,
                  #"\*\*[^\s*][^*\n]*\*\*"#, #"^ {0,3}\|?[ ]*:?-{3,}:?[ ]*\|"#, #"\[\[[^\]\s][^\]\n]*\]\]"#]
    if strong.contains(where: { matches($0, text) > 0 }) { return true }
    // A typed "•" is not Markdown's bullet: that text was copied as it looked.
    if matches(#"^\s*[•◦▪‣●○] "#, text) > 0 { return false }
    let weak = [#"^\s*[-*+] +\S"#, #"^\s*\d{1,3}[.)] +\S"#, #"^ {0,3}> ?\S"#, #"(?<!`)`[^`\n]+`(?!`)"#]
    return weak.reduce(0) { $0 + matches($1, text) } >= 2
}

/// Line for line as it was selected; a line that starts with a bullet or a number hangs like one.
func plainBlocks(_ text: String) -> [Block] {
    var blocks: [Block] = []
    var blank = true
    for line in text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: .newlines) {
        if line.allSatisfy(\.isWhitespace) { blank = true; continue }
        var block = Block(kind: .paragraph, runs: [TextRun(text: line)], spaced: blank)
        if let item = groups(#"^([ \t]*)([•◦▪‣●○*+–-]|\d{1,3}[.)])[ \t]+(\S.*)$"#, line) {
            let indent = item[1].reduce(0) { $0 + ($1 == "\t" ? 4 : 1) }
            let marker = item[2].first!.isNumber ? item[2] : "•"
            block.kind = .item(depth: min(indent / 2, 5), marker: marker)
            block.runs = [TextRun(text: item[3])]
        }
        blocks.append(block)
        blank = false
    }
    return blocks
}

// MARK: - Markdown

/// What CommonMark does not know and a note is full of: front matter, comments, [[links]],
/// ==highlights==, footnote marks and callouts. Code is left alone.
private func withoutExtensions(_ source: String) -> String {
    var text = source.replacingOccurrences(of: "\r\n", with: "\n")
    func replace(_ pattern: String, _ template: String, in value: String) -> String {
        value.replacingOccurrences(of: pattern, with: template, options: .regularExpression)
    }
    text = replace(#"\A\x{FEFF}?---\n(?=[\w .-]+:|#)(?s:.*?)\n(---|\.\.\.)[ \t]*(\n|\z)"#, "", in: text)
    // Odd pieces are code: fenced blocks and spans, kept exactly as they are.
    guard let code = try? NSRegularExpression(
        pattern: #"^ {0,3}(`{3,}|~{3,})[^\n]*\n(?s:.*?)(?:^ {0,3}\1[`~]*[ \t]*$|\z)|(`+)(?!`)[^\n]*?(?<!`)\2(?!`)"#,
        options: [.anchorsMatchLines]) else { return text }
    var out = ""
    var cursor = text.startIndex
    func prose(_ piece: String) -> String {
        var piece = replace(#"(?s)<!--.*?-->"#, "", in: piece)
        piece = replace(#"(?s)%%.*?%%"#, "", in: piece)
        piece = replace(#"!\[\[[^\]\n]*\]\]"#, "", in: piece)
        piece = replace(#"\[\[[^\]\n|]*\|([^\]\n]+)\]\]"#, "$1", in: piece)
        piece = replace(#"\[\[#?([^\]\n]+)\]\]"#, "$1", in: piece)
        piece = replace(#"==(?=\S)([^=\n]+?)(?<=\S)=="#, "$1", in: piece)
        piece = replace(#"(?m)^ {0,3}\[\^[^\]\n]+\]:[ \t]*"#, "", in: piece)
        piece = replace(#"\[\^[^\]\n]+\]"#, "", in: piece)
        // A callout's title line ends where the line does, not where the paragraph does.
        piece = replace(#"(?m)^((?:[ \t]*>)+[ \t]*)\[![\w-]+\][+-]?[ \t]*\n"#, "", in: piece)
        piece = replace(#"(?m)^((?:[ \t]*>)+[ \t]*)\[![\w-]+\][+-]?[ \t]+(.+)$"#, "$1**$2**  ", in: piece)
        return piece
    }
    for match in code.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
        guard let range = Range(match.range, in: text) else { continue }
        out += prose(String(text[cursor..<range.lowerBound])) + text[range]
        cursor = range.upperBound
    }
    return out + prose(String(text[cursor...]))
}

/// `declared` is whether somebody said this is Markdown. A guess keeps the short lines it was
/// given: CommonMark joins every single line break, and a selection's lines are often meant.
func markdownBlocks(_ source: String, declared: Bool) -> [Block] {
    let options = AttributedString.MarkdownParsingOptions(
        allowsExtendedAttributes: false, interpretedSyntax: .full, failurePolicy: .returnPartiallyParsedIfPossible)
    guard let parsed = try? AttributedString(markdown: withoutExtensions(source), options: options) else { return [] }
    var blocks: [Block] = []
    var current: Int?            // identity of the innermost block being filled
    var items = Set<Int>()       // list items whose marker has been drawn
    var lineLength = 0

    for run in parsed.runs {
        let inline = run.inlinePresentationIntent ?? []
        if run.imageURL != nil { continue }
        if inline.contains(.blockHTML) {
            // Whole elements, or only the tag that opens one around more Markdown.
            blocks += htmlBlocks(String(parsed[run.range].characters))
            current = nil
            continue
        }
        guard let intent = run.presentationIntent, let innermost = intent.components.first else { continue }
        if innermost.identity != current {
            current = innermost.identity
            lineLength = 0
            blocks.append(markdownBlock(intent, &items))
        }
        var text = String(parsed[run.range].characters)
        if inline.contains(.inlineHTML) {
            // "<project>" in a sentence is a word somebody wrote; "<b>" is not.
            guard let name = groups(#"^</?([A-Za-z][\w-]*)"#, text)?[1].lowercased() else { continue }
            if name == "br" { text = "\n" } else if knownTags.contains(name) { continue }
        }
        if inline.contains(.softBreak) {
            text = declared || lineLength >= 60 ? " " : "\n"
            lineLength = 0
        } else if inline.contains(.lineBreak) {
            text = "\n"
            lineLength = 0
        } else {
            lineLength += text.count
        }
        var style: TextStyle = []
        if inline.contains(.stronglyEmphasized) { style.insert(.bold) }
        if inline.contains(.emphasized) { style.insert(.italic) }
        if inline.contains(.code) { style.insert(.code) }
        if inline.contains(.strikethrough) { style.insert(.strike) }
        blocks[blocks.count - 1].runs.append(TextRun(text: text, style: style))
    }
    return tidied(blocks.map(withCheckbox))
}

private let knownTags: Set<String> = ["a", "abbr", "b", "big", "center", "cite", "code", "del", "dfn", "div", "em",
    "font", "i", "img", "ins", "kbd", "li", "mark", "ol", "p", "q", "rp", "rt", "ruby", "s", "samp", "small",
    "span", "strike", "strong", "sub", "sup", "table", "tbody", "td", "th", "thead", "tr", "tt", "u", "ul", "var",
    "wbr", "details", "summary", "video", "audio", "source", "iframe", "input", "button", "svg", "path", "hr",
    "h1", "h2", "h3", "h4", "h5", "h6", "pre", "blockquote", "section", "article", "figure", "figcaption"]

private func markdownBlock(_ intent: PresentationIntent, _ items: inout Set<Int>) -> Block {
    var block = Block(kind: .paragraph, runs: [])
    var depth = 0
    var marker: String?
    var inItem = false
    var column = 0, row = 0, columns = 1, table: Int?
    var ordinal: (Int, Int)?     // the innermost item's number and identity
    for component in intent.components {   // innermost first
        switch component.kind {
        case .header(let level): block.kind = .heading(level)
        case .codeBlock: block.kind = .code
        case .blockQuote: block.quoted = true
        case .listItem(let number):
            if ordinal == nil { ordinal = (number, component.identity) }
            inItem = true
        case .orderedList, .unorderedList:
            if depth == 0, let ordinal, items.insert(ordinal.1).inserted {
                if case .orderedList = component.kind { marker = "\(ordinal.0)." } else { marker = "•" }
            }
            depth += 1
        case .tableCell(let index): column = index
        case .tableRow(let index): row = index
        case .tableHeaderRow: row = 0
        case .table(let list): (columns, table) = (list.count, component.identity)
        default: break
        }
    }
    if let table {
        block.kind = .cell(table: table, row: row, column: column, columns: columns, header: row == 0)
    } else if inItem, block.kind == .paragraph {
        block.kind = .item(depth: depth - 1, marker: marker)
    }
    return block
}

/// "[x] Buy milk" as a task: the box goes in the margin, where the bullet was.
private func withCheckbox(_ block: Block) -> Block {
    guard case .item(let depth, .some) = block.kind, let first = block.runs.first,
          let box = groups(#"^\[([ xX])\][ \t]+"#, first.text) else { return block }
    var block = block
    block.kind = .item(depth: depth, marker: box[1] == " " ? "☐" : "☑")
    block.runs[0].text = String(first.text.dropFirst(box[0].count))
    return block
}

/// Blocks with the empty ones gone and the whitespace at their edges with them.
private func tidied(_ blocks: [Block]) -> [Block] {
    blocks.compactMap { block in
        var block = block
        if block.kind == .code {
            while let last = block.runs.last, last.text.hasSuffix("\n") {
                block.runs[block.runs.count - 1].text.removeLast()
            }
        } else {
            while let first = block.runs.first {
                let cut = String(first.text.drop(while: \.isWhitespace))
                if cut.isEmpty { block.runs.removeFirst() } else { block.runs[0].text = cut; break }
            }
            while var last = block.runs.last?.text {
                while last.last?.isWhitespace == true { last.removeLast() }
                if last.isEmpty { block.runs.removeLast() } else { block.runs[block.runs.count - 1].text = last; break }
            }
        }
        if case .cell = block.kind { return block }   // an empty cell still holds its column
        return block.isBlank ? nil : block
    }
}

// MARK: - HTML

func hasStructure(_ html: String) -> Bool {
    html.range(of: #"<(p|h[1-6]|li|ul|ol|table|blockquote|pre|dt|dd|strong|em|b|i)[\s>]"#,
               options: [.regularExpression, .caseInsensitive]) != nil
}

/// THE SYSTEM'S TIDY IS OLDER THAN HTML5 and drops the tags it does not know, keeping their text:
/// articles ran together, and the labels inside a drawing were read. So those go first.
private func withoutHTML5(_ html: String) -> String {
    html.replacingOccurrences(of: #"(?is)<(svg|math|video|audio|template|rt|rp)\b[^>]*>.*?</\1\s*>"#, with: "",
                              options: .regularExpression)
        .replacingOccurrences(of: #"(?i)<(/?)(article|section|header|footer|main|nav|aside|figure|figcaption|details|summary|dialog|hgroup|search)(?=[\s>])"#,
                              with: "<$1div", options: .regularExpression)
}

func htmlBlocks(_ html: String) -> [Block] {
    guard let document = try? XMLDocument(xmlString: withoutHTML5(html), options: [.documentTidyHTML]),
          let body = document.rootElement()?.elements(forName: "body").first else { return [] }
    var reader = HTMLReader()
    reader.children(of: body, HTMLReader.Context())
    reader.close()
    return tidied(reader.blocks)
}

private struct HTMLReader {
    struct Context {
        var kind: Block.Kind = .paragraph
        var style: TextStyle = []
        var quoted = false
        var preformatted = false
        var listDepth = 0
        var nesting = 0
    }

    private static let skipped: Set<String> = ["script", "style", "head", "title", "noscript", "img", "iframe", "object",
                                               "button", "select", "textarea", "input"]
    private static let containers: Set<String> = ["p", "div", "dl", "dt", "dd", "address", "center", "form",
                                                  "fieldset", "caption", "hr"]

    var blocks: [Block] = []
    private var open: Block?
    private var tables = 0

    mutating func close() {
        if let open { blocks.append(open) }
        open = nil
    }

    private mutating func add(_ text: String, _ context: Context) {
        var text = text
        if !context.preformatted {
            text = text.replacingOccurrences(of: #"[\s\x{00A0}]+"#, with: " ", options: .regularExpression)
            let before = open?.runs.last?.text.last
            if before == nil || before!.isWhitespace { text = String(text.drop { $0 == " " }) }
        }
        guard !text.isEmpty else { return }
        if open == nil { open = Block(kind: context.kind, quoted: context.quoted, runs: []) }
        open!.runs.append(TextRun(text: text, style: context.style))
    }

    mutating func children(of element: XMLElement, _ context: Context) {
        for node in element.children ?? [] {
            if let child = node as? XMLElement { visit(child, context) }
            else if node.kind == .text { add(node.stringValue ?? "", context) }
        }
    }

    private mutating func visit(_ element: XMLElement, _ outer: Context) {
        let name = (element.localName ?? element.name ?? "").lowercased()
        let css = (element.attribute(forName: "style")?.stringValue ?? "").lowercased()
            .replacingOccurrences(of: " ", with: "")
        guard !Self.skipped.contains(name), !css.contains("display:none"),
              element.attribute(forName: "hidden") == nil else { return }
        var context = outer
        context.nesting += 1
        // Deeper than any page goes, and far enough to run out of stack.
        guard context.nesting < 500 else { return add(element.stringValue ?? "", outer) }
        switch name {
        case "b", "strong", "th": context.style.insert(.bold)
        case "i", "em", "cite", "var": context.style.insert(.italic)
        case "s", "del", "strike": context.style.insert(.strike)
        case "code", "kbd", "samp", "tt": if !context.preformatted { context.style.insert(.code) }
        default: break
        }
        // THE STYLE OUTRANKS THE TAG: Google Docs wraps everything it copies in a <b> whose
        // style says font-weight:normal, and writes its real bold as a <span> with 700.
        if let weight = groups(#"font-weight:(\w+)"#, css)?[1] {
            let heavy = weight.hasPrefix("bold") || (Int(weight) ?? 0) >= 600
            if heavy { context.style.insert(.bold) } else { context.style.remove(.bold) }
        }
        if css.contains("font-style:italic") { context.style.insert(.italic) }
        if css.contains("font-style:normal") { context.style.remove(.italic) }

        switch name {
        case "br":
            if open != nil { open!.runs.append(TextRun(text: "\n", style: context.style)) }
        case "sup" where groups(#"^\s*\[[\w\s]{1,8}\]\s*$"#, element.stringValue ?? "") != nil:
            return   // a reference mark: "[12]" in the middle of a sentence
        case "h1", "h2", "h3", "h4", "h5", "h6":
            close()
            context.kind = .heading(Int(name.dropFirst())!)
            context.style.remove(.bold)   // the heading is the weight
            children(of: element, context)
            close()
        case "pre":
            close()
            context.kind = .code
            context.preformatted = true
            context.style = []
            children(of: element, context)
            close()
        case "blockquote":
            close()
            context.quoted = true
            children(of: element, context)
            close()
        case "ul", "ol":
            close()
            list(element, ordered: name == "ol", context)
            close()
        case "table":
            close()
            table(element, context)
            close()
        case _ where Self.containers.contains(name):
            close()
            children(of: element, context)
            close()
        default:
            children(of: element, context)
        }
    }

    private mutating func list(_ element: XMLElement, ordered: Bool, _ outer: Context) {
        var number = Int(element.attribute(forName: "start")?.stringValue ?? "") ?? 1
        for case let child as XMLElement in element.children ?? [] {
            guard child.localName?.lowercased() == "li" else {
                visit(child, outer)   // a list directly inside a list, which Google Docs writes
                continue
            }
            var context = outer
            context.listDepth += 1
            number = Int(child.attribute(forName: "value")?.stringValue ?? "") ?? number
            context.kind = .item(depth: outer.listDepth, marker: ordered ? "\(number)." : "•")
            number += 1
            let before = blocks.count
            children(of: child, context)
            close()
            // One marker per item, on the first thing it says; the paragraphs after it hang
            // under that one.
            var marked = false
            for index in before..<blocks.count {
                guard case .item(let depth, .some) = blocks[index].kind, depth == outer.listDepth,
                      !blocks[index].isBlank else { continue }
                if marked { blocks[index].kind = .item(depth: depth, marker: nil) }
                marked = true
            }
        }
    }

    private mutating func table(_ element: XMLElement, _ outer: Context) {
        for caption in element.elements(forName: "caption") {
            visit(caption, outer)
            close()
        }
        let rows = ((try? element.nodes(forXPath: ".//*[local-name()='tr']")) ?? []).compactMap { $0 as? XMLElement }
            .filter { row in   // not the rows of a table inside this one
                var parent = row.parent
                while let node = parent, (node as? XMLElement)?.localName != "table" { parent = node.parent }
                return parent === element
            }
            .map { row in
                (row.children ?? []).compactMap { $0 as? XMLElement }.filter { ["td", "th"].contains($0.localName ?? "") }
            }
            .filter { !$0.isEmpty }
        let columns = rows.map(\.count).max() ?? 0
        // ONE COLUMN IS NOT A TABLE, with empty ones beside it or not. Mail and older pages lay out
        // whole articles in them, and a heading, a table or several paragraphs in a cell say so.
        let full = rows.contains { $0.filter { $0.stringValue?.contains { !$0.isWhitespace } == true }.count > 1 }
        let article = #".//*[local-name()='td']//*[local-name()='table' or local-name()='h1' or local-name()='h2' or local-name()='h3']"#
            + #" | .//*[local-name()='td'][count(*[local-name()='p']) > 2]"#
        guard columns > 1, full, (try? element.nodes(forXPath: article))?.isEmpty != false else {
            for cell in rows.joined() {
                close()
                children(of: cell, outer)
            }
            return
        }
        tables += 1
        for (row, cells) in rows.enumerated() {
            for column in 0..<columns {
                let before = blocks.count
                var context = outer
                let header = cells.allSatisfy { $0.localName == "th" }
                let kind = Block.Kind.cell(table: tables, row: row, column: column, columns: columns, header: header)
                context.kind = kind
                if column < cells.count { visit(cells[column], context) }
                close()
                // However the cell was written inside, it is one cell here.
                var runs: [TextRun] = []
                for block in blocks[before...] {
                    if !runs.isEmpty { runs.append(TextRun(text: "\n")) }
                    runs += block.runs
                }
                blocks.removeSubrange(before...)
                blocks.append(Block(kind: kind, quoted: outer.quoted, runs: runs))
            }
        }
    }
}

// MARK: - RTF

/// TextEdit, Mail, Notes, Pages: formatted text with no names for its parts. A list says it is
/// one; a heading is a line set clearly larger than the rest.
func rtfBlocks(_ data: Data) -> [Block] {
    guard let text = try? NSAttributedString(
        data: data, options: [.documentType: NSAttributedString.DocumentType.rtf], documentAttributes: nil)
    else { return [] }
    let string = text.string as NSString
    let whole = NSRange(location: 0, length: string.length)
    var sizes: [CGFloat: Int] = [:]
    var fixed = 0
    text.enumerateAttribute(.font, in: whole) { value, range, _ in
        guard let font = value as? NSFont else { return }
        sizes[font.pointSize.rounded(), default: 0] += range.length
        if font.isFixedPitch { fixed += range.length }
    }
    // Source code, coloured by its editor: the plain text reads it better.
    guard fixed * 2 < string.length else { return [] }
    let body = sizes.max { ($0.value, $1.key) < ($1.value, $0.key) }?.key ?? 12

    var blocks: [Block] = []
    var blank = true
    string.enumerateSubstrings(in: whole, options: .byParagraphs) { _, range, _, _ in
        guard range.length > 0, !string.substring(with: range).allSatisfy(\.isWhitespace) else { blank = true; return }
        let style = text.attribute(.paragraphStyle, at: range.location, effectiveRange: nil) as? NSParagraphStyle
        var block = Block(kind: .paragraph, runs: [], spaced: blank)
        var content = range
        if let lists = style?.textLists, !lists.isEmpty {
            let line = string.substring(with: range)
            var marker = "•"
            if let prefix = groups(#"^\t?([^\t]*)\t"#, line) {
                content.location += (prefix[0] as NSString).length
                content.length -= (prefix[0] as NSString).length
                if prefix[1].contains(where: \.isNumber) { marker = prefix[1].trimmingCharacters(in: .whitespaces) }
            }
            block.kind = .item(depth: lists.count - 1, marker: marker)
        }
        var largest: CGFloat = 0
        text.enumerateAttributes(in: content) { attributes, part, _ in
            let font = attributes[.font] as? NSFont
            largest = max(largest, font?.pointSize ?? 0)
            var look: TextStyle = []
            let traits = font?.fontDescriptor.symbolicTraits ?? []
            if traits.contains(.bold) { look.insert(.bold) }
            if traits.contains(.italic) { look.insert(.italic) }
            if font?.isFixedPitch == true { look.insert(.code) }
            if (attributes[.strikethroughStyle] as? Int ?? 0) != 0 { look.insert(.strike) }
            let words = string.substring(with: part).precomposedStringWithCanonicalMapping
                .replacingOccurrences(of: "\u{FFFC}", with: "").replacingOccurrences(of: "\u{2028}", with: "\n")
            block.runs.append(TextRun(text: words, style: look))
        }
        if block.kind == .paragraph, largest >= body * 1.2, content.length < 200 {
            block.kind = .heading(largest >= body * 1.7 ? 1 : largest >= body * 1.4 ? 2 : 3)
            for index in block.runs.indices { block.runs[index].style.remove(.bold) }
        }
        blocks.append(block)
        blank = false
    }
    return tidied(blocks)
}

// MARK: - What is drawn, and what is said

/// One synthesis request. Its words keep their place in the drawn text, so the reader can
/// underline them where they sit.
struct Chunk {
    /// What is sent: `words`, separated by spaces, so the server's X-Word-Timings -- one pair per
    /// whitespace-separated word of `input` -- always lines up with `wordRanges`.
    let text: String
    let words: [String]
    /// UTF-16 ranges in the drawn text, one per word.
    let wordRanges: [NSRange]
    /// Silence after it, in seconds: the space under a heading, for the ear.
    var pause: Double = 0
}

struct Passage {
    /// The whole selection, styled for the reader. Colour is the reader's own.
    let drawn: NSAttributedString
    /// The parts that are said, in order. Parts of one table row are said together.
    private let spoken: [Spoken]

    private struct Spoken {
        var ranges: [NSRange]
        var closes: Bool      // ends a sentence whatever its punctuation says
        var pause: Double
        var row: String?
    }

    static let bodySize: CGFloat = 17

    /// A grey that shows on light and on dark. labelColor would be right and cannot be used:
    /// withAlphaComponent fixes it to whichever appearance is current when it is called.
    private static func shade(_ alpha: CGFloat) -> NSColor { NSColor(white: 0.5, alpha: alpha) }

    init(_ selected: Selected) { self.init(blocks: selected.blocks()) }

    init(blocks: [Block]) {
        let drawn = NSMutableAttributedString()
        var spoken: [Spoken] = []
        var tables: [Int: NSTextTable] = [:]
        let codeBlock = Passage.frame(background: Passage.shade(0.16), padding: 8)
        let quoteBlock = Passage.frame(bar: Passage.shade(0.7))

        for (index, block) in blocks.enumerated() {
            let next = index + 1 < blocks.count ? blocks[index + 1] : nil
            let start = drawn.length
            let paragraph = NSMutableParagraphStyle()
            paragraph.lineSpacing = 3
            paragraph.paragraphSpacing = next?.spaced == false ? 1 : 9
            if block.quoted { paragraph.textBlocks = [quoteBlock] }
            if index > 0, case .cell = blocks[index - 1].kind {
                paragraph.paragraphSpacingBefore = 8
                // A block's own edge is drawn above that spacing, so its space is a margin.
                let after = block.kind == .code ? codeBlock : quoteBlock
                after.setWidth(10, type: .absoluteValueType, for: .margin, edge: .minY)
            }
            var size = Passage.bodySize
            var weight = NSFont.Weight.medium

            switch block.kind {
            case .paragraph: break
            case .heading(let level):
                size = level == 1 ? 24 : level == 2 ? 21 : level == 3 ? 19 : 17
                weight = .bold
                paragraph.paragraphSpacingBefore = start == 0 ? 0 : 8
                paragraph.paragraphSpacing = 5
            case .item(let depth, let marker):
                let indent = CGFloat(depth) * 22
                let hang = indent + ((marker?.count ?? 1) > 2 ? 32 : 22)
                paragraph.firstLineHeadIndent = marker == nil ? hang : indent
                paragraph.headIndent = hang
                paragraph.tabStops = [NSTextTab(textAlignment: .left, location: hang)]
                if case .item = next?.kind { paragraph.paragraphSpacing = 4 }
                if let marker { drawn.append(NSAttributedString(string: marker + "\t", attributes: [.font: Passage.font(size, weight, [])])) }
            case .code:
                size = 13
                paragraph.textBlocks += [codeBlock]
                paragraph.paragraphSpacing = 0
            case .cell(let id, let row, let column, let columns, let header):
                let table = tables[id] ?? {
                    let table = NSTextTable()
                    table.numberOfColumns = columns
                    table.collapsesBorders = true
                    table.setContentWidth(99, type: .percentageValueType)   // at 100 the right border is cut off
                    tables[id] = table
                    return table
                }()
                let cell = NSTextTableBlock(table: table, startingRow: row, rowSpan: 1, startingColumn: column, columnSpan: 1)
                cell.setBorderColor(Passage.shade(0.45))
                cell.setWidth(1, type: .absoluteValueType, for: .border)
                cell.setWidth(6, type: .absoluteValueType, for: .padding)
                if header { cell.backgroundColor = Passage.shade(0.16) }
                paragraph.textBlocks += [cell]
                paragraph.paragraphSpacingBefore = 0
                paragraph.paragraphSpacing = 0
                size = 15
                if header { weight = .bold }
            }

            let words = drawn.length
            for run in block.runs {
                let style = block.kind == .code ? .code : run.style
                var attributes: [NSAttributedString.Key: Any] = [.font: Passage.font(size, weight, style)]
                if style.contains(.strike) { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
                // A LINE SEPARATOR, NOT A NEWLINE, inside a block: to TextKit a newline ends the
                // paragraph, and a list item's second line would lose its indent.
                let text = block.kind == .code ? run.text : run.text.replacingOccurrences(of: "\n", with: "\u{2028}")
                drawn.append(NSAttributedString(string: text, attributes: attributes))
            }
            let content = NSRange(location: words, length: drawn.length - words)
            // Always closed by a newline: a text block's last paragraph has to be a whole one.
            drawn.append(NSAttributedString(string: "\n", attributes: [.font: Passage.font(size, weight, [])]))
            drawn.addAttribute(.paragraphStyle, value: paragraph, range: NSRange(location: start, length: drawn.length - start))

            switch block.kind {
            case .code: break
            case .cell(let table, let row, _, _, _):
                let name = "\(table):\(row)"
                if spoken.last?.row == name { spoken[spoken.count - 1].ranges.append(content) }
                else { spoken.append(Spoken(ranges: [content], closes: true, pause: 0, row: name)) }
            case .heading: spoken.append(Spoken(ranges: [content], closes: true, pause: 0.35))
            case .item: spoken.append(Spoken(ranges: [content], closes: true, pause: 0.1))
            case .paragraph: spoken.append(Spoken(ranges: [content], closes: false, pause: 0))
            }
        }
        self.drawn = drawn
        self.spoken = spoken
    }

    /// What the language is told from: the words that will be said, without the code.
    var prose: String {
        let string = drawn.string as NSString
        return spoken.flatMap(\.ranges).map { string.substring(with: $0) }.joined(separator: "\n")
    }

    /// Sentences, with long ones broken at clause punctuation: the first audio arrives sooner and
    /// no request carries a whole paragraph. A block is never joined to the next one.
    func chunks(language: Language) -> [Chunk] {
        let chunks = chunks(language: language, addresses: false)
        // Nothing but a web address was selected: then it is what was asked for.
        return chunks.isEmpty ? self.chunks(language: language, addresses: true) : chunks
    }

    private func chunks(language: Language, addresses: Bool) -> [Chunk] {
        let full = drawn.string as NSString
        // ONE COPY, IN SWIFT'S OWN FORM. drawn.string is converted again at every use, and with one
        // accent in it every range was found by counting from the start: 300 KB of Portuguese took
        // 8 seconds before the capsule appeared.
        var string = drawn.string
        string.makeContiguousUTF8()
        let tokenizer = NLTokenizer(unit: .sentence)
        tokenizer.string = string
        tokenizer.setLanguage(NLLanguage(rawValue: language.recognizer))
        var chunks: [Chunk] = []
        for part in spoken {
            var ended: [Chunk] = []
            if part.row != nil {
                // A row is one sentence, its cells the clauses of it.
                var words: [(String, NSRange)] = []
                for cell in part.ranges {
                    var said = spokenWords(in: full, range: cell, addresses: addresses)
                    if let last = said.last { said[said.count - 1].0 = closing(last.0, with: ",") }
                    words += said
                }
                ended = groupWords(words)
            } else {
                for range in part.ranges where range.length > 0 {
                    guard let bounds = Range(range, in: string) else { continue }
                    tokenizer.enumerateTokens(in: bounds) { sentence, _ in
                        // CUT TO THE RANGE ASKED FOR: the tokenizer answers with whole
                        // sentences, and a sentence starts at the bullet in the margin.
                        let place = NSIntersectionRange(NSRange(sentence, in: string), range)
                        ended += groupWords(spokenWords(in: full, range: place, addresses: addresses))
                        return true
                    }
                }
            }
            if part.closes, let last = ended.popLast() {
                var words = last.words
                var ranges = last.wordRanges
                if words.last?.last == "," { words[words.count - 1].removeLast() }
                // A comma on its own: an empty word would leave the timings one short.
                if words.last == "", words.count > 1 { words.removeLast(); ranges.removeLast() }
                words[words.count - 1] = closing(words[words.count - 1], with: ".")
                ended.append(Chunk(text: words.joined(separator: " "), words: words,
                                   wordRanges: ranges, pause: part.pause))
            }
            chunks += ended
        }
        return chunks
    }

    private static func font(_ size: CGFloat, _ weight: NSFont.Weight, _ style: TextStyle) -> NSFont {
        let weight = style.contains(.bold) && weight == .medium ? NSFont.Weight.bold : weight
        if style.contains(.code) { return .monospacedSystemFont(ofSize: size * (size == 13 ? 1 : 0.9), weight: .regular) }
        let font = NSFont.systemFont(ofSize: size, weight: weight)
        guard style.contains(.italic) else { return font }
        return NSFontManager.shared.convert(font, toHaveTrait: .italicFontMask)
    }

    private static func frame(background: NSColor? = nil, bar: NSColor? = nil, padding: CGFloat = 0) -> NSTextBlock {
        let block = NSTextBlock()
        block.setContentWidth(100, type: .percentageValueType)
        block.backgroundColor = background
        block.setWidth(padding, type: .absoluteValueType, for: .padding)
        block.setWidth(6, type: .absoluteValueType, for: .margin, edge: .maxY)
        if let bar {
            block.setBorderColor(bar, for: .minX)
            block.setWidth(2, type: .absoluteValueType, for: .border, edge: .minX)
            block.setWidth(12, type: .absoluteValueType, for: .padding, edge: .minX)
        }
        return block
    }
}

/// `word` ending a clause or a sentence, unless it already ends one.
private func closing(_ word: String, with mark: String) -> String {
    let bare = word.trimmingCharacters(in: CharacterSet(charactersIn: "\"'”’»)]"))
    guard let last = bare.last, !".!?:;,…。！？".contains(last) else { return word }
    return word + mark
}

/// The words of `range`, without the ones that are only noise aloud.
private func spokenWords(in text: NSString, range: NSRange, addresses: Bool) -> [(String, NSRange)] {
    wordRanges(in: text, range: range).compactMap { place in
        let word = text.substring(with: place)
        return addresses || word.range(of: #"^[(<\["'“]*(https?://|www\.)\S+$"#, options: .regularExpression) == nil ? (word, place) : nil
    }
}

func wordRanges(in text: NSString, range: NSRange) -> [NSRange] {
    var ranges: [NSRange] = []
    var start: Int?
    for offset in range.location..<NSMaxRange(range) {
        let isSpace = Unicode.Scalar(text.character(at: offset)).map { CharacterSet.whitespacesAndNewlines.contains($0) } ?? false
        if isSpace {
            if let wordStart = start { ranges.append(NSRange(location: wordStart, length: offset - wordStart)) }
            start = nil
        } else if start == nil {
            start = offset
        }
    }
    if let wordStart = start { ranges.append(NSRange(location: wordStart, length: NSMaxRange(range) - wordStart)) }
    return ranges
}

private func groupWords(_ said: [(String, NSRange)], limit: Int = 140) -> [Chunk] {
    var chunks: [Chunk] = []
    var current: [(String, NSRange)] = []
    var length = 0
    func flush() {
        let words = current.map(\.0)
        if words.contains(where: { $0.rangeOfCharacter(from: .alphanumerics) != nil }) {
            chunks.append(Chunk(text: words.joined(separator: " "), words: words, wordRanges: current.map(\.1)))
        }
        current = []
        length = 0
    }
    for word in said {
        current.append(word)
        length += word.0.utf16.count + 1
        let atClauseEnd = word.0.last.map { ",;:".contains($0) } ?? false
        if (atClauseEnd && length >= limit / 2) || length >= limit { flush() }
    }
    flush()
    return chunks
}
