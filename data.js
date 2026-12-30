/* =========================================================
   seeva — livello dati.
   Ora parla con Supabase (Postgres reale) invece che con localStorage:
   eventi, liste amici, partecipanti sono condivisi davvero tra chi apre
   il link. Login/password passano dal vero Supabase Auth (auth.users), non
   più da una tabella fatta in casa: creazione account via Edge Function
   "create-account" (Admin API), login via supabase.auth.signInWithPassword().
   La tabella "accounts" resta il profilo pubblico (username, nome, avatar…),
   raggiungibile solo da get_own_account/update_account (SECURITY DEFINER,
   usano auth.uid() — mai un id passato dal client).
   Serve un browser che supporti async/await (qualunque browser moderno).
   ========================================================= */

/* Icone a linea (al posto delle emoji) — qui perche' data.js si carica PRIMA di evento.js (in script.js la funzione arrivava troppo tardi e la pagina evento restava a caricare): SeevaIco('bell', 18) -> <svg> che prende il colore del testo */
window.SeevaIco = function (name, size) {
  var P = {"megaphone": "<path d=\"M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z\"/><path d=\"M15.5 8.5a5 5 0 0 1 0 7\"/><path d=\"M18.5 5.5a9 9 0 0 1 0 13\"/>", "bell": "<path d=\"M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9\"/><path d=\"M10.3 21a1.9 1.9 0 0 0 3.4 0\"/>", "chat": "<path d=\"M21 12a8 8 0 0 1-11.6 7.1L3 20.5l1.5-4.9A8 8 0 1 1 21 12z\"/>", "tap": "<path d=\"M9 11V5a2 2 0 0 1 4 0v6\"/><path d=\"M13 10.5a2 2 0 0 1 4 .5v3.5a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L3.5 14a1.7 1.7 0 0 1 2.7-2L9 14.5\"/>", "wallet": "<rect x=\"3\" y=\"6\" width=\"18\" height=\"14\" rx=\"3\"/><path d=\"M3 10h18\"/><circle cx=\"16.5\" cy=\"15\" r=\"1\"/>", "bag": "<path d=\"M8 8V6a4 4 0 0 1 8 0v2\"/><rect x=\"4\" y=\"8\" width=\"16\" height=\"13\" rx=\"3\"/><rect x=\"9\" y=\"8\" width=\"6\" height=\"4\" rx=\"1\"/>", "camera": "<path d=\"M4 8h3l1.6-2.5h6.8L17 8h3a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a1 1 0 0 1 1-1z\"/><circle cx=\"12\" cy=\"13.5\" r=\"3.5\"/>", "image": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"3\"/><circle cx=\"9\" cy=\"10\" r=\"1.7\"/><path d=\"M21 16l-5-5L5 20\"/>", "warn": "<path d=\"M12 3.5l9.5 16.5h-19z\"/><path d=\"M12 10v4.5\"/><path d=\"M12 17.5v.01\"/>", "receipt": "<path d=\"M6 3h12v18l-3-2-3 2-3-2-3 2z\"/><path d=\"M9 8h6M9 12h6\"/>", "lock": "<rect x=\"5\" y=\"11\" width=\"14\" height=\"10\" rx=\"2.5\"/><path d=\"M8 11V8a4 4 0 0 1 8 0v3\"/>"};
  var n = size || 18;
  return '<svg class="sv-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="' + n + '" height="' + n + '" aria-hidden="true">' + (P[name] || '') + '</svg>';
};


