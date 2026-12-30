/* Funzioni native dell'app iPhone di seeva (2026-11-27).
   Questo file lo carica SOLO l'app (prepara-web.mjs aggiunge il tag
   <script src="ios-nativo.js"> alle pagine dentro l'app); il sito non lo usa.
   Fuori dall'app (browser, PWA) non fa niente: espone solo window.SeevaIOS
   con tutto "non disponibile". Dal 2026-11-29 haptics e faceid girano anche
   nell'app ANDROID (SeevaHapticsPlugin.java, SeevaBiometricPlugin.java, stessi
   nomi di plugin e metodi); widget, contatti e share restano solo iPhone.

   Blocchi indipendenti (ognuno si spegne mettendo false qui sotto):
   - widget:   passa al widget "Il prossimo evento" i dati della Home;
   - contatti: rubrica nella schermata "Cerca e aggiungi persone" (script.js);
   - share:    "Condividi" usa il foglio di condivisione di iOS (plugin Share);
   - haptics:  vibrazione leggera sui tocchi principali;
   - faceid:   Face ID / Touch ID per riaprire l'app (Profilo, SPENTO di base).
   I pezzi nativi sono nei file Seeva*Plugin.swift (registrati in SceneDelegate.swift). */
(function () {
  'use strict';

  var ON = { widget: true, contatti: true, share: true, haptics: true, faceid: true };

  var C = window.Capacitor;
  var isNativeApp = !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform() && typeof C.getPlatform === 'function');
  var isIOS = isNativeApp && C.getPlatform() === 'ios';
  var isAndroid = isNativeApp && C.getPlatform() === 'android';

  function tr(s, vars) { return typeof window.t === 'function' ? window.t(s, vars) : s; }

  // Chiamata a un plugin nativo. Nell'app iPhone window.Capacitor non ha
  // registerPlugin (vedi data.js, appleSignInPlugin): Plugins -> nativePromise.
  function call(plugin, method, opts) {
    try {
      var CC = window.Capacitor;
      var P = CC && CC.Plugins && CC.Plugins[plugin];
      if (P && typeof P[method] === 'function') return Promise.resolve(P[method](opts || {}));
      if (CC && typeof CC.nativePromise === 'function') return CC.nativePromise(plugin, method, opts || {});
    } catch (err) {
      return Promise.reject(err);
    }
    return Promise.reject(new Error('plugin ' + plugin + ' non disponibile'));
  }

  var api = {
    isIOS: isIOS,
    call: call,
    contactsAvailable: function () { return false; },
    pickContactsAndMatch: function () { return Promise.resolve(null); },
    contactsSearchAvailable: function () { return false; },
    contactsAccess: function () { return Promise.resolve({ granted: false, status: 'unavailable' }); },
    requestContactsAccess: function () { return Promise.resolve({ granted: false, status: 'unavailable' }); },
    searchContacts: function () { return Promise.resolve([]); },
    allContacts: function () { return Promise.resolve(null); },
    matchContacts: function () { return Promise.resolve({ matched: [], others: [] }); },
    haptic: function () {}
  };
  window.SeevaIOS = api;
  if (!isIOS && !isAndroid) return;

  function hasAccount() {
    try { return !!(window.SeevaData && SeevaData.hasAccount && SeevaData.hasAccount()); } catch (err) { return false; }
  }

  /* ---------- 7a. Vibrazione leggera ---------- */
  if (ON.haptics) {
    var lastHaptic = 0;
    api.haptic = function (style) {
      var now = Date.now();
      if (now - lastHaptic < 60) return;
      lastHaptic = now;
      call('SeevaHaptics', 'impact', { style: style || 'light' }).catch(function () {});
    };
    document.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('.rsvp-seg-btn, .hm-act-btn, .my-act, .org-action, .seeva-tabbar .nav-item, .primary-btn, .poll-opt:not(.is-static), .pp-row, .pp-done') : null;
      if (!el) return;
      var strong = el.classList.contains('primary-btn') || el.classList.contains('pp-done');
      api.haptic(strong ? 'medium' : 'light');
    }, true);
  }

  /* ---------- 4. Condivisione: foglio di iOS ---------- */
  if (ON.share && isIOS && C.Plugins && C.Plugins.Share && navigator) {
    var webShare = navigator.share ? navigator.share.bind(navigator) : null;
    try {
      navigator.share = function (data) {
        data = data || {};
        var opts = {};
        if (data.title) opts.title = data.title;
        if (data.text) opts.text = data.text;
        if (data.url) opts.url = data.url;
        return call('Share', 'share', opts).catch(function (err) {
          var msg = String((err && (err.message || err.code)) || err).toLowerCase();
          if (/cancel/.test(msg)) throw err;  // la persona ha chiuso il foglio
          if (webShare) return webShare(data);
          throw err;
        });
      };
    } catch (err) { /* navigator.share non sovrascrivibile: resta quello di prima */ }
  }

  /* ---------- 2. Widget "Il prossimo evento" ---------- */
  if (ON.widget && isIOS) {
    var WIDGET_KEY = 'seeva:widgetLast';
    var sendWidget = function (payload) {
      var json = JSON.stringify(payload);
      try { if (localStorage.getItem(WIDGET_KEY) === json) return; } catch (err) { /* ignora */ }
      call('SeevaWidget', 'setNextEvent', payload).then(function () {
        try { localStorage.setItem(WIDGET_KEY, json); } catch (err) { /* ignora */ }
      }, function () {});
    };
    var widgetBase = function () {
      return { header: tr('Il prossimo evento'), empty: tr('Niente in programma. Apri seeva per organizzare.'), title: '', when: '', location: '', url: '', start: 0 };
    };
    window.addEventListener('seeva:next-event', function (e) {
      try {
        var item = e && e.detail;
        var p = widgetBase();
        if (item && item.event && item.dateISO && window.SeevaData) {
          var ev = item.event;
          var time = SeevaData.formatTimeLabel ? SeevaData.formatTimeLabel(ev.eventTime) : null;
          var dp = SeevaData.dayParts(item.dateISO);
          var rel = SeevaData.relativeDayWord ? SeevaData.relativeDayWord(item.dateISO) : null;
          p.title = String(ev.name || '');
          p.when = (rel || (dp.dow + ' ' + dp.day + ' ' + dp.mon)) + (time ? ', ' + time : '');
          var loc = SeevaData.resolveEventLocation ? SeevaData.resolveEventLocation(ev) : null;
          p.location = String((loc && (loc.name || loc.address)) || '');
          p.url = (SeevaData.SITE_URL || 'https://seeva.it') + '/evento.html?id=' + encodeURIComponent(ev.id);
          var y = Number(item.dateISO.slice(0, 4)), m = Number(item.dateISO.slice(5, 7)) - 1, d = Number(item.dateISO.slice(8, 10));
          var hm = time ? time.split(':') : ['23', '59'];
          p.start = new Date(y, m, d, Number(hm[0]), Number(hm[1])).getTime();
        }
        sendWidget(p);
      } catch (err) { /* il widget non deve mai rompere la Home */ }
    });
    // Senza account (uscito dal profilo): il widget si svuota
    if (!hasAccount()) {
      try {
        if (localStorage.getItem(WIDGET_KEY)) {
          call('SeevaWidget', 'clear', {}).catch(function () {});
          localStorage.removeItem(WIDGET_KEY);
        }
      } catch (err) { /* ignora */ }
    }
  }

  /* ---------- 3. Rubrica ---------- */
  if (ON.contatti && (isIOS || isAndroid)) {
    /* Ricerca nei contatti CON permesso (2026-12-28, "una sola barra"): iPhone e Android.
       contactsAccess(): { granted, status } ; requestContactsAccess(): mostra la richiesta del
       telefono; searchContacts(testo): [{ name, phones, emails }] (max 12, solo se concesso);
       matchContacts(lista): { matched: [...su seeva], others: [...] } con lo stesso consenso
       "codice cifrato delle email" di prima. Un'app vecchia senza il plugin nuovo risponde
       "non implementato": contactsAccess() torna status 'unavailable'. */
    api.contactsSearchAvailable = function () { return true; };
    api.contactsAccess = function () {
      return call('SeevaContacts', 'access', {}).then(function (r) { return { granted: !!(r && r.granted), status: (r && r.status) || 'notDetermined' }; },
        function () { return { granted: false, status: 'unavailable' }; });
    };
    api.requestContactsAccess = function () {
      return call('SeevaContacts', 'requestAccess', {}).then(function (r) { return { granted: !!(r && r.granted), status: (r && r.status) || 'denied' }; },
        function () { return { granted: false, status: 'unavailable' }; });
    };
    api.allContacts = function () {
      return call('SeevaContacts', 'all', {}).then(function (r) {
        return ((r && r.contacts) || []).filter(function (c) { return c && c.phones && c.phones.length; });
      }, function () { return null; });
    };
    api.searchContacts = function (query) {
      return call('SeevaContacts', 'search', { query: String(query || '') }).then(function (r) {
        return ((r && r.contacts) || []).filter(function (c) { return c && String(c.name || '').trim(); });
      }, function () { return []; });
    };
  }
  if (ON.contatti && (isIOS || isAndroid)) {
    var MATCH_OK_KEY = 'seeva:contactsMatchOk';
    var sha256Hex = function (text) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      });
    };
    var askConsent = function () {
      try { if (localStorage.getItem(MATCH_OK_KEY) === '1') return Promise.resolve(true); } catch (err) { /* ignora */ }
      if (!window.SeevaUI || !SeevaUI.ask) return Promise.resolve(false);
      return SeevaUI.ask(tr('Vuoi vedere chi di loro è già su seeva?\n\nPer controllarlo mandiamo solo un codice cifrato delle loro email: niente nomi, numeri o email in chiaro, e non salviamo nulla.'),
        { okText: tr('Sì, controlla'), cancelText: tr('No, grazie') }).then(function (ok) {
        if (ok) { try { localStorage.setItem(MATCH_OK_KEY, '1'); } catch (err) { /* ignora */ } }
        return !!ok;
      });
    };
    api.contactsAvailable = function () { return isIOS; };
    /* Apre la rubrica; torna { matched: [{name, accountId, avatarUrl, sub}], others: [{name}] }
       oppure null se la persona non sceglie nessuno. */
    /* Abbina (col consenso) i contatti agli utenti seeva tramite il codice cifrato delle email.
       Torna { matched: [{name, accountId, avatarUrl, sub, phone}], others: [{name, phone}] }. */
    function matchContactsList(contactsIn) {
      var contacts = (contactsIn || []).filter(function (c) { return c && String(c.name || '').trim(); });
      var plain = function (c) { return { name: String(c.name).trim(), phone: (c.phones || [])[0] || null }; };
      if (!contacts.length) return Promise.resolve({ matched: [], others: [] });
      var withEmail = contacts.filter(function (c) { return (c.emails || []).length; });
      var canMatch = withEmail.length && hasAccount() && window.crypto && window.crypto.subtle && window.SeevaData && SeevaData.matchContactHashes;
      var step = canMatch ? askConsent() : Promise.resolve(false);
      return step.then(function (ok) {
        if (!ok) return { matched: [], others: contacts.map(plain) };
        var jobs = [];
        withEmail.forEach(function (c, ci) {
          (c.emails || []).slice(0, 5).forEach(function (em) {
            jobs.push(sha256Hex(String(em).trim().toLowerCase()).then(function (h) { return { h: h, ci: ci }; }));
          });
        });
        return Promise.all(jobs).then(function (pairs) {
          var byHash = {};
          pairs.forEach(function (p) { byHash[p.h] = withEmail[p.ci]; });
          return SeevaData.matchContactHashes(Object.keys(byHash)).then(function (rows) {
            var matched = [], seenAcc = {}, matchedContacts = [];
            (rows || []).forEach(function (row) {
              var c = byHash[row.hash];
              if (!c || seenAcc[row.id]) return;
              seenAcc[row.id] = true;
              matchedContacts.push(c);
              matched.push({ name: row.username, accountId: row.id, avatarUrl: row.avatarUrl || null, sub: String(c.name).trim(), phone: (c.phones || [])[0] || null });
            });
            var others = contacts.filter(function (c) { return matchedContacts.indexOf(c) === -1; }).map(plain);
            return { matched: matched, others: others };
          });
        });
      });
    }
    api.matchContacts = matchContactsList;
    api.grantMatchConsent = function () { try { localStorage.setItem(MATCH_OK_KEY, '1'); } catch (err) { /* ignora */ } };
    /* Apre la rubrica di sistema (solo iPhone); torna { matched, others } oppure null se non sceglie nessuno. */
    api.pickContactsAndMatch = function () {
      return call('SeevaContacts', 'pick', {}).then(function (r) {
        var contacts = ((r && r.contacts) || []).filter(function (c) { return c && String(c.name || '').trim(); });
        if (!contacts.length) return null;
        return matchContactsList(contacts);
      });
    };
  }

  /* ---------- 7b. Face ID / Touch ID per riaprire l'app ---------- */
  if (ON.faceid) {
    var BIO_KEY = 'seeva:bioLock';            // '1' = attivo (localStorage)
    var BIO_OK = 'seeva:bioUnlocked';         // sessione sbloccata (sessionStorage)
    var BIO_HIDDEN = 'seeva:bioHiddenAt';
    var RELOCK_MS = 60 * 1000;                // fuori dall'app per più di 1 minuto -> si richiede
    var bioOn = function () { try { return localStorage.getItem(BIO_KEY) === '1'; } catch (err) { return false; } };
    var sGet = function (k) { try { return sessionStorage.getItem(k); } catch (err) { return null; } };
    var sSet = function (k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (err) { /* ignora */ } };
    var bioLabel = function (type) {
      return type === 'faceID' ? tr('Blocca con Face ID') : type === 'touchID' ? tr('Blocca con Touch ID')
        : type === 'biometric' ? tr('Blocca con impronta o volto') : tr('Blocca con il codice del telefono');
    };
    var lockEl = null, locking = false;

    var unlock = function () {
      if (locking) return;
      locking = true;
      call('SeevaBiometric', 'authenticate', { reason: tr('Sblocca seeva'), cancelTitle: tr('Annulla') }).then(function () {
        locking = false;
        sSet(BIO_OK, '1');
        if (lockEl) { lockEl.remove(); lockEl = null; }
      }, function (err) {
        locking = false;
        // Plugin assente (app vecchia) o telefono senza codice: mai chiudere fuori la persona
        var msg = String((err && (err.code || err.message)) || err).toLowerCase();
        if (/unavailable|unimplemented|not implemented|non disponibile|not available/.test(msg)) {
          sSet(BIO_OK, '1');
          if (lockEl) { lockEl.remove(); lockEl = null; }
          return;
        }
        if (lockEl) lockEl.querySelector('.seeva-lock-btn').style.visibility = 'visible';
      });
    };
    var showLock = function () {
      if (lockEl) return;
      lockEl = document.createElement('div');
      lockEl.className = 'seeva-lock';
      lockEl.setAttribute('data-no-i18n', '');
      lockEl.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;font-family:Inter,system-ui,sans-serif;';
      lockEl.innerHTML = '<div style="font:700 34px Inter, sans-serif;color:#2b2233;">seeva</div>'
        + '<button type="button" class="seeva-lock-btn" style="visibility:hidden;border:0;border-radius:999px;padding:12px 26px;font:600 15px Inter,system-ui,sans-serif;background:#2B5E44;color:#fff;">' + tr('Sblocca') + '</button>';
      lockEl.querySelector('.seeva-lock-btn').addEventListener('click', unlock);
      (document.body || document.documentElement).appendChild(lockEl);
      unlock();
    };
    var needLock = function () { return bioOn() && hasAccount() && sGet(BIO_OK) !== '1'; };

    if (needLock()) showLock();
    document.addEventListener('visibilitychange', function () {
      if (!bioOn()) return;
      if (document.visibilityState === 'hidden') {
        if (sGet(BIO_OK) === '1') sSet(BIO_HIDDEN, String(Date.now()));
        return;
      }
      var hiddenAt = Number(sGet(BIO_HIDDEN) || 0);
      sSet(BIO_HIDDEN, null);
      if (hiddenAt && Date.now() - hiddenAt > RELOCK_MS) sSet(BIO_OK, null);
      if (needLock()) showLock();
    });

    // Riga nel Profilo, sotto "Notifiche" (solo se il telefono lo permette)
    var addProfileRow = function () {
      var anchor = document.getElementById('pushNotifRow') || document.getElementById('langRow');
      if (!anchor || document.getElementById('bioLockRow') || !hasAccount()) return;
      call('SeevaBiometric', 'isAvailable', {}).then(function (r) {
        if (!r || !r.available || document.getElementById('bioLockRow')) return;
        var row = document.createElement('div');
        row.className = 'settings-row';
        row.id = 'bioLockRow';
        row.innerHTML = '<div class="left" style="display:flex; align-items:center; gap:8px;"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="17" height="17"><rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path></svg><span>' + bioLabel(r.type) + '</span></div>'
          + '<div style="display:flex; align-items:center; gap:6px;"><span id="bioLockValue" style="font-size:13px; color:var(--ink-soft);"></span>›</div>';
        var paint = function () { row.querySelector('#bioLockValue').textContent = bioOn() ? tr('Sì') : tr('No'); };
        paint();
        anchor.parentNode.insertBefore(row, anchor.nextSibling);
        row.addEventListener('click', function () {
          if (bioOn()) {
            try { localStorage.removeItem(BIO_KEY); } catch (err) { /* ignora */ }
            paint();
            if (window.SeevaUI && SeevaUI.toast) SeevaUI.toast(tr('Blocco disattivato'));
            return;
          }
          call('SeevaBiometric', 'authenticate', { reason: tr('Attiva il blocco di seeva'), cancelTitle: tr('Annulla') }).then(function () {
            try { localStorage.setItem(BIO_KEY, '1'); } catch (err) { /* ignora */ }
            sSet(BIO_OK, '1');
            paint();
            if (window.SeevaUI && SeevaUI.toast) SeevaUI.toast(tr('Blocco attivo: ti chiederemo di sbloccare quando riapri seeva'));
          }, function () { /* annullato: resta spento */ });
        });
      }, function () {});
    };
    if (/profilo(\.html)?$/i.test(window.location.pathname)) {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addProfileRow);
      else addProfileRow();
      window.setTimeout(addProfileRow, 1500); // la pagina può mostrare le impostazioni dopo il login
    }
  }
})();
