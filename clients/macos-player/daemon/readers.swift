// The readers inside other applications: the browser extension and the Obsidian plugin.
//
// WHERE THE SELECTION IS READ IS DECIDED HERE, and the capsule is the fallback. The proxy knows
// which applications have a reader connected (server.py, Readers); the daemon knows which one is
// in front. Asked, a connected reader that finds a selection reads it in the page or the note,
// and anything else -- no reader, a PDF, the address bar -- opens the capsule as always.
//
// Both are carried inside Calliope.app and copied out of it, as OpenClip's action is: a browser
// and a vault load them from a folder of their own.
import AppKit

enum InAppReaders {
    private static let files = FileManager.default
    private static let bundled = appURL.appendingPathComponent("Contents/Resources/readers")
    private static let pluginPath = ".obsidian/plugins/calliope-reader"

    /// Outside the bundle, because the browser remembers the folder: an app replaced on every
    /// update is not a place to load an extension from.
    static let browserFolder = runtimeURL.appendingPathComponent("browser-extension")

    static var isCarried: Bool { files.fileExists(atPath: bundled.appendingPathComponent("browser/manifest.json").path) }
    static var browserInstalled: Bool { files.fileExists(atPath: browserFolder.appendingPathComponent("manifest.json").path) }

    struct Vault: Identifiable, Equatable {
        let folder: URL
        let installed: Bool
        var id: String { folder.path }
        var name: String { folder.lastPathComponent }
    }

    /// The vaults Obsidian knows, from its own list.
    static func vaults() -> [Vault] {
        let list = files.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/obsidian/obsidian.json")
        guard let data = try? Data(contentsOf: list),
              let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let vaults = body["vaults"] as? [String: [String: Any]] else { return [] }
        return vaults.values.compactMap { $0["path"] as? String }.sorted()
            .map { URL(fileURLWithPath: $0) }
            .filter { files.fileExists(atPath: $0.appendingPathComponent(".obsidian").path) }
            .map { Vault(folder: $0, installed: files.fileExists(
                atPath: $0.appendingPathComponent(pluginPath + "/manifest.json").path)) }
    }

    static func installBrowser() throws { try copy("browser", to: browserFolder) }
    static func install(in vault: Vault) throws {
        try copy("obsidian", to: vault.folder.appendingPathComponent(pluginPath))
    }

    /// Brings the copies that are already installed up to this app's version, at launch. Only
    /// those: an application nobody asked to extend is left alone.
    ///
    /// Returns what went wrong, for the log.
    static func refresh() -> [String] {
        guard isCarried else { return [] }
        var installs: [() throws -> Void] = browserInstalled ? [installBrowser] : []
        installs += vaults().filter(\.installed).map { vault in { try install(in: vault) } }
        return installs.compactMap { install in
            do { try install(); return nil } catch { return error.localizedDescription }
        }
    }

    /// File by file, over what is there: the plugin's own data.json lives in the same folder.
    private static func copy(_ half: String, to folder: URL) throws {
        let source = bundled.appendingPathComponent(half)
        // A folder that is a link is somebody's own copy of the source, and not ours to write to.
        if (try? files.destinationOfSymbolicLink(atPath: folder.path)) != nil { return }
        // THE MANIFEST LAST: it is what says a copy is whole, and its version is what makes a running
        // extension take the new files up.
        let names = try files.subpathsOfDirectory(atPath: source.path)
        for name in names.filter({ $0 != "manifest.json" }) + ["manifest.json"] {
            let from = source.appendingPathComponent(name), to = folder.appendingPathComponent(name)
            if from.hasDirectoryPath || (try? from.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true { continue }
            let data = try Data(contentsOf: from)
            if data == (try? Data(contentsOf: to)) { continue }
            try files.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: to, options: .atomic)
        }
    }
}