(function (global) {

  var T = function (it, vars) { return window.t ? window.t(it, vars) : String(it).replace(/\{(\w+)\}/g, function (m, k) { return vars && k in vars ? vars[k] : m; }); };
  var SUPABASE_URL = 'https://kruphqdahghxuvutonae.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_WU-op4b5mEoqOZpzOYFSaA_P5ElM1y_';
  var supabase = global.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  /* Dominio vero dell'app (Fil, 2026-07-20): qualunque link che ESCE
     dall'app (condividi evento, redirect dopo login Google, email...) deve
     puntare sempre qui, MAI a window.location.origin/.href. Chi ha ancora
     un segnalibro/PWA installata dal vecchio link Vercel
     (test-livid-eight-13.vercel.app, o simili) continuerebbe a generare e
     spedire in giro link su quel dominio vecchio altrimenti — è proprio
     quello che stava succedendo (link "Condividi" copiati mentre si era
     ancora sul vecchio dominio). Vale anche per l'app installata sul
     telefono: se non è stata reinstallata da seeva.it, resta puntata al
     vecchio indirizzo finché non viene tolta e rimessa da qui.
     Rebranding nduma -> seeva (Fil, 2026-08-24): dominio nuovo collegato
     su Vercel e aggiunto alla allowlist "Redirect URLs" di Supabase. */
  var SITE_URL = 'https://seeva.it';

  /* Fil, 2026-07-19: bug osservato da Virginia — modifica un evento, preme
     "Conferma", riceve "non sono riuscito a salvare", preme di nuovo e va
     tutto bene. Causa quasi certa: Safari su iOS sospende i timer delle
     schede in background (o quando lo schermo si blocca), quindi il timer
     di auto-refresh del token di supabase-js non parte mentre il telefono
     è "addormentato". Il primo tap dopo la ripresa parte con un token
     scaduto e fallisce; il secondo funziona perché nel frattempo il client
     se n'è accorto e ha rinnovato la sessione da solo. Qui forziamo un
     controllo (e se serve un refresh) ogni volta che la pagina torna
     visibile, così il token è già buono PRIMA che l'utente tocchi
     "Conferma" — invece di scoprirlo a metà del salvataggio. */
  if (global.document) {
    global.document.addEventListener('visibilitychange', function () {
      if (global.document.visibilityState === 'visible') {
        supabase.auth.getSession().catch(function () { /* ignora: se fallisce qui, fallirà (e si vedrà) sulla prossima azione reale */ });
      }
    });
  }

  /* Refresh automatico "silenzioso" (Fil, 2026-07-21): prima bisognava
     ricaricare la pagina a mano per vedere un evento nuovo o una notifica
     arrivata mentre l'app era già aperta. Le pagine che mostrano eventi/
     notifiche chiamano questa funzione passando la propria funzione di
     ricarica+ridisegno (già usata anche al primo caricamento). Ricontrolla
     ogni intervalMs, ma SOLO a scheda visibile — inutile e costoso farlo in
     background — più un controllo extra appena la scheda torna visibile
     dopo essere stata in pausa, stessa idea del controllo sessione qui
     sopra. Ritorna una funzione per fermarlo, per ora non usata da nessuna
     pagina ma comoda da avere pronta. */
  function startAutoRefresh(reload, intervalMs) {
    intervalMs = intervalMs || 30000;
    if (!global.document) return function () {};

    var paused = false;
    var timer = global.setInterval(function () {
      if (!paused && global.document.visibilityState === 'visible') reload();
    }, intervalMs);

    function onVisible() {
      if (!paused && global.document.visibilityState === 'visible') reload();
    }
    global.document.addEventListener('visibilitychange', onVisible);

    function stopAutoRefresh() {
      global.clearInterval(timer);
      global.document.removeEventListener('visibilitychange', onVisible);
    }
    // pagine "vive" (router SPA): in pausa mentre la pagina e' nascosta, e al ritorno un giro di dati freschi subito
    stopAutoRefresh.pause = function () { paused = true; };
    stopAutoRefresh.resume = function () { if (!paused) return; paused = false; try { reload(); } catch (err) { /* ignora */ } };
    return stopAutoRefresh;
  }

  /* Riprova UNA volta un'operazione che scrive su Supabase se il primo
     tentativo fallisce per token scaduto (messaggio "JWT expired" o "invalid
     JWT", o errore di rete generico durante il ripristino sessione) — stesso
     scenario di sopra, ma come rete di sicurezza per il caso in cui il tap
     arrivi prima che il controllo su visibilitychange sia riuscito a finire.
     NON riprova per errori "veri" (validazione, permessi, dati mancanti):
     solo per la sotto-stringa che indica un problema di token/sessione. */
  function isAuthTokenError(err) {
    var msg = ((err && err.message) || '').toLowerCase();
    return msg.indexOf('jwt') !== -1 || msg.indexOf('token') !== -1 || msg.indexOf('session') !== -1 || msg.indexOf('401') !== -1;
  }

  async function withAuthRetry(fn) {
    try {
      return await fn();
    } catch (err) {
      if (!isAuthTokenError(err)) throw err;
      try {
        await supabase.auth.getSession();
      } catch (refreshErr) { /* ignora, si tenta comunque il retry */ }
      return await fn();
    }
  }

  /* Chiave per Google Maps (Places Autocomplete, usata da crea.html per il
     campo posizione). È normale che sia visibile qui: le chiavi Maps sono
     fatte per stare lato client, e si proteggono restringendo i referrer
     HTTP consentiti dalla Google Cloud Console, non tenendole segrete.
     Finché resta vuota, il campo posizione si disattiva da solo (vedi
     crea.html) invece di rompersi. */
  var GOOGLE_MAPS_API_KEY = 'AIzaSyA-Dqpaibe7YoqOQaS9nefzQ7OESoHLTbo';

  /* Chiave pubblica VAPID per le notifiche push: come per Maps sopra, è
     normale che stia qui — è la chiave PUBBLICA (il browser la usa per
     dire al push service, es. FCM/Mozilla, "le notifiche per questa
     iscrizione le manderà solo chi ha la chiave privata corrispondente").
     La chiave privata vera sta solo lato server (secret dell'Edge
     Function), mai nel client. */
  var VAPID_PUBLIC_KEY = 'BHIjeQlnFINP3HzXZXfVkp8fNdvjmAuNovD2xtVcKYayTQkPtD8qXSGxlQn1IZyFf_gsUg5dTG7jiZvoWJPQfDk';

  var GUEST_KEY = 'seeva:guestName';
  var ACCOUNT_KEY = 'seeva:account'; // cache locale minima: { id, username, avatarUrl }, mai la password
  var GUEST_LOCK_KEY = 'seeva:guestLock'; // { type: 'event'|'list', id, name?, ownerName? }

  /* ---------- utility di base ---------- */

  function readJSON(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (err) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (err) {
      /* localStorage non disponibile (es. modalità privata): pazienza, si perde solo la persistenza locale */
    }
  }

  function formatDateLabel(dateISO) {
    try {
      var d = new Date(dateISO + 'T00:00:00');
      var withDay = d.toLocaleDateString(window.SeevaI18n ? SeevaI18n.locale() : 'it-IT', { weekday: 'short', day: 'numeric', month: 'long' });
      return withDay.charAt(0).toUpperCase() + withDay.slice(1);
    } catch (err) {
      return dateISO;
    }
  }

  function shortDateLabel(dateISO) {
    try {
      var d = new Date(dateISO + 'T00:00:00');
      return d.toLocaleDateString(window.SeevaI18n ? SeevaI18n.locale() : 'it-IT', { day: 'numeric', month: 'long' });
    } catch (err) {
      return dateISO;
    }
  }

  // "oggi"/"domani"/"tra N giorni" a partire da una data ISO (Fil,
  // 2026-08-24, per il promemoria "prossimo evento" nel badge presenza di
  // Home): stesso spirito di timeAgo in notifiche.html ma al contrario,
  // verso il futuro. Mezzanotte-a-mezzanotte, non ore esatte — un evento
  // stasera resta "oggi" anche se sono già le 23.
  function daysUntilLabel(dateISO) {
    try {
      var today = new Date(); today.setHours(0, 0, 0, 0);
      var target = new Date(dateISO + 'T00:00:00');
      var diffDays = Math.round((target - today) / 86400000);
      if (diffDays <= 0) return 'oggi';
      if (diffDays === 1) return 'domani';
      return 'tra ' + diffDays + ' giorni';
    } catch (err) {
      return '';
    }
  }

  // "19:00:00" (come arriva dal DB) -> "19:00". Torna null se non c'è
  // orario, così chi la usa può decidere da solo cosa scrivere in quel caso
  // (Fil, 2026-07-20).
  function formatTimeLabel(eventTime) {
    if (!eventTime) return null;
    return String(eventTime).slice(0, 5);
  }

  // Data completa di orario per il riepilogo di un evento confermato (Fil,
  // 2026-07-20): "Sab 25 luglio · ore 19:00", o solo la data se l'evento
  // non ha un orario impostato.
  function formatDateTimeLabel(dateISO, eventTime) {
    var timeLabel = formatTimeLabel(eventTime);
    return formatDateLabel(dateISO) + (timeLabel ? ' · ore ' + timeLabel : '');
  }

  function icsPad2(n) { return (n < 10 ? '0' : '') + n; }

  // Caratteri speciali del formato iCalendar (RFC 5545): backslash, punto e
  // virgola, virgola e a capo vanno "scappati" col backslash, altrimenti il
  // file risulta invalido per chi lo importa.
  function icsEscape(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\n/g, '\\n');
  }

  function icsDateStamp() {
    var d = new Date();
    return d.getUTCFullYear() + icsPad2(d.getUTCMonth() + 1) + icsPad2(d.getUTCDate()) + 'T'
      + icsPad2(d.getUTCHours()) + icsPad2(d.getUTCMinutes()) + icsPad2(d.getUTCSeconds()) + 'Z';
  }

  /* Genera un file .ics (iCalendar -- standard universale, lo capiscono sia
     Calendario di Apple sia Google Calendar) per aggiungere un evento
     confermato al calendario del telefono (Fil, 2026-07-20). Con un orario
     salvato (event.eventTime) l'evento sul calendario ha quell'ora precisa,
     un'ora di durata di default (non essendoci un orario di fine salvato in
     seeva); senza orario diventa un evento "tutto il giorno". L'orario è
     scritto "flottante" (senza fuso orario/Z): i calendari lo leggono come
     ora locale del dispositivo che lo apre, che è esattamente quello che
     serve qui (nessuna gestione fusi orari: tutti gli utenti sono in
     Italia). */
  function buildEventICS(event, dateISO) {
    var datePart = dateISO.replace(/-/g, '');
    var timeLabel = formatTimeLabel(event.eventTime);

    var dtLines;
    if (timeLabel) {
      var hm = timeLabel.split(':');
      var startHour = Number(hm[0]), startMin = Number(hm[1]);
      var dtStart = datePart + 'T' + icsPad2(startHour) + icsPad2(startMin) + '00';

      var endDate = new Date(
        Number(dateISO.slice(0, 4)), Number(dateISO.slice(5, 7)) - 1, Number(dateISO.slice(8, 10)),
        startHour, startMin
      );
      endDate.setHours(endDate.getHours() + 1);
      var dtEnd = endDate.getFullYear() + icsPad2(endDate.getMonth() + 1) + icsPad2(endDate.getDate())
        + 'T' + icsPad2(endDate.getHours()) + icsPad2(endDate.getMinutes()) + '00';

      dtLines = ['DTSTART:' + dtStart, 'DTEND:' + dtEnd];
    } else {
      var nextDay = new Date(dateISO + 'T00:00:00');
      nextDay.setDate(nextDay.getDate() + 1);
      var nextDayPart = nextDay.getFullYear() + icsPad2(nextDay.getMonth() + 1) + icsPad2(nextDay.getDate());
      dtLines = ['DTSTART;VALUE=DATE:' + datePart, 'DTEND;VALUE=DATE:' + nextDayPart];
    }

    var descriptionParts = [];
    if (event.description) descriptionParts.push(event.description);
    descriptionParts.push(T('Dettagli su seeva: {url}', { url: SITE_URL + '/evento.html?id=' + event.id }));

    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//seeva//IT', 'BEGIN:VEVENT']
      .concat(['UID:' + event.id + '@seeva.it', 'DTSTAMP:' + icsDateStamp()])
      .concat(dtLines)
      .concat([
        'SUMMARY:' + icsEscape(event.name),
        (function () { var loc = resolveEventLocation(event); return loc.address ? 'LOCATION:' + icsEscape(loc.address) : null; })(),
        'DESCRIPTION:' + icsEscape(descriptionParts.join('\n\n'))
      ].filter(function (l) { return l !== null; }))
      .concat(['END:VEVENT', 'END:VCALENDAR']);

    return lines.join('\r\n');
  }

  /* Indirizzo vero del calendario (Edge Function event-ics, 2026-10-04):
     su iPhone è l'unico modo affidabile per far comparire "Aggiungi a
     Calendario" — il file creato al volo nel browser lì non si apre. */
  function eventIcsUrl(event, dateISO) {
    return SUPABASE_URL + '/functions/v1/event-ics?id=' + encodeURIComponent(event.id) + (window.SeevaI18n && SeevaI18n.lang === 'en' ? '&lang=en' : '')
      + (dateISO ? '&date=' + encodeURIComponent(dateISO) : '');
  }

  /* "Aggiungi al calendario" dentro l'app Android (Fil, 2026-10-31): nella
     WebView il download del .ics non fa niente. Il plugin nativo
     SeevaCalendar (SeevaCalendarPlugin.java) apre la schermata "nuovo
     evento" del calendario del telefono già compilata. Torna true se è
     andata, false se non siamo nell'app Android (o il plugin non c'è,
     es. APK vecchio) -> si usa il vecchio metodo. */
  var calendarPluginRef = null;
  function nativeCalendarPlugin() {
    var C = global.Capacitor;
    if (!isNativeApp() || !C || typeof C.getPlatform !== 'function' || (C.getPlatform() !== 'android' && C.getPlatform() !== 'ios')) return null;
    // 2026-11-25: niente controllo isPluginAvailable (non è chiaro perché desse
    // falso con il plugin dentro): si prova a chiamarlo, e solo se
    // risponde "non implementato" si passa al ripiego Google Calendar.
    if (!calendarPluginRef) {
      if (typeof C.registerPlugin === 'function') calendarPluginRef = C.registerPlugin('SeevaCalendar');
      // 2026-11-27: nell'app iPhone window.Capacitor non ha registerPlugin (vedi
      // appleSignInPlugin): si passa da Capacitor.Plugins o nativePromise.
      else if (C.Plugins && C.Plugins.SeevaCalendar && typeof C.Plugins.SeevaCalendar.addEvent === 'function') calendarPluginRef = C.Plugins.SeevaCalendar;
      else if (typeof C.nativePromise === 'function') calendarPluginRef = { addEvent: function (o) { return global.Capacitor.nativePromise('SeevaCalendar', 'addEvent', o); } };
      else return null;
    }
    return calendarPluginRef;
  }
  // 2026-11-25: se l'APK installato è vecchio (senza il plugin SeevaCalendar)
  // il pulsante cadeva nel download del .ics, che nella WebView non fa nulla
  // ("file scaricato, aprilo..."). Ora, nell'app Android, senza plugin si apre
  // il link "nuovo evento" di Google Calendar (si apre fuori dall'app).
  function googleCalendarUrl(event, dateISO, timeLabel) {
    var y = Number(dateISO.slice(0, 4)), m = Number(dateISO.slice(5, 7)) - 1, d = Number(dateISO.slice(8, 10));
    function p2(n) { return ('0' + n).slice(-2); }
    function ymd(dt) { return dt.getFullYear() + p2(dt.getMonth() + 1) + p2(dt.getDate()); }
    var dates;
    if (timeLabel) {
      var hm = timeLabel.split(':');
      var b = new Date(y, m, d, Number(hm[0]), Number(hm[1]));
      var e = new Date(b.getTime() + 3600000);
      dates = ymd(b) + 'T' + p2(b.getHours()) + p2(b.getMinutes()) + '00/' + ymd(e) + 'T' + p2(e.getHours()) + p2(e.getMinutes()) + '00';
    } else {
      dates = ymd(new Date(y, m, d)) + '/' + ymd(new Date(y, m, d + 1));
    }
    var loc = resolveEventLocation(event);
    var details = (event.description ? event.description + '\n\n' : '') + T('Dettagli su seeva: {url}', { url: SITE_URL + '/evento.html?id=' + event.id });
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE'
      + '&text=' + encodeURIComponent(event.name || '')
      + '&dates=' + dates
      + '&details=' + encodeURIComponent(details)
      + '&location=' + encodeURIComponent((loc && loc.address) || '');
  }
  async function addToNativeCalendar(event, dateISO) {
    var P = nativeCalendarPlugin();
    var C0 = global.Capacitor;
    if (!P) {
      if (isNativeApp() && C0 && typeof C0.getPlatform === 'function' && C0.getPlatform() === 'android') {
        global.open(googleCalendarUrl(event, dateISO, formatTimeLabel(event.eventTime)), '_blank');
        return true;
      }
      return false;
    }
    var y = Number(dateISO.slice(0, 4)), m = Number(dateISO.slice(5, 7)) - 1, d = Number(dateISO.slice(8, 10));
    var timeLabel = formatTimeLabel(event.eventTime);
    var begin, end, allDay = !timeLabel;
    if (timeLabel) {
      var hm = timeLabel.split(':');
      // Ora locale del telefono, un'ora di durata (come il file .ics).
      begin = new Date(y, m, d, Number(hm[0]), Number(hm[1])).getTime();
      end = begin + 3600000;
    } else {
      // "Tutto il giorno": Android vuole la mezzanotte UTC.
      begin = Date.UTC(y, m, d);
      end = Date.UTC(y, m, d + 1);
    }
    var descriptionParts = [];
    if (event.description) descriptionParts.push(event.description);
    descriptionParts.push(T('Dettagli su seeva: {url}', { url: SITE_URL + '/evento.html?id=' + event.id }));
    var loc = resolveEventLocation(event);
    try {
      await P.addEvent({
        title: event.name || '',
        description: descriptionParts.join('\n\n'),
        location: (loc && loc.address) || '',
        begin: begin,
        end: end,
        allDay: allDay
      });
    } catch (err) {
      var msg = String((err && (err.code || err.message)) || err).toLowerCase();
      if (msg.indexOf('unimplemented') !== -1 || msg.indexOf('not implemented') !== -1 || msg.indexOf('not available') !== -1 || msg.indexOf('not found') !== -1) {
        // iPhone: senza plugin si torna al vecchio metodo (.ics), non a Google Calendar.
        // iPhone: niente piu' ripiego silenzioso, si mostra il motivo vero (toast in evento.js).
        if (global.Capacitor.getPlatform() === 'ios') throw new Error('Plugin calendario iPhone non registrato: ' + msg);
        global.open(googleCalendarUrl(event, dateISO, timeLabel), '_blank');
        return true;
      }
      if (global.Capacitor && global.Capacitor.getPlatform && global.Capacitor.getPlatform() === 'ios') throw new Error('Calendario iPhone: ' + msg);
      throw err;
    }
    return true;
  }

  /* ====================================================================
     SINCRONIZZA CALENDARIO (2026-12-27, ramo "calendario", NON pubblicata)
     Solo nell'app Android/iPhone (il sito non puo' scrivere nel calendario).
     In Profilo la persona sceglie il calendario del telefono (Google, Samsung,
     Apple, Outlook...) e se vuole anche gli eventi ancora "in forse".
     - confermati: titolo normale; in forse: "(forse) Nome", libero/provvisorio.
     - si aggiornano/spostano/tolgono da soli ogni volta che si apre la Home.
     - seeva tocca SOLO gli eventi che ha creato (si ricorda l'id di ognuno);
       se la persona ne toglie uno a mano dal calendario, non lo rimette.
     Impostazioni e mappa evento->id calendario stanno nel telefono (localStorage),
     per account: niente su Supabase. ==================================== */
  function calCall(method, opts) {
    var P = nativeCalendarPlugin();
    if (!P) return Promise.reject(new Error('unavailable'));
    if (typeof P[method] === 'function') return P[method](opts || {});
    var C = global.Capacitor;
    if (C && typeof C.nativePromise === 'function') return C.nativePromise('SeevaCalendar', method, opts || {});
    return Promise.reject(new Error('unimplemented'));
  }
  function calSyncAccountId() { var a = getAccount(); return a && a.id ? a.id : null; }
  function calCfgKey() { var id = calSyncAccountId(); return id ? 'seeva:calSync:' + id : null; }
  function calMapKey() { var id = calSyncAccountId(); return id ? 'seeva:calMap:' + id : null; }
  function calSyncGetConfig() {
    var k = calCfgKey(); if (!k) return null;
    try { return JSON.parse(global.localStorage.getItem(k) || 'null'); } catch (e) { return null; }
  }
  function calSyncSetConfig(cfg) {
    var k = calCfgKey(); if (!k) return;
    try { if (cfg) global.localStorage.setItem(k, JSON.stringify(cfg)); else global.localStorage.removeItem(k); } catch (e) { /* ignora */ }
  }
  function calMapLoad() {
    var k = calMapKey(); if (!k) return {};
    try { return JSON.parse(global.localStorage.getItem(k) || '{}') || {}; } catch (e) { return {}; }
  }
  function calMapSave(m) {
    var k = calMapKey(); if (!k) return;
    try { global.localStorage.setItem(k, JSON.stringify(m)); } catch (e) { /* ignora */ }
  }
  /* true solo nell'app con il plugin aggiornato (un APK/IPA vecchio risponde "non implementato") */
  async function calSyncAvailable() {
    if (!nativeCalendarPlugin() || !calSyncAccountId()) return false;
    try { await calCall('calendarAccess'); return true; } catch (e) { return false; }
  }
  async function calSyncRequestAccessCheck() {
    var r = await calCall('calendarAccess');
    return !!(r && r.granted);
  }
  async function calSyncRequestAccess() {
    var r = await calCall('requestCalendarAccess');
    return !!(r && r.granted);
  }
  async function calSyncListCalendars() {
    var r = await calCall('listCalendars');
    return (r && r.calendars) || [];
  }
  function calTimes(event, dateISO) {
    var y = Number(dateISO.slice(0, 4)), m = Number(dateISO.slice(5, 7)) - 1, d = Number(dateISO.slice(8, 10));
    var timeLabel = formatTimeLabel(event.eventTime);
    if (timeLabel) {
      var hm = timeLabel.split(':');
      var begin = new Date(y, m, d, Number(hm[0]), Number(hm[1])).getTime();
      return { begin: begin, end: begin + 3600000, allDay: false };
    }
    return { begin: Date.UTC(y, m, d), end: Date.UTC(y, m, d + 1), allDay: true };
  }
  /* Cosa dovrebbe esserci nel calendario, dato l'elenco eventi della Home. */
  function calSyncDesired(events, withTentative) {
    var mine = classifyMyEvents(events);
    var today = localTodayISO();
    var out = [];
    function add(kind, ev, dateISO) {
      if (!dateISO || dateISO < today) return;
      var t = calTimes(ev, dateISO);
      var loc = resolveEventLocation(ev);
      var tentative = kind === 't';
      var desc = [];
      if (tentative) desc.push(T('Non ancora confermato: la data può cambiare.'));
      if (ev.description) desc.push(ev.description);
      desc.push(T('Dettagli su seeva: {url}', { url: SITE_URL + '/evento.html?id=' + ev.id }));
      var item = {
        key: kind + '|' + ev.id + (tentative ? '|' + dateISO : ''),
        title: (tentative ? T('(forse)') + ' ' : '') + (ev.name || ''),
        description: desc.join('\n\n'),
        location: (loc && loc.address) || '',
        begin: t.begin, end: t.end, allDay: t.allDay, tentative: tentative
      };
      item.sig = [item.title, item.description, item.location, item.begin, item.end, item.tentative ? 1 : 0].join('␟');
      out.push(item);
    }
    mine.agenda.forEach(function (it) {
      var confirmed = it.info.status === 'done' && it.myKey !== 'maybe';
      if (confirmed) add('c', it.event, it.dateISO);
      else if (withTentative) add('t', it.event, it.dateISO);
    });
    if (withTentative) {
      mine.undecided.forEach(function (it) {
        var opts = (it.event.dateOptions || []).slice().sort(function (a, b) { return a.dateISO < b.dateISO ? -1 : 1; });
        var picked = it.myKey === 'voted'
          ? opts.filter(function (o) { return (it.myDateIds || []).indexOf(o.id) !== -1; })
          : (it.isOrg ? opts : []);
        picked.slice(0, 4).forEach(function (o) { add('t', it.event, o.dateISO); });
      });
    }
    return out;
  }
  var calSyncRunning = false;
  /* Allinea il calendario. "events" = elenco eventi gia' caricato dalla Home. */
  async function calSyncRun(events) {
    var cfg = calSyncGetConfig();
    if (!cfg || !cfg.on || !cfg.calId || calSyncRunning || !Array.isArray(events)) return { skipped: true };
    calSyncRunning = true;
    var res = { added: 0, updated: 0, removed: 0, errors: 0 };
    try {
      var acc = await calCall('calendarAccess');
      if (!acc || !acc.granted) { cfg.needsPermission = true; calSyncSetConfig(cfg); return { skipped: true, needsPermission: true }; }
      if (cfg.needsPermission) { cfg.needsPermission = false; calSyncSetConfig(cfg); }
      var desired = calSyncDesired(events, !!cfg.tentative);
      var want = {};
      desired.forEach(function (d) { want[d.key] = d; });
      var map = calMapLoad();
      // 1) toglie cio' che non serve piu' (annullato, non ci vai piu', in forse disattivato...)
      //    Con lista vuota non si toglie nulla: potrebbe essere un caricamento andato storto.
      if (events.length) {
        for (var k in map) {
          if (!Object.prototype.hasOwnProperty.call(map, k) || want[k]) continue;
          try { if (map[k] && map[k].id) await calCall('deleteEvent', { id: map[k].id }); delete map[k]; res.removed++; }
          catch (e) { res.errors++; }
        }
        calMapSave(map);
      }
      // 2) crea / aggiorna
      for (var i = 0; i < desired.length; i++) {
        var d = desired[i], m = map[d.key];
        if (m && m.gone) continue;                 // l'hai tolto tu dal calendario: non lo rimetto
        if (m && m.sig === d.sig) continue;        // gia' a posto
        try {
          var r = await calCall('saveEvent', {
            calendarId: cfg.calId, id: m ? m.id : undefined,
            title: d.title, description: d.description, location: d.location,
            begin: d.begin, end: d.end, allDay: d.allDay, tentative: d.tentative
          });
          if (r && r.missing) map[d.key] = { gone: true };
          else if (r && r.id) { map[d.key] = { id: String(r.id), sig: d.sig }; if (m) res.updated++; else res.added++; }
        } catch (e) { res.errors++; }
        calMapSave(map);
      }
      cfg.lastRun = Date.now(); cfg.lastErrors = res.errors;
      calSyncSetConfig(cfg);
    } catch (e) {
      res.errors++;
    } finally { calSyncRunning = false; }
    return res;
  }
  /* Toglie dal calendario tutto cio' che seeva ci aveva messo (spegnendo o cambiando calendario). */
  async function calSyncRemoveAll() {
    var map = calMapLoad(), removed = 0;
    for (var k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      try { if (map[k] && map[k].id) await calCall('deleteEvent', { id: map[k].id }); removed++; } catch (e) { /* ignora */ }
    }
    calMapSave({});
    return removed;
  }

  function isIOS() {
    var ua = (global.navigator && global.navigator.userAgent) || '';
    return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && global.navigator.maxTouchPoints > 1);
  }

  function escapeHTML(str) {
    var div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  /* Traduce gli errori tecnici (Postgres/PostgREST/rete/JS) in un messaggio
     comprensibile, usata ovunque un errore finisce mostrato a schermo.
     La maggior parte dei "throw new Error(...)" scritti a mano in questo
     file (loginAccount: "Email o password non corretti", throwSupabaseError
     per l'account orfano, i messaggi delle Edge Function via
     extractFunctionErrorMessage — quelli sono testo italiano scritto da noi,
     non "Invalid login credentials" grezzo di Supabase) sono GIÀ
     comprensibili così come sono: per questo la funzione fa "pass-through"
     di default e sostituisce il messaggio solo se riconosce pattern
     davvero tecnici (Postgres/PostgREST, errori JS tipo "is not a
     function", risposte di rete). Ampliata 2026-08-24 (prima toccava solo
     4-5 pattern e usava un fallback generico anche per messaggi già buoni,
     su richiesta di Fil "ripulisci pure tutto, non voglio errore") per
     coprire anche i ~30 punti "riprova" (salva/elimina/conferma) oltre ai
     5 caricamenti a pagina intera del giro precedente. */
  function friendlyErrorMessage(err, fallback) {
    var raw = (err && err.message) || '';
    var msg = raw.toLowerCase();
    if (!msg) return fallback || 'problema imprevisto';
    if (msg.indexOf('invalid input syntax') !== -1) return 'il link non è valido';
    if (msg.indexOf('failed to fetch') !== -1 || msg.indexOf('networkerror') !== -1
      || msg.indexOf('load failed') !== -1 || msg.indexOf('network request failed') !== -1
      || msg.indexOf('err_internet') !== -1 || msg.indexOf('err_network') !== -1) {
      return 'controlla la connessione e riprova';
    }
    if (isAuthTokenError(err)) return 'la tua sessione è scaduta, esci e accedi di nuovo';
    var looksTechnical = msg.indexOf('violates') !== -1 || msg.indexOf('constraint') !== -1
      || msg.indexOf('duplicate key') !== -1 || msg.indexOf('relation "') !== -1
      || msg.indexOf('column "') !== -1 || msg.indexOf('permission denied') !== -1
      || msg.indexOf('row-level security') !== -1 || msg.indexOf('syntax error') !== -1
      || msg.indexOf('pgrst') !== -1 || msg.indexOf('does not exist') !== -1
      || msg.indexOf('is not a function') !== -1 || msg.indexOf('cannot read propert') !== -1
      || msg.indexOf('undefined is not') !== -1 || msg.indexOf('null is not') !== -1
      || msg.indexOf('unexpected token') !== -1 || msg.indexOf('[object object]') !== -1
      || msg.indexOf('functionshttperror') !== -1 || msg.indexOf('functionsfetcherror') !== -1
      || msg.indexOf('functionsrelayerror') !== -1 || msg.indexOf('non-2xx') !== -1
      || msg.indexOf('500') !== -1 || msg.indexOf('502') !== -1 || msg.indexOf('503') !== -1;
    if (looksTechnical) return fallback || 'problema imprevisto';
    return raw;
  }

  /* ---------- regole per le password NUOVE (audit 26/11/2026, A3) ----------
     Valgono solo quando si sceglie una password (registrazione, cambio
     password, reset): il login non controlla niente, quindi chi ha gia' un
     account entra come prima. Stesse regole in create-account e nella
     funzione SQL password_problem (supabase/2026-11-26_03_password.sql).
     Restituisce '' se va bene, altrimenti il messaggio da mostrare. */
  var PASSWORD_MIN = 8;
  var PASSWORD_MAX = 72;
  var COMMON_PASSWORDS = ('00000000 0000000000 0123456789 0987654321 11111111 1111111111 11223344 12121212 123123123 12341234 1234554321 12345678 123456789 1234567890 147258369 159753 1q2w3e4r 1q2w3e4r5t 1qaz2wsx 9876543210 a1b2c3d4 abc123 abcd1234 abcdefgh abcdefghi abcdefghij acmilan admin admin123 administrator agosto alessandra alessandro amore amore123 amoremio amoremio1 andrea andrea123 anna antonio aperitivo apple aprile asdfasdf asdfghjkl atalanta autunno baseball basket batman bella bellissima bellissimo birra bologna caffe caffe123 calcio calcio123 cane cane123 cena changeme charlie chiara chitarra ciao ciao123 ciao1234 ciaobella ciaobello ciaociao ciaociao1 ciaociao123 ciaomondo cioccolato cisiamo computer contrasena cucciola cucciolo davide dicembre domenica dragon elena estate eventi evento facebook farfalla febbraio federica federico ferrari ferrari123 festa festa123 filippo fiorentina football football1 forzainter forzaitalia forzajuve forzajuventus forzalazio forzamilan forzanapoli forzaroma forzatoro francesca francesco freedom fuffy gatto gatto123 gelato gennaio genoa giovanni girasole giugno giulia giulia123 giuseppe google guitar hello hello123 hello1234 helloworld iloveyou iloveyou1 instagram inter inter123 internazionale internet inverno iphone italia italia123 juve juve123 juventus juventus1 juventus1897 lamborghini laura lazio lazio123 letmein login login123 lorenzo luca luca123 lucky luglio luna luna123 lunedi maggio marco marco123 mare mario mario123 martina marzo master master123 matteo michela micia micio milan milan123 minnie monkey montagna motdepasse motogp music musica napoli napoli123 natale nduma netflix novembre nutella ottobre p4ssw0rd pallavolo pallone paola paperino pasqua passw0rd password password1 password12 password123 password1234 passwort pasta pippo pizza pizza123 pluto pokemon primavera princess principe principessa prova prova123 prova1234 qazwsx qazwsxedc qwerty qwerty123 qwerty1234 qwertyuiop roberto rocky roma roma123 root rossi46 sabato sampdoria samsung sara sara123 secret secret123 seeva seeva123 seeva2026 seevaapp settembre shadow silvia simone soccer sole sole123 spaghetti spiderman starwars stefano stella stellina sunshine superman tennis tesoro tesoro123 test test123 test1234 tiamo tiamo123 tiamotanto tiktok toor topolino torino torino123 trustno1 user user123 vale46 valentina valentino venerdi vespa vino virginia volley welcome welcome1 whatever whatsapp zxcvbnm zxcvbnm123').split(' ');
  function passwordProblem(pw, ctx) {
    pw = String(pw || '');
    ctx = ctx || {};
    if (pw.length < PASSWORD_MIN) return 'La password deve avere almeno 8 caratteri.';
    if (pw.length > PASSWORD_MAX) return 'La password può avere al massimo 72 caratteri.';
    if (!/[A-Za-zÀ-ÿ]/.test(pw) || !/[^A-Za-zÀ-ÿ]/.test(pw.replace(/\s/g, ''))) return 'Usa almeno una lettera e un numero.';
    var low = pw.toLowerCase();
    var base = low.replace(/^[^a-zà-ÿ]+/, '').replace(/[^a-zà-ÿ]+$/, '');
    if (/^(.)\1+$/.test(low) || COMMON_PASSWORDS.indexOf(low) !== -1 || COMMON_PASSWORDS.indexOf(base) !== -1
      || /^(0123456789|1234567890|abcdefghij|qwertyuiop)/.test(low)) {
      return 'Questa password è troppo comune: scegline un\'altra.';
    }
    var user = String(ctx.username || '').trim().toLowerCase();
    var mail = String(ctx.email || '').trim().toLowerCase().split('@')[0];
    if ((user.length >= 3 && low.indexOf(user) !== -1) || (mail.length >= 3 && low.indexOf(mail) !== -1)) {
      return 'La password non può contenere il tuo nome utente o la tua email.';
    }
    return '';
  }

  /* Nome utente e data di nascita (audit 26/11/2026, M9): solo per chi si
     registra adesso, gli account esistenti restano come sono. Spazi ammessi
     in mezzo (alcuni utenti li usano gia'), niente caratteri strani/emoji. */
  var RESERVED_USERNAMES = ['admin', 'administrator', 'amministratore', 'seeva', 'supporto', 'support', 'staff', 'moderatore', 'moderator', 'root', 'sistema', 'system', 'ospite', 'guest'];
  function usernameProblem(u) {
    u = String(u || '');
    if (u !== u.trim()) u = u.trim();
    if (u.length < 3 || u.length > 24) return 'Il nome utente deve avere da 3 a 24 caratteri.';
    if (!/^[A-Za-zÀ-ÖØ-öø-ÿ0-9._-]+( [A-Za-zÀ-ÖØ-öø-ÿ0-9._-]+)*$/.test(u)) return 'Nel nome utente usa solo lettere, numeri, spazi e . _ -';
    if (RESERVED_USERNAMES.indexOf(u.toLowerCase().replace(/[\s._-]/g, '')) !== -1) return 'Questo nome utente non è disponibile: scegline un altro.';
    return '';
  }
  /* ---------- Numero di telefono (Fil, 2026-12-30) ----------
     Serve a collegare le persone ai loro profili e a non avere account doppi. NON si verifica con SMS: si controlla solo che
     sia scritto giusto (numero di cifre) e l'utente lo conferma. Nessuno vede il numero di un altro.
     PHONE_FEATURE e' spento finche' il database non ha le nuove tabelle (vedi supabase/pendenti/2026-12-30-telefono.sql)
     e finche' non esce l'app nuova: la versione vecchia resta online senza. */
  var PHONE_FEATURE = true; // acceso (2026-12-30) solo sul ramo nuovo-stile; main resta senza finche' esce l'app nuova
  function formatPhone(e164) {
    var d = String(e164 || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.indexOf('39') === 0 && d.length >= 11) { var n = d.slice(2); return '+39 ' + n.slice(0, 3) + ' ' + n.slice(3, 6) + ' ' + n.slice(6); }
    var cc = /^[17]/.test(d) ? d.slice(0, 1) : (/^(35|37|38|42)/.test(d) ? d.slice(0, 3) : d.slice(0, 2)), rest = d.slice(cc.length); // prefisso: solo per mostrarlo ben spaziato
    var parts = rest.match(/\d{1,3}/g) || [];
    if (parts.length > 1 && parts[parts.length - 1].length === 1) { var last = parts.pop(); parts[parts.length - 1] += last; }
    return '+' + cc + ' ' + parts.join(' ');
  }
  function normalizePhone(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return { ok: false, error: 'Scrivi il tuo numero di cellulare.' };
    if (/[^\d\s+().\-\/]/.test(s)) return { ok: false, error: 'Nel numero metti solo cifre, spazi e il +.' };
    var hasPlus = s.charAt(0) === '+';
    var d = s.replace(/\D/g, '');
    if (!hasPlus && d.indexOf('00') === 0) { hasPlus = true; d = d.slice(2); }
    // "39 333 123 4567" scritto senza il + (11-12 cifre: un cellulare italiano ne ha 9-10 senza il 39)
    if (!hasPlus && /^39[3]\d{8,9}$/.test(d) && d.length >= 11) hasPlus = true;
    var intl;
    if (hasPlus) intl = d;
    else if (d.charAt(0) === '3') intl = '39' + d;
    else if (d.charAt(0) === '0') return { ok: false, error: 'Serve un numero di cellulare, non di casa o ufficio.' };
    else return { ok: false, error: 'Il tuo cellulare inizia con 3 (o scrivi il prefisso, es. +44).' };
    if (intl.indexOf('39') === 0) {
      var nat = intl.slice(2);
      if (nat.charAt(0) !== '3') return { ok: false, error: 'Serve un numero di cellulare italiano: inizia con 3.' };
      if (!/^3\d{8,9}$/.test(nat)) return { ok: false, error: nat.length < 9 ? 'Mancano delle cifre: un cellulare italiano ne ha 9 o 10.' : 'Ci sono troppe cifre: un cellulare italiano ne ha 9 o 10.' };
    } else if (intl.length < 9 || intl.length > 15) {
      return { ok: false, error: intl.length < 9 ? 'Mancano delle cifre nel numero.' : 'Ci sono troppe cifre nel numero.' };
    }
    return { ok: true, e164: '+' + intl, display: formatPhone('+' + intl) };
  }
  /* Solo amministratori (la funzione lato server controlla is_admin()): elenco account col loro numero e collegamento di un numero a un account. */
  async function adminPhoneAccounts() {
    var res = await supabase.rpc('admin_phone_accounts');
    if (res.error) throw res.error;
    return res.data || [];
  }
  async function adminSetPhone(accountId, e164) {
    var res = await supabase.rpc('admin_set_phone', { p_account: accountId, p_phone: e164 });
    if (res.error) throw res.error;
    return res.data || {};
  }
  /* "Trova i tuoi amici dalla rubrica": manda al server i numeri (gia' normalizzati) e torna chi ha seeva. Il server non li salva. */
  async function matchContactPhones(e164List) {
    var out = [];
    for (var i = 0; i < e164List.length; i += 300) {
      var res = await supabase.rpc('match_contacts', { p_phones: e164List.slice(i, i + 300) });
      if (res.error) throw res.error;
      out = out.concat(res.data || []);
    }
    return out;
  }
  async function getMyPhone() {
    try {
      var res = await supabase.rpc('get_my_phone');
      if (res.error) return null;
      return (res.data && res.data.phone) || null;
    } catch (err) { return null; }
  }
  /* Numero facoltativo di chi risponde da ospite (amico.html): resta sul telefono e viaggia con ogni risposta da ospite */
  var GUEST_PHONE_KEY = 'seeva:guestPhone';
  function getGuestPhone() { try { return localStorage.getItem(GUEST_PHONE_KEY) || ''; } catch (err) { return ''; } }
  function setGuestPhone(e164) { try { if (e164) localStorage.setItem(GUEST_PHONE_KEY, e164); else localStorage.removeItem(GUEST_PHONE_KEY); } catch (err) { /* ignora */ } }
  var PHONE_OK_KEY = 'seeva:phoneOk';
  var PHONE_PENDING_KEY = 'seeva:phonePending';
  async function setMyPhone(e164) {
    var acc = getAccount();
    try {
      var res = await supabase.rpc('set_my_phone', { p_phone: e164 });
      if (res.error) throw res.error;
      var out = res.data || {};
      if (acc && acc.id) { try { localStorage.setItem(PHONE_OK_KEY, acc.id); localStorage.removeItem(PHONE_PENDING_KEY); } catch (err) { /* ignora */ } }
      return { status: out.status || 'ok', maskedEmail: out.masked_email || '', claimed: out.claimed || 0 };
    } catch (err) {
      // errori "veri" (numero non valido, troppi tentativi): non si riprova all'infinito
      if (err && /non valido|troppi|non autenticato/i.test(String(err.message || ''))) {
        try { localStorage.removeItem(PHONE_PENDING_KEY); } catch (err3) { /* ignora */ }
        return { status: 'error', permanent: true, message: String(err.message || '') };
      }
      // database non ancora pronto o rete assente: si ricorda il numero e si riprova al prossimo avvio
      if (acc && acc.id) { try { localStorage.setItem(PHONE_PENDING_KEY, JSON.stringify({ a: acc.id, p: e164 })); } catch (err2) { /* ignora */ } }
      return { status: 'error' };
    }
  }
  async function flushPendingPhone() {
    if (!PHONE_FEATURE) return;
    var acc = getAccount();
    try {
      var raw = localStorage.getItem(PHONE_PENDING_KEY);
      if (!acc || !raw) return;
      var p = JSON.parse(raw);
      if (p && p.a === acc.id && p.p) await setMyPhone(p.p);
    } catch (err) { /* ignora */ }
  }
  /* true = l'utente deve ancora dire il suo numero (solo app nuova, solo se manca davvero; se qualcosa non risponde NON blocca) */
  async function phoneNeeded() {
    if (!PHONE_FEATURE) return false;
    var acc = getAccount();
    if (!acc || !acc.id) return false;
    try {
      if (localStorage.getItem(PHONE_OK_KEY) === acc.id) return false;
      if (localStorage.getItem(PHONE_PENDING_KEY)) return false; // gia' dato, in attesa di salvarlo
    } catch (err) { /* ignora */ }
    try {
      var res = await supabase.rpc('get_my_phone');
      if (res.error) return false;
      if (res.data && res.data.phone) { try { localStorage.setItem(PHONE_OK_KEY, acc.id); } catch (err) { /* ignora */ } return false; }
      return true;
    } catch (err) { return false; }
  }
  function birthDateProblem(iso, isNew) {
    if (!iso) return 'Inserisci la tua data di nascita.';
    var d = new Date(String(iso) + 'T12:00:00');
    var parts = String(iso).split('-').map(Number);
    if (isNaN(d.getTime()) || d.getFullYear() < 1900 || d > new Date() || d.getMonth() + 1 !== parts[1] || d.getDate() !== parts[2]) return 'Controlla la data di nascita.';
    if (isNew) {
      var limit = new Date(); limit.setFullYear(limit.getFullYear() - 16);
      if (d > limit) return 'Per registrarti a seeva devi avere almeno 16 anni.';
    }
    return '';
  }

  /* ---------- profilo/account ----------
     Il dispositivo tiene in cache solo { id, username }: basta per sapere
     "chi sono su questo telefono" senza rifare query inutili. Tutto il resto
     (nome, cognome, email, data di nascita) si legge on-demand da Supabase
     con fetchOwnAccount(), e non viene mai salvato in chiaro qui. */

  function getAccount() {
    return readJSON(ACCOUNT_KEY, null);
  }

  function saveAccountLocal(acc) {
    var prev = getAccount();
    writeJSON(ACCOUNT_KEY, acc);
    // Nuovo accesso su un telefono che aveva gia' le notifiche native: si
    // ricollega il token a questo account (era stato scollegato all'uscita).
    if (acc && acc.id && (!prev || prev.id !== acc.id)) {
      try {
        var tok = localStorage.getItem('seeva:nativePushToken');
        if (tok && isNativeApp()) supabase.rpc('register_native_push', { p_token: tok, p_platform: nativePlatform() }).then(function () {}, function () {});
      } catch (err) { /* ignora */ }
    }
  }

  function hasAccount() {
    var acc = getAccount();
    return !!(acc && acc.id && acc.username);
  }

  /* Se il database viene resettato (capita spesso in questa fase di sviluppo/
     test, vedi i vari TRUNCATE fatti a mano) l'account salvato sul telefono
     può restare "orfano": esiste ancora in locale ma il suo id non esiste più
     lato server. La prima volta che questo dispositivo prova a scrivere
     qualcosa legato all'account (creare una lista amici, collegare un account
     a un amico invitato...) Postgres rifiuta con una foreign key violation.
     Le uniche due tabelle con una FK verso accounts sono friend_lists
     (owner_account_id) e friends (account_id): il messaggio d'errore Postgres
     contiene sempre "..._account_id_fkey" in questi casi, quindi lo
     riconosciamo da lì, puliamo l'account orfano in locale e trasformiamo
     l'errore tecnico in un messaggio comprensibile — invece di lasciar
     passare fino all'utente un testo tipo "violates foreign key constraint
     friend_lists_owner_account_id_fkey" (successo reale il 2026-07-05).
     Ogni chiamata Supabase che può toccare quelle due colonne dovrebbe passare
     il suo errore da qui invece di fare "throw new Error(res.error.message)"
     direttamente. */
  function throwSupabaseError(error) {
    var message = (error && error.message) || 'Errore sconosciuto';
    if (message.indexOf('account_id_fkey') !== -1) {
      try {
        window.localStorage.removeItem(ACCOUNT_KEY);
        window.localStorage.removeItem(GUEST_KEY);
      } catch (err) { /* ignora */ }
      throw new Error('Il profilo salvato su questo telefono non esiste più lato server (probabile reset del database in fase di test). Vai su Profilo e accedi di nuovo con la tua email, poi riprova.');
    }
    throw new Error(message);
  }

  /* ---------- "blocco" per chi continua senza account da un link di invito ----------
     Fil: entrare direttamente sul sito (digitando l'indirizzo) deve richiedere
     un account; "continua senza login" resta possibile SOLO passando da un
     link di invito (evento o lista amici), e in quel caso chi lo usa resta
     confinato solo a quell'evento o a quella lista — niente navbar, niente
     giro libero per il resto dell'app, finché non si registra (o accede).
     Il lock è persistente (localStorage, non sessionStorage): resta valido
     anche riaprendo il browser, finché non si crea/si entra in un account
     (vedi clearGuestLock, chiamato da createAccount/loginAccount/resetPassword). */
  function setGuestLock(lock) {
    writeJSON(GUEST_LOCK_KEY, lock);
  }

  function getGuestLock() {
    return readJSON(GUEST_LOCK_KEY, null);
  }

  /* Ospite senza account che entra in un evento (amico.html): il lock passa
     a quell'evento ma si tiene l'elenco di tutti gli eventi in cui è già
     entrato, così i link vecchi continuano a funzionare. */
  function addGuestEventLock(eventId) {
    var prev = getGuestLock();
    var ids = [];
    if (prev && Array.isArray(prev.eventIds)) ids = prev.eventIds.slice();
    else if (prev && prev.type === 'event' && prev.id) ids = [prev.id];
    if (ids.indexOf(eventId) === -1) ids.push(eventId);
    setGuestLock({ type: 'event', id: eventId, eventIds: ids });
  }

  function clearGuestLock() {
    try { window.localStorage.removeItem(GUEST_LOCK_KEY); } catch (err) { /* ignora */ }
  }

  /* "Rispondi prima, registrati dopo" (Fil, 2026-10-25): chi ha risposto
     come ospite da un link e poi crea un account (o accede) su questo
     telefono ritrova quelle risposte nel suo account, e quindi l'evento
     nella sua Home. Si passa alla RPC solo la lista degli eventi in cui
     questo telefono era entrato come ospite + il nome usato. Non blocca mai
     l'accesso: se qualcosa va storto, l'account funziona comunque. */
  async function adoptGuestAnswers() {
    var lock = getGuestLock();
    var guest = readJSON(GUEST_KEY, null);
    clearGuestLock();
    var ids = [];
    if (lock && Array.isArray(lock.eventIds)) ids = lock.eventIds.slice();
    else if (lock && lock.type === 'event' && lock.id) ids = [lock.id];
    if (!ids.length || !guest) return;
    try {
      var res = await supabase.rpc('link_guest_answers', { p_event_ids: ids, p_guest_name: guest });
      if (!res.error) {
        try { window.localStorage.removeItem(GUEST_KEY); } catch (err) { /* ignora */ }
        clearEventsCache();
      }
    } catch (err) { /* non blocca */ }
  }

  /* Ogni pagina chiama questo all'inizio per sapere cosa fare:
     - { action: 'allow' }       → hai un account, nessuna restrizione
     - { action: 'allowLocked' } → sei un ospite bloccato, ma sei nel posto
                                    giusto (context combacia col lock): la
                                    pagina deve nascondere navbar/freccia
                                    indietro e offrire un modo di registrarsi
     - { action: 'redirect', url } → sei un ospite bloccato altrove: rimanda lì
     - { action: 'block' }       → nessun account e nessun lock attivo: sei
                                    arrivato "dal nulla", serve un profilo
     "context" è null per le pagine che non sono mai un posto consentito per
     un ospite bloccato (Home, Eventi, Notifiche, Crea, Amici); solo evento.html
     passa { type: 'event', id }. lista-invito.html non passa nulla: legge da
     sola il lock con getGuestLock(). */
  function checkAccessGate(context) {
    if (hasAccount()) return { action: 'allow' };

    var lock = getGuestLock();
    if (!lock) return { action: 'block' };

    if (context && context.type === lock.type && context.id === lock.id) {
      return { action: 'allowLocked' };
    }
    // Ospite già entrato in più eventi (vedi addGuestEventLock): può tornare
    // in uno qualsiasi di quelli senza ripassare dalla scelta del nome.
    if (context && context.type === 'event' && Array.isArray(lock.eventIds) && lock.eventIds.indexOf(context.id) !== -1) {
      return { action: 'allowLocked' };
    }

    var lockUrl = lock.type === 'event'
      ? 'evento.html?id=' + encodeURIComponent(lock.id)
      : 'lista-invito.html';

    /* Fil, 2026-10-24: una ragazza senza account era entrata tempo fa
       nell'evento "sagre"; aprendo da WhatsApp il link NUOVO di "cena
       etnica" veniva rimandata a sagre, perché il lock (permanente) puntava
       lì. Se l'ospite apre il link di un ALTRO evento lo trattiamo come un
       arrivo nuovo ('block'): evento.html lo manda a scegliere il suo nome
       per quell'evento (amico.html?token=...), e solo se l'evento non ha un
       link d'invito si ricade sul vecchio posto (fallbackUrl). */
    if (context && context.type === 'event') {
      return { action: 'block', fallbackUrl: lockUrl };
    }
    return { action: 'redirect', url: lockUrl };
  }

  /* Dal login vero con Supabase Auth (2026-07-12) in poi, "sei loggato" non
     è più solo la cache locale { id, username } (quella esisteva già prima,
     con l'account fatto in casa) — serve anche una sessione Supabase vera
     dietro, altrimenti auth.uid() è null per ogni richiesta e le RLS
     restituiscono zero righe IN SILENZIO, senza errore: sembra che l'app
     sia vuota invece di dire che non sei più autenticato. Successo davvero
     il 2026-07-12 con l'account creato la mattina prima della migrazione:
     cache locale presente, zero sessioni Supabase mai aperte per quell'id.
     Ogni pagina protetta chiama questo, oltre a checkAccessGate, per
     accorgersene ed evitare di mostrare una Home/Eventi vuoti senza
     spiegazione. Non tocca la cache locale da sola: mostrare il perché e
     lasciare a chi usa l'app la scelta di uscire (vedi logOut sotto). */
  async function checkSessionHealth() {
    if (!hasAccount()) return { ok: true };
    var acc = getAccount();
    var sessionRes = await supabase.auth.getSession();
    var session = sessionRes.data && sessionRes.data.session;
    if (session && session.user && session.user.id === acc.id) return { ok: true };
    // B9 (audit 26/11/2026): senza rete il rinnovo della sessione fallisce ma
    // non vuol dire che l'accesso sia scaduto: niente invito a uscire.
    var offline = (typeof navigator !== 'undefined' && navigator.onLine === false)
      || /fetch|network|load failed|timeout/i.test(String((sessionRes.error && sessionRes.error.message) || ''));
    if (offline && !session) return { ok: true, offline: true };
    return { ok: false };
  }

  /* M8 (audit 26/11/2026): prima di uscire si scollegano le notifiche di
     questo telefono dall'account, altrimenti continuerebbero ad arrivare
     (nomi eventi, risposte) a chi usa il telefono dopo. Mai bloccante: al
     massimo 4 secondi, poi si esce lo stesso. Il token nativo resta in
     memoria: al prossimo accesso viene ricollegato (vedi saveAccountLocal). */
  async function unlinkPushForLogout() {
    if (!hasAccount()) return;
    var job;
    if (isNativeApp()) {
      var tok = null;
      try { tok = localStorage.getItem(NATIVE_TOKEN_KEY); } catch (err) { /* ignora */ }
      if (!tok) return;
      job = supabase.rpc('unregister_native_push', { p_token: tok });
    } else {
      if (!isPushSupported()) return;
      job = unsubscribeFromPush();
    }
    await Promise.race([job, new Promise(function (r) { global.setTimeout(r, 4000); })]);
  }

  /* Uscita vera: chiude la sessione Supabase (non solo la cache locale, che
     da sola lascerebbe comunque valido il token sul dispositivo) e pulisce
     tutto quello che dice "sei loggato/sei un ospite con un nome" su questo
     telefono. Usata sia dal pulsante "Esci" in Profilo sia dall'avviso di
     sessione scaduta qui sopra. */
  async function logOut() {
    try { await unlinkPushForLogout(); } catch (err) { /* si esce comunque */ }
    try { await supabase.auth.signOut(); } catch (err) { /* usciamo comunque in locale */ }
    // App Android con "Continua con Google" nativo (2026-11-29): Google
    // dimentica l'account scelto. Mai bloccante (max 2 secondi).
    try {
      var gP = googleNativePlugin();
      if (gP) await Promise.race([gP.signOut({}).catch(function () {}), new Promise(function (r) { global.setTimeout(r, 2000); })]);
    } catch (err) { /* ignora */ }
    try {
      window.localStorage.removeItem(ACCOUNT_KEY);
      window.localStorage.removeItem(GUEST_KEY);
      window.localStorage.removeItem(BLOCKS_KEY); // A4: i blocchi sono di questo account, non del prossimo
    } catch (err) { /* ignora */ }
    // Altrimenti chi fa login con un altro account sullo stesso dispositivo
    // vedrebbe per qualche secondo ancora la lista eventi di chi c'era prima
    // (vedi la cache in getEvents, Fil 2026-07-22).
    clearEventsCache();
    try { localStorage.removeItem(LAST_EVENTS_KEY); localStorage.removeItem(ARCHIVE_CACHE_KEY); localStorage.removeItem(EVENT_CACHE_KEY); localStorage.removeItem(LAST_FRIEND_LISTS_KEY); localStorage.removeItem(AVATAR_CACHE_KEY); localStorage.removeItem(LAST_NOTIF_KEY); } catch (err) { /* ignora */ }
  }

  /* Inserisce l'avviso "sessione scaduta" in cima a containerEl se serve
     (vedi checkSessionHealth sopra) — volutamente qui in data.js e non in
     script.js: data.js è sempre il primo script caricato su ogni pagina
     (script.js è l'ultimo tag prima di </body>), quindi è l'unico posto da
     cui si può richiamare in modo affidabile nella parte sincrona
     dell'inizializzazione di una pagina, prima che sia garantito che
     script.js abbia già finito di caricarsi. Ogni pagina protetta la
     richiama subito dopo checkAccessGate; non fa nulla se non serve. */
  async function renderSessionWarningIfNeeded(containerEl) {
    var health;
    try { health = await checkSessionHealth(); } catch (err) { return; }
    if (health.ok) return;

    var target = containerEl || document.querySelector('.content');
    if (!target || target.querySelector('.session-warning-banner')) return;

    var banner = document.createElement('div');
    banner.className = 'session-warning-banner';
    banner.innerHTML = ''
      + '<div>Il tuo accesso su questo telefono non è più valido (è successo dopo un aggiornamento dell\'app): esci e accedi di nuovo per rivedere i tuoi dati.</div>'
      + '<button type="button" class="session-warning-btn">Esci ora</button>';
    target.insertBefore(banner, target.firstChild);

    banner.querySelector('.session-warning-btn').addEventListener('click', async function () {
      var btn = banner.querySelector('.session-warning-btn');
      btn.disabled = true;
      btn.textContent = 'Esco...';
      await logOut();
      window.location.href = 'profilo.html';
    });
  }

  /* Schermata "serve un profilo", uguale ovunque serva bloccare una pagina
     intera: stesso stile del popup di registrazione, solo non saltabile. */
  function accountRequiredBlockHTML(message) {
    return ''
      + '<div style="text-align:center; padding: 40px 12px;">'
      + '<div style="width:64px; margin:0 auto 14px;">' + (window.SeevaPixel ? window.SeevaPixel.gridSVG(64) : '') + '</div>'
      + '<div class="signup-modal-title">Serve un profilo</div>'
      + '<div class="signup-modal-text">' + escapeHTML(message || 'Per usare seeva devi prima creare un profilo: ti basta un nome utente, si fa in un minuto.') + '</div>'
      + '<a class="primary-btn" href="profilo.html" style="display:block; text-decoration:none;">Crea il tuo profilo →</a>'
      + '<a class="signup-skip-link" href="profilo.html?mode=login" style="text-decoration:underline;">Hai già un account? Accedi</a>'
      + '</div>';
  }

  /* ---------- nome pubblico (identità senza vero login) ---------- */

  function getGuestName() {
    var acc = getAccount();
    if (acc && acc.username) return acc.username;
    return readJSON(GUEST_KEY, null);
  }

  function setGuestName(name) {
    // Aggiorna solo la cache locale (comodo per i campi "come ti chiami" sparsi
    // nell'app). Per rinominare davvero un account esistente su Supabase, e far
    // rispettare l'unicità dello username, usare updateAccount().
    var trimmed = (name || '').trim();
    var acc = getAccount();
    if (acc && acc.id) {
      acc.username = trimmed;
      saveAccountLocal(acc);
    } else {
      writeJSON(GUEST_KEY, trimmed);
    }
  }

  /* Legge il messaggio d'errore da una Edge Function invocata con
     supabase.functions.invoke(): a differenza di un rpc(), l'errore non ha
     .message pronto, va estratto dal corpo della risposta HTTP originale
     (res.error.context). Se non si riesce, resta un messaggio generico. */
  async function extractFunctionErrorMessage(res, fallback) {
    try {
      if (res.error && res.error.context && typeof res.error.context.json === 'function') {
        var body = await res.error.context.json();
        if (body && body.error) return body.error;
      }
    } catch (err) { /* ignora, si usa il fallback */ }
    return (res.error && res.error.message) || fallback || 'Errore sconosciuto';
  }

  /* Crea davvero un utente Supabase Auth (Edge Function "create-account",
     Admin API: serve a creare l'utente già confermato, senza il giro di mail
     di conferma) + la riga di profilo in accounts con lo stesso id. Poi
     questo dispositivo fa subito login con le stesse credenziali, così parte
     con una sessione vera (serve per tutte le richieste protette da RLS). */
  /* Contatori anonimi dei passi (2026-12-27, Fil: "si, assolutamente").
     Manda al server SOLO il nome del passo ("invite_answered"...) e il tipo di
     dispositivo (ios/android/web): niente account, niente id, niente testo.
     Il server lo somma a un contatore del giorno (vedi
     supabase/2026-12-27_contatori_anonimi_DA_APPLICARE.sql). Se la funzione
     non c'e' ancora, o la rete manca, non succede niente (mai bloccante).
     Rispetta "Do Not Track" del browser. oncePerSession = al massimo una
     volta per sessione. */
  var STEP_COUNTERS_ON = true;
  function trackStep(step, oncePerSession) {
    if (!STEP_COUNTERS_ON) return;
    try {
      if (global.navigator && (global.navigator.doNotTrack === '1' || global.doNotTrack === '1')) return;
      if (oncePerSession) {
        var k = 'seeva:step:' + step;
        if (global.sessionStorage.getItem(k)) return;
        global.sessionStorage.setItem(k, '1');
      }
      var platform = isNativeApp() ? nativePlatform() : 'web';
      var p = supabase.rpc('track_step', { p_step: step, p_platform: platform });
      if (p && typeof p.then === 'function') p.then(function () {}, function () {});
    } catch (err) { /* mai bloccante */ }
  }

  async function createAccount(input) {
    var email = (input.email || '').trim();
    var password = input.password || '';

    var res = await supabase.functions.invoke('create-account', {
      body: {
        nome: (input.firstName || '').trim() || null,
        cognome: (input.lastName || '').trim() || null,
        username: (input.username || '').trim(),
        email: email,
        password: password,
        dataNascita: input.birthDate || null,
        avatarUrl: input.avatarUrl || null
      }
    });
    var created = res.data;
    if (res.error) {
      var createMsg = await extractFunctionErrorMessage(res, 'Impossibile creare l\'account');
      // B6 (audit 26/11/2026): se la risposta si e' persa per strada (rete),
      // l'account potrebbe essere stato creato lo stesso: si prova ad accedere.
      var errName = (res.error && res.error.name) || '';
      if (errName !== 'FunctionsFetchError' && errName !== 'FunctionsRelayError') throw new Error(createMsg);
      var retryLogin = await supabase.auth.signInWithPassword({ email: email, password: password });
      if (retryLogin.error) throw new Error(createMsg);
      var ownRes = await supabase.rpc('get_own_account');
      if (ownRes.error || !ownRes.data || !ownRes.data.username) throw new Error(createMsg);
      created = { id: ownRes.data.id || retryLogin.data.user.id, username: ownRes.data.username, avatarUrl: ownRes.data.avatarUrl || '' };
    } else {
      var signInRes = await supabase.auth.signInWithPassword({ email: email, password: password });
      if (signInRes.error) throw new Error('Il tuo account è stato creato: accedi con la stessa email e password.');
    }

    var acc = { id: created.id, username: created.username, avatarUrl: created.avatarUrl || '' };
    saveAccountLocal(acc);
    trackStep('signup_done');
    // A1: la foto profilo si carica ora che si e' collegati (mai bloccante).
    if (input.avatarFile) {
      try {
        var newAvatarUrl = await uploadAvatar(input.avatarFile);
        var upd = await supabase.rpc('update_account', {
          p_nome: (input.firstName || '').trim() || null,
          p_cognome: (input.lastName || '').trim() || null,
          p_email: email || null,
          p_data_nascita: input.birthDate || null,
          p_avatar_url: newAvatarUrl
        });
        if (!upd.error) { acc.avatarUrl = newAvatarUrl; saveAccountLocal(acc); }
      } catch (err) { /* la foto si puo' rimettere dal Profilo */ }
    }
    await adoptGuestAnswers();
    notifyAccountCreated(acc.id);
    return acc;
  }

  /* Cancella per sempre l'account di CHI CHIAMA (Edge Function "delete-account",
     Admin API: solo lei può cancellare un utente Auth vero). Il client non manda
     nessun id: la function legge da sola chi sta chiamando dal token della
     sessione corrente, così non si può mai cancellare l'account di qualcun
     altro. Vedi il commento dentro la function per il perché non è una
     semplice DELETE — un account ha dati intrecciati con quelli di altre
     persone (spese di un evento condiviso, inviti) che il database impedisce
     apposta di rompere in silenzio; la function sistema quei casi prima di
     cancellare davvero (Fil, 2026-07-21). Dopo, la sessione locale non serve
     più a niente: la chiudiamo qui stesso invece di lasciarlo fare al
     chiamante. */
  async function deleteOwnAccount() {
    var body = {};
    // App iPhone + account entrato con Apple (2026-11-25): Apple chiede di
    // revocare il collegamento quando si elimina l'account. Si riapre il
    // riquadro Apple per avere un codice usa-e-getta che la funzione
    // delete-account scambia con Apple. MAI bloccante: se la persona chiude
    // il riquadro o qualcosa va storto, l'account si elimina lo stesso.
    try {
      var appleCode = await getAppleCodeForRevoke();
      if (appleCode) body.appleAuthorizationCode = appleCode;
    } catch (err) { /* si prosegue senza revoca */ }
    var res = await supabase.functions.invoke('delete-account', { body: body });
    if (res.error) throw new Error(await extractFunctionErrorMessage(res, 'Impossibile eliminare l\'account'));
    await logOut();
  }

  /* Email di benvenuto (Edge Function "notify-account-created" + Resend),
     "fire and forget": non deve MAI bloccare né far fallire la creazione
     dell'account se l'invio va storto (Resend non configurato, rete assente,
     ecc.) — per questo non si fa await e si ignora ogni errore. */
  function notifyAccountCreated(accountId) {
    supabase.functions.invoke('notify-account-created', { body: { accountId: accountId, lang: window.SeevaI18n ? SeevaI18n.lang : 'it' } })
      .catch(function (err) { /* non blocca: l'account è comunque creato */ });
  }

  /* Legge il profilo completo (senza password) dell'account di questo dispositivo. */
  async function fetchOwnAccount() {
    var acc = getAccount();
    if (!acc || !acc.id) return null;

    var res = await supabase.rpc('get_own_account');
    if (res.error) throwSupabaseError(res.error);
    if (!res.data) return null;

    return {
      id: res.data.id,
      firstName: res.data.nome || '',
      lastName: res.data.cognome || '',
      username: res.data.username || '',
      email: res.data.email || '',
      birthDate: res.data.dataNascita || '',
      avatarUrl: res.data.avatarUrl || ''
    };
  }

  /* Cruscotto amministratore (Fil, 2026-08-25): pagina admin.html, mai linkata
     da nessun'altra pagina. Il controllo vero e proprio non e' qui -- e'
     lato server, dentro get_admin_dashboard (guarda auth.uid(), l'id della
     sessione Supabase vera di chi chiama, mai un id passato dal client, e
     lo confronta con l'email dell'account, impossibile da falsificare da
     fuori). Chiunque non sia loggato con l'account giusto riceve solo
     { authorized: false }, mai i dati sugli altri utenti -- stesso pattern
     "found:false" gia' usato in begin_password_reset. */
  async function getAdminDashboard() {
    var res = await supabase.rpc('get_admin_dashboard');
    if (res.error) throwSupabaseError(res.error);
    return res.data || { authorized: false };
  }

  /* Admin v2 (2026-12-02): contatori, elenco utenti (cognome ridotto, email mascherata), "mostra email" (scrive
     nel registro accessi) e segnalazioni. Tutte controllano is_admin() lato server: chi non e' amministratore
     riceve solo { authorized: false }. */
  async function getAdminOverview() {
    var res = await supabase.rpc('get_admin_overview');
    if (res.error) throwSupabaseError(res.error);
    return res.data || { authorized: false };
  }
  async function getAdminUsers(o) {
    o = o || {};
    var res = await supabase.rpc('get_admin_users', {
      p_search: o.search || null, p_method: o.method || null, p_platform: o.platform || null,
      p_lang: o.lang || null, p_active: o.active ? Number(o.active) : null,
      p_limit: o.limit || 50, p_offset: o.offset || 0
    });
    if (res.error) throwSupabaseError(res.error);
    return res.data || { authorized: false };
  }
  async function revealAdminEmail(userId) {
    var res = await supabase.rpc('admin_reveal_email', { p_user_id: userId });
    if (res.error) throwSupabaseError(res.error);
    return res.data || { authorized: false };
  }
  async function getAdminReports(o) {
    o = o || {};
    var res = await supabase.rpc('get_admin_reports', { p_limit: o.limit || 50, p_offset: o.offset || 0, p_tipo: o.tipo || null });
    if (res.error) throwSupabaseError(res.error);
    return res.data || { authorized: false };
  }

  /* Aggiorna l'account esistente. "input" può contenere solo i campi cambiati;
     gli altri vengono letti dal profilo attuale. input.password vuoto/assente
     = non cambiare la password (gestito lato server). Stesso discorso per
     input.avatarUrl: se assente, resta la foto gia' salvata. */
  async function updateAccount(input) {
    var acc = getAccount();
    if (!acc || !acc.id) throw new Error('Nessun profilo esistente su questo dispositivo.');

    var current = await fetchOwnAccount();
    if (!current) throw new Error('Profilo non trovato.');

    var merged = {
      firstName: input.firstName !== undefined ? input.firstName : current.firstName,
      lastName: input.lastName !== undefined ? input.lastName : current.lastName,
      // M5 (audit 26/11/2026): l'email resta quella di accesso, non si cambia da qui.
      email: current.email,
      birthDate: input.birthDate !== undefined ? input.birthDate : current.birthDate,
      avatarUrl: input.avatarUrl !== undefined ? input.avatarUrl : current.avatarUrl
    };

    // Cambio password (opzionale): passa direttamente da Supabase Auth,
    // richiede una sessione attiva (c'è di sicuro, dato che per arrivare qui
    // bisogna già essere loggati). Il nome utente non si può più cambiare
    // dopo la registrazione (invariato da prima), quindi non viene inviato.
    if (input.password) {
      var pwProblem = passwordProblem(input.password, { username: current.username || acc.username, email: merged.email });
      if (pwProblem) throw new Error(pwProblem);
      var pwRes = await supabase.auth.updateUser({ password: input.password });
      if (pwRes.error) throwSupabaseError(pwRes.error);
    }

    var res = await supabase.rpc('update_account', {
      p_nome: (merged.firstName || '').trim() || null,
      p_cognome: (merged.lastName || '').trim() || null,
      p_email: (merged.email || '').trim() || null,
      p_data_nascita: merged.birthDate || null,
      p_avatar_url: merged.avatarUrl || null
    });
    if (res.error) throwSupabaseError(res.error);

    var acc2 = { id: acc.id, username: res.data.username, avatarUrl: merged.avatarUrl || '' };
    saveAccountLocal(acc2);
    return acc2;
  }

  /* Fil, 2026-07-19: "su iPhone crea evento è lento, soprattutto le foto".
     Le foto di un iPhone recente sono spesso 3-15MB (alta risoluzione, anche
     dopo la conversione HEIC->JPEG che Safari fa da solo scegliendo dal
     picker file). Caricarle così com'è su una connessione mobile è lento e,
     se la rete è debole, può far scadere la richiesta a metà — altra
     possibile causa del "non sono riuscito a salvare, riprova" visto da
     Virginia se aveva anche cambiato la foto. Qui ridimensioniamo/ricomprimiamo
     lato client PRIMA di caricare: stesso identico risultato visivo (le foto
     mostrate in app non superano mai ~1600px di lato), molto più leggero da
     spedire, e come effetto collaterale sempre un JPEG in uscita — quindi
     anche se il file originale fosse rimasto in HEIC (capita in alcuni
     contesti di WebView che non convertono da soli), chi guarda l'evento da
     Android/Windows lo vede comunque, invece di un'icona rotta.
     Se qualcosa va storto (formato non decodificabile, canvas bloccato dal
     browser...) si torna al file originale invece di bloccare l'utente. */
  async function compressImageForUpload(file, maxDimension, quality) {
    if (!file || !file.type || file.type.indexOf('image/') !== 0) return file;
    var skipBelowBytes = 350 * 1024; // già leggera: non vale la pena ricomprimere
    // Bug Fil, 2026-12-07: foto HEIC (iPhone) piccola = saltava la conversione e
    // su Android/Chrome compariva l'immagine rotta. Solo i formati che ogni
    // browser mostra (jpeg/png/webp/gif) possono saltare o restare originali.
    var isWebFormat = /^image\/(jpeg|png|webp|gif)$/i.test(file.type);
    if (isWebFormat && file.size && file.size < skipBelowBytes) return file;

    try {
      var bitmap;
      if (window.createImageBitmap) {
        bitmap = await createImageBitmap(file);
      } else {
        bitmap = await new Promise(function (resolve, reject) {
          var img = new Image();
          img.onload = function () { resolve(img); };
          img.onerror = reject;
          img.src = URL.createObjectURL(file);
        });
      }

      var srcW = bitmap.width || bitmap.naturalWidth;
      var srcH = bitmap.height || bitmap.naturalHeight;
      if (!srcW || !srcH) return file;

      var scale = Math.min(1, (maxDimension || 1600) / Math.max(srcW, srcH));
      var outW = Math.max(1, Math.round(srcW * scale));
      var outH = Math.max(1, Math.round(srcH * scale));

      var canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF'; // sfondo bianco per chi arriva da un PNG trasparente
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(bitmap, 0, 0, outW, outH);
      if (bitmap.close) bitmap.close();

      var blob = await new Promise(function (resolve) {
        canvas.toBlob(function (b) { resolve(b); }, 'image/jpeg', quality || 0.82);
      });
      if (!blob) return file;
      if (isWebFormat && blob.size >= file.size) return file; // se non abbiamo guadagnato nulla, tieni l'originale
      return blob;
    } catch (err) {
      // Formato che il browser non sa leggere (es. HEIC su Chrome): meglio dirlo
      // subito che caricare un file che poi nessuno vede.
      if (!isWebFormat) throw new Error('Questa foto è in un formato che non si può usare. Scegline un\'altra (JPG o PNG).');
      return file;
    }
  }

  /* Carica un'immagine sul bucket Storage "avatars" e restituisce l'URL pubblico
     da salvare come avatarUrl. Ogni file ha un nome unico, cosi' non si sovrascrivono
     tra loro le foto di account diversi (o caricamenti ripetuti dello stesso account). */
  async function uploadAvatar(file) {
    if (!file) return null;
    var original = file;
    file = await compressImageForUpload(file, 600, 0.85); // avatar (2026-10-05: 600px bastano, mostrato al massimo ~100px): quadrato piccolo in UI, non serve più di 1000px

    var ext = 'jpg';
    var contentType = 'image/jpeg';
    if (file === original) {
      contentType = file.type || undefined;
      if (file.name && file.name.indexOf('.') !== -1) ext = file.name.split('.').pop().toLowerCase();
    }
    var path = 'avatar-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.' + ext;

    var uploadRes = await supabase.storage.from('avatars').upload(path, file, {
      upsert: false,
      contentType: contentType
    });
    if (uploadRes.error) throw new Error(uploadRes.error.message);

    var publicRes = supabase.storage.from('avatars').getPublicUrl(path);
    return publicRes.data.publicUrl;
  }

  /* Stessa logica di uploadAvatar(), ma sul bucket "event-photos": foto
     dell'evento, mostrata in evento.html e come anteprima nelle card. */
  async function uploadEventPhoto(file) {
    if (!file) return null;
    var original = file;
    file = await compressImageForUpload(file, 1280, 0.8); // 2026-10-05: più leggera da scaricare, a schermo resta nitida

    var ext = 'jpg';
    var contentType = 'image/jpeg';
    if (file === original) {
      contentType = file.type || undefined;
      if (file.name && file.name.indexOf('.') !== -1) ext = file.name.split('.').pop().toLowerCase();
    }
    var path = 'event-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.' + ext;

    var uploadRes = await supabase.storage.from('event-photos').upload(path, file, {
      upsert: false,
      contentType: contentType
    });
    if (uploadRes.error) throw new Error(uploadRes.error.message);

    var publicRes = supabase.storage.from('event-photos').getPublicUrl(path);
    return publicRes.data.publicUrl;
  }

  /* Carica una nota vocale (Blob prodotto da MediaRecorder, non un File con
     nome: l'estensione si deduce dal mime-type) sul bucket "event-audio",
     stessa idea/policy di "event-photos". Usata come alternativa al testo
     per la descrizione dell'evento (Fil, 2026-07-07: o testo o vocale, mai
     insieme) — quale dei due mostrare/modificare lo decide la pagina che
     chiama questa funzione, qui si carica solo il file. */
  async function uploadEventAudio(blob) {
    if (!blob) return null;

    var mime = blob.type || 'audio/webm';
    var ext = mime.indexOf('mp4') !== -1 ? 'm4a' : (mime.indexOf('ogg') !== -1 ? 'ogg' : 'webm');
    var path = 'event-audio-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.' + ext;

    var uploadRes = await supabase.storage.from('event-audio').upload(path, blob, {
      upsert: false,
      contentType: mime
    });
    if (uploadRes.error) throw new Error(uploadRes.error.message);

    var publicRes = supabase.storage.from('event-audio').getPublicUrl(path);
    return publicRes.data.publicUrl;
  }

  /* ---------- notifiche push (Web Push) ----------
     Fil, 2026-07-19: notifiche vere anche ad app chiusa, non solo mentre è
     aperta. Funzionano su Android ovunque; su iPhone SOLO se l'app è stata
     "aggiunta alla schermata Home" (Safari normale, in scheda, non le
     manda — limite di iOS, non nostro). L'iscrizione (endpoint + chiavi)
     viene salvata in push_subscriptions; a mandare le notifiche vere
     pensano le Edge Function, quando succede qualcosa (invito, evento
     modificato/confermato/cancellato...). */

  /* App Android (Capacitor, Fil 2026-10-24): dentro l'app installata
     dall'APK window.Capacitor esiste ed è "native". Lì le notifiche web
     (service worker + PushManager) non funzionano: arriveranno con Firebase
     nella fase 2. Finché non c'è, niente service worker né richiesta push.
     La classe seeva-native su <html> serve al CSS (es. nasconde "Continua
     con Google", che dentro l'app verrà rifatto col login nativo). */
  function isNativeApp() {
    var C = global.Capacitor;
    return !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform());
  }
  if (isNativeApp() && global.document && global.document.documentElement) {
    global.document.documentElement.classList.add('seeva-native');
    // App iPhone (2026-10-29): serve al CSS per mostrare "Continua con Apple"
    if (global.Capacitor.getPlatform && global.Capacitor.getPlatform() === 'ios') {
      global.document.documentElement.classList.add('seeva-ios');
    }
  }
  /* App Android, Fil 2026-10-24 (prime prove APK):
     - tasto indietro di Android: torna alla pagina precedente come nel
       browser; solo se non c'è niente dietro chiude l'app (prima la
       chiudeva sempre);
     - "Condividi": nella WebView navigator.share non esiste (si finiva su
       "copia link"), quindi lo si collega al foglio di condivisione nativo
       di Android (plugin Share) e le pagine non cambiano. */
  /* Chiude il popup in primo piano (tutti i popup dell'app sono
     .signup-overlay). Ritorna true se ce n'era uno. Prova come farebbe una
     persona: tocco fuori dal riquadro, poi il pulsante "Chiudi/Annulla",
     e solo se nessuno dei due funziona lo nasconde direttamente. */
  function isShown(el) {
    return !!el && el.isConnected && global.getComputedStyle(el).display !== 'none';
  }
  function closeTopPopup() {
    var doc = global.document;
    // pannelli dal basso (Invita / Altro, Spese, Chi porta cosa): Indietro li chiude, non cambia pagina
    var evs = doc.querySelectorAll('body > .ev-sheet.is-on');
    if (evs.length) { var evbg = evs[evs.length - 1].querySelector('.ev-sheet-bg'); if (evbg) { evbg.click(); return true; } }
    var svs = ['expensesSheet', 'itemsSheet'].map(function (id) { return doc.getElementById(id); }).filter(function (e) { return e && e.style.display !== 'none' && isShown(e) && !e.classList.contains('is-closing'); });
    if (svs.length) { var svc = svs[svs.length - 1].querySelector('[data-sheet-close]'); if (svc) { svc.click(); return true; } }
    var all = Array.prototype.slice.call(doc.querySelectorAll('.signup-overlay')).filter(isShown);
    if (!all.length) return false;
    var top = all[all.length - 1];
    top.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    if (isShown(top)) {
      // Solo pulsanti che chiudono e basta: id che finiscono in CloseBtn/
      // CancelBtn, oppure testo ESATTAMENTE "Chiudi", "Annulla", "✕"...
      // (mai "Chiudi votazione", "Annulla evento" e simili).
      var btns = top.querySelectorAll('[id], .list-delete, button, .secondary-btn');
      for (var i = 0; i < btns.length; i++) {
        var id = btns[i].id || '';
        var t = (btns[i].textContent || '').replace('✕', '').trim().toLowerCase();
        if (/(Close|Cancel)Btn$|SrcClose$/.test(id) || /^(chiudi|annulla|close|cancel|non ora|not now)?$/.test(t) && (btns[i].textContent || '').trim() !== '') {
          btns[i].click();
          break;
        }
      }
    }
    if (isShown(top)) top.style.display = 'none';
    var screen = doc.querySelector('.screen.has-open-modal');
    if (screen && !Array.prototype.some.call(doc.querySelectorAll('.signup-overlay'), isShown)) {
      screen.classList.remove('has-open-modal');
    }
    return true;
  }

  if (isNativeApp()) {
    var capPlugins = global.Capacitor.Plugins || {};
    if (capPlugins.App && typeof capPlugins.App.addListener === 'function') {
      capPlugins.App.addListener('backButton', function (ev) {
        // Prima chiude il popup aperto (Fil: "chiude solo il pop up e poi
        // nuovamente chiude la pagina"), poi al tocco dopo torna indietro.
        if (closeTopPopup()) return;
        if (ev && ev.canGoBack) global.history.back();
        else capPlugins.App.exitApp();
      });
    }
    /* Link d'invito (https://seeva.it/evento.html?id=…, /lista-invito…, /amico?token=…):
       Android/iOS aprono l'app, qui si va alla stessa pagina + query
       (2026-11-09). Solo seeva.it; avvio a freddo con getLaunchUrl. */
    var lastDeepLink = '';
    var handleDeepLink = function (url) {
      var m = String(url || '').match(/^https?:\/\/(?:www\.)?seeva\.it\/([^?#]*)([?#].*)?$/i);
      if (!m) return;
      var page = m[1].replace(/\/+$/, '');
      if (!/^(evento|lista-invito|amico)(\.html)?$/i.test(page)) return;
      var target = '/' + page.replace(/\.html$/i, '').toLowerCase() + '.html' + (m[2] || '');
      var here = global.location.pathname + global.location.search + global.location.hash;
      if (target === here || target === lastDeepLink) return;
      lastDeepLink = target;
      setTimeout(function () { lastDeepLink = ''; }, 3000);
      // evento: senza ricaricare (SPA); le altre pagine di invito restano caricamenti veri
      if (/^\/evento\.html/.test(target) && global.SeevaNav) global.SeevaNav.go(target.replace(/^\//, ''));
      else global.location.href = target;
    };
    if (capPlugins.App && typeof capPlugins.App.addListener === 'function') {
      capPlugins.App.addListener('appUrlOpen', function (ev) { handleDeepLink(ev && ev.url); });
    }
    if (capPlugins.App && typeof capPlugins.App.getLaunchUrl === 'function') {
      try { Promise.resolve(capPlugins.App.getLaunchUrl()).then(function (r) { handleDeepLink(r && r.url); }, function () {}); } catch (err) { /* ignora */ }
    }
    if (capPlugins.Share && global.navigator && !global.navigator.share) {
      global.navigator.share = function (data) {
        data = data || {};
        return capPlugins.Share.share({ title: data.title, text: data.text, url: data.url });
      };
    }
  }

  /* ---------- Notifiche nell'app vera (Fil, 2026-10-26) ----------
     Nell'app Android/iPhone niente Web Push: il plugin Capacitor
     PushNotifications chiede il permesso e dà un "token" Firebase, che si
     salva sul server con register_native_push (diventa una riga di
     push_subscriptions che punta alla funzione native-push-relay). Da lì le
     notifiche arrivano come tutte le altre, dalle stesse funzioni. */
  var NATIVE_TOKEN_KEY = 'seeva:nativePushToken';
  function nativePushPlugin() {
    var C = global.Capacitor;
    return (isNativeApp() && C && C.Plugins && C.Plugins.PushNotifications) || null;
  }
  // 'ios' sull'iPhone (token Apple, lo manda direttamente la relay ad APNs),
  // 'android' sugli Android (token Firebase).
  function nativePlatform() {
    var C = global.Capacitor;
    return (C && typeof C.getPlatform === 'function' && C.getPlatform() === 'ios') ? 'ios' : 'android';
  }
  var nativeTokenWaiters = [];
  var nativeListenersReady = false;
  function nativeLinkToPath(url) {
    var u = String(url || 'index.html');
    // https://seeva.it/evento.html?id=… -> evento.html?id=… (le pagine sono dentro l'app)
    var m = u.match(/^https?:\/\/[^/]+\/(.*)$/);
    if (m) u = m[1] || 'index.html';
    return u.replace(/^\//, '') || 'index.html';
  }
  function setupNativePushListeners() {
    var P = nativePushPlugin();
    if (!P || nativeListenersReady) return;
    nativeListenersReady = true;
    if (nativePlatform() === 'android') try { P.createChannel({ id: 'seeva', name: 'seeva', description: 'Inviti, promemoria e commenti', importance: 5, visibility: 1, vibration: true }); } catch (err) { /* ignora */ }
    P.addListener('registration', function (t) {
      var token = t && t.value;
      if (!token) return;
      try { localStorage.setItem(NATIVE_TOKEN_KEY, token); } catch (err) { /* ignora */ }
      if (hasAccount()) supabase.rpc('register_native_push', { p_token: token, p_platform: nativePlatform() }).then(function () {}, function () {});
      nativeTokenWaiters.splice(0).forEach(function (w) { w.resolve(token); });
    });
    P.addListener('registrationError', function (e) {
      nativeTokenWaiters.splice(0).forEach(function (w) { w.reject(new Error((e && e.error) || 'Registrazione notifiche non riuscita')); });
    });
    // Tocco sulla notifica: si apre la pagina giusta dentro l'app.
    var goPath = function (path) { // senza ricaricare, se la pagina e' una di quelle dell'app
      if (global.SeevaNav && /^\/?(evento|index|eventi|notifiche|profilo|amici|crea|passati)\.html/.test(path)) global.SeevaNav.go(path.replace(/^\//, ''));
      else global.location.href = path;
    };
    P.addListener('pushNotificationActionPerformed', function (a) {
      var d = (a && a.notification && a.notification.data) || {};
      // 2026-11-27: pulsanti "Ci sono / Non ci sono" dell'iPhone
      // (SeevaNotificationActions.swift): si apre l'evento con ?rsvp=yes|no,
      // che salva la risposta come i pulsanti del sito (sw.js).
      var act = a && a.actionId;
      if (d.url && (act === 'rsvp_yes' || act === 'rsvp_no')) {
        var path = nativeLinkToPath(d.url);
        goPath(path + (path.indexOf('?') === -1 ? '?' : '&') + 'rsvp=' + (act === 'rsvp_yes' ? 'yes' : 'no'));
        return;
      }
      // Pulsanti "Sì, fatto / No" di "Com'è andata?" (iPhone): ?esito=yes|no.
      if (d.url && (act === 'outcome_yes' || act === 'outcome_no')) {
        var opath = nativeLinkToPath(d.url);
        goPath(opath + (opath.indexOf('?') === -1 ? '?' : '&') + 'esito=' + (act === 'outcome_yes' ? 'yes' : 'no'));
        return;
      }
      if (d.url) goPath(nativeLinkToPath(d.url));
    });
    // Notifica arrivata con l'app aperta: avviso dentro l'app.
    P.addListener('pushNotificationReceived', function (n) {
      var text = ((n && n.title) || '') + (n && n.body ? ' — ' + String(n.body).split('\n')[0] : '');
      var nd = (n && n.data) || {};
      // Toccando l'avviso si apre la pagina della notifica (prima non faceva niente).
      var openIt = nd.url ? function () { global.location.href = nativeLinkToPath(nd.url); } : null;
      if (global.SeevaUI && global.SeevaUI.toast && text) global.SeevaUI.toast(text, openIt);
    });
  }
  if (nativePushPlugin()) {
    setupNativePushListeners();
    // Permesso già dato: si rinnova il token a ogni avvio (Firebase può cambiarlo).
    nativePushPlugin().checkPermissions().then(function (p) {
      if (p && p.receive === 'granted' && hasAccount()) nativePushPlugin().register();
    }, function () {});
  }

  function isPushSupported() {
    if (isNativeApp()) return !!nativePushPlugin();
    return !!(global.navigator && 'serviceWorker' in global.navigator && global.PushManager);
  }

  // Il browser vuole la chiave VAPID come Uint8Array, non come la stringa
  // base64-url che genera il tool che l'ha creata: questa la converte.
  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var rawData = global.atob(base64);
    var outputArray = new Uint8Array(rawData.length);
    for (var i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
  }

  async function ensureServiceWorkerRegistered() {
    if (isNativeApp() || !isPushSupported()) return null;
    return global.navigator.serviceWorker.register('sw.js');
  }

  // Registrato in background appena il file si carica (non serve aver
  // dato il permesso per le notifiche): così quando l'utente preme
  // "Attiva" nel profilo non deve aspettare la registrazione del service
  // worker, è già pronta.
  // 2026-10-26: un attimo DOPO che la pagina è pronta, perché ora il
  // service worker scarica anche tutti i file dell'app (vedi sw.js) e non
  // deve rubare banda alla prima apertura di chi arriva da un invito.
  if (global.navigator && global.navigator.serviceWorker) {
    var registerLater = function () {
      global.setTimeout(function () {
        ensureServiceWorkerRegistered().catch(function () { /* silenzioso: se fallisce qui, si vedrà comunque quando l'utente prova ad attivarle */ });
      }, global.navigator.serviceWorker.controller ? 0 : 1500);
    };
    if (global.document && global.document.readyState === 'complete') registerLater();
    else global.addEventListener('load', registerLater, { once: true });
  }

  async function isPushSubscribed() {
    if (!isPushSupported()) return false;
    if (isNativeApp()) {
      var perm = await nativePushPlugin().checkPermissions();
      var hasToken = false;
      try { hasToken = !!localStorage.getItem(NATIVE_TOKEN_KEY); } catch (err) { /* ignora */ }
      return !!(perm && perm.receive === 'granted' && hasToken);
    }
    var reg = await global.navigator.serviceWorker.getRegistration('sw.js');
    if (!reg) return false;
    var sub = await reg.pushManager.getSubscription();
    return !!sub;
  }

  async function subscribeToPush() {
    if (!isPushSupported()) throw new Error('Le notifiche push non sono supportate su questo browser o dispositivo.');
    if (!hasAccount()) throw new Error('Serve un account per attivare le notifiche push.');

    if (isNativeApp()) {
      var P = nativePushPlugin();
      setupNativePushListeners();
      var perm = await P.requestPermissions();
      if (!perm || perm.receive !== 'granted') throw new Error('Permesso per le notifiche non concesso.');
      var token = await new Promise(function (resolve, reject) {
        nativeTokenWaiters.push({ resolve: resolve, reject: reject });
        global.setTimeout(function () { reject(new Error('Il telefono non ha risposto, riprova tra poco.')); }, 15000);
        P.register();
      });
      var regRes = await supabase.rpc('register_native_push', { p_token: token, p_platform: nativePlatform() });
      if (regRes.error) throw new Error(regRes.error.message);
      return true;
    }

    var permission = await global.Notification.requestPermission();
    if (permission !== 'granted') throw new Error('Permesso per le notifiche non concesso.');

    var reg = await ensureServiceWorkerRegistered();
    if (!reg) throw new Error('Non sono riuscito a registrare il service worker.');
    await global.navigator.serviceWorker.ready;

    var sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
    }

    var acc = getAccount();
    var subJSON = sub.toJSON();
    var upsertRes = await supabase.from('push_subscriptions').upsert({
      account_id: acc.id,
      endpoint: sub.endpoint,
      p256dh: subJSON.keys && subJSON.keys.p256dh,
      auth: subJSON.keys && subJSON.keys.auth,
      user_agent: global.navigator.userAgent || null
    }, { onConflict: 'account_id,endpoint' });

    if (upsertRes.error) throw new Error(upsertRes.error.message);
    return true;
  }

  // Stesso controllo duplicato nell'head di ogni pagina (per --app-height):
  // qui serve per decidere SE proporre le notifiche push, non per lo stile.
  // Solo dentro l'app aggiunta alla schermata Home ha senso chiederle: in
  // una scheda normale di Safari su iPhone non arriverebbero comunque
  // (limite di iOS), su desktop/scheda normale il permesso del browser è
  // già sufficiente da solo, senza bisogno di un nostro popup aggiuntivo.
  function isStandaloneApp() {
    return !!((global.matchMedia && global.matchMedia('(display-mode: standalone)').matches) || global.navigator.standalone === true);
  }

  /* Fil, 2026-07-19: "le notifiche sono molto importanti per noi" -- oltre
     al toggle in Profilo, si propone attivamente l'attivazione a chi si
     registra o fa login (solo nell'app da Home, vedi isStandaloneApp).
     Non si richiede mai se: non siamo in standalone, il browser non supporta
     le push, non c'è un account, sono già attive, o il permesso è già stato
     negato in modo permanente dal browser (in quel caso richiedere di nuovo
     non farebbe comparire nulla, solo un altro "no" automatico). Chi invece
     chiude il nostro popup senza scegliere ("Non ora") NON viene segnato da
     nessuna parte: la prossima volta che fa login gli si ripropone, come
     deciso esplicitamente da Fil (mai più dopo un rifiuto vero, sempre se
     ignorata). */
  async function shouldOfferPushPrompt() {
    if (!isStandaloneApp() && !isNativeApp()) return false;
    if (!isPushSupported()) return false;
    if (!hasAccount()) return false;
    if (!isNativeApp() && global.Notification && global.Notification.permission === 'denied') return false;
    var alreadySubscribed = false;
    try {
      alreadySubscribed = await isPushSubscribed();
    } catch (err) { /* in dubbio, meglio proporla che tenerla nascosta */ }
    return !alreadySubscribed;
  }

  async function unsubscribeFromPush() {
    if (!isPushSupported()) return;
    if (isNativeApp()) {
      var tok = null;
      try { tok = localStorage.getItem(NATIVE_TOKEN_KEY); localStorage.removeItem(NATIVE_TOKEN_KEY); } catch (err) { /* ignora */ }
      if (tok && hasAccount()) await supabase.rpc('unregister_native_push', { p_token: tok });
      try { await nativePushPlugin().unregister(); } catch (err) { /* ignora */ }
      return;
    }
    var reg = await global.navigator.serviceWorker.getRegistration('sw.js');
    if (!reg) return;
    var sub = await reg.pushManager.getSubscription();
    if (!sub) return;

    var endpoint = sub.endpoint;
    await sub.unsubscribe();

    if (hasAccount()) {
      var acc = getAccount();
      var deleteRes = await supabase.from('push_subscriptions').delete().eq('account_id', acc.id).eq('endpoint', endpoint);
      if (deleteRes.error) throw new Error(deleteRes.error.message);
    }
  }

  /* ---------- liste amici ----------
     Solo chi ha un account può creare liste (ed eventi): lo si controlla lato
     client (SeevaData.hasAccount()) prima di mostrare i form, dato che
     l'app non ha un vero login/sessione a livello di database.

     Una lista è solo un elenco privato di nomi ad uso di chi la crea (Fil +
     Virgi, 2026-07-05): niente più link di invito né conferma da parte di chi
     ci sta dentro. Serve solo a compilare più in fretta gli invitati quando
     crei un evento: i nomi scelti vengono COPIATI sull'evento al momento
     della creazione (vedi event_invitees più sotto) e da lì in poi lista ed
     evento non hanno più nulla in comune. Il "chi sei tra questi nomi" +
     conferma d'identità ora vive a livello di evento, non più di lista. */

  /* ownerAccountId serve solo lato client per capire "questa lista è mia?"
     (usato da notifiche.html); non è mai stato un dato sensibile, dato che
     friend_lists è già una tabella a lettura pubblica (vedi le policy RLS). */

  function mapFriend(f) {
    return {
      id: f.id,
      name: f.name,
      accountId: f.account_id || null,
      linkStatus: f.link_status || 'none',
      requestedAt: f.requested_at || null,
      acceptedAt: f.accepted_at || null,
      inviteToken: f.invite_token || null
    };
  }

  function mapFriendList(list) {
    return {
      id: list.id,
      name: list.name,
      ownerAccountId: list.owner_account_id || null,
      ownerName: list.owner_name || '',
      friends: (list.friends || []).map(mapFriend)
    };
  }

  var FRIEND_LIST_SELECT = 'id, name, owner_account_id, owner_name, '
    + 'friends(id, name, account_id, link_status, requested_at, accepted_at, invite_token)';

  /* Più recenti in cima, le più vecchie scendendo (Fil, 2026-07-05).
     IMPORTANTE (bug corretto 2026-07-10, segnalato da Fil dopo un test con
     un'amica): questa query non filtrava per proprietario, quindi tornava
     le liste amici di TUTTI gli utenti — ognuno vedeva (e poteva modificare
     o cancellare) anche le liste di chiunque altro, con risultati che
     "saltavano" da un telefono all'altro. Ora si limita alle liste create
     da chi sta guardando. */
  async function getFriendLists() {
    var acc = getAccount();
    if (!acc || !acc.id) return [];
    var res = await supabase
      .from('friend_lists')
      .select(FRIEND_LIST_SELECT)
      .eq('owner_account_id', acc.id)
      .order('created_at', { ascending: false });
    if (res.error) throwSupabaseError(res.error);
    var lists = (res.data || []).map(mapFriendList);
    try { localStorage.setItem(LAST_FRIEND_LISTS_KEY, JSON.stringify({ a: acc.id, t: Date.now(), v: lists })); } catch (err) { /* ignora */ }
    return lists;
  }

  // Ultime liste amici viste (Fil, 2026-10-24, "lampo bianco" cambiando
  // scheda): Amici si disegna subito con queste, poi si aggiorna.
  var LAST_FRIEND_LISTS_KEY = 'seeva:lastFriendLists';
  function getFriendListsInstant() {
    try {
      var acc = getAccount();
      var raw = localStorage.getItem(LAST_FRIEND_LISTS_KEY);
      if (!acc || !raw) return null;
      var parsed = JSON.parse(raw);
      return (parsed && parsed.a === acc.id && Array.isArray(parsed.v)) ? parsed.v : null;
    } catch (err) { return null; }
  }

  async function getFriendListById(id) {
    if (!id) return null;
    var res = await supabase
      .from('friend_lists')
      .select(FRIEND_LIST_SELECT)
      .eq('id', id)
      .maybeSingle();
    if (res.error) throwSupabaseError(res.error);
    return res.data ? mapFriendList(res.data) : null;
  }

  /* Solo un account registrato può creare una lista: il nome del creatore
     viene "fotografato" al momento della creazione (così resta leggibile
     anche se in futuro l'account collegato cambia username o viene rimosso). */
  async function createFriendList(name) {
    var acc = getAccount();
    if (!acc || !acc.id) throw new Error('Devi creare un profilo per creare una lista amici.');

    var res = await supabase
      .from('friend_lists')
      .insert({
        name: (name || 'Lista senza nome').trim(),
        owner_account_id: acc.id,
        owner_name: acc.username || ''
      })
      .select('id, name, owner_name')
      .single();
    if (res.error) throwSupabaseError(res.error);
    return {
      id: res.data.id,
      name: res.data.name,
      ownerName: res.data.owner_name || '',
      friends: []
    };
  }

  async function deleteFriendList(listId) {
    var acc = getAccount();
    var res = await supabase
      .from('friend_lists')
      .delete()
      .eq('id', listId)
      .eq('owner_account_id', acc && acc.id ? acc.id : '__no-account__');
    if (res.error) throwSupabaseError(res.error);
  }

  /* Controllo di proprietà prima di aggiungere/togliere un amico: "friends"
     non ha una colonna owner propria (appartiene a una lista tramite
     friend_list_id), quindi si verifica sulla lista genitore. Stesso bug e
     stessa data di getFriendLists() qui sopra — senza questo controllo era
     possibile modificare la lista di qualcun altro semplicemente avendone
     l'id (che peraltro arrivava già in chiaro dal bug di getFriendLists). */
  async function assertOwnsFriendList(listId) {
    var acc = getAccount();
    if (!acc || !acc.id) throw new Error('Devi creare un profilo per gestire le liste amici.');
    var list = await getFriendListById(listId);
    if (!list || list.ownerAccountId !== acc.id) throw new Error('Questa lista non è tua.');
  }

  /* accountId (opzionale) è il collegamento scelto dalla ricerca username+foto
     (vedi SeevaUI.attachAccountSearch in script.js e il documento
     "ci-siamo-omonimi.pdf"). Aggiornamento 2026-07-12 (Opzione B, "amicizia
     vera"): scegliere un account qui NON lo collega più subito per sempre —
     parte una richiesta ("pending"), e resta un collegamento debole finché
     il destinatario non la accetta da Notifiche (vedi respondFriendRequest).
     Solo dopo l'accettazione (link_status 'accepted') gli eventi futuri
     creati con questa lista lo riconoscono senza dover riconfermare ogni
     volta. */
  async function addFriendToList(listId, friendName, accountId, phone) {
    var name = (friendName || '').trim();
    if (!name) return null;
    await assertOwnsFriendList(listId);
    var row = { friend_list_id: listId, name: name, account_id: accountId || null };
    if (accountId) {
      row.link_status = 'pending';
      row.requested_at = new Date().toISOString();
    }
    var res = await supabase
      .from('friends')
      .insert(row)
      .select('id, name, account_id, link_status, requested_at, accepted_at, invite_token')
      .single();
    if (res.error) throwSupabaseError(res.error);
    if (accountId) notifyFriendRequest(res.data.id);
    // nome scritto a mano dalla rubrica, col suo numero: indizio per collegarlo quando si iscrive
    if (!accountId && phone && PHONE_FEATURE && typeof normalizePhone === 'function') {
      var fp = normalizePhone(phone);
      if (fp.ok) { try { await supabase.rpc('add_friend_phones', { p_list: listId, p_items: [{ name: name, phone: fp.e164 }] }); } catch (errPh4) { /* non blocca */ } }
    }
    return mapFriend(res.data);
  }

  /* Email "qualcuno vuole aggiungerti come amico vero" (Edge Function
     "notify-friend-request" + Resend, Fil 2026-07-19), quando una riga
     'friends' passa in link_status='pending' — sia dal primo collegamento
     sopra (addFriendToList con un accountId scelto dalla ricerca) sia da un
     ricollegamento successivo (requestFriendLink qui sotto). Come le altre
     email dell'app: basta l'id della riga, la Edge Function rilegge da sola
     destinatario e mittente. Fire and forget: non deve mai bloccare la
     richiesta, che resta comunque visibile in-app su notifiche.html. */
  function notifyFriendRequest(friendId) {
    if (!friendId) return;
    supabase.functions.invoke('notify-friend-request', { body: { friendId: friendId } })
      .catch(function (err) { /* non blocca la richiesta */ });
  }

  /* Collega (o ricollega) un amico già in lista a un account trovato con la
     ricerca, in un secondo momento — stessa logica di addFriendToList sopra,
     ma su una riga che esiste già. Passa dall'RPC perché il controllo "sei
     davvero il proprietario di questa lista" va rifatto lato server (l'RPC è
     SECURITY DEFINER, bypassa le RLS). */
  async function requestFriendLink(friendId, targetAccountId) {
    var res = await supabase.rpc('request_friend_link', {
      p_friend_id: friendId,
      p_target_account_id: targetAccountId
    });
    if (res.error) throwSupabaseError(res.error);
    notifyFriendRequest(friendId);
    return res.data;
  }

  /* Le richieste di amicizia in attesa dove IO sono il destinatario (vedi
     notifiche.html): solo id/nome lista/username di chi invita, niente
     altro. */
  async function getMyPendingFriendRequests() {
    var res = await supabase.rpc('get_my_pending_friend_requests');
    if (res.error) throwSupabaseError(res.error);
    return (res.data || []).map(function (row) {
      return {
        friendId: row.friend_id,
        friendListName: row.friend_list_name,
        ownerUsername: row.owner_username,
        requestedAt: row.requested_at
      };
    });
  }

  /* Accetta o rifiuta una richiesta ricevuta: l'RPC verifica da sola che sia
     davvero rivolta a me (auth.uid()), non c'è modo di accettare/rifiutare
     per conto di qualcun altro. */
  async function respondFriendRequest(friendId, accept) {
    var res = await supabase.rpc('respond_friend_request', {
      p_friend_id: friendId,
      p_accept: !!accept
    });
    if (res.error) throwSupabaseError(res.error);
    return res.data;
  }

  /* Percorso alternativo "link personale per questo amico": aprirlo da loggati
     conferma subito, senza passare da un "pending" prima (stesso spirito del
     link diretto di un evento in amico.html: il link stesso è il consenso). */
  async function acceptFriendInviteToken(token) {
    var res = await supabase.rpc('accept_friend_invite_token', { p_token: token });
    if (res.error) throwSupabaseError(res.error);
    return res.data;
  }

  /* Ricerca account per username (Opzione A del documento omonimi): usata dai
     suggerimenti mentre scrivi un nome, in amici.html e in crea.html. Aperta
     a tutti gli account registrati (Fil, 2026-07-17: una versione ristretta
     ai soli amici/invitati passati rendeva impossibile trovare qualcuno per
     la prima volta — proprio il caso d'uso principale di amici.html).

     Confronta anche nome e cognome veri, non solo lo username (utile per chi
     scrive "Michela Zecchin" e sull'app quella persona è "michi"): il
     confronto avviene TUTTO dentro la funzione server (search_accounts, RPC),
     nome/cognome non vengono mai restituiti al client — solo id/username/
     foto, come già prima. Vedi la funzione lato Supabase per la logica di
     confronto token per token. */
  async function searchAccounts(query) {
    var q = (query || '').trim();
    if (q.length < 2) return [];
    var res = await supabase.rpc('search_accounts', { p_query: q });
    if (res.error) return [];
    return (res.data || []).map(function (row) {
      return { id: row.id, username: row.username, avatarUrl: row.avatar_url };
    });
  }

  /* Ricerca persone per la schermata "Cerca e aggiungi" (2026-10-25):
     come searchAccounts ma torna anche nome e cognome (search_people). */
  async function searchPeople(query) {
    var q = (query || '').trim();
    if (q.length < 2) return [];
    try {
      var res = await supabase.rpc('search_people', { p_query: q });
      if (res.error) return [];
      return (res.data || []).map(function (row) {
        return { id: row.id, username: row.username, avatarUrl: row.avatar_url, fullName: row.full_name || '' };
      });
    } catch (err) { return []; }
  }

  /* Rubrica iPhone (2026-11-27, ios-nativo.js): chi dei contatti scelti è
     già su seeva. Arrivano SOLO impronte SHA-256 delle email (mai nomi,
     numeri o email in chiaro), e solo dopo il consenso della persona.
     Se la funzione sul server non c'è ancora (SQL da applicare) -> []. */
  async function matchContactHashes(hashes) {
    var list = (hashes || []).filter(function (h) { return /^[0-9a-f]{64}$/.test(String(h)); }).slice(0, 300);
    if (!list.length || !hasAccount()) return [];
    try {
      var res = await supabase.rpc('match_contact_emails', { p_hashes: list });
      if (res.error) return [];
      return (res.data || []).map(function (row) {
        return { id: row.id, username: row.username, avatarUrl: row.avatar_url, fullName: row.full_name || '', hash: row.email_hash };
      });
    } catch (err) { return []; }
  }

  async function removeFriendFromList(listId, friendId) {
    await assertOwnsFriendList(listId);
    var res = await supabase.from('friends').delete().eq('id', friendId);
    if (res.error) throwSupabaseError(res.error);
  }

  /* Accede con un account già esistente (email + password), anche creato
     da un altro telefono: se le credenziali sono corrette, questo dispositivo
     lo adotta come proprio account locale, esattamente come dopo una
     registrazione. Usato dal flusso di invito (amico.html) e da profilo.html. */
  async function loginAccount(email, password) {
    var signInRes = await supabase.auth.signInWithPassword({
      email: (email || '').trim(),
      password: password || ''
    });
    if (signInRes.error) throw new Error('Email o password non corretti');

    var profileRes = await supabase.rpc('get_own_account');
    if (profileRes.error) throwSupabaseError(profileRes.error);
    if (!profileRes.data) throw new Error('Profilo non trovato.');

    var acc = { id: profileRes.data.id, username: profileRes.data.username, avatarUrl: profileRes.data.avatarUrl || '' };
    saveAccountLocal(acc);
    await adoptGuestAnswers();
    return acc;
  }

  /* Chiede il reset della password per una email (Edge Function
     "request-password-reset" + Resend). Risponde sempre "ok" indipendentemente
     dal fatto che l'email esista o no: non deve mai rivelare quali email sono
     registrate. Se l'email esiste davvero, arriva un link per sceglierne una
     nuova (vedi resetPassword). */
  async function requestPasswordReset(email) {
    var res = await supabase.functions.invoke('request-password-reset', { body: { email: (email || '').trim(), lang: window.SeevaI18n ? SeevaI18n.lang : 'it' } });
    if (res.error) throwSupabaseError(res.error);
    return true;
  }

  /* Completa il reset con il token ricevuto via email (letto da
     profilo.html?resetToken=...): se il token è valido e non scaduto, imposta
     la nuova password e questo dispositivo adotta subito l'account, come
     dopo un login normale. */
  async function resetPassword(token, newPassword) {
    var res = await supabase.rpc('reset_password_with_token', {
      p_token: token,
      p_new_password: newPassword || ''
    });
    if (res.error) throwSupabaseError(res.error);

    // La password è cambiata sia in accounts che in auth.users (vedi RPC),
    // ma questo dispositivo non ha ancora una sessione vera: la prende ora,
    // stessa email restituita dalla RPC + la password appena scelta.
    var signInRes = await supabase.auth.signInWithPassword({ email: res.data.email, password: newPassword || '' });
    if (signInRes.error) throwSupabaseError(signInRes.error);

    var acc = { id: res.data.id, username: res.data.username, avatarUrl: res.data.avatarUrl || '' };
    saveAccountLocal(acc);
    await adoptGuestAnswers();
    return acc;
  }

  /* ---------- accedi con Google ----------
     Fil, 2026-07-12: "come tutti gli altri siti al mondo". Da Google arrivano
     solo email + nome + cognome + foto (scope standard "openid email
     profile"): niente password (Google gestisce l'accesso, noi non la
     vediamo mai) e niente data di nascita (dato troppo sensibile per lo
     scope base). Username e data di nascita restano da chiedere a parte, una
     sola volta, la prima volta che arriva qualcuno da Google. */

  /* Apre la schermata di consenso Google. redirectTo torna sulla STESSA
     pagina (profilo.html): dopo il consenso Supabase aggiunge da solo i
     parametri della sessione nell'URL e il client li legge in automatico
     (detectSessionInUrl, comportamento di default di supabase-js).
     Fil, 2026-07-20: prima era window.location.origin, quindi chi partiva
     da un segnalibro/PWA sul vecchio dominio Vercel tornava lì anche dopo
     Google — usa sempre SITE_URL (il dominio vero), non da dove si è
     partiti. NB: perché funzioni davvero, seeva.it deve anche essere nella
     lista "Redirect URLs" del pannello Supabase (Authentication → URL
     Configuration) — altrimenti Supabase ignora questo valore e torna comunque
     al suo "Site URL" configurato lì, non qui nel codice. */
  async function signInWithGoogle() {
    var res = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: SITE_URL + window.location.pathname }
    });
    if (res.error) throwSupabaseError(res.error);
    // Non c'è altro da fare qui: signInWithOAuth porta via dalla pagina
    // (redirect vero verso Google), il resto succede al ritorno.
  }

  /* ---------- Accedi con Apple (solo app iPhone, Fil 2026-10-29) ----------
     Il riquadro "Accedi con Apple" (Face ID) lo apre il pezzetto nativo
     SeevaAppleSignIn (SceneDelegate.swift); Apple restituisce un "token"
     firmato che Supabase verifica (provider Apple, Client ID it.seeva.app).
     Poi si prosegue ESATTAMENTE come col primo accesso Google: se il profilo
     c'è già si entra, altrimenti si chiedono nome utente e data di nascita
     (getGoogleSignupState / completeGoogleProfile valgono per tutti e due).
     Nome e cognome Apple li dà solo al PRIMO accesso: si salvano subito nei
     dati dell'utente Supabase così non si perdono.
     Ritorna null se la persona chiude il riquadro senza accedere. */
  var appleSignInPluginRef = null;
  function appleSignInPlugin() {
    var C = global.Capacitor;
    // 2026-11-26: il pulsante si vede solo con la classe seeva-ios, quindi se la
    // classe c'è il plugin si prova comunque (prima, in certi casi, dava
    // "funziona solo nell'app per iPhone" pur essendo nell'app).
    var iosClass = !!(global.document && global.document.documentElement && global.document.documentElement.classList.contains('seeva-ios'));
    var isIos = !!(C && typeof C.getPlatform === 'function' && C.getPlatform() === 'ios');
    if (!C || !((isNativeApp() && isIos) || iosClass)) return null;
    // 2026-11-26: nell'app iPhone window.Capacitor NON ha registerPlugin (il core
    // e' solo il native-bridge iniettato): si chiama il plugin con
    // Capacitor.Plugins / nativePromise / webkit bridge, in quest'ordine.
    if (!appleSignInPluginRef) {
      appleSignInPluginRef = {
        signIn: function (opts) {
          opts = opts || {};
          var CC = global.Capacitor;
          if (CC && typeof CC.registerPlugin === 'function') return CC.registerPlugin('SeevaAppleSignIn').signIn(opts);
          if (CC && CC.Plugins && CC.Plugins.SeevaAppleSignIn && typeof CC.Plugins.SeevaAppleSignIn.signIn === 'function') return CC.Plugins.SeevaAppleSignIn.signIn(opts);
          if (CC && typeof CC.nativePromise === 'function') return CC.nativePromise('SeevaAppleSignIn', 'signIn', opts);
          var wk = global.webkit && global.webkit.messageHandlers && global.webkit.messageHandlers.bridge;
          if (wk) {
            return new Promise(function (resolve, reject) {
              var cb = 'seevaApple' + Date.now();
              global[cb] = function (r) { delete global[cb]; resolve(r); };
              global[cb + 'e'] = function (e) { delete global[cb + 'e']; reject(e); };
              wk.postMessage({ type: 'message', callbackId: cb, pluginId: 'SeevaAppleSignIn', methodName: 'signIn', options: opts });
            });
          }
          return Promise.reject(new Error('plugin Apple non raggiungibile'));
        }
      };
    }
    return appleSignInPluginRef;
  }
  function isAppleSignInAvailable() {
    return !!appleSignInPlugin();
  }
  /* Per la revoca Apple all'eliminazione account (vedi deleteOwnAccount):
     solo nell'app iPhone e solo se l'utente Supabase ha un'identità Apple.
     Ritorna il codice o null (mai errori). */
  async function getAppleCodeForRevoke() {
    var P = appleSignInPlugin();
    if (!P) return null;
    try {
      var u = await supabase.auth.getUser();
      var user = u && u.data && u.data.user;
      if (!user) return null;
      var ids = Array.isArray(user.identities) ? user.identities : [];
      var am = user.app_metadata || {};
      var usesApple = ids.some(function (i) { return i && i.provider === 'apple'; }) ||
        am.provider === 'apple' || (Array.isArray(am.providers) && am.providers.indexOf('apple') !== -1);
      if (!usesApple) return null;
      var r = await P.signIn({});
      return (r && r.authorizationCode) ? String(r.authorizationCode) : null;
    } catch (err) {
      return null;
    }
  }
  async function sha256Hex(text) {
    var buf = await global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  async function signInWithApple() {
    var P = appleSignInPlugin();
    if (!P) throw new Error('L\'accesso con Apple funziona solo nell\'app per iPhone. [diag: cap=' + (!!global.Capacitor) + ' native=' + isNativeApp() + ' plat=' + (global.Capacitor && global.Capacitor.getPlatform ? global.Capacitor.getPlatform() : '?') + ' reg=' + (!!(global.Capacitor && global.Capacitor.registerPlugin)) + ']');
    // "nonce": numero casuale usa-e-getta, Apple lo mette (cifrato) dentro il
    // token e Supabase controlla che corrisponda: un token rubato non serve.
    var rawNonce = null, hashedNonce = null;
    try {
      if (global.crypto && global.crypto.subtle && global.crypto.getRandomValues) {
        var bytes = new Uint8Array(16);
        global.crypto.getRandomValues(bytes);
        rawNonce = Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        hashedNonce = await sha256Hex(rawNonce);
      }
    } catch (err) { rawNonce = null; hashedNonce = null; }

    var r;
    try {
      r = await P.signIn(hashedNonce ? { nonce: hashedNonce } : {});
    } catch (err) {
      if (err && (err.code === 'CANCELED' || /cancel|annull/i.test(String(err.message || '')))) return null;
      throw err;
    }
    if (!r || !r.identityToken) throw new Error('Apple non ha risposto, riprova.');

    var opts = { provider: 'apple', token: r.identityToken };
    if (rawNonce) opts.nonce = rawNonce;
    var res = await supabase.auth.signInWithIdToken(opts);
    if (res.error) throwSupabaseError(res.error);

    var given = String(r.givenName || '').trim();
    var family = String(r.familyName || '').trim();
    if (given || family) {
      try {
        await supabase.auth.updateUser({ data: { given_name: given, family_name: family, full_name: (given + ' ' + family).trim() } });
      } catch (err) { /* non grave: il nome si può scrivere dopo nel profilo */ }
    }
    return getGoogleSignupState();
  }

  /* ---------- "Continua con Google" NATIVO (solo app Android, 2026-11-29) ----------
     Nella WebView dell'app Google blocca il login web (disallowed_useragent):
     il riquadro con gli account Google lo apre il plugin nativo
     SeevaGoogleSignIn (SeevaGoogleSignInPlugin.java, Credential Manager), che
     restituisce un ID token; Supabase lo verifica (provider Google, Client ID
     Web) e poi si prosegue come col login Google del sito: profilo già fatto
     -> dentro; prima volta -> nome utente + data di nascita
     (getGoogleSignupState / completeGoogleProfile).
     Sul sito e sull'iPhone non cambia niente: googleNativePlugin() è null. */
  var googleNativePluginRef = null;
  function googleNativePlugin() {
    var C = global.Capacitor;
    if (!isNativeApp() || !C || typeof C.getPlatform !== 'function' || C.getPlatform() !== 'android') return null;
    if (!googleNativePluginRef) {
      if (typeof C.registerPlugin === 'function') googleNativePluginRef = C.registerPlugin('SeevaGoogleSignIn');
      else if (C.Plugins && C.Plugins.SeevaGoogleSignIn) googleNativePluginRef = C.Plugins.SeevaGoogleSignIn;
      else return null;
    }
    return googleNativePluginRef;
  }
  /* true se il tasto Google nativo si può mostrare: app Android con il
     plugin dentro (APK nuovo) E Client ID configurato nella build.
     APK vecchio o Client ID mancante -> false, tasto nascosto come prima. */
  var googleNativeAvailablePromise = null;
  function isGoogleNativeAvailable() {
    if (!googleNativeAvailablePromise) {
      var P = googleNativePlugin();
      googleNativeAvailablePromise = !P ? Promise.resolve(false)
        : Promise.resolve().then(function () { return P.isAvailable({}); })
          .then(function (r) { return !!(r && r.available); }, function () { return false; });
    }
    return googleNativeAvailablePromise;
  }
  function isGoogleNativeApp() {
    return !!googleNativePlugin();
  }
  // Classe su <html> per il CSS: mostra "Continua con Google" nell'app Android.
  if (isNativeApp() && global.document && global.document.documentElement) {
    isGoogleNativeAvailable().then(function (ok) {
      if (ok) global.document.documentElement.classList.add('seeva-google-native');
    });
  }
  /* 2026-12-02: se un passaggio del login Google nativo si pianta, l'errore
     dice quale (prima restava tutto fermo senza messaggi). */
  function withStageTimeout(promise, ms, label) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error(label)); }, ms);
      Promise.resolve(promise).then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }
  async function signInWithGoogleNative() {
    var P = googleNativePlugin();
    if (!P) throw new Error('L\'accesso con Google nativo funziona solo nell\'app Android.');
    // nonce come per Apple: a Google va la versione "hashata", a Supabase quella vera.
    var rawNonce = null, hashedNonce = null;
    try {
      if (global.crypto && global.crypto.subtle && global.crypto.getRandomValues) {
        var bytes = new Uint8Array(16);
        global.crypto.getRandomValues(bytes);
        rawNonce = Array.prototype.map.call(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
        hashedNonce = await sha256Hex(rawNonce);
      }
    } catch (err) { rawNonce = null; hashedNonce = null; }

    var r;
    try {
      r = await P.signIn(hashedNonce ? { nonce: hashedNonce } : {});
    } catch (err) {
      if (err && (err.code === 'CANCELED' || /cancel|annull/i.test(String(err.message || '')))) return null;
      throw err;
    }
    if (!r || !r.idToken) throw new Error('Google non ha risposto, riprova.');
    if (global.console) console.log('[google] token ricevuto dal telefono (passaggio 1 ok)');

    var opts = { provider: 'google', token: r.idToken };
    if (rawNonce) opts.nonce = rawNonce;
    var res = await withStageTimeout(supabase.auth.signInWithIdToken(opts), 20000, 'Supabase non risponde (passaggio 2)');
    if (res.error) throwSupabaseError(res.error);
    // 2026-11-30: la sessione appena creata si passa direttamente, senza
    // riaspettare onAuthStateChange (se scadeva il timeout risultava "nessuna
    // sessione" e l'app restava ferma sulla schermata di accesso, in silenzio).
    var sess = res.data && res.data.session;
    if (!sess) throw new Error('Google ha risposto ma l\'accesso non e\' stato completato, riprova.');
    var st = await withStageTimeout(getGoogleSignupState(sess), 20000, 'Profilo non letto (passaggio 3)');
    if (!st) throw new Error('Accesso con Google non completato, riprova.');
    return st;
  }

  /* Aspetta che supabase-js abbia finito di leggere un eventuale redirect di
     ritorno da Google prima di guardare la sessione. supabase.auth.getSession()
     chiamato subito al caricamento della pagina può arrivare PRIMA che il
     client abbia processato i parametri che Google ha appena messo nell'URL:
     in quel caso la sessione risulta ancora "assente" anche se in realtà è
     appena arrivata, e chi ha appena fatto accesso con Google si ritrova
     rimandato sulla schermata Registrati/Accedi invece di entrare (bug
     osservato da Fil, 2026-07-20: al secondo tentativo su "Accedi" entra
     subito, senza chiedere niente, perché nel frattempo la sessione si è
     stabilita). onAuthStateChange, appena ci si iscrive, consegna lo stato
     vero e proprio DOPO che l'inizializzazione (compresa la lettura
     dell'URL) è finita: aspettarlo risolve la corsa. Timeout di sicurezza
     breve per non bloccare chi non sta affatto tornando da Google. */
  function waitForAuthReady() {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () { finish(null); }, 2500);
      var sub = null;
      function finish(session) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (sub) { try { sub.data.subscription.unsubscribe(); } catch (e) {} }
        resolve(session);
      }
      sub = supabase.auth.onAuthStateChange(function (event, session) {
        finish(session || null);
      });
    });
  }

  /* Da chiamare a ogni caricamento di profilo.html PRIMA di guardare
     hasAccount(): capisce se questo dispositivo sta tornando da un login
     Google appena fatto. Tre casi:
     - nessuna sessione Supabase Auth attiva → null (flusso normale, invariato)
     - sessione attiva e profilo già esistente (Google usato altre volte, o da
       un altro telefono) → adotta subito l'account, come un login normale
     - sessione attiva ma NESSUN profilo ancora → prima volta con Google,
       serve completare username + data di nascita (vedi completeGoogleProfile) */
  async function getGoogleSignupState(sessionHint) {
    var session = sessionHint || await waitForAuthReady();
    if (!session || !session.user) return null;

    var res = await supabase.rpc('get_own_account');
    if (!res.error && res.data) {
      var acc = { id: res.data.id, username: res.data.username, avatarUrl: res.data.avatarUrl || '' };
      saveAccountLocal(acc);
      await adoptGuestAnswers();
      return { needsProfile: false, account: acc };
    }

    var meta = session.user.user_metadata || {};
    var fullName = meta.full_name || meta.name || '';
    var nameParts = fullName.split(' ');
    return {
      needsProfile: true,
      suggested: {
        email: session.user.email || '',
        firstName: meta.given_name || nameParts[0] || '',
        lastName: meta.family_name || nameParts.slice(1).join(' ') || '',
        avatarUrl: meta.avatar_url || meta.picture || ''
      }
    };
  }

  /* Completa il profilo dopo il primo accesso con Google: sessione già
     attiva (auth.uid() la vede da sola), qui si scelgono solo username e
     data di nascita, il resto arriva da Google (vedi RPC lato server). */
  async function completeGoogleProfile(input) {
    var res = await supabase.rpc('complete_google_profile', {
      p_username: (input.username || '').trim(),
      p_nome: (input.firstName || '').trim() || null,
      p_cognome: (input.lastName || '').trim() || null,
      p_data_nascita: input.birthDate || null,
      p_avatar_url: input.avatarUrl || null
    });
    if (res.error) throwSupabaseError(res.error);

    var acc = { id: res.data.id, username: res.data.username, avatarUrl: res.data.avatarUrl || '' };
    saveAccountLocal(acc);
    trackStep('signup_done');
    await adoptGuestAnswers();
    return acc;
  }

  /* ---------- eventi ----------
     Ogni evento porta con sé le sue date proposte (dateOptions) e chi ha
     risposto (participants), rinominate con gli stessi nomi che usava la
     versione con localStorage, così il resto dell'app non deve cambiare.

     Da qui in poi ogni evento ha anche un suo share_token e i suoi invitati
     (event_invitees), copiati dalla lista amici scelta (o scritti a mano) al
     momento della creazione: il link "chi sei tra questi nomi" (amico.html)
     ora punta sempre a un evento, non più a una lista amici (Fil + Virgi,
     2026-07-05). */

  var EVENT_SELECT = 'id, name, description, descriptionAudioUrl:description_audio_url, '
    + 'photoUrl:photo_url, '
    + 'locationAddress:location_address, locationPlaceId:location_place_id, '
    + 'locationLat:location_lat, locationLng:location_lng, '
    + 'createdBy:created_by, createdByAccountId:created_by_account_id, friendListId:friend_list_id, createdAt:created_at, voteOpenedAt:vote_opened_at, '
    + 'cancelledAt:cancelled_at, shareToken:share_token, openInvite:open_invite, '
    + 'confirmedDateOptionId:confirmed_date_option_id, confirmedLocationOptionId:confirmed_location_option_id, confirmedAt:confirmed_at, '
    + 'manuallyCancelled:manually_cancelled, eventTime:event_time, itemsEnabled:items_enabled, '
    + 'expensesEnabled:expenses_enabled, tookPlace:took_place, '
    + 'dateOptions:date_options!date_options_event_id_fkey(id, dateISO:date_iso), '
    + 'locationOptions:location_options!location_options_event_id_fkey(id, address, placeId:place_id, lat, lng), '
    + 'participants(name, availableDateOptionIds:available_date_option_ids, availableLocationOptionIds:available_location_option_ids, accountId:account_id, createdAt:created_at, hiddenFromHome:hidden_from_home, note, maybe), '
    + 'invitees:event_invitees(id, name, accountId:account_id, claimedAt:claimed_at, createdAt:created_at)';

  /* ---------- visibilità eventi ----------
     Bug segnalato da Fil il 2026-07-12 (test con un secondo account sul
     tablet): un invitato scritto a testo libero (mai confermato) bastava a
     far comparire l'evento nella Home di CHIUNQUE avesse in futuro quello
     stesso username, perché il confronto era per nome. Ora conta solo un
     collegamento account CONFERMATO (organizzatore, invitato con account_id,
     o partecipante con account_id): un nome scritto a mano senza conferma
     non dà più accesso a nessuno, resta "invitato di carta" finché non si
     collega davvero (vedi anche ci-siamo-omonimi.pdf). Di proposito NON
     tocca getEventById()/getEventInviteInfo(): aprire un evento dal link
     diretto deve restare possibile per chi lo riceve (è il meccanismo di
     invito stesso, ora passa da get_event_public lato server) — questo
     filtro riguarda solo cosa compare nelle liste (Home/Eventi), non cosa si
     può aprire avendo il link. Chi non ha un account (ospite bloccato su un
     singolo evento da checkAccessGate) non arriva mai a questa lista. */
  function isEventVisibleToMe(event, myAccountId) {
    if (!myAccountId) return false;
    if (event.createdByAccountId && event.createdByAccountId === myAccountId) return true;

    // "Rimuovi dalla home" (Fil, 2026-07-20): un partecipante può nascondere
    // dalla propria home un evento a cui non sarà presente, senza toccare i
    // conteggi che vede l'organizzatore (vedi remove_event_from_home lato
    // server). Chi organizza non passa mai da qui: è già intercettato dal
    // controllo sopra. Va controllato PRIMA di invitees/participants qui
    // sotto, altrimenti il match per accountId lo farebbe ricomparire.
    var myParticipant = (event.participants || []).filter(function (p) { return p.accountId === myAccountId; })[0];
    if (myParticipant && myParticipant.hiddenFromHome) return false;

    var invitees = event.invitees || [];
    if (invitees.some(function (f) { return f.accountId === myAccountId; })) return true;

    var participants = event.participants || [];
    return participants.some(function (p) { return p.accountId === myAccountId; });
  }

  function filterVisibleEvents(events) {
    var acc = getAccount();
    var myAccountId = acc && acc.id;
    return (events || []).filter(function (e) { return isEventVisibleToMe(e, myAccountId); });
  }

  /* ---------- pulizia eventi annullati ----------
     Un evento "annullato" è uno stato CALCOLATO (vedi computeEventStatus), non
     salvato: qui si "fotografa" il momento in cui lo si osserva annullato per
     la prima volta (cancelled_at), e quelli annullati da più di una settimana
     vengono cancellati per sempre (Fil: "li lascerei nella tab annullati per 1
     settimana e poi si cancellano"). Cascata già presente sul DB: cancellare
     l'evento cancella da sé le sue date_options e participants. "Fire and
     forget" come le email: non deve mai rallentare né far fallire il
     caricamento della lista eventi. */
  var CANCELLED_TTL_DAYS = 7;

  function pruneCancelledEvents(events) {
    (events || []).forEach(function (ev) {
      var info = computeEventStatus(ev);
      if (info.status !== 'cancelled') return;

      if (!ev.cancelledAt) {
        // "fire and forget": .catch() non esiste sul query builder di
        // supabase-js (solo .then), usarlo lanciava un TypeError SINCRONO
        // che risaliva fino a chi chiamava getEventById()/getEvents() qui
        // sotto — bug segnalato da Fil il 2026-07-07 ("non sono riuscito a
        // salvare la tua disponibilità... .catch is not a function").
        // .then(onFulfilled, onRejected) fa la stessa cosa senza il bug.
        supabase.from('events').update({ cancelled_at: new Date().toISOString() }).eq('id', ev.id)
          .then(function () {}, function (err) { /* ignora */ });
        return;
      }

      var ageMs = Date.now() - new Date(ev.cancelledAt).getTime();
      if (ageMs >= CANCELLED_TTL_DAYS * 24 * 60 * 60 * 1000) {
        supabase.from('events').delete().eq('id', ev.id)
          .then(function () {}, function (err) { /* ignora */ });
      }
    });
  }

  /* ---------- votare anche la location (Fil, 2026-07-21) ----------
     Stessa idea del "miglior giorno" (bestOption/tiedOptions in
     computeEventStatus), ma per event.locationOptions: solo se
     l'organizzatore ne ha proposte 2 o più in fase di creazione (vedi
     crea.html), altrimenti non c'è nessun voto da contare — con 0 o 1 sola
     location non ha senso una "location in testa", quindi bestOption resta
     semplicemente l'unica che c'è (o null). */
  function computeLocationLeader(event) {
    var options = event.locationOptions || [];
    if (options.length < 2) {
      return { bestOption: options[0] || null, tiedOptions: [] };
    }
    var counts = options.map(function (opt) {
      return (event.participants || []).filter(function (p) {
        return (p.availableLocationOptionIds || []).indexOf(opt.id) !== -1;
      }).length;
    });
    var maxCount = Math.max.apply(null, counts.concat([0]));
    // nessuno ha ancora votato nulla: la prima proposta fa da segnaposto
    // provvisorio (non c'è ancora nessun "leader" vero da mostrare)
    if (maxCount <= 0) {
      return { bestOption: options[0], tiedOptions: [] };
    }
    var bestIdx = counts.indexOf(maxCount);
    var tiedOptions = options.filter(function (opt, idx) { return counts[idx] === maxCount; });
    return { bestOption: options[bestIdx], tiedOptions: tiedOptions };
  }

  /* La location "vera" da mostrare/usare per un evento, qualunque sia il suo
     stato: quella confermata se c'è già (events.confirmed_location_option_id),
     altrimenti quella in testa ai voti se l'organizzatore ne ha proposte
     più di una, altrimenti semplicemente i campi location_* diretti
     dell'evento — che per un evento a location singola sono sempre gli
     stessi di sempre, questa funzione non cambia nulla in quel caso. */
  function resolveEventLocation(event) {
    var options = event.locationOptions || [];
    if (!options.length) {
      return { address: event.locationAddress, placeId: event.locationPlaceId, lat: event.locationLat, lng: event.locationLng };
    }
    if (event.confirmedLocationOptionId) {
      var confirmed = options.filter(function (o) { return o.id === event.confirmedLocationOptionId; })[0];
      if (confirmed) return confirmed;
    }
    return computeLocationLeader(event).bestOption || { address: null, placeId: null, lat: null, lng: null };
  }

  /* Link pubblico di Google Maps per una posizione salvata su un evento: usa il
     place_id quando c'è (più preciso, apre proprio quel luogo) altrimenti le
     coordinate, altrimenti l'indirizzo scritto a mano. Torna null se l'evento
     non ha nessuna posizione salvata. */
  /* Testo da condividere (WhatsApp ecc.) per un evento (Fil, 2026-10-03):
     non più solo il link nudo, ma un messaggio che si capisce già leggendolo
     nel gruppo — nome, chi organizza, quando, dove, inizio descrizione e
     il link per rispondere in fondo. Le righe senza dato vengono saltate.
     Più date da votare -> "3 date proposte dal 10 al 12 ottobre — vota la tua". */
  function buildEventShareText(event, url) {
    var lines = [];
    lines.push('🎉 *' + (event.name || 'Evento') + '*' + (event.createdBy ? ' — organizza ' + event.createdBy : ''));

    var opts = (event.dateOptions || []).slice().sort(function (a, b) { return a.dateISO < b.dateISO ? -1 : 1; });
    var confirmed = event.confirmedDateOptionId
      ? opts.filter(function (o) { return o.id === event.confirmedDateOptionId; })[0]
      : null;
    var single = confirmed || (opts.length === 1 ? opts[0] : null);
    var timeLabel = formatTimeLabel(event.eventTime);
    var isVote = false;
    if (single) {
      lines.push('📅 ' + formatDateLabel(single.dateISO) + (timeLabel ? ' alle ' + timeLabel : ''));
    } else if (opts.length > 1) {
      isVote = true;
      var a = new Date(opts[0].dateISO + 'T00:00:00');
      var b = new Date(opts[opts.length - 1].dateISO + 'T00:00:00');
      var monthA = a.toLocaleDateString(window.SeevaI18n ? SeevaI18n.locale() : 'it-IT', { month: 'long' });
      var monthB = b.toLocaleDateString(window.SeevaI18n ? SeevaI18n.locale() : 'it-IT', { month: 'long' });
      var range = monthA === monthB
        ? 'dal ' + a.getDate() + ' al ' + b.getDate() + ' ' + monthB
        : 'dal ' + a.getDate() + ' ' + monthA + ' al ' + b.getDate() + ' ' + monthB;
      lines.push('📅 ' + opts.length + ' date proposte ' + range + (timeLabel ? ', alle ' + timeLabel : '') + ' — vota la tua');
    }

    var locOpts = event.locationOptions || [];
    if (locOpts.length > 1 && !event.confirmedLocationOptionId) {
      lines.push('📍 ' + locOpts.length + ' posti proposti');
    } else {
      var loc = resolveEventLocation(event);
      if (loc && loc.address) lines.push('📍 ' + loc.address);
    }

    var desc = String(event.description || '').replace(/\s+/g, ' ').trim();
    if (desc) lines.push('📝 ' + (desc.length > 90 ? desc.slice(0, 90).replace(/\s+\S*$/, '') + '…' : desc));

    lines.push('');
    lines.push((isVote ? 'Vota qui 👉 ' : 'Ci sei? Rispondi qui 👉 ') + url);
    return lines.join('\n');
  }

  function buildMapsUrl(event) {
    var loc = resolveEventLocation(event);
    if (loc.placeId) {
      return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(loc.address || '')
        + '&query_place_id=' + encodeURIComponent(loc.placeId);
    }
    if (loc.lat != null && loc.lng != null) {
      return 'https://www.google.com/maps/search/?api=1&query=' + loc.lat + ',' + loc.lng;
    }
    if (loc.address) {
      return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(loc.address);
    }
    return null;
  }

  /* ---------- cache brevissima della lista eventi (Fil, 2026-07-22) ----------
     Serve a far sentire il cambio di tab (Home/Eventi/Notifiche/archivio
     Profilo — tutte richiamano getEvents()) più veloce di quanto sia un
     giro vero a Supabase ogni volta, sullo stile "cambio schermata subito,
     dati veri quasi subito dopo" chiesto da Fil. TTL breve apposta (15s):
     abbastanza per un cambio tab rapido, non abbastanza da mostrare a
     lungo dati vecchi — e comunque il refresh automatico ogni 30s (vedi
     startAutoRefresh) tiene aggiornato chi resta fermo su una pagina.
     In sessionStorage, non in memoria: sopravvive al cambio pagina (qui
     ogni navigazione è un vero caricamento, non c'è nessuno stato JS che
     resti in vita da una pagina all'altra).
     Invalidata esplicitamente (clearEventsCache) da ogni funzione che
     cambia cosa dovrebbe comparire nella lista — vedi i punti dove viene
     chiamata più sotto — e da logOut(), altrimenti chi cambia account sullo
     stesso dispositivo vedrebbe per qualche secondo ancora gli eventi di
     chi era loggato prima. */
  var EVENTS_CACHE_KEY = 'seeva:cache:events';
  var EVENTS_CACHE_TTL_MS = 15000;

  function readEventsCache() {
    try {
      var raw = sessionStorage.getItem(EVENTS_CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || (Date.now() - parsed.t) > EVENTS_CACHE_TTL_MS) return null;
      return parsed.v;
    } catch (err) { return null; }
  }

  function writeEventsCache(events) {
    try { sessionStorage.setItem(EVENTS_CACHE_KEY, JSON.stringify({ t: Date.now(), v: events })); } catch (err) { /* ignora: niente cache, si rifà la richiesta ogni volta */ }
    // Copia "ultima vista" sul telefono (2026-10-05, velocità): riaprendo
    // l'app la Home e le liste si disegnano SUBITO con questa, mentre in
    // sottofondo arrivano i dati freschi (vedi getEventsInstant). Legata
    // all'account: chi entra con un altro account non vede quella di prima.
    try {
      var acc = getAccount();
      if (acc && acc.id) localStorage.setItem(LAST_EVENTS_KEY, JSON.stringify({ a: acc.id, t: Date.now(), v: events }));
    } catch (err) { /* spazio pieno o storage bloccato: niente avvio istantaneo, tutto il resto funziona */ }
  }

  var LAST_EVENTS_KEY = 'seeva:lastEvents';
  // Ultima lista eventi vista su questo telefono (anche vecchia di giorni),
  // solo per il primo disegno: chi la usa deve SEMPRE poi chiamare
  // getEvents() per i dati veri. Null se non c'è o è di un altro account.
  function getEventsInstant() {
    try {
      var acc = getAccount();
      var raw = localStorage.getItem(LAST_EVENTS_KEY);
      if (!acc || !raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || parsed.a !== acc.id || !Array.isArray(parsed.v)) return null;
      return parsed.v;
    } catch (err) { return null; }
  }

  function clearEventsCache() {
    try { sessionStorage.removeItem(EVENTS_CACHE_KEY); } catch (err) { /* ignora */ }
  }

  /* 2026-10-26 (Fil, "piccoli scattini tipo refresh" cambiando scheda):
     unico punto da cui le schede principali riempiono una lista.
     - Prima volta (dentro c'è ancora la sagoma grigia dell'HTML statico):
       contenuto dentro con la sua animazione di entrata normale.
     - Volte dopo (arrivano i dati freschi, refresh ogni 30s, foto amici...):
       aggiornamento "silenzioso" — niente dissolvenza rifatta (classe
       seeva-quiet in style.css + .reveal già accese) e le strisce che
       scorrono di lato (data-keep-scroll, con id) restano dov'erano.
     - HTML identico all'ultimo: non tocca niente.
     opts.animate: true per i ridisegni chiesti da te con un tocco (filtri
     dell'agenda...), dove l'animazione serve come risposta al tocco.
     Restituisce true se ha cambiato qualcosa. */
  function swapHTML(el, html, opts) {
    if (!el) return false;
    if (el.__seevaHtml === html) return false;
    var quiet = el.__seevaHtml != null && !(opts && opts.animate);
    var keep = [];
    if (quiet) {
      el.querySelectorAll('[data-keep-scroll][id]').forEach(function (s) { keep.push([s.id, s.scrollLeft, s.scrollTop]); });
    }
    el.__seevaHtml = html;
    el.innerHTML = html;
    el.classList.toggle('seeva-quiet', quiet);
    if (quiet) {
      el.querySelectorAll('.reveal').forEach(function (r) { r.setAttribute('data-reveal-init', '1'); r.classList.add('in-view'); });
      keep.forEach(function (k) {
        var s = document.getElementById(k[0]);
        if (s) { s.scrollLeft = k[1]; s.scrollTop = k[2]; }
      });
    }
    return true;
  }

  // Per i messaggi "di servizio" (errore, vuoto...) scritti a mano con
  // innerHTML: il prossimo swapHTML deve ripartire come "prima volta".
  function resetSwap(el) { if (el) el.__seevaHtml = null; }

  /* Ultime notifiche disegnate su questo telefono (2026-10-26): come per
     eventi e amici, la scheda Notifiche le mostra subito e poi si aggiorna
     coi dati veri. Solo l'HTML già pronto, legato all'account. */
  var LAST_NOTIF_KEY = 'seeva:lastNotif';
  function getNotifInstant() {
    try {
      var acc = getAccount();
      var raw = localStorage.getItem(LAST_NOTIF_KEY);
      if (!acc || !raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || parsed.a !== acc.id || typeof parsed.v !== 'string') return null;
      return parsed.v;
    } catch (err) { return null; }
  }
  function saveNotifInstant(html) {
    try {
      var acc = getAccount();
      if (acc && acc.id) localStorage.setItem(LAST_NOTIF_KEY, JSON.stringify({ a: acc.id, v: html }));
    } catch (err) { /* ignora */ }
  }

  /* Date sempre in ordine cronologico (Virgi, 2026-10-04: "dopo una
     modifica vengono messe in ordine di inserimento, non di data"). Il
     database le restituisce nell'ordine in cui sono state create: una data
     aggiunta modificando l'evento finiva in fondo anche se veniva prima.
     Si ordinano qui, una volta sola, così ogni pagina le vede giuste. */
  function sortEventDates(ev) {
    if (ev && Array.isArray(ev.dateOptions)) {
      ev.dateOptions.sort(function (a, b) { return a.dateISO < b.dateISO ? -1 : (a.dateISO > b.dateISO ? 1 : 0); });
    }
    return ev;
  }

  /* ---------- Si scaricano solo gli eventi che servono (Fil, 2026-10-05) ----------
     Prima getEvents() scaricava TUTTI gli eventi di sempre, anche quelli
     passati da mesi: col tempo sarebbe diventato sempre più lento. Ora:
     - getEvents(): solo quelli ancora "vivi" — ultima data proposta da 3
       giorni fa in poi (events.last_date, la tiene aggiornata il database)
       e non annullati a mano. È quello che serve a Home, Agenda, Da
       rispondere, date occupate, notifiche.
     - getCancelledEvents(): gli annullati, scaricati solo aprendo la loro
       lista (e le notifiche). Per il numero sul riquadro in Home basta
       getCancelledCount(), che scarica solo gli id.
     - getArchivedEvents(): quelli vecchi, solo per l'archivio nel Profilo
       e la frase "presente agli ultimi eventi"; tenuti sul telefono 6 ore. */
  var ACTIVE_WINDOW_DAYS = 3;
  function activeCutoffISO() {
    var d = new Date(); d.setDate(d.getDate() - ACTIVE_WINDOW_DAYS);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  async function getCancelledEvents() {
    var res = await supabase
      .from('events')
      .select(EVENT_SELECT)
      .or('manually_cancelled.eq.true,cancelled_at.not.is.null')
      .order('created_at', { ascending: false });
    if (res.error) throwSupabaseError(res.error);
    var events = (res.data || []).map(sortEventDates);
    pruneCancelledEvents(events);
    return filterVisibleEvents(events);
  }

  // Solo quanti sono (riquadro "Annullati" in Home), senza scaricarli.
  // excludeIds: quelli già presenti nella lista attiva, per non contarli due volte.
  async function getCancelledCount(excludeIds) {
    var res = await supabase
      .from('events')
      .select('id, createdByAccountId:created_by_account_id, participants(accountId:account_id, hiddenFromHome:hidden_from_home), invitees:event_invitees(accountId:account_id)')
      .or('manually_cancelled.eq.true,cancelled_at.not.is.null');
    if (res.error) throwSupabaseError(res.error);
    var ex = excludeIds || [];
    return filterVisibleEvents(res.data || []).filter(function (e) { return ex.indexOf(e.id) === -1; }).length;
  }

  var ARCHIVE_CACHE_KEY = 'seeva:archiveEvents';
  async function getArchivedEvents(forceFresh) {
    var acc = getAccount();
    if (!forceFresh) {
      try {
        var raw = localStorage.getItem(ARCHIVE_CACHE_KEY);
        var parsed = raw ? JSON.parse(raw) : null;
        if (parsed && acc && parsed.a === acc.id && (Date.now() - parsed.t) < 6 * 3600 * 1000) return parsed.v;
      } catch (err) { /* ignora */ }
    }
    var res = await supabase
      .from('events')
      .select(EVENT_SELECT)
      .lt('last_date', activeCutoffISO())
      .eq('manually_cancelled', false)
      .order('last_date', { ascending: false })
      .limit(80);
    if (res.error) throwSupabaseError(res.error);
    var events = filterVisibleEvents((res.data || []).map(sortEventDates));
    try { if (acc) localStorage.setItem(ARCHIVE_CACHE_KEY, JSON.stringify({ a: acc.id, t: Date.now(), v: events })); } catch (err) { /* ignora */ }
    return events;
  }

  function getArchivedEventsInstant() {
    try {
      var acc = getAccount();
      var parsed = JSON.parse(localStorage.getItem(ARCHIVE_CACHE_KEY) || 'null');
      return (parsed && acc && parsed.a === acc.id && Array.isArray(parsed.v)) ? parsed.v : null;
    } catch (err) { return null; }
  }

  async function getEvents() {
    var cached = readEventsCache();
    if (cached) return cached;

    var res = await supabase
      .from('events')
      .select(EVENT_SELECT)
      .or('last_date.gte.' + activeCutoffISO() + ',last_date.is.null')
      .eq('manually_cancelled', false)
      .order('created_at', { ascending: false });
    if (res.error) throwSupabaseError(res.error);
    var events = (res.data || []).map(sortEventDates);
    pruneCancelledEvents(events);
    var visible = filterVisibleEvents(events);
    writeEventsCache(visible);
    return visible;
  }

  /* Passa da get_event_public (SECURITY DEFINER), non più da una select
     diretta sulla tabella: da quando le RLS sono strette (Task 2) "events"
     non è più leggibile in blocco da chi non è coinvolto, ma aprire un
     evento dal link diretto deve restare possibile per chiunque lo riceva —
     è il meccanismo di invito stesso, non un privilegio in più. */
  async function getEventById(id) {
    if (!id) return null;
    var params = { p_id: id };
    var tok = guestTokenFor(id);
    if (tok) params.p_share_token = tok;
    var res = await supabase.rpc('get_event_public', params);
    if (res.error) throwSupabaseError(res.error);
    if (res.data && res.data.shareToken && !hasAccount()) rememberGuestToken(res.data.id, res.data.shareToken);
    if (res.data) { sortEventDates(res.data); pruneCancelledEvents([res.data]); }
    if (res.data) writeEventCache(res.data); else dropEventCache(id);
    return res.data || null;
  }

  /* ---------- Apertura evento istantanea (Fil, 2026-10-24) ----------
     "Aprire un evento ci mette 1 secondo": ogni evento aperto resta salvato
     sul telefono (ultimi 30, legati a chi è entrato). Riaprendolo la pagina
     si disegna SUBITO con questa copia e poi si aggiorna coi dati veri
     (getEventById). Per un evento mai aperto si parte dalla lista della Home
     (getEventsInstant): lì mancano spese/cose da portare/commenti/avvisi,
     che compaiono appena arrivano i dati veri. Va bene così (Fil): per un
     attimo si può vedere qualcosa di vecchio di pochi secondi. */
  var EVENT_CACHE_KEY = 'seeva:evCache';
  var EVENT_CACHE_MAX = 30;
  function eventCacheOwner() {
    var acc = getAccount();
    if (acc && acc.id) return acc.id;
    var g = getGuestName();
    return g ? 'guest:' + g.toLowerCase() : null;
  }
  function readEventCacheStore() {
    try {
      var raw = localStorage.getItem(EVENT_CACHE_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.a === eventCacheOwner() && parsed.v) return parsed;
    } catch (err) { /* ignora */ }
    return { a: eventCacheOwner(), v: {} };
  }
  function writeEventCache(ev) {
    var owner = eventCacheOwner();
    if (!ev || !ev.id || !owner) return;
    try {
      var store = readEventCacheStore();
      store.a = owner;
      store.v[ev.id] = { t: Date.now(), e: ev };
      var ids = Object.keys(store.v);
      if (ids.length > EVENT_CACHE_MAX) {
        ids.sort(function (x, y) { return store.v[y].t - store.v[x].t; });
        ids.slice(EVENT_CACHE_MAX).forEach(function (k) { delete store.v[k]; });
      }
      localStorage.setItem(EVENT_CACHE_KEY, JSON.stringify(store));
    } catch (err) { /* spazio pieno: niente apertura istantanea, il resto funziona */ }
  }
  function dropEventCache(id) {
    try {
      var store = readEventCacheStore();
      if (store.v[id]) { delete store.v[id]; localStorage.setItem(EVENT_CACHE_KEY, JSON.stringify(store)); }
    } catch (err) { /* ignora */ }
  }
  // Solo per il primo disegno: chi la usa deve SEMPRE poi chiamare
  // getEventById() per i dati veri. Null se non c'è niente di utilizzabile.
  function getEventInstant(id) {
    if (!id) return null;
    var store = readEventCacheStore();
    if (store.v[id] && store.v[id].e) return store.v[id].e;
    var list = getEventsInstant() || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) {
        var copy = JSON.parse(JSON.stringify(list[i]));
        ['expenses', 'items', 'comments', 'announcements'].forEach(function (k) { if (!Array.isArray(copy[k])) copy[k] = []; });
        copy._partial = true;
        return copy;
      }
    }
    return null;
  }

  /* input.inviteeNames: array di invitati copiati su QUESTO evento — che
     vengano da una lista amici scelta o scritti a mano in crea.html non fa
     differenza, da qui in poi vivono solo sull'evento. Ogni voce può essere
     una semplice stringa (nome libero, nessun collegamento certo) oppure un
     oggetto { name, accountId } quando il nome è stato scelto da un
     suggerimento username+foto (vedi searchAccounts sopra e il documento
     "ci-siamo-omonimi.pdf", Opzione A, 2026-07-07): in quel caso l'invitato
     nasce già "riconosciuto" (account_id + claimed_at impostati subito),
     invece di doverlo dedurre più avanti indovinando dal solo testo — è
     proprio questo che elimina il rischio di collegare per sbaglio la
     persona giusta a un account omonimo ma sconosciuto.
     input.friendListId resta solo come riferimento informativo (quale lista
     hai usato per compilarli), non serve più a nulla per l'invito vero e
     proprio. */
  function normalizeInviteeEntry(entry) {
    if (entry && typeof entry === 'object') {
      var ph = null;
      if (entry.phone && !entry.accountId && typeof normalizePhone === 'function') { var np = normalizePhone(entry.phone); if (np.ok) ph = np.e164; }
      return { name: (entry.name || '').trim(), accountId: entry.accountId || null, phone: ph };
    }
    return { name: (entry || '').trim(), accountId: null, phone: null };
  }

  // Orario facoltativo dell'evento (Fil, 2026-07-20): UNO solo per tutto
  // l'evento, non per singolo giorno proposto. Da <input type="time">
  // arriva già "HH:MM" (a volte "HH:MM:SS"), va bene così com'è per la
  // colonna Postgres "time" — qui si toglie solo lo spazio e si azzera se
  // vuoto (evento "senza ora", diventa "tutto il giorno" sul calendario).
  function normalizeEventTime(t) {
    var v = (t || '').trim();
    return v || null;
  }

  async function createEvent(input) {
    var creatorAcc = getAccount();
    var insertRes = await supabase
      .from('events')
      .insert({
        name: (input.name || 'Evento senza nome').trim(),
        description: (input.description || '').trim(),
        created_by: (input.createdBy || '').trim() || null,
        created_by_account_id: creatorAcc && creatorAcc.id ? creatorAcc.id : null,
        friend_list_id: input.friendListId || null,
        photo_url: input.photoUrl || null,
        location_address: (input.locationAddress || '').trim() || null,
        location_place_id: input.locationPlaceId || null,
        location_lat: (input.locationLat === undefined || input.locationLat === null) ? null : input.locationLat,
        location_lng: (input.locationLng === undefined || input.locationLng === null) ? null : input.locationLng,
        open_invite: !!input.openInvite,
        event_time: normalizeEventTime(input.eventTime),
        items_enabled: !!input.itemsEnabled,
        expenses_enabled: !!input.expensesEnabled
      })
      .select('id')
      .single();
    if (insertRes.error) throw new Error(insertRes.error.message);

    var eventId = insertRes.data.id;

    /* 2026-10-14 (revisione): i passi qui sotto sono salvataggi separati.
       Se uno fallisce a metà (rete che cade), prima restava un evento "a
       pezzi" (es. senza date) e toccando Riprova se ne creava un secondo.
       Ora in caso di errore si cancella l'evento appena creato (le righe
       collegate spariscono da sole, ON DELETE CASCADE) e si mostra l'errore:
       Riprova riparte da zero, senza doppioni. */
    try {
      var dateRows = (input.dates || [])
        .filter(function (d) { return !!d; })
        .map(function (d) { return { event_id: eventId, date_iso: d }; });

      // Più location tra cui votare (Fil, 2026-07-21): solo se ne sono state
      // proposte 2 o più in crea.html — con 0 o 1 sola, location_address/ecc.
      // sull'evento (già scritti sopra) restano l'unica fonte.
      var locationRows = (input.locations || [])
        .filter(function (l) { return l && l.address; })
        .map(function (l) {
          return { event_id: eventId, address: l.address, place_id: l.placeId || null, lat: l.lat, lng: l.lng };
        });

      var inviteeEntries = (input.inviteeNames || [])
        .map(normalizeInviteeEntry)
        .filter(function (e) { return !!e.name; });
      // numeri dalla rubrica di chi non ha seeva: indizio per agganciarli all'account quando si iscrivono con quel numero
      var invitePhoneItems = inviteeEntries.filter(function (e) { return e.phone && !e.accountId; }).map(function (e) { return { name: e.name, phone: e.phone }; });
      var inviteeRows = inviteeEntries
        .map(function (e) {
          var row = { event_id: eventId, name: e.name };
          if (e.accountId) { row.account_id = e.accountId; row.claimed_at = new Date().toISOString(); }
          return row;
        });

      // 2026-10-14 (giro UX, "creare un evento è lento"): date, location e
      // invitati non dipendono l'uno dall'altro -> salvati in parallelo
      // invece che uno dopo l'altro (prima erano 5 giri di rete in fila).
      var NONE = Promise.resolve({ data: [], error: null });
      var step1 = await Promise.all([
        dateRows.length ? supabase.from('date_options').insert(dateRows).select('id') : NONE,
        locationRows.length ? supabase.from('location_options').insert(locationRows) : NONE,
        inviteeRows.length ? supabase.from('event_invitees').insert(inviteeRows) : NONE
      ]);
      step1.forEach(function (r) { if (r && r.error) throw new Error(r.error.message); });
      if (invitePhoneItems.length && PHONE_FEATURE) { try { await supabase.rpc('add_invite_phones', { p_event: eventId, p_items: invitePhoneItems }); } catch (errPh) { /* non blocca la creazione */ } }
      var createdOptionIds = (step1[0].data || []).map(function (r) { return r.id; });

      // Data fissa = confermato da subito (Fil, 2026-10-03): "aperitivo
      // venerdì, chi c'è c'è" non deve aspettare che rispondano tutti, né
      // annullarsi da solo se qualcuno non risponde. Così parte anche il
      // promemoria del giorno prima (send-event-reminders guarda solo gli
      // eventi confermati).
      // Chi organizza è per forza "presente": lo si conta subito su tutte le
      // date proposte (vedi evento.html). Anche questi due in parallelo.
      var organizerName = (input.createdBy || '').trim();
      var step2 = await Promise.all([
        // Data unica (Filippo, 2026-11-13): niente più "confermato" scritto sul
        // DB. L'evento esiste e basta; lo stato si ricava da computeEventStatus.
        NONE,
        (organizerName && createdOptionIds.length)
          ? supabase.from('participants').insert({
              event_id: eventId,
              name: organizerName,
              account_id: creatorAcc && creatorAcc.id ? creatorAcc.id : null,
              available_date_option_ids: createdOptionIds
            })
          : NONE
      ]);
      step2.forEach(function (r) { if (r && r.error) throw new Error(r.error.message); });

    } catch (createErr) {
      try { await supabase.from('events').delete().eq('id', eventId); } catch (e) { /* ignora */ }
      throw createErr;
    }

    notifyEventInvite(eventId);
    clearEventsCache();
    return getEventById(eventId);
  }

  /* Email "sei stato invitato a questo evento" (Edge Function
     "notify-event-invite" + Resend) a chi, tra gli invitati copiati
     sull'evento, ha già un account con lo stesso username (quindi un'email
     vera). "Fire and forget" come sopra: non deve mai bloccare né far
     fallire la creazione dell'evento. */
  // onlyAccountIds (facoltativo, Fil 2026-09-26): invitati aggiunti DOPO la
  // creazione (popup "Aggiungi persone" o Modifica) — l'invito arriva solo a
  // loro, non di nuovo a chi era già invitato.
  function notifyEventInvite(eventId, onlyAccountIds) {
    var body = { eventId: eventId };
    if (onlyAccountIds) body.onlyAccountIds = onlyAccountIds;
    supabase.functions.invoke('notify-event-invite', { body: body })
      .catch(function (err) { /* non blocca: l'evento è comunque creato */ });
  }

  /* ---------- modifica ed eliminazione evento ----------
     Aggiunta 2026-07-07 su richiesta di Fil: l'organizzatore può cambiare
     qualunque campo (incluse date, invitati e quota) o eliminare del tutto
     l'evento. Due conseguenze concordate con lui:
     1) se togli una data a cui qualcuno aveva già detto "ci sono", quella
        persona riceve un'email (vedi notifyDateRemoved); se togli un
        invitato che aveva già risposto, la sua risposta sparisce con lui,
        senza notifica (l'ha tolto l'organizzatore di proposito);
     2) ogni salvataggio genera anche una notifica "leggera" dentro l'app
        (notifiche.html) per chi resta invitato, e l'eliminazione una
        notifica + email a chi aveva risposto disponibile. */

  /* notifiche.html oggi ricalcola tutto al volo dagli eventi esistenti: un
     evento eliminato (o una data tolta) non potrebbe generare una notifica
     dopo il fatto, perché quel dato non esiste più. event_notices tiene un
     messaggio "congelato" per nome destinatario, letto in aggiunta al
     calcolo live (vedi getEventNotices più sotto). */
  async function pushEventNotices(rows) {
    if (!rows || !rows.length) return;
    try { await supabase.from('event_notices').insert(rows); } catch (err) { /* non deve mai bloccare il salvataggio dell'evento */ }
  }

  async function getEventNotices(myName) {
    var name = (myName || '').trim();
    if (!name) return [];
    var res = await supabase
      .from('event_notices')
      .select('id, recipientName:recipient_name, eventName:event_name, message, emoji, createdAt:created_at')
      .ilike('recipient_name', name);
    if (res.error) return [];
    return res.data || [];
  }

  /* Data dell'ultima attività vera su un evento: creazione per "nuova
     proposta", ma per gli stati che dipendono dalle risposte (confermato,
     quasi quota, annullato) la sola data di creazione mandava le notifiche
     nell'ordine sbagliato — un evento creato giorni fa ma confermato ora
     sembrava "vecchio" (Fil, 2026-07-17). Qui si usa sempre l'attività più
     recente tra i partecipanti. */
  function latestEventActivityTime(event) {
    var latest = event.createdAt;
    (event.participants || []).forEach(function (p) {
      if (p.createdAt && new Date(p.createdAt) > new Date(latest)) latest = p.createdAt;
    });
    return latest;
  }

  /* Costruisce la lista di notifiche (eventi + avvisi congelati), più recenti
     in cima, tagliata a 20: unica fonte di verità, usata sia da notifiche.html
     per mostrarle sia da index.html per sapere se ce ne sono di nuove da
     segnalare col pallino sulla campanella (vedi getNotificationsSeenAt/
     markNotificationsSeen più sotto). Spostata qui da notifiche.html
     (Fil, 2026-07-17) proprio per essere richiamabile da entrambe. */
  function buildNotifications(events, eventNotices, myUsername) {
    var notifications = [];

    (events || []).forEach(function (event) {
      var info = computeEventStatus(event);
      var ts = event.createdAt;
      var iAmOrganizer = !!(event.createdBy && event.createdBy.toLowerCase() === myUsername);

      if (info.status === 'cancelled') {
        notifications.push({
          icon: 'cancelled', emoji: '🚫', time: event.cancelledAt || latestEventActivityTime(event), eventId: event.id,
          text: info.cancelledManually
            ? '<b>' + escapeHTML(event.name) + '</b> è stato annullato dall\'organizzatore.'
            : '<b>' + escapeHTML(event.name) + '</b> è stato annullato: hanno risposto tutti ma nessuno c\'era.'
        });
      } else if (info.status === 'done') {
        // Nuova Home (2026-10-04): il testo dipende dalla TUA risposta.
        // Prima chi non aveva ancora risposto leggeva "è confermato!" su un
        // invito a data fissa appena arrivato, e non capiva di dover
        // rispondere.
        var meN = (event.participants || []).filter(function (p) { return (p.name || '').trim().toLowerCase() === myUsername; })[0];
        var whenN = info.bestOption ? shortDateLabel(info.bestOption.dateISO) : '';
        if (info.noConfirmation) {
          // Data unica: niente "confermato". Resta solo l'invito a chi non ha ancora risposto.
          if (!meN && !iAmOrganizer) {
            notifications.push({
              icon: 'new', emoji: '📅', time: ts, eventId: event.id,
              text: whenN ? T('Nuovo invito: <b>{name}</b>, {when}. Ci sei?', { name: escapeHTML(event.name), when: escapeHTML(whenN) }) : T('Nuovo invito: <b>{name}</b>. Ci sei?', { name: escapeHTML(event.name) })
            });
          }
        } else if (iAmOrganizer || (meN && (meN.maybe || (info.bestOption && (meN.availableDateOptionIds || []).indexOf(info.bestOption.id) !== -1)))) {
          notifications.push({
            // Ora della conferma vera (events.confirmed_at, 2026-11-02): prima
            // risaliva in cima a ogni nuova risposta di qualcuno.
            icon: 'confirmed', emoji: '✅', time: event.confirmedAt || latestEventActivityTime(event), eventId: event.id,
            text: whenN ? T('<b>{name}</b> è confermato: {when}!', { name: escapeHTML(event.name), when: escapeHTML(whenN) }) : T('<b>{name}</b> è confermato!', { name: escapeHTML(event.name) })
          });
        } else if (!meN) {
          notifications.push({
            icon: 'new', emoji: '📅', time: ts, eventId: event.id,
            text: whenN ? T('Nuovo invito: <b>{name}</b>, {when}. Ci sei?', { name: escapeHTML(event.name), when: escapeHTML(whenN) }) : T('Nuovo invito: <b>{name}</b>. Ci sei?', { name: escapeHTML(event.name) })
          });
        } else if ((meN.availableDateOptionIds || []).length) {
          notifications.push({
            icon: 'cancelled', emoji: '📅', time: latestEventActivityTime(event), eventId: event.id,
            text: T('<b>{name}</b>: la data scelta è {when} e quel giorno non c’eri. L’abbiamo messo tra gli annullati.', { name: escapeHTML(event.name), when: escapeHTML(whenN) })
          });
        }
      } else if (info.status === 'almost') {
        var missing = info.totalInvited - info.totalResponded;
        notifications.push({
          icon: 'almost', emoji: '🎉', time: latestEventActivityTime(event), eventId: event.id,
          text: missing === 1 ? T('<b>{name}</b> è quasi risolto: manca 1 risposta.', { name: escapeHTML(event.name) }) : T('<b>{name}</b> è quasi risolto: mancano {n} risposte.', { name: escapeHTML(event.name), n: missing })
        });
      } else if (info.status === 'tie') {
        // Mancava del tutto (Fil, 2026-07-19): hanno risposto tutti ma più
        // date sono appaiate al primo posto, quindi l'evento resta bloccato
        // finché l'organizzatore non ne sceglie una a mano (vedi il popup
        // di scelta giorno in evento.html). Solo lui può sbloccarlo, quindi
        // è l'unico ad avere qualcosa da fare qui — nessuna notifica per
        // gli invitati, che hanno già risposto tutti.
        if (iAmOrganizer) {
          notifications.push({
            icon: 'tie', emoji: '⚖️', time: latestEventActivityTime(event), eventId: event.id,
            text: T('<b>{name}</b> è in pareggio tra più date: tocca a te scegliere quale confermare.', { name: escapeHTML(event.name) })
          });
        }
      } else if (!iAmOrganizer) {
        notifications.push({
          icon: 'new', emoji: '📅', time: ts, eventId: event.id,
          text: T('Nuovo evento: <b>{name}</b>. Vota le date.', { name: escapeHTML(event.name) })
        });
      }

      if (iAmOrganizer) {
        (event.invitees || []).forEach(function (f) {
          // Bug Fil, 2026-12-07: chi ha gia un account e lo inviti tu nasce
          // "riconosciuto" nello stesso istante (claimed_at = created_at):
          // non e' "entrato", e' stato invitato. Solo se entra DOPO (link).
          var joinedLater = f.claimedAt && (!f.createdAt || (new Date(f.claimedAt).getTime() - new Date(f.createdAt).getTime()) > 60000);
          if (joinedLater) {
            notifications.push({
              icon: 'friend', emoji: '👋', time: f.claimedAt, eventId: event.id,
              text: T('<b>{who}</b> è entrato/a nel tuo evento "{name}".', { who: escapeHTML(f.name), name: escapeHTML(event.name) })
            });
          }
        });
      }
    });

    (eventNotices || []).forEach(function (n) {
      notifications.push({
        icon: 'cancelled', emoji: n.emoji || '✏️', time: n.createdAt,
        text: escapeHTML(n.message)
      });
    });

    notifications.sort(function (a, b) { return new Date(b.time) - new Date(a.time); });
    return notifications.slice(0, 20);
  }

  /* ---------- "hai notifiche nuove?" (pallino sulla campanella in Home) ----------
     Le notifiche non hanno un id stabile (si ricalcolano al volo ogni volta,
     vedi buildNotifications sopra), quindi non si può segnare "letta" una per
     una: si tiene solo un timestamp locale "vista fino a qui" per questo
     dispositivo, aggiornato ogni volta che si apre notifiche.html. Il
     pallino si accende confrontando quel timestamp con la più recente tra le
     notifiche vere e le richieste di amicizia in sospeso (Fil, 2026-07-17). */
  var NOTIFICATIONS_SEEN_KEY = 'seeva:notificationsSeenAt';

  function getNotificationsSeenAt() {
    try { return localStorage.getItem(NOTIFICATIONS_SEEN_KEY); } catch (err) { return null; }
  }

  function markNotificationsSeen() {
    try { localStorage.setItem(NOTIFICATIONS_SEEN_KEY, new Date().toISOString()); } catch (err) { /* ignora */ }
  }

  /* true se esiste almeno una notifica (o richiesta di amicizia in sospeso)
     più recente dell'ultima visita a notifiche.html su questo dispositivo. */
  function hasUnreadNotifications(notifications, pendingFriendRequests) {
    var seenAt = getNotificationsSeenAt();
    if (!seenAt) return !!((notifications && notifications.length) || (pendingFriendRequests && pendingFriendRequests.length));

    var seenTime = new Date(seenAt).getTime();
    var newestNotif = (notifications || [])[0];
    if (newestNotif && new Date(newestNotif.time).getTime() > seenTime) return true;

    return (pendingFriendRequests || []).some(function (r) {
      return r.requestedAt && new Date(r.requestedAt).getTime() > seenTime;
    });
  }

  /* Quante, non solo "ce n'è almeno una" (Fil, 2026-07-19: pallino sulla
     campanella troppo piccolo/poco visibile, meglio un numero dentro).
     Stessa logica di hasUnreadNotifications sopra ma senza fermarsi al primo
     risultato: qui serve contarle tutte, notifiche vere + richieste di
     amicizia in sospeso più recenti dell'ultima visita a notifiche.html. */
  function countUnreadNotifications(notifications, pendingFriendRequests) {
    var notifList = notifications || [];
    var reqList = pendingFriendRequests || [];
    var seenAt = getNotificationsSeenAt();
    if (!seenAt) return notifList.length + reqList.length;

    var seenTime = new Date(seenAt).getTime();
    var unreadNotifs = notifList.filter(function (n) { return new Date(n.time).getTime() > seenTime; }).length;
    var unreadRequests = reqList.filter(function (r) { return r.requestedAt && new Date(r.requestedAt).getTime() > seenTime; }).length;
    return unreadNotifs + unreadRequests;
  }

  /* Email "una data che avevi confermato è stata tolta" (Edge Function
     "notify-date-removed" + Resend). Tutta l'informazione necessaria viaggia
     nel corpo della chiamata (non la rilegge dal DB): l'evento nel frattempo
     esiste ancora (qui si toglie solo una data, non l'evento), ma è più
     semplice ed evita corse tra "l'evento è stato già modificato quando
     arriva la mail" passare già tutto pronto. Fire and forget come le altre
     email dell'app. */
  function notifyDateRemoved(eventId, eventName, affected) {
    if (!affected || !affected.length) return;
    supabase.functions.invoke('notify-date-removed', { body: { eventId: eventId, eventName: eventName, affected: affected } })
      .catch(function (err) { /* non blocca il salvataggio */ });
  }

  /* Email "l'evento è stato modificato" (Edge Function "notify-event-modified"
     + Resend, Fil 2026-07-19) per chi resta invitato quando cambia qualcosa
     di diverso dalle date (nome, luogo, descrizione, quota...). Chi ha già
     ricevuto l'email più specifica "ti hanno tolto una data"
     (notifyDateRemoved) non è tra i destinatari qui, vedi
     speciallyNotifiedLower in updateEvent — niente doppie email per lo
     stesso salvataggio. */
  function notifyEventModified(eventId, eventName, recipientNames, changes) {
    if (!recipientNames || !recipientNames.length) return;
    supabase.functions.invoke('notify-event-modified', { body: { eventId: eventId, eventName: eventName, recipientNames: recipientNames, changes: changes || [] } })
      .catch(function (err) { /* non blocca il salvataggio */ });
  }


  function idsEqualAsSet(a, b) {
    var sa = (a || []).slice().sort();
    var sb = (b || []).slice().sort();
    if (sa.length !== sb.length) return false;
    return sa.every(function (v, i) { return v === sb[i]; });
  }

  /* Aggiorna un evento esistente: nome, descrizione (testo O vocale),
     foto, luogo, date proposte e invitati. input ha la stessa forma
     di createEvent(); input.dates è la lista COMPLETA e finale delle date
     (non solo quelle nuove), stesso discorso per input.inviteeNames. */
  async function updateEvent(eventId, input) {
    try { return await updateEventImpl(eventId, input); } finally { dropEventCache(eventId); }
  }
  async function updateEventImpl(eventId, input) {
    var current = await getEventById(eventId);
    if (!current) throw new Error('Evento non trovato.');

    var updateRes = await supabase.from('events').update({
      name: (input.name || 'Evento senza nome').trim(),
      description: (input.description || '').trim(),
      description_audio_url: input.descriptionAudioUrl || null,
      photo_url: input.photoUrl || null,
      location_address: (input.locationAddress || '').trim() || null,
      location_place_id: input.locationPlaceId || null,
      location_lat: (input.locationLat === undefined || input.locationLat === null) ? null : input.locationLat,
      location_lng: (input.locationLng === undefined || input.locationLng === null) ? null : input.locationLng,
      open_invite: !!input.openInvite,
      event_time: normalizeEventTime(input.eventTime)
    }).eq('id', eventId);
    if (updateRes.error) throw new Error(updateRes.error.message);

    /* ---------- location: modificabili come le date (Fil, 2026-07-21) ----------
       Stessa idea del diff sulle date qui sotto, ma per indirizzo invece che
       per data ISO (le location non hanno un "valore naturale" più stabile
       lato client, esattamente come le date non hanno altro che dateISO):
       0 o 1 sola nel risultato finale → si torna/resta sui campi location_*
       diretti (già scritti sopra) e si cancellano le location_options
       eventuali; 2 o più → si tiene/crea una riga per ciascuna. A differenza
       delle date, qui non c'è nessuna notifica dedicata a chi perde una
       location votata (basta l'avviso generico "evento modificato" più
       sotto): una preferenza di location è un dettaglio, non una risposta
       "ci sarò" da segnalare apposta. */
    var newLocations = (input.locations || []).filter(function (l) { return l && l.address; });
    var currentLocationOptions = current.locationOptions || [];
    // dichiarate qui (non nel ramo "2 o più" qui sotto) perché servono anche
    // dopo, per capire se riaprire un evento già confermato — vedi più in
    // basso "riapertura per nuove opzioni aggiunte".
    var addedLocations = [];
    var removedLocIds = [];

    if (newLocations.length <= 1) {
      if (currentLocationOptions.length) {
        var allOldLocIds = currentLocationOptions.map(function (o) { return o.id; });
        for (var lpi = 0; lpi < (current.participants || []).length; lpi++) {
          var lp = current.participants[lpi];
          if (!(lp.availableLocationOptionIds || []).some(function (id) { return allOldLocIds.indexOf(id) !== -1; })) continue;
          var lStripRes = await supabase.from('participants').update({ available_location_option_ids: [] }).eq('event_id', eventId).ilike('name', lp.name);
          if (lStripRes.error) throw new Error(lStripRes.error.message);
        }
        var delAllLocRes = await supabase.from('location_options').delete().eq('event_id', eventId);
        if (delAllLocRes.error) throw new Error(delAllLocRes.error.message);
      }
    } else {
      var newAddresses = newLocations.map(function (l) { return l.address; });
      var keptLocOptions = currentLocationOptions.filter(function (o) { return newAddresses.indexOf(o.address) !== -1; });
      var removedLocOptions = currentLocationOptions.filter(function (o) { return newAddresses.indexOf(o.address) === -1; });
      var keptAddresses = keptLocOptions.map(function (o) { return o.address; });
      addedLocations = newLocations.filter(function (l) { return keptAddresses.indexOf(l.address) === -1; });
      removedLocIds = removedLocOptions.map(function (o) { return o.id; });

      if (removedLocIds.length) {
        for (var rpi = 0; rpi < (current.participants || []).length; rpi++) {
          var rp = current.participants[rpi];
          var rHadRemoved = (rp.availableLocationOptionIds || []).some(function (id) { return removedLocIds.indexOf(id) !== -1; });
          if (!rHadRemoved) continue;
          var rStrippedIds = (rp.availableLocationOptionIds || []).filter(function (id) { return removedLocIds.indexOf(id) === -1; });
          var rStripRes = await supabase.from('participants').update({ available_location_option_ids: rStrippedIds }).eq('event_id', eventId).ilike('name', rp.name);
          if (rStripRes.error) throw new Error(rStripRes.error.message);
        }
        var delLocRes = await supabase.from('location_options').delete().in('id', removedLocIds);
        if (delLocRes.error) throw new Error(delLocRes.error.message);
      }

      if (addedLocations.length) {
        var addLocRows = addedLocations.map(function (l) {
          return { event_id: eventId, address: l.address, place_id: l.placeId || null, lat: l.lat, lng: l.lng };
        });
        var addLocRes = await supabase.from('location_options').insert(addLocRows);
        if (addLocRes.error) throw new Error(addLocRes.error.message);
      }
    }

    /* ---------- invitati: diff prima delle date, così un nome tolto non
       finisce anche nella lista "gli ho tolto una data" qui sotto ---------- */
    var newInviteeEntries = (input.inviteeNames || []).map(normalizeInviteeEntry).filter(function (e) { return !!e.name; });
    var newInviteeNamesLower = newInviteeEntries.map(function (e) { return e.name.toLowerCase(); });
    var currentInvitees = current.invitees || [];
    var removedInvitees = currentInvitees.filter(function (f) { return newInviteeNamesLower.indexOf((f.name || '').toLowerCase()) === -1; });
    var currentInviteeNamesLower = currentInvitees.map(function (f) { return (f.name || '').toLowerCase(); });
    var addedInviteeEntries = newInviteeEntries.filter(function (e) { return currentInviteeNamesLower.indexOf(e.name.toLowerCase()) === -1; });
    var removedInviteeNamesLower = removedInvitees.map(function (f) { return (f.name || '').toLowerCase(); });

    for (var ri = 0; ri < removedInvitees.length; ri++) {
      var invRow = removedInvitees[ri];
      var delInvRes = await supabase.from('event_invitees').delete().eq('id', invRow.id);
      if (delInvRes.error) throw new Error(delInvRes.error.message);
      // Fil, 2026-07-07: se aveva già risposto, la sua risposta sparisce con lui.
      var delPartRes = await supabase.from('participants').delete().eq('event_id', eventId).ilike('name', invRow.name);
      if (delPartRes.error) throw new Error(delPartRes.error.message);
    }
    if (addedInviteeEntries.length) {
      var newInviteeRows = addedInviteeEntries.map(function (e) {
        var row = { event_id: eventId, name: e.name };
        if (e.accountId) { row.account_id = e.accountId; row.claimed_at = new Date().toISOString(); }
        return row;
      });
      var insInvRes = await supabase.from('event_invitees').insert(newInviteeRows);
      if (insInvRes.error) throw new Error(insInvRes.error.message);
      var editPhoneItems = addedInviteeEntries.filter(function (e) { return e.phone && !e.accountId; }).map(function (e) { return { name: e.name, phone: e.phone }; });
      if (editPhoneItems.length && PHONE_FEATURE) { try { await supabase.rpc('add_invite_phones', { p_event: eventId, p_items: editPhoneItems }); } catch (errPh2) { /* non blocca */ } }
      var addedLinkedIds = addedInviteeEntries.map(function (e) { return e.accountId; }).filter(Boolean);
      if (addedLinkedIds.length) notifyEventInvite(eventId, addedLinkedIds);
    }

    /* ---------- date: diff su date_iso ---------- */
    var newDateISOs = (input.dates || []).filter(function (d) { return !!d; });
    var currentOptions = current.dateOptions || [];
    var removedOptions = currentOptions.filter(function (o) { return newDateISOs.indexOf(o.dateISO) === -1; });
    var keptOptions = currentOptions.filter(function (o) { return newDateISOs.indexOf(o.dateISO) !== -1; });
    var keptDateISOs = keptOptions.map(function (o) { return o.dateISO; });
    var addedDateISOs = newDateISOs.filter(function (d) { return keptDateISOs.indexOf(d) === -1; });
    var removedOptionIds = removedOptions.map(function (o) { return o.id; });

    var organizerName = (current.createdBy || '').trim();
    var organizerLower = organizerName.toLowerCase();
    var organizerParticipant = (current.participants || []).filter(function (p) { return organizerName && p.name.toLowerCase() === organizerLower; })[0];
    var oldOptionIds = currentOptions.map(function (o) { return o.id; });
    var organizerWasAutoPresent = !!organizerParticipant && idsEqualAsSet(organizerParticipant.availableDateOptionIds || [], oldOptionIds);

    // chi (non l'organizzatore, non chi è stato appena tolto dagli invitati)
    // perde davvero una data a cui aveva detto "ci sono": va avvisato via email
    var affectedByDateRemoval = [];
    if (removedOptionIds.length) {
      (current.participants || []).forEach(function (p) {
        var pLower = p.name.toLowerCase();
        if (pLower === organizerLower) return;
        if (removedInviteeNamesLower.indexOf(pLower) !== -1) return; // se ne va comunque, niente notifica specifica
        var lostIds = (p.availableDateOptionIds || []).filter(function (id) { return removedOptionIds.indexOf(id) !== -1; });
        if (!lostIds.length) return;
        var lostLabels = removedOptions.filter(function (o) { return lostIds.indexOf(o.id) !== -1; }).map(function (o) { return shortDateLabel(o.dateISO); });
        // dateISOs (2026-10-07): il server riscrive le date nella lingua di chi riceve
        affectedByDateRemoval.push({ name: p.name, dateLabels: lostLabels, dateISOs: removedOptions.filter(function (o) { return lostIds.indexOf(o.id) !== -1; }).map(function (o) { return o.dateISO; }) });
      });
    }

    // toglie gli id delle date rimosse dalla disponibilità di ognuno (dato
    // stantio altrimenti: quell'id non esisterà più come date_options);
    // salta chi è stato appena rimosso dagli invitati, già cancellato sopra
    if (removedOptionIds.length) {
      for (var pi = 0; pi < (current.participants || []).length; pi++) {
        var part = current.participants[pi];
        var partLower = part.name.toLowerCase();
        if (removedInviteeNamesLower.indexOf(partLower) !== -1) continue;
        var hadRemoved = (part.availableDateOptionIds || []).some(function (id) { return removedOptionIds.indexOf(id) !== -1; });
        if (!hadRemoved) continue;
        var strippedIds = (part.availableDateOptionIds || []).filter(function (id) { return removedOptionIds.indexOf(id) === -1; });
        if (partLower === organizerLower) continue; // l'organizzatore si gestisce a parte sotto, insieme all'aggiunta delle nuove date
        // array vuoto nel DB = "non ci sono mai" (rifiuto): se aveva detto sì solo
        // alle date tolte, non ha rifiutato nulla, quindi la sua riga sparisce
        // e torna "senza risposta" (qui hadRemoved garantisce array non vuoto prima)
        var stripRes = strippedIds.length
          ? await supabase.from('participants').update({ available_date_option_ids: strippedIds }).eq('event_id', eventId).ilike('name', part.name)
          : await supabase.from('participants').delete().eq('event_id', eventId).ilike('name', part.name);
        if (stripRes.error) throw new Error(stripRes.error.message);
      }
    }

    if (removedOptionIds.length) {
      var delDateRes = await supabase.from('date_options').delete().in('id', removedOptionIds);
      if (delDateRes.error) throw new Error(delDateRes.error.message);
    }

    var addedOptionIds = [];
    if (addedDateISOs.length) {
      var addDateRows = addedDateISOs.map(function (d) { return { event_id: eventId, date_iso: d }; });
      var addDateRes = await supabase.from('date_options').insert(addDateRows).select('id');
      if (addDateRes.error) throw new Error(addDateRes.error.message);
      addedOptionIds = (addDateRes.data || []).map(function (r) { return r.id; });
    }

    // organizzatore: se prima era "sempre presente" senza mai averlo toccato,
    // resta tale su tutte le date finali (quelle rimaste + quelle nuove);
    // se invece aveva già personalizzato i suoi giorni, gli si tolgono solo
    // gli id ormai inesistenti, senza aggiungere le nuove date da solo.
    if (organizerName) {
      var keptOptionIds = keptOptions.map(function (o) { return o.id; });
      if (organizerParticipant) {
        var finalOrganizerIds;
        if (organizerWasAutoPresent) {
          finalOrganizerIds = keptOptionIds.concat(addedOptionIds);
        } else {
          finalOrganizerIds = (organizerParticipant.availableDateOptionIds || []).filter(function (id) { return removedOptionIds.indexOf(id) === -1; });
        }
        var updOrgRes = await supabase.from('participants').update({ available_date_option_ids: finalOrganizerIds }).eq('event_id', eventId).ilike('name', organizerName);
        if (updOrgRes.error) throw new Error(updOrgRes.error.message);
      } else if (keptOptionIds.length + addedOptionIds.length > 0) {
        // caso raro: evento creato senza date, ora ne guadagna — l'organizzatore
        // non aveva ancora una riga participants, se ne crea una come in createEvent
        var insOrgRes = await supabase.from('participants').insert({
          event_id: eventId,
          name: organizerName,
          available_date_option_ids: keptOptionIds.concat(addedOptionIds)
        });
        if (insOrgRes.error) throw new Error(insOrgRes.error.message);
      }
    }

    /* ---------- riapertura per nuove opzioni aggiunte a un evento già
       confermato (Fil, 2026-07-23) ----------
       Se aggiungi una data o una location a un evento GIÀ confermato, prima
       la nuova opzione finiva nel nulla: l'evento restava "confermato"
       sulla scelta vecchia e nessuno la vedeva mai (buildAvailabilitySectionHTML
       in evento.html nasconde il voto una volta confermato). Ora, in quel
       caso, l'evento torna "in attesa" per davvero (si tolgono
       confirmed_date_option_id/confirmed_location_option_id) e tutti
       ricevono un avviso per rivotare — stessa idea di quando si toglie una
       data a cui qualcuno aveva risposto, ma al contrario: qui il problema
       non è "hai perso una data", è "è comparsa una scelta nuova che
       nessuno ha ancora votato". Vale anche se la data/location confermata
       viene proprio rimossa in questa stessa modifica (a quel punto non
       esiste più nulla da tenere "confermato").
       Il popup di conferma prima del salvataggio vive in crea.html (lato
       client, prima di chiamare updateEvent) — qui si applica davvero e si
       avvisa, indipendentemente da come/se l'utente è stato avvertito. */
    var mustReopen = false;
    if (current.confirmedDateOptionId) {
      var addedNewOptions = addedDateISOs.length > 0 || addedLocations.length > 0;
      var confirmedDateGone = removedOptionIds.indexOf(current.confirmedDateOptionId) !== -1;
      var confirmedLocationGone = !!current.confirmedLocationOptionId && (
        (newLocations.length <= 1) || removedLocIds.indexOf(current.confirmedLocationOptionId) !== -1
      );
      mustReopen = addedNewOptions || confirmedDateGone || confirmedLocationGone;
    }
    if (mustReopen) {
      var reopenRes = await supabase.from('events').update({
        confirmed_date_option_id: null,
        confirmed_location_option_id: null
      }).eq('id', eventId);
      if (reopenRes.error) throw new Error(reopenRes.error.message);
    }

    // Data fissa = confermato (Fil, 2026-10-03, vedi createEvent): se dopo
    // la modifica resta una sola data e l'evento non è (più) confermato,
    // si conferma su quella.
    var reconfirmedFixed = false;
    if ((mustReopen || !current.confirmedDateOptionId) && !current.manuallyCancelled) {
      var leftOptsRes = await supabase.from('date_options').select('id').eq('event_id', eventId);
      if (!leftOptsRes.error && leftOptsRes.data && leftOptsRes.data.length === 1) {
        // Data unica (Filippo, 2026-11-13): niente più conferma scritta sul
        // DB, si segna solo che l'evento resta a data fissa (nessun "rivota").
        reconfirmedFixed = true;
      }
    }

    /* ---------- notifiche: data tolta (email + avviso in-app), e un avviso
       generico "evento modificato" per chi resta invitato (chi ha già
       ricevuto l'avviso più specifico sulla data tolta non riceve anche
       questo, per non duplicare) ---------- */
    if (affectedByDateRemoval.length) {
      var dateNoticeRows = affectedByDateRemoval.map(function (a) {
        return {
          recipient_name: a.name,
          event_id: eventId,
          event_name: input.name || current.name,
          message: 'Per "' + (input.name || current.name) + '" è stata tolta una data a cui avevi detto di esserci: ' + a.dateLabels.join(', ') + '.',
          emoji: '🗓️'
        };
      });
      pushEventNotices(dateNoticeRows);
      notifyDateRemoved(eventId, input.name || current.name, affectedByDateRemoval);
    }

    /* Fil, 2026-09-26: aggiungere o togliere invitati NON è una modifica
       che interessa agli altri — niente "evento modificato" per nessuno se
       è cambiata solo la lista invitati. L'avviso parte solo se è cambiato
       qualcosa dell'evento vero e proprio, e mai ai nuovi invitati (a loro
       arriva già "Sei stato invitato", vedi sopra). */
    var normTime = function (t) { return t ? String(t).slice(0, 5) : ''; };
    var normStr = function (v) { return (v || '').toString().trim(); };
    var eventDetailsChanged = mustReopen
      || normStr(input.name || 'Evento senza nome') !== normStr(current.name)
      || normStr(input.description) !== normStr(current.description)
      || (input.descriptionAudioUrl || null) !== (current.descriptionAudioUrl || null)
      || (input.photoUrl || null) !== (current.photoUrl || null)
      || normStr(input.locationAddress) !== normStr(current.locationAddress)
      || !!input.openInvite !== !!current.openInvite
      || normTime(normalizeEventTime(input.eventTime)) !== normTime(current.eventTime)
      || addedDateISOs.length > 0 || removedOptionIds.length > 0
      || addedLocations.length > 0 || removedLocIds.length > 0;
    // Cosa è cambiato, per dirlo nella notifica (Fil, 2026-11-02: "solo se
    // ci sta, niente cose chilometriche"): solo chiavi fisse, i valori
    // (orario, luogo) li legge la Edge Function dal DB.
    var changeKeys = [];
    if (normStr(input.name || 'Evento senza nome') !== normStr(current.name)) changeKeys.push('name');
    if (addedDateISOs.length > 0 || removedOptionIds.length > 0) changeKeys.push('dates');
    if (normTime(normalizeEventTime(input.eventTime)) !== normTime(current.eventTime)) changeKeys.push('time');
    if (normStr(input.locationAddress) !== normStr(current.locationAddress)) changeKeys.push('place');
    if (addedLocations.length > 0 || removedLocIds.length > 0) changeKeys.push('places');
    if (normStr(input.description) !== normStr(current.description) || (input.descriptionAudioUrl || null) !== (current.descriptionAudioUrl || null)) changeKeys.push('description');
    if ((input.photoUrl || null) !== (current.photoUrl || null)) changeKeys.push('photo');
    if (!!input.openInvite !== !!current.openInvite) changeKeys.push('invite');
    var CHANGE_LABEL = { name: 'nome', dates: 'date', time: 'orario', place: 'luogo', places: 'luoghi proposti', description: 'descrizione', photo: 'foto', invite: 'invito' };
    var changeLabels = changeKeys.map(function (k) { return CHANGE_LABEL[k]; });
    var changeText = !changeLabels.length ? '' : changeLabels.length > 3
      ? changeLabels.slice(0, 2).join(', ') + ' e altro'
      : (changeLabels.length === 1 ? changeLabels[0] : changeLabels.slice(0, -1).join(', ') + ' e ' + changeLabels[changeLabels.length - 1]);
    var addedInviteeNamesLower = addedInviteeEntries.map(function (e) { return e.name.toLowerCase(); });

    var speciallyNotifiedLower = affectedByDateRemoval.map(function (a) { return a.name.toLowerCase(); });
    var genericRecipients = !eventDetailsChanged ? [] : newInviteeEntries.map(function (e) { return e.name; }).filter(function (n) {
      var nl = n.toLowerCase();
      return nl !== organizerLower && speciallyNotifiedLower.indexOf(nl) === -1 && addedInviteeNamesLower.indexOf(nl) === -1;
    });
    if (genericRecipients.length) {
      // Messaggio in-app specifico se l'evento è appena tornato in attesa
      // (vedi "riapertura" sopra): più chiaro del generico "è stato
      // modificato" — dice perché e cosa fare. L'email/push restano quelle
      // generiche di notifyEventModified: costruirne una dedicata sarebbe
      // stato un'altra Edge Function per un caso che l'avviso in-app (il
      // canale principale dell'app) già spiega bene.
      var genericMessage = (mustReopen && !reconfirmedFixed)
        ? '"' + (input.name || current.name) + '" è tornato in attesa: l\'organizzatore ha aggiunto nuove opzioni, la tua risposta di prima non basta più — vota di nuovo.'
        : '"' + (input.name || current.name) + '" è stato modificato dall\'organizzatore' + (changeText ? ': ' + changeText + '.' : '.');
      var genericRows = genericRecipients.map(function (n) {
        return {
          recipient_name: n,
          event_id: eventId,
          event_name: input.name || current.name,
          message: genericMessage,
          emoji: (mustReopen && !reconfirmedFixed) ? '🗳️' : '✏️'
        };
      });
      pushEventNotices(genericRows);
      notifyEventModified(eventId, input.name || current.name, genericRecipients, changeKeys);
    }

    clearEventsCache();
    return getEventById(eventId);
  }

  /* Elimina del tutto un evento: date_options/participants/event_invitees
     spariscono da soli (ON DELETE CASCADE sul DB). Dopo aver cancellato
     davvero (non prima, vedi sotto), avvisa (email + notifica in-app) chi
     aveva risposto disponibile per almeno un giorno — non l'organizzatore
     (è lui che elimina) e non chi aveva detto "non ci sono mai" (Fil,
     2026-07-07: solo chi aveva davvero detto "ci sono" per una data).

     L'invio delle notifiche va DOPO il delete, non prima: deleteEvent è
     tra le funzioni con retry automatico su token scaduto (vedi
     withAuthRetry in fondo al file). Con le notifiche prima del delete, se
     proprio la delete falliva per token scaduto il retry rilanciava
     l'intera funzione da capo e rimandava una seconda email/notifica
     "evento eliminato" a tutti prima di ritentare la cancellazione — lo
     stesso tipo di doppione per cui createEvent/addEventExpense/ecc. sono
     state escluse di proposito dal retry (bug trovato in review,
     2026-07-21). */
  /* 2026-10-14 (revisione sicurezza): cancellazione + avvisi (in-app,
     push, email) li fa tutti la Edge Function "notify-event-deleted", che
     controlla che tu sia l'organizzatore e legge nome e destinatari dal DB.
     Prima la funzione era aperta a tutti e si fidava di quello che le
     mandava il client. Un secondo tentativo (retry) trova l'evento già
     cancellato e non rimanda nessun avviso doppio. */
  async function deleteEvent(eventId) {
    try { return await deleteEventImpl(eventId); } finally { dropEventCache(eventId); }
  }
  async function deleteEventImpl(eventId) {
    var res = await supabase.functions.invoke('notify-event-deleted', { body: { eventId: eventId } });
    if (res.error) {
      var msg = res.error.message || 'Non sono riuscito a eliminare l\'evento';
      try { var b = await res.error.context.json(); if (b && b.error) msg = b.error; } catch (e) { /* ignora */ }
      throw new Error(msg);
    }
    clearEventsCache();
  }

  /* Conferma manualmente una data, scavalcando il calcolo automatico
     (risposte/pareggio) — pensata per l'organizzatore, in due casi (Fil,
     2026-07-10): chiudere subito senza aspettare che rispondano tutti, o
     sciogliere un pareggio quando più date arrivano appaiate. Vince su
     tutto il resto in computeEventStatus, qualunque sia lo stato attuale.
     Pulisce anche manually_cancelled: se l'organizzatore aveva annullato a
     mano e ci ripensa, confermare una data qui lo "riapre" senza bisogno di
     un'azione separata (Fil, 2026-07-19).

     locationOptionId (Fil, 2026-07-21, opzionale): solo per eventi con più
     location proposte, risolta insieme alla data dalla stessa azione
     "Conferma" in evento.html (automatica o scelta a mano in caso di
     pareggio, vedi computeLocationLeader) — null altrimenti, comportamento
     identico a sempre per un evento a location singola. */
  async function confirmEventDate(eventId, dateOptionId, locationOptionId) {
    var res = await supabase
      .from('events')
      .update({
        confirmed_date_option_id: dateOptionId,
        confirmed_location_option_id: locationOptionId || null,
        manually_cancelled: false
      })
      .eq('id', eventId);
    if (res.error) throw new Error(res.error.message);
    clearEventsCache();
    // Push "Si fa!" agli invitati e "quel giorno non c'eri" a chi aveva
    // votato solo altre date (Fil, 2026-10-04) — come la chiusura
    // automatica del voto. "Fire and forget": non blocca la conferma.
    supabase.functions.invoke('notify-date-chosen', { body: { eventId: eventId } })
      .catch(function () { /* ignora */ });
    return getEventById(eventId);
  }

  /* Annulla un evento a mano, senza aspettare che rispondano tutti gli
     invitati (Fil, 2026-07-19: tolta la quota, l'unico modo che un evento si
     annullasse da solo era che rispondessero proprio tutti — se un paio di
     invitati restano in silenzio per settimane, l'organizzatore altrimenti
     resterebbe bloccato). Pulisce anche confirmed_date_option_id, così i due
     stati (confermato/annullato manualmente) restano sempre mutuamente
     esclusivi lato dati, non solo lato calcolo in computeEventStatus.
     cancelled_at viene scritto subito (non aspetta il prossimo giro di
     pruneCancelledEvents): stessa scadenza di una settimana degli annullati
     automatici, vedi pruneCancelledEvents. */
  /* "È andata?" (Fil, 2026-10-26): l'organizzatore dice se l'evento passato
     si è svolto. No = annullato come cancelEventManually, ma SENZA avvisi
     (qui non si chiama nessuna notify-*). */
  async function setEventOutcome(eventId, tookPlace) {
    var patch = tookPlace
      ? { took_place: true }
      : { took_place: false, manually_cancelled: true, confirmed_date_option_id: null, cancelled_at: new Date().toISOString() };
    var res = await supabase.from('events').update(patch).eq('id', eventId);
    if (res.error) throw new Error(res.error.message);
    clearEventsCache();
    return getEventById(eventId);
  }

  /* "Riapri il voto" (Filippo, 2026-12-06, dal menu ⋮ dell'organizzatore):
     toglie la conferma (data e luogo) e fa ripartire il voto, così chi
     vuole può cambiare risposta. Solo eventi a più date già "confermati".
     La scadenza si sposta in avanti da sola: computeVoteDeadline usa
     vote_opened_at (come quando si aggiunge una data) e send-event-reminders
     fa lo stesso calcolo, quindi non serve toccare il server.
     Se hanno già risposto TUTTI, il voto si richiuderebbe subito: in quel
     caso non si fa nulla e si ritorna { ok:false, reason:'all-responded' }.
     Avvisa gli invitati (avviso in-app + push generico "evento modificato"). */
  async function reopenVote(eventId) {
    var current = await getEventById(eventId);
    if (!current) throw new Error('Evento non trovato.');
    if ((current.dateOptions || []).length < 2) return { ok: false, reason: 'single-date' };
    var nowISO = new Date().toISOString();
    var probe = JSON.parse(JSON.stringify(current));
    probe.confirmedDateOptionId = null;
    probe.confirmedLocationOptionId = null;
    probe.manuallyCancelled = false;
    probe.voteOpenedAt = nowISO;
    var after = computeEventStatus(probe).status;
    if (after !== 'waiting' && after !== 'almost') return { ok: false, reason: 'all-responded' };

    var res = await supabase.from('events').update({
      confirmed_date_option_id: null,
      confirmed_location_option_id: null,
      vote_opened_at: nowISO,
      vote_close_notified_at: null
    }).eq('id', eventId);
    if (res.error) throw new Error(res.error.message);
    clearEventsCache();

    var organizerLower = (current.createdBy || '').trim().toLowerCase();
    var names = (current.invitees || []).map(function (i) { return i.name; }).filter(function (n) {
      return n && n.trim().toLowerCase() !== organizerLower;
    });
    if (names.length) {
      pushEventNotices(names.map(function (n) {
        return {
          recipient_name: n,
          event_id: eventId,
          event_name: current.name,
          message: '"' + current.name + '" è tornato in votazione: l\'organizzatore ha riaperto il voto, puoi cambiare la tua risposta.',
          emoji: '🗳️'
        };
      }));
      notifyEventModified(eventId, current.name, names, []);
    }
    return { ok: true, event: await getEventById(eventId) };
  }

  async function cancelEventManually(eventId) {
    var res = await supabase
      .from('events')
      .update({ manually_cancelled: true, confirmed_date_option_id: null, cancelled_at: new Date().toISOString() })
      .eq('id', eventId);
    if (res.error) throw new Error(res.error.message);
    clearEventsCache();
    return getEventById(eventId);
  }

  /* Letta dalla pagina amico.html?token=<share_token dell'evento>: nessun
     dato sensibile, solo il necessario per far scegliere "chi sei" a chi
     apre il link. */
  async function getEventInviteInfo(shareToken) {
    if (!shareToken) return null;
    var res = await supabase.rpc('get_event_public', { p_share_token: shareToken });
    if (res.error) throwSupabaseError(res.error);
    if (res.data && res.data.id) rememberGuestToken(res.data.id, shareToken);
    return res.data || null;
  }

  /* M1 (audit 26/11/2026): chi entra da un link d'invito senza account si
     tiene il token dell'evento, cosi' l'evento si legge sempre col token e
     non col solo id (dopo il rilascio il server rispondera' all'id da solo
     solo a chi e' collegato e invitato). */
  var GUEST_TOKENS_KEY = 'seeva:guestTokens';
  function rememberGuestToken(eventId, token) {
    try {
      var m = JSON.parse(localStorage.getItem(GUEST_TOKENS_KEY) || '{}') || {};
      if (m[eventId] === token) return;
      m[eventId] = token;
      var keys = Object.keys(m);
      if (keys.length > 50) delete m[keys[0]];
      localStorage.setItem(GUEST_TOKENS_KEY, JSON.stringify(m));
    } catch (err) { /* ignora */ }
  }
  function guestTokenFor(eventId) {
    try { return (JSON.parse(localStorage.getItem(GUEST_TOKENS_KEY) || '{}') || {})[eventId] || null; } catch (err) { return null; }
  }

  /* Conferma "sono io" su un invitato specifico di un evento (letto con
     getEventInviteInfo). accountId non si manda più all'RPC (Fil, 2026-07-12:
     era possibile spoofare l'account di qualcun altro passando un id a
     piacere): l'RPC guarda auth.uid(), cioè la sessione vera di chi ha
     appena fatto login/registrazione in amico.html — se questo dispositivo
     non ha nessuna sessione, salva solo il nome scelto, senza account.
     Il parametro resta nella firma solo per non dover toccare amico.html. */
  async function claimEventInvitee(shareToken, inviteeId, name, accountId) {
    var res = await supabase.rpc('claim_event_invitee', {
      p_share_token: shareToken,
      p_invitee_id: inviteeId,
      p_name: (name || '').trim() || null
    });
    if (res.error) throwSupabaseError(res.error);
    clearEventsCache();
    return res.data;
  }

  /* "Il mio nome non c'è → Aggiungimi": solo sugli eventi con open_invite
     attivo (checkbox in crea.html, Fil 2026-07-07 — vedi anche il documento
     sui "primi utenti"). L'RPC ricontrolla open_invite lato server (non solo
     lato client) e blocca i doppioni per nome, stesso spirito difensivo di
     claim_event_invitee qui sopra. Stessa nota sull'accountId qui sopra. */
  async function addSelfAsInvitee(shareToken, name, accountId) {
    var res = await supabase.rpc('add_self_as_invitee', {
      p_share_token: shareToken,
      p_name: (name || '').trim() || null
    });
    if (res.error) throwSupabaseError(res.error);
    clearEventsCache();
    return res.data;
  }

  /* Doppioni (ramo "doppioni", 2026-12-28): inviti ancora "solo nome" che portano il nome di chi e' loggato
     (username, nome, nome+cognome). La persona li conferma con "Si', sono io" (claimMyInvitee).
     Se le funzioni non sono ancora sul server, si ignora tutto: lista vuota. */
  async function suggestPendingInvites() {
    if (!hasAccount()) return [];
    try {
      var res = await supabase.rpc('suggest_pending_invites');
      if (res.error) return [];
      return (res.data || []).map(function (r) { return { inviteeId: r.invitee_id, inviteeName: r.invitee_name, eventId: r.event_id, eventName: r.event_name, organizerName: r.organizer_name }; });
    } catch (err) { return []; }
  }
  async function claimMyInvitee(inviteeId) {
    var res = await supabase.rpc('claim_my_invitee', { p_invitee_id: inviteeId });
    if (res.error) throwSupabaseError(res.error);
    clearEventsCache();
    return res.data;
  }
  /* Chi organizza collega un invitato "solo nome" (es. "Miki") al profilo vero (es. Michela). */
  async function organizerLinkInvitee(inviteeId, accountId) {
    var res = await supabase.rpc('organizer_link_invitee', { p_invitee_id: inviteeId, p_account_id: accountId });
    if (res.error) throwSupabaseError(res.error);
    clearEventsCache();
    return res.data;
  }

  /* Tra i nomi passati, quali corrispondono già a uno username registrato
     (case-insensitive): usato per il pallino rosso "già registrato" accanto
     a chi non ha ancora risposto a un evento, così l'organizzatore sa a chi
     arriverà una notifica in automatico (in futuro) e a chi deve invece
     scrivere lui. Nessun dato sensibile: solo lo username torna indietro. */
  async function getRegisteredNames(names) {
    var list = (names || []).map(function (n) { return (n || '').trim(); }).filter(function (n) { return !!n; });
    if (!list.length) return [];
    var res = await supabase.rpc('registered_usernames', { p_names: list });
    if (res.error) throwSupabaseError(res.error);
    return (res.data || []).map(function (row) { return (typeof row === 'string') ? row : row.registered_usernames; });
  }

  /* Tra i nomi passati, per quelli che corrispondono già a uno username
     registrato con una foto profilo caricata, restituisce { username,
     avatarUrl }. Usata dalle "bolle" di chi ci sarà su un evento confermato
     (evento.html) per mostrare la foto vera quando c'è, altrimenti resta
     l'iniziale lato client. Nessun dato sensibile: stessa esposizione
     minima di getRegisteredNames/registered_usernames. */
  async function getAvatarsForNames(names) {
    var list = (names || []).map(function (n) { return (n || '').trim(); }).filter(function (n) { return !!n; });
    if (!list.length) return [];
    var res = await supabase.rpc('avatars_for_names', { p_names: list });
    if (res.error) return [];
    return (res.data || []).map(function (row) { return { username: row.username, avatarUrl: row.avatar_url }; });
  }

  /* Come getAvatarsForNames, ma per collegamenti certi (friends.account_id /
     event_invitees.account_id): si cerca per id invece che per nome, quindi
     niente ambiguità possibile tra omonimi. Usata per mostrare la foto vera
     (o l'iniziale) al posto del vecchio pallino verde muto, nelle liste
     amici e invitati (Fil, 2026-07-07). Ritorna una mappa { [accountId]:
     { username, avatarUrl } } per lookup comodo lato chiamante. */
  async function getAvatarsForAccountIds(ids) {
    var list = (ids || []).filter(function (id) { return !!id; });
    if (!list.length) return {};
    var res = await supabase.rpc('avatars_for_ids', { p_ids: list });
    if (res.error) return {};
    var map = {};
    (res.data || []).forEach(function (row) {
      map[row.id] = { username: row.username, avatarUrl: row.avatar_url };
    });
    try {
      var store = getAvatarsInstantStore();
      list.forEach(function (id) { store[id] = (map[id] && map[id].avatarUrl) || null; });
      localStorage.setItem(AVATAR_CACHE_KEY, JSON.stringify({ t: Date.now(), v: store }));
    } catch (err) { /* ignora */ }
    return map;
  }

  // Foto profilo già viste (id account -> url o null), per disegnare subito
  // le bolle degli amici senza aspettare. Scadono dopo un giorno.
  var AVATAR_CACHE_KEY = 'seeva:avatarCache';
  function getAvatarsInstantStore() {
    try {
      var parsed = JSON.parse(localStorage.getItem(AVATAR_CACHE_KEY) || 'null');
      if (parsed && parsed.v && (Date.now() - parsed.t) < 24 * 3600 * 1000) return parsed.v;
    } catch (err) { /* ignora */ }
    return {};
  }
  function getAvatarsInstant() { return getAvatarsInstantStore(); }

  /* Salva/aggiorna la disponibilità di un ospite per un evento.
     Se l'ospite (per nome, senza distinguere maiuscole/minuscole) aveva già
     risposto, sovrascrive la sua risposta invece di crearne una seconda. */
  /* Passa da upsert_participant (SECURITY DEFINER): prima era un accesso
     diretto alla tabella (select+update/insert dal client), che con le RLS
     strette del Task 2 avrebbe bloccato chi risponde senza account (ospite
     arrivato dal link, caso legittimo e voluto). Dentro l'RPC: se c'è una
     sessione vera si usa account_id come chiave — due persone con lo stesso
     nome sullo stesso evento non si sovrascrivono più a vicenda (Task 6) —
     altrimenti si ripiega sul nome, solo per chi è davvero ospite. */
  /* maybe (Fil, 2026-10-03): risposta "Forse" sugli eventi confermati /
     a data fissa -- si salva come "nessuna data" + maybe=true: conta come
     "ha risposto" (niente sollecito) ma non come "viene". Qualunque altra
     risposta lo rimette a false (lo fa la RPC). */
  async function upsertParticipant(eventId, guestName, availableDateOptionIds, availableLocationOptionIds, note, maybe) {
    var name = (guestName || '').trim();
    if (!name && !hasAccount()) return null;

    var res = await supabase.rpc('upsert_participant_v2', {
      p_event_id: eventId,
      p_name: name || null,
      p_available_date_option_ids: availableDateOptionIds,
      p_available_location_option_ids: availableLocationOptionIds || [],
      // Nota facoltativa (Fil, 2026-09-13: "siì ci sono ma arrivo dopo
      // cena") -- solo il form a data singola in evento.html la manda
      // davvero; altrove resta undefined, la RPC allora non tocca quella
      // già salvata (vedi coalesce(p_note, note) lato server).
      p_note: (typeof note === 'string') ? note : undefined,
      p_maybe: maybe === true ? true : undefined,
      p_phone: (PHONE_FEATURE && !hasAccount() && getGuestPhone()) ? getGuestPhone() : undefined
    });
    if (res.error) throwSupabaseError(res.error);

    // La RPC ha già deciso se la risposta è cambiata davvero e non è
    // l'organizzatore che risponde a se stesso (vedi upsert_participant):
    // qui ci si limita a lanciare la push, l'avviso in-app l'ha già scritto
    // lei nella stessa transazione (Fil, 2026-07-20).
    if (res.data && res.data.notifyOrganizer) {
      notifyEventResponse(eventId, res.data.name, !!res.data.available, !!res.data.maybe);
    }

    clearEventsCache();
    return getEventById(eventId);
  }

  /* ---------- bacheca commenti (Fil, 2026-09-13) ----------
     Stesso pattern di upsertParticipant qui sopra: RPC SECURITY DEFINER,
     così funziona anche per chi risponde senza account (ospite dal
     link). Niente tempo reale: la lista arriva dentro get_event_public
     (come items/expenses), si aggiorna quando la pagina si riapre o si
     ricarica, non mentre qualcuno sta scrivendo altrove. */
  async function postEventComment(eventId, guestName, message) {
    var name = (guestName || '').trim();
    if (!name && !hasAccount()) return null;

    var res = await supabase.rpc('post_event_comment', {
      p_event_id: eventId,
      p_name: name || null,
      p_message: message
    });
    if (res.error) throwSupabaseError(res.error);

    // Notifica del commento (Fil, 2026-10-26) a tutti gli invitati tranne
    // chi ha detto "Non ci sono" e chi scrive: la scelta la fa il server.
    // Senza attendere: se fallisce il commento resta comunque salvato.
    var newId = res.data && res.data.id;
    if (newId) {
      supabase.functions.invoke('notify-event-comment', { body: { commentId: newId } })
        .catch(function () { /* ignora */ });
    }

    clearEventsCache();
    return getEventById(eventId);
  }

  /* L'autore può cancellare il proprio commento, l'organizzatore
     qualunque commento sul proprio evento -- controllato lato server in
     delete_event_comment, mai fidandosi del solo client. */
  async function deleteEventComment(eventId, commentId, guestName) {
    var res = await supabase.rpc('delete_event_comment', {
      p_comment_id: commentId,
      p_name: (guestName || '').trim() || null
    });
    if (res.error) throwSupabaseError(res.error);

    clearEventsCache();
    return getEventById(eventId);
  }

  /* ---------- Chat dell'evento (ramo "chat", 2026-12-28) ----------
     La bacheca commenti diventa una chat vera: risposte, reazioni, foto,
     vocali, "sta scrivendo". Stesse regole di prima: tutto via RPC
     SECURITY DEFINER (anche per gli ospiti senza account), aggiornamento
     con un controllo ogni pochi secondi mentre la chat e' aperta. I
     messaggi sono sempre le righe di event_comments. */
  function chatMediaUrl(kind, name) {
    if (!name) return '';
    return SUPABASE_URL + '/storage/v1/object/public/' + (kind === 'audio' ? 'event-audio' : 'event-photos') + '/' + encodeURIComponent(name);
  }
  /* chi sono io, nello stesso formato che il server mette in "who" delle reazioni */
  function chatWho(guestName) {
    var acc = getAccount && getAccount();
    if (acc && acc.id) return 'a:' + acc.id;
    var n = String(guestName || '').trim().toLowerCase();
    return n ? 'g:' + n : '';
  }
  async function getEventChat(eventId) {
    var res = await supabase.rpc('get_event_chat', { p_event_id: eventId, p_since: null });
    if (res.error) throwSupabaseError(res.error);
    return res.data || { comments: [], typing: [] };
  }
  async function sendChatMessage(eventId, guestName, m) {
    m = m || {};
    var name = (guestName || '').trim();
    if (!name && !hasAccount()) return null;
    var res = await supabase.rpc('post_event_comment', {
      p_event_id: eventId,
      p_name: name || null,
      p_message: m.text || '',
      p_reply_to: m.replyTo || null,
      p_image_path: m.imagePath || null,
      p_audio_path: m.audioPath || null,
      p_audio_seconds: m.audioSeconds || null
    });
    if (res.error) throwSupabaseError(res.error);
    var newId = res.data && res.data.id;
    if (newId) {
      supabase.functions.invoke('notify-event-comment', { body: { commentId: newId } }).catch(function () { /* ignora */ });
    }
    return newId;
  }
  async function reactChatMessage(commentId, guestName, emoji) {
    var res = await supabase.rpc('react_event_comment', { p_comment_id: commentId, p_name: (guestName || '').trim() || null, p_emoji: emoji });
    if (res.error) throwSupabaseError(res.error);
  }
  function setChatTyping(eventId, guestName) {
    return supabase.rpc('set_event_typing', { p_event_id: eventId, p_name: (guestName || '').trim() || null }).then(function () { /* ok */ }, function () { /* ignora */ });
  }
  async function deleteChatMessage(commentId, guestName) {
    var res = await supabase.rpc('delete_event_comment', { p_comment_id: commentId, p_name: (guestName || '').trim() || null });
    if (res.error) throwSupabaseError(res.error);
    clearEventsCache();
  }
  /* Foto della chat: stessa compressione delle foto evento, nome 'event-chat-*'
     (il server accetta solo questo formato). Restituisce il nome del file. */
  async function uploadChatPhoto(file) {
    if (!file) return null;
    var small = await compressImageForUpload(file, 1280, 0.8);
    var path = 'event-chat-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.jpg';
    var up = await supabase.storage.from('event-photos').upload(path, small, { upsert: false, contentType: 'image/jpeg' });
    if (up.error) throw new Error(up.error.message);
    return path;
  }
  /* Vocale della chat: bucket event-audio, restituisce il nome del file. */
  async function uploadChatAudio(blob) {
    if (!blob) return null;
    var mime = blob.type || 'audio/webm';
    var ext = mime.indexOf('mp4') !== -1 ? 'm4a' : (mime.indexOf('ogg') !== -1 ? 'ogg' : 'webm');
    var path = 'event-audio-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.' + ext;
    var up = await supabase.storage.from('event-audio').upload(path, blob, { upsert: false, contentType: mime.split(';')[0] });
    if (up.error) throw new Error(up.error.message);
    return path;
  }

  /* ---------- Sondaggi dentro l'evento (Fil, 2026-10-27) ----------
     Es. cena etnica: si vota dove andare o che cucina. Solo chi organizza
     lo crea (uno aperto alla volta) e lo chiude; tutti, anche gli ospiti
     senza account (col nome), votano più opzioni e possono aggiungerne.
     Tutto via RPC SECURITY DEFINER; i sondaggi arrivano in event.polls
     dentro get_event_public. Notifiche: notify-event-poll (nuovo
     sondaggio a tutti tranne chi ha detto Non ci sono; nuova opzione solo
     a chi organizza), lanciate senza attendere. */
  async function createEventPoll(eventId, question, options) {
    var res = await supabase.rpc('create_event_poll', {
      p_event_id: eventId, p_question: question, p_options: options
    });
    if (res.error) throwSupabaseError(res.error);
    var newId = res.data && res.data.id;
    if (newId) {
      supabase.functions.invoke('notify-event-poll', { body: { pollId: newId } })
        .catch(function () { /* ignora */ });
    }
    clearEventsCache();
    return getEventById(eventId);
  }
  async function setPollVotes(eventId, pollId, guestName, optionIds) {
    var res = await supabase.rpc('set_poll_votes', {
      p_poll_id: pollId, p_name: (guestName || '').trim() || null, p_option_ids: optionIds || []
    });
    if (res.error) throwSupabaseError(res.error);
    clearEventsCache();
    return getEventById(eventId);
  }
  async function addPollOption(eventId, pollId, guestName, text) {
    var res = await supabase.rpc('add_poll_option', {
      p_poll_id: pollId, p_name: (guestName || '').trim() || null, p_text: text
    });
    if (res.error) throwSupabaseError(res.error);
    var newId = res.data && res.data.id;
    if (newId) {
      supabase.functions.invoke('notify-event-poll', { body: { optionId: newId } })
        .catch(function () { /* ignora */ });
    }
    clearEventsCache();
    return { event: await getEventById(eventId), optionId: newId || null };
  }
  async function closeEventPoll(eventId, pollId, chosenOptionId) {
    var res = await supabase.rpc('close_event_poll', {
      p_poll_id: pollId, p_chosen_option_id: chosenOptionId || null
    });
    if (res.error) throwSupabaseError(res.error);
    clearEventsCache();
    return getEventById(eventId);
  }
  async function deleteEventPoll(eventId, pollId) {
    var res = await supabase.rpc('delete_event_poll', { p_poll_id: pollId });
    if (res.error) throwSupabaseError(res.error);
    clearEventsCache();
    return getEventById(eventId);
  }

  /* "Aggiungi persone" dal menu ⋮ della pagina evento (Fil, 2026-09-26):
     solo inserimento di nuovi invitati, senza passare da tutto il giro di
     Modifica. Chi c'è già (stesso nome, maiuscole ignorate) viene saltato.
     Ai nuovi collegati a un account arriva "Sei stato invitato" (con data e
     ora), agli altri invitati NIENTE: non è una modifica dell'evento.
     Torna { event, added: [nomi], skipped: [nomi già presenti] }. */
  async function addEventInvitees(eventId, entries) {
    var current = await getEventById(eventId);
    if (!current) throw new Error('Evento non trovato.');
    var existingLower = (current.invitees || []).map(function (f) { return (f.name || '').trim().toLowerCase(); });
    var organizerLower = (current.createdBy || '').trim().toLowerCase();
    var seen = {};
    var toAdd = [];
    var skipped = [];
    (entries || []).map(normalizeInviteeEntry).forEach(function (e) {
      if (!e.name) return;
      var lower = e.name.trim().toLowerCase();
      if (existingLower.indexOf(lower) !== -1 || lower === organizerLower || seen[lower]) { skipped.push(e.name); return; }
      seen[lower] = true;
      toAdd.push(e);
    });
    if (toAdd.length) {
      var rows = toAdd.map(function (e) {
        var row = { event_id: eventId, name: e.name.trim() };
        if (e.accountId) { row.account_id = e.accountId; row.claimed_at = new Date().toISOString(); }
        return row;
      });
      var insRes = await supabase.from('event_invitees').insert(rows);
      if (insRes.error) throw new Error(insRes.error.message);
      var addPhoneItems = toAdd.filter(function (e) { return e.phone && !e.accountId; }).map(function (e) { return { name: e.name.trim(), phone: e.phone }; });
      if (addPhoneItems.length && PHONE_FEATURE) { try { await supabase.rpc('add_invite_phones', { p_event: eventId, p_items: addPhoneItems }); } catch (errPh3) { /* non blocca */ } }
      var linkedIds = toAdd.map(function (e) { return e.accountId; }).filter(Boolean);
      if (linkedIds.length) notifyEventInvite(eventId, linkedIds);
    }
    clearEventsCache();
    return { event: await getEventById(eventId), added: toAdd.map(function (e) { return e.name; }), skipped: skipped };
  }

  /* Sollecito "Aspettiamo la tua risposta" (Edge Function
     "notify-event-nudge", Fil 2026-09-26): solo l'organizzatore, dal menu ⋮
     della pagina evento. A differenza delle altre notify-* NON è fire and
     forget: la pagina deve sapere a chi è arrivato, chi non è raggiungibile
     (invitati senza account) e, se si è troppo vicini al sollecito
     precedente, quanti secondi mancano (limite di 15 minuti controllato dal
     server). Torna { notified, notifiedNames, unreachableNames } oppure
     { cooldown: true, retryAfterSeconds }. */
  async function nudgePendingInvitees(eventId) {
    var res = await supabase.functions.invoke('notify-event-nudge', { body: { eventId: eventId } });
    if (res.error) {
      var body = null;
      try {
        if (res.error.context && typeof res.error.context.json === 'function') body = await res.error.context.json();
      } catch (err) { /* ignora */ }
      if (body && body.error === 'cooldown') return { cooldown: true, retryAfterSeconds: body.retryAfterSeconds || 60 };
      throw new Error((body && body.error) || res.error.message || 'Sollecito non inviato');
    }
    return res.data || { notified: 0, notifiedNames: [], unreachableNames: [] };
  }

  /* Lingua dell'account per push/email (Fil, 2026-10-07): le notifiche
     partono dal server, che deve sapere in che lingua scrivere a ciascuno.
     Si manda a Supabase solo quando cambia (ricordato in localStorage). */
  async function syncMyLang() {
    if (!window.SeevaI18n || !hasAccount()) return;
    var lang = window.SeevaI18n.lang;
    var acc = getAccount();
    var key = 'seeva:langSynced';
    var mark = (acc && acc.id ? acc.id : '') + ':' + lang;
    try { if (localStorage.getItem(key) === mark) return; } catch (err) { /* ok */ }
    var res = await supabase.rpc('set_my_lang', { p_lang: lang });
    if (!res.error) { try { localStorage.setItem(key, mark); } catch (err) { /* ok */ } }
  }

  /* Avviso a tutti gli invitati (Edge Function "notify-event-announcement",
     Fil 2026-10-07): solo l'organizzatore, dal menu ⋮ della pagina evento.
     Il server salva l'avviso (event_announcements, torna in
     event.announcements via get_event_public) e manda push / email.
     Torna { id, notified, unreachableNames, sentPush, sentEmails }. */
  async function sendEventAnnouncement(eventId, message) {
    var res = await supabase.functions.invoke('notify-event-announcement', { body: { eventId: eventId, message: message, lang: window.SeevaI18n ? SeevaI18n.lang : 'it' } });
    if (res.error) {
      var body = null;
      try {
        if (res.error.context && typeof res.error.context.json === 'function') body = await res.error.context.json();
      } catch (err) { /* ignora */ }
      throw new Error((body && body.error) || res.error.message || 'Avviso non inviato');
    }
    clearEventsCache();
    return res.data || { notified: 0, unreachableNames: [] };
  }

  // Solo l'organizzatore (RLS event_announcements_delete_organizer).
  async function deleteEventAnnouncement(announcementId) {
    var res = await supabase.from('event_announcements').delete().eq('id', announcementId);
    if (res.error) throwSupabaseError(res.error);
    clearEventsCache();
  }

  /* Notifica push "qualcuno ha risposto al tuo evento" (Edge Function
     "notify-event-response") per il solo organizzatore. Fire and forget
     come le altre: non deve mai bloccare il salvataggio della risposta. */
  function notifyEventResponse(eventId, responderName, available, maybe) {
    supabase.functions.invoke('notify-event-response', { body: { eventId: eventId, responderName: responderName, available: available, maybe: !!maybe } })
      .catch(function (err) { /* non blocca: la risposta è comunque salvata */ });
  }

  /* "Non potrò esserci" su un evento già confermato (Fil, 2026-07-17): a
     differenza di un normale "non sono disponibile" (che si può dare solo
     mentre l'evento aspetta ancora risposte), questo si usa DOPO che una
     data è già stata fissata — un imprevisto capitato a chi aveva già detto
     di esserci. Sempre azzera la disponibilità di chi lo chiama; se con lui
     tolto non resta più nessuno disponibile per la data confermata, l'evento
     si riapre da solo (torna "in attesa" per tutti, vedi withdraw_from_event
     lato server) e
     l'organizzatore riceve una notifica in ogni caso, riaperto o no. Tornare
     indietro ("ci sarò dopotutto") non serve una funzione dedicata: basta
     rispondere di nuovo disponibile con upsertParticipant, come sempre. */
  async function withdrawFromEvent(eventId, guestName) {
    var res = await supabase.rpc('withdraw_from_event', {
      p_event_id: eventId,
      p_name: (guestName || '').trim() || null
    });
    if (res.error) throwSupabaseError(res.error);

    clearEventsCache();
    return getEventById(eventId);
  }

  /* "Rimuovi dalla home" (Fil, 2026-07-20): per chi ha un evento nella
     propria home ma tanto non ci sarà — che l'abbia già detto o cambi idea
     proprio ora. Diverso da withdrawFromEvent: oltre ad azzerare la
     disponibilità (e riaprire l'evento se serve, e avvisare l'organizzatore
     — ma SOLO se la risposta stava davvero cambiando, non per chi era già
     "non disponibile" e sta solo riordinando la sua home), imposta anche
     hidden_from_home, che è quello che fa sparire l'evento da QUESTA home
     (vedi isEventVisibleToMe). Solo per chi ha un account (niente "home" da
     pulire per un ospite senza profilo) e mai per l'organizzatore (lo
     blocca già la funzione lato server). Azione definitiva: niente per
     tornare indietro da qui, se cambia idea deve farsi reinvitare. */
  async function removeEventFromHome(eventId) {
    var res = await supabase.rpc('remove_event_from_home', { p_event_id: eventId });
    if (res.error) throwSupabaseError(res.error);
    clearEventsCache();
    return res.data;
  }

  /* Stesso messaggio di conferma sia dal menu ⋮ di evento.html sia dallo
     swipe in Home (initSwipeToRemove in script.js, Fil, 2026-07-20): tenuto
     qui in un punto solo per non farli disallineare in futuro. */
  function buildRemoveFromHomeConfirmMessage(eventName, wasAvailable) {
    return wasAvailable
      ? 'Rimuovendo "' + eventName + '" dalla tua home risulterai "Non ci sono" per tutti gli invitati. L\'azione non si può annullare: continuare?'
      : 'Rimuovere "' + eventName + '" dalla tua home? Non potrai più vederlo qui, l\'azione non si può annullare.';
  }

  // Fil, 2026-08-25: stesso messaggio del menu ⋮ "Elimina" di evento.html
  // (vedi deleteBtn lì), ora usato anche dallo swipe in Profilo per gli
  // eventi organizzati da te — a differenza di "rimuovi dalla home" qui
  // sopra, questa elimina l'evento vero per tutti, non solo per te.
  function buildDeleteEventConfirmMessage(eventName) {
    return 'Eliminare "' + eventName + '"? Chi aveva già risposto "Ci sono" riceverà un avviso. Non si può annullare.';
  }

  /* "Segnala problema" (Fil, 2026-07-20): bottone temporaneo per il giro di
     test con gli amici, da togliere più avanti (vedi initReportProblem in
     script.js, che crea il bottone/popup su ogni pagina). Oltre al testo
     scritto dalla persona, manda da sola tutto il contesto che altrimenti
     bisognerebbe chiedere a voce: pagina aperta, chi è (se loggato),
     dispositivo/browser, e gli ultimi errori JavaScript intercettati da
     script.js (extraCtx.recentErrors) — così capita spesso di avere già il
     messaggio d'errore vero, non solo "non mi funzionava". Nessuno legge
     questa tabella dall'app (niente policy SELECT lato server): solo Fil
     dal pannello Supabase. */
  async function reportProblem(message, extraCtx) {
    var acc = getAccount();
    var res = await supabase.from('problem_reports').insert({
      message: (message || '').trim(),
      page_url: window.location.href,
      username: getGuestName() || null,
      account_id: acc ? acc.id : null,
      user_agent: navigator.userAgent,
      recent_errors: (extraCtx && extraCtx.recentErrors) || []
    });
    if (res.error) throwSupabaseError(res.error);
    return true;
  }

  /* ---------- Segnala commento / Blocca utente (Apple 1.2, 2026-11-26) ----------
     Segnalazioni: finiscono in problem_reports con prefisso [SEGNALA COMMENTO]
     (le legge Filippo dal pannello Supabase). Blocchi: tabella user_blocks
     (RLS: ognuno vede solo i propri); la copia locale (seeva:blocks) serve a
     nascondere subito i commenti nell'evento. Nessun dato viene cancellato. */
  var BLOCKS_KEY = 'seeva:blocks';
  function getBlockedIds() {
    try { var a = JSON.parse(localStorage.getItem(BLOCKS_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (err) { return []; }
  }
  function setBlockedIds(ids) { try { localStorage.setItem(BLOCKS_KEY, JSON.stringify(ids)); } catch (err) { /* ignora */ } }
  async function getMyBlocks() {
    if (!hasAccount()) return [];
    var res = await supabase.rpc('get_my_blocks');
    if (res.error) throwSupabaseError(res.error);
    var list = res.data || [];
    setBlockedIds(list.map(function (b) { return b.accountId; }));
    return list;
  }
  async function blockUser(accountId) {
    var res = await supabase.rpc('block_user', { p_account_id: accountId });
    if (res.error) throwSupabaseError(res.error);
    var ids = getBlockedIds();
    if (ids.indexOf(accountId) < 0) ids.push(accountId);
    setBlockedIds(ids);
    return true;
  }
  async function unblockUser(accountId) {
    var res = await supabase.rpc('unblock_user', { p_account_id: accountId });
    if (res.error) throwSupabaseError(res.error);
    setBlockedIds(getBlockedIds().filter(function (x) { return x !== accountId; }));
    return true;
  }
  async function reportEvent(ev) {
    return reportProblem('[SEGNALA EVENTO] evento=' + ev.id + ' nome=' + String(ev.name || '').slice(0, 120)
      + ' organizzatore=' + (ev.createdBy || '?') + ' (account ' + (ev.createdByAccountId || '?') + ')', null);
  }
  async function reportComment(eventId, comment) {
    return reportProblem('[SEGNALA COMMENTO] evento=' + eventId + ' commento=' + comment.id
      + ' autore=' + (comment.authorName || '?') + ' (account ' + (comment.accountId || 'ospite') + ') testo: ' + String(comment.message || '').slice(0, 500), null);
  }

  /* Calcola stato, percentuale di risposta e "miglior data" di un evento.
     Fil, 2026-07-19: tolta la quota ("quante persone servono per
     confermare") — troppo complicata da spiegare. Ora un evento si conferma
     o si annulla DA SOLO solo quando hanno risposto tutti gli invitati (sì o
     no), oppure l'organizzatore lo chiude a mano in qualunque momento
     (conferma una data, o annulla) tramite confirmEventDate/
     cancelEventManually. Chi ha risposto "non ci sono mai"
     (available_date_option_ids vuoto, salvato con un click esplicito, non
     una non-risposta) resta un partecipante a tutti gli effetti ma non vota
     per nessuna data. */
  /* ---------- Scadenza del voto (Fil, 2026-10-05) ----------
     Bug "Cena regibussa": evento creato alle 9:40 con la prima data OGGI ->
     la vecchia regola chiudeva il voto "alle 9 del giorno della prima data",
     cioè 40 minuti PRIMA che l'evento esistesse: pareggio immediato.
     Regola nuova (Fil):
     - normale: alle 9 di 2 giorni prima della prima data proposta;
     - evento proposto DOPO quel momento (a breve):
       · prima data = il giorno stesso in cui è stato proposto -> fino a
         mezzanotte di quel giorno;
       · altrimenti -> fino a 2 ore prima della prima data (dell'orario
         dell'evento se c'è, altrimenti della mezzanotte: le 22 del giorno
         prima);
     - in ogni caso mai meno di 2 ore dopo che è stato proposto.
     "Proposto" = creazione, oppure l'ultima volta che sono cambiate le date
     (events.vote_opened_at, lo aggiorna il database da solo): aggiungere una
     data a un evento vecchio non deve chiudere il voto all'istante.
     Identica lato server in send-event-reminders (fuso Europe/Rome). */
  function localISO(d) {
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function computeVoteDeadline(event) {
    var opts = (event.dateOptions || []).map(function (o) { return o.dateISO; }).sort();
    if (opts.length < 2) return null;
    var first = opts[0];
    var tCreated = event.createdAt ? new Date(event.createdAt).getTime() : NaN;
    var tOpened = event.voteOpenedAt ? new Date(event.voteOpenedAt).getTime() : NaN;
    var refMs = isNaN(tOpened) ? tCreated : (isNaN(tCreated) ? tOpened : Math.max(tCreated, tOpened));
    var refStr = isNaN(refMs) ? null : new Date(refMs).toISOString();
    var normal = new Date(first + 'T09:00:00'); normal.setDate(normal.getDate() - 2);
    if (!refStr) return normal;
    var ref = new Date(refStr);
    if (isNaN(ref.getTime()) || ref.getTime() < normal.getTime()) return normal;
    var deadline;
    if (localISO(ref) >= first) {
      deadline = new Date(localISO(ref) + 'T00:00:00'); deadline.setDate(deadline.getDate() + 1); // mezzanotte
    } else {
      var t = event.eventTime ? String(event.eventTime).slice(0, 5) : '00:00';
      deadline = new Date(first + 'T' + t + ':00');
      deadline = new Date(deadline.getTime() - 2 * 60 * 60 * 1000);
    }
    var minimum = ref.getTime() + 2 * 60 * 60 * 1000;
    if (deadline.getTime() < minimum) deadline = new Date(minimum);
    return deadline;
  }

  // "fino a stasera a mezzanotte" / "fino a domani alle 19:00" / "fino a gio 8 alle 9:00"
  function voteDeadlineLabel(d) {
    if (!d) return '';
    var hm = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    var day = new Date(d.getTime());
    var isMidnight = hm === '00:00';
    if (isMidnight) day.setDate(day.getDate() - 1); // mezzanotte = fine del giorno prima
    var today = localISO(new Date());
    var tm = new Date(); tm.setDate(tm.getDate() + 1);
    var dayISO = localISO(day);
    var tt = window.t || function (x) { return x; };
    var dayTxt = dayISO === today ? (isMidnight ? tt('stasera') : tt('oggi')) : dayISO === localISO(tm) ? tt('domani') : day.toLocaleDateString(window.SeevaI18n ? SeevaI18n.locale() : 'it-IT', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');
    return dayTxt + (isMidnight ? tt(' a mezzanotte') : tt(' alle {hm}', { hm: hm }));
  }

  function computeEventStatus(event) {
    var participants = event.participants || [];
    var neverAvailable = participants.filter(function (p) {
      return (p.availableDateOptionIds || []).length === 0;
    });
    var activeParticipants = participants.filter(function (p) {
      return (p.availableDateOptionIds || []).length > 0;
    });

    var count = activeParticipants.length;

    // Quante persone risultano invitate in tutto: il numero di invitati
    // copiati sull'evento alla creazione. Serve per capire quando TUTTI
    // hanno risposto (vedi sotto) e per il conteggio "N di M hanno
    // risposto" nelle card; se l'evento non ha invitati (creato prima che
    // diventasse obbligatorio), questo resta null e l'evento non si
    // annulla/conferma mai da solo — resta solo la conferma/annullamento
    // manuale dell'organizzatore.
    var totalInvited = (event.invitees && event.invitees.length) ? event.invitees.length : null;

    // IMPORTANTE: l'organizzatore NON è mai tra gli invitati (event.invitees
    // lo esclude sempre, vedi createEvent) ma viene comunque inserito subito
    // tra i participants, disponibile su tutte le date — quindi va escluso
    // anche qui, altrimenti la sua sola presenza fa risultare "hanno risposto
    // tutti" appena l'evento nasce, ancora prima che un vero invitato abbia
    // risposto (bug segnalato da Fil, 2026-07-10: eventi con pochi invitati
    // finivano "annullati" subito dopo la creazione).
    var organizerLower = (event.createdBy || '').trim().toLowerCase();
    var totalResponded = participants.filter(function (p) {
      return (p.name || '').trim().toLowerCase() !== organizerLower;
    }).length;

    // Serve a capire se, oltre a te che organizzi (sempre "disponibile" su
    // tutte le date fin dalla creazione), c'è ALMENO un vero invitato che ha
    // detto di esserci: senza la quota a fare da rete di sicurezza, un
    // evento a data singola dove tutti rispondono "no" si confermerebbe lo
    // stesso con te come unico partecipante, se non lo escludessimo qui
    // (deciso con Fil, 2026-07-19: in quel caso l'evento si deve annullare,
    // non confermare).
    // Date ancora possibili (Fil, 2026-10-05): su un evento a più date non
    // ancora deciso, un giorno già passato non può più vincere il voto
    // (es. voto aperto fino a mezzanotte su un evento che proponeva anche
    // "oggi"). Se sono passate tutte, si tengono tutte: ci pensa la regola
    // "tutte le date scadute" più sotto.
    var todayISOForVote = localISO(new Date());
    var candidateOptions = event.dateOptions || [];
    if (!event.confirmedDateOptionId && candidateOptions.length > 1) {
      var stillOpen = candidateOptions.filter(function (o) { return o.dateISO >= todayISOForVote; });
      if (stillOpen.length) candidateOptions = stillOpen;
    }
    var candidateIds = candidateOptions.map(function (o) { return o.id; });

    var activeNonOrganizerCount = activeParticipants.filter(function (p) {
      if ((p.name || '').trim().toLowerCase() === organizerLower) return false;
      return (p.availableDateOptionIds || []).some(function (id) { return candidateIds.indexOf(id) !== -1; });
    }).length;

    // conta quante persone sono disponibili per ciascuna data proposta
    var bestOption = null;
    var bestCount = -1;
    candidateOptions.forEach(function (option) {
      var votes = participants.filter(function (p) {
        return (p.availableDateOptionIds || []).indexOf(option.id) !== -1;
      }).length;
      if (votes > bestCount) {
        bestCount = votes;
        bestOption = option;
      }
    });

    // Tutte le date che sono in pareggio col massimo dei voti (solo se ha
    // senso: più di una data proposta, e almeno una risposta). Serve sia per
    // capire se c'è un vero pareggio da segnalare all'organizzatore, sia per
    // proporgli solo QUELLE quando deve scegliere (Fil, 2026-07-10).
    var tiedOptions = (bestCount > 0 && candidateOptions.length > 1)
      ? candidateOptions.filter(function (option) {
          var votes = participants.filter(function (p) {
            return (p.availableDateOptionIds || []).indexOf(option.id) !== -1;
          }).length;
          return votes === bestCount;
        })
      : [];

    // L'organizzatore può confermare una data o annullare l'evento a mano in
    // qualunque momento (bottoni in evento.html): entrambi vincono su tutto
    // il resto in computeEventStatus, qualunque sia lo stato calcolato
    // (Fil, 2026-07-10 per la conferma, 2026-07-19 per l'annullamento).
    // confirmEventDate/cancelEventManually si puliscono sempre a vicenda lato
    // dati, quindi qui non dovrebbero mai essere vere insieme — ma se
    // capitasse, la conferma vince (è la scelta più "attiva" delle due).
    var confirmedOption = event.confirmedDateOptionId
      ? (event.dateOptions || []).filter(function (o) { return o.id === event.confirmedDateOptionId; })[0]
      : null;

    // Scadenza del voto per gli eventi a più date (Fil, 2026-10-03): non si
    // aspetta più che rispondano tutti. Il voto chiude alle 9 di 2 giorni
    // prima della prima data proposta; se l'evento è stato creato dopo quel
    // momento, alle 9 del giorno della prima data. Alla scadenza vince la
    // data in testa; pareggio o nessun "sì" -> decide l'organizzatore
    // (status 'tie'), mai annullato da solo. Stessa regola lato server in
    // send-event-reminders, che salva la conferma e avvisa tutti.
    var isMultiDate = (event.dateOptions || []).length > 1;
    var voteDeadline = (isMultiDate && !confirmedOption) ? computeVoteDeadline(event) : null;
    var voteDeadlineISO = voteDeadline ? localISO(voteDeadline) : null;
    var votePastDeadline = !!voteDeadline && Date.now() >= voteDeadline.getTime();
    var noVotes = false;

    // Data unica (Filippo, 2026-11-13): l'evento non ha un "confermato/non
    // confermato", esiste e basta (a meno che l'organizzatore lo annulli).
    // Internamente resta status 'done' con l'unica data come riferimento, così
    // agenda, passato, spese e "c'era/non c'era" funzionano senza
    // confirmed_date_option_id. Prima del 4 ottobre 2026 restano le vecchie
    // regole (a meno che sia già confermato sul DB).
    var allOpts = event.dateOptions || [];
    // Se hanno risposto tutti gli invitati e nessuno (a parte chi organizza) ci
    // sarà, l'evento si annulla da solo come sempre (ripristinato 2026-11-13):
    // vale solo per le date uniche senza confirmed_date_option_id.
    var allSaidNo = !confirmedOption && allOpts.length === 1 &&
      totalInvited !== null && totalResponded >= totalInvited && activeNonOrganizerCount === 0;
    var noConfirmation = allOpts.length === 1 && !event.manuallyCancelled && !allSaidNo &&
      (!!confirmedOption || allOpts[0].dateISO >= '2026-10-04');

    // NIENTE conferma automatica "a maggioranza" (Filippo, 2026-12-06: tolta;
    // c'era dal 2026-11-13). Con più date l'evento si conferma solo quando
    // hanno risposto tutti, o scade il voto, o conferma l'organizzatore:
    // finché nessuna delle tre è vera resta "in attesa" con la data "in
    // testa ai voti" (non definitiva). Identico a send-event-reminders.

    var status = 'waiting';
    var cancelledManually = false;
    if (confirmedOption) {
      status = 'done';
      bestOption = confirmedOption;
    } else if (noConfirmation) {
      status = 'done';
      bestOption = allOpts[0];
    } else if (event.manuallyCancelled) {
      status = 'cancelled';
      cancelledManually = true;
    } else if (totalInvited !== null && totalResponded >= totalInvited) {
      // Hanno risposto tutti quelli della lista (disponibili o "non ci sono
      // mai"): a questo punto l'evento si risolve da solo, non ha più senso
      // restare in attesa di qualcun altro.
      if (activeNonOrganizerCount === 0 && isMultiDate) {
        // Più date e nessun invitato disponibile per nessuna (Fil,
        // 2026-10-03): non si annulla da solo, sceglie l'organizzatore.
        status = 'tie';
        noVotes = true;
      } else if (activeNonOrganizerCount === 0) {
        // Nessun vero invitato disponibile per nessuna data (solo tu, se
        // proprio nessuno ha risposto "sì" a niente): si annulla.
        status = 'cancelled';
      } else if (tiedOptions.length > 1) {
        // Più date appaiate al primo posto: si resta in sospeso finché
        // l'organizzatore non ne sceglie una a mano (invece di far vincere
        // in automatico e silenziosamente la prima inserita).
        status = 'tie';
      } else {
        status = 'done';
      }
    } else if (votePastDeadline) {
      // Voto chiuso senza che abbiano risposto tutti (Fil, 2026-10-03).
      if (activeNonOrganizerCount === 0) {
        status = 'tie';
        noVotes = true;
      } else if (tiedOptions.length > 1) {
        status = 'tie';
      } else {
        status = 'done';
      }
    } else if (totalInvited !== null && totalInvited - totalResponded <= 1) {
      // Manca la risposta di una sola persona: l'evento è quasi risolto.
      status = 'almost';
    }

    // Mai deciso (waiting/almost/tie) ma con TUTTE le date proposte ormai
    // passate (Fil, 2026-08-24): nessuno può più votarle né l'organizzatore
    // confermarle, non ha senso restare "da confermare" all'infinito — si
    // annulla da solo, stesso trattamento silenzioso (cancelledManually
    // resta false) del ramo "nessuno disponibile" qui sopra. "Passata" come
    // per la conversione done->passato qui sotto: tutto il giorno incluso,
    // non l'ora esatta.
    if ((status === 'waiting' || status === 'almost' || status === 'tie') && (event.dateOptions || []).length) {
      var allDatesExpired = event.dateOptions.every(function (o) {
        return new Date(o.dateISO + 'T23:59:59').getTime() < Date.now();
      });
      if (allDatesExpired && !isMultiDate && activeNonOrganizerCount > 0 && event.dateOptions[0].dateISO >= '2026-10-04') {
        // Eventi a data singola non confermati (creati prima delle regole
        // nuove, Fil 2026-10-03): se almeno un invitato aveva detto "ci
        // sono", l'evento si è fatto -> passato, non annullato. Solo per
        // date dal 4 ottobre 2026 in poi: quelli prima restano com'erano.
        status = 'done';
      } else if (allDatesExpired) {
        status = 'cancelled';
      }
    }

    // Un evento CONFERMATO diventa "passato" (Fil: "12 ore dopo la data
    // dell'evento") una volta finita anche la mattina del giorno successivo:
    // le date sono salvate senza orario, quindi si dà tutto il giorno
    // dell'evento per svolgersi, poi ancora fino a mezzogiorno del giorno dopo
    // (mezzanotte + 36 ore) prima di considerarlo davvero concluso. Da quel
    // momento sparisce da Home/Eventi e resta visibile solo come archivio nel
    // Profilo (vedi profilo.html).
    if (status === 'done' && bestOption) {
      var eventMidnight = new Date(bestOption.dateISO + 'T00:00:00').getTime();
      var passatoCutoff = eventMidnight + 36 * 60 * 60 * 1000;
      if (Date.now() >= passatoCutoff) {
        status = 'passato';
      }
    }

    var dateLabel;
    if ((status === 'done' || status === 'passato') && bestOption) {
      dateLabel = shortDateLabel(bestOption.dateISO);
    } else if (status === 'cancelled') {
      dateLabel = 'Evento annullato';
    } else if (status === 'tie') {
      dateLabel = noVotes ? 'In attesa che l\'organizzatore scelga' : 'Pareggio: in attesa che l\'organizzatore scelga';
    } else if ((event.dateOptions || []).length === 1) {
      dateLabel = shortDateLabel(event.dateOptions[0].dateISO);
    } else if ((event.dateOptions || []).length > 1) {
      dateLabel = 'Data da confermare';
    } else {
      dateLabel = 'Nessuna data proposta';
    }

    return {
      status: status,
      noConfirmation: noConfirmation,
      cancelledManually: cancelledManually,
      voteDeadlineISO: voteDeadlineISO,
      voteDeadline: voteDeadline,
      voteDeadlineLabel: voteDeadlineLabel(voteDeadline),
      noVotes: noVotes,
      count: count,
      // Quanti hanno risposto (disponibili o "non ci sono mai") su quanti
      // invitati in tutto: usato nelle card per "N di M hanno risposto"
      // (Fil, 2026-07-19 — prima era "N di M partecipanti" contro la
      // quota). Se l'evento non ha una lista invitati (dati vecchi), non
      // c'è un totale sensato: si ripiega sul numero di chi ha comunque
      // risposto, così la frazione resta sempre "piena" invece di rompersi.
      totalResponded: totalResponded,
      totalInvited: totalInvited !== null ? totalInvited : totalResponded,
      percent: totalInvited ? Math.max(0, Math.min(100, Math.round((totalResponded / totalInvited) * 100))) : (totalResponded ? 100 : 0),
      bestOption: bestOption,
      tiedOptions: tiedOptions,
      dateLabel: dateLabel,
      neverAvailableNames: neverAvailable.map(function (p) { return p.name; })
    };
  }

  /* ---------- Spese (stile Tricount), dentro l'evento — Fil, 2026-07-13 ----------
     Solo chi ha un account può aggiungere/modificare (le RPC lato server
     rivalidano tutto comunque, anche se qualcuno bypassa questa
     interfaccia). Chi entra in una spesa deve essere tra i "partecipanti
     confermati": chi aveva votato disponibile proprio per la data poi
     fissata — non avrebbe senso dividere una spesa con chi non parteciperà
     davvero. */

  function getConfirmedParticipantNames(event) {
    if (!event) return [];
    // Data unica: l'unica data fa da riferimento anche senza confirmed_date_option_id.
    var confirmedId = event.confirmedDateOptionId ||
      ((event.dateOptions || []).length === 1 ? event.dateOptions[0].id : null);
    if (!confirmedId) {
      // Data unica o voto chiuso (nessun id sul DB): si ricava dallo stato calcolato.
      var infoC = computeEventStatus(event);
      if ((infoC.status === 'done' || infoC.status === 'passato') && infoC.bestOption) confirmedId = infoC.bestOption.id;
    }
    if (!confirmedId) return [];
    return (event.participants || [])
      .filter(function (p) { return (p.availableDateOptionIds || []).indexOf(confirmedId) !== -1; })
      .map(function (p) { return p.name; });
  }

  /* "Non ci sono" su un evento confermato (Fil, 2026-10-04): per chi ha
     risposto di no l'evento NON deve stare tra i suoi "Confermati" (Home,
     Eventi, promemoria del prossimo evento). Vale anche per chi aveva votato
     solo date diverse da quella poi fissata. "Forse" non conta come no.
     L'organizzatore non risulta mai assente. Restano visibili sotto "Tutti". */
  function amINotGoing(event) {
    if (!event) return false;
    var info = computeEventStatus(event);
    if (info.status !== 'done' || !info.bestOption) return false;
    var acc = getAccount();
    var myId = acc && acc.id;
    var myName = (getGuestName() || '').trim().toLowerCase();
    if (event.createdByAccountId && myId && event.createdByAccountId === myId) return false;
    if (myName && (event.createdBy || '').trim().toLowerCase() === myName) return false;
    var me = (event.participants || []).filter(function (p) {
      return (myId && p.accountId === myId) || (myName && (p.name || '').trim().toLowerCase() === myName);
    })[0];
    if (!me || me.maybe) return false;
    return (me.availableDateOptionIds || []).indexOf(info.bestOption.id) === -1;
  }

  /* ---------- Nuova Home: i tuoi eventi visti da TE (Fil, 2026-10-04) ----------
     Prima Home/liste mostravano solo lo stato dell'EVENTO ("Confermato",
     "In attesa"), mai la tua risposta: con gli eventi a data fissa
     confermati da subito, chi non aveva ancora risposto vedeva
     "Confermato". Qui ogni evento finisce in UNO solo di questi gruppi:
     - toAnswer: tocca a te (rispondere, votare, o scegliere la data se
       organizzi e c'è pareggio / nessun voto);
     - agenda: data decisa e ci sei / forse / organizzi tu;
     - undecided: data ancora da decidere (hai votato, o organizzi tu);
     - notGoing: annullati + hai detto "non ci sono" + è stata scelta una
       data che non avevi votato (Fil: "negli annullati, con notifica").
     Ogni voce: { event, info, kind, dateISO, myKey, reason }.
     Unica fonte per riquadri, liste e "Il prossimo": i numeri coincidono
     sempre con quello che si vede aprendo. */
  function localTodayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  function classifyMyEvents(events) {
    var acc = getAccount();
    var myId = acc && acc.id;
    var myName = (getGuestName() || '').trim().toLowerCase();
    var today = localTodayISO();
    var out = { toAnswer: [], agenda: [], undecided: [], notGoing: [], next: null };

    (events || []).forEach(function (ev) {
      if (!ev) return;
      var info = computeEventStatus(ev);
      if (info.status === 'passato') return;
      var opts = (ev.dateOptions || []).slice().sort(function (a, b) { return a.dateISO < b.dateISO ? -1 : 1; });
      var isOrg = !!((myId && ev.createdByAccountId === myId) || (myName && (ev.createdBy || '').trim().toLowerCase() === myName));
      var me = (ev.participants || []).filter(function (p) {
        return (myId && p.accountId === myId) || (myName && (p.name || '').trim().toLowerCase() === myName);
      })[0] || null;
      var myDates = me ? (me.availableDateOptionIds || []) : [];
      var item = { event: ev, info: info, kind: null, dateISO: null, myKey: null, reason: null, myDateIds: myDates.slice(), isOrg: isOrg };

      if (info.status === 'cancelled') {
        item.reason = 'cancelled';
        item.dateISO = info.bestOption ? info.bestOption.dateISO : (opts[0] ? opts[0].dateISO : null);
        out.notGoing.push(item);
        return;
      }

      // Data decisa: confermata, oppure unica data proposta (eventi a data
      // fissa creati prima delle regole nuove).
      var decided = (info.status === 'done' && info.bestOption) ? info.bestOption
        : (opts.length === 1 ? opts[0] : null);

      if (decided) {
        item.dateISO = decided.dateISO;
        if (decided.dateISO < today) return; // giorno già passato: niente da fare
        if (isOrg) { item.myKey = 'organizer'; out.agenda.push(item); return; }
        if (!me) {
          var multiLoc = (ev.locationOptions || []).length > 1 && !ev.confirmedLocationOptionId;
          item.kind = multiLoc ? 'open' : 'fixed';
          item.optionId = decided.id;
          out.toAnswer.push(item);
          return;
        }
        if (myDates.indexOf(decided.id) !== -1) { item.myKey = 'yes'; out.agenda.push(item); return; }
        if (me.maybe) { item.myKey = 'maybe'; out.agenda.push(item); return; }
        item.reason = myDates.length ? 'dateNotMine' : 'saidNo';
        out.notGoing.push(item);
        return;
      }

      // Data ancora da decidere (più date proposte).
      var future = opts.filter(function (o) { return o.dateISO >= today; });
      item.dateISO = future.length ? future[0].dateISO : (opts[0] ? opts[0].dateISO : null);
      if (isOrg) {
        if (info.status === 'tie') { item.kind = 'pickDate'; out.toAnswer.push(item); return; }
        item.myKey = 'organizer';
        out.undecided.push(item);
        return;
      }
      if (!me) {
        if (info.status === 'tie') { item.myKey = 'waiting'; out.undecided.push(item); return; }
        item.kind = 'vote';
        out.toAnswer.push(item);
        return;
      }
      if (myDates.length) { item.myKey = 'voted'; out.undecided.push(item); return; }
      item.reason = 'saidNo';
      out.notGoing.push(item);
    });

    function byDate(a, b) { return (a.dateISO || '9999') < (b.dateISO || '9999') ? -1 : ((a.dateISO || '9999') > (b.dateISO || '9999') ? 1 : 0); }
    // Da rispondere: prima chi scade prima (chiusura voto o data evento).
    out.toAnswer.forEach(function (it) {
      it.dueISO = (it.kind === 'vote' && it.info.voteDeadlineISO) ? it.info.voteDeadlineISO : it.dateISO;
    });
    out.toAnswer.sort(function (a, b) { return (a.dueISO || '9999') < (b.dueISO || '9999') ? -1 : 1; });
    out.agenda.sort(byDate);
    out.undecided.sort(byDate);
    out.notGoing.sort(function (a, b) { return -byDate(a, b); });
    out.next = out.agenda[0] || null;
    return out;
  }

  // Etichette brevi per la data, usate dalle card nuove.
  function dayParts(iso) {
    var d = new Date(iso + 'T00:00:00');
    var dow = d.toLocaleDateString(window.SeevaI18n ? SeevaI18n.locale() : 'it-IT', { weekday: 'short' }).replace('.', '');
    var mon = d.toLocaleDateString(window.SeevaI18n ? SeevaI18n.locale() : 'it-IT', { month: 'short' }).replace('.', '');
    return { dow: dow.charAt(0).toUpperCase() + dow.slice(1), day: d.getDate(), mon: mon, year: d.getFullYear() };
  }

  function relativeDayWord(iso) {
    var t = localTodayISO();
    if (iso === t) return T('Oggi');
    var tm = new Date(t + 'T00:00:00'); tm.setDate(tm.getDate() + 1);
    var tmISO = tm.getFullYear() + '-' + ('0' + (tm.getMonth() + 1)).slice(-2) + '-' + ('0' + tm.getDate()).slice(-2);
    if (iso === tmISO) return T('Domani');
    return null;
  }

  var MY_PILLS = {
    yes: ['Ci sono', 'pill-yes'],
    maybe: ['Forse', 'pill-maybe'],
    organizer: ['Organizzi tu', 'pill-org'],
    voted: ['Hai votato', 'pill-voted'],
    waiting: ['Sceglie l’organizzatore', 'pill-voted'],
    cancelled: ['Annullato', 'pill-no'],
    saidNo: ['Non ci sono', 'pill-no'],
    dateNotMine: ['Non c’eri', 'pill-no']
  };

  /* Card della nuova Home / liste: a sinistra la data, al centro nome e
     stato dell'evento in parole semplici, a destra la TUA risposta.
     opts.actions = true -> sotto la card i pulsanti rapidi (Da rispondere). */
  function renderMyEventCardHTML(item, opts) {
    opts = opts || {};
    var ev = item.event, info = item.info;
    var t = formatTimeLabel(ev.eventTime);
    var loc = '';
    if ((ev.locationOptions || []).length > 1 && !ev.confirmedLocationOptionId) {
      loc = T('{n} posti proposti', { n: ev.locationOptions.length });
    } else {
      try { loc = resolveEventLocation(ev).address || ''; } catch (err) { /* ignora */ }
    }
    var dateHTML = '';
    // Data non ancora decisa: "dal 10 ott" (la prima proposta), mai il
    // giorno della settimana, che sembrerebbe la data definitiva.
    var notDecidedYet = info.status !== 'done' && (ev.dateOptions || []).length > 1 && item.reason !== 'cancelled';
    if (item.dateISO) {
      var dp = dayParts(item.dateISO);
      var rel = notDecidedYet ? null : relativeDayWord(item.dateISO);
      dateHTML = '<div class="my-card-date' + (rel ? ' is-soon' : '') + '"><span class="my-card-dow">' + escapeHTML(notDecidedYet ? T('dal') : (rel || dp.dow)) + '</span><span class="my-card-day">' + dp.day + '</span><span class="my-card-mon">' + escapeHTML(dp.mon) + (dp.year !== new Date().getFullYear() ? ' ' + String(dp.year).slice(2) : '') + '</span></div>';
    }
    var undecided = (info.status !== 'done' && (ev.dateOptions || []).length > 1);
    var statusLine;
    if (item.reason === 'cancelled') {
      statusLine = info.cancelledManually ? 'Annullato dall’organizzatore' : 'Annullato';
    } else if (item.reason === 'dateNotMine') {
      statusLine = 'È stata scelta una data in cui non c’eri';
    } else if (item.kind === 'pickDate') {
      statusLine = info.noVotes ? 'Nessuno ha votato: scegli tu la data' : 'Pareggio: scegli tu la data';
    } else if (undecided) {
      var n = (ev.dateOptions || []).length;
      statusLine = (n === 1 ? T('Da decidere · 1 data') : T('Da decidere · {n} date', { n: n })) + (info.voteDeadlineLabel && info.status !== 'tie' ? T(' · si vota fino a {when}', { when: info.voteDeadlineLabel }) : '');
    } else {
      statusLine = (info.noConfirmation ? goingCountLabel(info) : T('Confermato')) + (t ? T(' · ore {t}', { t: t }) : '') + (loc ? ' · ' + loc : '');
    }
    if (ev.createdBy && item.myKey !== 'organizer' && (item.kind || item.reason)) statusLine += T(' · da {who}', { who: ev.createdBy });

    var pill = '';
    if (item.kind === 'pickDate') pill = '<span class="my-pill pill-todo">Scegli</span>';
    else if (item.kind) pill = '<span class="my-pill pill-todo">Rispondi</span>';
    else {
      var key = item.reason || item.myKey;
      var pl = MY_PILLS[key];
      if (pl) pill = '<span class="my-pill ' + pl[1] + '">' + pl[0] + '</span>';
    }

    var href = 'evento.html?id=' + encodeURIComponent(ev.id);
    var cls = 'my-card' + (undecided && item.reason !== 'cancelled' ? ' is-undecided' : '') + (item.reason ? ' is-muted' : '');
    var top = '<a class="my-card-main" href="' + href + '">'
      + dateHTML
      + '<div class="my-card-text"><div class="my-card-title" data-no-i18n>' + escapeHTML(ev.name) + '</div><div class="my-card-sub">' + escapeHTML(statusLine) + '</div></div>'
      + pill
      + '</a>';
    var actions = '';
    if (opts.actions) {
      if (item.kind === 'fixed') {
        actions = '<div class="my-card-actions" data-event-id="' + escapeHTML(ev.id) + '" data-option-id="' + escapeHTML(item.optionId) + '" data-date-iso="' + escapeHTML(item.dateISO || '') + '">'
          + '<button type="button" class="my-act is-yes" data-quick="yes">Ci sono</button>'
          + '<button type="button" class="my-act" data-quick="maybe">Forse</button>'
          + '<button type="button" class="my-act" data-quick="no">Non ci sono</button>'
          + '</div>';
      } else {
        var label = item.kind === 'vote' ? 'Vota le tue date' : item.kind === 'pickDate' ? 'Scegli la data' : 'Rispondi';
        actions = '<div class="my-card-actions"><a class="my-act is-dark" href="' + href + '">' + label + '</a></div>';
      }
    }
    return '<div class="' + cls + '" data-card-event="' + escapeHTML(ev.id) + '">' + top + actions + '</div>';
  }

  /* ---------- Date già impegnate (Fil, 2026-10-04, segnalazione #15) ----------
     "Se hai già una data impegnata da un evento e ne arriva/crei uno nuovo,
     quella data viene bloccata con scritto l'evento, con possibilità di
     sblocco." Regole decise con Fil:
     - contano TUTTI i tuoi eventi su quel giorno (organizzati, ci sono,
       forse, non ancora risposto) TRANNE quelli dove hai detto "non ci sono";
     - evento confermato o a data fissa -> data "bloccata" (hard);
       evento a più date non ancora deciso -> solo le date che hai votato,
       e solo come avviso (soft), visto che non è ancora sicuro;
     - se entrambi hanno un orario e sono lontani (4 ore o più, es. pranzo
       e cena) -> solo un piccolo avviso, niente blocco.
     Restituisce { 'YYYY-MM-DD': [ { eventId, name, time, firm } ] }. */
  async function getMyBusyDates(excludeEventId) {
    if (!hasAccount()) return {};
    var events;
    try { events = await getEvents(); } catch (err) { return {}; }
    var acc = getAccount();
    var myId = acc && acc.id;
    var myName = (getGuestName() || '').trim().toLowerCase();
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var map = {};
    function add(iso, ev, firm) {
      if (!iso || new Date(iso + 'T00:00:00') < today) return;
      var loc = null;
      try { loc = resolveEventLocation(ev).address || null; } catch (err) { /* ignora */ }
      (map[iso] = map[iso] || []).push({ eventId: ev.id, name: ev.name, time: formatTimeLabel(ev.eventTime) || null, place: loc, firm: firm });
    }
    (events || []).forEach(function (ev) {
      if (!ev || ev.id === excludeEventId) return;
      var info = computeEventStatus(ev);
      if (info.status === 'cancelled' || info.status === 'passato') return;
      var isOrg = (myId && ev.createdByAccountId === myId) || (myName && (ev.createdBy || '').trim().toLowerCase() === myName);
      var me = (ev.participants || []).filter(function (p) {
        return (myId && p.accountId === myId) || (myName && (p.name || '').trim().toLowerCase() === myName);
      })[0];
      var saidNo = !isOrg && me && !me.maybe && (me.availableDateOptionIds || []).length === 0;
      var opts = ev.dateOptions || [];
      if (info.status === 'done' && info.bestOption) {
        if (amINotGoing(ev)) return;
        add(info.bestOption.dateISO, ev, true);
      } else if (opts.length === 1) {
        if (saidNo) return;
        add(opts[0].dateISO, ev, true);
      } else if (me) {
        // più date, non ancora deciso: solo i giorni che hai votato, come avviso
        opts.forEach(function (o) {
          if ((me.availableDateOptionIds || []).indexOf(o.id) !== -1) add(o.dateISO, ev, false);
        });
      }
    });
    return map;
  }

  /* Divide gli impegni di un giorno in "blocca" (hard) e "solo avviso"
     (soft), tenendo conto dell'orario del nuovo evento (myTime "HH:MM"). */
  function classifyBusy(entries, myTime) {
    var hard = [], soft = [];
    function mins(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? (+m[1]) * 60 + (+m[2]) : null; }
    var mine = mins(myTime);
    (entries || []).forEach(function (e) {
      var theirs = mins(e.time);
      var farApart = mine !== null && theirs !== null && Math.abs(mine - theirs) >= 240;
      if (e.firm && !farApart) hard.push(e); else soft.push(e);
    });
    return { hard: hard, soft: soft };
  }

  function busyLabel(e) {
    return '"' + e.name + '"' + (e.time ? ' alle ' + e.time : '') + (e.place ? ' a ' + e.place : '') + (e.firm ? '' : ' (non ancora confermato)');
  }

  /* Rifacimento spese (Fil, 2026-11-01): input.splitAll = "diviso tra
     tutti", il server tiene la divisione allineata al gruppo da solo
     (chi ha detto sì prima della conferma, i confermati dopo: vedi
     expense_group / resync_split_all_shares sul DB). Senza splitAll vale
     input.includedNames, fissi. L'emoji, se non data, si sceglie dalla
     parola (autoExpenseEmoji). Dopo l'aggiunta parte la push a chi è
     incluso (notify-event-expense). */
  // Il database accetta SOLO queste emoji per le spese (vincolo event_expenses_emoji_check) oppure niente: con le altre (🥩 ecc.) il salvataggio falliva con "problema imprevisto". La lista mostra comunque l'emoji dal nome.
  var DB_EXPENSE_EMOJI = ['\uD83C\uDF55', '\uD83C\uDF78', '\uD83D\uDE96', '\uD83C\uDFE0', '\uD83C\uDF89', '\uD83D\uDED2'];
  function dbExpenseEmoji(e) { return e && DB_EXPENSE_EMOJI.indexOf(e) !== -1 ? e : null; }
  async function addEventExpense(eventId, input) {
    var desc = (input.description || '').trim();
    var res = await supabase.rpc('add_event_expense', {
      p_event_id: eventId,
      p_description: desc,
      p_amount: input.amount,
      p_paid_by_name: input.paidByName,
      p_included_names: input.splitAll ? null : (input.includedNames || []),
      p_emoji: dbExpenseEmoji(input.emoji || autoExpenseEmoji(desc)),
      p_split_all: !!input.splitAll
    });
    if (res.error) throwSupabaseError(res.error);
    var newId = res.data && res.data.id;
    if (newId) notifyEventExpense(newId);
    return res.data;
  }

  async function updateEventExpense(expenseId, input) {
    var desc = (input.description || '').trim();
    var res = await supabase.rpc('update_event_expense', {
      p_expense_id: expenseId,
      p_description: desc,
      p_amount: input.amount,
      p_paid_by_name: input.paidByName,
      p_included_names: input.splitAll ? null : (input.includedNames || []),
      p_emoji: dbExpenseEmoji(input.emoji || autoExpenseEmoji(desc)),
      p_split_all: !!input.splitAll
    });
    if (res.error) throwSupabaseError(res.error);
  }

  // Push "nuova spesa" a chi è incluso (tranne chi l'ha aggiunta). Mai
  // bloccante: se non parte, la spesa resta comunque salvata.
  function notifyEventExpense(expenseId) {
    try {
      supabase.functions.invoke('notify-event-expense', { body: { expenseId: expenseId } }).catch(function () { /* ignora */ });
    } catch (err) { /* ignora */ }
  }

  // Costo di una voce di "chi porta cosa" (Fil, 2026-11-01): diventa una
  // spesa divisa tra tutti pagata da chi la porta. 0/vuoto = la toglie.
  async function setEventItemCost(itemId, amount) {
    var res = await supabase.rpc('set_event_item_cost', { p_item_id: itemId, p_amount: amount || null });
    if (res.error) throwSupabaseError(res.error);
    var out = res.data || {};
    if (out.isNew && out.expenseId) notifyEventExpense(out.expenseId);
    return out;
  }

  /* Emoji scelta dalla parola (Fil, 2026-11-01: "automatica dalla
     parola"). Solo emoji ammesse dal DB (expense_emoji_ok). */
  var EXPENSE_EMOJI_RULES = [
    [/pizz/, '🍕'], [/carn|grigliat|bbq|barbecue|salsicc|costin|arrost|bistecc/, '🥩'],
    [/pasta|spaghett|risott|lasagn|sugo/, '🍝'], [/tort|dolc|gelat|pastic|cake|dessert|biscott/, '🍰'],
    [/birr|beer/, '🍺'], [/vin[oi]\b|vino|prosecc|spumant|champagne|wine/, '🍷'],
    [/cocktail|aperitiv|spritz|drink|alcol|liquor|amaro|gin\b|vodka|rum\b/, '🍸'],
    [/ghiacci|\bice\b/, '🧊'], [/caff|coffee|colazion|cornett|brioche/, '☕'], [/pane|focacc|grissin|bread/, '🥖'],
    [/benzin|gasolio|carburant|diesel|fuel|pieno\b/, '⛽'], [/taxi|uber|ncc/, '🚖'],
    [/autostrad|pedagg|parchegg|noleggio auto|macchin|\bauto\b|car\b/, '🚗'],
    [/treno|train|trenitalia|italo/, '🚆'], [/volo|aere|flight|ryanair|easyjet/, '✈️'],
    [/hotel|albergo|b&b|bnb|ostello/, '🏨'], [/affitt|casa|airbnb|appartament|villa|rent/, '🏠'],
    [/bigliett|ingress|ticket|concert|cinema|teatro|museo|parco/, '🎟️'],
    [/regal|gift/, '🎁'], [/festa|party|addobb|palloncin|decoraz|candelin/, '🎉'],
    [/spesa|supermerc|esselunga|coop|conad|carrefour|lidl|market|bevand|acqua|snack|patatin/, '🛒'],
    [/cena|pranzo|ristorant|trattoria|osteria|pizzeria|sushi|cibo|mangiar|food|dinner|lunch/, '🍕']
  ];
  function autoExpenseEmoji(text) {
    var tx = String(text || '').toLowerCase();
    if (!tx) return null;
    for (var i = 0; i < EXPENSE_EMOJI_RULES.length; i++) {
      if (EXPENSE_EMOJI_RULES[i][0].test(tx)) return EXPENSE_EMOJI_RULES[i][1];
    }
    return null;
  }

  /* Gruppo con cui si divide "tra tutti" — IDENTICO a expense_group sul DB:
     dopo la conferma chi ha confermato la data, prima chi ha detto sì ad
     almeno una data. */
  function getExpenseGroupNames(event) {
    if (!event) return [];
    if (event.confirmedDateOptionId) return getConfirmedParticipantNames(event);
    var seen = {};
    return (event.participants || []).filter(function (p) {
      var k = (p.name || '').trim().toLowerCase();
      if (!k || seen[k] || !(p.availableDateOptionIds || []).length) return false;
      seen[k] = true;
      return true;
    }).map(function (p) { return p.name; });
  }

  /* Chi può essere scelto in una spesa (pagato da / tra chi): il gruppo,
     più (prima della conferma) chi è invitato o ha risposto. */
  function getExpenseCandidateNames(event) {
    var group = getExpenseGroupNames(event);
    if (event && event.confirmedDateOptionId) return group;
    var seen = {}; var out = [];
    function add(n) { var k = (n || '').trim().toLowerCase(); if (k && !seen[k]) { seen[k] = true; out.push(n.trim()); } }
    group.forEach(add);
    if (event) {
      add(event.createdBy);
      (event.participants || []).forEach(function (p) { add(p.name); });
      (event.invitees || []).forEach(function (i) { add(i.name); });
    }
    return out;
  }

  /* Riassunto per la card "Spese" della pagina evento e per il pannello:
     quanto devi / ricevi tu (myName), totale, la tua parte. */
  function getMyExpenseSummary(event, myName) {
    var expenses = (event && event.expenses) || [];
    var total = expenses.reduce(function (s, ex) { return s + (Number(ex.amount) || 0); }, 0);
    var calc = computeExpenseBalances(event || {});
    var me = (myName || '').trim().toLowerCase();
    var mine = calc.balances.filter(function (b) { return (b.name || '').trim().toLowerCase() === me; })[0] || null;
    var iOwe = calc.settlements.filter(function (s) { return (s.fromName || '').trim().toLowerCase() === me; });
    var owedToMe = calc.settlements.filter(function (s) { return (s.toName || '').trim().toLowerCase() === me; });
    return {
      count: expenses.length,
      total: Math.round(total * 100) / 100,
      myShare: mine ? mine.owed : 0,
      myNet: mine ? mine.net : 0,
      iOwe: iOwe,
      owedToMe: owedToMe,
      calc: calc
    };
  }

  async function deleteEventExpense(expenseId) {
    var res = await supabase.rpc('delete_event_expense', { p_expense_id: expenseId });
    if (res.error) throwSupabaseError(res.error);
  }

  /* ---------- "chi porta cosa" (Fil, 2026-07-21) ----------
     Spenta di default su ogni evento nuovo (events.items_enabled): niente da
     vedere finché l'organizzatore non la attiva lui/lei stesso dal menu ⋮ di
     evento.html — per questo qui non c'è nessuna funzione "create", solo il
     toggle. Le voci vivono in event.items (via get_event_public/getEventById,
     come le spese), tutte le scritture passano da funzioni SECURITY DEFINER
     lato server (mai una insert/update diretta): evita che due persone si
     "rubino" la stessa voce con due tocchi quasi in contemporanea, e il nome
     mostrato è sempre quello vero di chi chiama, mai un valore del client. */
  async function setEventItemsEnabled(eventId, enabled) {
    var res = await supabase.rpc('toggle_event_items', { p_event_id: eventId, p_enabled: !!enabled });
    if (res.error) throwSupabaseError(res.error);
  }

  /* ---------- divisione spese opzionale (Fil, 2026-07-25) ----------
     Stesso pattern di items_enabled qui sopra: l'organizzatore la
     sceglie in crea.html (spenta di default) e può cambiare idea dopo
     dal menu ⋮ di evento.html. */
  async function setEventExpensesEnabled(eventId, enabled) {
    var res = await supabase.rpc('toggle_event_expenses', { p_event_id: eventId, p_enabled: !!enabled });
    if (res.error) throwSupabaseError(res.error);
  }

  async function addEventItem(eventId, text) {
    var res = await supabase.rpc('add_event_item', { p_event_id: eventId, p_text: (text || '').trim() });
    if (res.error) throwSupabaseError(res.error);
    return res.data;
  }

  // true se la voce era libera ed è stata presa da te ora; false se
  // qualcun altro l'aveva già presa un attimo prima (nessun errore: è un
  // esito normale, non un guasto).
  async function claimEventItem(itemId) {
    var res = await supabase.rpc('claim_event_item', { p_item_id: itemId });
    if (res.error) throwSupabaseError(res.error);
    return !!res.data;
  }

  async function releaseEventItem(itemId) {
    var res = await supabase.rpc('release_event_item', { p_item_id: itemId });
    if (res.error) throwSupabaseError(res.error);
  }

  async function deleteEventItem(itemId) {
    var res = await supabase.rpc('delete_event_item', { p_item_id: itemId });
    if (res.error) throwSupabaseError(res.error);
  }

  function formatEuro(amount) {
    var n = Number(amount) || 0;
    return n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  }

  /* Saldo per persona (quanto ha pagato meno quanto doveva pagare, in base
     alle spese a cui è inclusa) + conguagli ottimizzati: chi deve dare a
     chi, minimizzando i trasferimenti (algoritmo goloso: il maggior
     creditore incassa dal maggior debitore, si ripete finché nessuno resta
     sbilanciato). Tutto calcolato qui, non nel database: sono solo numeri
     derivati dalle spese, niente da salvare a parte. */
  function computeExpenseBalances(event) {
    var expenses = event.expenses || [];
    var balances = {}; // chiave: nome in minuscolo -> { name, accountId, paid, owed }

    function ensure(name, accountId) {
      var key = (name || '').trim().toLowerCase();
      if (!balances[key]) balances[key] = { name: name, accountId: accountId || null, paid: 0, owed: 0 };
      if (accountId && !balances[key].accountId) balances[key].accountId = accountId;
      return balances[key];
    }

    expenses.forEach(function (ex) {
      var payer = ensure(ex.paidByName, ex.paidByAccountId);
      payer.paid += Number(ex.amount) || 0;

      var shareNames = ex.shareNames || [];
      if (!shareNames.length) return;
      var share = (Number(ex.amount) || 0) / shareNames.length;
      shareNames.forEach(function (name) {
        ensure(name, null).owed += share;
      });
    });

    var list = Object.keys(balances).map(function (key) {
      var b = balances[key];
      return {
        name: b.name,
        accountId: b.accountId,
        paid: Math.round(b.paid * 100) / 100,
        owed: Math.round(b.owed * 100) / 100,
        net: Math.round((b.paid - b.owed) * 100) / 100
      };
    });

    // Conguagli: liste separate da consumare (creditori net>0, debitori
    // net<0), sempre il più grande contro il più grande finché non restano.
    var creditors = list.filter(function (p) { return p.net > 0.01; }).map(function (p) { return { name: p.name, amount: p.net }; });
    var debtors = list.filter(function (p) { return p.net < -0.01; }).map(function (p) { return { name: p.name, amount: -p.net }; });
    creditors.sort(function (a, b) { return b.amount - a.amount; });
    debtors.sort(function (a, b) { return b.amount - a.amount; });

    var settlements = [];
    var ci = 0, di = 0;
    while (ci < creditors.length && di < debtors.length) {
      var c = creditors[ci], d = debtors[di];
      var amount = Math.min(c.amount, d.amount);
      if (amount > 0.01) {
        settlements.push({ fromName: d.name, toName: c.name, amount: Math.round(amount * 100) / 100 });
      }
      c.amount -= amount;
      d.amount -= amount;
      if (c.amount <= 0.01) ci++;
      if (d.amount <= 0.01) di++;
    }

    return { balances: list, settlements: settlements };
  }

  /* Data unica (Filippo, 2026-11-13): al posto di "Confermato" si mostra solo
     chi ci sarà. info.count = disponibili, organizzatore incluso. */
  function goingCountLabel(info) {
    var n = info.count || 0;
    return n === 0 ? T('Nessuno ancora') : (n === 1 ? T('1 persona') : T('{n} persone', { n: n }));
  }

  var STATUS_LABELS = {
    waiting: 'In attesa',
    almost: 'Quasi pieno',
    done: 'Confermato',
    cancelled: 'Annullato',
    passato: 'Passato',
    tie: 'Pareggio'
  };

  /* Genera l'HTML di una card evento, usato sia in Eventi che in Profilo
     (solo per gli eventi "passato": vedi profilo.html) — non più in Home,
     che dal restyling del 2026-08-24 mostra solo tessere aggregate, non
     più una lista di card.
     opts.swipeToRemove (Fil, 2026-07-20, nato per Home; dal 2026-08-24
     passato a Profilo, l'unica pagina rimasta con una vera lista
     scorrevole di card — vedi bug segnalato dall'app): avvolge la card in
     un wrapper con un cestino rivelato dallo swipe verso sinistra (vedi
     initSwipeToRemove in script.js), stessa azione del bottone "Rimuovi
     dalla home" nel menu ⋮ di evento.html — non per l'organizzatore (non ha
     senso rimuoversi dal proprio evento) né per chi non ha un account.
     ATTENZIONE: chiamata con .map(function (e) { return
     SeevaData.renderEventCardHTML(e, {swipeToRemove:true}); }), MAI con
     .map(SeevaData.renderEventCardHTML) diretto — Array.map passerebbe
     l'indice come secondo argomento al posto di opts. */
  function renderEventCardHTML(event, opts) {
    var info = computeEventStatus(event);
    var colorVar = info.status === 'waiting' ? 'var(--sky)'
      : info.status === 'almost' ? 'var(--butter)'
      : info.status === 'cancelled' ? 'var(--cancel)'
      : info.status === 'passato' ? 'var(--ink-soft)'
      : info.status === 'tie' ? 'var(--butter)'
      : 'var(--mint)';

    var thumbHTML = event.photoUrl
      ? '<img src="' + escapeHTML(event.photoUrl) + '" alt="" loading="lazy" style="width:44px; height:44px; border-radius:12px; object-fit:cover; flex-shrink:0;">'
      : '';

    // Su un evento annullato, passato o già confermato il conteggio non
    // significa più nulla (non c'è più niente da confermare, la decisione
    // è già presa): la barra di avanzamento si toglie, resta solo
    // titolo/data/badge, così la card è più corta e pulita. "done" aggiunto
    // 2026-08-25 (bug segnalato dall'app): restava visibile anche lì,
    // stessa dimenticanza già corretta per annullato/passato/pareggio.
    var showProgress = info.status !== 'cancelled' && info.status !== 'passato' && info.status !== 'tie' && info.status !== 'done';
    var progressHTML = showProgress
      ? ''
        + '<div class="progress-row">'
        + '<div class="progress-track"><div class="progress-fill" data-progress="' + info.percent + '" data-color="' + colorVar + '"></div></div>'
        + '<div class="progress-label"><span class="count-up" data-target="' + info.totalResponded + '">0</span> di ' + info.totalInvited + ' hanno risposto</div>'
        + '</div>'
      : '';

    // Scorciatoia "Ripeti" direttamente sulla card di un evento annullato,
    // solo per chi l'ha organizzato (Fil, 2026-07-10): prima bisognava per
    // forza aprire il dettaglio. Il tap è intercettato e fermato (vedi
    // initRepeatShortcuts in script.js) prima che raggiunga il link della
    // card, altrimenti aprirebbe anche il dettaglio dell'evento.
    // 2026-07-20 (Fil): estesa anche agli eventi "passato" — non solo per chi
    // l'ha organizzato ma anche per chi c'era davvero (disponibile per la
    // data poi confermata, vedi getConfirmedParticipantNames): ripetendolo lo
    // crea a nome proprio, come un evento nuovo, non tocca in nessun modo
    // quello vecchio.
    var myNameLower = (getGuestName() || '').trim().toLowerCase();
    var isOrganizer = (event.createdBy || '').trim().toLowerCase() === myNameLower;
    var wasThere = info.status === 'passato' && getConfirmedParticipantNames(event).some(function (n) {
      return (n || '').trim().toLowerCase() === myNameLower;
    });
    var repeatBtnHTML = ((info.status === 'cancelled' && isOrganizer) || (info.status === 'passato' && (isOrganizer || wasThere)))
      ? '<div class="repeat-btn" data-repeat-event="' + event.id + '" style="margin-top:10px; margin-bottom:0;"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M17 2.1l4 4-4 4"></path><path d="M3 12.6v-2a4 4 0 0 1 4-4h14"></path><path d="M7 21.9l-4-4 4-4"></path><path d="M21 11.4v2a4 4 0 0 1-4 4H3"></path></svg>Ripeti questo evento</div>'
      : '';

    var cardHTML = ''
      + '<a class="card reveal' + (info.status === 'done' ? ' is-done' : '') + (info.status === 'cancelled' ? ' is-cancelled' : '') + '" href="evento.html?id=' + encodeURIComponent(event.id) + '">'
      + '<div class="card-top" style="' + (showProgress ? '' : 'margin-bottom:0;') + '">'
      + '<div class="card-top-left" style="display:flex; align-items:center; gap:10px;">'
      + thumbHTML
      + '<div style="min-width:0;">'
      + '<div class="card-title" data-no-i18n>' + escapeHTML(event.name) + '</div>'
      + '<div class="card-date">' + escapeHTML(info.dateLabel) + '</div>'
      + '</div>'
      + '</div>'
      + '<div class="badge ' + info.status + '" data-event-id="' + escapeHTML(event.id) + '">' + (info.status === 'done' && info.noConfirmation ? goingCountLabel(info) : STATUS_LABELS[info.status]) + '</div>'
      + '</div>'
      + progressHTML
      + repeatBtnHTML
      + '</a>';

    // Fil, 2026-08-25: tolto "!isOrganizer" — nato per la Home di allora
    // (dove "rimuovere" voleva dire solo "nascondimi questo invito", niente
    // senso per chi organizza), ma qui in Profilo è l'archivio di TUTTI i
    // tuoi eventi passati, organizzati o no. Per l'organizzatore lo swipe
    // ora elimina l'evento vero (stessa azione del menu ⋮ "Elimina" in
    // evento.html, vedi data-is-organizer più sotto e il click handler in
    // script.js): per chi non organizza resta "rimuovi dalla home" come
    // sempre.
    var canSwipeRemove = !!(opts && opts.swipeToRemove) && hasAccount();
    if (!canSwipeRemove) return cardHTML;

    var myAccountId = (getAccount() || {}).id || null;
    var myParticipant = (event.participants || []).filter(function (p) { return p.accountId === myAccountId; })[0];
    var wasAvailable = !!(myParticipant && (myParticipant.availableDateOptionIds || []).length > 0);

    // Il cestino viene DOPO la card nel markup (Fil, 2026-07-20: prima era
    // prima, e restava visibile a piena opacità mentre la card sopra faceva
    // ancora il suo fade-in di ".reveal" — si vedeva un lampo rosso finché
    // la card non arrivava a opacità piena). Lo z-index tiene comunque la
    // card sopra il cestino indipendentemente dall'ordine nel markup; questo
    // ordine invece permette al CSS di tenere il cestino invisibile finché
    // la card non ha finito il suo reveal (vedi .card-swipe-trash e
    // .card.in-view + .card-swipe-trash in style.css).
    return ''
      + '<div class="card-swipe-wrap">'
      + cardHTML
      + '<div class="card-swipe-trash" data-remove-event="' + escapeHTML(event.id) + '" data-event-name="' + escapeHTML(event.name) + '" data-was-available="' + (wasAvailable ? '1' : '0') + '" data-is-organizer="' + (isOrganizer ? '1' : '0') + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><path d="M4 7h16"></path><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"></path><line x1="9" y1="11" x2="9" y2="17"></line><line x1="15" y1="11" x2="15" y2="17"></line></svg></div>'
      + '</div>';
  }

  /* ---------- Archivio "eventi passati" (Fil, 2026-10-26) ----------
     Prima il Profilo mostrava TUTTI gli eventi passati come card grandi,
     uno sotto l'altro: con tanti eventi la pagina diventava lunghissima e
     le Impostazioni finivano in fondo. Ora: nel Profilo solo gli ultimi 3,
     in righe compatte, più "Vedi tutti" che apre passati.html (tutti,
     divisi per mese). Stessa regola di prima per chi li vede: eventi
     "passato" che hai organizzato o a cui c'eri davvero (disponibile per
     la data poi confermata); chi aveva detto "non ci sono" non li vede.
     Torna [{event, dateISO, isOrganizer}] dal più recente al più vecchio,
     senza doppioni (la lista recenti + archivio può ripetere un evento). */
  function getMyPastEvents(events) {
    var me = (getGuestName() || '').trim().toLowerCase();
    if (!me) return [];
    var seen = {};
    var out = [];
    (events || []).forEach(function (e) {
      if (!e || !e.id || seen[e.id]) return;
      seen[e.id] = true;
      var info = computeEventStatus(e);
      if (info.status !== 'passato') return;
      var isOrg = (e.createdBy || '').trim().toLowerCase() === me;
      var wasThere = getConfirmedParticipantNames(e).some(function (n) {
        return (n || '').trim().toLowerCase() === me;
      });
      if (!isOrg && !wasThere) return;
      out.push({ event: e, dateISO: (info.bestOption && info.bestOption.dateISO) || '', isOrganizer: isOrg });
    });
    out.sort(function (a, b) { return a.dateISO < b.dateISO ? 1 : a.dateISO > b.dateISO ? -1 : 0; });
    return out;
  }

  /* Riga compatta di un evento passato (Profilo + passati.html): foto (o,
     se manca, un quadratino con giorno e mese), titolo, data e luogo,
     icona "Ripeti" a destra. Lo swipe verso destra per eliminare/rimuovere
     resta identico alle card di prima (stesso wrapper .card-swipe-wrap e
     stesso cestino, vedi initSwipeToRemove in script.js). La riga ha
     ancora la classe .card apposta: swipe, ripple e tocco la cercano lì. */
  function renderPastEventRowHTML(item) {
    var e = item.event;
    var esc = escapeHTML;
    var loc = window.SeevaI18n ? SeevaI18n.locale() : 'it-IT';
    var d = item.dateISO ? new Date(item.dateISO + 'T00:00:00') : null;
    var dateText = '';
    var thumb;
    if (d && !isNaN(d.getTime())) {
      var dOpts = { weekday: 'short', day: 'numeric', month: 'short' };
      if (d.getFullYear() !== new Date().getFullYear()) dOpts.year = 'numeric';
      try { dateText = d.toLocaleDateString(loc, dOpts); } catch (err) { dateText = item.dateISO; }
      dateText = dateText.charAt(0).toUpperCase() + dateText.slice(1);
    }
    if (e.photoUrl) {
      thumb = '<img class="past-thumb" src="' + esc(e.photoUrl) + '" alt="" loading="lazy" onerror="var d=document.createElement(\'div\');d.className=\'past-thumb past-thumb-date\';this.replaceWith(d)">';
    } else if (d && !isNaN(d.getTime())) {
      var mon = '';
      try { mon = d.toLocaleDateString(loc, { month: 'short' }).replace('.', ''); } catch (err) { mon = ''; }
      thumb = '<div class="past-thumb past-thumb-date"><b>' + d.getDate() + '</b><span>' + esc(mon) + '</span></div>';
    } else {
      thumb = '<div class="past-thumb past-thumb-date"></div>';
    }
    var place = '';
    try { place = (resolveEventLocation(e).address || '').split(',')[0].trim(); } catch (err) { place = ''; }

    var cardHTML = ''
      + '<a class="card past-row reveal" href="evento.html?id=' + encodeURIComponent(e.id) + '">'
      + thumb
      + '<div class="past-main">'
      + '<div class="card-title past-title" data-no-i18n>' + esc(e.name) + '</div>'
      + '<div class="past-meta"><span>' + esc(dateText) + '</span>' + (place ? '<span class="past-place" data-no-i18n> · ' + esc(place) + '</span>' : '') + '</div>'
      + '</div>'
      + '<span class="past-repeat" role="button" data-repeat-event="' + esc(e.id) + '" data-repeat-icon="1" aria-label="Ripeti questo evento" title="Ripeti questo evento">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="18" height="18"><path d="M17 2.1l4 4-4 4"></path><path d="M3 12.6v-2a4 4 0 0 1 4-4h14"></path><path d="M7 21.9l-4-4 4-4"></path><path d="M21 11.4v2a4 4 0 0 1-4 4H3"></path></svg>'
      + '</span>'
      + '</a>';

    if (!hasAccount()) return cardHTML;
    var myAccountId = (getAccount() || {}).id || null;
    var myParticipant = (e.participants || []).filter(function (p) { return p.accountId === myAccountId; })[0];
    var wasAvailable = !!(myParticipant && (myParticipant.availableDateOptionIds || []).length > 0);
    return ''
      + '<div class="card-swipe-wrap past-wrap">'
      + cardHTML
      + '<div class="card-swipe-trash" data-remove-event="' + esc(e.id) + '" data-event-name="' + esc(e.name) + '" data-was-available="' + (wasAvailable ? '1' : '0') + '" data-is-organizer="' + (item.isOrganizer ? '1' : '0') + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="20" height="20"><path d="M4 7h16"></path><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"></path><line x1="9" y1="11" x2="9" y2="17"></line><line x1="15" y1="11" x2="15" y2="17"></line></svg></div>'
      + '</div>';
  }

  global.SeevaData = {
    getGuestName: getGuestName,
    setGuestName: setGuestName,
    getAccount: getAccount,
    hasAccount: hasAccount,
    matchContactHashes: matchContactHashes,
    setGuestLock: setGuestLock,
    getGuestLock: getGuestLock,
    clearGuestLock: clearGuestLock,
    addGuestEventLock: addGuestEventLock,
    checkAccessGate: checkAccessGate,
    checkSessionHealth: checkSessionHealth,
    logOut: logOut,
    renderSessionWarningIfNeeded: renderSessionWarningIfNeeded,
    accountRequiredBlockHTML: accountRequiredBlockHTML,
    createAccount: createAccount,
    deleteOwnAccount: deleteOwnAccount,
    updateAccount: updateAccount,
    passwordProblem: passwordProblem,
    usernameProblem: usernameProblem,
    birthDateProblem: birthDateProblem,
    PHONE_FEATURE: PHONE_FEATURE, normalizePhone: normalizePhone, formatPhone: formatPhone, setMyPhone: setMyPhone, getGuestPhone: getGuestPhone, setGuestPhone: setGuestPhone, getMyPhone: getMyPhone, adminPhoneAccounts: adminPhoneAccounts, matchContactPhones: matchContactPhones, adminSetPhone: adminSetPhone, flushPendingPhone: flushPendingPhone, phoneNeeded: phoneNeeded,
    fetchOwnAccount: fetchOwnAccount,
    getAdminDashboard: getAdminDashboard,
    getAdminOverview: getAdminOverview,
    getAdminUsers: getAdminUsers,
    revealAdminEmail: revealAdminEmail,
    getAdminReports: getAdminReports,
    uploadAvatar: uploadAvatar,
    uploadEventPhoto: uploadEventPhoto,
    uploadEventAudio: uploadEventAudio,
    isPushSupported: isPushSupported,
    isPushSubscribed: isPushSubscribed,
    subscribeToPush: subscribeToPush,
    unsubscribeFromPush: unsubscribeFromPush,
    shouldOfferPushPrompt: shouldOfferPushPrompt,
    isStandaloneApp: isStandaloneApp,
    isNativeApp: isNativeApp,
    startAutoRefresh: startAutoRefresh,
    getEvents: getEvents,
    getCancelledEvents: getCancelledEvents,
    getCancelledCount: getCancelledCount,
    getArchivedEvents: getArchivedEvents,
    getMyPastEvents: getMyPastEvents,
    renderPastEventRowHTML: renderPastEventRowHTML,
    getEventsInstant: getEventsInstant,
    swapHTML: swapHTML,
    resetSwap: resetSwap,
    getNotifInstant: getNotifInstant,
    saveNotifInstant: saveNotifInstant,
    getEventInstant: getEventInstant,
    getArchivedEventsInstant: getArchivedEventsInstant,
    getFriendListsInstant: getFriendListsInstant,
    getAvatarsInstant: getAvatarsInstant,
    getEventById: getEventById,
    createEvent: createEvent,
    updateEvent: updateEvent,
    deleteEvent: deleteEvent,
    confirmEventDate: confirmEventDate,
    cancelEventManually: cancelEventManually,
    reopenVote: reopenVote,
    setEventOutcome: setEventOutcome,
    getEventNotices: getEventNotices,
    upsertParticipant: upsertParticipant,
    postEventComment: postEventComment,
    clearEventsCache: clearEventsCache, chatMediaUrl: chatMediaUrl, chatWho: chatWho, getEventChat: getEventChat, sendChatMessage: sendChatMessage,
    reactChatMessage: reactChatMessage, setChatTyping: setChatTyping, deleteChatMessage: deleteChatMessage,
    uploadChatPhoto: uploadChatPhoto, uploadChatAudio: uploadChatAudio,
    deleteEventComment: deleteEventComment,
    createEventPoll: createEventPoll,
    setPollVotes: setPollVotes,
    addPollOption: addPollOption,
    closeEventPoll: closeEventPoll,
    deleteEventPoll: deleteEventPoll,
    withdrawFromEvent: withdrawFromEvent,
    removeEventFromHome: removeEventFromHome,
    buildRemoveFromHomeConfirmMessage: buildRemoveFromHomeConfirmMessage,
    buildDeleteEventConfirmMessage: buildDeleteEventConfirmMessage,
    reportProblem: reportProblem,
    getBlockedIds: getBlockedIds,
    getMyBlocks: getMyBlocks,
    blockUser: blockUser,
    unblockUser: unblockUser,
    reportEvent: reportEvent,
    reportComment: reportComment,
    buildNotifications: buildNotifications,
    getNotificationsSeenAt: getNotificationsSeenAt,
    markNotificationsSeen: markNotificationsSeen,
    hasUnreadNotifications: hasUnreadNotifications,
    countUnreadNotifications: countUnreadNotifications,
    computeEventStatus: computeEventStatus,
    computeVoteDeadline: computeVoteDeadline,
    voteDeadlineLabel: voteDeadlineLabel,
    amINotGoing: amINotGoing,
    classifyMyEvents: classifyMyEvents,
    renderMyEventCardHTML: renderMyEventCardHTML,
    dayParts: dayParts,
    relativeDayWord: relativeDayWord,
    localTodayISO: localTodayISO,
    getMyBusyDates: getMyBusyDates,
    classifyBusy: classifyBusy,
    busyLabel: busyLabel,
    computeLocationLeader: computeLocationLeader,
    resolveEventLocation: resolveEventLocation,
    buildMapsUrl: buildMapsUrl,
    buildEventShareText: buildEventShareText,
    formatDateLabel: formatDateLabel,
    shortDateLabel: shortDateLabel,
    daysUntilLabel: daysUntilLabel,
    formatTimeLabel: formatTimeLabel,
    formatDateTimeLabel: formatDateTimeLabel,
    buildEventICS: buildEventICS,
    escapeHTML: escapeHTML,
    friendlyErrorMessage: friendlyErrorMessage,
    renderEventCardHTML: renderEventCardHTML,
    STATUS_LABELS: STATUS_LABELS,
    getConfirmedParticipantNames: getConfirmedParticipantNames,
    addEventExpense: addEventExpense,
    updateEventExpense: updateEventExpense,
    deleteEventExpense: deleteEventExpense,
    setEventItemsEnabled: setEventItemsEnabled,
    nudgePendingInvitees: nudgePendingInvitees,
    syncMyLang: syncMyLang,
    sendEventAnnouncement: sendEventAnnouncement,
    deleteEventAnnouncement: deleteEventAnnouncement,
    addEventInvitees: addEventInvitees,
    setEventExpensesEnabled: setEventExpensesEnabled,
    addEventItem: addEventItem,
    claimEventItem: claimEventItem,
    releaseEventItem: releaseEventItem,
    deleteEventItem: deleteEventItem,
    formatEuro: formatEuro,
    computeExpenseBalances: computeExpenseBalances,
    setEventItemCost: setEventItemCost,
    autoExpenseEmoji: autoExpenseEmoji,
    getExpenseGroupNames: getExpenseGroupNames,
    getExpenseCandidateNames: getExpenseCandidateNames,
    getMyExpenseSummary: getMyExpenseSummary,
    SITE_URL: SITE_URL,
    trackStep: trackStep,
    eventIcsUrl: eventIcsUrl,
    addToNativeCalendar: addToNativeCalendar,
    calSyncAvailable: calSyncAvailable,
    calSyncGetConfig: calSyncGetConfig,
    calSyncSetConfig: calSyncSetConfig,
    calSyncRequestAccess: calSyncRequestAccess,
    calSyncRequestAccessCheck: calSyncRequestAccessCheck,
    calSyncListCalendars: calSyncListCalendars,
    calSyncRun: calSyncRun,
    calSyncRemoveAll: calSyncRemoveAll,
    isIOS: isIOS,
    GOOGLE_MAPS_API_KEY: GOOGLE_MAPS_API_KEY,
    getFriendLists: getFriendLists,
    getFriendListById: getFriendListById,
    createFriendList: createFriendList,
    deleteFriendList: deleteFriendList,
    addFriendToList: addFriendToList,
    searchAccounts: searchAccounts,
    removeFriendFromList: removeFriendFromList,
    requestFriendLink: requestFriendLink,
    getMyPendingFriendRequests: getMyPendingFriendRequests,
    respondFriendRequest: respondFriendRequest,
    acceptFriendInviteToken: acceptFriendInviteToken,
    searchPeople: searchPeople,
    getEventInviteInfo: getEventInviteInfo,
    claimEventInvitee: claimEventInvitee,
    addSelfAsInvitee: addSelfAsInvitee,
    suggestPendingInvites: suggestPendingInvites,
    claimMyInvitee: claimMyInvitee,
    organizerLinkInvitee: organizerLinkInvitee,
    getRegisteredNames: getRegisteredNames,
    getAvatarsForNames: getAvatarsForNames,
    getAvatarsForAccountIds: getAvatarsForAccountIds,
    loginAccount: loginAccount,
    requestPasswordReset: requestPasswordReset,
    resetPassword: resetPassword,
    signInWithGoogle: signInWithGoogle,
    signInWithApple: signInWithApple,
    signInWithGoogleNative: signInWithGoogleNative,
    isGoogleNativeApp: isGoogleNativeApp,
    isGoogleNativeAvailable: isGoogleNativeAvailable,
    isAppleSignInAvailable: isAppleSignInAvailable,
    getGoogleSignupState: getGoogleSignupState,
    completeGoogleProfile: completeGoogleProfile
  };

  /* Fil, 2026-07-19: applica withAuthRetry (vedi sopra) a tutte le funzioni
     che SCRIVONO su Supabase — quelle che un utente lancia toccando un
     bottone tipo "Conferma"/"Salva"/"Elimina" e per cui un fallimento dovuto
     a un token scaduto (schermo bloccato, app in background) sarebbe visto
     come "non sono riuscito a salvare, riprova": qui il riprova lo facciamo
     noi in automatico, una volta sola, prima di mostrare l'errore. Le
     funzioni di sola lettura restano come sono: se falliscono per lo stesso
     motivo, ricaricare la pagina le rifà comunque partire da capo. */
  /* Solo funzioni per cui rifare la stessa chiamata da capo è sicuro: update
     su una riga esistente (per id, o che ricalcola un diff contro lo stato
     fresco del DB come updateEvent), delete (rifare una delete è un no-op),
     upload (nome file già randomizzato, un doppione al massimo spreca un
     po' di storage ma non rompe nulla), login/reset password.
     Escluse di proposito le funzioni che INSERISCONO una riga nuova senza
     ricontrollare se esiste già (createEvent, addEventExpense,
     createFriendList, addFriendToList, requestFriendLink, claimEventInvitee,
     addSelfAsInvitee, acceptFriendInviteToken, createAccount): un retry
     automatico lì rischierebbe di creare un evento/spesa/amico doppio invece
     di limitarsi a "riprovare a salvare" — meglio che l'utente veda l'errore
     e tocchi di nuovo lui, come già faceva prima. */
  [
    'updateAccount', 'uploadAvatar', 'uploadEventPhoto', 'uploadEventAudio',
    'updateEvent', 'deleteEvent', 'confirmEventDate', 'cancelEventManually', 'upsertParticipant', 'withdrawFromEvent',
    'markNotificationsSeen', 'updateEventExpense', 'deleteEventExpense', 'setEventItemCost',
    'deleteFriendList', 'removeFriendFromList', 'respondFriendRequest',
    'loginAccount', 'resetPassword', 'completeGoogleProfile',
    'subscribeToPush', 'unsubscribeFromPush'
  ].forEach(function (name) {
    var original = global.SeevaData[name];
    if (typeof original !== 'function') return;
    global.SeevaData[name] = function () {
      var args = arguments;
      return withAuthRetry(function () { return original.apply(null, args); });
    };
  });

})(window);

/* ---------- Pulizia di una pagina montata "a scambio" (2026-12-30) ----------
   Quando l'app passa da una pagina all'altra senza ricaricare (script.js,
   router SPA), il codice della pagina che si lascia non muore: i listener su
   document/window restano attivi e si sommerebbero a ogni apertura. Qui si
   tengono da parte SOLO quelli registrati direttamente da evento.js
   (riconosciuto dalla riga dello stack), per toglierli quando si esce. */
(function (global) {
  var orig = EventTarget.prototype.addEventListener;
  var scope = null;
  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    if (scope && (this === document || this === global || this === document.body || this === document.documentElement)) {
      try {
        // chi ha chiamato addEventListener: la prima riga dello stack che non sia l'intestazione o questo file
        // (V8 e JavaScriptCore formattano lo stack in modo diverso)
        var lines = ((new Error()).stack || '').split('\n'), caller = '';
        for (var i = 0; i < lines.length; i++) {
          if (!lines[i] || /^Error/.test(lines[i]) || /data(\.min)?\.js/.test(lines[i])) continue;
          caller = lines[i]; break;
        }
        if (/evento(\.js|-spa)/.test(caller)) scope.push([this, type, fn, opts]);
      } catch (e) { /* ignora */ }
    }
    return orig.call(this, type, fn, opts);
  };
  global.SeevaListeners = {
    start: function () { this.stop(); scope = []; },
    stop: function () {
      var s = scope; scope = null;
      if (!s) return;
      s.forEach(function (r) { try { r[0].removeEventListener(r[1], r[2], r[3]); } catch (e) { /* ignora */ } });
    }
  };
  /* profondita' nella cronologia dell'app: serve al tasto Indietro per sapere se c'e' una pagina nostra prima di questa */
  try {
    if (!history.state || typeof history.state.seevaD !== 'number') history.replaceState(Object.assign({}, history.state || {}, { seevaD: 0 }), '');
  } catch (e) { /* ignora */ }
  var origPush = history.pushState;
  history.pushState = function (state, title, url) {
    try {
      if (state == null) state = {};
      if (state && typeof state === 'object' && typeof state.seevaD !== 'number') {
        var cur = history.state && typeof history.state.seevaD === 'number' ? history.state.seevaD : 0;
        state = Object.assign({}, state, { seevaD: cur + 1 });
      }
    } catch (e) { /* ignora */ }
    return origPush.call(history, state, title, url);
  };
  var origRepl = history.replaceState;
  history.replaceState = function (state, title, url) {
    try {
      if (state == null && history.state && typeof history.state.seevaD === 'number') state = {};
      if (state && typeof state === 'object' && typeof state.seevaD !== 'number' && history.state && typeof history.state.seevaD === 'number') {
        state = Object.assign({}, state, { seevaD: history.state.seevaD });
      }
    } catch (e) { /* ignora */ }
    var r = origRepl.call(history, state, title, url);
    try { if (global.__seevaOnReplace) global.__seevaOnReplace(); } catch (e) { /* ignora */ }
    return r;
  };
})(window);
