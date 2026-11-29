# Funzioni iPhone (27/11/2026): cosa deve fare Filippo a mano

Il codice è pronto. Finché Filippo non fa i passi qui sotto, la build "App iPhone"
resta **uguale a prima** (le parti che servono di Apple si accendono da sole solo
quando il profilo di firma le permette). Team ID 7Z77R9JHR3, app it.seeva.app.

## A. Universal link (link seeva.it che aprono l'app) e App Group (dati del widget)
1. developer.apple.com → Certificates, Identifiers & Profiles → **Identifiers** → `it.seeva.app`.
2. Spunta **Associated Domains** e **App Groups** → Save (Apple avvisa che i profili diventano non validi: è normale).
3. Identifiers → "+" → **App Groups** → descrizione "seeva", identificativo **`group.it.seeva.app`** → Register.
4. Torna su `it.seeva.app` → App Groups → Configure → spunta `group.it.seeva.app` → Save.
5. **Profiles** → apri il profilo "App Store" di it.seeva.app → Edit → Save → Download (profilo nuovo).
6. GitHub → Newapp → Settings → Secrets → Actions → aggiorna **IOS_PROFILE** con il nuovo file in base64
   (`base64 -w0 nome.mobileprovision`).
7. Il sito deve pubblicare `https://seeva.it/.well-known/apple-app-site-association` (file già nel repo,
   esce col prossimo push su main; Vercel lo serve come JSON, senza redirect).

## B. Widget "Il prossimo evento" (serve prima il punto A)
1. Identifiers → "+" → App IDs → App → descrizione "seeva widget", Bundle ID esplicito
   **`it.seeva.app.widget`** → capability **App Groups** → Register; poi Configure → `group.it.seeva.app`.
2. Profiles → "+" → **App Store Connect** (Distribution) → App ID `it.seeva.app.widget` →
   certificato "Apple Distribution" già usato → nome es. "seeva widget AppStore" → Download.
3. GitHub → Secrets → nuovo segreto **IOS_WIDGET_PROFILE** = il file in base64.
4. Al prossimo push il workflow prova a compilare il widget su una copia: se va lo mette nell'app,
   se no stampa un avviso e l'app esce lo stesso senza widget.
   Per spegnerlo: cancellare il segreto IOS_WIDGET_PROFILE.

## C. Notifiche con "Ci sono / Non ci sono"
- Nell'app è già tutto. Sul server va pubblicata la versione nuova di `native-push-relay`
  (`_supabase_funzioni/native-push-relay/index.ts`, insieme alle altre modifiche del rilascio 1.0.1).

## D. Rubrica: "chi è già su seeva"
- Applicare su Supabase `supabase/2026-11-27_rubrica_contatti_DA_APPLICARE.sql`
  (funzione `match_contact_emails`). Senza, la rubrica funziona lo stesso, ma tutti i contatti
  risultano "non ancora su seeva". Si confrontano solo le email (il telefono non è salvato su seeva).

## Cosa provare sull'iPhone (TestFlight)
- Evento → "Aggiungi al calendario": si apre il Calendario di iOS già compilato.
- Crea evento → cerca persone → "Scegli dalla rubrica" (nessuna richiesta di permesso).
- Condividi un evento: deve aprirsi il foglio di condivisione di iOS.
- Tocchi su Ci sono / Non ci sono / pulsanti grandi: piccola vibrazione.
- Profilo → "Blocca con Face ID" (spento di base): attivalo, chiudi l'app per più di 1 minuto, riaprila.
- Dopo A: tocca un link seeva.it/evento.html?id=… in WhatsApp/Note → si apre l'app sull'evento.
- Dopo B: tieni premuto sulla Home dell'iPhone → "+" → seeva → widget piccolo o medio.
- Dopo C: una notifica d'invito a data fissa, tenuta premuta, mostra "Ci sono / Non ci sono".
