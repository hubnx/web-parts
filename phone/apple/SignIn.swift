import AuthenticationServices
import Capacitor

/// Signs a person in as the app's site does, for `signIn` (phone.ts). The phone asks the site where to go, its own browser goes
/// there over the app, and the site hears what that came back with. From then on the site knows them by a cookie, which the
/// phone keeps (Request.swift).
@objc(SignInPlugin)
final class SignInPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    let identifier = "SignInPlugin"
    let jsName = "SignIn"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)]

    private var isOpen = false
    private var browser: ASWebAuthenticationSession?
    private var waiting: CheckedContinuation<URL?, Error>?

    @objc func open(_ call: CAPPluginCall) {
        guard let start = Site.address(call.getString("start")), let end = Site.address(call.getString("end")), Site.has(start), Site.has(end) else {
            return call.reject("A sign-in starts and ends at the app's own site")
        }
        Task { @MainActor in
            // Pressed twice: the first goes on.
            guard !isOpen else { return call.resolve() }
            isOpen = true
            defer { isOpen = false }
            do {
                guard let back = try await browse(try await next(after: start), until: end.path) else { return call.resolve() }
                let page = try await next(after: back)
                guard Site.has(page) else { throw nowhere(from: back) }
                call.resolve(["page": page.absoluteString])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    /// Where the site sends a browser that asks for this address.
    private func next(after address: URL) async throws -> URL {
        let (_, answer) = try await Site.session.data(for: URLRequest(url: address), delegate: Follows { _ in false })
        guard let answer = answer as? HTTPURLResponse, (300...399).contains(answer.statusCode),
              let place = answer.value(forHTTPHeaderField: "Location"), let next = URL(string: place, relativeTo: address), next.scheme == "https" else {
            throw nowhere(from: address)
        }
        return next.absoluteURL
    }

    private func nowhere(from address: URL) -> URLError {
        URLError(.badServerResponse, userInfo: [NSLocalizedDescriptionKey: "\(address.path) sent nobody on"])
    }

    /// Shows a page in the phone's own browser until it goes to that path of the site's, and returns the whole address, which
    /// only the site is then asked for; or nil when the person closed it.
    @MainActor private func browse(_ page: URL, until path: String) async throws -> URL? {
        // Our own sign-in page then offers no other company's: beside one, Apple asks for its own (App Review Guidelines, 4.8).
        let page = page.path == "/apps/sign-in" ? page.appending(queryItems: [URLQueryItem(name: "shell", value: "apple")]) : page
        return try await withCheckedThrowingContinuation { waiting in
            self.waiting = waiting
            let browser = ASWebAuthenticationSession(url: page, callback: .https(host: Site.host, path: path)) { [weak self] back, error in
                // Closing it is an answer. The same error with a reason isn't: the site doesn't name the app, or the phone hasn't heard so yet.
                let closed = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin && (error as NSError?)?.localizedFailureReason == nil
                // Apple doesn't say where it calls this.
                DispatchQueue.main.async { self?.answer(back == nil && !closed ? .failure(error ?? URLError(.unknown)) : .success(back)) }
            }
            browser.presentationContextProvider = self
            #if targetEnvironment(simulator)
            // The phone asks first whether the app may, since it shares the browser's cookies; in a check nobody can say yes.
            browser.prefersEphemeralWebBrowserSession = true
            #endif
            self.browser = browser
            if !browser.start() { DispatchQueue.main.async { self.answer(.failure(URLError(.cannotConnectToHost))) } }
        }
    }

    /// The first answer counts.
    private func answer(_ answer: Result<URL?, Error>) {
        waiting?.resume(with: answer)
        (waiting, browser) = (nil, nil)
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}
