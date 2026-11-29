import UIKit
import Capacitor
import LocalAuthentication

/* Face ID / Touch ID per riaprire l'app (2026-11-27). Impostazione nel
   Profilo, SPENTA di base (la decide ios-nativo.js, qui c'e' solo il pezzo
   nativo). Si usa .deviceOwnerAuthentication: se Face ID non riesce iOS
   propone il codice del telefono, cosi' nessuno resta chiuso fuori.
   JS: SeevaBiometric.isAvailable() -> { available, type: 'faceID'|'touchID'|'passcode'|'none' }
       SeevaBiometric.authenticate({ reason }) -> { success: true } oppure errore
   Info.plist: NSFaceIDUsageDescription (obbligatoria, sennò iOS chiude l'app).
   Per togliere la funzione: cancellare questo file dal progetto e la riga
   registerPluginInstance(SeevaBiometricPlugin()) in SceneDelegate.swift. */
@objc(SeevaBiometricPlugin)
public class SeevaBiometricPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SeevaBiometricPlugin"
    public let jsName = "SeevaBiometric"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authenticate", returnType: CAPPluginReturnPromise)
    ]

    @objc func isAvailable(_ call: CAPPluginCall) {
        let ctx = LAContext()
        var error: NSError?
        let ok = ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error)
        var type = "none"
        if ok {
            // biometryType e' valido solo dopo canEvaluatePolicy
            if ctx.biometryType == .faceID {
                type = "faceID"
            } else if ctx.biometryType == .touchID {
                type = "touchID"
            } else {
                type = "passcode"
            }
        }
        call.resolve(["available": ok, "type": type])
    }

    @objc func authenticate(_ call: CAPPluginCall) {
        let reason = call.getString("reason") ?? "Sblocca seeva"
        let ctx = LAContext()
        ctx.localizedCancelTitle = call.getString("cancelTitle") ?? "Annulla"
        var error: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            call.reject("Sblocco non disponibile su questo telefono", "UNAVAILABLE")
            return
        }
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { success, err in
            DispatchQueue.main.async {
                if success {
                    call.resolve(["success": true])
                } else {
                    let msg = err?.localizedDescription ?? "Sblocco non riuscito"
                    call.reject(msg, "FAILED")
                }
            }
        }
    }
}
