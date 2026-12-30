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
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "access", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "search", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "all", returnType: CAPPluginReturnPromise)
    ]
    private let store = CNContactStore()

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

    /* Ricerca nella rubrica CON permesso (2026-12-28, ramo "barra-unica", NON ancora pubblicata):
       la persona scrive un nome nella barra di "Chi inviti" e seeva cerca tra i contatti del
       telefono. La ricerca avviene sul telefono: all'esterno non esce niente (al massimo il
       codice cifrato delle email dei contatti mostrati, e solo col consenso gia' esistente).
       access() = stato del permesso; requestAccess() = mostra la richiesta di iOS (solo se non
       ancora decisa); search(query) = fino a 12 contatti { name, phones, emails }. */
    @objc func access(_ call: CAPPluginCall) {
        call.resolve(SeevaContactsPlugin.statusObject())
    }

    @objc func requestAccess(_ call: CAPPluginCall) {
        store.requestAccess(for: .contacts) { granted, _ in
            call.resolve(["granted": granted, "status": granted ? "granted" : "denied"])
        }
    }

    /* Tutta la rubrica (solo contatti con un numero), per "Trova i tuoi amici dalla rubrica":
       all() -> { contacts: [{ name, phones: [] }] }. Serve il permesso; la pagina manda al server solo i numeri, senza salvarli. */
    @objc func all(_ call: CAPPluginCall) {
        if (SeevaContactsPlugin.statusObject()["granted"] as? Bool) != true {
            call.reject("Permesso rubrica mancante")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            let keys: [CNKeyDescriptor] = [
                CNContactGivenNameKey as CNKeyDescriptor,
                CNContactFamilyNameKey as CNKeyDescriptor,
                CNContactOrganizationNameKey as CNKeyDescriptor,
                CNContactPhoneNumbersKey as CNKeyDescriptor
            ]
            let request = CNContactFetchRequest(keysToFetch: keys)
            var out: [[String: Any]] = []
            do {
                try self.store.enumerateContacts(with: request) { c, stop in
                    if c.phoneNumbers.isEmpty { return }
                    var name = [c.givenName, c.familyName].filter { !$0.isEmpty }.joined(separator: " ")
                    if name.isEmpty { name = c.organizationName }
                    let phones = c.phoneNumbers.map { $0.value.stringValue }
                    out.append(["name": name, "phones": phones])
                    if out.count >= 8000 { stop.pointee = true }
                }
                call.resolve(["contacts": out])
            } catch {
                call.reject("Non riesco a leggere la rubrica")
            }
        }
    }

    @objc func search(_ call: CAPPluginCall) {
        let q = (call.getString("query") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if q.count < 2 { call.resolve(["contacts": []]); return }
        if (SeevaContactsPlugin.statusObject()["granted"] as? Bool) != true {
            call.reject("Permesso rubrica mancante")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            let keys: [CNKeyDescriptor] = [
                CNContactGivenNameKey as CNKeyDescriptor,
                CNContactFamilyNameKey as CNKeyDescriptor,
                CNContactOrganizationNameKey as CNKeyDescriptor,
                CNContactPhoneNumbersKey as CNKeyDescriptor,
                CNContactEmailAddressesKey as CNKeyDescriptor
            ]
            do {
                let found = try self.store.unifiedContacts(matching: CNContact.predicateForContacts(matchingName: q), keysToFetch: keys)
                var out: [[String: Any]] = []
                for c in found.prefix(12) {
                    out.append(SeevaContactsPlugin.describe(c))
                }
                call.resolve(["contacts": out])
            } catch {
                call.reject("Non riesco a leggere la rubrica")
            }
        }
    }

    // granted = true anche con l'accesso "limitato" di iOS 18 (rawValue 3)
    private static func statusObject() -> [String: Any] {
        let st = CNContactStore.authorizationStatus(for: .contacts)
        var name = "notDetermined"
        if st == .authorized || st.rawValue == 3 { name = "granted" }
        else if st == .denied || st == .restricted { name = "denied" }
        return ["status": name, "granted": name == "granted"]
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
