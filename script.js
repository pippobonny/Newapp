/* =========================================================
   seeva — animazioni
   Tutto vanilla JS, nessuna libreria esterna.
   ========================================================= */

(function () {

  /* t() di sicurezza (Fil, 2026-10-10, errore "t is not defined" segnalato
     da Franceschina): se il telefono tiene in memoria una pagina vecchia
     (senza i18n.js) ma scarica il script.js nuovo, window.t non esiste.
     Qui si usa quella vera se c'è, altrimenti si rimette solo il testo
     italiano con i {segnaposto} riempiti. */
  var t = function (s, vars) {
    if (typeof window.t === 'function') return window.t(s, vars);
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] != null ? vars[k] : m; });
  };

  /* ---------- cattura automatica errori (per "Segnala problema") ----------
     Fil, 2026-07-20: attaccati SUBITO, prima di ogni altra cosa in questo
     file, per intercettare quanti più errori possibile durante la sessione.
     LIMITE noto: script.js è l'ultimo script caricato in ogni pagina (dopo
     data.js e dopo lo script inline della pagina), quindi un errore
     capitato PRIMA che script.js arrivi ad eseguire questa riga (es. nello
     script inline durante il primissimo caricamento) non viene visto —
     comunque meglio di niente per gli errori "mentre uso l'app" che sono
     la maggioranza di quelli utili da segnalare. Tenuti solo gli ultimi 5,
     letti da initReportProblem qui sotto quando si invia una segnalazione. */
  var recentClientErrors = [];
  function recordClientError(entry) {
    entry.time = new Date().toISOString();
    recentClientErrors.push(entry);
    if (recentClientErrors.length > 5) recentClientErrors.shift();
  }
  window.addEventListener('error', function (e) {
    recordClientError({
      message: e.message,
      source: e.filename,
      line: e.lineno,
      col: e.colno,
      stack: e.error && e.error.stack
    });
  });
  window.addEventListener('unhandledrejection', function (e) {
    var reason = e.reason;
    recordClientError({
      message: (reason && (reason.message || String(reason))) || 'Promise rejection senza messaggio',
      stack: reason && reason.stack
    });
  });

  /* ---------- cattura beforeinstallprompt (per il badge "Installa l'app") ----------
     Fil, 2026-08-24: Chrome/Android spara questo evento UNA VOLTA, presto e
     in un momento imprevedibile — va agganciato subito qui in cima, non
     quando serve davvero (nel tap sul badge, vedi initHomeInstallPrompt più
     sotto), altrimenti arriva prima che qualcuno lo stia ad ascoltare e va
     perso per tutta la sessione. preventDefault() sopprime anche la
     mini-infobar automatica di Chrome: l'invito a installare lo mostriamo
     noi, col badge, non lui per conto suo. Niente equivalente su iOS/Safari
     (l'evento non esiste): lì il tap sul badge apre sempre le istruzioni
     manuali, vedi openInstallInstructionsPopup. */
  /* ---------- App Store (iPhone/iPad) ----------
     Quando l'app iOS e' online sullo store, chi usa seeva dal browser
     (Safari, Chrome iOS) o dalla web app aggiunta alla Home NON deve piu'
     vedere le istruzioni "Aggiungi alla schermata Home": gli proponiamo di
     scaricare l'app dall'App Store. Android resta com'e'.
     DOPO L'APPROVAZIONE APPLE: metti APP_STORE_LIVE = true (unico punto).
     Finche' e' false resta il comportamento di prima. */
  var APP_STORE_LIVE = true;
  var APP_STORE_URL = 'https://apps.apple.com/it/app/id6839325334';

  function isIosDevice() {
    var ua = navigator.userAgent || '';
    if (/iphone|ipad|ipod/i.test(ua)) return true;
    // iPad con "sito desktop" si presenta come Mac ma ha il touch.
    return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  }
  function isNativeApp() {
    return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  }
  // true = su questo dispositivo l'invito va all'App Store (mai nell'app nativa).
  function useAppStoreInvite() {
    return APP_STORE_LIVE && isIosDevice() && !isNativeApp();
  }
  // Su iOS con store attivo anche la web app in Home deve vedere l'invito.
  function installInviteSuppressed() {
    return useAppStoreInvite() ? false : isAppInstalled();
  }

  var deferredInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  function isAppInstalled() {
    // Dentro l'app Android (Capacitor) siamo già nell'app: niente popup
    // "installa" né banner "apri nell'app" (Fil, 2026-10-24).
    if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) return true;
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  /* Fil, 2026-09-05: memorizza che QUESTO device ha l'app installata, letto
     poi da initOpenInAppBanner più sotto. Serve perché un link (es. evento
     condiviso) si apre quasi sempre in Safari/Chrome normale anche quando
     l'app è installata — lì isAppInstalled() risulta false, quindi da solo
     non basta a sapere se conviene proporre di aprire l'app. Il flag si
     scrive solo quando l'app gira DAVVERO in standalone (l'unico momento in
     cui sappiamo con certezza che è installata) e resta in localStorage,
     condiviso con Safari/Chrome per lo stesso dominio anche fuori dalla PWA. */
  var INSTALLED_FLAG_KEY = 'seeva:appInstalled';
  if (isAppInstalled()) {
    try { localStorage.setItem(INSTALLED_FLAG_KEY, '1'); } catch (err) { /* ignora */ }
  }

  // Fil, 2026-09-07: chi tocca "Non mostrare più" nel popup di installazione
  // (vedi initInstallPromptPopup/maybeAutoShowInstallPrompt più sotto) non
  // deve più vedersi il popup aprirsi da solo — permanente, a differenza del
  // "Più tardi" che vale solo per la sessione corrente (sessionStorage qui
  // sotto, seeva:installPromptShownThisSession).
  var INSTALL_DISMISS_FOREVER_KEY = 'seeva:installPromptDismissedForever';

  /* ---------- 1. Transizioni di pagina: slide direzionale ---------- */
  // Il bordo del telefono (.phone) non si muove mai: scorre solo .screen
  // (header + content). La direzione (sinistra/destra) dipende dalla posizione
  // delle due pagine nella navbar: si va "avanti" verso destra, "indietro" verso sinistra.
  // notifiche.html aggiunta in fondo (Fil, 2026-08-23): non è mai stata una
  // "tab" vera (nessuna icona in navbar, nemmeno quando la navbar esisteva
  // ancora — ci si arriva solo dalla campanella in Home), ma da quando ha
  // anche lei la bolla "indietro" invece di stare fuori dal giro va
  // trattata come le altre 5, altrimenti la sola via d'uscita resta un
  // vero ricaricamento di pagina — che poi al primo paint fa comunque
  // partire il proprio slide-in di ingresso: lo stesso "carica due volte"
  // già sistemato per le altre pagine raggiunte dopo il primo cambio tab.
  // In fondo all'array, non in mezzo: le uniche due transizioni reali che
  // la riguardano sono Home->Notifiche (avanti) e Notifiche->Home
  // (indietro), qualunque posizione dopo Home dà la direzione giusta per
  // entrambe. evento.html/amico.html restano FUORI apposta: il loro
  // back-btn si riscrive leggendo document.referrer, che riflette la
  // pagina precedente solo su un caricamento vero (mai su uno scambio
  // SPA) — includerle qui romperebbe proprio quel meccanismo.
  var TAB_ORDER = ['index.html', 'eventi.html', 'crea.html', 'amici.html', 'profilo.html', 'notifiche.html', 'passati.html'];
  var STORAGE_KEY = 'cs-nav-direction';

  /* Transizioni "native" tra le pagine (Fil, 2026-10-26: "super veloce,
     effetti wow"). Dove il browser sa fare le View Transitions anche tra
     pagine diverse (Chrome/Android recenti, Safari 18.2+), niente più
     attesa di 160 ms prima di cambiare pagina né slide fatto a mano: si
     naviga SUBITO e il browser fa scorrere la pagina nuova sopra la
     vecchia (CSS @view-transition in style.css), con il titolo
     dell'evento che "vola" dalla card all'intestazione. Altrove resta il
     comportamento di prima. */
  var XDOC_VT = false; // dal 2026-12-30 le pagine dell'app si scambiano senza ricaricare (SPA): le transizioni tra documenti non servono piu'
  var vtIncomingDirection = null;
  try { vtIncomingDirection = sessionStorage.getItem(STORAGE_KEY); } catch (err) { /* ignora */ }
  if (XDOC_VT) {
    document.documentElement.classList.add('has-xdoc-vt');
    window.addEventListener('pagereveal', function (e) {
      if (!e.viewTransition) return;
      var dir = vtIncomingDirection;
      try {
        var nt = window.navigation && navigation.activation && navigation.activation.navigationType;
        if (nt === 'traverse' && !dir) dir = 'backward';
      } catch (err) { /* ignora */ }
      // Cambio tra le schede della barra in basso (Home/Agenda/Amici/Profilo): dissolvenza, senza scorrimento
      // (Material 3 "top level": le schede non sono una dentro l'altra, quindi non si "muovono" l'una verso l'altra)
      var topLevel = false;
      try {
        var TOP = ['index.html', 'eventi.html', 'amici.html', 'profilo.html'];
        var fromU = navigation.activation && navigation.activation.from && navigation.activation.from.url;
        var fn = fromU ? new URL(fromU).pathname.split('/').pop() || 'index.html' : '';
        var tn = location.pathname.split('/').pop() || 'index.html';
        topLevel = TOP.indexOf(fn) !== -1 && TOP.indexOf(tn) !== -1 && fn !== tn;
      } catch (err) { /* ignora */ }
      try { e.viewTransition.types.add(topLevel ? 'toplevel' : (dir === 'backward' ? 'backward' : 'forward')); } catch (err) { /* tipi non supportati: animazione di base */ }
    });
    // Tocco su un evento (anche card disegnate dopo, non legate a mano):
    // il suo titolo diventa quello che "vola" nell'intestazione.
    document.addEventListener('click', function (e) {
      var link = e.target && e.target.closest ? e.target.closest('a[href*="evento.html"]') : null;
      if (!link) return;
      document.querySelectorAll('[data-vt-title]').forEach(function (el) { el.style.viewTransitionName = ''; el.removeAttribute('data-vt-title'); });
      // la scheda intera diventa l'elemento che si allarga (solo tocco normale, non Ctrl/Cmd/tasto centrale)
      document.querySelectorAll('[data-vt-card]').forEach(function (el) { el.style.viewTransitionName = ''; el.removeAttribute('data-vt-card'); });
      if (!(e.ctrlKey || e.metaKey || e.shiftKey || e.button)) {
        var cardEl = link.closest('.my-card, .hm-act, .hm-row') || link;
        cardEl.style.viewTransitionName = 'ev-card'; cardEl.setAttribute('data-vt-card', '1');
        try {
          var rc = cardEl.getBoundingClientRect();
          sessionStorage.setItem('seeva:vt-rect', JSON.stringify({ x: Math.round(rc.left), y: Math.round(rc.top), w: Math.round(rc.width), h: Math.round(rc.height) }));
          sessionStorage.setItem('seeva:vt-morph', String(Date.now()));
        } catch (err) { /* ignora */ }
        return; // con la scheda che si allarga il titolo non deve volare a parte
      }
      var titleEl = link.querySelector('.hm-row-name, .hm-act-name, .my-card-title, .card-title')
        || (link.closest('.my-card') && link.closest('.my-card').querySelector('.my-card-title'));
      if (titleEl) { titleEl.style.viewTransitionName = 'ev-title'; titleEl.setAttribute('data-vt-title', '1'); }
    }, true);
    // Tornando indietro su una pagina rimasta in memoria, il titolo
    // marcato resta: va bene (vola al contrario), ma solo per quel giro.
    window.addEventListener('pageshow', function () {
      window.setTimeout(function () {
        document.querySelectorAll('[data-vt-title]').forEach(function (el) { el.style.viewTransitionName = ''; el.removeAttribute('data-vt-title'); });
        document.querySelectorAll('[data-vt-card]').forEach(function (el) { el.style.viewTransitionName = ''; el.removeAttribute('data-vt-card'); });
      }, 600);
    });
  }

  function currentFile() {
    var path = window.location.pathname;
    var file = path.substring(path.lastIndexOf('/') + 1);
    return file || 'index.html';
  }

  // Nome del file di destinazione, senza querystring: la maggior parte dei
  // link "veri" dell'app la usa (evento.html?id=..., crea.html?edit=...,
  // amico.html?token=..., profilo.html?mode=login...). Confrontare l'href
  // grezzo con TAB_ORDER falliva sempre per questi link, che quindi non
  // ricevevano né l'animazione di uscita né una direzione corretta in
  // entrata — la causa principale delle transizioni "sempre dallo stesso
  // lato" (Fil, 2026-07-10).
  function baseFile(href) {
    var q = href.indexOf('?');
    return q === -1 ? href : href.substring(0, q);
  }

  function resetScreen(screen) {
    screen.classList.remove('slide-out-left', 'slide-out-right', 'slide-in-from-left', 'slide-in-from-right', 'slide-in-active', 'fade-out', 'fade-in-from');
  }

  /* ---------- 0. Pallino indicatore nella navbar ---------- */
  // Un cerchietto che scorre orizzontalmente dietro l'icona attiva,
  // per far capire subito in che pagina ci si trova.
  var navIndicatorEl = null;

  function indicatorTargetX(navbar, item) {
    var navRect = navbar.getBoundingClientRect();
    var itemRect = item.getBoundingClientRect();
    var itemCenter = (itemRect.left - navRect.left) + itemRect.width / 2;
    return itemCenter - navIndicatorEl.offsetWidth / 2;
  }

  function moveNavIndicatorToItem(navbar, item, animate) {
    if (!navIndicatorEl) return;
    var x = indicatorTargetX(navbar, item);

    if (!animate) {
      navIndicatorEl.style.transition = 'none';
    }
    navIndicatorEl.style.transform = 'translateX(' + x + 'px)';

    if (!animate) {
      // forza il reflow prima di riattivare la transizione, altrimenti la riusa per lo spostamento
      navIndicatorEl.getBoundingClientRect();
      navIndicatorEl.style.transition = '';
    }
  }


  /* ---------- 0b. Barra in basso (Fil + Virgi, 2026-10-25) ----------
     Tolta ad agosto, rimessa perché è come funzionano tutte le app che la
     gente usa ogni giorno: Home, Agenda, "+" grande al centro per creare,
     Amici, Profilo. Creata qui (non copiata in ogni HTML) e agganciata a
     .phone, FUORI da .screen: il cambio tab SPA rimpiazza solo .screen,
     quindi la barra resta ferma e cambia solo la voce attiva (vedi
     syncTabbar, richiamata anche da spaRenderView). Nascosta su Crea
     (lì serve tutto lo schermo per il modulo) e per chi non ha un
     account. Quando è visibile, la vecchia bolla "indietro" in basso a
     sinistra non serve più e si nasconde (style.css, .has-tabbar). */
  /* NUOVO STILE (2026-12-29): barra a bolla con 3 voci. Agenda e Profilo non sono piu'
     nella barra: Agenda si apre da "Vedi tutti i miei eventi" in Home, Profilo dal
     cerchio con la tua iniziale. Le icone sono disegnate a puntini. */
  var TABBAR_ITEMS = [
    ['index.html', 'Home', ['0001000', '0011100', '0111110', '1111111', '0110110', '0110110']],
    ['eventi.html', 'Eventi', ['1011111', '0000000', '1011111', '0000000', '1011111']],
    ['crea.html', 'Crea evento', ['0001000', '0001000', '0001000', '1111111', '0001000', '0001000', '0001000']],
    ['amici.html', 'Amici', ['011000110', '011000110', '000000000', '111101111', '111101111']]
  ];
  function pixelIcon(p) {
    var h = p.length, w = p[0].length, c = '';
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      if (p[y].charAt(x) === '1') c += '<circle cx="' + (x + 0.5) + '" cy="' + (y + 0.5) + '" r="0.42"></circle>';
    }
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="26" height="22" fill="currentColor" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' + c + '</svg>';
  }

  /* NUOVO STILE: animazioni a puntini riusabili (spunta che si compone, saluto che si scrive). */
  var PX_CHECK = ['0000001', '0000010', '1000100', '0101000', '0010000'];
  var PX_REDUCE = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  window.SeevaPixel = {
    checkSVG: function (size) {
      var c = '';
      for (var y = 0; y < 5; y++) for (var x = 0; x < 7; x++) if (PX_CHECK[y].charAt(x) === '1') c += '<circle cx="' + (x + 0.5) + '" cy="' + (y + 0.5) + '" r="0.46"></circle>';
      return '<svg viewBox="0 0 7 5" width="' + size + '" height="' + Math.round(size * 5 / 7) + '" fill="currentColor" aria-hidden="true" style="overflow:visible">' + c + '</svg>';
    },
    assemble: function (root, step) {
      if (PX_REDUCE || !root) return;
      [].slice.call(root.querySelectorAll('circle')).forEach(function (c, i) {
        if (!c.animate) return;
        c.style.transformBox = 'fill-box'; c.style.transformOrigin = 'center';
        c.animate([{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1.5)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }],
          { duration: 280, delay: i * (step || 30), easing: 'cubic-bezier(0.34, 1.45, 0.64, 1)', fill: 'backwards' });
      });
    },
    /* il simbolo di seeva (calendario a puntini con due teste), per schermate vuote e messaggi: i puntini compaiono uno dopo l'altro */
    gridSVG: function (size) {
      var c = '', n = 0;
      for (var y = 0; y < 5; y++) for (var x = 0; x < 5; x++) {
        var head1 = (x === 1 && y === 1), head2 = (x === 3 && y === 2);
        var fill = head1 ? '#FFC700' : head2 ? '#6DB88E' : 'var(--accent-ink)';
        c += '<circle style="--i:' + (n++) + '" cx="' + (x + 0.5) + '" cy="' + (y + 0.5) + '" r="' + ((head1 || head2) ? 0.47 : 0.3) + '" fill="' + fill + '"></circle>';
      }
      return '<svg class="px-grid px-anim" viewBox="0 0 5 5" width="' + size + '" height="' + size + '" aria-hidden="true" style="overflow:visible">' + c + '</svg>';
    },
    /* campana a puntini: si compone e ogni tanto oscilla (7x8 puntini) */
    bellSVG: function (size) {
      var B = ['0011100', '0111110', '0111110', '0111110', '0111110', '0111110', '1111111', '0000000', '0001000'];
      var c = '', n = 0, clap = '';
      for (var y = 0; y < 9; y++) for (var x = 0; x < 7; x++) if (B[y].charAt(x) === '1') {
        var dot = '<circle style="--i:' + (n++) + '" cx="' + (x + 0.5) + '" cy="' + (y + 0.5) + '" r="0.44"></circle>';
        if (y === 8) clap += dot; else c += dot;
      }
      return '<svg class="px-bell" viewBox="0 0 7 9" width="' + size + '" height="' + Math.round(size * 9 / 7) + '" fill="currentColor" aria-hidden="true" style="overflow:visible"><g class="px-bell-body">' + c + '</g><g class="px-bell-clap">' + clap + '</g></svg>';
    },
    checkAnimSVG: function (size) {
      var h = window.SeevaPixel.checkSVG(size);
      return h.replace('<svg ', '<svg class="px-anim" ').replace(/<circle /g, function () { window.__pxi = (window.__pxi || 0) + 1; return '<circle style="--i:' + (window.__pxi % 16) + '" '; });
    },
    /* bottone "Ci sono": diventa spunta a puntini + "Ci sei", con i coriandoli quadrati */
    markDone: function (btn, label) {
      btn.innerHTML = '<span style="display:inline-flex;align-items:center;gap:8px;">' + this.checkSVG(20) + '<span>' + label + '</span></span>';
      this.assemble(btn, 32);
      if (window.SeevaMotion && SeevaMotion.burst) SeevaMotion.burst(btn);
    },
    /* il saluto si scrive lettera per lettera, una volta per visita */
    typeIn: function (el) {
      if (PX_REDUCE || !el) return;
      try { if (sessionStorage.getItem('seeva:greeted')) return; sessionStorage.setItem('seeva:greeted', '1'); } catch (err) { return; }
      var full = el.textContent, i = 0;
      if (!full) return;
      el.textContent = '';
      document.documentElement.classList.add('greeting-typing');
      var timer = window.setInterval(function () {
        i++; el.textContent = full.slice(0, i);
        if (i >= full.length) { window.clearInterval(timer); window.setTimeout(function () { document.documentElement.classList.remove('greeting-typing'); }, 1500); }
      }, 55);
    }
  };

  /* Rete di sicurezza (30/12): se per qualunque motivo il contenitore .phone viene fatto scorrere (scrollIntoView, focus...), si rimette a posto.
     Sul Samsung l'intera pagina saliva sotto la barra di stato e il banner nero finiva sopra l'ora. */
  document.addEventListener('scroll', function (e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('phone') && (t.scrollTop || t.scrollLeft)) { t.scrollTop = 0; t.scrollLeft = 0; }
  }, true);

  /* Spazio dei titoli accanto a "Indietro": segue la larghezza vera del tasto (cambia con la dimensione del testo del telefono) */
  function syncBackPad() {
    var b = document.querySelector('a.back-btn');
    if (!b || !b.offsetParent) return;
    var sc = b.closest('.screen') || document.querySelector('.screen');
    var r = b.getBoundingClientRect();
    if (!r.width) return;
    var left = sc ? sc.getBoundingClientRect().left : 0;
    document.documentElement.style.setProperty('--back-pad', Math.ceil(r.right - left + 14) + 'px');
  }
  window.__syncBackPad = syncBackPad;
  (function () {
    var ro = null;
    function arm() {
      syncBackPad();
      var b = document.querySelector('a.back-btn');
      if (window.ResizeObserver && b) { if (ro) ro.disconnect(); ro = new ResizeObserver(syncBackPad); ro.observe(b); }
    }
    document.addEventListener('DOMContentLoaded', arm);
    window.addEventListener('load', arm);
    window.addEventListener('resize', syncBackPad);
    window.addEventListener('seeva:spa-swapped', arm);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(arm);
  })();

  function initTabbar() {
    if (!isSpaFile(currentFile())) return;
    var phone = document.querySelector('.phone');
    if (!phone || phone.querySelector('.navbar')) return;
    var nav = document.createElement('nav');
    nav.className = 'navbar seeva-tabbar';
    nav.setAttribute('aria-label', 'Menu');
    nav.innerHTML = TABBAR_ITEMS.map(function (it) {
      return '<a class="nav-item" href="' + it[0] + '" aria-label="' + it[1] + '">'
        + '<span class="icon">' + pixelIcon(it[2]) + '</span>'
        + '<span class="nav-label">' + it[1] + '</span>'
        + '</a>';
    }).join('');
    phone.appendChild(nav);
    syncTabbar(currentFile());
  }

  function syncTabbar(file) {
    var phone = document.querySelector('.phone');
    var nav = document.querySelector('.navbar.seeva-tabbar');
    if (!phone || !nav) return;
    var hasAcc = !!(window.SeevaData && SeevaData.hasAccount && SeevaData.hasAccount());
    var off = file === 'profilo.html' || file === 'notifiche.html' || file === 'passati.html' || file === 'evento.html' || !hasAcc;
    phone.classList.toggle('tabbar-compact', file === 'crea.html'); // in Crea la barra e' piu' piccola ma c'e' sempre
    var tabFile = file; // Eventi ha la sua voce nella barra (dal 2026-12-30)
    phone.classList.add('has-tabbar');
    phone.classList.toggle('tabbar-off', off);
    nav.querySelectorAll('.nav-item').forEach(function (n) {
      n.classList.toggle('active', n.getAttribute('href') === tabFile);
    });
    if (window.SeevaMotion) SeevaMotion.tab(nav); // macchia che si allunga (2026-11-02)
    // nuovo stile: i puntini dell'icona attiva si ricompongono (solo al cambio voce, non al primo caricamento)
    if (window.__seevaTabLast && window.__seevaTabLast !== tabFile && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      var actIcon = nav.querySelector('.nav-item.active .icon');
      if (actIcon && actIcon.animate) {
        [].slice.call(actIcon.querySelectorAll('circle')).forEach(function (c, i) {
          c.animate([{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1.5)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }],
            { duration: 280, delay: i * 14, easing: 'cubic-bezier(0.34, 1.45, 0.64, 1)', fill: 'backwards' });
        });
      }
    }
    window.__seevaTabLast = tabFile;
  }

  function initNavIndicator() {
    var navbar = document.querySelector('.navbar');
    if (!navbar) return;

    navIndicatorEl = document.createElement('div');
    navIndicatorEl.className = 'nav-indicator';
    navbar.insertBefore(navIndicatorEl, navbar.firstChild);

    var activeItem = navbar.querySelector('.nav-item.active') || navbar.querySelector('.nav-item');
    if (activeItem) {
      // posizionamento istantaneo al caricamento, nessuna animazione
      moveNavIndicatorToItem(navbar, activeItem, false);
    }

    window.addEventListener('resize', function () {
      var current = navbar.querySelector('.nav-item.active') || navbar.querySelector('.nav-item');
      if (current) moveNavIndicatorToItem(navbar, current, false);
    });
  }


  function initPageTransitions() {
    var screen = document.querySelector('.screen');
    if (!screen) return;

    // --- Entrata: applica lo slide-in nella direzione giusta ---
    var incoming = null;
    try { incoming = sessionStorage.getItem(STORAGE_KEY); } catch (err) { /* storage non disponibile */ }
    try { sessionStorage.removeItem(STORAGE_KEY); } catch (err) { /* ignora */ }

    resetScreen(screen);

    if (XDOC_VT) incoming = null; // l'entrata la anima il browser (View Transitions)
    if (incoming === 'forward') {
      screen.classList.add('slide-in-from-right');
    } else if (incoming === 'backward') {
      screen.classList.add('slide-in-from-left');
    }

    // Doppio rAF: lascia che il browser applichi la posizione di partenza
    // (senza transizione) prima di attivare quella finale (con transizione).
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        screen.classList.remove('slide-in-from-right', 'slide-in-from-left');
        screen.classList.add('slide-in-active');
      });
    });

    bindInternalLinkNavigation(screen);
    initBackBtnModalGuard(screen);
  }

  // --- Uscita: al click su un link interno, scorre nella direzione giusta poi naviga ---
  // Estratta da initPageTransitions (Fil, 2026-08-23, trovato in test: tornare
  // alla Home da crea/amici/profilo/eventi mostrava la pagina già ferma e SOLO
  // dopo un istante partiva lo slide — sintomo di una navigazione vera invece
  // che dello scambio SPA). initPageTransitions gira una volta sola al vero
  // caricamento: i link che legava allora vivevano tutti dentro .screen, che
  // spaRenderView sostituisce per intero a ogni cambio tab — i bottoni
  // "indietro" delle pagine raggiunte dopo il primo cambio tab (ricreati da
  // zero via innerHTML) non avevano mai un listener, quindi il tap ci
  // cascava sopra come link vero: niente animazione SPA, un vero
  // ricaricamento della pagina, che poi al suo primo paint fa comunque
  // partire il proprio slide-in — da qui il "carica due volte". Richiamata
  // anche dopo ogni montaggio SPA (vedi spaRenderView) per legare anche i
  // link appena creati. Un data-attribute evita di legare due volte lo
  // stesso nodo, per i (pochi) link che restano gli stessi tra un mount e
  // l'altro.
  function bindInternalLinkNavigation(screen) {
    if (!screen) screen = document.querySelector('.screen');
    if (!screen) return;

    // Selettore allargato a tutti gli "a[href]" (prima era "a[href$=\".html\"]",
    // che scartava in silenzio ogni link con querystring): il filtro vero e
    // proprio è sul nome file, non sull'href grezzo, così i link con "?"
    // vengono intercettati proprio come gli altri.
    document.querySelectorAll('a[href]').forEach(function (link) {
      if (link.dataset.seevaLinkBound) return;
      link.dataset.seevaLinkBound = '1';

      link.addEventListener('click', function (e) {
        // l'href si legge al momento del tocco (le pagine lo riscrivono dopo: es. il link "Modifica" dell'evento)
        var href = link.getAttribute('href');
        if (!href || link.target === '_blank' || e.defaultPrevented) return;
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
        var base = baseFile(href);
        if (base.slice(-5) !== '.html' || /^[a-z]+:/i.test(href)) return; // salta "#", mailto:, link esterni, ecc.
        e.preventDefault();

        var current = currentFile();
        var curIdx = TAB_ORDER.indexOf(current);
        var destIdx = TAB_ORDER.indexOf(base);
        var isBack = link.classList.contains('back-btn');

        // Indietro: se prima di questa pagina c'e' una pagina nostra, si usa la cronologia vera
        // (stessa animazione del gesto indietro di Android, e si torna davvero da dove si era partiti)
        if (isBack && isSpaFile(current) && spaDepth() > 0) {
          history.back();
          return;
        }

        var direction;
        if (isBack) {
          direction = 'backward';
        } else if (curIdx !== -1 && destIdx !== -1) {
          direction = destIdx > curIdx ? 'forward' : 'backward';
        } else {
          direction = 'forward'; // es. da una card verso il dettaglio evento
        }

        try { sessionStorage.setItem(STORAGE_KEY, direction); } catch (err) { /* ignora */ }

        // Il pallino scorre subito verso la tab su cui hai cliccato, in parallelo allo slide
        if (link.classList.contains('nav-item') && !link.classList.contains('active')) {
          var navbarEl = link.closest('.navbar');
          if (navbarEl) moveNavIndicatorToItem(navbarEl, link, true);
        }

        // Pagine dell'app (schede, Evento, Profilo...): niente ricarica, scambio SPA con la transizione giusta.
        // href intero (non "base"): una "?..." (es. profilo.html?mode=login) deve restare nell'URL.
        if (isSpaFile(current) && isSpaFile(base)) {
          if (base === 'evento.html') {
            var cardEl = link.closest('.my-card, .hm-act, .hm-row, .card') || link;
            try {
              var rc = cardEl.getBoundingClientRect();
              spaTapRect = (rc.width > 40 && rc.height > 24) ? { x: rc.left, y: rc.top, w: rc.width, h: rc.height } : null;
            } catch (err2) { spaTapRect = null; }
          } else {
            spaTapRect = null;
          }
          spaNavigate(href, base, spaKind(current, base, isBack));
          return;
        }

        if (XDOC_VT) { window.location.href = href; return; }

        screen.classList.remove('slide-in-active');
        screen.classList.add(direction === 'forward' ? 'slide-out-left' : 'slide-out-right');

        window.setTimeout(function () {
          window.location.href = href;
        }, 160);
      });
    });
  }

  /* La bolla "torna indietro" (a.back-btn) è absolute rispetto a .screen,
     mentre molti popup (.signup-overlay) di evento.html/crea.html vengono
     costruiti dentro .content, che ha il suo z-index/stacking-context
     (position:relative + z-index:1): un figlio di .content non riesce a
     "vincere" contro un elemento fuori da .content confrontando solo il
     proprio z-index interno, qualunque valore gli si dia — il browser
     confronta prima .content nel suo insieme contro i suoi fratelli dentro
     .screen. Risultato: la bolla restava sopra il popup invece di sparire
     sotto, capitava di vederla sovrapposta a pulsanti/testo del popup
     (Fil, 2026-08-24). Invece di rincorrere lo z-index, più semplice ed
     affidabile: nascondere proprio la bolla finché un .signup-overlay è
     visibile da qualche parte in .screen, qualunque sia il suo genitore
     nel DOM — un MutationObserver invece di agganciarsi a ogni singolo
     punto dell'app che apre/chiude un popup (sono tanti, sparsi su più
     file), così vale anche per popup aggiunti in futuro senza doverci
     ripensare qui. */
  function initBackBtnModalGuard(screen) {
    if (!screen) screen = document.querySelector('.screen');
    if (!screen) return;

    function sync() {
      var overlays = screen.querySelectorAll('.signup-overlay');
      var modalOpen = false;
      for (var i = 0; i < overlays.length; i++) {
        if (getComputedStyle(overlays[i]).display !== 'none') { modalOpen = true; break; }
      }
      screen.classList.toggle('has-open-modal', modalOpen);
    }

    sync();

    if (screen.__seevaModalObserver) screen.__seevaModalObserver.disconnect();
    var observer = new MutationObserver(sync);
    observer.observe(screen, { subtree: true, attributes: true, attributeFilter: ['style', 'class'], childList: true });
    screen.__seevaModalObserver = observer;
  }

  /* ---------- 1a-bis. SPA: nessun ricaricamento tra le pagine dell'app ----------
     (2026-07-22 le 5 tab; 2026-12-30 anche l'Evento e tutto il resto con le
     transizioni nuove). Passare da una pagina all'altra non ricarica niente:
     si prende al volo l'HTML (e lo script) della pagina di destinazione, si
     monta in un nuovo .screen e lo si anima sopra/sotto quello vecchio.
       - 'fade' : cambio tra le schede della barra (Home/Crea/Amici): dissolvenza
       - 'push' : si va "dentro" (Home -> Evento, Profilo -> Passati...): la pagina
                  nuova scorre da destra, quella vecchia arretra; se si arriva da una
                  scheda evento questa si allarga fino a riempire lo schermo
       - 'pop'  : si torna indietro: la pagina scorre via a destra (o si rimpicciolisce
                  dentro la scheda da cui era partita)
     Ogni pagina espone la sua pulizia su window.__seevaUnmount. Il tasto
     Indietro usa la cronologia vera (history.back) quando c'e' una pagina
     nostra prima di questa, quindi anche il gesto indietro di Android fa
     la stessa animazione. */
  var spaCache = {};
  var spaBusy = false;
  var spaAssets = {};
  var spaGen = 0;
  var spaScroll = {};     // url -> scrollTop della pagina lasciata
  var spaCardRect = {};   // url -> rettangolo della scheda toccata (per riallargarla/rimpicciolirla)
  var spaTapRect = null;
  var SPA_STATIC = ['data.js', 'script.js', 'i18n.js', 'i18n-en.js'];
  var EASE_PUSH = 'cubic-bezier(0.32, 0.72, 0, 1)';
  var REDUCE_MOTION = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  function isSpaFile(f) { return TAB_ORDER.indexOf(f) !== -1 || f === 'evento.html'; }
  function spaDepth() { return (history.state && typeof history.state.seevaD === 'number') ? history.state.seevaD : 0; }
  function spaUrlNow() { return window.location.pathname + window.location.search; }

  function spaLoadScript(src) {
    if (spaAssets[src]) return spaAssets[src];
    if (document.querySelector('script[src="' + src + '"]')) return (spaAssets[src] = Promise.resolve());
    spaAssets[src] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src; s.async = false;
      s.onload = function () { resolve(); };
      s.onerror = function () { delete spaAssets[src]; reject(new Error('script ' + src)); };
      document.body.appendChild(s);
    });
    return spaAssets[src];
  }
  function spaLoadCss(href) {
    if (spaAssets[href]) return spaAssets[href];
    if (document.querySelector('link[rel="stylesheet"][href="' + href + '"]')) return (spaAssets[href] = Promise.resolve());
    spaAssets[href] = new Promise(function (resolve) {
      var l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = href;
      l.onload = l.onerror = function () { resolve(); };
      document.head.appendChild(l);
    });
    return spaAssets[href];
  }

  async function spaFetchView(file) {
    if (spaCache[file]) return spaCache[file];
    var res = await fetch(file, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var html = await res.text();
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var screenEl = doc.querySelector('.screen');
    // Lo script della pagina: l'ultimo <script> senza src, figlio diretto di body (esclude data.js/script.js e lo
    // splash di index.html). Se non c'e' (evento.html) e' l'ultimo script con src che non sia uno dei comuni.
    var inline = Array.prototype.slice.call(doc.querySelectorAll('body > script:not([src])'));
    var pageScript = inline.length ? inline[inline.length - 1].textContent : '';
    var srcs = Array.prototype.slice.call(doc.querySelectorAll('body > script[src]')).map(function (s) { return s.getAttribute('src'); })
      .filter(function (s) { return !/^(https?:)?\/\//.test(s) && SPA_STATIC.indexOf(s) === -1; });
    if (!pageScript && srcs.length) {
      var psrc = srcs.pop();
      var pr = await fetch(psrc, { credentials: 'same-origin' });
      if (!pr.ok) throw new Error('HTTP ' + pr.status);
      pageScript = await pr.text();
    }
    var styles = Array.prototype.slice.call(doc.querySelectorAll('head link[rel="stylesheet"]')).map(function (l) { return l.getAttribute('href'); })
      .filter(function (h) { return h && h !== 'style.css' && !/^(https?:)?\/\//.test(h); });
    var extras = '';
    if (file === 'evento.html') {
      Array.prototype.slice.call(doc.body.children).forEach(function (el) {
        if (el.classList.contains('phone') || /^(SCRIPT|STYLE|NAV)$/.test(el.tagName)) return;
        extras += el.outerHTML;
      });
    }
    var titleEl = doc.querySelector('title');
    var data = {
      screenHTML: screenEl ? screenEl.innerHTML : '',
      screenClass: screenEl ? screenEl.className : 'screen',
      pageScript: pageScript,
      shared: srcs,
      styles: styles,
      extras: extras,
      title: titleEl ? titleEl.textContent : document.title
    };
    spaCache[file] = data;
    return data;
  }
  function spaPrepare(file) {
    return spaFetchView(file).then(function (v) {
      return Promise.all(v.styles.map(spaLoadCss).concat(v.shared.map(spaLoadScript))).then(function () { return v; });
    });
  }

  // Tenuto a parte da window.location apposta: popstate scatta DOPO che il browser ha gia' cambiato l'URL, quindi
  // dentro il gestore currentFile() sarebbe gia' la destinazione. Qui c'e' la pagina REALMENTE montata.
  var spaTrackedFile = currentFile();
  var spaTrackedUrl = spaUrlNow();
  var spaTrackedD = spaDepth();
  try { document.documentElement.setAttribute('data-page', spaTrackedFile); } catch (err) { /* ignora */ }
  window.__seevaOnReplace = function () { if (currentFile() === spaTrackedFile) spaTrackedUrl = spaUrlNow(); };

  function spaGhostify(el, phone, top) {
    el.classList.add('spa-ghost');
    el.style.zIndex = top ? '6' : '2';
    el.setAttribute('aria-hidden', 'true');
    try { el.setAttribute('inert', ''); } catch (e) { /* ignora */ }
  }

  function spaAnimate(kind, oldScreen, newScreen, toFile, fromFile, rect) {
    // 30/12 (video di Fil su S25 Ultra): l'effetto "la pagina si allarga/rimpicciolisce nella scheda" mostrava due pagine semitrasparenti sovrapposte (titoli doppi) e partiva dopo un blocco: tolto, resta lo scorrimento semplice.
    rect = null;
    var done = function () { if (oldScreen.__seevaKeep) { oldScreen.classList.remove('spa-ghost'); oldScreen.classList.add('spa-kept'); oldScreen.removeAttribute('aria-hidden'); oldScreen.removeAttribute('inert'); ['zIndex', 'background', 'willChange', 'boxShadow', 'transformOrigin', 'opacity', 'transform'].forEach(function (k) { oldScreen.style[k] = ''; }); } else { try { if (oldScreen.__seevaModalObserver) oldScreen.__seevaModalObserver.disconnect(); } catch (e2) { /* ignora */ } oldScreen.remove(); } ['zIndex', 'background', 'willChange', 'boxShadow', 'transformOrigin'].forEach(function (k) { newScreen.style[k] = ''; }); };
    if (REDUCE_MOTION || !newScreen.animate || kind === 'instant') { done(); return Promise.resolve(); }
    // solo transform e opacity: girano sul compositore, restano fluide anche se il telefono e' impegnato a montare la pagina
    var anims = [];
    var opt = function (d, e) { return { duration: d, easing: e || EASE_PUSH, fill: 'both' }; };
    newScreen.style.willChange = 'transform, opacity'; oldScreen.style.willChange = 'transform, opacity';
    var EXPAND = 'cubic-bezier(0.22, 0.8, 0.2, 1)';
    if (kind === 'push') {
      newScreen.style.zIndex = '4'; newScreen.style.background = 'var(--bg)';
      newScreen.style.boxShadow = '-10px 0 28px rgba(16,20,17,0.14)';
      if (rect && toFile === 'evento.html' && newScreen.offsetWidth) {
        // la scheda toccata "si allarga": la pagina parte grande come la scheda, nel suo punto, e cresce fino a riempire lo schermo
        var pr = newScreen.getBoundingClientRect();
        var sc = Math.min(1, Math.max(0.5, rect.w / newScreen.offsetWidth));
        newScreen.style.transformOrigin = '0 0';
        anims.push(newScreen.animate([
          { transform: 'translate(' + (rect.x - pr.left) + 'px,' + (rect.y - pr.top) + 'px) scale(' + sc + ')', opacity: 0 },
          { transform: 'translate(' + (rect.x - pr.left) * 0.25 + 'px,' + (rect.y - pr.top) * 0.25 + 'px) scale(' + (sc + (1 - sc) * 0.6) + ')', opacity: 1, offset: 0.35 },
          { transform: 'none', opacity: 1 }
        ], opt(400, EXPAND)));
        anims.push(oldScreen.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0.97)', opacity: 0.4 }], opt(400, EXPAND)));
      } else {
        anims.push(newScreen.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], opt(300)));
        anims.push(oldScreen.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(-24%)', opacity: 0.55 }], opt(300)));
      }
    } else if (kind === 'pop') {
      spaGhostify(oldScreen, null, true); newScreen.style.zIndex = '2'; oldScreen.style.background = 'var(--bg)';
      if (rect && fromFile === 'evento.html' && oldScreen.offsetWidth) {
        // la pagina si rimpicciolisce dentro la scheda da cui era partita
        var pr2 = newScreen.getBoundingClientRect();
        var sc2 = Math.min(1, Math.max(0.5, rect.w / oldScreen.offsetWidth));
        oldScreen.style.transformOrigin = '0 0';
        anims.push(oldScreen.animate([
          { transform: 'none', opacity: 1 },
          { transform: 'translate(' + (rect.x - pr2.left) * 0.4 + 'px,' + (rect.y - pr2.top) * 0.4 + 'px) scale(' + (1 - (1 - sc2) * 0.4) + ')', opacity: 1, offset: 0.55 },
          { transform: 'translate(' + (rect.x - pr2.left) + 'px,' + (rect.y - pr2.top) + 'px) scale(' + sc2 + ')', opacity: 0 }
        ], opt(340, 'cubic-bezier(0.4, 0, 0.2, 1)')));
        anims.push(newScreen.animate([{ transform: 'scale(0.97)', opacity: 0.4 }, { transform: 'scale(1)', opacity: 1 }], opt(340, 'cubic-bezier(0.4, 0, 0.2, 1)')));
      } else {
        oldScreen.style.boxShadow = '-10px 0 28px rgba(16,20,17,0.14)';
        anims.push(oldScreen.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(100%)' }], opt(280)));
        anims.push(newScreen.animate([{ transform: 'translateX(-24%)', opacity: 0.55 }, { transform: 'translateX(0)', opacity: 1 }], opt(280)));
      }
    } else { // cambio di voce della barra: "esce la vecchia, poi entra la nuova" (prima si vedevano le due insieme a meta' opacita')
      newScreen.style.zIndex = '4'; newScreen.style.background = 'var(--bg)';
      anims.push(oldScreen.animate([{ opacity: 1 }, { opacity: 0 }], opt(80, 'ease-in')));
      anims.push(newScreen.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 230, delay: 70, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'both' }));
    }
    return Promise.all(anims.map(function (a) { return a.finished.catch(function () { /* annullata */ }); })).then(function () {
      anims.forEach(function (a) { try { a.cancel(); } catch (e) { /* ignora */ } });
      done();
    });
  }

  var spaSnap = {}, spaSnapAcc = null;
  /* PAGINE VIVE (Fil, 2026-12-30): Home ed Eventi, quando le lasci, restano in memoria (nascoste, col timer in pausa) invece di essere distrutte.
     Tornandoci non si rimonta niente: la pagina e' gia' li', con lo scroll e i dati di prima, e riparte l'aggiornamento. */
  var KEEP_ALIVE = ['index.html', 'eventi.html'];
  var spaKept = {};
  function spaKeyOf(u) { var m = String(u || '').match(/([^\/?#]*)(\?[^#]*)?(#.*)?$/); return ((m && m[1]) || 'index.html') + ((m && m[2]) || ''); }
  function spaDisposeKept(key) {
    var k = spaKept[key]; if (!k) return;
    delete spaKept[key];
    try { if (k.unmount) k.unmount(); } catch (err) { /* ignora */ }
    try { k.screen.remove(); } catch (err) { /* ignora */ }
  }
  var spaPendingArgs = null, spaPendingTimer = null;
  async function spaRenderView(targetFile, historyUrl, kind, updateHistory) {
    if (spaBusy) {
      // tocchi rapidi: conta solo l'ULTIMA destinazione (prima ogni tocco restava in coda e le schede continuavano a cambiare per secondi dopo l'ultimo tocco)
      spaPendingArgs = [targetFile, historyUrl, kind, updateHistory];
      if (!spaPendingTimer) {
        spaPendingTimer = window.setTimeout(function tick() {
          if (spaBusy) { spaPendingTimer = window.setTimeout(tick, 40); return; }
          spaPendingTimer = null;
          var a = spaPendingArgs; spaPendingArgs = null;
          if (a) spaRenderView(a[0], a[1], a[2], a[3]);
        }, 40);
      }
      return;
    }
    if (updateHistory === 'replace-tab') {
      var uNow2 = historyUrl.charAt(0) === '/' ? historyUrl : window.location.pathname.replace(/[^\/]*$/, '') + historyUrl;
      if (targetFile === spaTrackedFile && uNow2 === spaTrackedUrl) return;
      updateHistory = 'replace';
    }
    if (updateHistory === true) {
      // gia' li' (il controllo in spaNavigate guarda dati che si aggiornano solo a fine transizione): niente voce doppia in cronologia
      var uNow = historyUrl.charAt(0) === '/' ? historyUrl : window.location.pathname.replace(/[^\/]*$/, '') + historyUrl;
      if (targetFile === spaTrackedFile && uNow === spaTrackedUrl) return;
    }
    spaBusy = true;

    var oldScreen = document.querySelector('.screen');
    var phone = document.querySelector('.phone');
    if (!oldScreen || !phone) { spaBusy = false; window.location.href = historyUrl; return; }

    var targetKey = spaKeyOf(historyUrl);
    var reuse = (spaKept[targetKey] && spaKept[targetKey].file === targetFile && spaKept[targetKey].screen.isConnected) ? spaKept[targetKey] : null;
    var view;
    if (reuse) {
      view = { title: reuse.title };
    } else {
      try {
        view = await spaPrepare(targetFile);
      } catch (err) {
        spaBusy = false;
        window.location.href = historyUrl; // rete assente: meglio una navigazione vera che restare a meta'
        return;
      }
    }

    var fromFile = spaTrackedFile, fromUrl = spaTrackedUrl;
    // foto istantanea di cio' che c'era disegnato (liste gia' pronte): tornando qui non si rivedono le sagome grigie, si parte da quello che c'era e poi si aggiorna in silenzio
    try {
      var snapAcc = (window.SeevaData && SeevaData.getAccount && (SeevaData.getAccount() || {}).id) || '';
      if (spaSnapAcc !== snapAcc) { spaSnap = {}; spaSnapAcc = snapAcc; Object.keys(spaKept).forEach(function (k) { if (spaKept[k].screen !== oldScreen) spaDisposeKept(k); }); }
      var snap = {};
      oldScreen.querySelectorAll('[id]').forEach(function (n) {
        if (typeof n.__seevaHtml === 'string' && n.__seevaHtml.length > 40 && n.querySelector && !n.querySelector('.sk-wrap')) snap[n.id] = n.innerHTML;
      });
      spaSnap[fromFile] = snap;
    } catch (err) { /* ignora */ }
    // ricordo dove ero scorso e quale scheda avevo toccato (serve a tornare nello stesso punto)
    var oldContent = oldScreen.querySelector('.content');
    if (oldContent) { spaScroll[fromUrl] = oldContent.scrollTop; spaScroll['k:' + spaKeyOf(fromUrl)] = oldContent.scrollTop; }
    if (kind === 'push' && spaTapRect) spaCardRect[fromUrl] = spaTapRect;
    var rect = kind === 'push' ? spaTapRect : (kind === 'pop' ? spaCardRect[historyUrl] : null);
    spaTapRect = null;

    var keepOld = false;
    try {
      var um = window.__seevaUnmount;
      if (um && typeof um.pause === 'function' && KEEP_ALIVE.indexOf(fromFile) !== -1) {
        // la pagina che lasci resta viva: timer in pausa, schermata nascosta a fine animazione
        um.pause(); keepOld = true; oldScreen.__seevaKeep = true;
        var oldKey = spaKeyOf(fromUrl);
        if (spaKept[oldKey] && spaKept[oldKey].screen !== oldScreen) spaDisposeKept(oldKey);
        spaKept[oldKey] = { file: fromFile, screen: oldScreen, unmount: um, title: document.title };
        var keys = Object.keys(spaKept);
        if (keys.length > 4) spaDisposeKept(keys[0]);
      } else if (um) { um(); }
    } catch (err) { /* ignora */ }
    window.__seevaUnmount = null;
    var oldExtras = document.getElementById('spa-extras');
    if (oldExtras) oldExtras.remove();
    // pannelli dal basso aperti (Invita/Altro): stanno nel body e non seguono la pagina, vanno tolti
    document.querySelectorAll('body > .ev-sheet').forEach(function (n) { n.remove(); });
    document.documentElement.classList.remove('sheet-open');

    // pagina nuova: un nuovo .screen messo PRIMA di quello vecchio (cosi' getElementById/querySelector trovano il nuovo)
    var newScreen;
    if (reuse) {
      newScreen = reuse.screen;
      delete spaKept[targetKey];
      newScreen.classList.remove('spa-kept', 'spa-ghost', 'ghost-keep-tab', 'ghost-keep-detail');
      newScreen.removeAttribute('aria-hidden'); newScreen.removeAttribute('inert');
    } else {
      newScreen = document.createElement('div');
      newScreen.className = view.screenClass.replace(/\b(slide-[a-z-]+|fade-[a-z-]+|spa-ghost)\b/g, '').trim() || 'screen';
      newScreen.innerHTML = view.screenHTML;
    }
    try {
      var restore = reuse ? null : spaSnap[targetFile];
      if (restore) Object.keys(restore).forEach(function (id) {
        var el = newScreen.querySelector('#' + id);
        if (!el) return;
        el.innerHTML = restore[id];
        el.__seevaHtml = '\u0000restored'; // != da qualunque HTML vero: il primo aggiornamento sara' "silenzioso" e riattachera' i gesti
        el.classList.add('seeva-quiet');
        el.querySelectorAll('.reveal').forEach(function (r) { r.setAttribute('data-reveal-init', '1'); r.classList.add('in-view'); });
      });
    } catch (err) { /* ignora */ }
    oldScreen.classList.remove('slide-in-active', 'slide-in-from-left', 'slide-in-from-right', 'fade-out', 'fade-in-from');
    if (!keepOld) oldScreen.removeAttribute('id');
    if (!keepOld) oldScreen.querySelectorAll('[id]').forEach(function (n) { n.setAttribute('data-ghost-id', n.id); n.removeAttribute('id'); });
    // la pagina che esce mantiene il suo aspetto (la barra in basso si accende/spegne sull'intero telefono e cambiava font/tasti per qualche fotogramma)
    oldScreen.classList.add(ROOT_TABS.indexOf(fromFile) !== -1 ? 'ghost-keep-tab' : 'ghost-keep-detail');
    spaGhostify(oldScreen, phone, false);
    phone.insertBefore(newScreen, oldScreen);

    if (!reuse && view.extras) {
      var ex = document.createElement('div');
      ex.id = 'spa-extras';
      ex.innerHTML = view.extras;
      document.body.appendChild(ex);
    }

    {
      // in ogni passaggio tra schermate niente effetti d'ingresso a puntini sui titoli: si leggevano, poi ripartiva l'effetto (Fil, 30/12). Restano solo al primo caricamento.
      // tornando indietro la pagina riappare com'era: niente effetti d'ingresso (comparsa a puntini, saluto scritto...)
      // la classe resta per tutta la sessione: toglierla dopo un po' faceva RIPARTIRE l'effetto sui titoli gia' visibili
      document.documentElement.classList.add('spa-restore');
    }
    document.title = view.title;
    spaTrackedFile = targetFile;
    try { document.documentElement.setAttribute('data-page', targetFile); } catch (err) { /* ignora */ }
    newScreen.style.touchAction = '';
    var freshContentEl = newScreen.querySelector('.content');
    if (freshContentEl) freshContentEl.style.touchAction = 'pan-y';

    if (updateHistory === 'replace') {
      try { history.replaceState({ seevaSpa: true }, '', historyUrl); } catch (err) { /* ignora */ }
    } else if (updateHistory) {
      try { history.pushState({ seevaSpa: true }, '', historyUrl); } catch (err) { /* ignora */ }
    }
    spaTrackedUrl = spaUrlNow();
    spaTrackedD = spaDepth();

    var navbarEl = document.querySelector('.navbar');
    if (navbarEl) {
      navbarEl.querySelectorAll('.nav-item').forEach(function (n) {
        n.classList.toggle('active', n.getAttribute('href') === targetFile);
      });
    }
    syncTabbar(targetFile);
    window.setTimeout(function () { try { window.dispatchEvent(new Event('seeva:spa-swapped')); } catch (e) { /* ignora */ } }, 30);

    // Rete di sicurezza: se lo script appena montato lancia un errore non gestito nei primi istanti, si ricarica davvero.
    // Gli errori di una pagina GIA' lasciata (codice asincrono rimasto in volo) si ignorano.
    var gen = reuse ? spaGen : ++spaGen;
    if (!reuse) window.__seevaViewGen = gen;
    var mountErrorGuard = function (e) {
      var st = (e && ((e.error && e.error.stack) || (e.reason && e.reason.stack))) || '';
      if (gen !== spaGen) return;
      if (/evento(\.js|-spa)/.test(st) && spaTrackedFile !== 'evento.html') return;
      var m = st.match(/evento-spa-(\d+)/);
      if (m && parseInt(m[1], 10) !== spaGen) return;
      window.location.href = historyUrl;
    };
    if (!reuse) window.addEventListener('error', mountErrorGuard);
    // (solo errori di codice veri: un'operazione di rete fallita (promessa rifiutata) NON deve far ricaricare tutta la pagina: si vedeva un secondo ingresso)
    window.setTimeout(function () {
      window.removeEventListener('error', mountErrorGuard);
    }, 4000);

    try { sessionStorage.setItem('seeva:greeted', '1'); } catch (err) { /* ignora */ } // il saluto non si riscrive a ogni cambio pagina
    // prima parte l'animazione (gira sul compositore), POI si monta la pagina: cosi' il tocco risponde subito
    // anche se il montaggio e' pesante
    var animDone = null;
    if (window.__spaAnimFirst) {
      animDone = spaAnimate(kind, oldScreen, newScreen, targetFile, fromFile, rect);
      await new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); });
    }

    // il montaggio vero e proprio: uno script creato di fresco esegue lo stesso codice di un caricamento vero
    if (reuse) {
      // pagina viva: niente da montare, si riattiva il suo aggiornamento (che fa subito un giro di dati freschi)
      window.__seevaUnmount = reuse.unmount;
      try { if (reuse.unmount && reuse.unmount.resume) reuse.unmount.resume(); } catch (err) { /* ignora */ }
    } else {
      var s = document.createElement('script');
      s.textContent = view.pageScript + '\n//# sourceURL=' + targetFile.replace('.html', '') + '-spa-' + gen + '.js';
      document.body.appendChild(s);
      s.parentNode.removeChild(s);
    }

    if (window.SeevaUI) window.SeevaUI.refresh();
    initTodayDate();
    initAttendanceBadge();
    initHomeInstallPrompt();
    initHomePhotoPrompt();
    bindInternalLinkNavigation(newScreen);
    initBackBtnModalGuard(newScreen);

    // tornando indietro si riparte da dove si era scorso (il contenuto arriva anche dopo: si riprova per un attimo)
    var wantScroll = reuse ? spaScroll['k:' + targetKey] : spaScroll[historyUrl];
    if ((kind === 'pop' || kind === 'instant' || reuse) && wantScroll > 0) {
      var want = wantScroll, tries = 0;
      var restore = function () {
        var c = newScreen.querySelector('.content');
        if (c) c.scrollTop = want;
        if (++tries < 12 && (!c || Math.abs(c.scrollTop - want) > 2)) window.setTimeout(restore, 40);
      };
      restore();
    }

    if (!animDone) animDone = spaAnimate(kind, oldScreen, newScreen, targetFile, fromFile, rect);
    await animDone;
    spaBusy = false;
  }

  /* le altre pagine si preparano in sottofondo appena la pagina e' ferma: il primo passaggio non aspetta la rete.
     Solo HTML e script, nessun dato. */
  (function prefetchViews() {
    if (!isSpaFile(currentFile())) return;
    var run = function () {
      TAB_ORDER.concat(['evento.html']).forEach(function (f, i) {
        if (f === currentFile()) return;
        window.setTimeout(function () { spaPrepare(f).catch(function () { /* ignora */ }); }, i * 150);
      });
    };
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 2500 });
    else window.setTimeout(run, 1200);
  })();

  // pagine "radice": passare tra loro e' una dissolvenza; tutto il resto e' un "vai dentro / torna indietro"
  var ROOT_TABS = ['index.html', 'eventi.html', 'crea.html', 'amici.html'];
  // l'animazione parte SUBITO e la pagina si monta mentre scorre (prima si montava per prima: il tocco sembrava bloccato, poi scattava)
  window.__spaAnimFirst = true;
  function spaKind(fromFile, toFile, back) {
    if (ROOT_TABS.indexOf(fromFile) !== -1 && ROOT_TABS.indexOf(toFile) !== -1) return 'fade';
    return back ? 'pop' : 'push';
  }

  function spaNavigate(historyUrl, targetFile, kind) {
    var url = historyUrl.charAt(0) === '/' ? historyUrl : window.location.pathname.replace(/[^\/]*$/, '') + historyUrl;
    if (targetFile === spaTrackedFile && url === spaTrackedUrl) return;
    // tra le schede della barra (Home/Eventi/Crea/Amici) la cronologia NON cresce: come in ogni app con barra in basso, Indietro da una scheda esce, non rifa' tutte le schede visitate (prima 50 voci dopo un po' di giri)
    return spaRenderView(targetFile, historyUrl, kind, kind === 'fade' ? 'replace-tab' : true);
  }

  /* Per le pagine che devono andare altrove da codice (dopo aver creato/eliminato un evento...):
     stessa transizione dei link, senza ricaricare. */
  window.SeevaNav = {
    go: function (url, replace) {
      var base = baseFile(url);
      if (isSpaFile(currentFile()) && isSpaFile(base)) {
        spaTapRect = null;
        spaRenderView(base, url, spaKind(currentFile(), base, false), replace ? 'replace' : true);
      } else if (replace) { window.location.replace(url); } else { window.location.href = url; }
    },
    // dopo aver eliminato un evento: Home ed Eventi tenute in memoria mostrerebbero ancora quello vecchio, si rimontano da zero
    forget: function (files) {
      try {
        [].concat(files).forEach(function (f) {
          Object.keys(spaKept).filter(function (k) { return k.indexOf(f) === 0; }).forEach(spaDisposeKept);
          delete spaSnap[f];
        });
      } catch (err) { /* ignora */ }
    },
    back: function (fallback) {
      if (spaDepth() > 0 && isSpaFile(currentFile())) history.back();
      else this.go(fallback, true);
    }
  };

  // Indietro/avanti del browser o gesto di Android: la cronologia e' gia' cambiata, si adegua il contenuto.
  // iPhone: il gesto "dal bordo" fa gia' la sua animazione di sistema, la nostra si salta (niente doppia animazione)
  var spaEdgeTouchAt = 0;
  document.addEventListener('touchstart', function (e) {
    try { var t = e.touches && e.touches[0]; if (t && (t.clientX < 28 || t.clientX > window.innerWidth - 28)) spaEdgeTouchAt = Date.now(); } catch (err) { /* ignora */ }
  }, { passive: true, capture: true });
  var SPA_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent || '');

  window.addEventListener('popstate', function () {
    var file = currentFile();
    if (!isSpaFile(file)) return;
    var url = spaUrlNow();
    if (file === spaTrackedFile && url === spaTrackedUrl) return;
    var back = spaDepth() < spaTrackedD;
    var kind = spaKind(spaTrackedFile, file, back);
    if (SPA_IOS && Date.now() - spaEdgeTouchAt < 1200) kind = 'instant';
    spaRenderView(file, url, kind, false);
  });

  /* ---------- 1b. Swipe per cambiare tab (Fil, 2026-07-22) ----------
     Stile WhatsApp: trascina orizzontalmente per passare alla tab prima/
     dopo nella barra in basso, invece di dover per forza toccare l'icona.
     Riusa lo stesso motore di navigazione qui sopra (initPageTransitions):
     non duplica nulla, trova il link <a class="nav-item"> della tab di
     destinazione e ci simula sopra un click vero — stessa animazione,
     stessa direzione, stesso salvataggio in sessionStorage.

     Attivo SOLO sulle 5 tab principali (TAB_ORDER): una pagina di dettaglio
     (evento.html, amico.html...) non ha "una tab prima/dopo" con cui
     confrontarsi, quindi lì semplicemente non si aggancia.

     Limite noto su iPhone: Safari in una scheda normale (non installata
     come app sulla schermata Home) ha un suo gesto di sistema — trascinare
     dal bordo sinistro dello schermo torna indietro nella cronologia — che
     può intercettare un trascinamento partito proprio da lì, prima ancora
     che questo script se ne accorga. Non risolvibile lato JS: capita di
     rado, dato che di solito si trascina dal centro dello schermo, non dal
     millimetro esatto del bordo. */
  var SWIPE_NAV_THRESHOLD = 70;

  /* Legata UNA sola volta, al vero caricamento della pagina (come
     initPageTransitions): .screen e .navbar sono elementi persistenti,
     spaNavigate ne cambia solo il contenuto interno, mai il nodo stesso —
     quindi non serve mai riattaccare questi listener dopo un cambio tab
     (Fil, 2026-07-22: prima lo facevo ad ogni navigazione, che accumulava
     un listener in più ad ogni cambio tab — bug trovato subito in review).
     Per lo stesso motivo curIdx/navItems si ricalcolano ad ogni gesto
     invece che una volta sola qui fuori: dopo uno swipe la tab corrente è
     cambiata, un valore congelato al momento dell'aggancio sarebbe
     sbagliato dal secondo swipe in poi. */
  function initTabSwipeNavigation() {
    if (TAB_ORDER.indexOf(currentFile()) === -1) return;

    var screen = document.querySelector('.screen');
    var navbar = document.querySelector('.navbar');
    if (!screen || !navbar) return;

    // pan-y solo qui (via JS, non nel CSS globale): lo scroll verticale
    // resta libero, si cattura solo il trascinamento orizzontale — senza
    // toccare .screen sulle pagine che non hanno questo gesto (es. il drag
    // orizzontale delle barre giorno in evento.html, che comunque non passa
    // mai da qui: vedi il return sopra).
    screen.style.touchAction = 'pan-y';

    // Fil, 2026-07-22, trovato con un test reale (S25 Ultra): lo swipe
    // funzionava solo partendo dall'header, mai partendo da dentro
    // .content (la parte che scrolla in verticale) — lì il browser
    // continuava a "vincere" lui il tocco per lo scroll nativo nonostante
    // pan-y su .screen e setPointerCapture più sotto. .content è DAVVERO
    // scrollabile (overflow-y:auto), a differenza di .screen che non lo è
    // mai direttamente: serve pan-y anche qui, sull'elemento vero e
    // proprio dove parte il tocco — stesso principio già usato per le
    // card di Home (.card-swipe-wrap .card { touch-action: pan-y } in
    // style.css, impostato DIRETTAMENTE sulla card, non solo su un
    // antenato), che infatti funziona.
    var contentEl = screen.querySelector('.content');
    if (contentEl) contentEl.style.touchAction = 'pan-y';

    var startX = 0, startY = 0, tracking = false, decided = false, isHorizontal = false;
    var startedOnCard = false, startedOnOpenCard = false;

    screen.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // Fil, 2026-07-22: non si esclude più a priori un tocco partito su
      // una card di Home — da quando il cestino si apre verso destra
      // (initSwipeToRemove qui sotto), i due gesti si distinguono per
      // verso: sinistra su una card CHIUSA è "mio" (cambio tab), destra è
      // sempre della card (apre il cestino), e su una card già APERTA
      // resta sempre sua qualunque verso (per poterla richiudere
      // trascinando). Registro qui in che caso siamo, mi serve al momento
      // di decidere più sotto.
      var cardWrap = e.target.closest('.card-swipe-wrap');
      startedOnCard = !!cardWrap;
      startedOnOpenCard = !!(cardWrap && cardWrap.querySelector('.card[data-swipe-open="1"]'));
      startX = e.clientX;
      startY = e.clientY;
      tracking = true;
      decided = false;
      isHorizontal = false;
    });

    screen.addEventListener('pointermove', function (e) {
      if (!tracking) return;
      var dx = e.clientX - startX;
      var dy = e.clientY - startY;
      if (!decided) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        decided = true;
        // Fil, 2026-07-22, trovato in review dopo un test reale (S25
        // Ultra): il moltiplicatore *1.5 chiedeva un trascinamento quasi
        // perfettamente dritto, che un vero dito raramente fa — lo swipe
        // sembrava semplicemente "non funzionare". Stessa soglia (nessun
        // moltiplicatore, solo "più orizzontale che verticale") già usata
        // dallo swipe-per-rimuovere le card qui sotto, che invece funziona.
        isHorizontal = Math.abs(dx) > Math.abs(dy);
        if (!isHorizontal) { tracking = false; return; }
        // Su una card: destra è sempre sua (apre/aggiusta il cestino);
        // sinistra resta sua SOLO se era già aperta (per poterla
        // richiudere trascinando) — sinistra su una card chiusa è invece
        // il cambio tab, prosegue normalmente qui sotto.
        if (startedOnCard && (dx > 0 || startedOnOpenCard)) { tracking = false; return; }
        // Fil, 2026-07-22, trovato in review: mancava rispetto allo
        // swipe-per-rimuovere le card (che invece funzionava) — senza,
        // .content sotto (che scrolla in verticale) può competere per lo
        // stesso tocco e "vincerlo" prima ancora che isHorizontal scatti
        // davvero, specie se il dito non parte perfettamente dritto.
        // setPointerCapture dice al telefono "questo trascinamento è mio".
        try { screen.setPointerCapture(e.pointerId); } catch (err) { /* ignora */ }
      }
      if (!isHorizontal) return;
      e.preventDefault();
    });

    function endSwipe(e) {
      if (!tracking) return;
      tracking = false;
      if (!decided || !isHorizontal) return;
      var dx = e.clientX - startX;
      if (Math.abs(dx) < SWIPE_NAV_THRESHOLD) return;

      var curIdx = TAB_ORDER.indexOf(currentFile());
      if (curIdx === -1) return; // uscito dalle 5 tab (es. via popstate verso una pagina di dettaglio)
      var targetIdx = dx < 0 ? curIdx + 1 : curIdx - 1; // sinistra: avanti; destra: indietro
      if (targetIdx < 0 || targetIdx >= TAB_ORDER.length) return;
      var targetLink = navbar.querySelector('.nav-item[href="' + TAB_ORDER[targetIdx] + '"]');
      if (targetLink) targetLink.click();
    }

    screen.addEventListener('pointerup', endSwipe);
    screen.addEventListener('pointercancel', function () { tracking = false; });
  }

  /* ---------- 2. Effetto ripple ---------- */
  function initRipples() {
    var selector = '.card, .primary-btn, .chip, .pill, .nav-item .icon, .settings-row, .bell, .back-btn, .add-date-btn, .repeat-btn, .remove-date, .home-tile, .info-tile.is-clickable, .who-coming-tile';

    document.querySelectorAll(selector).forEach(function (el) {
      // evita di ricollegare il listener se l'elemento era gia' stato inizializzato
      // (serve perche' questa funzione viene richiamata anche su contenuto aggiunto dopo il caricamento)
      if (el.dataset.rippleInit) return;
      el.dataset.rippleInit = '1';

      el.addEventListener('click', function (e) {
        var rect = el.getBoundingClientRect();
        var ripple = document.createElement('span');
        var size = Math.max(rect.width, rect.height) * 1.4;

        ripple.className = 'ripple';
        ripple.style.width = ripple.style.height = size + 'px';
        ripple.style.left = (e.clientX - rect.left - size / 2) + 'px';
        ripple.style.top = (e.clientY - rect.top - size / 2) + 'px';

        el.appendChild(ripple);
        ripple.addEventListener('animationend', function () {
          ripple.remove();
        });
      });
    });
  }

  /* ---------- 3. Barre di progresso + numeri animati ---------- */
  function animateCount(el, target, duration) {
    var start = 0;
    var startTime = null;

    function step(timestamp) {
      if (!startTime) startTime = timestamp;
      var progress = Math.min((timestamp - startTime) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
      var value = Math.round(start + (target - start) * eased);
      el.textContent = value;

      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        el.textContent = target;
      }
    }
    window.requestAnimationFrame(step);
  }

  function initProgressBars() {
    document.querySelectorAll('.progress-fill[data-progress]').forEach(function (fill) {
      // idem: non rianimare due volte una barra gia' processata
      if (fill.dataset.progressInit) return;
      fill.dataset.progressInit = '1';

      var target = fill.getAttribute('data-progress');
      var color = fill.getAttribute('data-color');

      fill.style.width = '0%';
      if (color) fill.style.background = color;

      var row = fill.closest('.progress-row');
      var countEl = row ? row.querySelector('.count-up') : null;
      var countTarget = countEl ? parseInt(countEl.getAttribute('data-target'), 10) : null;

      window.setTimeout(function () {
        fill.style.width = target + '%';
        if (countEl && !isNaN(countTarget)) {
          animateCount(countEl, countTarget, 900);
        }
      }, 300);
    });
  }

  /* ---------- 4. Reveal a scorrimento (IntersectionObserver) ----------
     IMPORTANTE: questa funzione viene richiamata ogni volta che una pagina
     genera contenuto dinamicamente (liste eventi, liste amici...), non solo
     al caricamento iniziale. Senza il filtro ":not([data-reveal-init])" le card
     create dopo il DOMContentLoaded (es. dopo una chiamata a Supabase) non
     venivano mai osservate e restavano invisibili per sempre (opacity:0),
     pur essendo presenti e cliccabili nel DOM. */
  function initScrollReveal() {
    var items = document.querySelectorAll('.reveal:not([data-reveal-init])');
    if (!items.length) return;

    if (!('IntersectionObserver' in window)) {
      items.forEach(function (el) {
        el.setAttribute('data-reveal-init', '1');
        el.classList.add('in-view');
      });
      return;
    }

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          var el = entry.target;
          var delay = parseInt(el.getAttribute('data-delay') || '0', 10);
          window.setTimeout(function () {
            el.classList.add('in-view');
          }, delay);
          observer.unobserve(el);
        }
      });
    }, { threshold: 0.15 });

    items.forEach(function (el, i) {
      el.setAttribute('data-reveal-init', '1');
      el.setAttribute('data-delay', Math.min(i, 5) * 40); // 2026-10-24: era 70
      observer.observe(el);
    });
  }

  /* ---------- 5. Confetti per eventi confermati ---------- */
  function burstConfetti(originEl) {
    var phone = document.querySelector('.phone');
    if (!phone) return;

    var canvas = document.createElement('canvas');
    canvas.className = 'confetti-canvas';
    var rect = phone.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
    phone.appendChild(canvas);

    var ctx = canvas.getContext('2d');
    var colors = ['#3F7D5C', '#2B5E44', '#E3A82B', '#6DB88E', '#101411'];

    var originRect = originEl ? originEl.getBoundingClientRect() : rect;
    var originX = originRect.left - rect.left + originRect.width / 2;
    var originY = originRect.top - rect.top + 10;

    var particles = [];
    for (var i = 0; i < 40; i++) {
      particles.push({
        x: originX,
        y: originY,
        vx: (Math.random() - 0.5) * 6,
        vy: Math.random() * -6 - 2,
        size: Math.random() * 6 + 4,
        color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * 360,
        rotSpeed: (Math.random() - 0.5) * 12,
        gravity: 0.25
      });
    }

    var start = null;
    function frame(timestamp) {
      if (!start) start = timestamp;
      var elapsed = timestamp - start;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach(function (p) {
        p.vy += p.gravity;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.rotSpeed;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation * Math.PI / 180);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      });

      if (elapsed < 1600) {
        window.requestAnimationFrame(frame);
      } else {
        canvas.remove();
      }
    }
    window.requestAnimationFrame(frame);
  }

  // Fil, 2026-07-19: "vedo i coriandoli ogni volta che cambio pagina" — il
  // controllo precedente (data-confetti-init sull'elemento DOM del badge)
  // non bastava perché ogni pagina ricostruisce il DOM da zero a ogni
  // render/navigazione: un badge "confermato" nuovo di zecca non ha mai
  // quell'attributo, quindi i coriandoli ripartivano su ogni pagina che
  // mostra quell'evento (Home, elenco eventi, dettaglio...). Ora si ricorda
  // per device, evento per evento, se li ha già visti: festeggia una volta
  // sola nella vita di quell'evento, non a ogni caricamento di pagina.
  var CONFETTI_SHOWN_KEY = 'seeva:confettiShown';

  function hasShownConfetti(eventId) {
    try {
      var raw = localStorage.getItem(CONFETTI_SHOWN_KEY);
      var shown = raw ? JSON.parse(raw) : [];
      return shown.indexOf(eventId) !== -1;
    } catch (err) { return false; }
  }

  function markConfettiShown(eventId) {
    try {
      var raw = localStorage.getItem(CONFETTI_SHOWN_KEY);
      var shown = raw ? JSON.parse(raw) : [];
      if (shown.indexOf(eventId) === -1) {
        shown.push(eventId);
        if (shown.length > 200) shown = shown.slice(shown.length - 200); // non deve crescere all'infinito
        localStorage.setItem(CONFETTI_SHOWN_KEY, JSON.stringify(shown));
      }
    } catch (err) { /* ignora: nel peggiore dei casi i coriandoli si rivedono */ }
  }

  function initConfetti() {
    var doneBadges = document.querySelectorAll('.badge.done[data-event-id]:not([data-confetti-init])');
    if (!doneBadges.length) return;

    doneBadges.forEach(function (b) { b.setAttribute('data-confetti-init', '1'); });

    // Il primo badge "confermato" di un evento MAI festeggiato prima su
    // questo device, per non esagerare anche quando ce n'è più di uno in
    // pagina (es. Home con più eventi confermati insieme).
    var toCelebrate = null;
    for (var i = 0; i < doneBadges.length; i++) {
      var eventId = doneBadges[i].getAttribute('data-event-id');
      if (eventId && !hasShownConfetti(eventId)) {
        toCelebrate = doneBadges[i];
        markConfettiShown(eventId);
        break;
      }
    }
    if (!toCelebrate) return;

    // Piccolo ritardo per farlo partire dopo l'entrata della card
    window.setTimeout(function () {
      burstConfetti(toCelebrate);
    }, 700);
  }

  /* ---------- 7. Data di oggi nell'header della Home ---------- */
  function initTodayDate() {
    var el = document.getElementById('todayDate');
    if (!el) return;

    try {
      var formatted = new Date().toLocaleDateString(window.SeevaI18n ? SeevaI18n.locale() : 'it-IT', { day: 'numeric', month: 'long' });
      el.textContent = t('Oggi, {date}', { date: formatted });
    } catch (err) {
      el.textContent = 'Oggi';
    }
  }

  /* ---------- 8. Badge presenza ----------
     Chi ha un account vede una frase calcolata sulle sue presenze vere agli
     ultimi eventi già conclusi (confermati o passati) a cui ha partecipato:
     "presente" vuol dire che, tra i giorni proposti, era disponibile proprio
     per quello poi confermato (bestOption) — è l'unico modo che abbiamo per
     dedurre "c'eri davvero", dato che l'app non fa un check-in reale.
     Chi non ha ancora un account non ha nessuna storia da mostrare: vede
     invece una frase buffa/ironica (scelta a caso ad ogni visita) che lo
     invita a registrarsi — cliccarla porta dritto al profilo. */
  var GUEST_ATTENDANCE_PHRASES = [
    '🕵️ Ospite misterioso: nessuno sa se ci sei mai stato',
    '👻 Account fantasma: 0 eventi, 0 gloria',
    '🎭 Stai partecipando in incognito',
    '🔮 La tua fama è ancora tutta da scrivere',
    '🍕 Ospite di passaggio: registrati e diventa leggenda'
  ];

  function showGuestAttendanceBadge(el) {
    el.textContent = GUEST_ATTENDANCE_PHRASES[Math.floor(Math.random() * GUEST_ATTENDANCE_PHRASES.length)];
    el.style.cursor = 'pointer';
    el.addEventListener('click', function () {
      window.location.href = 'profilo.html';
    });
  }

  async function showRealAttendanceBadge(el) {
    var guestName = SeevaData.getGuestName() || '';
    if (!guestName) return;
    var lower = guestName.toLowerCase();

    var events;
    try {
      events = await SeevaData.getEvents();
    } catch (err) {
      return;
    }
    // Per "presente agli ultimi eventi" servono anche quelli vecchi
    // (2026-10-05: non più nella lista normale). Restano sul telefono 6 ore.
    var recentForStats = events;
    try {
      if (SeevaData.getArchivedEvents) {
        var ids = events.map(function (e) { return e.id; });
        var archived = await SeevaData.getArchivedEvents();
        recentForStats = events.concat(archived.filter(function (e) { return ids.indexOf(e.id) === -1; }));
      }
    } catch (err) { /* ignora: statistica solo sugli eventi recenti */ }

    // Prossimo evento confermato ancora da vivere (Fil, 2026-08-24): alternato
    // a rotazione con la frase presenza qui sotto (vedi startBadgeRotation),
    // stesso array di eventi già scaricato qui, nessuna richiesta in più.
    // Nuova Home (2026-10-04): il prossimo evento della TUA agenda (ci sei,
    // forse o organizzi tu), stessa regola della riga "Il prossimo".
    var upcomingItem = SeevaData.classifyMyEvents ? SeevaData.classifyMyEvents(events).next : null;
    var reminderText = upcomingItem
      ? '📅 ' + upcomingItem.event.name + ' ' + SeevaData.daysUntilLabel(upcomingItem.dateISO)
      : null;

    // solo eventi davvero conclusi (confermati o passati), e solo quelli a cui
    // hai risposto in qualche modo (anche "non ci sono mai": conta come assenza,
    // non va escluso, altrimenti la statistica premierebbe chi ignora l'invito)
    var attended = recentForStats
      .map(function (e) { return { event: e, info: SeevaData.computeEventStatus(e) }; })
      .filter(function (x) { return x.info.status === 'done' || x.info.status === 'passato'; })
      // un evento confermato ma ancora da vivere non conta come "presente" (2026-12-28: a un account nuovo
      // compariva "Presente all'ultimo evento" per l'evento appena creato)
      .filter(function (x) {
        if (x.info.status === 'passato') return true;
        var d = new Date(), todayISO = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        return !!(x.info.bestOption && x.info.bestOption.dateISO && x.info.bestOption.dateISO < todayISO);
      })
      .filter(function (x) {
        return (x.event.participants || []).some(function (p) { return p.name.toLowerCase() === lower; });
      });

    // i più recenti prima (le date ISO si ordinano bene anche come stringhe)
    attended.sort(function (a, b) {
      var va = a.info.bestOption ? a.info.bestOption.dateISO : '';
      var vb = b.info.bestOption ? b.info.bestOption.dateISO : '';
      return vb.localeCompare(va);
    });

    var recent = attended.slice(0, 5);
    if (!recent.length) {
      var noRecentPhrase = '✨ Qui vedrai a quanti eventi partecipi';
      el.textContent = noRecentPhrase;
      explainAttendanceBadge(el);
      startBadgeRotation(el, noRecentPhrase, reminderText);
      return;
    }

    var presentCount = recent.filter(function (x) {
      var participant = (x.event.participants || []).filter(function (p) { return p.name.toLowerCase() === lower; })[0];
      var ids = participant ? (participant.availableDateOptionIds || []) : [];
      return x.info.bestOption && ids.indexOf(x.info.bestOption.id) !== -1;
    }).length;

    var total = recent.length;
    var ratio = presentCount / total;
    var phrase;
    if (ratio === 1) {
      phrase = total === 1 ? t('🔥 Presente all\'ultimo evento') : t('🔥 Presente a tutti gli ultimi {n} eventi', { n: total });
    } else if (ratio === 0) {
      phrase = total === 1 ? t('👻 Assente all\'ultimo evento') : t('👻 Assente agli ultimi {n} eventi', { n: total });
    } else if (ratio >= 0.7) {
      phrase = t('🌟 Presente a {a} eventi su {b}', { a: presentCount, b: total }); // era "L'anima della compagnia", non si capiva (2026-11-05)
    } else if (ratio >= 0.4) {
      phrase = t('🎉 Presente a {a} eventi su {b}', { a: presentCount, b: total });
    } else {
      phrase = '📉 Presenze in calo ultimamente...';
    }
    el.textContent = phrase;
    explainAttendanceBadge(el);
    startBadgeRotation(el, phrase, reminderText);
  }

  /* Ondata 1 (2026-12-27): il badge "Presente a tutti gli ultimi eventi" non
     si capisce al primo sguardo. Toccandolo, una riga lo spiega (non quando e'
     occupato dall'invito a installare o dalla foto). */
  function explainAttendanceBadge(el) {
    el.style.cursor = 'pointer';
    el.onclick = function () {
      if (el.classList.contains('attendance-badge--install') || el.classList.contains('attendance-badge--photo')) return;
      showToast(t('Conta a quanti degli ultimi eventi hai risposto «Ci sono».'));
    };
  }

  /* ---------- rotazione frase presenza / promemoria prossimo evento ----------
     Fil, 2026-08-24: "metterei anche a rotazione le solite frasi e un
     promemoria di quando hai il prossimo evento confermato" — alternate ogni
     4.5s con un fade, SOLO se c'è davvero un promemoria da mostrare (altrimenti
     resta ferma la frase presenza di sempre, come prima di questa modifica).
     Si ferma da sola (niente overwrite) se nel frattempo il badge è occupato
     da un flash di notifica o dall'invito a installare — quei due vincono
     sempre, la rotazione aspetta il giro dopo. */
  var badgeRotationTimer = null;
  var badgeRotationShowingAlt = false;

  function stopBadgeRotation() {
    if (badgeRotationTimer) { clearInterval(badgeRotationTimer); badgeRotationTimer = null; }
    badgeRotationShowingAlt = false;
  }

  function startBadgeRotation(el, baseText, altText) {
    stopBadgeRotation();
    if (!altText) return;

    badgeRotationTimer = setInterval(function () {
      var badge = document.getElementById('attendanceBadge');
      if (!badge) { stopBadgeRotation(); return; }
      if (attendanceFlashTimer || badge.classList.contains('attendance-badge--install') || badge.classList.contains('attendance-badge--photo')) return;

      badge.style.opacity = '0';
      window.setTimeout(function () {
        var badge2 = document.getElementById('attendanceBadge');
        if (!badge2) return;
        badgeRotationShowingAlt = !badgeRotationShowingAlt;
        badge2.textContent = badgeRotationShowingAlt ? altText : baseText;
        badge2.style.opacity = '';
      }, 220);
    }, 4500);
  }

  function initAttendanceBadge() {
    // Fermata subito, non dopo il controllo qui sotto: richiamata su OGNI
    // cambio tab (vedi il commento "richiamarle sempre" più sopra), anche
    // quando si lascia Home per un'altra pagina — senza fermarla qui la
    // rotazione avviata lì continuerebbe a girare a vuoto in background
    // finché non si autoestingue da sola al giro successivo.
    stopBadgeRotation();

    var el = document.getElementById('attendanceBadge');
    if (!el || typeof SeevaData === 'undefined') return;

    if (!SeevaData.hasAccount()) {
      showGuestAttendanceBadge(el);
      return;
    }

    showRealAttendanceBadge(el);
  }

  /* Quando arriva una notifica nuova mentre sei sulla Home (Fil, 2026-08-24),
     il badge presenza la mostra un attimo al posto della solita frase:
     "si ingrandisce con un'animazione e torna come prima da solo dopo 5
     secondi". Chiamata da index.html (che sa quando refreshHome trova una
     notifica più recente di quella vista l'ultima volta) via
     window.SeevaUI.flashAttendanceBadge(testo). */
  var attendanceFlashTimer = null;
  var attendanceFlashOriginal = null;

  function flashAttendanceBadge(rawText) {
    var el = document.getElementById('attendanceBadge');
    if (!el) return;

    // rawText è HTML già pronto (es. "<b>Nome</b> è confermato!", vedi
    // SeevaData.buildNotifications): un <div> di scarto per estrarre solo il
    // testo, senza tag e con le entity già decodificate, senza reinserirlo
    // mai nel documento (nessun rischio, non è mai letto come markup).
    var tmp = document.createElement('div');
    tmp.innerHTML = rawText;
    var text = (tmp.textContent || '').trim();
    if (!text) return;

    if (attendanceFlashTimer) {
      clearTimeout(attendanceFlashTimer);
    } else {
      // Solo la prima volta che il badge "vero" viene coperto: salvato per
      // ripristinarlo dopo. Se arriva un'altra notifica mentre il badge sta
      // ancora mostrando la precedente, non risalvare — sovrascriverebbe
      // l'originale con la notifica appena mostrata.
      attendanceFlashOriginal = el.textContent;
    }

    el.textContent = text;
    el.classList.add('attendance-badge--flash');

    attendanceFlashTimer = setTimeout(function () {
      attendanceFlashTimer = null;
      el.classList.remove('attendance-badge--flash');
      el.textContent = attendanceFlashOriginal;
      attendanceFlashOriginal = null;
    }, 5000);
  }

  /* Notifica nuova mentre sei su una schermata diversa dalla Home (Fil,
     2026-08-24): la Home ha già il suo modo di segnalarlo (il badge
     presenza qui sopra), altrove scende dall'alto una bolla col testo, poi
     risale da sola dopo 4s. Polling indipendente da quello di ogni singola
     pagina (stesso SeevaData.startAutoRefresh, 30s) — parte una volta sola
     al vero caricamento e sopravvive ai cambi tab SPA, dato che script.js
     non viene mai ricaricato in quel caso (solo .screen). */
  var globalNotifLastKey = null;
  var globalNotifInitialized = false;

  function showGlobalNotifBanner(rawText) {
    var phone = document.querySelector('.phone');
    if (!phone || !rawText) return;

    // Stesso trattamento di flashAttendanceBadge: rawText è HTML già pronto
    // (SeevaData.buildNotifications), un <div> di scarto per estrarne solo
    // il testo, mai reinserito nel documento.
    var tmp = document.createElement('div');
    tmp.innerHTML = rawText;
    var text = (tmp.textContent || '').trim();
    if (!text) return;

    var banner = document.createElement('a');
    banner.className = 'notif-banner';
    banner.href = 'notifiche.html';
    banner.innerHTML = '<span class="notif-banner-dot">' + SeevaIco('bell', 16) + '</span><span class="notif-banner-text"></span>';
    banner.querySelector('.notif-banner-text').textContent = text;
    phone.appendChild(banner);
    // Aggancia anche questo <a> appena creato alla navigazione SPA (senza,
    // il tap ricaricherebbe la pagina invece di scorrere come tab normale).
    bindInternalLinkNavigation();

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        banner.classList.add('show');
      });
    });

    window.setTimeout(function () {
      banner.classList.remove('show');
      window.setTimeout(function () { banner.remove(); }, 320);
    }, 4000);
  }

  async function checkGlobalNotifications() {
    if (typeof SeevaData === 'undefined') return;
    var guestName = SeevaData.getGuestName() || '';
    if (!guestName) return; // ospite senza nome: niente notifiche da controllare

    try {
      var events = await SeevaData.getEvents();
      var eventNotices = [];
      try { eventNotices = await SeevaData.getEventNotices(guestName); } catch (err) { /* ignora */ }

      var notifications = SeevaData.buildNotifications(events, eventNotices, guestName.toLowerCase());
      var newest = notifications[0];
      var newestKey = newest ? [newest.time, newest.eventId, newest.icon].join('|') : null;

      if (!globalNotifInitialized) {
        // Primo giro (pagina appena aperta): notifications contiene tutta la
        // storia pregressa, memorizziamo solo la più recente senza mostrare
        // nulla — altrimenti la bolla scenderebbe ad ogni apertura dell'app
        // anche per notifiche vecchie.
        globalNotifInitialized = true;
        globalNotifLastKey = newestKey;
        return;
      }
      if (!newestKey || newestKey === globalNotifLastKey) return;
      globalNotifLastKey = newestKey;

      if (currentFile() === 'index.html') return; // lì ci pensa già il badge presenza
      showGlobalNotifBanner(newest.text);
    } catch (err) { /* ignora: mai rompere la pagina per una notifica */ }
  }

  function initGlobalNotifWatcher() {
    if (window.__seevaGlobalNotifWatcherStarted) return;
    window.__seevaGlobalNotifWatcherStarted = true;
    checkGlobalNotifications();
    SeevaData.startAutoRefresh(checkGlobalNotifications);
  }

  /* ---------- "hai l'app installata, aprila da lì" ----------
     Fil, 2026-09-05: su Android il capture_links del manifest già fa
     riaprire l'app installata da sola quando si clicca un link — qui serve
     solo per iOS/Safari, dove non esiste alcun modo (né per il sistema né
     per JS) di rilanciare automaticamente una PWA installata da un tab
     normale: il massimo possibile è avvisare chi ha già l'app (vedi
     INSTALLED_FLAG_KEY qui sopra) che conviene aprire l'evento da lì invece
     che continuare nel browser. Stessa bolla/animazione del banner
     notifiche (showGlobalNotifBanner), mostrata solo sulle pagine che si
     raggiungono davvero da un link condiviso (evento.html, amico.html) —
     sulle 5 tab principali non avrebbe senso, ci si arriva quasi sempre già
     dentro l'app o dalla Home del browser normale. */
  function initOpenInAppBanner() {
    if (isAppInstalled()) return; // siamo già dentro l'app: nulla da proporre
    if (useAppStoreInvite()) return; // iPhone/iPad: ora c'è l'app sullo store, non la web app in Home

    var page = currentFile();
    if (page !== 'evento.html' && page !== 'amico.html') return;

    var installed = false;
    try { installed = localStorage.getItem(INSTALLED_FLAG_KEY) === '1'; } catch (err) { /* ignora */ }
    if (!installed) return;

    var phone = document.querySelector('.phone');
    if (!phone) return;

    var banner = document.createElement('div');
    banner.className = 'notif-banner';
    banner.innerHTML = '<span class="notif-banner-dot">📲</span><span class="notif-banner-text">Hai seeva installata: aprila dalla schermata Home</span>';
    phone.appendChild(banner);

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        banner.classList.add('show');
      });
    });

    window.setTimeout(function () {
      banner.classList.remove('show');
      window.setTimeout(function () { banner.remove(); }, 320);
    }, 5000);
  }

  /* ---------- 6. Chip: piccolo "pop" alla selezione ---------- */
  function initChipPop() {
    document.querySelectorAll('.chip').forEach(function (chip) {
      if (chip.dataset.chipPopInit) return;
      chip.dataset.chipPopInit = '1';

      chip.addEventListener('click', function () {
        chip.classList.add('pop');
        window.setTimeout(function () {
          chip.classList.remove('pop');
        }, 260);
      });
    });
  }

  /* ---------- 9.6 Popup dal basso (toast) ----------
     Usato ad esempio da amico.html: dopo aver confermato un invito, invece di
     restare sulla pagina invito rimbalza subito sulla Home, e qui appare questo
     popup con "Sei stato aggiunto come Marco alla lista di Fil", che sparisce
     da solo dopo qualche secondo.
     Il messaggio passa da una pagina all'altra tramite sessionStorage (visto che
     nel frattempo c'e' una navigazione vera): chi vuole mostrare un toast dopo
     aver mandato l'utente altrove chiama solo sessionStorage.setItem(TOAST_KEY, msg)
     prima di cambiare pagina; initPendingToast() (chiamata ad ogni caricamento)
     lo trova, lo consuma e lo mostra una volta sola. */
  var TOAST_KEY = 'seeva:toast';

  function showToast(message, onTap) {
    var phone = document.querySelector('.phone');
    if (!phone || !message) return;

    var toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    if (typeof onTap === 'function') {
      toast.classList.add('is-tappable');
      toast.addEventListener('click', function () { toast.remove(); onTap(); });
    }
    phone.appendChild(toast);

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        toast.classList.add('show');
      });
    });

    window.setTimeout(function () {
      toast.classList.remove('show');
      window.setTimeout(function () { toast.remove(); }, 320);
    }, 3200);
  }

  function initPendingToast() {
    var message;
    try {
      message = sessionStorage.getItem(TOAST_KEY);
      if (message) sessionStorage.removeItem(TOAST_KEY);
    } catch (err) {
      return;
    }
    if (message) showToast(message);
  }

  /* ---------- 9. Aggancio per contenuto dinamico ----------
     Le pagine (amici.html, eventi.html, index.html, profilo.html, evento.html)
     generano card/liste DOPO il caricamento iniziale (quando arrivano i dati
     da Supabase). Vanno richiamate qui le stesse inizializzazioni di animazione,
     altrimenti quel contenuto resta invisibile o senza le interazioni (ripple,
     barre di progresso, reveal...). Ogni funzione qui sopra e' scritta per essere
     "idempotente": si puo' richiamare piu' volte senza ridoppiare listener o rianimare
     due volte lo stesso elemento. */
  function refreshDynamicContent() {
    initRipples();
    initProgressBars();
    initScrollReveal();
    initConfetti();
    initChipPop();
    initRepeatShortcuts();
    initSwipeToRemove();
  }

  /* ---------- scorciatoia "Ripeti" sulla card di un evento annullato ----------
     Fil, 2026-07-10: prima "Ripeti questo evento" viveva solo dentro il
     dettaglio (evento.html); questo bottone compare direttamente sulla card
     in Home/Eventi/Profilo (vedi SeevaData.renderEventCardHTML) per chi
     l'ha organizzato. La card è un <a> che punta al dettaglio: preventDefault
     + stopPropagation fermano quel click prima che apra l'evento, poi si
     ricostruisce la stessa bozza che usava il bottone dentro evento.html e
     si passa a crea.html. */
  function initRepeatShortcuts() {
    document.querySelectorAll('[data-repeat-event]:not([data-repeat-init])').forEach(function (btn) {
      btn.setAttribute('data-repeat-init', '1');

      btn.addEventListener('click', async function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (!window.SeevaData) return;

        var eventId = btn.getAttribute('data-repeat-event');
        // 2026-10-26: nelle righe compatte di Profilo/passati.html "Ripeti"
        // è solo un'icona (data-repeat-icon): niente "Preparo..." al posto
        // del disegno, gira l'icona (classe is-busy in style.css).
        var isIcon = btn.hasAttribute('data-repeat-icon');
        if (isIcon && btn.classList.contains('is-busy')) return;
        var originalText = isIcon ? null : btn.textContent;
        function restoreBtn() { if (isIcon) btn.classList.remove('is-busy'); else btn.textContent = originalText; }
        if (isIcon) btn.classList.add('is-busy'); else btn.textContent = 'Preparo...';

        var ev;
        try {
          ev = await SeevaData.getEventById(eventId);
        } catch (err) {
          restoreBtn();
          return;
        }
        if (!ev) { restoreBtn(); return; }

        // Fil, 2026-07-21, bug trovato in review: con un evento a più
        // location (vedi resolveEventLocation in data.js) ev.locationAddress
        // resta vuoto per design (la location "vera" vive in
        // ev.locationOptions), quindi "Ripeti" da qui perdeva la location in
        // silenzio. Stessa funzione già usata dentro evento.html per lo
        // stesso bottone.
        var repeatLocation = SeevaData.resolveEventLocation(ev);
        var repeatDraft = {
          eventName: ev.name,
          description: ev.description,
          locationValue: repeatLocation.address || '',
          selectedLocation: {
            address: repeatLocation.address || null,
            placeId: repeatLocation.placeId || null,
            lat: (repeatLocation.lat === undefined) ? null : repeatLocation.lat,
            lng: (repeatLocation.lng === undefined) ? null : repeatLocation.lng
          },
          carriedPhotoUrl: ev.photoUrl || null,
          eventTimeValue: ev.eventTime ? ev.eventTime.slice(0, 5) : '',
          currentStep: 1
        };
        try {
          sessionStorage.setItem('seeva:eventDraft', JSON.stringify(repeatDraft));
          sessionStorage.setItem('cs-nav-direction', 'forward');
        } catch (err) { /* ignora: nel peggiore dei casi si riparte da un form vuoto */ }

        window.location.href = 'crea.html';
      });
    });
  }

  /* ---------- swipe per rimuovere una card dalla Home ----------
     Fil, 2026-07-20: stessa azione del bottone "Rimuovi dalla home" nel
     menu ⋮ di evento.html (SeevaData.removeEventFromHome), raggiungibile
     anche trascinando la card — solo qui, vedi opts.swipeToRemove in
     SeevaData.renderEventCardHTML/index.html. Pointer Events (non touch/
     mouse separati): un solo set di listener funziona sia col dito che col
     mouse. touch-action:pan-y in style.css lascia lo scroll verticale della
     lista al browser, si cattura solo il trascinamento orizzontale.

     Fil, 2026-07-22: verso invertito, da sinistra a DESTRA — trascinare
     verso sinistra è anche il gesto per passare alla tab successiva (vedi
     initTabSwipeNavigation più sopra), i due si confondevano proprio qui
     in Home, l'unica pagina con entrambi i gesti attivi. SWIPE_OPEN_X
     positivo invece che negativo, stesso principio del resto sotto. */
  var SWIPE_OPEN_X = 76; // larghezza del cestino, vedi .card-swipe-trash in style.css
  var SWIPE_OPEN_THRESHOLD = 38; // oltre metà, si "scatta" aperto al rilascio
  var swipeOutsideCloseBound = false;

  function closeSwipeCard(card) {
    card.style.transition = 'transform 0.42s cubic-bezier(0.32,1.25,0.6,1)';
    card.style.transform = 'translateX(0px)';
    card.setAttribute('data-swipe-open', '0');
  }

  function initSwipeToRemove() {
    if (!swipeOutsideCloseBound) {
      swipeOutsideCloseBound = true;
      // Tap fuori da qualunque card-swipe-wrap: richiude quella eventualmente
      // aperta, altrimenti resterebbe aperta finché non si ricarica la pagina.
      document.addEventListener('pointerdown', function (e) {
        document.querySelectorAll('.card-swipe-wrap .card[data-swipe-open="1"]').forEach(function (openCard) {
          if (!openCard.closest('.card-swipe-wrap').contains(e.target)) closeSwipeCard(openCard);
        });
      });
    }

    document.querySelectorAll('.card-swipe-wrap:not([data-swipe-init])').forEach(function (wrap) {
      wrap.setAttribute('data-swipe-init', '1');
      var card = wrap.querySelector('.card');
      var trash = wrap.querySelector('.card-swipe-trash');
      if (!card || !trash) return;

      var startX = 0, startY = 0, currentX = 0, dragging = false, decided = false, isHorizontal = false;

      function setX(x, animate) {
        currentX = x;
        card.style.transition = animate ? 'transform 0.42s cubic-bezier(0.32,1.25,0.6,1)' : 'none';
        card.style.transform = 'translateX(' + x + 'px)';
      }

      card.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        startX = e.clientX;
        startY = e.clientY;
        dragging = true;
        decided = false;
        isHorizontal = false;
      });

      card.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        var dx = e.clientX - startX;
        var dy = e.clientY - startY;

        if (!decided) {
          if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
          decided = true;
          isHorizontal = Math.abs(dx) > Math.abs(dy);
          if (!isHorizontal) { dragging = false; return; } // verticale: allo scroll ci pensa il browser
          // Fil, 2026-07-22: trascinamento verso sinistra su una card NON
          // già aperta non è "mio" — da quando il cestino si apre verso
          // destra, sinistra è il verso dello swipe per cambiare tab
          // (initTabSwipeNavigation più sopra): mi tiro indietro senza
          // catturare il tocco, così risale a lui. Una card già aperta
          // resta comunque richiudibile trascinando in entrambi i versi.
          if (dx <= 0 && card.getAttribute('data-swipe-open') !== '1') { dragging = false; return; }
          document.querySelectorAll('.card-swipe-wrap .card[data-swipe-open="1"]').forEach(function (openCard) {
            if (openCard !== card) closeSwipeCard(openCard);
          });
          try { card.setPointerCapture(e.pointerId); } catch (err) { /* ignora */ }
          // Fil, 2026-07-21, trovato in review: il refresh automatico di Home
          // (SeevaData.startAutoRefresh, ogni 30s) ricostruisce la lista con
          // innerHTML -- se scattasse proprio mentre stai trascinando una
          // card col dito, la card sotto il dito sparirebbe a metà gesto. Il
          // flag qui sotto fa saltare quel giro di refresh (il prossimo,
          // 30s dopo, recupera comunque).
          window.__seevaSwipeDragging = true;
        }
        if (!isHorizontal) return;

        e.preventDefault();
        var base = card.getAttribute('data-swipe-open') === '1' ? SWIPE_OPEN_X : 0;
        var x = base + dx;
        if (x < 0) x = 0;
        if (x > SWIPE_OPEN_X) x = SWIPE_OPEN_X + (x - SWIPE_OPEN_X) * 0.25; // piccola resistenza oltre il cestino
        setX(x, false);
      });

      function endDrag() {
        if (!dragging) return;
        dragging = false;
        window.__seevaSwipeDragging = false;
        if (!isHorizontal) return;
        var open = currentX >= SWIPE_OPEN_THRESHOLD;
        setX(open ? SWIPE_OPEN_X : 0, true);
        card.setAttribute('data-swipe-open', open ? '1' : '0');
      }
      card.addEventListener('pointerup', endDrag);
      card.addEventListener('pointercancel', endDrag);

      // Se la card è aperta (cestino visibile) e viene ritoccata senza
      // trascinare, il tap la richiude invece di aprire l'evento sotto.
      card.addEventListener('click', function (e) {
        if (card.getAttribute('data-swipe-open') === '1') {
          e.preventDefault();
          closeSwipeCard(card);
        }
      });

      trash.addEventListener('click', async function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (!window.SeevaData || trash.getAttribute('data-busy') === '1') return;

        var eventId = trash.getAttribute('data-remove-event');
        var eventName = trash.getAttribute('data-event-name') || '';
        var wasAvailable = trash.getAttribute('data-was-available') === '1';
        // Fil, 2026-08-25: card di un evento che organizzi tu (solo in
        // Profilo, vedi data-is-organizer in renderEventCardHTML) — "rimuovi
        // dalla home" non ha senso per l'organizzatore, quindi lì lo swipe
        // elimina l'evento vero (stessa azione del menu ⋮ di evento.html).
        var isOrganizerCard = trash.getAttribute('data-is-organizer') === '1';
        var sure = await askDialog(isOrganizerCard
          ? SeevaData.buildDeleteEventConfirmMessage(eventName)
          : SeevaData.buildRemoveFromHomeConfirmMessage(eventName, wasAvailable));
        if (!sure) {
          closeSwipeCard(card);
          return;
        }

        trash.setAttribute('data-busy', '1');
        var originalText = trash.textContent;
        trash.textContent = '⏳';
        try {
          if (isOrganizerCard) {
            await SeevaData.deleteEvent(eventId);
          } else {
            await SeevaData.removeEventFromHome(eventId);
          }
        } catch (err) {
          trash.setAttribute('data-busy', '0');
          trash.textContent = originalText;
          var failMessage = isOrganizerCard ? 'Non sono riuscito a eliminare l\'evento' : 'Non sono riuscito a rimuovere l\'evento dalla tua home';
          alertDialog(failMessage + ' (' + SeevaData.friendlyErrorMessage(err) + '). Riprova.');
          closeSwipeCard(card);
          return;
        }

        // La card sparisce con un collasso morbido, non un reload della Home.
        wrap.style.transition = 'max-height 0.28s ease, opacity 0.28s ease, margin-bottom 0.28s ease';
        wrap.style.maxHeight = wrap.offsetHeight + 'px';
        wrap.style.overflow = 'hidden';
        wrap.getBoundingClientRect(); // forza il reflow prima di animare
        wrap.style.maxHeight = '0px';
        wrap.style.opacity = '0';
        wrap.style.marginBottom = '0px';
        window.setTimeout(function () {
          if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        }, 300);
      });
    });
  }

  /* ---------- 9.65 Blocca il rimbalzo SOLO in fondo alla pagina ----------
     Fil, 2026-07-22, trovato in test (S25 Ultra, app installata): scorrere
     fino in fondo a una lista e continuare a trascinare faceva "rimbalzare"
     tutta la pagina (l'effetto elastico nativo di Chrome/Android quando lo
     scroll di .content arriva al bordo e si propaga al genitore) — la
     navbar, ancorata al fondo di .phone, si spostava con lei.

     Primo tentativo: overscroll-behavior via CSS su html/body/.content —
     funzionava, ma è simmetrico (blocca il rimbalzo sia in cima che in
     fondo) e si è portato via anche il "tira giù per ricaricare" nativo di
     Chrome in cima alla pagina, che invece Fil voleva tenere. CSS non ha
     un modo di dire "solo in fondo, non in cima", quindi qui si fa a mano
     con un touchmove: si blocca lo scroll SOLO se si è già in fondo a un
     .content E si sta ancora trascinando verso il basso (cioè si
     proverebbe ad andare oltre) — qualunque altro caso, cima inclusa,
     resta intoccato.

     Delegato su document (non su .content, che nelle 5 tab principali
     viene ricreato ad ogni cambio scheda, vedi spaRenderView in alto):
     un solo listener, mai da riattaccare. */
  function initBottomOverscrollGuard() {
    var startY = 0;

    document.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      startY = e.touches[0].clientY;
    }, { passive: true });

    document.addEventListener('touchmove', function (e) {
      if (e.touches.length !== 1) return;
      var contentEl = e.target.closest && e.target.closest('.content');
      if (!contentEl) return;

      var atBottom = contentEl.scrollHeight - contentEl.scrollTop - contentEl.clientHeight <= 1;
      if (!atBottom) return;

      var draggingFurther = e.touches[0].clientY < startY; // il dito sale = si scorrerebbe oltre il fondo
      if (draggingFurther) e.preventDefault();
    }, { passive: false });
  }

  /* ---------- Niente scorrimento a vuoto (Fil, 2026-10-05, S25 Ultra) ----------
     "Ci sta tutto nello schermo ma mi fa comunque scorrere in basso": colpa
     dello spazio vuoto in fondo a .content (100px, lasciato per la vecchia
     barra in basso e per la coccinella "segnala problema"). Quando il
     contenuto vero ci sta tutto, la pagina diventa ferma (classe
     fits-screen: niente scorrimento, spazio in fondo ridotto); appena il
     contenuto cresce (lista più lunga, foto caricata, tastiera aperta) torna
     a scorrere da sola. */
  function initNoUselessScroll() {
    var pending = false;
    var observed = null;
    var ro = window.ResizeObserver ? new ResizeObserver(schedule) : null;

    function check() {
      pending = false;
      var el = document.querySelector('.screen .content') || document.querySelector('.content');
      if (!el) return;
      if (ro && observed !== el) {
        ro.disconnect();
        ro.observe(el);
        Array.prototype.forEach.call(el.children, function (c) { ro.observe(c); });
        observed = el;
      }
      // altezza del contenuto vero: il fondo dell'ultimo elemento visibile
      var natural = 0;
      Array.prototype.forEach.call(el.children, function (c) {
        if (c.offsetParent === null && window.getComputedStyle(c).position !== 'fixed') return; // nascosto
        var cs = window.getComputedStyle(c);
        var bottom = c.offsetTop + c.offsetHeight + (parseFloat(cs.marginBottom) || 0);
        if (bottom > natural) natural = bottom;
      });
      // Fil, 2026-10-07 (S25 Ultra, app installata): "posso scorrere su e
      // giù anche se si vede tutto". Prima serviva un margine di 24px: se il
      // contenuto ci stava giusto giusto (es. Home con la card del prossimo
      // evento) la pagina tornava scorrevole con tutti i 100px vuoti in
      // fondo. Ora basta che il contenuto vero ci stia (1px di tolleranza
      // per gli arrotondamenti).
      // 2026-10-14 (giro UX): in fondo resta sempre la riga delle bolle
      // (indietro / coccinella / condividi, ~90px): se il contenuto ci sta
      // solo "giusto giusto", l'ultimo pulsante (es. "Continua" in Crea
      // evento) finiva sotto le bolle. Ora la pagina è "ferma" solo se
      // ci sta anche quella riga; altrimenti scorre quel tanto che basta.
      var FAB_ROW = 90;
      var fits = natural + FAB_ROW <= el.clientHeight + 1;
      el.classList.toggle('fits-screen', fits);
      if (fits) el.scrollTop = 0;
    }
    function schedule() {
      if (pending) return;
      pending = true;
      window.requestAnimationFrame(check);
    }

    if (window.MutationObserver) {
      new MutationObserver(function () {
        observed = null; // nuovi elementi: ricollega l'osservatore delle misure
        schedule();
      }).observe(document.body, { childList: true, subtree: true });
    }
    window.addEventListener('resize', schedule);
    document.addEventListener('load', schedule, true); // immagini che finiscono di caricare
    schedule();
  }

  /* ---------- 9.7 Navbar che sparisce quando si apre la tastiera ----------
     La navbar e' "position: absolute" ancorata al bordo di .phone: su iOS,
     quando si apre la tastiera, il browser scrolla per portare il campo
     attivo in vista ma .phone (alto 100dvh) non si restringe di conseguenza,
     quindi la navbar finisce ancorata a un "fondo" che non e' piu' quello
     visibile — appare storta/a meta' schermo invece che in fondo. Piu'
     semplice farla sparire del tutto mentre scrivi (ci lascia anche piu'
     spazio utile) che inseguire il comportamento della tastiera. */
  function initKeyboardAwareNavbar() {
    var FOCUSABLE_TAGS = ['INPUT', 'TEXTAREA', 'SELECT'];

    document.addEventListener('focusin', function (e) {
      if (FOCUSABLE_TAGS.indexOf(e.target.tagName) === -1) return;
      var navbar = document.querySelector('.navbar');
      if (navbar) navbar.classList.add('navbar-hidden');
    });

    document.addEventListener('focusout', function (e) {
      if (FOCUSABLE_TAGS.indexOf(e.target.tagName) === -1) return;
      // piccolo ritardo: se il focus passa subito a un altro campo (es. Tab
      // tra due input) non deve ricomparire e sparire di nuovo a scatti
      window.setTimeout(function () {
        var active = document.activeElement;
        if (active && FOCUSABLE_TAGS.indexOf(active.tagName) !== -1) return;
        var navbar = document.querySelector('.navbar');
        if (navbar) navbar.classList.remove('navbar-hidden');
      }, 80);
    });
  }

  /* ---------- Tastiera che copre la pagina (Fil, 2026-12-06) ----------
     Su Android (app e browser) la tastiera si apre SOPRA la pagina senza
     restringerla: il fondo di .phone/.content resta nascosto sotto la tastiera,
     non si riesce a scorrere fino in fondo e il campo che si sta scrivendo
     (es. Descrizione in Crea evento) puo' stare dietro la tastiera.
     Qui misuriamo l'altezza visibile vera (visualViewport) e: 1) restringiamo
     .phone a quella altezza (--kb-vh, vedi style.css html.kb-open), cosi' tutto
     il contenuto scorre fino in fondo sopra la tastiera; 2) portiamo il campo
     attivo al centro della parte visibile. Su iPhone non si tocca: li' ci pensa
     gia' iOS (e initKeyboardAwareNavbar). */
  function initKeyboardInsets() {
    var vv = window.visualViewport;
    if (!vv) return;
    var root = document.documentElement;
    var isAndroid = /Android/i.test(navigator.userAgent || '');
    if (!isAndroid || root.classList.contains('seeva-ios')) return;
    /* Chrome/WebView 108+: con interactive-widget=resizes-content (meta viewport) e' il browser stesso a rimpicciolire la pagina insieme
       alla tastiera, in modo fluido. Il vecchio calcolo a mano (qui sotto) arrivava a scatti e faceva "vibrare" la schermata (video di Fil). */
    var chromeV = parseInt(((navigator.userAgent || '').match(/Chrome\/(\d+)/) || [])[1] || '0', 10);
    if (chromeV >= 108) { root.classList.add('kb-native'); return; }
    var FIELDS = ['INPUT', 'TEXTAREA', 'SELECT'];
    var scrollTimer = null;

    function activeField() {
      var a = document.activeElement;
      return (a && (FIELDS.indexOf(a.tagName) !== -1 || a.isContentEditable)) ? a : null;
    }
    function bringIntoView() {
      var f = activeField();
      if (!f) return;
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(function () {
        try { f.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* ignora */ }
      }, 120);
    }
    function update() {
      var covered = window.innerHeight - vv.height - vv.offsetTop;
      var open = covered > 120 && !!activeField();
      if (open) {
        root.style.setProperty('--kb-vh', Math.round(vv.height) + 'px');
        root.style.setProperty('--kb-height', Math.round(covered) + 'px');
        if (!root.classList.contains('kb-open')) { root.classList.add('kb-open'); }
        bringIntoView();
      } else if (root.classList.contains('kb-open')) {
        root.classList.remove('kb-open');
        root.style.removeProperty('--kb-vh');
        root.style.removeProperty('--kb-height');
      }
    }
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    document.addEventListener('focusin', function () { window.setTimeout(update, 250); });
    document.addEventListener('focusout', function () { window.setTimeout(update, 150); });
  }

  /* ---------- splash screen "veramente breve" alla prima apertura ----------
     Solo in Home (l'unica pagina con #splashScreen nell'HTML — le altre non
     ce l'hanno, quindi qui non fanno nulla), e solo quando sono passate
     alcune ore dall'ultima volta: un piccolo script inline in cima a
     index.html ha già deciso se nasconderla subito (senza flash, prima che
     il resto della pagina sia dipinto); se invece è ancora visibile qui,
     significa che va mostrata davvero, quindi la teniamo un attimo e la
     facciamo sparire con una dissolvenza, salvando il momento in cui è
     successo. Fil: "solo per estetica", quindi durata volutamente breve. */
  /* Splash (Fil, 2026-12-30): i puntini arrivano e poi "respirano" finche' l'app e' pronta. Intanto si prepara tutto:
     codice di tutte le pagine, liste amici, e si aspetta che la Home abbia disegnato i suoi eventi.
     Minimo ~1,4 s (si vede l'arrivo dei puntini), massimo ~3,2 s (rete lenta: si entra comunque). */
  /* Numero di telefono per chi e' gia' iscritto (Fil, 2026-12-30): solo app nuova (PHONE_FEATURE), una volta sola, non si puo' chiudere.
     Se il server non risponde o il numero c'e' gia', non compare niente. */
  function initPhoneGate() {
    if (!window.SeevaData || !SeevaData.PHONE_FEATURE) return;
    window.setTimeout(function () {
      SeevaData.flushPendingPhone();
      SeevaData.phoneNeeded().then(function (need) { if (need) openPhoneGate(); }, function () { /* ignora */ });
    }, 1800);
  }
  function openPhoneGate() {
    if (document.getElementById('phoneGate')) return;
    var host = document.querySelector('.phone') || document.body;
    var g = document.createElement('div');
    g.id = 'phoneGate'; g.className = 'phone-gate'; g.setAttribute('role', 'dialog'); g.setAttribute('aria-modal', 'true');
    g.innerHTML = '<div class="phone-gate-card">'
      + '<div class="phone-gate-title">Il tuo numero di cellulare</div>'
      + '<div class="phone-gate-text">Serve ai tuoi amici per trovarti su seeva e a evitare profili doppi. Nessuno lo vede.</div>'
      + '<div class="field"><input type="tel" id="phoneGateInput" inputmode="tel" autocomplete="tel" placeholder="333 123 4567" maxlength="20"></div>'
      + '<div class="form-error" id="phoneGateError"></div>'
      + '<button type="button" class="primary-btn" id="phoneGateBtn">Continua</button>'
      + '<a href="#" id="phoneGateOut" class="phone-gate-out">Esci da questo profilo</a></div>';
    host.appendChild(g);
    var input = g.querySelector('#phoneGateInput'), err = g.querySelector('#phoneGateError'), btn = g.querySelector('#phoneGateBtn');
    g.querySelector('#phoneGateOut').addEventListener('click', async function (ev) {
      ev.preventDefault();
      var sure = await SeevaUI.ask(t('Uscire da questo profilo su questo telefono? Il profilo resta salvato online.'), { okText: t('Esci'), cancelText: t('Annulla') });
      if (!sure) return;
      await SeevaData.logOut();
      window.location.href = 'profilo.html';
    });
    btn.addEventListener('click', async function () {
      err.textContent = '';
      var r = SeevaData.normalizePhone(input.value);
      if (!r.ok) { err.textContent = r.error; return; }
      var sure = await SeevaUI.ask(t('Il tuo numero è\n{n}\nÈ giusto?', { n: r.display }), { okText: 'Sì, è giusto', cancelText: 'Correggi' });
      if (!sure) { input.focus(); return; }
      btn.disabled = true; btn.textContent = 'Salvo...';
      var res = await SeevaData.setMyPhone(r.e164);
      if (res.claimed > 0 && SeevaUI.toast) SeevaUI.toast(t('Ti ho collegato a {n} inviti ✓', { n: res.claimed }));
      if (res.status === 'conflict') {
        await SeevaUI.alert(res.maskedEmail ? t('Questo numero risulta già usato da un altro profilo ({email}).\nSe è un tuo vecchio account, accedi con quello. Se non lo conosci, la segnalazione è già arrivata e la controlliamo noi.', { email: res.maskedEmail }) : t('Questo numero risulta già usato da un altro profilo.\nSe è un tuo vecchio account, accedi con quello. Se non lo conosci, la segnalazione è già arrivata e la controlliamo noi.'));
      }
      g.remove();
    });
  }

  function initSplashScreen() {
    var splash = document.getElementById('splashScreen');
    if (!splash) return;
    if (splash.style.display === 'none') return; // gia' nascosta dallo script inline (gia' vista in questa apertura)
    try { sessionStorage.setItem('seeva:splashSession', '1'); } catch (err) { /* ignora */ }

    var MIN = 1400, MAX = 3200;
    var wait = function (ms) { return new Promise(function (r) { window.setTimeout(r, ms); }); };
    var homeReady = new Promise(function (resolve) {
      var hasAcc = !!(window.SeevaData && SeevaData.hasAccount && SeevaData.hasAccount());
      if (!hasAcc || window.__seevaHomeReady) { resolve(); return; }
      document.addEventListener('seeva:home-ready', function () { resolve(); }, { once: true });
    });
    var warm = [];
    try {
      TAB_ORDER.concat(['evento.html']).forEach(function (f) { if (f !== currentFile()) warm.push(spaPrepare(f).catch(function () { /* ignora */ })); });
      if (window.SeevaData && SeevaData.hasAccount && SeevaData.hasAccount() && SeevaData.getFriendLists) warm.push(Promise.resolve().then(function () { return SeevaData.getFriendLists(); }).catch(function () { /* ignora */ }));
    } catch (err) { /* ignora */ }
    Promise.all([wait(MIN), Promise.race([Promise.all([homeReady, Promise.all(warm)]), wait(MAX)])]).then(function () {
      splash.classList.add('splash-hidden');
      window.setTimeout(function () { splash.style.display = 'none'; }, 620);
    });
  }

  /* ---------- invito a installare l'app, al posto del badge presenza ----------
     Fil, 2026-08-24, ridisegnato dopo la segnalazione di Marco (col vecchio
     banner solo-iOS non vedeva niente su Android): niente più banner a
     parte in cima al contenuto — l'invito prende il posto del badge
     presenza in Home (le frasi che cambiano, "🔥 Presente a tutti gli
     ultimi eventi" e simili), la stessa "bolla" che si allarga già per le
     notifiche (vedi flashAttendanceBadge). Mostrato ogni volta che entra in
     Home chi non ha l'app installata (niente dismiss permanente stavolta:
     a differenza del vecchio banner, riproporlo a ogni visita è voluto). */
  function initHomeInstallPrompt() {
    var el = document.getElementById('attendanceBadge');
    if (!el) return; // non siamo in Home

    if (installInviteSuppressed()) return;

    // Stesso motivo di sempre: su chi deve ancora registrarsi (passaggio
    // obbligatorio) non ha senso proporre di installare prima ancora che
    // possa usare l'app (Fil, 2026-07-10).
    if (window.SeevaData && typeof SeevaData.hasAccount === 'function' && !SeevaData.hasAccount()) return;

    // Dal computer non ha senso "installa l'app" (Fil, 2026-11-02): il
    // banner solo su telefono/tablet, come già il popup automatico.
    if (!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) return;

    window.setTimeout(function () {
      // Nei 2s potrebbe essere cambiata pagina (SPA) o essere appena stata
      // installata: ricontrolla, non fidarsi del riferimento chiuso sopra.
      var badge = document.getElementById('attendanceBadge');
      if (!badge || installInviteSuppressed()) return;
      badge.innerHTML = useAppStoreInvite() ? '📲 Scarica l\'app dall\'App Store' : '📲 Installa l\'app: non occupa spazio sul telefono';
      badge.classList.add('attendance-badge--install');
      badge.addEventListener('click', onInstallBadgeTap);
    }, 2000);
  }

  /* ---------- invito (temporaneo) a caricare la foto profilo ----------
     Fil, 2026-08-25 (bug segnalato dall'app): "invogliare la gente a
     caricare l'immagine del profilo, con una voce simile a quella che dice
     di installare l'app, ma che sparisce da sola dopo poco" -- stessa
     bolla grande dell'invito a installare qui sopra (stesso trattamento
     CSS, vedi .attendance-badge--photo in style.css), ma per chi non ha
     ancora una foto profilo. A differenza dell'invito a installare (che
     resta finche' non installi), questo torna da solo alla frase normale
     dopo pochi secondi -- e' un invito, non un blocco.
     Non compete con l'invito a installare ne' con un flash di notifica:
     se uno dei due sta gia' occupando il badge, questo aspetta il giro
     dopo (richiamata a ogni tab/refresh, vedi i punti da cui viene
     chiamata) invece di accavallarsi. */
  function initHomePhotoPrompt() {
    var el = document.getElementById('attendanceBadge');
    if (!el) return; // non siamo in Home

    if (!window.SeevaData || typeof SeevaData.hasAccount !== 'function' || !SeevaData.hasAccount()) return;

    var acc = SeevaData.getAccount();
    if (!acc || acc.avatarUrl) return; // ha gia' una foto

    // Un po' dopo l'eventuale invito a installare (che scatta a 2000ms),
    // cosi' se deve comparire anche quello vince sempre lui.
    window.setTimeout(function () {
      var badge = document.getElementById('attendanceBadge');
      if (!badge) return;
      if (attendanceFlashTimer || badge.classList.contains('attendance-badge--install') || badge.classList.contains('attendance-badge--photo')) return;

      var acc2 = SeevaData.getAccount();
      if (!acc2 || acc2.avatarUrl) return; // potrebbe averla appena caricata

      stopBadgeRotation();
      badge.innerHTML = '📸 Aggiungi una foto profilo, fatti riconoscere dagli amici';
      badge.classList.add('attendance-badge--photo');

      function goToProfile() { window.location.href = 'profilo.html?foto=1'; } // dritto sulla scelta foto (Fil, 2026-10-10)
      badge.addEventListener('click', goToProfile);

      window.setTimeout(function () {
        var badge2 = document.getElementById('attendanceBadge');
        if (!badge2) return;
        badge2.classList.remove('attendance-badge--photo');
        badge2.removeEventListener('click', goToProfile);
        // initAttendanceBadge ricalcola e rimette la frase giusta (e
        // riavvia la rotazione se prevista), niente da ripristinare a mano.
        initAttendanceBadge();
      }, 6000);
    }, 2600);
  }

  function onInstallBadgeTap() {
    if (useAppStoreInvite()) { window.location.href = APP_STORE_URL; return; }
    // Chrome/Android con l'evento disponibile (vedi beforeinstallprompt qui
    // sopra): il vero dialogo nativo di sistema, un tap e via — nessun
    // popup nostro di mezzo. Consumabile una sola volta (l'API lo impone),
    // azzerato subito per non ririprovare a chiamare .prompt() su un evento
    // già usato.
    if (deferredInstallPrompt) {
      var promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      promptEvent.prompt();
      return;
    }
    // iOS/Safari (l'evento non esiste), o Chrome che per qualche motivo non
    // l'ha ancora offerto in questa sessione: istruzioni manuali.
    openInstallInstructionsPopup();
  }

  /* Popup istruzioni, creato una sola volta (sopravvive ai cambi tab SPA,
     vive in document.body come il popup di "Segnala problema" più sotto),
     aperto solo quando manca il dialogo nativo di Chrome (vedi
     onInstallBadgeTap sopra). */
  function initInstallPromptPopup() {
    if (document.getElementById('installPromptOverlay')) return;

    var overlay = document.createElement('div');
    overlay.className = 'signup-overlay';
    overlay.id = 'installPromptOverlay';
    overlay.style.display = 'none';
    overlay.innerHTML = ''
      + '<div class="signup-modal" style="text-align:left;">'
      + '<div class="list-header" style="margin-bottom:14px;">'
      + '<div class="card-title">Installa seeva</div>'
      + '<div class="list-delete" id="installPromptCloseBtn">Chiudi ✕</div>'
      + '</div>'
      + '<div id="installPromptBody"></div>'
      + '<div class="field-hint" id="installPromptForeverBtn" style="text-align:center; margin-top:16px; cursor:pointer; text-decoration:underline;">Non mostrare più</div>'
      + '</div>';
    document.body.appendChild(overlay);

    overlay.querySelector('#installPromptCloseBtn').addEventListener('click', function () { overlay.style.display = 'none'; });
    overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.style.display = 'none'; });
    overlay.querySelector('#installPromptForeverBtn').addEventListener('click', function () {
      try { localStorage.setItem(INSTALL_DISMISS_FOREVER_KEY, '1'); } catch (err) { /* ignora */ }
      overlay.style.display = 'none';
    });
  }

  /* Riempie #installPromptBody da zero ogni volta che si apre (invece che
     una volta sola all'init): deferredInstallPrompt puo' diventare
     disponibile dopo l'init, quindi va ricontrollato lì per lì, non
     congelato al primo popup (Fil, 2026-09-07, popup "Installa ora"
     proposto anche subito dopo la registrazione, non solo dal tap sul
     badge). */
  function renderInstallPromptBody() {
    var body = document.getElementById('installPromptBody');
    if (!body) return;

    var isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');

    // iPhone/iPad con app sullo store: niente istruzioni, solo il link.
    if (useAppStoreInvite()) {
      var storeTitle = document.querySelector('#installPromptOverlay .card-title');
      if (storeTitle) storeTitle.textContent = 'Scarica seeva';
      body.innerHTML = '<a class="primary-btn" href="' + APP_STORE_URL + '" style="display:block; text-align:center; text-decoration:none; margin-top:4px;">Scarica dall\'App Store</a>'
        + '<div class="field-hint" style="text-align:left; margin-top:12px;">L\'app non occupa molto spazio e su iPhone è il modo migliore per ricevere le notifiche quando qualcuno risponde ai tuoi eventi.</div>';
      return;
    }
    var storeTitle2 = document.querySelector('#installPromptOverlay .card-title');
    if (storeTitle2) storeTitle2.textContent = 'Installa seeva';

    // Alberto, 2026-10-11: "prima un elenco puntato con istruzioni semplici
    // e corte, poi qualsiasi testo che chiarisce". Quindi: 3 passi brevi in
    // alto, sotto in piccolo il caso particolare (Safari compatto / menu
    // da scorrere) e solo in fondo il perche' conviene installarla.
    var reasonHTML = isIos
      ? '<div class="field-hint" style="text-align:left; margin-top:12px;">Non occupa spazio sul telefono. Su iPhone è anche l\'unico modo per ricevere le notifiche quando qualcuno risponde ai tuoi eventi (Apple non le consegna se seeva resta solo nel browser).</div>'
      : '<div class="field-hint" style="text-align:left; margin-top:12px;">Non occupa spazio sul telefono, e ricevi subito le notifiche quando qualcuno risponde ai tuoi eventi.</div>';

    // Chrome/Android con l'evento nativo già disponibile: un vero bottone
    // dentro al popup (il tap su QUESTO bottone è il gesto dell'utente che
    // il browser richiede per accettare .prompt(), anche se il popup si è
    // aperto da solo — vedi maybeAutoShowInstallPrompt).
    if (deferredInstallPrompt) {
      body.innerHTML = '<button type="button" class="primary-btn" id="installPromptNativeBtn" style="margin-top:4px;">Installa ora</button>'
        + reasonHTML;
      body.querySelector('#installPromptNativeBtn').addEventListener('click', function () {
        if (!deferredInstallPrompt) return;
        var promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        promptEvent.prompt();
        var overlay = document.getElementById('installPromptOverlay');
        if (overlay) overlay.style.display = 'none';
      });
      return;
    }

    // Icone disegnate a mano (SVG, currentColor per seguire dark/light mode)
    // per somigliare alle icone vere di iOS, cosi' chi legge le riconosce
    // sullo schermo invece di doverle immaginare da un\'emoji (Fil, 2026-09-07).
    var shareIconSvg = '<svg width="15" height="18" viewBox="0 0 17 21" fill="none" style="vertical-align:-3px; margin:0 1px;"><path d="M8.5 1v11.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M4.5 5L8.5 1L12.5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M1.5 9.5V18.5C1.5 19.6 2.4 20.5 3.5 20.5H13.5C14.6 20.5 15.5 19.6 15.5 18.5V9.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
    var moreIconSvg = '<svg width="17" height="17" viewBox="0 0 20 20" fill="none" style="vertical-align:-3px; margin:0 1px;"><circle cx="10" cy="10" r="9" stroke="currentColor" stroke-width="1.6"/><circle cx="6" cy="10" r="1.3" fill="currentColor"/><circle cx="10" cy="10" r="1.3" fill="currentColor"/><circle cx="14" cy="10" r="1.3" fill="currentColor"/></svg>';

    function stepRow(n, html) {
      return '<div class="card-date" style="margin:' + (n === 1 ? '0' : '8px 0 0') + '; font-size:15px;"><b>' + n + '.</b> ' + html + '</div>';
    }
    // Fil, 2026-10-17: su iPhone con Chrome le istruzioni parlavano della
    // barra di Safari. Chrome per iOS (CriOS nello user agent) ha il tasto
    // Condividi nella barra dell'indirizzo e, in alternativa, nel menu ⋯.
    // Gli altri browser iPhone (Firefox, Edge, app con browser interno)
    // sono troppo diversi tra loro: suggeriamo di aprire il link con Safari.
    var ua = navigator.userAgent || '';
    var isIosChrome = isIos && /CriOS/i.test(ua);
    var isIosOther = isIos && !isIosChrome && /FxiOS|EdgiOS|OPiOS|GSA|Instagram|FBAN|FBAV/i.test(ua);
    var stepsHTML = isIosChrome
      ? stepRow(1, 'Tocca <b>Condividi</b> ' + shareIconSvg + ' accanto all\'indirizzo del sito')
        + stepRow(2, 'Tocca <b>"Aggiungi alla schermata Home"</b>')
        + stepRow(3, 'Tocca <b>"Aggiungi"</b>')
        + '<div class="field-hint" style="text-align:left; margin-top:12px;">Non vedi Condividi? Tocca ' + moreIconSvg + ' in Chrome e poi <b>Condividi</b>. Se non trovi "Aggiungi alla schermata Home", scorri il menu verso il basso. Se proprio non compare, apri seeva.it con Safari.</div>'
      : isIosOther
      ? stepRow(1, 'Apri <b>seeva.it</b> con <b>Safari</b>')
        + stepRow(2, 'Tocca <b>Condividi</b> ' + shareIconSvg)
        + stepRow(3, 'Tocca <b>"Aggiungi alla schermata Home"</b> e poi <b>"Aggiungi"</b>')
        + '<div class="field-hint" style="text-align:left; margin-top:12px;">Da questo browser l\'installazione su iPhone spesso non è possibile: con Safari funziona sempre.</div>'
      : isIos
      ? stepRow(1, 'Tocca <b>Condividi</b> ' + shareIconSvg)
        + stepRow(2, 'Tocca <b>"Aggiungi alla schermata Home"</b>')
        + stepRow(3, 'Tocca <b>"Aggiungi"</b>')
        + '<div class="field-hint" style="text-align:left; margin-top:12px;">Non vedi Condividi? Tocca prima ' + moreIconSvg + ' nella barra di Safari. Se non trovi "Aggiungi alla schermata Home", scorri il menu verso il basso.</div>'
      : stepRow(1, 'Tocca il menu <b>⋮</b> del browser')
        + stepRow(2, 'Tocca <b>"Installa app"</b>')
        + stepRow(3, 'Conferma con <b>"Installa"</b>')
        + '<div class="field-hint" style="text-align:left; margin-top:12px;">Il menu ⋮ di solito è in alto a destra. Se non vedi "Installa app", cerca "Aggiungi a schermata Home".</div>';

    body.innerHTML = stepsHTML + reasonHTML;
  }

  function openInstallInstructionsPopup() {
    var overlay = document.getElementById('installPromptOverlay');
    if (!overlay) return;
    renderInstallPromptBody();
    overlay.style.display = 'flex';
  }

  /* ---------- popup "Installa seeva" mostrato da solo (non solo al tap sul
     badge) ----------
     Fil, 2026-09-07: "voglio quasi obbligare la gente a installarla". Non
     un blocco vero (chiuderlo resta possibile, altrimenti chi lo vede
     appena registrato rischia di chiudere l'app invece di installarla) ma
     ben più invasivo del solo badge: si apre da sé la prima volta dopo la
     registrazione (redirect a index.html) e poi di nuovo a ogni apertura
     dell'app dal browser normale, finché non installa o non tocca "Non
     mostrare più". Una sola volta per sessione (sessionStorage), non a ogni
     singola navigazione interna tra Home ed evento/i, altrimenti diventa
     davvero fastidioso invece che solo insistente. */
  function maybeAutoShowInstallPrompt() {
    if (!document.getElementById('attendanceBadge')) return; // non siamo in Home
    if (installInviteSuppressed()) return;
    if (!window.SeevaData || typeof SeevaData.hasAccount !== 'function' || !SeevaData.hasAccount()) return;

    // 2026-10-14 (giro UX): si apriva a ogni apertura dal browser, appena
    // entrati, con sotto anche il banner "Installa l'app" che dice la stessa
    // cosa. Ora: mai sul computer (lì non serve, resta il banner), e sul
    // telefono al massimo una volta ogni 3 giorni. Il banner resta sempre.
    var INSTALL_LAST_SHOWN_KEY = 'seeva:installPromptLastShownAt';
    var isTouchPhone = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (!isTouchPhone) return;
    try {
      if (localStorage.getItem(INSTALL_DISMISS_FOREVER_KEY) === '1') return;
      if (sessionStorage.getItem('seeva:installPromptShownThisSession') === '1') return;
      var last = parseInt(localStorage.getItem(INSTALL_LAST_SHOWN_KEY) || '0', 10);
      if (last && Date.now() - last < 3 * 24 * 3600 * 1000) return;
    } catch (err) { /* ignora, meglio mostrarlo che no */ }

    window.setTimeout(function () {
      if (installInviteSuppressed()) return; // potrebbe essere cambiato nel frattempo
      try { sessionStorage.setItem('seeva:installPromptShownThisSession', '1'); } catch (err) { /* ignora */ }
      try { localStorage.setItem(INSTALL_LAST_SHOWN_KEY, String(Date.now())); } catch (err) { /* ignora */ }
      openInstallInstructionsPopup();
    }, 1200);
  }

  /* ---------- suggerimenti account (username + foto) su un input testuale ----------
     Fil, 2026-07-07, dopo il documento "ci-siamo-omonimi.pdf": invece di
     collegare un nome scritto a mano a un account "alla cieca" (solo perché
     il testo combacia), qui si cerca tra gli account registrati mentre
     digiti e si conferma con un click, vedendo username + foto. Agganciabile
     a qualunque input (usato in amici.html per aggiungere un amico a una
     lista, e in crea.html per gli invitati scritti a mano).

     Il collegamento scelto si legge da chi chiama tramite
     inputEl.dataset.linkedAccountId — resta valido solo finché il testo
     dell'input combacia esattamente con lo username scelto (stesso principio
     dell'autocompletamento posizione già in crea.html: se modifichi il testo
     dopo aver scelto un suggerimento, quel collegamento non è più affidabile
     e si annulla da solo). Se non scegli nessun suggerimento, il nome resta
     "libero" come è sempre stato — Fil ha confermato che deve restare
     sempre possibile, per chi non ha ancora un account su seeva. */
  function attachAccountSearch(inputEl, onSelect) {
    if (!inputEl || !window.SeevaData || typeof SeevaData.searchAccounts !== 'function') return null;

    var parent = inputEl.parentElement;
    if (parent && window.getComputedStyle(parent).position === 'static') {
      parent.style.position = 'relative';
    }

    var dropdown = document.createElement('div');
    dropdown.className = 'account-search-dropdown';
    dropdown.style.display = 'none';
    if (parent) parent.appendChild(dropdown);

    var debounceTimer = null;
    var lastQuery = '';
    var lastResults = [];

    function clearLink() {
      delete inputEl.dataset.linkedAccountId;
      delete inputEl.dataset.linkedUsername;
      delete inputEl.dataset.linkedAvatarUrl;
    }

    function hideDropdown() {
      dropdown.style.display = 'none';
      dropdown.innerHTML = '';
    }

    // Fil, 2026-07-19: prima non c'era nessun segnale tra "smetto di
    // scrivere" e "spuntano i risultati" — su una rete lenta (iPhone in
    // mobilità, vedi anche la compressione foto aggiunta oggi) il campo
    // sembrava morto per un attimo. Copre sia l'attesa del debounce (250ms)
    // sia quella della rete: sparisce da sola appena renderResults() o
    // hideDropdown() sovrascrivono il contenuto del dropdown.
    function showLoading() {
      dropdown.innerHTML = '<div class="account-search-loading"><span class="account-search-spinner"></span></div>';
      dropdown.style.display = '';
    }

    function renderResults(results) {
      lastResults = results || [];

      if (!lastResults.length) {
        // Fil, 2026-07-19: prima spariva tutto in silenzio, come se non
        // fosse successo nulla — chi cercava un amico non capiva se non
        // l'aveva trovato perché non è registrato su seeva, o se la
        // ricerca semplicemente non era ancora partita. Il nome resta
        // comunque valido come invitato "libero" (senza account collegato,
        // vedi commento in cima al file): questo è solo per chiarire perché
        // non compare nessun suggerimento da scegliere.
        dropdown.innerHTML = '<div class="account-search-empty">Nessun account trovato con questo nome</div>';
      } else {
        dropdown.innerHTML = lastResults.map(function (acc) {
          var initial = (acc.username.trim().charAt(0) || '?').toUpperCase();
          var circle = acc.avatarUrl
            ? '<img src="' + SeevaData.escapeHTML(acc.avatarUrl) + '" alt="" loading="lazy">'
            : SeevaData.escapeHTML(initial);
          return ''
            + '<div class="account-search-item" data-account-id="' + acc.id + '" data-username="' + SeevaData.escapeHTML(acc.username) + '" data-avatar-url="' + SeevaData.escapeHTML(acc.avatarUrl || '') + '">'
            + '<div class="account-search-avatar">' + circle + '</div>'
            + '<div>' + SeevaData.escapeHTML(acc.username) + '</div>'
            + '</div>';
        }).join('');
      }
      dropdown.style.display = '';

      // Fil, 2026-07-19: in amici.html il campo sta in cima al popup (fix
      // precedente) e lì i risultati hanno sempre spazio, ma in crea.html lo
      // stesso identico componente vive a metà della pagina di creazione
      // evento — con la tastiera aperta i risultati potevano finire coperti,
      // perché lo scroll automatico del telefono avviene al focus (per
      // mostrare il campo) e non si ripete quando il dropdown compare dopo,
      // mentre scrivi. Fix qui invece che pagina per pagina, così vale
      // ovunque venga usato attachAccountSearch, anche in futuro: ogni volta
      // che i risultati compaiono/cambiano, si porta il dropdown dentro
      // l'area visibile — sul telefono questo tiene conto anche della
      // tastiera aperta, non solo dello scroll della pagina.
      window.requestAnimationFrame(function () {
        dropdown.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }

    // Interroga il server SUBITO (non aspetta il debounce): usata sia dal
    // digitare normale sotto, sia da flush() più in basso — chi preme
    // "+"/Invio prima che il debounce sia scattato non deve mai aspettare
    // più del necessario (Fil, 2026-07-13).
    function runSearch(query) {
      lastQuery = query;
      var p = SeevaData.searchAccounts(query).then(function (results) {
        if (query !== lastQuery) return lastResults; // superata da una ricerca più recente
        renderResults(results);
        return results;
      }).catch(function () {
        hideDropdown();
        return [];
      });
      return p;
    }

    inputEl.addEventListener('input', function () {
      if (inputEl.dataset.linkedUsername && inputEl.value !== inputEl.dataset.linkedUsername) {
        clearLink();
      }

      var query = inputEl.value.trim();
      window.clearTimeout(debounceTimer);
      if (query.length < 2) { hideDropdown(); lastQuery = query; return; }

      showLoading();
      debounceTimer = window.setTimeout(function () { runSearch(query); }, 250);
    });

    // mousedown (non click) per battere il blur dell'input qui sotto, che
    // altrimenti nasconderebbe il dropdown prima che il tap venga registrato
    dropdown.addEventListener('mousedown', function (e) {
      var item = e.target.closest('.account-search-item');
      if (!item) return;
      e.preventDefault();
      inputEl.value = item.getAttribute('data-username');
      inputEl.dataset.linkedAccountId = item.getAttribute('data-account-id');
      inputEl.dataset.linkedUsername = item.getAttribute('data-username');
      inputEl.dataset.linkedAvatarUrl = item.getAttribute('data-avatar-url') || '';
      hideDropdown();

      // Un click su un profilo trovato vale già come conferma: non deve
      // servire un secondo tocco su "+" (Fil, 2026-07-10). Chi chiama passa
      // la propria funzione "aggiungi" (stessa usata dal bottone/Enter),
      // qui semplicemente la richiamiamo subito dopo aver riempito il campo.
      if (typeof onSelect === 'function') onSelect();
    });

    inputEl.addEventListener('blur', function () {
      window.setTimeout(hideDropdown, 150);
    });

    // fumetto "cos'è questa ricerca" al primo focus, una sola volta per
    // dispositivo: stessa chiave per amici.html e crea.html, è lo stesso
    // concetto in entrambi i posti (vedi showOnceHint sotto). Il contenitore
    // per il fumetto NON è lo stesso di "parent" usato sopra per il dropdown
    // (quello deve restare la riga input+bottone, stretta): qui serve un
    // blocco più largo, tipicamente il campo ".field" che lo racchiude.
    // Sparisce da solo appena scrivi qualcosa (o esci dal campo): niente ✕.
    inputEl.addEventListener('focus', function () {
      var hintContainer = inputEl.closest('.field')
        || (inputEl.closest('.inline-add-row') && inputEl.closest('.inline-add-row').parentElement)
        || parent;
      showOnceHint('accountSearch', hintContainer, 'Cerca per nome utente o per nome e cognome: se la trovi e la scegli, resta collegata per sempre e riceverà notifiche vere invece di un invito generico.', inputEl, ['input', 'blur']);
    });

    /* Da richiamare prima di aggiungere (Invio o "+"): se per il testo
       attuale la ricerca è ancora ferma nel debounce, la lancia subito e
       aspetta il risultato — così chi scrive veloce e preme subito Invio
       non aggiunge mai un nome "a vuoto" quando quella persona è già
       registrata (Fil, 2026-07-13, dopo aver visto che scrivendo "Filippo"
       di getto il suggerimento non faceva in tempo a comparire). Se il
       nome scritto combacia esattamente con un account trovato, lo collega
       da solo, come un click sul suggerimento. */
    function flush() {
      var query = inputEl.value.trim();
      if (query.length < 2) { hideDropdown(); return Promise.resolve(); }
      if (inputEl.dataset.linkedUsername === inputEl.value) { hideDropdown(); return Promise.resolve(); } // già collegato, niente da aspettare

      window.clearTimeout(debounceTimer);
      return runSearch(query).then(function (results) {
        var exact = (results || []).filter(function (acc) {
          return acc.username.toLowerCase() === query.toLowerCase();
        })[0];
        if (exact) {
          inputEl.value = exact.username;
          inputEl.dataset.linkedAccountId = exact.id;
          inputEl.dataset.linkedUsername = exact.username;
          inputEl.dataset.linkedAvatarUrl = exact.avatarUrl || '';
        }
        // La si nasconde sempre a questo punto (trovato o no): chi ha
        // premuto "+"/Invio sta commettendo l'aggiunta adesso, un
        // suggerimento rimasto visibile dopo sembra un'azione ancora da
        // fare quando invece è già stato deciso tutto (Fil, 2026-07-13,
        // dopo aver visto il suggerimento restare a schermo e pensato che
        // il nome non fosse stato aggiunto).
        hideDropdown();
      });
    }

    return { flush: flush };
  }

  /* ---------- fumetto informativo "una volta sola" ----------
     Fil, 2026-07-07: niente tour a schermate (troppo invasivo per un'app tra
     amici), solo un fumettino piccolo agganciato al campo giusto. Niente ✕
     (Fil, stesso giorno, dopo aver visto la prima versione: "mi sa troppo di
     banner"): sparisce da solo quando interagisci col campo a cui si
     riferisce (dismissTriggerEl + dismissEvents), non prima, e non torna più
     su quel dispositivo (localStorage). Se passato, onDismissed fa comparire
     il fumetto successivo solo DOPO che hai chiuso questo — così, su un form
     con più campi, li vedi in sequenza invece che tutti insieme.
     storageKey identifica IL CONCETTO spiegato, non la pagina: due punti
     diversi dell'app che spiegano la stessa cosa (es. la ricerca account in
     amici.html e crea.html) condividono la stessa chiave, così non lo
     rispieghi due volte alla stessa persona.
     Ritorna true se il fumetto è stato davvero mostrato (falso se già visto
     in passato, o se ne stavo già mostrando uno identico) — comodo per chi
     chiama in catena: se questo non si mostra, si passa subito al prossimo. */
  function showOnceHint(storageKey, containerEl, text, dismissTriggerEl, dismissEvents, onDismissed) {
    if (!containerEl || !text) return false;
    var fullKey = 'seeva:hintSeen:' + storageKey;
    try {
      if (localStorage.getItem(fullKey)) return false;
    } catch (e) { return false; }

    // già mostrato in questa stessa sessione di navigazione (es. sei tornato
    // allo step 2 avanti e indietro prima di chiuderlo): non raddoppiare
    if (containerEl.querySelector('.hint-bubble')) return false;

    var bubble = document.createElement('div');
    bubble.className = 'hint-bubble';
    bubble.textContent = text;
    containerEl.appendChild(bubble);

    var events = dismissEvents && dismissEvents.length ? dismissEvents : ['focus', 'click', 'change'];

    function dismiss() {
      try { localStorage.setItem(fullKey, '1'); } catch (e) { /* ignora */ }
      if (bubble.parentNode) bubble.parentNode.removeChild(bubble);
      if (dismissTriggerEl) {
        events.forEach(function (evt) { dismissTriggerEl.removeEventListener(evt, dismiss); });
      }
      if (typeof onDismissed === 'function') onDismissed();
    }

    if (dismissTriggerEl) {
      events.forEach(function (evt) { dismissTriggerEl.addEventListener(evt, dismiss); });
    }
    return true;
  }

  /* Popup "Attiva le notifiche", proposto attivamente a chi si registra o fa
     login (solo nell'app da Home schermo, vedi SeevaData.shouldOfferPushPrompt)
     -- Fil, 2026-07-19: "sono molto importanti per noi". Stesso stile visivo
     del popup "serve un profilo" (.signup-overlay/.signup-modal), sopra il
     contenuto della pagina corrente. Ritorna una Promise che si risolve
     quando il popup si chiude (attivate o "Non ora"), così chi chiama può
     aspettarlo prima di navigare altrove. */
  function showPushPrompt() {
    return new Promise(function (resolve) {
      var screenEl = document.querySelector('.screen');
      if (!screenEl) { resolve(); return; }

      var overlay = document.createElement('div');
      overlay.className = 'signup-overlay';
      overlay.innerHTML = ''
        + '<div class="signup-modal">'
        + '<div class="signup-modal-icon">' + SeevaPixel.bellSVG(34) + '</div>'
        + '<div class="signup-modal-title">Attiva le notifiche</div>'
        + '<div class="signup-modal-text">Ti avvisiamo quando qualcuno ti invita, conferma o cambia un evento — senza dover controllare l\'app di continuo.</div>'
        + '<button type="button" class="primary-btn" id="pushPromptEnableBtn" style="width:100%;">Attiva notifiche</button>'
        + '<a class="signup-skip-link" id="pushPromptSkipLink">Non ora</a>'
        + '</div>';
      screenEl.appendChild(overlay);
      try { SeevaPixel.assemble(overlay.querySelector('.signup-modal-icon'), 28); } catch (err) { /* ignora */ }
      try { window.SeevaData.trackStep('push_prompt_shown'); } catch (err) { /* contatore anonimo */ }

      function close() {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        resolve();
      }

      var enableBtn = overlay.querySelector('#pushPromptEnableBtn');
      var skipLink = overlay.querySelector('#pushPromptSkipLink');

      enableBtn.addEventListener('click', async function () {
        enableBtn.disabled = true;
        enableBtn.textContent = 'Attivo...';
        try {
          await window.SeevaData.subscribeToPush();
          try { window.SeevaData.trackStep('push_enabled'); } catch (err) { /* contatore anonimo */ }
          showToast('Notifiche attivate ✓');
        } catch (err) {
          // Permesso negato dal browser o errore: niente da fare qui, si
          // può sempre riattivare dal Profilo in un secondo momento.
          markPushPromptSkipped(); // Ondata 1: non richiederlo a ogni apertura
        }
        close();
      });

      skipLink.addEventListener('click', function (e) {
        e.preventDefault();
        markPushPromptSkipped();
        try { window.SeevaData.trackStep('push_skipped'); } catch (err) { /* contatore anonimo */ }
        close();
      });
    });
  }

  /* Ondata 1 (2026-12-27, segnalazione 11/12 "continua a dirmi attiva le
     notifiche"): dopo "Non ora" (o un errore) il popup non torna per 7 giorni. */
  var PUSH_SKIP_KEY = 'seeva:pushPromptSkippedAt';
  var PUSH_SKIP_DAYS = 7;
  function markPushPromptSkipped() {
    try { localStorage.setItem(PUSH_SKIP_KEY, String(Date.now())); } catch (e) { /* ignora */ }
  }
  function pushPromptRecentlySkipped() {
    try {
      var at = parseInt(localStorage.getItem(PUSH_SKIP_KEY) || '0', 10);
      return !!at && (Date.now() - at) < PUSH_SKIP_DAYS * 86400000;
    } catch (e) { return false; }
  }

  // Punto unico da chiamare dopo login/registrazione: controlla da solo se
  // ha senso proporre le notifiche (vedi shouldOfferPushPrompt in data.js) e
  // mostra il popup solo se sì -- chi chiama non deve sapere altro.
  async function offerPushPromptIfNeeded() {
    if (pushPromptRecentlySkipped()) return;
    if (!window.SeevaData || typeof window.SeevaData.shouldOfferPushPrompt !== 'function') return;
    var should = false;
    try {
      should = await window.SeevaData.shouldOfferPushPrompt();
    } catch (err) { return; }
    if (!should) return;
    await showPushPrompt();
  }

  /* Notifiche mai attivate su Android (2026-10-04, dopo "un'amica ha
     installato l'app da Samsung Internet ma in admin non risulta").
     In admin "App attiva" = ha le notifiche push attive. Il popup per
     attivarle però partiva SOLO subito dopo login/registrazione fatti
     dentro l'app installata: su Android l'app installata condivide il login
     col browser, quindi chi si registra nel browser e poi installa l'app
     entra già loggato e il popup non lo vede mai (infatti nessun Android a
     parte Fil ha le notifiche attive). Ora: aprendo l'app installata, se le
     notifiche non sono attive (e non le hai bloccate), il popup compare
     una volta per apertura dell'app. */
  function initStandalonePushOffer() {
    try {
      var isNative = document.documentElement.classList.contains('seeva-native');
      if (!window.SeevaData || ((!window.SeevaData.isStandaloneApp || !window.SeevaData.isStandaloneApp()) && !isNative)) return;
      if (sessionStorage.getItem('seeva:pushOfferedThisSession')) return;
      sessionStorage.setItem('seeva:pushOfferedThisSession', '1');
    } catch (err) { return; }
    window.setTimeout(function () { offerPushPromptIfNeeded(); }, 2500);
  }

  /* Notifiche: (1) il service worker può chiedere alla pagina di aprire
     un indirizzo quando non riesce a farlo lui (vedi notificationclick in
     sw.js); (2) aprendo l'app si tolgono dalla barra le notifiche di seeva
     già vecchie -- ipotesi di Fil, 2026-10-04: restavano lì dopo aver già
     visto tutto dall'app, e toccarle dopo non portava da nessuna parte. */
  function initNotificationHousekeeping() {
    /* App nativa (iPhone/Android, 2026-11-27): all'apertura e a ogni ritorno
       in primo piano si tolgono dal centro notifiche quelle di seeva e si
       azzera il badge (su iPhone lo fa anche SceneDelegate.swift). */
    try {
      var capP = window.Capacitor && window.Capacitor.Plugins;
      if (isNativeApp() && capP) {
        var clearNative = function () {
          try { if (capP.PushNotifications && capP.PushNotifications.removeAllDeliveredNotifications) Promise.resolve(capP.PushNotifications.removeAllDeliveredNotifications()).catch(function () {}); } catch (e) { /* ignora */ }
        };
        clearNative();
        if (capP.App && typeof capP.App.addListener === 'function') {
          capP.App.addListener('appStateChange', function (st) { if (st && st.isActive) clearNative(); });
        }
        document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') clearNative(); });
      }
    } catch (err) { /* ignora */ }
    if (!('serviceWorker' in navigator)) return;
    try {
      navigator.serviceWorker.addEventListener('message', function (e) {
        var d = e.data || {};
        if (d.type === 'seeva-navigate' && d.url && d.url.indexOf(location.origin) === 0) {
          var rel = d.url.slice(location.origin.length).replace(/^\//, '');
          if (/^(evento|index|eventi|notifiche|profilo|amici|crea|passati)\.html/.test(rel) && window.SeevaNav) window.SeevaNav.go(rel);
          else location.href = d.url;
        }
      });
      if (navigator.serviceWorker.startMessages) navigator.serviceWorker.startMessages();
    } catch (err) { /* ignora */ }
    function clearShown() {
      if (document.visibilityState !== 'visible') return;
      try { if (navigator.clearAppBadge) navigator.clearAppBadge().catch(function () {}); } catch (e) { /* ignora */ }
      navigator.serviceWorker.getRegistration('sw.js').then(function (reg) {
        if (!reg || !reg.getNotifications) return;
        return reg.getNotifications().then(function (list) { list.forEach(function (n) { n.close(); }); });
      }).catch(function () { /* ignora */ });
    }
    clearShown();
    document.addEventListener('visibilitychange', clearShown);
  }

  /* ---------- "Segnala problema" ----------
     Fil, 2026-07-20: bottone temporaneo per il giro di test con gli amici
     (da togliere più avanti — basterà cancellare questa funzione e la sua
     chiamata più sotto, niente da toccare nelle pagine HTML). Iniettato in
     JS su OGNI pagina invece che nell'HTML di ognuna, appunto per poterlo
     togliere da un solo punto quando non servirà più. Riusa
     .signup-overlay/.signup-modal (stesso stile dei popup già in evento.html)
     per il popup, mentre il bottone vive dentro .phone (vedi .report-
     problem-btn in style.css, ancorato appena sopra la navbar). */
  function initReportProblem() {
    if (document.getElementById('reportProblemBtn')) return; // già creato (non dovrebbe capitare, ma per sicurezza)
    var phone = document.querySelector('.phone');
    if (!phone) return;

    var btn = document.createElement('div');
    btn.className = 'report-problem-btn';
    btn.id = 'reportProblemBtn';
    btn.title = 'Segnala un problema';
    btn.textContent = '🐞';
    phone.appendChild(btn);

    var overlay = document.createElement('div');
    overlay.className = 'signup-overlay';
    overlay.id = 'reportProblemOverlay';
    overlay.style.display = 'none';
    overlay.innerHTML = ''
      + '<div class="signup-modal" style="text-align:left;">'
      + '<div class="list-header" style="margin-bottom:14px;">'
      + '<div class="card-title">Segnala un problema</div>'
      + '<div class="list-delete" id="reportProblemCloseBtn">Chiudi ✕</div>'
      + '</div>'
      + '<div class="signup-modal-text" style="text-align:left; margin-bottom:10px;">Scrivi cosa è successo: pagina, dispositivo e (se ci sono stati) gli ultimi errori vengono allegati da soli.</div>'
      + '<textarea class="report-problem-textarea" id="reportProblemText" maxlength="2000" placeholder="Es. ho premuto Conferma e non è successo niente..."></textarea>'
      + '<div class="field-hint" id="reportProblemError" style="color:var(--cancel-ink); min-height:16px; margin-top:6px;"></div>'
      + '<button type="button" class="primary-btn" id="reportProblemSendBtn" style="margin-top:14px;">Invia segnalazione</button>'
      + '</div>';
    document.body.appendChild(overlay);

    var textEl = overlay.querySelector('#reportProblemText');
    var errorEl = overlay.querySelector('#reportProblemError');
    var sendBtn = overlay.querySelector('#reportProblemSendBtn');
    var closeBtn = overlay.querySelector('#reportProblemCloseBtn');

    function openModal() {
      errorEl.textContent = '';
      textEl.value = '';
      overlay.style.display = 'flex';
      window.setTimeout(function () { textEl.focus(); }, 50);
    }
    function closeModal() { overlay.style.display = 'none'; }

    btn.addEventListener('click', openModal);
    // Riga "Segnala un problema" nel Profilo (2026-10-25): delegata, così
    // funziona anche dopo un cambio tab SPA che ricrea la pagina.
    document.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-open-report]')) openModal();
    });
    closeBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) closeModal(); });

    sendBtn.addEventListener('click', async function () {
      var message = textEl.value.trim();
      if (!message) { errorEl.textContent = 'Scrivi qualcosa prima di inviare.'; return; }
      if (!window.SeevaData) return;

      errorEl.textContent = '';
      sendBtn.disabled = true;
      var originalText = sendBtn.textContent;
      sendBtn.textContent = 'Invio...';
      try {
        await window.SeevaData.reportProblem(message, { recentErrors: recentClientErrors });
      } catch (err) {
        errorEl.textContent = 'Non sono riuscito a inviarla (' + SeevaData.friendlyErrorMessage(err) + '). Riprova.';
        sendBtn.disabled = false;
        sendBtn.textContent = originalText;
        return;
      }
      sendBtn.disabled = false;
      sendBtn.textContent = originalText;
      closeModal();
      showToast('Segnalazione inviata, grazie! 🙏');
    });
  }

  /* ---------- Popup di conferma/avviso in stile seeva (2026-10-14) ----------
     Prima si usavano window.confirm/window.alert: finestrelle grigie del
     browser, diverse su ogni telefono, mai tradotte, fuori stile. ask()
     restituisce una Promise<boolean> (si usa con await al posto di
     window.confirm), alert() mostra solo un messaggio con "OK". Riusano lo
     stile dei popup già esistenti (.signup-overlay/.signup-modal). Il testo
     va nel DOM, quindi lo traduce anche i18n.js come il resto dell'app. */
  var DANGER_RE = /^(eliminare|cancellare|annullare|uscire|segnalare che non)/i;
  function showDialog(message, withCancel, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var host = document.querySelector('.phone') || document.body;
      var overlay = document.createElement('div');
      overlay.className = 'signup-overlay seeva-dialog';
      var modal = document.createElement('div');
      modal.className = 'signup-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      var text = document.createElement('div');
      text.className = 'signup-modal-text';
      text.style.cssText = 'color:var(--ink); font-size:14.5px; white-space:pre-line; margin-bottom:18px;';
      text.textContent = String(message == null ? '' : message);
      modal.appendChild(text);
      var row = document.createElement('div');
      row.style.cssText = 'display:flex; gap:10px;';
      var okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'primary-btn';
      okBtn.style.cssText = 'margin:0; flex:1;';
      var danger = opts.danger != null ? opts.danger : (withCancel && DANGER_RE.test(String(message || '').trim()));
      if (danger) okBtn.style.background = 'var(--cancel)';
      okBtn.textContent = opts.okText || (withCancel ? (danger && /^\s*(Eliminare|Elimina)\b/i.test(String(message || '')) ? 'Elimina' : 'Sì') : 'OK');
      if (withCancel) {
        var cancelBtn = document.createElement('div');
        cancelBtn.className = 'add-date-btn';
        cancelBtn.setAttribute('role', 'button');
        cancelBtn.style.cssText = 'margin:0; flex:1; cursor:pointer; display:flex; align-items:center; justify-content:center;';
        cancelBtn.textContent = opts.cancelText || 'Annulla';
        cancelBtn.addEventListener('click', function () { close(false); });
        row.appendChild(cancelBtn);
      }
      row.appendChild(okBtn);
      modal.appendChild(row);
      overlay.appendChild(modal);
      var screen = document.querySelector('.screen');
      if (screen) screen.classList.add('has-open-modal');
      var done = false;
      function close(value) {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        if (screen && !document.querySelector('.screen .signup-overlay:not([style*="none"])')) screen.classList.remove('has-open-modal');
        resolve(value);
      }
      function onKey(e) {
        if (e.key === 'Escape') close(false);
        else if (e.key === 'Enter') close(true);
      }
      okBtn.addEventListener('click', function () { close(true); });
      overlay.addEventListener('click', function (e) { if (e.target === overlay) close(false); });
      document.addEventListener('keydown', onKey);
      host.appendChild(overlay);
      try { okBtn.focus({ preventScroll: true }); } catch (err) { /* ignora */ }
    });
  }
  function askDialog(message, opts) { return showDialog(message, true, opts); }
  function alertDialog(message, opts) { return showDialog(message, false, opts); }


  /* ---------- Schermata "Cerca e aggiungi persone" (Fil + Virgi, 2026-10-25) ----------
     Stile tag di Instagram: si apre a tutto schermo, in alto il campo di
     ricerca, sotto subito le persone che conosci già (amici e chi hai
     invitato in passato), tocchi e compare la spunta, poi "Fatto".
     Scrivendo, l'elenco si filtra e sotto compaiono anche gli altri su
     seeva (SeevaData.searchPeople: nome utente, nome e cognome veri).
     Con allowFreeName si può aggiungere anche un nome libero (chi non ha
     seeva: riceverà il link). Usata da crea.html e amici.html.
     opts: { title, known:[{name, accountId, avatarUrl, sub}], selected:[{name, accountId}],
             allowFreeName, doneLabel, onDone(selected[]) } */
  function openPeoplePicker(opts) {
    opts = opts || {};
    var esc = window.SeevaData ? SeevaData.escapeHTML : function (s) { return String(s); };
    var host = document.querySelector('.phone') || document.body;
    var known = (opts.known || []).slice();
    var keyOf = function (p) { return p.accountId ? 'a:' + p.accountId : 'n:' + String(p.name || '').trim().toLowerCase(); };
    var selected = {};
    var order = [];
    (opts.selected || []).forEach(function (p) { var k = keyOf(p); if (!selected[k]) { selected[k] = p; order.push(k); } });
    var remote = [];
    var remoteFor = '';
    var query = '';
    var searchTimer = null;
    var searchSeq = 0;
    // Rubrica iPhone (2026-11-27, ios-nativo.js): solo nell'app iPhone
    var contactsOn = !!(window.SeevaIOS && SeevaIOS.contactsAvailable && SeevaIOS.contactsAvailable());
    var bookMatched = [];   // contatti scelti già su seeva
    var bookOthers = [];    // contatti scelti non ancora su seeva
    /* Ricerca nella rubrica CON permesso (28/12, "una sola barra"): mentre si scrive il nome si cerca
       anche tra i contatti del telefono. Stati: checking | ask | granted | denied | na (non disponibile). */
    var bookSearch = !!(window.SeevaIOS && SeevaIOS.contactsSearchAvailable && SeevaIOS.contactsSearchAvailable());
    if (bookSearch) contactsOn = false; // sostituisce il vecchio bottone "Scegli dalla rubrica"
    var bookState = bookSearch ? 'checking' : 'na';
    var bookRes = { q: '', matched: [], others: [] };
    var bookSeq = 0;
    var bookTimer = null;

    // Suggerimento sotto la barra (solo dove c'è il link a tutti): le prime 3 aperture.
    var hintOn = false;
    if (opts.onShareLink) {
      try {
        var hn = parseInt(localStorage.getItem('seeva_pp_hint') || '0', 10) || 0;
        hintOn = hn < 3;
        if (hintOn) localStorage.setItem('seeva_pp_hint', String(hn + 1));
      } catch (e) { hintOn = true; }
    }
    var ov = document.createElement('div');
    ov.className = 'pp-overlay';
    ov.innerHTML = ''
      + '<div class="pp-head">'
      + '<button type="button" class="pp-cancel">Annulla</button>'
      + '<div class="pp-title">' + esc(opts.title || 'Aggiungi persone') + '</div>'
      + '<button type="button" class="pp-done"></button>'
      + '</div>'
      + '<div class="pp-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="18" height="18"><circle cx="11" cy="11" r="7"></circle><line x1="16.5" y1="16.5" x2="21" y2="21"></line></svg>'
      + '<input type="search" class="pp-input" placeholder="Scrivi il nome di chi vuoi invitare" autocomplete="off" autocapitalize="words" enterkeyhint="search"></div>'
      + '<div class="pp-book"></div>'
      + (contactsOn ? '<button type="button" class="pp-contacts-btn" data-pp-contacts style="display:flex;align-items:center;gap:8px;margin:0 16px 8px;padding:9px 14px;border:1px solid var(--track-soft);border-radius:999px;background:transparent;color:var(--ink);font:600 14px Inter,sans-serif;cursor:pointer;">📇 <span>Scegli dalla rubrica</span></button>' : '')
      + ''
      + '<div class="pp-selected"></div>'
      + '<div class="pp-list"></div>';
    host.appendChild(ov);

    var input = ov.querySelector('.pp-input');
    window.setTimeout(function () { try { input.focus(); } catch (e) { /* ignora */ } }, 80); // barra pronta a scrivere (28/12)
    var listEl = ov.querySelector('.pp-list');
    var selEl = ov.querySelector('.pp-selected');
    var doneBtn = ov.querySelector('.pp-done');

    function avatarHTML(p) {
      if (p.avatarUrl) return '<img src="' + esc(p.avatarUrl) + '" alt="" loading="lazy">';
      return esc((String(p.name || '?').trim().charAt(0) || '?').toUpperCase());
    }
    function rowHTML(p, k, o2) {
      var on = !!selected[k];
      o2 = o2 || {};
      var sub = o2.sub !== undefined ? o2.sub : p.sub;
      return '<div class="pp-row' + (on ? ' is-on' : '') + '" data-pp-key="' + esc(k) + '">'
        + '<div class="pp-av">' + (o2.av ? esc(o2.av) : avatarHTML(p)) + '</div>'
        + '<div class="pp-txt"><div class="pp-name" data-no-i18n>' + esc(o2.label || p.name) + '</div>'
        + (sub ? '<div class="pp-sub" data-no-i18n>' + esc(sub) + '</div>' : '') + '</div>'
        + '<div class="pp-check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg></div>'
        + '</div>';
    }
    var lookup = {};
    function render() {
      lookup = {};
      var q = query.trim().toLowerCase();
      var match = function (p) { return !q || String(p.name || '').toLowerCase().indexOf(q) !== -1 || String(p.sub || '').toLowerCase().indexOf(q) !== -1; };
      var knownShown = known.filter(match);
      var knownKeys = {};
      known.forEach(function (p) { knownKeys[keyOf(p)] = true; });
      /* Lista semplice (30/12, Fil: "super semplice"): solo DUE gruppi.
         1) chi ha seeva (conosciuti, trovati su seeva, trovati dalla rubrica);
         2) chi NON ha seeva ("gli mandi il link"), solo dalla rubrica.
         In fondo, una riga "Aggiungi «nome»" per chi non c'e' in nessuna lista. Niente titoli doppi, niente righe ripetute. */
      var html = '';
      var seevaRows = [], freeRows = [], shownKeys = {}, bookShown = {}, bookHas = false;
      var addSeeva = function (p) { var k = keyOf(p); if (shownKeys[k]) return; shownKeys[k] = true; lookup[k] = p; seevaRows.push([p, k]); };
      var addFree = function (p) {
        var k = keyOf(p);
        if (shownKeys[k] || bookShown[k]) return;
        // se una persona con seeva ha lo stesso nome non si ripete senza seeva
        if (seevaRows.some(function (r) { return String(r[0].name).trim().toLowerCase() === String(p.name).trim().toLowerCase(); })) return;
        bookShown[k] = true; lookup[k] = p; freeRows.push([p, k]);
      };
      var knownKeys = {};
      known.forEach(function (p) { knownKeys[keyOf(p)] = true; });
      knownShown.forEach(function (p) { if (p.accountId) addSeeva(p); else addFree(p); }); // chi e' stato aggiunto a mano (senza seeva) sta sotto 'Senza seeva', non sotto 'Su seeva'
      // Bug Fil, 2026-12-07: chi era GIA tra i conosciuti ma non combaciava col testo (es. "Michela Molino", in lista "Miki") non sparisce dai risultati del server.
      var others = remote.filter(function (p) { return !shownKeys[keyOf(p)]; });
      others.forEach(addSeeva);
      bookMatched.filter(function (p) { return !knownKeys[keyOf(p)] && match(p); }).forEach(addSeeva);
      if (bookState === 'granted' && bookRes.q && bookRes.q === query.trim()) {
        bookRes.matched.forEach(function (p) { if (!shownKeys[keyOf(p)]) { bookHas = true; addSeeva(p); } });
        if (opts.allowFreeName) {
          bookRes.others.forEach(function (c) {
            var p = { name: c.name, accountId: null, phone: c.phone || null };
            if (!shownKeys[keyOf(p)]) { bookHas = true; addFree(p); }
          });
        }
      }
      if (bookOthers.length) {
        if (opts.allowFreeName) {
          bookOthers.filter(function (p) { return !knownKeys[keyOf(p)] && match(p); }).forEach(addFree);
        } else if (!q) {
          html += '<div class="pp-nores"><div class="pp-nores-title">' + esc(bookOthers.length === 1 ? t('1 contatto non è ancora su seeva') : t('{n} contatti non sono ancora su seeva', { n: bookOthers.length })) + '</div>'
            + '<div class="pp-nores-text">Mandagli il link: si iscrivono in un attimo.</div>'
            + '<button type="button" class="pp-nores-btn" data-pp-invite>Invita col link</button></div>';
        }
      }
      if (seevaRows.length) {
        html += '<div class="pp-sec">' + esc(q ? t('Su seeva') : t('Persone che conosci')) + '</div>';
        seevaRows.forEach(function (r) { html += rowHTML(r[0], r[1]); });
      }
      if (freeRows.length) {
        html += '<div class="pp-sec">' + esc(t('Senza seeva: gli mandi il link')) + '</div>';
        freeRows.forEach(function (r) { html += rowHTML(r[0], r[1]).replace('class="pp-av">', 'class="pp-av pp-av-free">'); });
      }
      if (opts.onShareLink && !opts.allowFreeName && q.length >= 2 && remoteFor === query.trim() && !seevaRows.length) {
        html += '<div class="pp-nores"><div class="pp-nores-title">Nessuno con questo nome su seeva</div>'
          + '<div class="pp-nores-text">Non è ancora iscritto/a? Condividi il link a tutti: chi lo apre entra nell\'evento.</div>'
          + '<button type="button" class="pp-nores-btn" data-pp-sharelink>Usa il link a tutti</button></div>';
      }
      // riga finale "Aggiungi «nome»": solo se quel nome non e' gia' in lista e non e' stato trovato dal nome in rubrica ("mamma" -> Elena)
      var qLow = query.trim().toLowerCase();
      var viaLabel = bookState === 'granted' && bookRes.q === query.trim() && bookRes.matched.some(function (p) { return p.sub && String(p.sub).toLowerCase().indexOf(qLow) !== -1; });
      var noResults = !(seevaRows.length || freeRows.length);
      if (opts.allowFreeName && query.trim().length >= 2 && (query.trim().length >= 3 || noResults) && !viaLabel && !/[<>]/.test(query)) {
        var free = { name: query.trim().replace(/\s+/g, ' '), accountId: null };
        var fk = keyOf(free);
        var sameName = seevaRows.concat(freeRows).some(function (r) { return String(r[0].name).trim().toLowerCase() === free.name.toLowerCase(); });
        if (!sameName) {
          lookup[fk] = free;
          html += '<div class="pp-addrow">' + rowHTML(free, fk, { label: t('Aggiungi «{name}»', { name: free.name }), sub: t('Senza seeva: gli mandi il link'), av: '+' }).replace('class="pp-av">', 'class="pp-av pp-av-free">') + '</div>';
        }
      }
      if (!html) html = '<div class="pp-empty">' + esc(q ? 'Nessuno trovato con questo nome' : 'Scrivi il nome di chi vuoi aggiungere') + '</div>';
      listEl.innerHTML = html;
      var bookEl = ov.querySelector('.pp-book');
      if (bookEl) {
        if (bookState === 'ask') {
          bookEl.innerHTML = '<button type="button" class="pp-book-btn" data-pp-bookask><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18" aria-hidden="true"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4 4-6 8-6s8 2 8 6"></path></svg><b>' + esc(t('Cerca anche nella rubrica')) + '</b></button>'
            + '<div class="pp-book-note">' + esc(t('Il telefono ti chiede il permesso. I contatti restano sul tuo telefono.')) + '</div>';
        } else if (bookState === 'denied') {
          bookEl.innerHTML = '<div class="pp-book-note">' + esc(t('La rubrica è spenta. Se vuoi cercare anche lì, attivala dalle impostazioni del telefono (seeva > Contatti).')) + '</div>';
        } else bookEl.innerHTML = '';
      }
      input.placeholder = bookState === 'granted' ? t('Cerca tra amici e rubrica') : t('Scrivi il nome di chi vuoi invitare');
      selEl.innerHTML = order.map(function (k) {
        var p = selected[k];
        return '<button type="button" class="pp-pill" data-pp-unsel="' + esc(k) + '"><span class="pp-pill-av">' + avatarHTML(p) + '</span><span data-no-i18n>' + esc(p.name) + '</span><span class="pp-pill-x">✕</span></button>';
      }).join('');
      selEl.style.display = order.length ? '' : 'none';
      doneBtn.textContent = (opts.doneLabel || 'Fatto') + (order.length ? ' (' + order.length + ')' : '');
    }

    function toggle(k) {
      if (selected[k]) {
        delete selected[k];
        order = order.filter(function (x) { return x !== k; });
      } else if (lookup[k]) {
        selected[k] = lookup[k];
        order.push(k);
        if (lookup[k].accountId === null && !known.some(function (p) { return keyOf(p) === k; })) known.unshift(lookup[k]);
      }
      render();
    }

    function openContacts() {
      if (!contactsOn) return;
      SeevaIOS.pickContactsAndMatch().then(function (res) {
        if (!res) return;
        (res.matched || []).forEach(function (p) {
          var k = keyOf(p);
          if (!bookMatched.some(function (x) { return keyOf(x) === k; })) bookMatched.push(p);
          if (!selected[k]) { selected[k] = p; order.push(k); }
        });
        (res.others || []).forEach(function (o) {
          var p = { name: String(o.name).replace(/\s+/g, ' ').trim(), accountId: null, sub: 'Non ha seeva: gli mandi il link' };
          if (!p.name) return;
          var k = keyOf(p);
          if (!bookOthers.some(function (x) { return keyOf(x) === k; })) bookOthers.push(p);
          if (opts.allowFreeName && !selected[k]) { selected[k] = p; order.push(k); }
        });
        render();
      }, function () {
        showToast(t('Non riesco ad aprire la rubrica'));
      });
    }
    ov.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-pp-contacts]')) openContacts();
    });
    listEl.addEventListener('click', function (e) {
      if (e.target.closest('[data-pp-invite]')) {
        if (opts.onShareLink) {
          var keepI = order.map(function (k) { return selected[k]; });
          close();
          if (opts.onDone) opts.onDone(keepI);
          opts.onShareLink();
          return;
        }
        var inv = t('Organizziamo le uscite su seeva: si risponde con un tocco, senza mille messaggi nel gruppo. {url}', { url: (window.SeevaData && SeevaData.SITE_URL) || 'https://seeva.it' });
        if (navigator.share) navigator.share({ text: inv }).catch(function () {});
        else if (navigator.clipboard) navigator.clipboard.writeText(inv).then(function () { showToast(t('Messaggio copiato ✓')); });
        return;
      }
      if (e.target.closest('[data-pp-sharelink]')) {
        var keep = order.map(function (k) { return selected[k]; });
        close();
        if (opts.onDone) opts.onDone(keep);
        if (opts.onShareLink) opts.onShareLink();
        return;
      }
      var row = e.target.closest('[data-pp-key]');
      if (row) toggle(row.getAttribute('data-pp-key'));
    });
    selEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-pp-unsel]');
      if (b) toggle(b.getAttribute('data-pp-unsel'));
    });
    // numeri dei contatti trovati -> account seeva che hanno quel numero (server: match_contacts). Memorizza i risultati per non richiedere due volte.
    var bookPhoneCache = {};
    function bookPhoneMatch(list) {
      if (!(window.SeevaData && SeevaData.PHONE_FEATURE && SeevaData.matchContactPhones && SeevaData.normalizePhone)) return Promise.resolve({ people: [], phones: {} });
      var byPhone = {}, need = [];
      (list || []).forEach(function (c) {
        (c.phones || []).forEach(function (raw) {
          var n = SeevaData.normalizePhone(raw);
          if (!n.ok) return;
          if (!byPhone[n.e164]) byPhone[n.e164] = c.name;
          if (!(n.e164 in bookPhoneCache) && need.indexOf(n.e164) === -1) need.push(n.e164);
        });
      });
      var done = need.length ? SeevaData.matchContactPhones(need.slice(0, 60)).then(function (rows) {
        need.forEach(function (e) { bookPhoneCache[e] = null; });
        (rows || []).forEach(function (r) { bookPhoneCache[r.phone] = r; });
      }) : Promise.resolve();
      return done.then(function () {
        var people = [], phones = {}, seen = {};
        Object.keys(byPhone).forEach(function (e) {
          var r = bookPhoneCache[e];
          if (!r) return;
          phones[e] = true;
          if (seen[r.id]) return; seen[r.id] = 1;
          people.push({ name: r.username, accountId: r.id, avatarUrl: r.avatar || '', sub: t('In rubrica: {name}', { name: byPhone[e] }) });
        });
        return { people: people, phones: phones };
      });
    }
    function runBookSearch(q) {
      if (bookState !== 'granted') return;
      window.clearTimeout(bookTimer);
      var mySeq = ++bookSeq;
      if (q.length < 2) { bookRes = { q: '', matched: [], others: [] }; return; }
      bookTimer = window.setTimeout(function () {
        SeevaIOS.searchContacts(q).then(function (list) {
          if (mySeq !== bookSeq) return null;
          // solo nomi di rubrica in cui ogni parola scritta e' l'INIZIO di una parola ("el" trova Elena, non Fra-tel-lo)
          var toksB = q.toLowerCase().split(/\s+/).filter(Boolean);
          list = (list || []).filter(function (c) {
            var words = String(c.name || '').toLowerCase().split(/[\s._-]+/).filter(Boolean);
            return toksB.every(function (tk) { return words.some(function (w) { return w.indexOf(tk) === 0; }); });
          });
          // 2026-12-30 (Fil): oltre al vecchio confronto per email, si cerca chi ha seeva dal NUMERO del contatto:
          // cerchi "mamma" e esce l'account seeva con quel numero (es. Elena Pelissero), col nome di rubrica sotto.
          var phoneP = bookPhoneMatch(list).catch(function () { return { people: [], phones: {} }; });
          return Promise.all([SeevaIOS.matchContacts(list), phoneP]).then(function (rr) {
            if (mySeq !== bookSeq) return;
            var res = rr[0], ph = rr[1];
            var matched = ((res && res.matched) || []).slice();
            var have = {};
            matched.forEach(function (p) { if (p.accountId) have[p.accountId] = true; });
            ph.people.forEach(function (p) { if (!have[p.accountId]) { have[p.accountId] = true; matched.push(p); } });
            var others = ((res && res.others) || []).filter(function (c) {
              var n = c && c.phone && window.SeevaData && SeevaData.normalizePhone ? SeevaData.normalizePhone(c.phone) : null;
              return !(n && n.ok && ph.phones[n.e164]);
            });
            bookRes = { q: q, matched: matched, others: others };
            render();
          });
        }).catch(function () { /* niente rubrica: restano gli utenti seeva */ });
      }, 260);
    }
    function askBook() {
      if (SeevaIOS.grantMatchConsent) SeevaIOS.grantMatchConsent();
      SeevaIOS.requestContactsAccess().then(function (st) {
        bookState = st.granted ? 'granted' : (st.status === 'denied' ? 'denied' : 'na');
        render();
        if (bookState === 'granted') runBookSearch(query.trim());
      });
    }
    ov.addEventListener('click', function (e) {
      if (!(e.target.closest && e.target.closest('[data-pp-bookask]'))) return;
      askBook();
    });
    if (bookSearch) {
      SeevaIOS.contactsAccess().then(function (st) {
        bookState = st.status === 'granted' ? 'granted' : st.status === 'denied' ? 'denied' : st.status === 'unavailable' ? 'na' : 'ask';
        render();
        if (bookState === 'granted') runBookSearch(query.trim());
        // la PRIMA volta che si apre la ricerca la rubrica si attiva da sola: il telefono chiede il permesso una volta e basta (Fil, 30/12)
        if (bookState === 'ask') {
          var already = false;
          try { already = localStorage.getItem('seeva:bookAutoAsked') === '1'; localStorage.setItem('seeva:bookAutoAsked', '1'); } catch (err) { /* ignora */ }
          if (!already) askBook();
        }
      });
    }
    input.addEventListener('input', function () {
      query = input.value;
      render();
      window.clearTimeout(searchTimer);
      var q = query.trim();
      runBookSearch(q);
      if (q.length < 2 || !window.SeevaData || !SeevaData.searchPeople) { remote = []; remoteFor = ''; render(); return; }
      var mySeq = ++searchSeq;
      searchTimer = window.setTimeout(function () {
        SeevaData.searchPeople(q).then(function (res) {
          if (mySeq !== searchSeq) return;
          remoteFor = q;
          /* Solo nomi davvero simili (28/12, Fil: "se e' molto simile ad un utente di seeva lo trova"):
             ogni parola scritta deve essere l'INIZIO di una parola del nome utente o del nome vero;
             con una sola parola corta (meno di 4 lettere) non si mostra nessuno sconosciuto. */
          var toks = q.toLowerCase().split(/\s+/).filter(Boolean);
          var strong = function (r) {
            var words = (String(r.username || '') + ' ' + String(r.fullName || '')).toLowerCase().split(/[\s._-]+/).filter(Boolean);
            return toks.every(function (tk) { return words.some(function (w) { return w.indexOf(tk) === 0; }); });
          };
          var allowRemote = toks.length > 1 || q.length >= 4;
          remote = allowRemote ? (res || []).filter(strong).slice(0, 5).map(function (r) { return { name: r.username, accountId: r.id, avatarUrl: r.avatarUrl, sub: r.fullName || '' }; }) : [];
          render();
        });
      }, 220);
    });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') input.blur(); });

    function close() { ov.classList.remove('show'); window.setTimeout(function () { ov.remove(); }, 220); }
    ov.querySelector('.pp-cancel').addEventListener('click', close);
    doneBtn.addEventListener('click', function () {
      var out = order.map(function (k) { return selected[k]; });
      close();
      if (opts.onDone) opts.onDone(out);
    });

    render();
    requestAnimationFrame(function () { requestAnimationFrame(function () { ov.classList.add('show'); }); });
    // Niente tastiera all'apertura (Fil, 2026-10-25): prima si scorrono gli
    // amici già noti e si spuntano; per cercare qualcun altro si tocca il campo.
  }

  /* ---------- Foto nell'app Android: Scatta o Galleria (Fil, 2026-10-24,
     bug "non si può scattare foto sul momento") ----------
     Nel browser un <input type=file accept=image/*> propone già anche la
     fotocamera; dentro l'app (WebView) apre solo la galleria. Qui, SOLO
     nell'app, ogni input foto senza "capture" chiede prima Scatta/Galleria
     e poi si riapre da solo nel modo scelto. Il profilo ha già la sua scelta
     (input con capture), quindi non passa di qui. */
  if (document.documentElement.classList.contains('seeva-native')) {
    document.addEventListener('click', function (e) {
      var input = e.target;
      if (!input || input.tagName !== 'INPUT' || input.type !== 'file') return;
      if (!/image/.test(input.getAttribute('accept') || '')) return;
      if (input.getAttribute('data-src-chosen') === '1') { input.removeAttribute('data-src-chosen'); return; }
      if (input.hasAttribute('capture')) return;
      // la chat ha gia' il suo menu Scatta/Galleria: qui non va chiesto due volte (la finestra finiva SOTTO la chat, 2026-12-28)
      if (input.closest && input.closest('.cm-composer')) return;
      e.preventDefault();
      var host = document.body;
      var overlay = document.createElement('div');
      overlay.className = 'signup-overlay';
      overlay.style.zIndex = '20000'; overlay.style.position = 'fixed';
      overlay.innerHTML = '<div class="signup-modal">'
        + '<div class="signup-modal-title">Aggiungi una foto</div>'
        + '<div style="display:flex; flex-direction:column; gap:8px; margin-top:12px;">'
        + '<button type="button" class="lang-opt" data-src="camera">' + SeevaIco('camera', 20) + '<span>Scatta una foto</span></button>'
        + '<button type="button" class="lang-opt" data-src="gallery">' + SeevaIco('image', 20) + '<span>Scegli dalla galleria</span></button>'
        + '<button type="button" class="lang-opt" data-src="cancel" style="opacity:.7;">Annulla</button>'
        + '</div></div>';
      host.appendChild(overlay);
      overlay.addEventListener('click', function (ev) {
        var btn = ev.target.closest ? ev.target.closest('[data-src]') : null;
        if (!btn && ev.target !== overlay) return;
        overlay.remove();
        var src = btn ? btn.getAttribute('data-src') : 'cancel';
        if (src === 'cancel') return;
        if (src === 'camera') input.setAttribute('capture', 'environment');
        input.setAttribute('data-src-chosen', '1');
        input.click();
        if (src === 'camera') window.setTimeout(function () { input.removeAttribute('capture'); }, 1500);
      });
    }, true);
  }

  /* Piccola vibrazione al tocco dei pulsanti di risposta e azione (Fil,
     2026-10-26, "effetti wow"): su Android si "sente" il tocco come nelle
     app native. Dove non c'è (iPhone, computer) non succede niente. */
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('.rsvp-seg-btn, .hm-act-btn, .my-act, .org-action, .seeva-tabbar .nav-item, .primary-btn, .poll-opt:not(.is-static)') : null;
    if (t && navigator.vibrate) { try { navigator.vibrate(8); } catch (err) { /* ignora */ } }
  }, true);

  /* Errore sul campo (richiesta di Fil): il messaggio compare SOTTO il campo sbagliato, il campo diventa rosso e "scuote",
     il cursore ci va sopra. Sparisce da solo appena si scrive. Per gli errori non legati a un campo resta il testo in fondo. */
  function fieldError(input, msg) {
    if (typeof input === 'string') input = document.getElementById(input);
    if (!input) return false;
    var host = input.closest('.field') || input.parentNode;
    clearFieldError(input);
    input.classList.add('has-error');
    input.setAttribute('aria-invalid', 'true');
    var m = document.createElement('div');
    m.className = 'field-err'; m.setAttribute('role', 'alert');
    m.setAttribute('role', 'alert');
    m.textContent = (window.t ? window.t(msg) : msg);
    var anchor = input.nextElementSibling && input.nextElementSibling.classList && input.nextElementSibling.classList.contains('field-hint') ? input.nextElementSibling : input;
    anchor.insertAdjacentElement('afterend', m);
    input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake');
    if (navigator.vibrate) { try { navigator.vibrate([20, 40, 20]); } catch (e) { /* ignora */ } }
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    try { (host || input).scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* ignora */ }
    var off = function () { clearFieldError(input); input.removeEventListener('input', off); input.removeEventListener('change', off); input.removeEventListener('click', off); };
    input.addEventListener('input', off); input.addEventListener('change', off); input.addEventListener('click', off);
    return true;
  }
  function clearFieldError(input) {
    if (!input) return;
    input.classList.remove('has-error', 'shake');
    input.removeAttribute('aria-invalid');
    var host = input.closest('.field') || input.parentNode;
    if (host) host.querySelectorAll('.field-err').forEach(function (n) { n.remove(); });
  }
  function clearAllFieldErrors(root) {
    (root || document).querySelectorAll('.has-error').forEach(clearFieldError);
  }

  window.SeevaUI = {
    refresh: refreshDynamicContent,
    fieldError: fieldError,
    clearFieldError: clearFieldError,
    clearAllFieldErrors: clearAllFieldErrors,
    ask: askDialog,
    alert: alertDialog,
    toast: showToast,
    attachAccountSearch: attachAccountSearch,
    openPeoplePicker: openPeoplePicker,
    showOnceHint: showOnceHint,
    offerPushPromptIfNeeded: offerPushPromptIfNeeded,
    // Fil, 2026-08-23: stessa funzione già usata per i numeri delle barre
    // di progresso (initProgressBars più sopra), esposta anche a chi non è
    // dentro questo file — la usa index.html per i numeri sui riquadri.
    animateCount: animateCount,
    flashAttendanceBadge: flashAttendanceBadge
  };

  /* ---------- Auguri di compleanno (Fil, 2026-10-24) ----------
     Alle 9 del giorno del compleanno la Edge Function send-birthday-greetings
     manda una push; toccandola si apre index.html?auguri=AAAA-MM-GG e qui
     compare la schermata a tutto schermo con i coriandoli (stessa grafica
     della sorpresa fatta a Virginia il 23/10). Nient'altro: niente pillola
     in Home. Vale il giorno del compleanno e quello dopo (per chi tocca la
     notifica in ritardo); con una data vecchia nel link non succede niente. */
  function initBirthdayGreeting() {
    var m = /[?&]auguri=(\d{4}-\d{2}-\d{2})/.exec(window.location.search);
    if (!m) return;
    var acc = window.SeevaData && SeevaData.getAccount && SeevaData.getAccount();
    if (!acc || !acc.id) return;
    function romeISO(d) {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    }
    var today = romeISO(new Date());
    var yesterday = romeISO(new Date(Date.now() - 24 * 3600 * 1000));
    if (m[1] !== today && m[1] !== yesterday) return;
    if (document.getElementById('bdayOverlay')) return;

    var en = !!(window.SeevaI18n && SeevaI18n.isEnglish);
    var name = String(acc.username || '').trim();
    var esc = (window.SeevaData && SeevaData.escapeHTML) ? SeevaData.escapeHTML : function (x) { return x; };
    var title = en ? 'Happy birthday' + (name ? ', ' + esc(name) : '') + '!' : 'Tanti auguri' + (name ? ', ' + esc(name) : '') + '!';
    var p1 = en ? 'Today seeva is celebrating with you 🧡' : 'Oggi seeva festeggia con te 🧡';
    var p2 = en ? 'May this be a year full of confirmed events, friends who reply straight away and zero expenses to split 🥂'
                : 'Che sia un anno pieno di eventi confermati, amici che rispondono subito e zero spese da dividere 🥂';
    var sign = en ? '— The whole seeva team' : '— Tutto il team di seeva';
    var btn = en ? 'Thank you! 🥳' : 'Grazie! 🥳';

    var css = document.createElement('style');
    css.textContent =
      '#bdayOverlay{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;' +
      'background:radial-gradient(circle at 30% 20%,#FF9A4D 0%,#3F7D5C 35%,#2B5E44 100%);overflow:hidden;opacity:0;transition:opacity .4s ease}' +
      '#bdayOverlay.show{opacity:1}' +
      '#bdayOverlay .bday-card{position:relative;z-index:1;max-width:360px;width:100%;text-align:center;color:#fff;' +
      'padding:30px 22px;border-radius:28px;background:rgba(16, 20, 17,.38);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:0 20px 50px rgba(0,0,0,.18);' +
      'transform:scale(.85);transition:transform .6s cubic-bezier(.2,1.4,.4,1)}' +
      '#bdayOverlay.show .bday-card{transform:scale(1)}' +
      '#bdayOverlay .bday-cake{font-size:84px;line-height:1;margin-bottom:12px;animation:bdayBounce 1.6s ease-in-out infinite}' +
      '#bdayOverlay h1{font-family:Inter, sans-serif;font-size:36px;line-height:1.1;margin:0 0 14px;color:#fff}' +
      '#bdayOverlay p{font-family:Inter,sans-serif;font-size:17px;line-height:1.5;margin:0 0 10px;color:#fff;opacity:.95}' +
      '#bdayOverlay .bday-sign{font-style:italic;opacity:.85;margin-top:18px}' +
      '#bdayOverlay button{margin-top:20px;border:0;border-radius:999px;padding:14px 34px;font:600 17px Inter,sans-serif;' +
      'background:#fff;color:#2B5E44;box-shadow:0 8px 24px rgba(0,0,0,.2);cursor:pointer}' +
      '#bdayOverlay .bday-rain{position:absolute;inset:0;z-index:0;pointer-events:none}' +
      '#bdayOverlay .bday-c{position:absolute;top:-20px;width:10px;height:16px;border-radius:2px;animation:bdayFall linear infinite}' +
      '@keyframes bdayFall{to{transform:translateY(110vh) rotate(720deg)}}' +
      '@keyframes bdayBounce{0%,100%{transform:translateY(0) rotate(-4deg)}50%{transform:translateY(-10px) rotate(4deg)}}';
    document.head.appendChild(css);

    var ov = document.createElement('div');
    ov.id = 'bdayOverlay';
    ov.setAttribute('translate', 'no');
    ov.setAttribute('data-no-i18n', '');
    ov.innerHTML =
      '<div class="bday-card">' +
        '<div class="bday-cake">🎂</div>' +
        '<h1>' + title + '</h1>' +
        '<p>' + p1 + '</p>' +
        '<p>' + p2 + '</p>' +
        '<p class="bday-sign">' + sign + '</p>' +
        '<button type="button">' + btn + '</button>' +
      '</div>';
    var rain = document.createElement('div');
    rain.className = 'bday-rain';
    ov.insertBefore(rain, ov.firstChild);
    var colors = ['#FFFFFF', '#E1EFE6', '#E3A82B', '#E4EEE8', '#6DB88E', '#FFD23F'];
    for (var i = 0; i < 60; i++) {
      var c = document.createElement('span');
      c.className = 'bday-c';
      c.style.left = (Math.random() * 100) + '%';
      c.style.background = colors[i % colors.length];
      c.style.animationDuration = (3 + Math.random() * 4) + 's';
      c.style.animationDelay = (-Math.random() * 6) + 's';
      c.style.transform = 'rotate(' + Math.floor(Math.random() * 360) + 'deg)';
      rain.appendChild(c);
    }
    document.body.appendChild(ov);
    requestAnimationFrame(function () { requestAnimationFrame(function () { ov.classList.add('show'); }); });
    try { if (navigator.vibrate) navigator.vibrate([80, 60, 80]); } catch (e) { /* ok */ }

    ov.querySelector('button').addEventListener('click', function () {
      ov.classList.remove('show');
      setTimeout(function () { ov.remove(); css.remove(); }, 450);
      // toglie ?auguri=... dall'indirizzo: ricaricando la Home non riappare
      try { history.replaceState(history.state, '', window.location.pathname); } catch (e) { /* ok */ }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initTabbar();
    initNavIndicator();
    initPageTransitions();
    // Swipe orizzontale tra le tab lasciato spento con la barra nuova
    // (2026-10-25): si confondeva con lo swipe per togliere le card in Home
    // e con "+ Crea" in mezzo alle tab. Si può riaccendere togliendo il //.
    // initTabSwipeNavigation();
    initRipples();
    initProgressBars();
    initScrollReveal();
    initConfetti();
    initChipPop();
    initRepeatShortcuts();
    initSwipeToRemove();
    initTodayDate();
    initAttendanceBadge();
    initPendingToast();
    initKeyboardAwareNavbar();
    initKeyboardInsets();
    initBottomOverscrollGuard();
    initSplashScreen();
    initPhoneGate();
    initHomeInstallPrompt();
    initHomePhotoPrompt();
    initInstallPromptPopup();
    maybeAutoShowInstallPrompt();
    initReportProblem();
    initGlobalNotifWatcher();
    initOpenInAppBanner();
    try { initTypedDates(); } catch (err) { /* mai bloccare la pagina per questo */ }
    initStandalonePushOffer();
    try { if (window.SeevaData && SeevaData.trackStep) SeevaData.trackStep('session_start', true); } catch (err) { /* contatori anonimi: mai bloccanti */ }
    try { if (window.SeevaData && SeevaData.syncMyLang) SeevaData.syncMyLang().catch(function () {}); } catch (err) { /* mai bloccare la pagina */ }
    initNotificationHousekeeping();
    try { initBirthdayGreeting(); } catch (err) { /* mai bloccare la pagina per questo */ }
    try { initNoUselessScroll(); } catch (err) { /* mai bloccare la pagina per questo */ }
  });

  /* ---------- Date scrivibili a mano (Big Fra, 2026-10-03: "se non
     voglio usare il calendario, vorrei poter inserire la data
     manualmente") ----------
     Ogni <input type="date"> dell'app riceve accanto un campo di testo
     "gg/mm/aaaa" (le barre si mettono da sole) e resta usabile come prima
     toccando l'icona calendario a destra. Il campo date originale resta la
     "fonte di verità" (tutto il resto del codice legge/scrive .value lì):
     qui teniamo solo sincronizzati i due. */
  function initTypedDates() {
    var proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    /* Fil, 2026-10-25: "quando premi per selezionare una data ti apre il
       calendario di sistema, scriverla a mano sono in pochi". Il campo di
       testo ora è solo un'etichetta (sola lettura, data scritta per bene:
       "sab 31 ott 2026") e il calendario vero del telefono copre tutto il
       campo: un tocco ovunque lo apre. */
    function isoToText(iso) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
      if (!m) return '';
      try {
        return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(window.SeevaI18n ? SeevaI18n.locale() : 'it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '');
      } catch (err) { return m[3] + '/' + m[2] + '/' + m[1]; }
    }
    function textToISO(txt) {
      var m = /^\s*(\d{1,2})[\/\.\-\s](\d{1,2})[\/\.\-\s](\d{2}|\d{4})\s*$/.exec(txt || '');
      if (!m) return null;
      var d = +m[1], mo = +m[2], y = +m[3];
      if (y < 100) y += 2000;
      var dt = new Date(y, mo - 1, d);
      if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
      return y + '-' + pad(mo) + '-' + pad(d);
    }
    function enhance(dateInput) {
      if (dateInput.__typedDate || dateInput.hasAttribute('data-no-typed')) return;
      dateInput.__typedDate = true;
      var wrap = document.createElement('span');
      wrap.className = 'date-typed';
      var text = document.createElement('input');
      text.type = 'text';
      text.className = 'date-typed-text';
      text.setAttribute('inputmode', 'none');
      text.setAttribute('autocomplete', 'off');
      text.readOnly = true;
      text.tabIndex = -1;
      text.placeholder = document.getElementById('crPickLabel') ? 'Tocca per scegliere' : 'Scegli il giorno';
      dateInput.parentNode.insertBefore(wrap, dateInput);
      wrap.appendChild(text);
      wrap.appendChild(dateInput);
      dateInput.classList.add('date-typed-native');
      dateInput.setAttribute('aria-label', 'Scegli dal calendario');
      // In più dei browser che aprono il calendario da soli al tocco:
      // showPicker() dove c'è (Chrome/Android, Safari recente).
      dateInput.addEventListener('click', function () {
        try { if (dateInput.showPicker) dateInput.showPicker(); } catch (err) { /* il browser lo apre da solo */ }
      });

      // Se il codice imposta .value da sé (bozza ripristinata, modifica
      // evento), il testo si aggiorna comunque.
      try {
        Object.defineProperty(dateInput, 'value', {
          configurable: true,
          get: function () { return proto.get.call(this); },
          set: function (v) { proto.set.call(this, v); text.value = isoToText(proto.get.call(this)); text.classList.remove('is-invalid'); }
        });
      } catch (err) { /* ignora: resta solo il calendario */ }
      text.value = isoToText(proto.get.call(dateInput));

      function fire() {
        dateInput.dispatchEvent(new Event('input', { bubbles: true }));
        dateInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
      text.addEventListener('input', function (e) {
        var v = text.value;
        // barre automatiche solo mentre si scrive (non cancellando)
        if (e.inputType && e.inputType.indexOf('delete') !== 0) {
          var digits = v.replace(/\D/g, '').slice(0, 8);
          var slashesOk = true;
          for (var si = 0; si < v.length; si++) { if (v[si] === '/' && si !== 2 && si !== 5) slashesOk = false; }
          if (slashesOk && /^\d+$/.test(v.replace(/\//g, ''))) {
            v = digits.slice(0, 2) + (digits.length > 2 ? '/' + digits.slice(2, 4) : '') + (digits.length > 4 ? '/' + digits.slice(4) : '');
            if (digits.length === 2 || digits.length === 4) v += '/';
            text.value = v;
          }
        }
        var iso = textToISO(text.value);
        var before = proto.get.call(dateInput);
        proto.set.call(dateInput, iso || '');
        text.classList.toggle('is-invalid', !iso && text.value.replace(/\D/g, '').length >= 6);
        if ((iso || '') !== before) fire();
      });
      text.addEventListener('blur', function () {
        if (text.value && !textToISO(text.value)) text.classList.add('is-invalid');
      });
      dateInput.addEventListener('change', function () {
        if (document.activeElement === text) return; // stai scrivendo: non toccare il testo
        text.value = isoToText(proto.get.call(dateInput));
        text.classList.remove('is-invalid');
      });
      dateInput.addEventListener('input', function () {
        if (document.activeElement !== text) text.value = isoToText(proto.get.call(dateInput));
      });
    }
    function scan(root) {
      (root.querySelectorAll ? root.querySelectorAll('input[type="date"]') : []).forEach(enhance);
    }
    scan(document);
    if (window.MutationObserver) {
      new MutationObserver(function (muts) {
        muts.forEach(function (m) {
          m.addedNodes.forEach(function (n) {
            if (n.nodeType !== 1) return;
            if (n.matches && n.matches('input[type="date"]')) enhance(n); else scan(n);
          });
        });
      }).observe(document.body, { childList: true, subtree: true });
    }
  }

  // Gestisce il tasto "indietro" del browser (bfcache): la pagina torna dalla cache
  // già con le vecchie classi di transizione, quindi la rimettiamo a posto di scatto.
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) {
      var screen = document.querySelector('.screen');
      if (screen) {
        resetScreen(screen);
        screen.classList.add('slide-in-active');
      }
    }
  });

})();

