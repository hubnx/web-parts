import Capacitor

/// The app's own site, as the phone reaches it.
enum Site {
    /// An app's ID starts with its site's address backwards: com.hubnx.globe and com.hubnx.globe.phone both have globe.hubnx.com.
    static let host = (Bundle.main.bundleIdentifier ?? "").split(separator: ".").prefix(3).reversed().joined(separator: ".")

    /// Its cookies go along, and the phone keeps them for the app. No page is told of one (make/capacitor.ts leaves out the parts
    /// of Capacitor's own that would).
    static let session: URLSession = {
        let settings = URLSessionConfiguration.default
        settings.urlCache = nil
        return URLSession(configuration: settings)
    }()

    /// Where a page's request goes: an address with no site in it, /api/me, is the app's own site's.
    static func address(_ asked: String?) -> URL? {
        guard var parts = URLComponents(string: asked ?? "") else { return nil }
        if parts.scheme == "capacitor" { (parts.scheme, parts.host) = ("https", host) }
        return parts.scheme == "https" ? parts.url : nil
    }

    /// Whether an address is the site's own: where its cookies go, and nowhere else.
    static func has(_ address: URL?) -> Bool { address?.scheme == "https" && address?.host == host && address?.port == nil }
}

/// Which redirects a request follows. One it doesn't is its answer.
final class Follows: NSObject, URLSessionTaskDelegate {
    private let to: @Sendable (URL?) -> Bool
    init(to: @escaping @Sendable (URL?) -> Bool) { self.to = to }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? {
        to(request.url) ? request : nil
    }
}

/// A request the phone itself sends, for `phoneFetch` (phone.ts). The bytes go and come as they are. Of an answer only the
/// cookies of the app's own site are kept, and what is asked of that site goes to no other.
@objc(RequestPlugin)
final class RequestPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RequestPlugin"
    let jsName = "Request"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "send", returnType: CAPPluginReturnPromise)]

    /// For every other site, and with no cookies.
    private let elsewhere: URLSession = {
        let settings = URLSessionConfiguration.ephemeral
        settings.httpCookieStorage = nil
        settings.urlCache = nil
        return URLSession(configuration: settings)
    }()

    @objc func send(_ call: CAPPluginCall) {
        guard let url = Site.address(call.getString("url")) else {
            return call.reject("The phone sends only to an https address")
        }
        let ours = Site.has(url), cookies = call.getString("credentials")
        if cookies == "include" && !ours { return call.reject("Cookies go to the app's own site alone") }
        var request = URLRequest(url: url)
        request.httpMethod = call.getString("method")
        if let body = Data(base64Encoded: call.getString("body") ?? ""), !body.isEmpty { request.httpBody = body }
        for (name, value) in call.getObject("headers") ?? [:] { request.setValue(value as? String, forHTTPHeaderField: name) }
        // What a browser says of the site's own pages, which these are.
        if ours { request.setValue("https://\(Site.host)", forHTTPHeaderField: "Origin") }
        Task { [request, session = ours && cookies != "omit" ? Site.session : elsewhere] in
            do {
                let (body, answer) = try await session.data(for: request, delegate: ours ? Follows { Site.has($0) } : nil)
                guard let answer = answer as? HTTPURLResponse, ![301, 302, 303, 307, 308].contains(answer.statusCode) else {
                    return call.reject("The site sent it on to another one")
                }
                let headers = answer.allHeaderFields as? [String: String] ?? [:]
                call.resolve([
                    "status": answer.statusCode,
                    "headers": headers.filter { name, _ in name.lowercased() != "set-cookie" },
                    "body": body.base64EncodedString()
                ])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }
}
