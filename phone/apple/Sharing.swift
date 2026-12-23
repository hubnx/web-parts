import Capacitor
import UIKit

/// The share sheet for files, which has Photos and Files in it, for `share` and `save` in phone.ts. The web's own opens only
/// for a few seconds after a press, and a page may take longer than that to make its file.
@objc(SharingPlugin)
final class SharingPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SharingPlugin"
    let jsName = "Sharing"
    let pluginMethods: [CAPPluginMethod] = ["begin", "add", "share", "save"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("handed")
    /// The files the page has handed over, by the numbers it was given for them: it never names a place on the phone.
    private var handed: [String: URL] = [:]
    /// Those of the last sheet: whoever was sent them may still be reading, so they go when the next one opens.
    private var sent: [URL] = []

    override func load() {
        try? FileManager.default.removeItem(at: folder)
    }

    /// Makes a file, whose bytes then come in pieces.
    @objc func begin(_ call: CAPPluginCall) {
        orSayWhy(call) {
            let id = UUID().uuidString
            let place = folder.appendingPathComponent(id)
            let file = place.appendingPathComponent(call.getString("name") ?? "file")
            try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
            try Data().write(to: file)
            handed[id] = file
            call.resolve(["id": id])
        }
    }

    @objc func add(_ call: CAPPluginCall) {
        guard let place = handed[call.getString("id") ?? ""], let bytes = Data(base64Encoded: call.getString("bytes") ?? "") else {
            return call.reject("No such file, or no such bytes")
        }
        orSayWhy(call) {
            let file = try FileHandle(forWritingTo: place)
            defer { try? file.close() }
            try file.seekToEnd()
            try file.write(contentsOf: bytes)
            call.resolve()
        }
    }

    @objc func share(_ call: CAPPluginCall) {
        let words: [Any?] = [call.getString("text"), call.getString("url").flatMap(URL.init(string:))]
        openSheet(call, files: call.getArray("ids", String.self) ?? [], words: words.compactMap { $0 })
    }

    @objc func save(_ call: CAPPluginCall) {
        openSheet(call, files: [call.getString("id") ?? ""], words: [])
    }

    /// Answers once the sheet has closed, with whether anything was done there.
    private func openSheet(_ call: CAPPluginCall, files ids: [String], words: [Any]) {
        let files = ids.compactMap { handed.removeValue(forKey: $0) }
        guard files.count == ids.count else { return call.reject("No such file") }
        DispatchQueue.main.async { [self] in
            // Pressed twice, and it is open already.
            guard let page = bridge?.viewController, page.presentedViewController == nil else {
                delete(files)
                return call.resolve(["saved": false])
            }
            delete(sent)
            sent = files
            let sheet = UIActivityViewController(activityItems: files + words, applicationActivities: nil)
            // The phone ends an app that puts a picture among somebody's photos and never said why.
            if Bundle.main.object(forInfoDictionaryKey: "NSPhotoLibraryAddUsageDescription") == nil {
                sheet.excludedActivityTypes = [.saveToCameraRoll]
            }
            // An iPad shows it beside something: here the middle of the page.
            sheet.popoverPresentationController?.sourceView = page.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: page.view.bounds.midX, y: page.view.bounds.midY, width: 0, height: 0)
            sheet.popoverPresentationController?.permittedArrowDirections = []
            sheet.completionWithItemsHandler = { [weak sheet] _, done, _, _ in
                if done { return call.resolve(["saved": true]) }
                // Whoever backs out of one way, such as Files, may find the sheet still open for another.
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                    if sheet?.presentingViewController == nil { call.resolve(["saved": false]) }
                }
            }
            page.present(sheet, animated: true)
        }
    }

    private func delete(_ files: [URL]) {
        for file in files { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
    }

    private func orSayWhy(_ call: CAPPluginCall, _ work: () throws -> Void) {
        do { try work() } catch { call.reject(error.localizedDescription) }
    }
}
