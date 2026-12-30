import Capacitor
import Darwin
import Foundation

/// Files of the app's own, for `kept` in phone.ts: inside Application Support, which the phone never clears on its own.
@objc(KeepingPlugin)
final class KeepingPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "KeepingPlugin"
    let jsName = "Keeping"
    let pluginMethods: [CAPPluginMethod] = ["begin", "add", "end", "drop", "list", "open", "remove"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }
    private let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!.appendingPathComponent("kept", isDirectory: true)
    /// Hidden files being written, by the ids handed to the page: two writes under one name never touch each other.
    private var writing: [String: URL] = [:]

    override func load() {
        // Hidden files left behind by a write that broke off go at the app's next start.
        guard let inside = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return }
        for one in inside where one.lastPathComponent.hasPrefix(".") { try? FileManager.default.removeItem(at: one) }
    }

    /// Makes a hidden file in the same folder, whose bytes then come in pieces.
    @objc func begin(_ call: CAPPluginCall) {
        orSayWhy(call) {
            let id = UUID().uuidString
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let part = folder.appendingPathComponent(".\(id)")
            try Data().write(to: part)
            writing[id] = part
            call.resolve(["id": id])
        }
    }

    @objc func add(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let part = writing[id],
              let encoded = call.getString("bytes"), let bytes = Data(base64Encoded: encoded) else {
            return call.reject("No such write, or no such bytes")
        }
        orSayWhy(call) {
            do {
                let file = try FileHandle(forWritingTo: part)
                defer { try? file.close() }
                try file.seekToEnd()
                try file.write(contentsOf: bytes)
            } catch {
                writing.removeValue(forKey: id)
                try? FileManager.default.removeItem(at: part)
                throw error
            }
            call.resolve()
        }
    }

    /// Stores the hidden file for good, then puts it in the old one's place in one step.
    @objc func end(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let part = writing.removeValue(forKey: id) else { return call.reject("No such write") }
        orSayWhy(call) {
            var moved = false
            defer { if !moved { try? FileManager.default.removeItem(at: part) } }
            let name = try checkedName(call.getString("name"))
            let file = try FileHandle(forWritingTo: part)
            do { try file.synchronize() } catch { try? file.close(); throw error }
            try file.close()
            let target = folder.appendingPathComponent(name)
            let renameError: Int32 = part.withUnsafeFileSystemRepresentation { from in
                target.withUnsafeFileSystemRepresentation { to in
                    guard let from = from, let to = to else { return EINVAL }
                    return Darwin.rename(from, to) == 0 ? 0 : errno
                }
            }
            if renameError != 0 {
                throw NSError(domain: NSPOSIXErrorDomain, code: Int(renameError), userInfo: [NSLocalizedDescriptionKey: String(cString: strerror(renameError))])
            }
            moved = true
            let dir: Int32 = folder.withUnsafeFileSystemRepresentation { path in
                guard let path = path else { return -1 }
                return Darwin.open(path, O_RDONLY)
            }
            if dir >= 0 {
                _ = Darwin.fsync(dir)
                _ = Darwin.close(dir)
            }
            call.resolve()
        }
    }

    @objc func drop(_ call: CAPPluginCall) {
        if let id = call.getString("id"), let part = writing.removeValue(forKey: id) {
            try? FileManager.default.removeItem(at: part)
        }
        call.resolve()
    }

    @objc func list(_ call: CAPPluginCall) {
        orSayWhy(call) {
            guard FileManager.default.fileExists(atPath: folder.path) else { return call.resolve(["files": []]) }
            let keys: [URLResourceKey] = [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey]
            let inside = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: keys, options: .skipsHiddenFiles)
            let files: [[String: Any]] = inside.sorted { $0.lastPathComponent < $1.lastPathComponent }.compactMap { one in
                let name = one.lastPathComponent
                guard !name.hasPrefix("."), let info = try? one.resourceValues(forKeys: Set(keys)), info.isRegularFile == true else { return nil }
                let changed = Int64(((info.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000).rounded())
                return ["name": name, "size": info.fileSize ?? 0, "changed": changed]
            }
            call.resolve(["files": files])
        }
    }

    @objc func open(_ call: CAPPluginCall) {
        orSayWhy(call) {
            let file = folder.appendingPathComponent(try checkedName(call.getString("name")))
            var isFolder: ObjCBool = false
            guard FileManager.default.fileExists(atPath: file.path, isDirectory: &isFolder), !isFolder.boolValue else { return call.resolve() }
            guard let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize else {
                throw NSError(domain: "Keeping", code: 2, userInfo: [NSLocalizedDescriptionKey: "Could not read file size"])
            }
            call.resolve(["url": file.absoluteString, "size": size])
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        orSayWhy(call) {
            let file = folder.appendingPathComponent(try checkedName(call.getString("name")))
            do { try FileManager.default.removeItem(at: file) }
            catch let error as NSError where error.domain == NSCocoaErrorDomain && error.code == NSFileNoSuchFileError {}
            call.resolve()
        }
    }

    /// 1 to 120 letters, digits, `-`, `_` or `.`, never beginning with a dot, so no name leads out of the folder.
    private func checkedName(_ raw: String?) throws -> String {
        guard let name = raw, !name.isEmpty, name.utf8.count <= 120, name.utf8.first != UInt8(ascii: "."),
              name.utf8.allSatisfy(Self.isNameByte) else {
            throw NSError(domain: "Keeping", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid file name"])
        }
        return name
    }

    private static func isNameByte(_ byte: UInt8) -> Bool {
        (UInt8(ascii: "A")...UInt8(ascii: "Z")).contains(byte) || (UInt8(ascii: "a")...UInt8(ascii: "z")).contains(byte)
            || (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(byte) || byte == UInt8(ascii: "-") || byte == UInt8(ascii: "_") || byte == UInt8(ascii: ".")
    }

    private func orSayWhy(_ call: CAPPluginCall, _ work: () throws -> Void) {
        do { try work() } catch { call.reject(error.localizedDescription) }
    }
}
