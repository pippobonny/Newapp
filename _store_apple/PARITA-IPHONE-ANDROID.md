# Parita' iPhone / Android (aggiornata 29/11/2026)

Legenda: SI = fatto nel codice; NO = non c'e'; DA PROVARE = scritto ma mai provato su un telefono vero.
Tutte le funzioni native usano lo stesso nome di plugin e la stessa interfaccia JS (`ios-nativo.js`, `data.js`);
dove la funzione non c'e', il plugin risponde "non disponibile" e l'app ripiega sul comportamento normale.

| Funzione | iPhone | Android | Note |
|---|---|---|---|
| Accesso con Apple | SI | non serve | Solo iPhone (obbligo Apple). |
| Accesso con Google nativo | NO (web) | SI, DA PROVARE | `SeevaGoogleSignInPlugin`; serve variabile GitHub `GOOGLE_WEB_CLIENT_ID`, senza il tasto e' nascosto. |
| Notifiche push | SI (APNs) | SI (Firebase) | `native-push-relay` manda a entrambi. |
| Pulsanti "Ci sono / Non ci sono" nella notifica | SI | NO | Android: da fare (azioni notifica FCM). |
| Pulizia notifiche + badge all'apertura | SI | NO | Android: non c'e' il badge numerico come iOS; si puo' chiudere le notifiche in barra. |
| Link seeva.it che aprono l'app | SI (universal link) | SI (App Links) | Android: `assetlinks.json` con SHA-256 Play (da verificare dopo ogni cambio chiave). |
| Aggiungi al calendario | SI (EventKit) | SI, DA PROVARE | `SeevaCalendarPlugin.java` apre il calendario di sistema (ACTION_INSERT). Ripiego su Google Calendar nel browser SOLO se l'APK e' vecchio e il plugin manca. Codice rivisto 29/11: nessun caso in cui apre Chrome con l'APK nuovo. |
| Vibrazione leggera sui tocchi | SI | SI, DA PROVARE (nuovo 29/11) | `SeevaHapticsPlugin.java`, usa `performHapticFeedback`: nessun permesso; rispetta "vibrazione al tocco" del telefono. |
| Blocco con Face ID / impronta | SI (Face ID/Touch ID) | SI, DA PROVARE (nuovo 29/11) | `SeevaBiometricPlugin.java` (androidx.biometric 1.1.0): impronta/volto o codice del telefono. Spento di base, opzione nel Profilo ("Blocca con impronta o volto"). Telefono senza blocco schermo: riga non mostrata. |
| Foglio di condivisione di sistema | SI | SI (plugin Share ufficiale/WebView) | Android usa `navigator.share` della WebView. |
| Rubrica ("chi e' gia' su seeva") | SI | NO | Android: da fare (permesso READ_CONTACTS, valutare privacy e scheda Play "Sicurezza dei dati"). |
| Widget "Il prossimo evento" | SI | NO | Android: da fare (AppWidget). |
| Elimina account (Apple 5.1.1) | SI | SI | `delete-account` (stessa funzione). |
| Segnala / Blocca contenuti | SI | SI | Funzioni web, uguali. |
| Versione | `VERSION` | `VERSION` | Un solo file, vedi `App/VERSIONE.md`. |

## Prossimi passi consigliati (facili -> difficili)
1. Provare su un Android vero: vibrazione, impronta, calendario (nuova build da GitHub Actions).
2. Azioni "Ci sono / Non ci sono" nelle notifiche Android.
3. Rubrica Android.
4. Widget Android.

## Cosa NON e' stato possibile verificare (29/11)
- Il codice Java non e' stato compilato qui (nessun Android SDK/JDK di compilazione sul PC): lo compila GitHub Actions.
  Se il workflow "APK Android" diventa rosso, guardare il log di `assembleRelease`.
