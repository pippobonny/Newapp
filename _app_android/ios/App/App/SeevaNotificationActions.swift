import UIKit
import UserNotifications

/* Pulsanti "Ci sono / Non ci sono" sulle notifiche dell'iPhone (2026-11-27).
   Si registrano all'avvio (AppDelegate). La funzione native-push-relay mette
   nel messaggio Apple aps.category = "SEEVA_RSVP" (o "SEEVA_RSVP_EN" per chi
   usa l'app in inglese) quando la notifica ha rsvp:true (stessi casi dei
   pulsanti del sito/Android).
   Toccando un pulsante si apre l'app; il plugin PushNotifications di
   Capacitor passa alla pagina actionId "rsvp_yes" / "rsvp_no" e data.js apre
   l'evento con ?rsvp=yes|no, che salva la risposta (come fa gia' sw.js).
   Per togliere la funzione: cancellare questo file dal progetto e la riga
   SeevaNotificationActions.register() in AppDelegate.swift. */
enum SeevaNotificationActions {
    static func register() {
        let yesIt = UNNotificationAction(identifier: "rsvp_yes", title: "✅ Ci sono", options: [.foreground])
        let noIt = UNNotificationAction(identifier: "rsvp_no", title: "❌ Non ci sono", options: [.foreground])
        let it = UNNotificationCategory(identifier: "SEEVA_RSVP", actions: [yesIt, noIt], intentIdentifiers: [], options: [])

        let yesEn = UNNotificationAction(identifier: "rsvp_yes", title: "✅ I'm in", options: [.foreground])
        let noEn = UNNotificationAction(identifier: "rsvp_no", title: "❌ I'm out", options: [.foreground])
        let en = UNNotificationCategory(identifier: "SEEVA_RSVP_EN", actions: [yesEn, noEn], intentIdentifiers: [], options: [])

        // "Com'è andata?" (2026-12-02): Sì, fatto / No -> data.js apre l'evento con ?esito=yes|no.
        let oYesIt = UNNotificationAction(identifier: "outcome_yes", title: "✅ Sì, fatto", options: [.foreground])
        let oNoIt = UNNotificationAction(identifier: "outcome_no", title: "❌ No", options: [.foreground])
        let oIt = UNNotificationCategory(identifier: "SEEVA_OUTCOME", actions: [oYesIt, oNoIt], intentIdentifiers: [], options: [])

        let oYesEn = UNNotificationAction(identifier: "outcome_yes", title: "✅ It happened", options: [.foreground])
        let oNoEn = UNNotificationAction(identifier: "outcome_no", title: "❌ It didn't", options: [.foreground])
        let oEn = UNNotificationCategory(identifier: "SEEVA_OUTCOME_EN", actions: [oYesEn, oNoEn], intentIdentifiers: [], options: [])

        UNUserNotificationCenter.current().setNotificationCategories([it, en, oIt, oEn])
    }
}