/* ==========================================================================
   Animazioni "seeva motion" (Fil, 2026-11-02)
   Stile preso da un video di UI motion: una forma che si trasforma invece
   di sparire, movimenti "a molla" corti, contenuto che cambia con una
   leggera sfocatura. Prima provate su una pagina di prova, poi messe qui.
   Quasi tutto è AUTOMATICO: un MutationObserver guarda la pagina e anima
   da solo quello che cambia, così le pagine non vanno toccate una a una.
   - pulsante il cui testo diventa "Salvo..."/"Creo..." -> si stringe in
     un cerchio che gira; SeevaMotion.success(btn) lo fa diventare ✓;
   - Ci sono / Forse / Non ci sono (.rsvp-seg): la scelta scivola;
   - barra in basso: la macchia dietro l'icona si allunga (SeevaMotion.tab);
   - numeri (conteggi, totali, voti): le cifre cambiate scorrono;
   - barre dei voti (date e sondaggi): crescono dal valore di prima;
   - righe di "chi porta cosa" e opzioni dei sondaggi: se cambiano posto
     scivolano nel posto nuovo invece di saltare;
   - facce nuove fra i partecipanti: entrano con un piccolo rimbalzo;
   - data confermata: compare con una piccola molla;
   - campanella: oscilla una volta quando arrivano notifiche nuove.
   Con "riduci animazioni" attivo nel telefono non fa niente.
   Backup di prima: _backup_prima_animazioni/
   ========================================================================== */
