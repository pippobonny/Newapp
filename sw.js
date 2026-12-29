/* =========================================================
   seeva — service worker.
   Serve solo a ricevere/mostrare le notifiche push quando l'app non è in
   primo piano (o è chiusa): niente cache offline qui, non è il suo scopo.
   Fil, 2026-07-19.
   ========================================================= */

/* ---------- App "installata" sul telefono (Fil, 2026-10-26: "super veloce") ----------
   A ogni pubblicazione build.mjs scrive qui sotto un codice di versione e
   l'elenco dei file dell'app (pagine, script, stili, caratteri, Supabase).
   Il service worker nuovo li scarica TUTTI insieme in sottofondo; da quel
   momento le pagine si aprono dal telefono, senza aspettare la rete. Sempre
   lo stesso gruppo di file della stessa versione: mai un mix vecchio/nuovo.
   Alla pubblicazione successiva il codice cambia, il telefono se ne accorge
   da solo (questo file non va mai in cache) e scarica la versione nuova.
   Mentre si lavora in locale i segnaposto restano tali e non si usa nulla. */
var SEEVA_BUILD = '__SEEVA_BUILD__';
var SEEVA_SHELL = '__SEEVA_SHELL__';
var SHELL_ON = SEEVA_BUILD.indexOf('__') !== 0 && Array.isArray(SEEVA_SHELL);
var SHELL_CACHE = 'seeva-shell-' + SEEVA_BUILD;

self.addEventListener('install', function (event) {
  // Non aspettare che le vecchie schede si chiudano: un service worker per
  // le notifiche push deve diventare attivo subito.
  self.skipWaiting();
  if (!SHELL_ON) return;
  event.waitUntil(caches.open(SHELL_CACHE).then(function (cache) {
    return cache.addAll(SEEVA_SHELL.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).catch(function () { /* rete assente: si riproverà alla prossima apertura */ }));
});

function shellKey(url) {
  if (url.origin !== self.location.origin) return null;
  var p = url.pathname.replace(/^\//, '');
  if (p === '') p = 'index.html';
  return SEEVA_SHELL.indexOf(p) !== -1 ? p : null;
}

self.addEventListener('activate', function (event) {
  event.waitUntil(Promise.all([
    self.clients.claim(),
    // via le cache di versioni vecchie di questo file
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('seeva-') === 0 && k !== STATIC_CACHE && k !== SHELL_CACHE; }).map(function (k) { return caches.delete(k); }));
    })
  ]));
});

/* ---------- Cache per la velocità (2026-10-05) ----------
   Solo file che NON cambiano mai una volta pubblicati: i font, la libreria
   Supabase a versione fissa, le icone/immagini dell'app e le foto caricate
   (ognuna ha un nome unico). Riaprendo l'app arrivano dal telefono, senza
   rete. Le pagine, data.js, script.js e style.css NON passano da qui: si
   scaricano sempre aggiornati, così dopo un push nessuno resta con un mix di
   file vecchi e nuovi. */
var STATIC_CACHE = 'seeva-static-v3'; // v3 (2026-12-29, nuovo stile): icone, logo e immagini del sito sono cambiati con lo stesso nome file; cambiando il nome le vecchie copie vengono buttate
var MAX_CACHED = 250;

function isCacheable(url) {
  if (url.hostname === 'fonts.gstatic.com') return true;
  if (url.hostname === 'cdn.jsdelivr.net' && /@\d+\.\d+\.\d+\//.test(url.pathname)) return true; // solo versioni fisse
  if (/\.supabase\.co$/.test(url.hostname) && url.pathname.indexOf('/storage/v1/object/public/') === 0) return true;
  if (url.origin === self.location.origin && /\.(png|jpe?g|webp|gif|ico|svg|woff2?)$/i.test(url.pathname)) return true;
  return false;
}

function trimCache(cache) {
  return cache.keys().then(function (keys) {
    if (keys.length <= MAX_CACHED) return;
    return Promise.all(keys.slice(0, keys.length - MAX_CACHED).map(function (k) { return cache.delete(k); }));
  });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }

  // File dell'app: dal telefono (senza "?..."), rete solo se manca.
  var key = SHELL_ON ? shellKey(url) : null;
  if (key) {
    event.respondWith(caches.open(SHELL_CACHE).then(function (cache) {
      return cache.match(key).then(function (hit) { return hit || fetch(req); });
    }).catch(function () { return fetch(req); }));
    return;
  }

  if (!isCacheable(url)) return; // tutto il resto: rete normale, come prima

  event.respondWith(caches.open(STATIC_CACHE).then(function (cache) {
    return cache.match(req).then(function (hit) {
      // Immagini dell'app (icone, logo): possono cambiare con un push ->
      // si mostra subito quella salvata e intanto si aggiorna in sottofondo.
      if (hit && url.origin === self.location.origin) {
        fetch(req).then(function (fresh) { if (fresh && fresh.ok) cache.put(req, fresh); }).catch(function () {});
        return hit;
      }
      if (hit) return hit;
      return fetch(req).then(function (res) {
        // salva solo risposte buone (anche "opache" da altri domini: img/font)
        if (res && (res.ok || res.type === 'opaque')) {
          cache.put(req, res.clone()).then(function () { return trimCache(cache); }).catch(function () { /* spazio pieno: pazienza */ });
        }
        return res;
      });
    });
  }).catch(function () { return fetch(req); }));
});

