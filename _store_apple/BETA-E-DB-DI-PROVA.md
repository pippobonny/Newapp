# Beta fissa e database di prova (piano, 29/11/2026) - NIENTE e' stato creato

Obiettivo: provare le novita' (nuove build, nuove funzioni Supabase, migrazioni SQL) senza toccare i dati veri
degli utenti. Situazione oggi: URL e chiave Supabase sono scritti dentro `data.js` (righe 17-18,
progetto `kruphqdahghxuvutonae`), quindi OGNI build, anche di prova, parla col database vero.

## 1. Database di prova: due strade
- **Branch Supabase**: NON disponibile. L'organizzazione "bonny's Org" e' sul piano **Free** (controllato con
  l'API il 29/11); i branch richiedono il piano Pro (circa 25 $/mese + costo del branch). Quindi: strada 2.
- **Secondo progetto Supabase gratuito** (consigliato): il piano Free permette 2 progetti attivi. Costo 0.
  Limiti: si mette in pausa dopo 1 settimana senza uso (basta riaprirlo), niente backup automatici (non servono, sono dati finti).

## 2. Creare il secondo progetto (passi manuali di Filippo)
1. supabase.com/dashboard -> New project -> nome `seeva-test`, stessa regione (eu-west-1 / Ireland), password DB a caso (salvala).
2. Settings -> API Keys: copia **Project URL** e la chiave **publishable** (`sb_publishable_...`). Sono pubbliche come quelle vere, ma non incollarle in chat insieme a chiavi `secret`.
3. Authentication -> Providers: attiva Email; per Apple/Google servono altri client ID (anche no: per le prove basta email e password). Authentication -> URL Configuration: Site URL `https://seeva.it` oppure l'indirizzo di prova.
4. Edge Functions: servono le stesse (`create-account`, `native-push-relay`, ecc.). Vedi punto 3.
5. Secrets delle funzioni (Edge Functions -> Secrets): VAPID, RESEND_API_KEY, APNS_*, ecc. Per la prova si possono lasciare vuoti: push ed email non partiranno, ed e' meglio (cosi' non scrivi a persone vere).

## 3. Copiare lo schema dal progetto vero (senza toccarlo)
Attenzione: la cartella `App/supabase/` contiene SOLO le migrazioni recenti (7 file del 26-27/11), NON lo schema intero.
Le prime tabelle sono state create in anni/mesi diversi con migrazioni applicate dall'assistente (elenco: `list_migrations` del progetto vero, e SQL in `App/_supabase_da_pubblicare/` e `App/supabase/`).
Il modo piu' sicuro per avere lo schema completo e' un dump SOLO schema (nessun dato):
1. Installa la CLI: `npm i -g supabase` (o `npx supabase`), poi `supabase login`.
2. `supabase link --project-ref kruphqdahghxuvutonae` (chiede la password DB vera).
3. `supabase db dump --schema public -f schema_vero.sql` (solo struttura, funzioni RPC, policy RLS; niente dati).
   Se serve anche cron/pg_net: `--schema public,cron` o rifarli a mano.
4. `supabase link --project-ref <id del progetto seeva-test>` e applica: `psql "<stringa di connessione test>" -f schema_vero.sql`
   (stringa in Dashboard -> Connect, quella del progetto TEST: ricontrolla il nome prima di dare invio!).
5. Poi, in ordine, i file di `App/supabase/` gia' applicati in produzione NON vanno ripetuti se il dump e' fresco (sono gia' dentro).
6. Funzioni: per ognuna in `App/_supabase_funzioni/<nome>/` -> `supabase functions deploy <nome> --project-ref <id test>`.
7. Bucket Storage (`avatars` ecc.): ricrearli a mano (Storage -> New bucket) con le stesse impostazioni pubblico/privato.
8. Dati finti: 2-3 account di prova creati dall'app (email tipo `prova1@...`).
Non copiare mai i dati veri (privacy: nomi e email degli utenti).

## 4. Far leggere URL e chiave di prova alla build (da fare nel codice, NON ancora fatto)
Oggi sono costanti in `data.js`. Proposta (piccola, da fare quando Filippo dice ok):
- `build.mjs` (Vercel e GitHub) sostituisce due segnaposto in `data.js` con le variabili d'ambiente
  `SEEVA_SUPABASE_URL` e `SEEVA_SUPABASE_KEY`; se mancano usa i valori veri (cosi' il sito e le build di oggi non cambiano).
- Workflow: due variabili GitHub (Settings -> Secrets and variables -> Actions -> **Variables**, non sono segreti):
  `SEEVA_SUPABASE_URL_TEST` e `SEEVA_SUPABASE_KEY_TEST`. Un'esecuzione manuale (workflow_dispatch) con un'opzione
  "prova = si" le passa a `build.mjs`; il push su main continua a usare il database vero.
- Dettaglio da ricordare: anche `preconnect` negli HTML, `sw.js`, `assetlinks` e le funzioni citano l'indirizzo; quello delle funzioni
  e' derivato da `SUPABASE_URL`, quindi basta cambiare le due costanti. Il nome del pacchetto resta `it.seeva.app`: per
  avere sul telefono sia l'app vera sia quella di prova serve un secondo identificativo (es. `it.seeva.app.test`, con proprie
  chiavi push Firebase/APNs e proprio profilo Apple). Piu' semplice: usare l'app di prova come unica app sul telefono dei tester.

## 5. Beta fissa con i test dei negozi
- **iPhone, TestFlight interno** (nessuna revisione Apple, fino a 100 persone del tuo team App Store Connect):
  App Store Connect -> Utenti e accessi -> aggiungi la persona (ruolo "Marketing" basta) -> TestFlight -> Test interni -> gruppo "Beta" con build automatica.
  Ogni push su main manda gia' una build: i tester interni la ricevono da soli. (Test esterno: serve la revisione beta di Apple, link pubblico fino a 10.000.)
- **Android, test chiuso Alpha** (gia' pubblicato, solo Italia, tester via gruppo Google `seeva-tester@googlegroups.com`):
  tienilo come beta fissa: ogni nuovo `.aab` (release `play-store` su GitHub) va caricato in Play Console -> Test chiusi -> Alpha -> Crea nuova release.
  Per le prove con DB di prova valutare un secondo track (Test interno, fino a 100 tester, senza revisione) o l'APK `seeva-test.apk`.
- Regola utile: build di prova (DB test) solo da esecuzione manuale; build normale da push su main resta quella vera.

## Passi manuali di Filippo (riassunto)
1. Decidere: secondo progetto Free (si/no).
2. Creare il progetto `seeva-test` e mandarmi Project URL + chiave publishable (mai la `secret` ne' la password DB).
3. Fare `supabase login` + dump schema + applicazione al test (punto 3) oppure dirmi di guidarlo comando per comando.
4. Dirmi ok per la modifica di `build.mjs`/workflow (punto 4) e creare le due Variables su GitHub.
5. TestFlight: aggiungere i tester interni; Play Console: tenere Alpha come beta.
