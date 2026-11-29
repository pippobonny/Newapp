import UIKit
import Capacitor

/* Vibrazione leggera (2026-11-27): il "tic" dell'iPhone sui tocchi
   principali (Ci sono / Non ci sono, conferme, schede in basso).
   JS: SeevaHaptics.impact({ style: 'light'|'medium'|'heavy' }),
       SeevaHaptics.notification({ type: 'success'|'warning'|'error' }),
       SeevaHaptics.selection()
   Per togliere la funzione: cancellare questo file dal progetto e la riga
   registerPluginInstance(SeevaHapticsPlugin()) in SceneDelegate.swift. */
@objc(SeevaHapticsPlugin)
public class SeevaHapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SeevaHapticsPlugin"
    public let jsName = "SeevaHaptics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "impact", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notification", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "selection", returnType: CAPPluginReturnPromise)
    ]

    @objc func impact(_ call: CAPPluginCall) {
        let style = call.getString("style") ?? "light"
        DispatchQueue.main.async {
            let s: UIImpactFeedbackGenerator.FeedbackStyle
            if style == "heavy" {
                s = .heavy
            } else if style == "medium" {
                s = .medium
            } else {
                s = .light
            }
            let g = UIImpactFeedbackGenerator(style: s)
            g.prepare()
            g.impactOccurred()
            call.resolve()
        }
    }

    @objc func notification(_ call: CAPPluginCall) {
        let type = call.getString("type") ?? "success"
        DispatchQueue.main.async {
            let t: UINotificationFeedbackGenerator.FeedbackType
            if type == "error" {
                t = .error
            } else if type == "warning" {
                t = .warning
            } else {
                t = .success
            }
            let g = UINotificationFeedbackGenerator()
            g.prepare()
            g.notificationOccurred(t)
            call.resolve()
        }
    }

    @objc func selection(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let g = UISelectionFeedbackGenerator()
            g.prepare()
            g.selectionChanged()
            call.resolve()
        }
    }
}