self.addEventListener('push', function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (err) {
    // Se il payload non è JSON valido, mostriamo comunque qualcosa invece
    // di far sparire silenziosamente la notifica.
    data = { title: 'seeva', body: (event.data && event.data.text()) || '' };
  }

  var title = data.title || 'seeva';
  var options = {
    body: data.body || '',
    // "icon" e' l'immagine grande mostrata quando la notifica e' espansa
    // (a tutti gli effetti va bene anche a colori): il logo vero "sv",
    // sfondo scuro (Fil, 2026-07-19; logo/sfondo aggiornati 2026-08-24 col
    // rebranding a seeva, vedi icon-192.png).
    icon: 'icon-192.png',
    // "badge" invece e' la sagoma piccola nella barra di stato (Android):
    // il sistema la trasforma SEMPRE in una silhouette monocroma usando il
    // canale alpha del file. icon-192.png e' un PNG opaco (nessuna
    // trasparenza), per cui Android non trova nessuna sagoma da ritagliare
    // e mostra un quadratino bianco pieno. badge-96.png e' un file dedicato,
    // con sfondo trasparente e la sagoma bianca del segno "sv" ritagliata
    // dal logo vero: quella sì che Android riesce a mostrare come icona
    // nella barra di stato (Fil, 2026-07-19).
    badge: 'badge-96.png',
    data: { url: data.url || 'index.html' },
    // Una notifica per evento/tipo invece di una pila (2026-10-04): la
    // nuova sostituisce la vecchia sullo stesso evento, ma suona lo stesso.
    tag: data.tag || ((data.url || 'seeva') + '|' + title),
    renotify: true
  };

  // Pulsanti di risposta (Fil, 2026-10-03): solo se il server li chiede
  // (data.rsvp, inviti/solleciti di eventi confermati a data fissa). Chrome
  // su Android ne mostra al massimo 2, quindi Ci sono / Non ci sono; il
  // "Forse" si dà aprendo l'evento. Su iPhone i pulsanti non compaiono e
  // la notifica funziona come prima.
  if (data.rsvp) {
    options.actions = [
      // data.lang (Fil, 2026-10-07): il server manda la lingua del destinatario
      { action: 'rsvp-yes', title: data.lang === 'en' ? "✅ I'm in" : '✅ Ci sono' },
      { action: 'rsvp-no', title: data.lang === 'en' ? "❌ I'm out" : '❌ Non ci sono' }
    ];
  }

  // "Com'è andata?" all'organizzatore il giorno dopo (Fil, 2026-10-26).
  if (data.outcome) {
    options.actions = [
      { action: 'outcome-yes', title: data.lang === 'en' ? '✅ It happened' : '✅ Sì, fatto' },
      { action: 'outcome-no', title: data.lang === 'en' ? "❌ It didn't" : '❌ No' }
    ];
  }

  event.waitUntil(self.registration.showNotification(title, options));
});

/* Tocco sulla notifica (2026-10-04, Fil: "ogni tanto premi sulle notifiche
   e non si aprono"). Prima: si prendeva la prima finestra dell'app (anche
   una non controllata da questo service worker), si provava navigate() --
   che in quei casi FALLISCE in silenzio (è una Promise rifiutata, il
   try/catch non la vedeva) -- e si portava l'app in primo piano sulla
   pagina vecchia: sembrava che la notifica "non si aprisse". Ora: finestra
   in primo piano + navigate atteso davvero; se fallisce, messaggio alla
   pagina (che cambia indirizzo da sola, vedi script.js); se non c'è nessuna
   finestra, se ne apre una nuova. */
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || 'index.html';
  // Tocco su un pulsante di risposta: si apre l'evento con ?rsvp=yes|no e
  // la pagina salva la risposta da sola (vedi fondo di evento.html).
  if (event.action === 'rsvp-yes' || event.action === 'rsvp-no') {
    url += (url.indexOf('?') === -1 ? '?' : '&') + 'rsvp=' + (event.action === 'rsvp-yes' ? 'yes' : 'no');
  }
  if (event.action === 'outcome-yes' || event.action === 'outcome-no') {
    url += (url.indexOf('?') === -1 ? '?' : '&') + 'esito=' + (event.action === 'outcome-yes' ? 'yes' : 'no');
  }
  var absUrl = new URL(url, self.registration.scope).href;

  event.waitUntil((async function () {
    var clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    var sameOrigin = clientList.filter(function (c) { return c.url && c.url.indexOf(self.location.origin) === 0; });
    // Preferisci la finestra già visibile.
    sameOrigin.sort(function (a, b) {
      return (a.visibilityState === 'visible' ? 0 : 1) - (b.visibilityState === 'visible' ? 0 : 1);
    });
    var client = sameOrigin[0];
    if (client) {
      try { client = (await client.focus()) || client; } catch (err) { /* ignora */ }
      if (client.url === absUrl) return;
      try {
        if ('navigate' in client) {
          var navigated = await client.navigate(absUrl);
          if (navigated) return;
        }
      } catch (err) { /* non controllata: si passa al messaggio */ }
      try {
        client.postMessage({ type: 'seeva-navigate', url: absUrl });
        return;
      } catch (err) { /* ultima spiaggia qui sotto */ }
    }
    if (self.clients.openWindow) return self.clients.openWindow(absUrl);
  })());
});