(function () {
  if (window.SeevaMotion) return;
  var reduce = false;
  try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* ignora */ }
  var SPRING = 'cubic-bezier(.32,1.25,.6,1)';
  var mem = Object.create(null);
  var pageKey = location.pathname + location.search;

  function reflow(el) { return el.offsetWidth; }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function esc(c) { return c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c; }
  function isDigit(c) { return c >= '0' && c <= '9'; }

  /* ---------- 1. pulsante -> caricamento -> spunta ---------- */
  function isLoadingText(s) { s = (s || '').trim(); return s.length > 2 && s.length < 40 && /(\.\.\.|…)$/.test(s); }
  function canShrink(btn) {
    var p = btn.parentElement;
    if (!p) return false;
    var n = 0;
    for (var i = 0; i < p.children.length; i++) { var c = p.children[i]; if (c.tagName === 'BUTTON' || c.tagName === 'A') n++; }
    return n === 1 && btn.offsetWidth > btn.offsetHeight * 1.6 && btn.offsetHeight > 0;
  }
  function busy(btn) {
    if (reduce || btn.classList.contains('mo-busy')) return;
    var cs = getComputedStyle(btn);
    btn.style.setProperty('--mo-ink', cs.color);
    if (cs.position === 'static') { btn.style.position = 'relative'; btn.dataset.moPos = '1'; }
    btn.classList.add('mo-busy');
    if (canShrink(btn)) {
      var w = btn.offsetWidth, h = btn.offsetHeight;
      btn.style.transition = 'none';
      btn.style.width = w + 'px';
      reflow(btn);
      btn.style.transition = 'width .45s ' + SPRING + ', border-radius .3s ease, background-color .3s ease';
      btn.classList.add('mo-shrink');
      btn.style.width = h + 'px';
    }
  }
  function unbusy(btn) {
    if (!btn.classList.contains('mo-busy')) return;
    btn.classList.remove('mo-busy', 'mo-done');
    if (btn.dataset.moPos) { btn.style.position = ''; delete btn.dataset.moPos; }
    if (btn.classList.contains('mo-shrink')) {
      var from = btn.offsetWidth;
      btn.style.transition = 'none';
      btn.style.width = '';
      btn.classList.remove('mo-shrink');
      var to = btn.offsetWidth;
      btn.style.width = from + 'px';
      reflow(btn);
      btn.style.transition = 'width .45s ' + SPRING + ', border-radius .3s ease, background-color .3s ease';
      btn.style.width = to + 'px';
      setTimeout(function () { btn.style.width = ''; btn.style.transition = ''; }, 480);
    }
  }
  // Da chiamare quando il salvataggio è andato bene, PRIMA di rimettere il
  // testo o chiudere/cambiare pagina: mostra la ✓ per un attimo.
  function success(btn) {
    if (reduce || !btn || !btn.isConnected) return Promise.resolve();
    busy(btn);
    btn.classList.add('mo-done');
    return wait(620);
  }
  function checkButton(btn) {
    if (!btn || btn.closest('.mo-skip')) return;
    var loading = isLoadingText(btn.textContent);
    if (loading && !btn.classList.contains('mo-busy')) {
      var seg = btn.closest('.rsvp-seg');
      if (seg) segPick(seg, btn);
      busy(btn);
    } else if (!loading && btn.classList.contains('mo-busy') && !btn.classList.contains('mo-done')) {
      unbusy(btn);
    } else if (!loading && btn.classList.contains('mo-done')) {
      // testo rimesso dopo la ✓: torna com'era
      setTimeout(function () { unbusy(btn); }, 0);
    }
  }

  /* ---------- 2. selettore che si allunga (Ci sono / Forse / No) ---------- */
  function placePill(box, pill, target, animate, dir) {
    var b = box.getBoundingClientRect(), r = target.getBoundingClientRect();
    var L = r.left - b.left - box.clientLeft, R = b.right - r.right - box.clientLeft;
    var T = r.top - b.top - box.clientTop, H = r.height;
    if (!animate || reduce) {
      pill.style.transition = 'none';
    } else {
      var fast = '.34s', lag = '.34s'; // nuovo stile: scivola, non si allunga
      pill.style.transition = 'left ' + (dir > 0 ? lag : fast) + ' ' + SPRING + ', right ' + (dir > 0 ? fast : lag) + ' ' + SPRING + ', background-color .3s ease, top .3s ease';
    }
    pill.style.left = L + 'px'; pill.style.right = R + 'px';
    pill.style.top = T + 'px'; pill.style.height = H + 'px';
    if (!animate) { reflow(pill); pill.style.transition = ''; }
  }
  /* Piccola festa quando rispondi "Ci sono": una dozzina di pallini colorati partono dal pulsante (2026-12-28). */
  function burst(el) {
    if (reduce || !el || !el.animate) return;
    var r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var cols = ['#3F7D5C', '#6DB88E', '#FFC700', '#2E6A4A', '#BFE3CE']; // nuovo stile: pixel quadrati verdi e gialli
    for (var i = 0; i < 12; i++) {
      var d = document.createElement('i');
      d.style.cssText = 'position:fixed;left:' + cx + 'px;top:' + cy + 'px;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:1px;pointer-events:none;z-index:9999;background:' + cols[i % cols.length];
      document.body.appendChild(d);
      var ang = (Math.PI * 2 / 12) * i + Math.random() * 0.45, dist = 46 + Math.random() * 34;
      var an = d.animate([
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: 'translate(' + Math.cos(ang) * dist + 'px,' + (Math.sin(ang) * dist - 10) + 'px) scale(.3)', opacity: 0 }
      ], { duration: 620 + Math.random() * 200, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
      an.onfinish = (function (n) { return function () { n.remove(); }; })(d);
    }
  }
  function segButtons(seg) { return [].slice.call(seg.querySelectorAll('.rsvp-seg-btn')); }
  function segState(btn) { return btn.classList.contains('is-yes') ? 'yes' : btn.classList.contains('is-maybe') ? 'maybe' : 'no'; }
  function segSetup(seg) {
    if (seg._moPill) return seg._moPill;
    seg.classList.add('mo-seg');
    var pill = document.createElement('div');
    pill.className = 'mo-pill';
    seg.insertBefore(pill, seg.firstChild);
    seg._moPill = pill;
    return pill;
  }
  function segShow(seg, btn, animate, dir) {
    var pill = segSetup(seg);
    if (!btn) { pill.style.opacity = '0'; return; }
    var wasHidden = pill.style.opacity === '0' || !pill.style.left;
    pill.setAttribute('data-state', segState(btn));
    placePill(seg, pill, btn, animate && !wasHidden, dir);
    pill.style.opacity = '1';
  }
  // tap con salvataggio partito: la scelta scivola subito sul nuovo pulsante
  function segPick(seg, btn) {
    var btns = segButtons(seg), old = seg.querySelector('.rsvp-seg-btn.is-active');
    var from = old ? btns.indexOf(old) : -1, to = btns.indexOf(btn);
    btns.forEach(function (x) { x.classList.toggle('is-active', x === btn); });
    segShow(seg, btn, true, to > from ? 1 : -1);
    if (btn.classList.contains('is-yes') && to !== from) burst(btn);
    seg._moIdx = to;
    mem['seg:' + pageKey + ':' + (seg.getAttribute('data-ctx') || '')] = to;
  }
  function segScan() {
    document.querySelectorAll('.rsvp-seg').forEach(function (seg) {
      if (!seg.offsetParent) return;
      var btns = segButtons(seg), active = seg.querySelector('.rsvp-seg-btn.is-active');
      var idx = active ? btns.indexOf(active) : -1;
      var key = 'seg:' + pageKey + ':' + (seg.getAttribute('data-ctx') || '');
      if (!seg._moPill) {
        var prev = mem[key];
        if (prev != null && prev >= 0 && idx >= 0 && prev !== idx && btns[prev]) {
          segShow(seg, btns[prev], false);
          reflow(seg);
          segShow(seg, active, true, idx > prev ? 1 : -1);
        } else {
          segShow(seg, active, false);
        }
      } else if (seg._moIdx !== idx) {
        segShow(seg, active, true, idx > (seg._moIdx || 0) ? 1 : -1);
      }
      seg._moIdx = idx;
      mem[key] = idx;
    });
  }

  /* ---------- 3. barra in basso ---------- */
  function tab(nav) {
    if (!nav) return;
    var active = nav.querySelector('.nav-item.active:not(.nav-create)');
    var pill = nav.querySelector('.mo-tabpill');
    if (!pill) { pill = document.createElement('div'); pill.className = 'mo-tabpill'; nav.insertBefore(pill, nav.firstChild); }
    if (!active || !nav.offsetParent) { pill.style.opacity = '0'; nav._moTab = null; return; }
    var icon = active; // nuovo stile: la macchia copre tutta la voce (icona + nome)
    var n = nav.getBoundingClientRect(), r = icon.getBoundingClientRect();
    var pad = 0;
    var L = r.left - n.left - pad - nav.clientLeft, R = n.right - r.right - pad - nav.clientLeft;
    var prev = nav._moTab;
    if (!prev || reduce) {
      pill.style.transition = 'none';
    } else {
      var dir = L > prev ? 1 : -1, fast = '.34s', lag = '.34s'; // nuovo stile: scivola, non si allunga
      pill.style.transition = 'left ' + (dir > 0 ? lag : fast) + ' ' + SPRING + ', right ' + (dir > 0 ? fast : lag) + ' ' + SPRING + ', opacity .2s ease';
    }
    pill.style.top = (r.top - n.top - nav.clientTop) + 'px';
    pill.style.height = r.height + 'px';
    pill.style.left = L + 'px'; pill.style.right = R + 'px';
    pill.style.opacity = '1';
    if (!prev) { reflow(pill); pill.style.transition = ''; }
    nav._moTab = L;
  }

  /* ---------- 4. numeri che scorrono ---------- */
  var ROLL_SEL = '.people-counts, .sheet-count, .poll-opt-count, .exp-me-sub, .hm-count, .bell-badge, .face-more, .org-action-count, .poll-pick-count, .mo-roll';
  function onlyText(el) {
    for (var i = 0; i < el.childNodes.length; i++) if (el.childNodes[i].nodeType !== 3) return false;
    return true;
  }
  function numOf(s) { var d = s.replace(/[^0-9]/g, ''); return d ? parseInt(d, 10) : 0; }
  function roll(el, from, to) {
    if (reduce || !onlyText(el) || !el.offsetParent) return;
    var simple = /^[+0-9.,\s€]*$/;
    if (from.length !== to.length) {
      if (!simple.test(from) || !simple.test(to)) return;
      el.classList.remove('mo-swap'); reflow(el); el.classList.add('mo-swap');
      setTimeout(function () { el.classList.remove('mo-swap'); }, 500);
      return;
    }
    var changed = false;
    for (var i = 0; i < to.length; i++) {
      if (from[i] !== to[i]) { if (!isDigit(from[i]) || !isDigit(to[i])) return; changed = true; }
    }
    if (!changed) return;
    var up = numOf(to) >= numOf(from), html = '';
    for (var j = 0; j < to.length; j++) {
      html += from[j] !== to[j]
        ? '<span class="mo-d"><span class="mo-d-out" aria-hidden="true">' + esc(from[j]) + '</span><span class="mo-d-in">' + esc(to[j]) + '</span></span>'
        : esc(to[j]);
    }
    el.setAttribute('data-mo-rolling', '1');
    el.classList.add(up ? 'mo-up' : 'mo-down');
    el.innerHTML = html;
    setTimeout(function () {
      if (el.getAttribute('data-mo-rolling') && el.querySelector('.mo-d')) el.textContent = to;
      el.removeAttribute('data-mo-rolling');
      el.classList.remove('mo-up', 'mo-down');
    }, 650);
  }
  function rollScan() {
    var counts = Object.create(null);
    document.querySelectorAll(ROLL_SEL).forEach(function (el) {
      var cls = el.className.split(' ')[0];
      counts[cls] = (counts[cls] || 0) + 1;
      if (el.getAttribute('data-mo-rolling')) return;
      var key = 'roll:' + pageKey + ':' + cls + ':' + (el.id || counts[cls]);
      var txt = (el.textContent || '').trim();
      if (el._moRoll === undefined) {
        el._moRoll = txt;
        if (mem[key] != null && mem[key] !== txt) roll(el, mem[key], txt);
      } else if (el._moRoll !== txt) {
        roll(el, el._moRoll, txt);
        el._moRoll = txt;
      }
      mem[key] = txt;
    });
  }

  /* ---------- 5. barre dei voti che crescono ---------- */
  var GROW = [
    ['.poll-opt-fill', 'width', function (el) { var p = el.closest('[data-poll-opt]'); return p && p.getAttribute('data-poll-opt'); }],
    ['.day-bar-fill', 'height', function (el) { var c = el.closest('.day-bar-col'); return c && c.getAttribute('data-day-idx'); }]
  ];
  function growScan() {
    GROW.forEach(function (g) {
      document.querySelectorAll(g[0]).forEach(function (el) {
        var id = g[2](el); if (id == null) return;
        var key = 'grow:' + pageKey + ':' + g[0] + ':' + id;
        var target = el.style[g[1]];
        if (!target) return;
        if (!el._moGrow) {
          el._moGrow = 1;
          var from = mem[key] != null ? mem[key] : (target.indexOf('%') > -1 ? '0%' : '0px');
          if (!reduce && from !== target && el.offsetParent) {
            el.style.transition = 'none';
            el.style[g[1]] = from;
            reflow(el);
            el.style.transition = g[1] + ' .65s ' + SPRING;
            el.style[g[1]] = target;
            setTimeout(function () { el.style.transition = ''; }, 700);
          }
        }
        mem[key] = target;
      });
    });
  }

  /* ---------- 6. righe che cambiano posto (chi porta cosa, sondaggi) ---------- */
  var FLIP_SEL = '.item-swipe-wrap[data-item-id], .poll-opt[data-poll-opt]';
  function flipScan() {
    document.querySelectorAll(FLIP_SEL).forEach(function (el) {
      if (!el.offsetParent) return;
      var key = 'flip:' + pageKey + ':' + (el.getAttribute('data-item-id') || el.getAttribute('data-poll-opt'));
      var top = el.offsetTop;
      if (!el._moFlip) {
        el._moFlip = 1;
        var prev = mem[key];
        if (!reduce && prev != null && Math.abs(prev - top) > 4) {
          el.style.transition = 'none';
          el.style.transform = 'translateY(' + (prev - top) + 'px)';
          reflow(el);
          el.style.transition = 'transform .55s ' + SPRING;
          el.style.transform = '';
          setTimeout(function () { el.style.transition = ''; }, 600);
        }
      }
      mem[key] = top;
    });
  }

  /* ---------- 7. facce nuove fra i partecipanti ---------- */
  function faceSig(f) { var img = f.querySelector('img'); return img ? img.getAttribute('src') : (f.textContent || '') + '|' + (f.style.background || ''); }
  function faceScan() {
    document.querySelectorAll('.people-row .facepile').forEach(function (fp, i) {
      if (fp._moFace) return;
      fp._moFace = 1;
      var key = 'face:' + pageKey + ':' + i;
      var faces = [].slice.call(fp.querySelectorAll('.face:not(.face-more)'));
      var sigs = faces.map(faceSig), prev = mem[key];
      if (prev && !reduce) {
        var k = 0;
        faces.forEach(function (f, j) {
          if (prev.indexOf(sigs[j]) === -1) { f.style.animationDelay = (k++ * 70) + 'ms'; f.classList.add('mo-pop'); }
        });
      }
      mem[key] = sigs;
    });
  }

  /* ---------- 8. data confermata che compare ---------- */
  function appearScan() {
    var el = document.querySelector('.confirmed-date-value');
    var key = 'appear:' + pageKey;
    if (!el) {
      // ricordiamo "non confermato" solo quando l'evento è davvero a schermo
      if (document.querySelector('.rsvp-seg, .day-bars-row')) mem[key] = 'absent';
      return;
    }
    if (el._moAppear) return;
    el._moAppear = 1;
    if (mem[key] === 'absent' && !reduce) {
      var box = el.parentElement || el;
      box.classList.add('mo-appear');
    }
    mem[key] = 'present';
  }

  /* ---------- 9. campanella ---------- */
  function bell(el, count) {
    if (!el) return;
    var prev = 0;
    try { prev = parseInt(sessionStorage.getItem('seeva:moBell') || '0', 10) || 0; sessionStorage.setItem('seeva:moBell', String(count)); } catch (e) { /* ignora */ }
    if (reduce || !(count > prev)) return;
    el.classList.remove('mo-ring'); reflow(el); el.classList.add('mo-ring');
    setTimeout(function () { el.classList.remove('mo-ring'); }, 1000);
  }

  /* ---------- osservatore ---------- */
  var scheduled = false;
  function scan() {
    scheduled = false;
    try { segScan(); rollScan(); growScan(); flipScan(); faceScan(); appearScan(); } catch (e) { /* un'animazione non deve mai rompere la pagina */ }
  }
  function schedule() { if (!scheduled) { scheduled = true; requestAnimationFrame(scan); } }
  function ownNode(n) {
    var el = n.nodeType === 1 ? n : n.parentElement;
    return !!(el && el.closest && el.closest('.mo-pill, .mo-tabpill, [data-mo-rolling]'));
  }
  function start() {
    if (!document.body || !window.MutationObserver) return;
    var mo = new MutationObserver(function (list) {
      var any = false;
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (ownNode(m.target)) continue;
        any = true;
        var t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        var btn = t && t.closest && t.closest('button, .primary-btn');
        if (btn) checkButton(btn);
      }
      if (any) schedule();
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    schedule();
    requestAnimationFrame(function () { var nav = document.querySelector('.navbar.seeva-tabbar'); if (nav) tab(nav); });
    window.addEventListener('resize', function () {
      document.querySelectorAll('.rsvp-seg').forEach(function (seg) { if (seg._moPill) segShow(seg, seg.querySelector('.rsvp-seg-btn.is-active'), false); });
      var nav = document.querySelector('.navbar.seeva-tabbar'); if (nav) { nav._moTab = null; tab(nav); }
    });
  }

  window.SeevaMotion = { success: success, tab: tab, bell: bell, busy: busy, unbusy: unbusy, scan: schedule, burst: burst };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

/* ==========================================================================
   Guida al primo accesso (Fil, 2026-11-02)
   Solo nell'app scaricata (Android/iPhone, html.seeva-native) e solo la
   prima volta che si apre su quel telefono. Tre schermate: proponi le date,
   gli amici votano, seeva conferma. "Salta" in alto per chi ha fretta.
   Per rivederla: localStorage.removeItem('seeva:onboardingDone').
   ========================================================================== */
(function () {
  var KEY = 'seeva:onboardingDone';
  var KEY2 = 'seeva:onboardingVisto';
  function done() { try { localStorage.setItem(KEY, '1'); localStorage.setItem(KEY2, '1'); } catch (e) { /* ignora */ } }
  /* Audit 26/11/2026 (A2): le slide solo sulla Home o su Profilo, mai su una
     pagina d'invito (amico/evento/lista-invito/crea...) e mai se c'e' un invito
     in corso (guest lock) o un link con token/id: chi arriva da un invito deve
     restare sull'invito, non finire su Accedi/Registrati. */
  function isEntryPage() {
    var p = (location.pathname || '').toLowerCase();
    var page = p.slice(p.lastIndexOf('/') + 1);
    if (page !== '' && page !== 'index.html' && page !== 'index' && page !== 'profilo.html' && page !== 'profilo') return false;
    if (/[?&](token|share|t|id|invito|list|lista|resetToken)=/i.test(location.search || '')) return false;
    return true;
  }
  function hasGuestInvite() {
    try { return !!localStorage.getItem('seeva:guestLock'); } catch (e) { return false; }
  }
  function shouldShow() {
    if (!document.documentElement.classList.contains('seeva-native')) return false;
    try {
      if (localStorage.getItem(KEY) || localStorage.getItem(KEY2)) return false;
      // Già loggato (aggiornamento dell'app): niente presentazione.
      if (window.SeevaData && SeevaData.hasAccount && SeevaData.hasAccount()) { done(); return false; }
      if (!isEntryPage() || hasGuestInvite()) return false; // flag NON scritto: la vedra' alla prossima apertura normale
      return true;
    } catch (e) { return false; }
  }
  /* Primo minuto (2026-12-28, ramo "primo-minuto"): UNA sola schermata (prima erano 3).
     Dice a cosa serve in una frase; poi Accedi/Registrati e, a registrazione fatta,
     la Home porta dritti a creare il primo evento. */
  var SLIDES = [
    { title: 'Smetti di rincorrere le risposte', text: 'Crei l\'evento, mandi il link nel gruppo e gli amici rispondono con un tocco. Niente chat infinite.',
      art: '<div class="onb-ok"><span class="onb-ok-check">' + (window.SeevaPixel ? SeevaPixel.checkAnimSVG(34) : '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="#fff" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg>') + '</span>'
        + '<span class="onb-ok-txt"><b>Sabato sera</b><em>6 ci sono · 2 forse</em></span></div>'
        + '<div class="onb-chips"><span>' + SeevaIco('chat', 16) + '<i>Un link nel gruppo</i></span><span>' + SeevaIco('tap', 16) + '<i>Un tocco per rispondere</i></span><span>' + SeevaIco('bell', 16) + '<i>Promemoria</i></span></div>' }
  ];
  function needLogin() { return !(window.SeevaData && SeevaData.hasAccount && SeevaData.hasAccount()); }
  function open() {
    var i = 0;
    var el = document.createElement('div');
    el.className = 'onb';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', (window.SeevaI18n && SeevaI18n.lang === 'en') ? 'Welcome to seeva' : 'Benvenuto in seeva');
    el.innerHTML = '<button type="button" class="onb-skip">Salta</button>'
      + '<div class="onb-track">' + SLIDES.map(function (s) {
        return '<section class="onb-slide"><div class="onb-art">' + s.art + '</div><h2 class="onb-title">' + s.title + '</h2><p class="onb-text">' + s.text + '</p></section>';
      }).join('') + '</div>'
      + '<div class="onb-foot"><div class="onb-dots">' + SLIDES.map(function () { return '<span></span>'; }).join('') + '</div>'
      + '<button type="button" class="onb-next">Avanti</button></div>';
    document.body.appendChild(el);
    var track = el.querySelector('.onb-track'), slides = el.querySelectorAll('.onb-slide'), dots = el.querySelectorAll('.onb-dots span'), next = el.querySelector('.onb-next');
    function go(n) {
      i = Math.max(0, Math.min(SLIDES.length - 1, n));
      track.style.transform = 'translateX(' + (-100 * i) + '%)';
      slides.forEach(function (s, k) { s.classList.toggle('is-on', k === i); });
      dots.forEach(function (d, k) { d.classList.toggle('is-on', k === i); });
      next.textContent = i === SLIDES.length - 1 ? (needLogin() ? 'Accedi o registrati' : 'Inizia') : 'Avanti';
      next.classList.toggle('is-last', i === SLIDES.length - 1);
    }
    var closed = false;
    function close(fromBack) {
      if (closed) return;
      closed = true;
      done();
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onPop);
      // Finita la presentazione: chi non ha un account va ad Accedi/Registrati,
      // ma solo dalla Home e mai se nel frattempo e' arrivato un invito.
      var onProfile = /profilo(\.html)?$/i.test(location.pathname || '');
      if (needLogin() && !onProfile && isEntryPage() && !hasGuestInvite()) { location.href = 'profilo.html'; return; }
      if (!fromBack && history.state && history.state.seevaOnb) { try { history.back(); } catch (e) { /* ignora */ } }
      el.classList.add('is-out');
      setTimeout(function () { el.remove(); }, 380);
    }
    // Tasto Indietro di Android / Esc: chiude le slide invece di uscire dall'app.
    function onPop() { close(true); }
    function onKey(e) {
      if (e.key === 'Escape') { close(); return; }
      if (e.key === 'Tab') { // focus dentro la finestra
        var f = el.querySelectorAll('button');
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    try { history.pushState({ seevaOnb: 1 }, ''); } catch (e) { /* ignora */ }
    window.addEventListener('popstate', onPop);
    document.addEventListener('keydown', onKey);
    el.querySelector('.onb-skip').addEventListener('click', function () { close(); });
    next.addEventListener('click', function () { if (i === SLIDES.length - 1) close(); else go(i + 1); });
    var x0 = null;
    el.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    el.addEventListener('touchend', function (e) {
      if (x0 == null) return;
      var dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 50) go(i + (dx < 0 ? 1 : -1));
    }, { passive: true });
    if (SLIDES.length === 1) { var dts = el.querySelector('.onb-dots'); if (dts) dts.style.display = 'none'; next.style.flex = '1'; next.style.width = '100%'; }
    requestAnimationFrame(function () { el.classList.add('is-in'); go(0); try { next.focus(); } catch (e) { /* ignora */ } });
  }
  function start() { if (shouldShow()) open(); }
  window.SeevaOnboarding = { open: open };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();


/* ==========================================================================
   SeevaPress (2026-12-28, ramo "primo-minuto"): feedback al tocco uguale per tutta l'app.
   Al tocco l'elemento si abbassa (classe .is-press, proprieta' CSS "scale": non
   confligge con altri transform); al rilascio torna su con un piccolo rimbalzo
   (Web Animations); se il dito si trascina per scorrere (pointercancel) torna su
   dolcemente, senza rimbalzo. Spento con "riduci animazioni".
   ========================================================================== */
(function () {
  if (window.__seevaPress) return; window.__seevaPress = true;
  var SEL = 'button, a.card, [role="button"], .card, .chip, .pill, .cr-tpl, .cr-x, .cr-more, .settings-row, .menu-dropdown-item, .home-tile, .info-tile.is-clickable, .who-coming-tile, .primary-btn, .add-date-btn, .repeat-btn, .bell, .hm-row, .hm-act-btn, .hm-act-top, .hm-agenda-btn, .hm-more, .rsvp-seg-btn, .pp-row, .pp-item, .cm-react, .cm-attach';
  var NOT = '.back-btn, .share-fab, .report-problem-btn, .audio-play-btn, .item-take, .item-cost-btn, .item-add-btn, .sv-sheet-close, .nav-item, input, textarea, select, [disabled], [data-no-press]';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cur = null;
  function target(e) {
    var t = e.target && e.target.closest ? e.target.closest(SEL) : null;
    if (!t || t.matches(NOT) || t.closest('[data-no-press]')) return null;
    return t;
  }
  document.addEventListener('pointerdown', function (e) {
    if (reduce || (e.pointerType === 'mouse' && e.button !== 0)) return;
    var t = target(e); if (!t) return;
    cur = t;
    var r = t.getBoundingClientRect();
    // piu' l'elemento e' grande, meno si abbassa (un pulsante piccolo 0.95, una scheda larga 0.985)
    t.style.setProperty('--press-s', (r.width > 280 || r.height > 110) ? '0.985' : (r.width > 140 ? '0.97' : '0.95'));
    t.classList.add('is-press');
  }, { passive: true });
  function up(cancel) {
    var t = cur; if (!t) return; cur = null;
    var from = parseFloat(t.style.getPropertyValue('--press-s')) || 0.96;
    t.classList.remove('is-press');
    if (!t.animate) return;
    try {
      // tasti usati di continuo (risposte, azioni, invio): rimbalzo piccolo e veloce, non fanno aspettare
      var often = t.matches && t.matches('.rsvp-seg-btn, .hm-act-btn, .hm-act-top, .primary-btn, .cm-react, .org-action');
      t.animate(cancel
        ? [{ scale: from }, { scale: 1 }]
        : [{ scale: from }, { scale: 1 + (1 - from) * (often ? 0.1 : 0.28), offset: 0.55 }, { scale: 1 }],
      { duration: cancel ? 160 : (often ? 240 : 420), easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    } catch (err) { /* ignora */ }
  }
  document.addEventListener('pointerup', function () { up(false); }, { passive: true });
  document.addEventListener('pointercancel', function () { up(true); }, { passive: true });
  /* Uscita animata delle finestre al centro (.signup-overlay): chi le chiude chiama remove(),
     qui la ritardiamo di ~0.22s e facciamo scendere/sfumare la finestra. */
  var rmOrig = Element.prototype.remove;
  Element.prototype.remove = function () {
    var self = this;
    if (!reduce && this.classList && this.classList.contains('signup-overlay') && !this.__leaving && this.isConnected && this.animate) {
      this.__leaving = true;
      this.style.pointerEvents = 'none';
      var m = this.querySelector('.signup-modal');
      try {
        if (m) m.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(16px) scale(0.96)', opacity: 0 }], { duration: 210, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
        var an = this.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 230, easing: 'ease-out', fill: 'forwards' });
        an.onfinish = function () { rmOrig.call(self); };
        return;
      } catch (err) { /* ripiega sulla rimozione normale */ }
    }
    return rmOrig.apply(this, arguments);
  };
  window.SeevaPress = { selector: SEL };
})();

/* =========================================================
   Occhio "mostra / nascondi password" (1.0.1)
   Si applica da solo a OGNI campo password della pagina, anche a quelli
   creati dopo (es. il form di amico.html). Il campo resta lo stesso
   (stesso id, stesso autocomplete): cambia solo type password <-> text.
   ========================================================= */
(function () {
  var ICON_SHOW = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
  var ICON_HIDE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle><line x1="3" y1="3" x2="21" y2="21"></line></svg>';
  function tr(s) { try { return typeof window.t === 'function' ? window.t(s) : s; } catch (e) { return s; } }

  function decorate(input) {
    if (!input || input.__pwEye || !input.parentNode) return;
    input.__pwEye = true;
    var wrap = document.createElement('span');
    wrap.className = 'pw-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye';
    btn.setAttribute('data-no-i18n', '');
    function paint() {
      var shown = input.type === 'text';
      btn.innerHTML = shown ? ICON_HIDE : ICON_SHOW;
      btn.setAttribute('aria-label', tr(shown ? 'Nascondi password' : 'Mostra password'));
      btn.setAttribute('aria-pressed', shown ? 'true' : 'false');
    }
    // non togliere il focus dal campo (la tastiera resta aperta)
    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    btn.addEventListener('touchstart', function (e) { e.preventDefault(); btn.click(); }, { passive: false });
    btn.addEventListener('click', function () {
      var start = null, end = null;
      try { start = input.selectionStart; end = input.selectionEnd; } catch (e) { /* ok */ }
      input.type = input.type === 'password' ? 'text' : 'password';
      paint();
      try { input.focus(); if (start != null) input.setSelectionRange(start, end); } catch (e) { /* ok */ }
    });
    paint();
    wrap.appendChild(btn);
  }

  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    var list = root.querySelectorAll('input[type="password"]');
    for (var i = 0; i < list.length; i++) decorate(list[i]);
  }
  function start() {
    scan(document);
    if (window.MutationObserver) {
      new MutationObserver(function (recs) {
        for (var i = 0; i < recs.length; i++) {
          for (var j = 0; j < recs[i].addedNodes.length; j++) {
            var n = recs[i].addedNodes[j];
            if (n.nodeType === 1) { if (n.matches && n.matches('input[type="password"]')) decorate(n); else scan(n); }
          }
        }
      }).observe(document.documentElement, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

/* Avatar con foto che non si carica (2026-12-28): niente icona dell'immagine rotta, resta il cerchio con l'iniziale. */
(function () {
  document.addEventListener('error', function (e) {
    var im = e.target;
    if (!im || im.tagName !== 'IMG') return;
    var p = im.parentElement;
    if (!p || !/(^|[\s-])(av|avatar|circle)|avatar|-av\b|-circle/i.test(p.className || '')) return;
    var n = ((p.nextElementSibling && p.nextElementSibling.textContent) || p.getAttribute('title') || '').trim();
    im.remove();
    if (n && !p.textContent.trim()) p.textContent = n.charAt(0).toUpperCase();
  }, true);
})();
