import Capacitor
import UIKit
import WebKit

/// Our sites are folders of pages: /about/ is about/index.html. Capacitor's own router answers every folder with the first page.
struct FolderPages: Router {
    var basePath = ""

    func route(for path: String) -> String {
        let asked = basePath + path
        if isFile(asked) { return asked }
        let page = URL(fileURLWithPath: asked).appendingPathComponent("index.html").path
        if isFile(page) { return page }
        // A missing picture or script stays missing; a missing page is the first one.
        return URL(fileURLWithPath: path).pathExtension.isEmpty ? basePath + "/index.html" : asked
    }

    private func isFile(_ path: String) -> Bool {
        var isFolder: ObjCBool = false
        return FileManager.default.fileExists(atPath: path, isDirectory: &isFolder) && !isFolder.boolValue
    }
}

final class PageViewController: CAPBridgeViewController {
    override func router() -> Router { FolderPages() }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        AgePlugin.start(in: self)
    }

    override func capacitorDidLoad() {
        // The page's own background until it has drawn itself, so a dark page never opens with a white flash.
        let background = UIColor(named: "Background")
        view.backgroundColor = background
        webView?.isOpaque = false
        webView?.backgroundColor = background
        webView?.scrollView.backgroundColor = background
        // An iPhone has no back button: a swipe from the edge goes back a page, as it does everywhere else.
        webView?.allowsBackForwardNavigationGestures = true
        #if targetEnvironment(simulator)
        webView?.configuration.userContentController.add(PhoneCheck(), name: "press")
        webView?.configuration.userContentController.add(PhoneCheck(), name: "phoneCheck")
        #endif
    }

    /// Opens a link to the site, whose every page the app holds. Only the site's own links come here: the phone asks the
    /// site's list of apps first.
    func open(_ link: URL) {
        // The link that starts the app comes before its first page.
        loadViewIfNeeded()
        guard let start = bridge?.config.localURL, var page = URLComponents(url: link, resolvingAgainstBaseURL: true) else { return }
        (page.scheme, page.host, page.port) = (start.scheme, start.host, start.port)
        // A name and a password before the host are in no address of the app's own, and with them the page wouldn't open.
        (page.user, page.password) = (nil, nil)
        guard let url = page.url else { return }
        webView?.load(URLRequest(url: url))
    }

    private var opened = ""

    /// Opens the page a pressed notice names, once: the phone may tell of the one that starts the app in two places.
    func open(_ pressed: UNNotificationResponse) {
        let notice = pressed.notification
        let which = "\(notice.request.identifier) \(notice.date.timeIntervalSince1970)"
        guard which != opened, let page = notice.request.content.userInfo["page"] as? String, let link = URL(string: page) else { return }
        opened = which
        open(link)
    }
}

#if targetEnvironment(simulator)
/// The simulator needs the check's messages even with Capacitor's logging off.
private final class PhoneCheck: NSObject, WKScriptMessageHandler {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        if message.name == "press" { message.webView?.evaluateJavaScript("phonePress()") }
        else if let line = message.body as? String, line.hasPrefix("PHONE-CHECK ") { print(line) }
    }
}
#endif

/// Capacitor's own scene delegate with the view controller above in its place, and links opened by it.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let pages = PageViewController()

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = pages
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
        connectionOptions.userActivities.forEach(openLink)
        connectionOptions.notificationResponse.map(pages.open)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
        openLink(userActivity)
    }

    private func openLink(_ activity: NSUserActivity) {
        guard activity.activityType == NSUserActivityTypeBrowsingWeb, let link = activity.webpageURL else { return }
        pages.open(link)
    }
}
