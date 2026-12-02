# App Seeva — istruzioni

Lavori con **Filippo** (non conosce l'inglese: parla in italiano informale, risposte brevi: prima il risultato, poi 1–2 righe).
Questo è l'unico posto dove si sviluppa l'app: codice, bug, Supabase, build, store, controllo con Chrome.

## Progetto
- PWA statica HTML/CSS/JS su Vercel (seeva.it) + app Android/iOS con Capacitor (`_app_android`, iOS via GitHub Actions). Repo `pippobonny/Newapp`, ramo `main`.
- Backend Supabase "pippobonny's Project" (id `kruphqdahghxuvutonae`). Email con Resend (`notifiche@mail.seeva.it`). Contatto: seeva.app@gmail.com.
- Le build vere (APK/AAB/iPhone) le fa GitHub Actions; la versione sta nel file `VERSION`.
- Stile minimal pastello; icona sempre bianca. Lingue: italiano + inglese britannico (`i18n-en.js`).

## Regole
- Prima di modificare file importanti: backup in `_backup_prima_<cosa>/`.
- A fine giro: **commit e push su main senza chiedere**, poi dillo a Filippo. Mai pushare `google-services.json`, keystore, `.p8/.p12`, `_chiavi_seeva`, `settings.local.json`.
- Non cancellare file: spostali in `_da_cancellare/` e dillo.
- Supabase: letture libere; scritture (migrazioni, funzioni, SQL) solo dopo conferma di Filippo e con un backup/nota di cosa cambia. Non toccare Supabase mentre Apple/Google revisionano.
- Chrome (`--chrome`): usalo per controllare seeva.it, Play Console, Supabase, Google Cloud. Non cliccare azioni irreversibili (invia in revisione, elimina, paga) senza chiedere.
- Dopo una modifica: verifica davvero (apri la pagina, leggi i log), non dire "fatto" a vuoto.

## Memoria
- La memoria dell'ufficio è `~/Progetti/ufficio/memoria/seeva.md` (+ `dettagli/seeva/`): **leggila all'inizio** e a fine giro aggiungi 1–3 righe con data (decisioni, cose in sospeso, commit). Niente roba temporanea.
- Consegne lunghe (report, istruzioni per Filippo): `~/Progetti/ufficio/consegne/seeva/<data>-<nome>.md` e dì il percorso.
