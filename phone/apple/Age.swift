import Capacitor
import DeclaredAgeRange
import UIKit

@objc(AgePlugin)
final class AgePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AgePlugin"
    let jsName = "Age"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "group", returnType: CAPPluginReturnPromise)]

    private static let file = URL.applicationSupportDirectory.appending(path: "age/answer")
    private static let kept = try? String(contentsOf: file, encoding: .utf8)
    private static let declined = "declined"
    // One task for this launch, even if closing the sheet makes the view appear again.
    @MainActor private static var answer: Task<String?, Never>?

    @MainActor static func start(in viewController: UIViewController) {
        guard #available(iOS 26.2, *), answer == nil, !FileManager.default.fileExists(atPath: file.path) else { return }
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
            try? keep(value)
            return value
        }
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
            guard let value = await Self.answer?.value ?? Self.kept, value != Self.declined else { return call.resolve() }
            call.resolve(["group": value])
        }
    }
}
