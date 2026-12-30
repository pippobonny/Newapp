/* Chat dell'evento di seeva (ramo "chat", 2026-12-28, NON pubblicato).
   Schermata a tutto schermo stile WhatsApp/Telegram: bolle, risposte (anche
   trascinando), reazioni, vocali (tieni premuto, scorri a sinistra per
   annullare, in alto per bloccare), foto, "sta scrivendo...".
   Uso: SeevaChat.open({ event, guestName, isOrganizer, onClose }).
   I dati passano da SeevaData (RPC get_event_chat / post_event_comment ...);
   gli aggiornamenti arrivano con un controllo ogni ~3 secondi finche' la chat
   e' aperta e la pagina e' visibile. */
(function (global) {
  'use strict';

  var D = function () { return global.SeevaData; };
  function tr(it, en) { return (global.SeevaI18n && global.SeevaI18n.lang === 'en') ? en : it; }
  function esc(s) { return D().escapeHTML(String(s == null ? '' : s)); }
  function locale() { return (global.SeevaI18n && global.SeevaI18n.locale) ? global.SeevaI18n.locale() : 'it-IT'; }

  var NAME_COLORS = ['#2E6A4A', '#2B5E44', '#2F7D52', '#2D6CA2', '#A23B72', '#8A6D00', '#B3402F', '#4F5BA6'];
  var QUICK_EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
  var POLL_MS = 3000;
  var MAX_REC_MS = 5 * 60 * 1000;

  var S = null; // stato della chat aperta

  function hash(str) { var h = 0; for (var i = 0; i < str.length; i++) { h = (h * 31 + str.charCodeAt(i)) | 0; } return Math.abs(h); }
  function nameColor(n) { return NAME_COLORS[hash(String(n || '?').toLowerCase()) % NAME_COLORS.length]; }
  function fmtTime(ms) { try { return new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
  function dayLabel(ms) {
    var d = new Date(ms), now = new Date();
    if (dayKey(ms) === dayKey(now.getTime())) return tr('Oggi', 'Today');
    var y = new Date(now.getTime() - 86400000);
    if (dayKey(ms) === dayKey(y.getTime())) return tr('Ieri', 'Yesterday');
    try { return d.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }); } catch (e) { return ''; }
  }
  function fmtDur(sec) { sec = Math.max(0, Math.round(sec || 0)); return Math.floor(sec / 60) + ':' + (sec % 60 < 10 ? '0' : '') + (sec % 60); }
  function linkify(escaped) {
    return escaped.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, function (u) {
      return '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + '</a>';
    });
  }
  function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignora */ } }
  function toast(msg) {
    if (!S) return;
    var t = S.root.querySelector('.cm-toast');
    t.textContent = msg; t.classList.add('is-on');
    global.clearTimeout(S.toastTimer);
    S.toastTimer = global.setTimeout(function () { t.classList.remove('is-on'); }, 2200);
  }

  /* conferme dentro la chat (quelle di seeva si aprirebbero dietro la schermata) */
  function ask(msg) {
    return new Promise(function (resolve) {
      var d = document.createElement('div'); d.className = 'cm-dialog';
      d.innerHTML = '<div class="cm-dialog-bg"></div><div class="cm-dialog-box"><p>' + esc(msg) + '</p><div class="cm-dialog-row"><button type="button" data-v="0">' + esc(tr('Annulla', 'Cancel')) + '</button><button type="button" data-v="1" class="is-ok">' + esc(tr('Ok', 'OK')) + '</button></div></div>';
      S.root.appendChild(d); requestAnimationFrame(function () { d.classList.add('is-on'); });
      function done(v) { d.classList.remove('is-on'); global.setTimeout(function () { d.remove(); }, 180); resolve(v); }
      d.addEventListener('click', function (e) { var b = e.target.closest('[data-v]'); if (b) done(b.getAttribute('data-v') === '1'); else if (e.target.classList.contains('cm-dialog-bg')) done(false); });
    });
  }
  function info(msg) { toast(msg); }

  /* ---------- identita e filtri ---------- */
  function myWho() { return D().chatWho(S.guestName); }
  function isMine(m) {
    var acc = D().getAccount && D().getAccount();
    if (acc && acc.id && m.accountId) return m.accountId === acc.id;
    if (m.accountId) return false;
    return !!(S.guestName && m.name && m.name.trim().toLowerCase() === S.guestName.trim().toLowerCase());
  }
  function hiddenGuests() { try { return JSON.parse(localStorage.getItem('seeva:hiddenGuests:' + S.event.id) || '[]'); } catch (e) { return []; } }
  function normalize(c) {
    return {
      id: c.id, name: c.authorName || '?', accountId: c.accountId || null, text: c.message || '',
      at: new Date(c.createdAt).getTime(), replyToId: c.replyToId || null,
      imageUrl: c.imagePath ? D().chatMediaUrl('image', c.imagePath) : '',
      audioUrl: c.audioPath ? D().chatMediaUrl('audio', c.audioPath) : '', audioSeconds: c.audioSeconds || 0,
      reactions: c.reactions || [], fromResponse: !!c.isFromResponse
    };
  }
  function visibleServer() {
    var blocked = D().getBlockedIds ? D().getBlockedIds() : [];
    var hidden = hiddenGuests();
    return S.server.filter(function (m) {
      if (m.accountId) return blocked.indexOf(m.accountId) < 0;
      return hidden.indexOf(String(m.name).trim().toLowerCase()) < 0;
    });
  }
  function allMessages() {
    var srv = visibleServer();
    var have = {};
    srv.forEach(function (m) { have[m.id] = true; });
    var pend = S.pending.filter(function (p) { return !(p.serverId && have[p.serverId]); });
    return srv.concat(pend).sort(function (a, b) { return a.at - b.at; });
  }
  function canDelete(m) { return S.isOrganizer || isMine(m); }

  /* ---------- HTML dei messaggi ---------- */
  function waveBars(id, n) {
    var h = hash(String(id)), out = '';
    for (var i = 0; i < n; i++) {
      h = (h * 1103515245 + 12345) & 0x7fffffff;
      var base = 28 + (h % 72);
      var env = 0.55 + 0.45 * Math.sin((i / n) * Math.PI);
      out += '<i style="height:' + Math.round(Math.max(14, base * env)) + '%"></i>';
    }
    return out;
  }
  function reactionsHTML(m) {
    if (!m.reactions || !m.reactions.length) return '';
    var who = myWho(), agg = {}, order = [];
    m.reactions.forEach(function (r) {
      if (!agg[r.emoji]) { agg[r.emoji] = { n: 0, mine: false }; order.push(r.emoji); }
      agg[r.emoji].n++; if (r.who === who) agg[r.emoji].mine = true;
    });
    return '<div class="cm-reacts">' + order.map(function (e) {
      return '<button type="button" class="cm-react' + (agg[e].mine ? ' is-mine' : '') + '" data-react="' + esc(e) + '" data-id="' + esc(m.id) + '"><span>' + e + '</span>' + (agg[e].n > 1 ? '<b>' + agg[e].n + '</b>' : '') + '</button>';
    }).join('') + '</div>';
  }
  function replyQuoteHTML(m) {
    if (!m.replyToId) return '';
    var q = S.byId[m.replyToId];
    if (!q) return '<div class="cm-quote is-gone"><span>' + esc(tr('Messaggio eliminato', 'Message deleted')) + '</span></div>';
    var snippet = q.text ? q.text : (q.audioUrl ? tr('Vocale', 'Voice message') : tr('Foto', 'Photo'));
    return '<div class="cm-quote" data-goto="' + esc(q.id) + '" style="--qc:' + nameColor(q.name) + '"><b>' + esc(isMine(q) ? tr('Tu', 'You') : q.name) + '</b><span>' + esc(snippet.slice(0, 90)) + '</span></div>';
  }
  function tickHTML(m) {
    if (!isMine(m)) return '';
    if (m.failed) return '<span class="cm-tick is-failed">!</span>';
    if (m.pending && !m.serverId) return '<span class="cm-tick is-wait"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span>';
    return '<span class="cm-tick"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>';
  }
  function audioHTML(m) {
    return '<div class="cm-audio" data-aid="' + esc(m.id) + '">'
      + '<button type="button" class="cm-play" data-play="' + esc(m.id) + '" aria-label="' + esc(tr('Riproduci', 'Play')) + '">'
      + '<svg class="i-play" viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>'
      + '<svg class="i-pause" viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><rect x="6" y="5" width="4.2" height="14" rx="1.4"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.4"/></svg>'
      + '</button>'
      + '<div class="cm-wave" data-seek="' + esc(m.id) + '"><div class="cm-bars">' + waveBars(m.id, 32) + '</div><div class="cm-bars cm-fill">' + waveBars(m.id, 32) + '</div></div>'
      + '<div class="cm-adur"><span class="cm-atime">' + fmtDur(m.audioSeconds) + '</span><button type="button" class="cm-speed" data-speed="1">1×</button></div>'
      + '</div>';
  }
  function messageHTML(m, first, last) {
    var mine = isMine(m);
    var cls = 'cm-row ' + (mine ? 'mine' : 'their') + (first ? ' is-first' : '') + (last ? ' is-last' : '') + (m.pending ? ' is-pending' : '') + (m.failed ? ' is-failed' : '') + (S.fresh[m.id] ? ' is-new' : '');
    var avatar = '';
    if (!mine) {
      avatar = last
        ? '<div class="cm-avatar" style="background:' + nameColor(m.name) + '">' + esc((m.name || '?').trim().charAt(0).toUpperCase()) + '</div>'
        : '<div class="cm-avatar-sp"></div>';
    }
    var hasMedia = !!(m.imageUrl);
    var body = ''
      + (!mine && first ? '<div class="cm-name" style="color:' + nameColor(m.name) + '">' + esc(m.name) + '</div>' : '')
      + replyQuoteHTML(m)
      + (m.imageUrl ? '<img class="cm-img" src="' + esc(m.imageUrl) + '" alt="" loading="lazy" data-full="' + esc(m.imageUrl) + '">' : '')
      + (m.audioUrl ? audioHTML(m) : '')
      + (m.text ? '<div class="cm-text" data-no-i18n>' + linkify(esc(m.text)) + '</div>' : '')
      + (m.fromResponse ? '<div class="cm-tag">' + esc(tr('Dalla risposta', 'From the reply')) + '</div>' : '')
      + '<span class="cm-meta">' + esc(fmtTime(m.at)) + tickHTML(m) + '</span>';
    return '<div class="' + cls + '" data-id="' + esc(m.id) + '">' + avatar
      + '<div class="cm-col"><div class="cm-bubble' + (hasMedia && !m.text ? ' is-media-only' : '') + (m.audioUrl && !m.text ? ' is-audio' : '') + '">' + body + '</div>' + reactionsHTML(m) + '</div>'
      + '<div class="cm-swipe-ico"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v3"/></svg></div>'
      + '</div>';
  }

  /* ---------- lista: aggiornamento senza ricreare tutto ---------- */
  function sameAuthor(a, b) { return a.accountId === b.accountId && a.name === b.name; }
  function buildItems() {
    var msgs = allMessages(), items = [];
    S.byId = {};
    msgs.forEach(function (m) { S.byId[m.id] = m; });
    if (!msgs.length) {
      items.push({ key: 'empty', html: '<div class="cm-empty"><div class="cm-empty-mascot" id="cmEmptyMascot"></div><div class="cm-empty-t">' + esc(tr('Rompi il ghiaccio!', 'Break the ice!')) + '</div><div class="cm-empty-s">' + esc(tr('Scrivi il primo messaggio per questo evento.', 'Write the first message for this event.')) + '</div></div>' });
    }
    msgs.forEach(function (m, i) {
      var prev = msgs[i - 1], next = msgs[i + 1];
      if (!prev || dayKey(prev.at) !== dayKey(m.at)) items.push({ key: 'd' + dayKey(m.at), html: '<div class="cm-day"><span>' + esc(dayLabel(m.at)) + '</span></div>' });
      var first = !prev || dayKey(prev.at) !== dayKey(m.at) || !sameAuthor(prev, m) || (m.at - prev.at) > 5 * 60000;
      var last = !next || dayKey(next.at) !== dayKey(m.at) || !sameAuthor(next, m) || (next.at - m.at) > 5 * 60000;
      items.push({ key: 'm' + m.id, html: messageHTML(m, first, last), id: m.id });
    });
    var typers = S.typing;
    if (typers.length) {
      var names = typers.slice(0, 2).map(function (t) { return t.name; }).join(', ');
      items.push({ key: 'typing', html: '<div class="cm-row their is-first is-last cm-typing"><div class="cm-avatar-sp"></div><div class="cm-col"><div class="cm-bubble"><span class="cm-dots"><i></i><i></i><i></i></span><span class="cm-typing-n">' + esc(names) + '</span></div></div></div>' });
    }
    return items;
  }
  function render() {
    var list = S.list;
    var items = buildItems();
    var cursor = list.firstChild, existing = {};
    Array.prototype.forEach.call(list.children, function (el) { existing[el.getAttribute('data-k')] = el; });
    items.forEach(function (it) {
      var el = existing[it.key];
      if (!el) {
        el = document.createElement('div'); el.setAttribute('data-k', it.key); el.innerHTML = it.html; el._h = it.html;
        list.insertBefore(el, cursor);
      } else {
        if (el._h !== it.html) { el.innerHTML = it.html; el._h = it.html; }
        if (el === cursor) cursor = cursor.nextSibling;
        else list.insertBefore(el, cursor);
        delete existing[it.key];
      }
    });
    Object.keys(existing).forEach(function (k) {
      var el = existing[k];
      if (el.parentNode !== list) return;
      if (k === 'empty' && el.animate) { // il procione esce piano piano invece di sparire di colpo (il testo non salta)
        el.style.pointerEvents = 'none'; el.style.overflow = 'hidden';
        var a = el.animate([{ opacity: 1, maxHeight: el.offsetHeight + 'px' }, { opacity: 0, maxHeight: '0px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 240, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' });
        a.onfinish = function () { if (el.parentNode === list) list.removeChild(el); };
      } else list.removeChild(el);
    });
    S.fresh = {};
    var em = S.root.querySelector('#cmEmptyMascot');
    if (em && !em.firstChild && global.SeevaMascot) { try { SeevaMascot.mount(em); } catch (e) { /* ignora */ } }
    updateAudioUI();
    updateHeader();
  }
  function updateHeader() {
    var sub = S.root.querySelector('.cm-sub');
    if (S.typing.length) {
      sub.textContent = S.typing.length === 1 ? tr(S.typing[0].name + ' sta scrivendo', S.typing[0].name + ' is typing') : tr('Stanno scrivendo', 'Several people are typing');
      sub.classList.add('is-typing');
    } else {
      var n = visibleServer().length;
      sub.textContent = n ? (n === 1 ? tr('1 messaggio', '1 message') : tr(n + ' messaggi', n + ' messages')) : tr('Chat dell\'evento', 'Event chat');
      sub.classList.remove('is-typing');
    }
  }

  /* ---------- scorrimento ---------- */
  function distFromBottom() { var l = S.scroller; return l.scrollHeight - l.scrollTop - l.clientHeight; }
  function scrollToBottom(smooth) {
    var l = S.scroller;
    if (smooth && !S.reduce) { try { l.scrollTo({ top: l.scrollHeight, behavior: 'smooth' }); return; } catch (e) { /* ignora */ } }
    l.scrollTop = l.scrollHeight;
  }
  function onScroll() {
    var far = distFromBottom() > 220;
    S.fab.classList.toggle('is-on', far);
    if (!far) { S.unseen = 0; S.fab.querySelector('.cm-fab-n').textContent = ''; S.fab.classList.remove('has-n'); }
  }

  /* ---------- aggiornamento dal server ---------- */
  function fingerprint(arr) { return arr.map(function (m) { return m.id + ':' + m.text.length + ':' + m.reactions.map(function (r) { return r.emoji + r.who; }).join(','); }).join('|'); }
  var fetching = false;
  async function refresh(force) {
    if (!S) return;
    if (fetching) { S.again = true; return; }
    fetching = true;
    try {
      var data = await D().getEventChat(S.event.id);
      if (!S) return;
      var me = myWho();
      var next = (data.comments || []).map(normalize);
      var typing = (data.typing || []).filter(function (t) { return t.who !== me; });
      var fpNext = fingerprint(next), changed = fpNext !== S.fp || JSON.stringify(typing) !== JSON.stringify(S.typing);
      if (changed || force) {
        var oldIds = {};
        S.server.forEach(function (m) { oldIds[m.id] = true; });
        var added = next.filter(function (m) { return !oldIds[m.id]; });
        var nearBottom = distFromBottom() < 140;
        var mine2 = {}; S.pending.forEach(function (p) { if (p.serverId) mine2[p.serverId] = true; });
        added.forEach(function (m) { if (S.loaded && !mine2[m.id]) S.fresh[m.id] = true; });
        S.server = next; S.typing = typing; S.fp = fpNext;
        S.pending = S.pending.filter(function (p) { return !(p.serverId && next.some(function (m) { return m.id === p.serverId; })); });
        render();
        var theirs = added.filter(function (m) { return !isMine(m); });
        if (!S.loaded || nearBottom || added.some(isMine)) scrollToBottom(S.loaded);
        else if (theirs.length) {
          S.unseen += theirs.length;
          var n = S.fab.querySelector('.cm-fab-n'); n.textContent = String(S.unseen); S.fab.classList.add('has-n');
        }
        markSeen();
        S.loaded = true;
      }
      S.errors = 0;
    } catch (err) {
      S.errors = (S.errors || 0) + 1;
      if (!S.loaded) { S.list.innerHTML = '<div class="cm-empty"><div class="cm-empty-t">' + esc(tr('Non riesco a caricare i messaggi', 'Could not load the messages')) + '</div><button type="button" class="cm-retry">' + esc(tr('Riprova', 'Try again')) + '</button></div>'; }
    } finally { fetching = false; if (S && S.again) { S.again = false; refresh(true); } }
  }
  function markSeen() {
    try { localStorage.setItem('seeva:commentsSeen:' + S.event.id, String(visibleServer().length)); } catch (e) { /* ignora */ }
  }
  function schedule() {
    if (!S) return; // chat gia' chiusa mentre l'aggiornamento era in corso
    global.clearTimeout(S.pollTimer);
    var wait = document.hidden ? 15000 : (S.errors ? 8000 : (Date.now() < S.fastUntil ? 1500 : POLL_MS));
    S.pollTimer = global.setTimeout(function () { if (!S) return; (document.hidden ? Promise.resolve() : refresh()).then(schedule); }, wait);
  }

  /* ---------- invio ---------- */
  function addPending(p) {
    p.pending = true; p.at = Date.now(); p.id = 'tmp-' + p.at + '-' + Math.random().toString(36).slice(2, 6);
    p.name = S.guestName || (D().getAccount() || {}).username || tr('Tu', 'You');
    p.accountId = (D().getAccount() || {}).id || null; p.reactions = []; p.fromResponse = false;
    S.fresh[p.id] = true;
    S.pending.push(p); render(); scrollToBottom(true);
    deliver(p);
  }
  async function deliver(p) {
    p.failed = false;
    try {
      var imagePath = p.imagePath || null, audioPath = p.audioPath || null;
      if (p.imageFile && !imagePath) { imagePath = p.imagePath = await D().uploadChatPhoto(p.imageFile); }
      if (p.audioBlob && !audioPath) { audioPath = p.audioPath = await D().uploadChatAudio(p.audioBlob); }
      var id = await D().sendChatMessage(S.event.id, S.guestName, { text: p.text, replyTo: p.replyToRealId || null, imagePath: imagePath, audioPath: audioPath, audioSeconds: p.audioSeconds });
      if (!S) return;
      p.serverId = id; S.fastUntil = Date.now() + 15000;
      try { D().clearEventsCache && D().clearEventsCache(); } catch (e) { /* ignora */ }
      await refresh(true);
    } catch (err) {
      if (!S) return;
      p.failed = true; render();
      toast(tr('Non inviato: tocca il messaggio per riprovare', 'Not sent: tap the message to retry'));
    }
  }
  function sendText() {
    var ta = S.ta; var text = ta.value.trim();
    if (!text) return;
    var reply = S.replyTo;
    ta.value = ''; autoGrow(); syncAction(); clearReply();
    addPending({ text: text.slice(0, 500), replyToId: reply ? reply.id : null, replyToRealId: reply && !String(reply.id).indexOf('tmp-') ? null : (reply ? reply.id : null) });
    S.lastTyping = 0;
  }
  function setReply(m) {
    S.replyTo = m;
    var bar = S.root.querySelector('.cm-replybar');
    var snippet = m.text ? m.text : (m.audioUrl ? tr('Vocale', 'Voice message') : tr('Foto', 'Photo'));
    bar.innerHTML = '<div class="cm-replybar-in" style="--qc:' + nameColor(m.name) + '"><b>' + esc(isMine(m) ? tr('Tu', 'You') : m.name) + '</b><span>' + esc(snippet.slice(0, 100)) + '</span></div><button type="button" class="cm-replybar-x" aria-label="' + esc(tr('Annulla risposta', 'Cancel reply')) + '">✕</button>';
    bar.classList.add('is-on'); S.ta.focus();
  }
  function clearReply() { S.replyTo = null; var bar = S.root.querySelector('.cm-replybar'); bar.classList.remove('is-on'); }

  /* ---------- composer ---------- */
  function autoGrow() { var ta = S.ta; ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 130) + 'px'; }
  function syncAction() { S.root.querySelector('.cm-composer').classList.toggle('has-text', !!S.ta.value.trim()); }
  function onTyping() {
    autoGrow(); syncAction();
    if (S.ta.value.trim() && Date.now() - (S.lastTyping || 0) > 3000) { S.lastTyping = Date.now(); D().setChatTyping(S.event.id, S.guestName); }
  }

  /* ---------- foto ---------- */
  function openPhotoPreview(file) {
    if (!file) return;
    var url = URL.createObjectURL(file);
    var ov = document.createElement('div'); ov.className = 'cm-photoprev';
    ov.innerHTML = '<div class="cm-photoprev-top"><button type="button" class="cm-x">✕</button></div><div class="cm-photoprev-img"><img src="' + url + '" alt=""></div>'
      + '<div class="cm-photoprev-bar"><textarea rows="1" maxlength="500" placeholder="' + esc(tr('Aggiungi una didascalia…', 'Add a caption…')) + '"></textarea><button type="button" class="cm-sendbtn" aria-label="' + esc(tr('Invia', 'Send')) + '">' + sendIcon() + '</button></div>';
    S.root.appendChild(ov);
    requestAnimationFrame(function () { ov.classList.add('is-on'); });
    function close() { ov.classList.remove('is-on'); global.setTimeout(function () { ov.remove(); }, 200); }
    ov.querySelector('.cm-x').addEventListener('click', function () { close(); URL.revokeObjectURL(url); });
    ov.querySelector('.cm-sendbtn').addEventListener('click', function () {
      var cap = ov.querySelector('textarea').value.trim();
      var reply = S.replyTo; clearReply();
      addPending({ text: cap, imageFile: file, imageUrl: url, replyToId: reply ? reply.id : null, replyToRealId: reply ? reply.id : null });
      close();
    });
  }
  function openViewer(src) {
    var v = document.createElement('div'); v.className = 'cm-viewer';
    v.innerHTML = '<img src="' + esc(src) + '" alt=""><button type="button" class="cm-x">✕</button>';
    S.root.appendChild(v);
    requestAnimationFrame(function () { v.classList.add('is-on'); });
    v.addEventListener('click', function () { v.classList.remove('is-on'); global.setTimeout(function () { v.remove(); }, 200); });
  }

  /* ---------- vocali: registrazione ---------- */
  var rec = null;
  function pickMime() {
    var c = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
    for (var i = 0; i < c.length; i++) { if (global.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(c[i])) return c[i]; }
    return '';
  }
  async function recStart(ev) {
    if (rec) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !global.MediaRecorder) { toast(tr('Questo telefono non può registrare vocali', 'This device cannot record voice messages')); return; }
    rec = { holding: true, locked: false, startX: ev.clientX, startY: ev.clientY, t0: 0, chunks: [], levels: [], cancelled: false, ready: false, pointerId: ev.pointerId };
    var r = rec, stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (err) { rec = null; toast(tr('Non riesco ad usare il microfono: controlla i permessi', 'Cannot use the microphone: check permissions')); return; }
    if (rec !== r) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
    if (!r.holding && !r.locked) { stream.getTracks().forEach(function (t) { t.stop(); }); rec = null; toast(tr('Tieni premuto il microfono per registrare', 'Hold the microphone to record')); return; }
    var mime = pickMime();
    try { r.mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); } catch (e) { r.mr = new MediaRecorder(stream); }
    r.stream = stream; r.mime = r.mr.mimeType || mime || 'audio/webm';
    r.mr.addEventListener('dataavailable', function (e) { if (e.data && e.data.size) r.chunks.push(e.data); });
    r.mr.addEventListener('stop', function () { recFinish(r); });
    r.mr.start(250); r.t0 = Date.now(); r.ready = true;
    try {
      var AC = global.AudioContext || global.webkitAudioContext; r.ac = new AC();
      var src = r.ac.createMediaStreamSource(stream); r.an = r.ac.createAnalyser(); r.an.fftSize = 256; src.connect(r.an);
    } catch (e) { r.an = null; }
    S.root.classList.add('is-recording'); vibrate(15);
    S.root.querySelector('.cm-reclock').classList.remove('is-locked');
    var bars = S.root.querySelector('.cm-recbars'); bars.innerHTML = ''; r.barEls = [];
    for (var i = 0; i < 28; i++) { var b = document.createElement('i'); bars.appendChild(b); r.barEls.push(b); }
    r.tick = global.setInterval(function () {
      var ms = Date.now() - r.t0;
      S.root.querySelector('.cm-rectime').textContent = fmtDur(ms / 1000);
      if (r.an) {
        var arr = new Uint8Array(r.an.frequencyBinCount); r.an.getByteTimeDomainData(arr);
        var peak = 0; for (var k = 0; k < arr.length; k++) { var v = Math.abs(arr[k] - 128); if (v > peak) peak = v; }
        r.levels.push(Math.min(1, peak / 70));
      } else { r.levels.push(0.3 + Math.random() * 0.4); }
      var last = r.levels.slice(-28);
      r.barEls.forEach(function (el, idx) { var lv = last[idx - (28 - last.length)]; el.style.height = Math.max(8, Math.round((lv || 0) * 100)) + '%'; });
      if (ms >= MAX_REC_MS) recRelease(true);
    }, 90);
    if (!r.holding && r.locked) { /* gia' bloccato */ }
  }
  function recMove(ev) {
    if (!rec || !rec.ready || rec.locked || !rec.holding) return;
    var dx = ev.clientX - rec.startX, dy = ev.clientY - rec.startY;
    var bar = S.root.querySelector('.cm-recwrap');
    bar.style.setProperty('--dx', Math.min(0, dx) + 'px');
    S.root.querySelector('.cm-reclock').style.setProperty('--ly', Math.max(-70, Math.min(0, dy)) + 'px');
    S.root.classList.toggle('will-cancel', dx < -70);
    if (dx < -110) { recStop(true); }
    else if (dy < -80) { rec.locked = true; rec.lockedAt = Date.now(); rec.holding = false; S.root.classList.add('is-locked'); S.root.querySelector('.cm-reclock').classList.add('is-locked'); vibrate(12); }
  }
  function recRelease() {
    if (!rec) return;
    if (rec.locked) return;
    rec.holding = false;
    if (!rec.ready) return; // il permesso e' ancora in attesa: recStart gestisce il caso
    var short = Date.now() - rec.t0 < 900;
    recStop(short, short);
  }
  function recStop(cancel, tooShort) {
    var r = rec; if (!r || !r.mr || r.stopping) return;
    r.stopping = true;
    r.cancelled = !!cancel; r.tooShort = !!tooShort;
    try { if (r.mr.state !== 'inactive') r.mr.stop(); else recFinish(r); } catch (e) { recFinish(r); }
  }
  function recFinish(r) {
    if (r.done) return; r.done = true;
    global.clearInterval(r.tick);
    try { r.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignora */ }
    try { if (r.ac) r.ac.close(); } catch (e) { /* ignora */ }
    var secs = Math.round((Date.now() - r.t0) / 1000);
    S.root.classList.remove('is-recording', 'is-locked', 'will-cancel');
    S.root.querySelector('.cm-recwrap').style.removeProperty('--dx');
    rec = null;
    if (r.tooShort) { toast(tr('Tieni premuto il microfono per registrare', 'Hold the microphone to record')); return; }
    if (r.cancelled) { vibrate(10); return; }
    var blob = new Blob(r.chunks, { type: r.mime });
    if (blob.size < 800) return;
    var reply = S.replyTo; clearReply();
    addPending({ text: '', audioBlob: blob, audioUrl: URL.createObjectURL(blob), audioSeconds: Math.max(1, secs), replyToId: reply ? reply.id : null, replyToRealId: reply ? reply.id : null });
  }

  /* ---------- vocali: riproduzione ---------- */
  var au = { el: null, id: null, speed: 1 };
  function audioStop() { if (au.el) { try { au.el.pause(); } catch (e) { /* ignora */ } } au.el = null; au.id = null; updateAudioUI(); }
  function audioToggle(id) {
    var m = S.byId[id]; if (!m || !m.audioUrl) return;
    if (au.id === id && au.el) { if (au.el.paused) au.el.play(); else au.el.pause(); return; }
    audioStop();
    var a = new Audio(m.audioUrl); a.preload = 'auto'; a.playbackRate = au.speed; au.el = a; au.id = id;
    ['timeupdate', 'play', 'pause', 'loadedmetadata'].forEach(function (e) { a.addEventListener(e, updateAudioUI); });
    a.addEventListener('ended', function () {
      var list = allMessages(), i = list.findIndex(function (x) { return x.id === id; }), nxt = null;
      for (var k = i + 1; k < list.length; k++) { if (list[k].audioUrl && !isMine(list[k])) { nxt = list[k]; break; } }
      audioStop();
      if (nxt && !isMine(m)) audioToggle(nxt.id);
    });
    a.addEventListener('error', function () { audioStop(); toast(tr('Non riesco a riprodurre questo vocale', 'Cannot play this voice message')); });
    a.play().catch(function () { audioStop(); toast(tr('Non riesco a riprodurre questo vocale', 'Cannot play this voice message')); });
  }
  function updateAudioUI() {
    if (!S) return;
    Array.prototype.forEach.call(S.root.querySelectorAll('.cm-audio'), function (el) {
      var id = el.getAttribute('data-aid'), m = S.byId[id], on = au.id === id && au.el;
      var dur = on && isFinite(au.el.duration) && au.el.duration > 0 ? au.el.duration : (m ? m.audioSeconds : 0);
      var p = on && dur ? au.el.currentTime / dur : 0;
      el.style.setProperty('--p', String(Math.min(1, p)));
      el.classList.toggle('is-playing', !!(on && !au.el.paused));
      el.querySelector('.cm-atime').textContent = on && au.el.currentTime > 0 ? fmtDur(au.el.currentTime) : fmtDur(dur);
      el.querySelector('.cm-speed').textContent = (on ? au.speed : 1) + '×';
      el.querySelector('.cm-speed').classList.toggle('is-on', !!on);
    });
  }

  /* ---------- menu messaggio ---------- */
  function openMenu(m) {
    closeMenu();
    vibrate(10);
    var mine = isMine(m);
    var acts = [];
    if (!m.pending || m.failed) { /* le azioni sui messaggi ancora non inviati sono ridotte */ }
    if (!m.pending) acts.push(['reply', tr('Rispondi', 'Reply'), '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v3"/>']);
    if (m.text) acts.push(['copy', tr('Copia', 'Copy'), '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>']);
    if (m.pending && m.failed) acts.push(['retry', tr('Riprova a inviare', 'Try sending again'), '<path d="M4 4v6h6"/><path d="M20 20v-6h-6"/><path d="M5 14a8 8 0 0 0 14 3M19 10A8 8 0 0 0 5 7"/>']);
    if (m.pending) acts.push(['discard', tr('Elimina', 'Delete'), '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', true]);
    else if (canDelete(m)) acts.push(['delete', tr('Cancella', 'Delete'), '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', true]);
    if (!mine && !m.pending) acts.push(['report', tr('Segnala', 'Report'), '<path d="M5 21V4h11l-1.5 4L16 12H5"/>', true]);
    if (!mine && m.accountId && D().hasAccount()) acts.push(['block', tr('Blocca ' + m.name, 'Block ' + m.name), '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>', true]);
    if (!mine && !m.accountId && !m.fromResponse && !m.pending) acts.push(['hide', tr('Nascondi su questo telefono', 'Hide on this phone'), '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><path d="M4 4l16 16"/>']);
    var sheet = document.createElement('div'); sheet.className = 'cm-sheet';
    sheet.innerHTML = '<div class="cm-sheet-bg"></div><div class="cm-sheet-box">'
      + (m.pending ? '' : '<div class="cm-emojis">' + QUICK_EMOJI.map(function (e, i) { return '<button type="button" data-emo="' + e + '" style="--i:' + i + '">' + e + '</button>'; }).join('') + '</div>')
      + '<div class="cm-acts">' + acts.map(function (a) {
        return '<button type="button" class="cm-act' + (a[3] ? ' is-danger' : '') + '" data-act="' + a[0] + '"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + a[2] + '</svg><span>' + esc(a[1]) + '</span></button>';
      }).join('') + '</div></div>';
    S.root.appendChild(sheet); S.sheet = sheet;
    requestAnimationFrame(function () { sheet.classList.add('is-on'); });
    sheet.querySelector('.cm-sheet-bg').addEventListener('click', closeMenu);
    sheet.addEventListener('click', function (e) {
      var emo = e.target.closest('[data-emo]');
      if (emo) { closeMenu(); toggleReaction(m, emo.getAttribute('data-emo')); return; }
      var act = e.target.closest('[data-act]'); if (!act) return;
      closeMenu(); runAction(act.getAttribute('data-act'), m);
    });
  }
  function closeMenu() { var s = S && S.sheet; if (!s) return; S.sheet = null; s.classList.remove('is-on'); global.setTimeout(function () { s.remove(); }, 200); }
  async function runAction(a, m) {
    var UI = { ask: ask, alert: info };
    if (a === 'reply') setReply(m);
    else if (a === 'copy') { try { await navigator.clipboard.writeText(m.text); toast(tr('Copiato', 'Copied')); } catch (e) { /* ignora */ } }
    else if (a === 'retry') deliver(m);
    else if (a === 'discard') { S.pending = S.pending.filter(function (x) { return x !== m; }); render(); }
    else if (a === 'delete') {
      if (UI && !await UI.ask(tr('Cancellare questo messaggio?', 'Delete this message?'))) return;
      try { await D().deleteChatMessage(m.id, S.guestName); S.server = S.server.filter(function (x) { return x.id !== m.id; }); S.fp = ''; render(); refresh(true); }
      catch (err) { if (UI) UI.alert(tr('Non sono riuscito a cancellare il messaggio (', 'Could not delete the message (') + D().friendlyErrorMessage(err) + ').'); }
    } else if (a === 'report') {
      if (UI && !await UI.ask(tr('Segnalare questo messaggio? Lo leggeremo e, se è offensivo, lo rimuoveremo.', 'Report this message? We will read it and remove it if it is offensive.'))) return;
      D().reportComment(S.event.id, { id: m.id, authorName: m.name, accountId: m.accountId, message: m.text || (m.audioUrl ? '[vocale]' : '[foto]') }).then(function () { if (UI) UI.alert(tr('Grazie, segnalazione inviata.', 'Thank you, report sent.')); }, function (err) { if (UI) UI.alert(tr('Non sono riuscito a inviare la segnalazione (', 'Could not send the report (') + D().friendlyErrorMessage(err) + ').'); });
    } else if (a === 'block') {
      if (UI && !await UI.ask(tr('Bloccare ' + m.name + '? Non vedrai più i suoi messaggi. Puoi sbloccarlo dal Profilo.', 'Block ' + m.name + '? You will no longer see their messages. You can unblock them from your Profile.'))) return;
      try { await D().blockUser(m.accountId); render(); } catch (err) { if (UI) UI.alert(tr('Non sono riuscito a bloccare l\'utente (', 'Could not block the user (') + D().friendlyErrorMessage(err) + ').'); }
    } else if (a === 'hide') {
      if (UI && !await UI.ask(tr('Nascondere i messaggi di questo ospite su questo telefono? Se è offensivo, usa anche "Segnala".', 'Hide this guest\'s messages on this phone? If it is offensive, also use "Report".'))) return;
      var h = hiddenGuests(), k = String(m.name).trim().toLowerCase(); if (h.indexOf(k) < 0) h.push(k);
      try { localStorage.setItem('seeva:hiddenGuests:' + S.event.id, JSON.stringify(h)); } catch (e) { /* ignora */ }
      render();
    }
  }
  async function toggleReaction(m, emoji) {
    if (m.pending) return;
    var who = myWho(); if (!who) { toast(tr('Imposta prima un nome dal profilo', 'Set a name in your profile first')); return; }
    var i = m.reactions.findIndex(function (r) { return r.emoji === emoji && r.who === who; });
    if (i >= 0) m.reactions.splice(i, 1); else m.reactions.push({ emoji: emoji, who: who });
    S.fp = ''; render();
    var chip = S.root.querySelector('.cm-row[data-id="' + m.id + '"] .cm-react[data-react="' + emoji + '"]');
    if (chip) chip.classList.add('pop');
    try { await D().reactChatMessage(m.id, S.guestName, emoji); } catch (err) { toast(tr('Reazione non inviata', 'Reaction not sent')); refresh(true); }
  }

  /* ---------- gesti sulla lista: tocco lungo, doppio tocco, trascina per rispondere ---------- */
  function wireList() {
    var list = S.list, g = null, lastTap = { id: null, t: 0 };
    list.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.cm-play,.cm-wave,.cm-speed,.cm-react,a,.cm-quote,.cm-img')) { g = null; return; }
      var row = e.target.closest('.cm-row[data-id]'); if (!row || row.classList.contains('cm-typing')) return;
      g = { row: row, id: row.getAttribute('data-id'), x: e.clientX, y: e.clientY, dx: 0, swiping: false, long: false, done: false };
      g.timer = global.setTimeout(function () { if (g && !g.swiping) { g.long = true; var m = S.byId[g.id]; if (m) openMenu(m); } }, 420);
    });
    list.addEventListener('pointermove', function (e) {
      if (!g || g.done) return;
      var dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.swiping && (Math.abs(dy) > 10 || Math.abs(dx) > 10)) { global.clearTimeout(g.timer); }
      if (!g.swiping && dx > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) { g.swiping = true; try { list.setPointerCapture(e.pointerId); } catch (er) { /* ignora */ } }
      if (g.swiping) {
        g.dx = Math.max(0, Math.min(dx, 90));
        var col = g.row.querySelector('.cm-col'); col.style.transition = 'none'; col.style.transform = 'translateX(' + g.dx * 0.9 + 'px)';
        var ico = g.row.querySelector('.cm-swipe-ico'); ico.style.opacity = String(Math.min(1, g.dx / 50)); ico.style.transform = 'scale(' + (0.6 + Math.min(0.5, g.dx / 120)) + ')';
        if (g.dx >= 56 && !g.armed) { g.armed = true; vibrate(8); ico.classList.add('is-armed'); }
        if (g.dx < 56 && g.armed) { g.armed = false; ico.classList.remove('is-armed'); }
      }
    });
    function end(e, cancelled) {
      if (!g) return; var cur = g; g = null; global.clearTimeout(cur.timer);
      var col = cur.row.querySelector('.cm-col'), ico = cur.row.querySelector('.cm-swipe-ico');
      if (cur.swiping) {
        col.style.transition = ''; col.style.transform = ''; ico.style.opacity = ''; ico.style.transform = ''; ico.classList.remove('is-armed');
        if (!cancelled && cur.armed) { var m = S.byId[cur.id]; if (m && !m.pending) setReply(m); }
        return;
      }
      if (cancelled || cur.long) return;
      var m2 = S.byId[cur.id]; if (!m2) return;
      if (m2.failed) { deliver(m2); return; }
      var now = Date.now();
      if (lastTap.id === cur.id && now - lastTap.t < 320) { lastTap = { id: null, t: 0 }; if (!m2.pending) { var hasHeart = m2.reactions.some(function (r) { return r.emoji === '❤️' && r.who === myWho(); }); if (!hasHeart) toggleReaction(m2, '❤️'); heartBurst(cur.id); } }
      else lastTap = { id: cur.id, t: now };
    }
    list.addEventListener('pointerup', function (e) { end(e, false); });
    list.addEventListener('pointercancel', function (e) { end(e, true); });
    list.addEventListener('contextmenu', function (e) { var row = e.target.closest('.cm-row[data-id]'); if (row) { e.preventDefault(); var m = S.byId[row.getAttribute('data-id')]; if (m) openMenu(m); } });
    list.addEventListener('click', function (e) {
      var play = e.target.closest('[data-play]'); if (play) { audioToggle(play.getAttribute('data-play')); return; }
      var seek = e.target.closest('[data-seek]');
      if (seek) {
        var id = seek.getAttribute('data-seek');
        if (au.id !== id) audioToggle(id);
        var rect = seek.getBoundingClientRect(), frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        var a = au.el, sm = S.byId[id]; if (a) { /* i vocali registrati col browser (webm) dichiarano durata infinita: si usa la durata salvata (2026-12-28, 'non posso riascoltarlo dall'inizio') */ var go = function () { var d = isFinite(a.duration) && a.duration > 0 ? a.duration : (sm && sm.audioSeconds) || 0; if (d) { try { a.currentTime = Math.min(frac * d, Math.max(0, d - 0.05)); } catch (er) { /* ignora */ } } }; if (a.readyState >= 1) go(); else a.addEventListener('loadedmetadata', go, { once: true }); }
        return;
      }
      var sp = e.target.closest('.cm-speed');
      if (sp) { au.speed = au.speed === 1 ? 1.5 : (au.speed === 1.5 ? 2 : 1); if (au.el) au.el.playbackRate = au.speed; updateAudioUI(); return; }
      var re = e.target.closest('[data-react]');
      if (re) { var mm = S.byId[re.getAttribute('data-id')]; if (mm) toggleReaction(mm, re.getAttribute('data-react')); return; }
      var gt = e.target.closest('[data-goto]');
      if (gt) { var tgt = list.querySelector('.cm-row[data-id="' + gt.getAttribute('data-goto') + '"]'); if (tgt) { tgt.scrollIntoView({ block: 'center', behavior: S.reduce ? 'auto' : 'smooth' }); tgt.classList.remove('flash'); void tgt.offsetWidth; tgt.classList.add('flash'); } return; }
      var img = e.target.closest('.cm-img'); if (img) { openViewer(img.getAttribute('data-full')); return; }
      if (e.target.closest('.cm-retry')) { refresh(true); }
    });
  }
  function heartBurst(id) {
    var row = S.list.querySelector('.cm-row[data-id="' + id + '"]'); var b = row && row.querySelector('.cm-bubble'); if (!b) return;
    var h = document.createElement('span'); h.className = 'cm-heart'; h.textContent = '❤️'; b.appendChild(h);
    global.setTimeout(function () { h.remove(); }, 800);
  }

  /* ---------- struttura ---------- */
  function sendIcon() { return '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M3.4 20.4l17.45-7.48a1 1 0 0 0 0-1.84L3.4 3.6a.993.993 0 0 0-1.39.91L2 9.12c0 .5.37.93.87.99L17 12 2.87 13.88c-.5.07-.87.5-.87 1l.01 4.61c0 .71.73 1.2 1.39.91z"/></svg>'; }
  function micIcon() { return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>'; }
  function build() {
    var root = document.createElement('div');
    root.className = 'cm-screen'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', tr('Chat dell\'evento', 'Event chat'));
    var ev = S.event, initial = esc((ev.name || '?').trim().charAt(0).toUpperCase());
    root.innerHTML = ''
      + '<div class="cm-head">'
      + '<button type="button" class="cm-back" aria-label="' + esc(tr('Indietro', 'Back')) + '"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg></button>'
      + '<div class="cm-head-av">' + initial + '</div>'
      + '<div class="cm-head-t"><div class="cm-title" data-no-i18n>' + esc(ev.name) + '</div><div class="cm-sub"></div></div>'
      + '</div>'
      + '<div class="cm-scroller"><div class="cm-list"></div></div>'
      + '<button type="button" class="cm-fab" aria-label="' + esc(tr('Vai in fondo', 'Jump to latest')) + '"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg><span class="cm-fab-n"></span></button>'
      + '<div class="cm-toast"></div>'
      + (S.guestName || D().hasAccount()
        ? '<div class="cm-composer">'
          + '<div class="cm-replybar"></div>'
          + '<div class="cm-inputrow">'
          + '<button type="button" class="cm-attach" aria-label="' + esc(tr('Allega', 'Attach')) + '"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 9"/></svg></button>'
          + '<div class="cm-field"><textarea rows="1" maxlength="500" placeholder="' + esc(tr('Messaggio', 'Message')) + '" enterkeyhint="send"></textarea></div>'
          + '<button type="button" class="cm-action" aria-label="' + esc(tr('Invia / registra', 'Send / record')) + '"><span class="cm-ic-mic">' + micIcon() + '</span><span class="cm-ic-send">' + sendIcon() + '</span></button>'
          + '</div>'
          + '<div class="cm-recwrap"><div class="cm-recdot"></div><span class="cm-rectime">0:00</span><div class="cm-recbars"></div><div class="cm-rechint"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>' + esc(tr('Scorri per annullare', 'Slide to cancel')) + '</div><button type="button" class="cm-reccancel">' + esc(tr('Annulla', 'Cancel')) + '</button></div>'
          + '<div class="cm-reclock"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg><svg class="cm-lockarrow" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg></div>'
          + '<input type="file" accept="image/*" class="cm-file-gal" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;"><input type="file" accept="image/*" capture="environment" class="cm-file-cam" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;">'
          + '<div class="cm-attach-menu"><button type="button" data-att="cam"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>' + esc(tr('Fotocamera', 'Camera')) + '</button><button type="button" data-att="gal"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 9"/></svg>' + esc(tr('Galleria', 'Gallery')) + '</button></div>'
          + '</div>'
        : '<div class="cm-composer cm-noname">' + esc(tr('Imposta prima un nome dal tuo profilo per poter scrivere.', 'Set a name in your profile first to be able to write.')) + '</div>');
    return root;
  }
  function wireComposer() {
    var root = S.root, ta = root.querySelector('textarea');
    if (!ta) return;
    S.ta = ta;
    ta.addEventListener('input', onTyping);
    ta.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in global)) { e.preventDefault(); sendText(); }
    });
    ta.addEventListener('focus', function () { global.setTimeout(function () { scrollToBottom(false); }, 250); });
    var act = root.querySelector('.cm-action');
    act.addEventListener('pointerdown', function (e) {
      if (S.ta.value.trim()) { e.preventDefault(); sendText(); S.ta.focus(); return; }
      e.preventDefault(); try { act.setPointerCapture(e.pointerId); } catch (er) { /* ignora */ }
      recStart(e);
    });
    act.addEventListener('pointermove', recMove);
    act.addEventListener('pointerup', function () { if (!S.ta.value.trim()) recRelease(); });
    act.addEventListener('pointercancel', function () { if (rec && !rec.locked) recStop(true); });
    act.addEventListener('click', function () {
      if (rec && rec.locked && rec.ready && Date.now() - rec.lockedAt > 500) recStop(false);
    });
    root.querySelector('.cm-reccancel').addEventListener('click', function () { if (rec) recStop(true); });
    root.querySelector('.cm-replybar').addEventListener('click', function (e) { if (e.target.closest('.cm-replybar-x')) clearReply(); });
    var menu = root.querySelector('.cm-attach-menu'), gal = root.querySelector('.cm-file-gal'), cam = root.querySelector('.cm-file-cam');
    root.querySelector('.cm-attach').addEventListener('click', function (e) { e.stopPropagation(); menu.classList.toggle('is-on'); });
    root.addEventListener('click', function (e) { if (!e.target.closest('.cm-attach-menu') && !e.target.closest('.cm-attach')) menu.classList.remove('is-on'); });
    menu.addEventListener('click', function (e) { var b = e.target.closest('[data-att]'); if (!b) return; (b.getAttribute('data-att') === 'cam' ? cam : gal).click(); menu.classList.remove('is-on'); });
    [gal, cam].forEach(function (inp) { inp.addEventListener('change', function () { var f = inp.files && inp.files[0]; inp.value = ''; if (f) openPhotoPreview(f); }); });
  }

  /* ---------- tastiera: la schermata segue l'area visibile ---------- */
  function fitViewport() {
    if (!S) return;
    var vv = global.visualViewport;
    if (document.documentElement.classList.contains('kb-native')) { S.root.style.removeProperty('--cm-h'); S.root.style.removeProperty('--cm-top'); if (S.stick) scrollToBottom(false); return; }
    if (vv) { S.root.style.setProperty('--cm-h', Math.round(vv.height) + 'px'); S.root.style.setProperty('--cm-top', Math.round(vv.offsetTop) + 'px'); }
    if (S.stick) scrollToBottom(false);
  }

  /* ---------- apri / chiudi ---------- */
  function open(opts) {
    if (S) return;
    S = {
      event: opts.event, guestName: opts.guestName || '', isOrganizer: !!opts.isOrganizer, onClose: opts.onClose || null,
      server: [], pending: [], typing: [], byId: {}, fresh: {}, fp: null, loaded: false, unseen: 0, replyTo: null,
      lastTyping: 0, fastUntil: 0, errors: 0, sheet: null,
      reduce: !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches)
    };
    S.root = build();
    document.body.appendChild(S.root);
    document.documentElement.classList.add('cm-lock');
    S.scroller = S.root.querySelector('.cm-scroller'); S.list = S.root.querySelector('.cm-list'); S.fab = S.root.querySelector('.cm-fab');
    S.scroller.addEventListener('scroll', onScroll, { passive: true });
    S.fab.addEventListener('click', function () { scrollToBottom(true); });
    S.root.querySelector('.cm-back').addEventListener('click', function () { try { history.back(); } catch (e) { close(); } });
    S.vvHandler = fitViewport;
    if (global.visualViewport) { global.visualViewport.addEventListener('resize', S.vvHandler); global.visualViewport.addEventListener('scroll', S.vvHandler); }
    S.visHandler = function () { if (!document.hidden && S) { refresh(); } };
    document.addEventListener('visibilitychange', S.visHandler);
    S.popHandler = function () { close(true); };
    try { history.pushState({ seevaChat: 1 }, ''); global.addEventListener('popstate', S.popHandler); } catch (e) { /* ignora */ }
    wireList(); wireComposer(); fitViewport();
    requestAnimationFrame(function () { S.root.classList.add('is-on'); });
    S.list.innerHTML = '<div class="cm-loading"><i></i><i></i><i></i></div>';
    refresh(true).then(function () { if (!S) return; scrollToBottom(false); schedule(); });
  }
  function close(fromPop) {
    if (!S) return;
    var cur = S;
    if (rec) { try { rec.cancelled = true; recStop(true); } catch (e) { /* ignora */ } }
    audioStop();
    global.clearTimeout(cur.pollTimer);
    global.removeEventListener('popstate', cur.popHandler);
    document.removeEventListener('visibilitychange', cur.visHandler);
    if (global.visualViewport) { global.visualViewport.removeEventListener('resize', cur.vvHandler); global.visualViewport.removeEventListener('scroll', cur.vvHandler); }
    markSeen();
    S = null;
    cur.root.classList.remove('is-on');
    document.documentElement.classList.remove('cm-lock');
    global.setTimeout(function () { cur.root.remove(); }, 230);
    if (cur.onClose) { try { cur.onClose(); } catch (e) { /* ignora */ } }
  }

  global.SeevaChat = { open: open, close: function () { close(); } };
})(window);
