import UIKit
import Capacitor
import WidgetKit

/* Widget "Il prossimo evento" (2026-11-27): la pagina Home (ios-nativo.js)
   passa qui il prossimo evento dell'agenda; lo si salva nello spazio
   condiviso con il widget (App Group "group.it.seeva.app") e si chiede a
   iOS di ridisegnare il widget.
   Se l'App Group non e' ancora attivo sul profilo di firma, UserDefaults
   scrive in uno spazio solo dell'app: non succede niente di male, il widget
   semplicemente non vede i dati.
   Per togliere la funzione: cancellare questo file dal progetto e la riga
   registerPluginInstance(SeevaWidgetPlugin()) in SceneDelegate.swift. */
@objc(SeevaWidgetPlugin)
public class SeevaWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SeevaWidgetPlugin"
    public let jsName = "SeevaWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setNextEvent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise)
    ]

    static let appGroup = "group.it.seeva.app"
    static let storageKey = "seeva.nextEvent"

    @objc func setNextEvent(_ call: CAPPluginCall) {
        guard let defaults = UserDefaults(suiteName: SeevaWidgetPlugin.appGroup) else {
            call.resolve(["saved": false])
            return
        }
        let item: [String: Any] = [
            "header": call.getString("header") ?? "",
            "title": call.getString("title") ?? "",
            "when": call.getString("when") ?? "",
            "location": call.getString("location") ?? "",
            "url": call.getString("url") ?? "",
            "empty": call.getString("empty") ?? "",
            "start": call.getDouble("start") ?? 0,
            "updated": Date().timeIntervalSince1970
        ]
        if let data = try? JSONSerialization.data(withJSONObject: item, options: []) {
            defaults.set(data, forKey: SeevaWidgetPlugin.storageKey)
        }
        reloadWidgets()
        call.resolve(["saved": true])
    }

    @objc func clear(_ call: CAPPluginCall) {
        if let defaults = UserDefaults(suiteName: SeevaWidgetPlugin.appGroup) {
            defaults.removeObject(forKey: SeevaWidgetPlugin.storageKey)
        }
        reloadWidgets()
        call.resolve()
    }

    private func reloadWidgets() {
        DispatchQueue.main.async {
            WidgetCenter.shared.reloadAllTimelines()
        }
    }
}
