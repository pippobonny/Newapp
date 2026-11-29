import UIKit
import Capacitor
import Contacts
import ContactsUI

/* Rubrica (2026-11-27): apre la rubrica di sistema (CNContactPickerViewController)
   per scegliere uno o piu' contatti. Con il "picker" iOS NON chiede nessun
   permesso: l'app riceve solo i contatti che la persona tocca, non tutta la
   rubrica. Restituisce alla pagina nome, telefoni ed email dei contatti scelti.
   JS: SeevaContacts.pick() -> { contacts: [{ name, phones: [], emails: [] }] }
   Per togliere la funzione: cancellare questo file dal progetto e la riga
   registerPluginInstance(SeevaContactsPlugin()) in SceneDelegate.swift. */
@objc(SeevaContactsPlugin)
public class SeevaContactsPlugin: CAPPlugin, CAPBridgedPlugin, CNContactPickerDelegate {
    public let identifier = "SeevaContactsPlugin"
    public let jsName = "SeevaContacts"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise)
    ]

    private var pendingCall: CAPPluginCall?

    @objc func pick(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController else {
                call.reject("Schermata non disponibile")
                return
            }
            if let old = self.pendingCall {
                old.resolve(["contacts": []])
            }
            self.pendingCall = call
            let picker = CNContactPickerViewController()
            picker.delegate = self
            vc.present(picker, animated: true)
        }
    }

    // Annullato: si risponde con una lista vuota (non e' un errore)
    public func contactPickerDidCancel(_ picker: CNContactPickerViewController) {
        guard let call = pendingCall else { return }
        pendingCall = nil
        call.resolve(["contacts": []])
    }

    // Avere questo metodo (con l'elenco) attiva la scelta multipla nel picker
    public func contactPicker(_ picker: CNContactPickerViewController, didSelect contacts: [CNContact]) {
        guard let call = pendingCall else { return }
        pendingCall = nil
        var out: [[String: Any]] = []
        for c in contacts {
            out.append(SeevaContactsPlugin.describe(c))
        }
        call.resolve(["contacts": out])
    }

    // Ogni campo si legge solo se iOS l'ha davvero caricato (altrimenti l'app si chiude)
    private static func describe(_ c: CNContact) -> [String: Any] {
        var parts: [String] = []
        if c.isKeyAvailable(CNContactGivenNameKey), !c.givenName.isEmpty { parts.append(c.givenName) }
        if c.isKeyAvailable(CNContactFamilyNameKey), !c.familyName.isEmpty { parts.append(c.familyName) }
        var name = parts.joined(separator: " ")
        if name.isEmpty, c.isKeyAvailable(CNContactOrganizationNameKey) { name = c.organizationName }

        var phones: [String] = []
        if c.isKeyAvailable(CNContactPhoneNumbersKey) {
            for p in c.phoneNumbers {
                let v = p.value.stringValue
                if !v.isEmpty { phones.append(v) }
            }
        }
        var emails: [String] = []
        if c.isKeyAvailable(CNContactEmailAddressesKey) {
            for e in c.emailAddresses {
                let v = e.value as String
                if !v.isEmpty { emails.append(v) }
            }
        }
        return ["name": name, "phones": phones, "emails": emails]
    }
}
