import Capacitor

/// A request the phone itself sends, for `phoneFetch` (phone.ts). The bytes go and come as they are. No cookie goes with
/// them, and nothing of the answer is kept.
@objc(RequestPlugin)
final class RequestPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RequestPlugin"
    let jsName = "Request"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "send", returnType: CAPPluginReturnPromise)]

    private let session: URLSession = {
        let settings = URLSessionConfiguration.ephemeral
        settings.httpCookieStorage = nil
        settings.urlCache = nil
        return URLSession(configuration: settings)
    }()

    @objc func send(_ call: CAPPluginCall) {
        guard let url = URL(string: call.getString("url") ?? ""), url.scheme == "https" else {
            return call.reject("The phone sends only to an https address")
        }
        var request = URLRequest(url: url)
        request.httpMethod = call.getString("method")
        if let body = Data(base64Encoded: call.getString("body") ?? ""), !body.isEmpty { request.httpBody = body }
        for (name, value) in call.getObject("headers") ?? [:] { request.setValue(value as? String, forHTTPHeaderField: name) }
        session.dataTask(with: request) { body, response, error in
            guard let response = response as? HTTPURLResponse else {
                return call.reject(error?.localizedDescription ?? "There was no answer")
            }
            call.resolve([
                "status": response.statusCode,
                "headers": response.allHeaderFields as? [String: String] ?? [:],
                "body": (body ?? Data()).base64EncodedString()
            ])
        }.resume()
    }
}
