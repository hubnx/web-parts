import Capacitor
import UIKit

/// Notices, the app open or not (`notices` in phone.ts). A server sends them through Apple to the address `ask` gives, and
/// pressing one opens the page it names.
@objc(NoticesPlugin)
final class NoticesPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    let identifier = "NoticesPlugin"
    let jsName = "Notices"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "state", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "off", returnType: CAPPluginReturnPromise)
    ]
    /// Those who wait for Apple's address, and how often `off` came: an `ask` that began before the last one turns nothing on.
    private var asking: [CAPPluginCall] = []
    private var offs = 0
    private static let turnedOff = "Turned off before Apple gave an address"

    override func load() {
        bridge?.notificationRouter.pushNotificationHandler = self
        let heard = NotificationCenter.default
        heard.addObserver(forName: .capacitorDidRegisterForRemoteNotifications, object: nil, queue: .main) { [weak self] news in
            let address = (news.object as? Data)?.map { String(format: "%02x", $0) }.joined()
            self?.answer { $0.resolve(["address": address ?? ""]) }
        }
        heard.addObserver(forName: .capacitorDidFailToRegisterForRemoteNotifications, object: nil, queue: .main) { [weak self] news in
            self?.answer { $0.reject((news.object as? Error)?.localizedDescription ?? "Apple gave no address") }
        }
    }

    @objc func state(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let known: [UNAuthorizationStatus: String] = [.notDetermined: "ask", .denied: "off"]
            call.resolve(["state": known[settings.authorizationStatus] ?? "on"])
        }
    }

    /// Asks the person, once: the phone remembers the answer. The address is Apple's, which may give another one later.
    @objc func ask(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [self] in
            let before = offs
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { allowed, _ in
                DispatchQueue.main.async { [self] in
                    guard allowed else { return call.resolve() }
                    guard offs == before else { return call.reject(Self.turnedOff) }
                    asking.append(call)
                    UIApplication.shared.registerForRemoteNotifications()
                    // Without a network Apple says nothing at all, and the page would wait until there is one.
                    DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [self] in
                        guard let waiting = asking.firstIndex(where: { $0 === call }) else { return }
                        asking.remove(at: waiting).reject("Apple gave no address in 20 seconds")
                    }
                }
            }
        }
    }

    /// Those that came and still show, gone from the phone's list and its locked screen.
    @objc func clear(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        call.resolve()
    }

    /// None comes to this phone any more, whatever a server still sends to it, and none that came still shows. Apple names it for
    /// somebody who signs out. An `ask` turns them on again.
    @objc func off(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [self] in
            offs += 1
            UIApplication.shared.unregisterForRemoteNotifications()
            answer { $0.reject(Self.turnedOff) }
            clear(call)
        }
    }

    private func answer(_ with: (CAPPluginCall) -> Void) {
        asking.forEach(with)
        asking = []
    }

    /// One that comes while the app is open shows like any other.
    func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions { [.banner, .list, .sound] }

    func didReceive(response: UNNotificationResponse) {
        (bridge?.viewController as? PageViewController)?.open(response)
    }
}

extension AppDelegate {
    @objc func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: token)
    }

    @objc func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
}
