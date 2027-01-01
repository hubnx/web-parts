import Capacitor
import DeclaredAgeRange
import UIKit
import UserNotifications

@objc(AgePlugin)
final class AgePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AgePlugin"
    let jsName = "Age"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "group", returnType: CAPPluginReturnPromise)]

    private static let file = URL.applicationSupportDirectory.appending(path: "age/answer")
    private static let declined = "declined"
    private static let kept = check(
        try? String(decoding: Data(contentsOf: file), as: UTF8.self),
        modified: try? file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
    )
    // One task for this launch, even if closing the sheet makes the view appear again.
    @MainActor private static var answer: Task<String?, Never>?
    // The page can load before viewDidAppear. All early callers join the same task once it starts.
    @MainActor private static var waiting: [CheckedContinuation<Void, Never>] = []

    private static func check(_ value: String?, modified: Date?, now: Date = Date()) -> (value: String?, ask: Bool) {
        switch value {
        case "under-13":
            let age = now.timeIntervalSince(modified ?? .distantPast)
            return (value, age < 0 || age >= 90 * 86_400)
        case "13-15", "16-17", "18+", declined: return (value, false)
        default: return (nil, true)
        }
    }

    override func load() {
        // Capacitor loads plugins on the main thread before the page can send a restored cookie.
        if #available(iOS 26.2, *), Self.kept.value == "under-13" {
            MainActor.assumeIsolated { Self.signOut() }
        }
    }

    @MainActor private static func signOut() {
        if let store = Site.session.configuration.httpCookieStorage {
            for cookie in store.cookies ?? [] { store.deleteCookie(cookie) }
        }
        UIApplication.shared.unregisterForRemoteNotifications()
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
    }

    @MainActor static func start(in viewController: UIViewController) {
        guard #available(iOS 26.2, *), answer == nil, kept.ask else { return }
        answer = Task {
            guard (try? await AgeRangeService.shared.isEligibleForAgeFeatures) == true,
                  let response = try? await AgeRangeService.shared.requestAgeRange(ageGates: 13, 16, 18, in: viewController) else { return nil }
            let value: String
            switch response {
            case .sharing(let range):
                guard range.lowerBound != nil || range.upperBound != nil else { return nil }
                let lower = range.lowerBound ?? 0
                value = lower < 13 ? "under-13" : lower < 16 ? "13-15" : lower < 18 ? "16-17" : "18+"
            case .declinedSharing: value = declined
            @unknown default: return nil
            }
            if value == "under-13" { signOut() }
            try? keep(value)
            return value
        }
        waiting.forEach { $0.resume() }
        waiting.removeAll()
    }

    // Exclude the directory before writing so even an atomic replacement stays on this device.
    private static func keep(_ value: String) throws {
        var folder = file.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var flags = URLResourceValues()
        flags.isExcludedFromBackup = true
        try folder.setResourceValues(flags)
        try value.write(to: file, atomically: true, encoding: .utf8)
    }

    @objc func group(_ call: CAPPluginCall) {
        guard #available(iOS 26.2, *) else { return call.resolve() }
        Task { @MainActor in
            var value = Self.kept.value
            if value == nil {
                if Self.answer == nil {
                    await withCheckedContinuation { Self.waiting.append($0) }
                }
                value = await Self.answer?.value
            }
            guard let value, value != Self.declined else { return call.resolve() }
            call.resolve(["group": value])
        }
    }
}
