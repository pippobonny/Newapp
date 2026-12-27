import UIKit
import Capacitor
import EventKit
import EventKitUI

/* "Aggiungi al calendario" nell'app iPhone (Fil, 2026-11-27): apre
   direttamente la schermata "Nuovo evento" del Calendario di iOS, gia'
   compilata; la persona tocca solo "Aggiungi". Stessa interfaccia del
   plugin Android (SeevaCalendar.addEvent: title, description, location,
   begin, end in millisecondi, allDay). Da iOS 17 l'editor di sistema non
   chiede nessun permesso; su iOS 15-16 si chiede il permesso una volta. */
@objc(SeevaCalendarPlugin)
public class SeevaCalendarPlugin: CAPPlugin, CAPBridgedPlugin, EKEventEditViewDelegate {
    public let identifier = "SeevaCalendarPlugin"
    public let jsName = "SeevaCalendar"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "addEvent", returnType: CAPPluginReturnPromise),
        // Sincronizza calendario (2026-12-27, ramo "calendario", NON ancora pubblicata)
        CAPPluginMethod(name: "calendarAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestCalendarAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listCalendars", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveEvent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteEvent", returnType: CAPPluginReturnPromise)
    ]

    private let store = EKEventStore()
    private var pendingCall: CAPPluginCall?

    @objc func addEvent(_ call: CAPPluginCall) {
        guard let begin = call.getDouble("begin"), let end = call.getDouble("end") else {
            call.reject("Data mancante")
            return
        }
        let allDay = call.getBool("allDay") ?? false
        let title = call.getString("title") ?? ""
        let notes = call.getString("description") ?? ""
        let location = call.getString("location") ?? ""

        DispatchQueue.main.async {
            if #available(iOS 17.0, *) {
                self.present(call, begin, end, allDay, title, notes, location)
            } else {
                self.store.requestAccess(to: .event) { granted, _ in
                    DispatchQueue.main.async {
                        if granted {
                            self.present(call, begin, end, allDay, title, notes, location)
                        } else {
                            call.reject("Permesso calendario negato")
                        }
                    }
                }
            }
        }
    }

    // ---------- Sincronizza calendario ----------
    // Con il permesso (chiesto solo quando la persona accende l'opzione in
    // Profilo) seeva elenca i calendari scrivibili e crea/aggiorna/toglie SOLO
    // gli eventi che ha creato (li ritrova per l'identificativo salvato dal JS).

    private func hasAccess() -> Bool {
        let st = EKEventStore.authorizationStatus(for: .event)
        if #available(iOS 17.0, *) { return st == .fullAccess }
        return st == .authorized
    }

    @objc func calendarAccess(_ call: CAPPluginCall) {
        call.resolve(["granted": hasAccess()])
    }

    @objc func requestCalendarAccess(_ call: CAPPluginCall) {
        if hasAccess() { call.resolve(["granted": true]); return }
        let done: (Bool) -> Void = { granted in
            DispatchQueue.main.async { call.resolve(["granted": granted]) }
        }
        if #available(iOS 17.0, *) {
            store.requestFullAccessToEvents { granted, _ in done(granted) }
        } else {
            store.requestAccess(to: .event) { granted, _ in done(granted) }
        }
    }

    private func hex(_ color: CGColor?) -> String {
        guard let c = color?.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil),
              let comp = c.components, comp.count >= 3 else { return "#888888" }
        return String(format: "#%02X%02X%02X", Int(comp[0] * 255), Int(comp[1] * 255), Int(comp[2] * 255))
    }

    @objc func listCalendars(_ call: CAPPluginCall) {
        guard hasAccess() else { call.reject("Permesso calendario mancante"); return }
        let defId = store.defaultCalendarForNewEvents?.calendarIdentifier
        let list: [[String: Any]] = store.calendars(for: .event)
            .filter { $0.allowsContentModifications }
            .map { cal in
                [
                    "id": cal.calendarIdentifier,
                    "name": cal.title,
                    "account": cal.source?.title ?? "",
                    "color": hex(cal.cgColor),
                    "primary": cal.calendarIdentifier == defId
                ]
            }
        call.resolve(["calendars": list])
    }

    /// Crea (senza "id") o aggiorna (con "id") un evento di seeva. Se l'evento con
    /// quell'id non c'e' piu' (tolto a mano dal calendario) risponde {missing:true}
    /// e NON lo ricrea: sta al JS rispettare la scelta.
    @objc func saveEvent(_ call: CAPPluginCall) {
        guard hasAccess() else { call.reject("Permesso calendario mancante"); return }
        guard let begin = call.getDouble("begin"), let end = call.getDouble("end"),
              let calId = call.getString("calendarId") else {
            call.reject("Dati mancanti")
            return
        }
        let allDay = call.getBool("allDay") ?? false
        let tentative = call.getBool("tentative") ?? false
        var event: EKEvent
        if let existing = call.getString("id"), !existing.isEmpty {
            guard let found = store.event(withIdentifier: existing) else {
                call.resolve(["missing": true])
                return
            }
            event = found
        } else {
            guard let cal = store.calendar(withIdentifier: calId), cal.allowsContentModifications else {
                call.reject("Calendario non disponibile")
                return
            }
            event = EKEvent(eventStore: store)
            event.calendar = cal
        }
        event.title = call.getString("title") ?? ""
        event.notes = call.getString("description") ?? ""
        let location = call.getString("location") ?? ""
        event.location = location.isEmpty ? nil : location
        event.isAllDay = allDay
        if allDay {
            // Dal JS arriva la mezzanotte UTC del giorno: la rimetto a mezzanotte locale.
            var utc = Calendar(identifier: .gregorian)
            utc.timeZone = TimeZone(identifier: "UTC")!
            let c = utc.dateComponents([.year, .month, .day], from: Date(timeIntervalSince1970: begin / 1000))
            let start = Calendar.current.date(from: c) ?? Date(timeIntervalSince1970: begin / 1000)
            event.startDate = start
            event.endDate = start
        } else {
            event.startDate = Date(timeIntervalSince1970: begin / 1000)
            event.endDate = Date(timeIntervalSince1970: end / 1000)
        }
        event.availability = tentative ? .tentative : .busy
        do {
            try store.save(event, span: .thisEvent, commit: true)
            call.resolve(["id": event.eventIdentifier ?? ""])
        } catch {
            call.reject("Non riesco a salvare nel calendario")
        }
    }

    @objc func deleteEvent(_ call: CAPPluginCall) {
        guard hasAccess() else { call.reject("Permesso calendario mancante"); return }
        guard let id = call.getString("id"), !id.isEmpty, let ev = store.event(withIdentifier: id) else {
            call.resolve()
            return
        }
        do {
            try store.remove(ev, span: .thisEvent, commit: true)
            call.resolve()
        } catch {
            call.reject("Non riesco a togliere l'evento dal calendario")
        }
    }

    private func present(_ call: CAPPluginCall, _ begin: Double, _ end: Double, _ allDay: Bool,
                         _ title: String, _ notes: String, _ location: String) {
        guard let vc = self.bridge?.viewController else {
            call.reject("Schermata non disponibile")
            return
        }
        let event = EKEvent(eventStore: store)
        event.title = title
        event.notes = notes
        if !location.isEmpty { event.location = location }
        event.isAllDay = allDay
        if allDay {
            // Dal JS arriva la mezzanotte UTC del giorno: la rimetto a mezzanotte locale.
            var utc = Calendar(identifier: .gregorian)
            utc.timeZone = TimeZone(identifier: "UTC")!
            let c = utc.dateComponents([.year, .month, .day], from: Date(timeIntervalSince1970: begin / 1000))
            let local = Calendar.current
            let start = local.date(from: c) ?? Date(timeIntervalSince1970: begin / 1000)
            event.startDate = start
            event.endDate = start
        } else {
            event.startDate = Date(timeIntervalSince1970: begin / 1000)
            event.endDate = Date(timeIntervalSince1970: end / 1000)
        }
        event.calendar = store.defaultCalendarForNewEvents

        let editor = EKEventEditViewController()
        editor.eventStore = store
        editor.event = event
        editor.editViewDelegate = self
        pendingCall = call
        vc.present(editor, animated: true)
    }

    public func eventEditViewController(_ controller: EKEventEditViewController,
                                        didCompleteWith action: EKEventEditViewAction) {
        controller.dismiss(animated: true) {
            self.pendingCall?.resolve(["saved": action == .saved])
            self.pendingCall = nil
        }
    }
}

/* Il plugin viene registrato in SeevaViewController (SceneDelegate.swift). */
