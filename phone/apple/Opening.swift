import Capacitor
import UniformTypeIdentifiers

/// The files people open with the app from another one (`onOpened` in phone.ts). The phone gives the app a copy, which goes
/// once the page has read it.
@objc(OpeningPlugin)
final class OpeningPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "OpeningPlugin"
    let jsName = "Opening"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "done", returnType: CAPPluginReturnPromise)
    ]

    override func load() {
        // Capacitor tells of the one that starts the app too, once its parts are there to hear it.
        NotificationCenter.default.addObserver(forName: .capacitorSceneOpenURL, object: nil, queue: .main) { [weak self] news in
            guard let file = news.userInfo?["url"] as? URL, file.isFileURL else { return }
            let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? ""
            // What the page read is held against it.
            let size = (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            self?.notifyListeners("file", data: ["url": file.absoluteString, "name": file.lastPathComponent, "type": type, "size": size], retainUntilConsumed: true)
        }
    }

    /// Where the files come in too: Capacitor keeps who listens, and what waits for them, in lists that two threads would break.
    override func addListener(_ call: CAPPluginCall) {
        call.keepAlive = true
        DispatchQueue.main.async { super.addListener(call) }
    }

    @objc func done(_ call: CAPPluginCall) {
        if let copy = call.getString("url").flatMap(URL.init(string:)), copy.deletingLastPathComponent().lastPathComponent == "Inbox" {
            try? FileManager.default.removeItem(at: copy)
        }
        call.resolve()
    }
}
