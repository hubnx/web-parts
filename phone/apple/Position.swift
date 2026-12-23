import Capacitor
import CoreLocation

/// Where the phone is, for the page's own `navigator.geolocation` (position.ts). It reads only while the app is open and
/// a page listens, and it keeps nothing.
@objc(PositionPlugin)
final class PositionPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    let identifier = "PositionPlugin"
    let jsName = "Position"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise)
    ]
    private let manager = CLLocationManager()
    private var asking: [CAPPluginCall] = []

    override func load() {
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        // Standing still, the phone would stop reading by itself, and not begin again.
        manager.pausesLocationUpdatesAutomatically = false
    }

    /// Asks the person, once: the phone remembers the answer, and from then on this only says it.
    @objc func ask(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [self] in
            asking.append(call)
            if manager.authorizationStatus == .notDetermined { manager.requestWhenInUseAuthorization() } else { answer() }
        }
    }

    /// Stopped first, so that the phone says at once where it is, also to a page that begins to listen while it reads.
    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [self] in
            manager.stopUpdatingLocation()
            manager.startUpdatingLocation()
            call.resolve()
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [self] in
            manager.stopUpdatingLocation()
            call.resolve()
        }
    }

    /// Capacitor calls this when the page goes, with no call then: so the reading ends with the page that asked for it.
    override func removeAllListeners(_ call: CAPPluginCall?) {
        eventListeners?.removeAllObjects()
        call?.resolve()
        DispatchQueue.main.async { [self] in manager.stopUpdatingLocation() }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        if manager.authorizationStatus != .notDetermined { answer() }
    }

    private func answer() {
        let allowed = [.authorizedWhenInUse, .authorizedAlways].contains(manager.authorizationStatus)
        asking.forEach { $0.resolve(["allowed": allowed]) }
        asking = []
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations places: [CLLocation]) {
        guard let place = places.last, place.horizontalAccuracy >= 0 else { return }
        // Below zero is how the phone says it doesn't know; the web says it with null.
        let known = { (value: Double, isKnown: Bool) -> JSValue in isKnown ? value : NSNull() }
        notifyListeners("place", data: [
            "timestamp": place.timestamp.timeIntervalSince1970 * 1000,
            "coords": [
                "latitude": place.coordinate.latitude,
                "longitude": place.coordinate.longitude,
                "accuracy": place.horizontalAccuracy,
                "altitude": known(place.altitude, place.verticalAccuracy > 0),
                "altitudeAccuracy": known(place.verticalAccuracy, place.verticalAccuracy > 0),
                "heading": known(place.course, place.course >= 0),
                "speed": known(place.speed, place.speed >= 0)
            ] as JSObject
        ])
    }

    /// The phone goes on trying by itself, unless the person has taken the permission back. Not to know it yet is no failure.
    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        let why = (error as? CLError)?.code
        if why != .locationUnknown { notifyListeners("lost", data: ["denied": why == .denied]) }
    }
}
