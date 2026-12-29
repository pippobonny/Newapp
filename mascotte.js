/* Mascotte di seeva: il procione (2026-12-27, ramo "mascotte", NON pubblicato).
   SeevaMascot.mount(el) disegna il procione dentro "el" e restituisce:
     look(x, y)      dove guarda (x, y da -1 a 1)
     watch(input)    guarda mentre si scrive in quel campo (segue il testo)
     coverOn(input)  si copre gli occhi mentre si scrive in quel campo (password)
     happy() / sad() / calm()   espressioni
   Tutto e' disegno SVG + CSS (classi .mascot-* in style.css): niente immagini,
   niente librerie. Con "riduci animazioni" attivo i movimenti sono immediati. */
(function (global) {
  'use strict';

  var SVG = ''
    + '<svg class="mascot" viewBox="0 0 240 176" role="img" aria-label="La mascotte di seeva, un procione">'
    + '<defs>'
    + '<linearGradient id="mFur" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B3A0CE"/><stop offset="1" stop-color="#6DB88E"/></linearGradient>'
    + '<linearGradient id="mBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7FC49F"/><stop offset="1" stop-color="#8670A6"/></linearGradient>'
    + '<linearGradient id="mMask" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1F4430"/><stop offset="1" stop-color="#10261C"/></linearGradient>'
    + '<radialGradient id="mShadow"><stop offset="0" stop-color="#101411" stop-opacity=".22"/><stop offset="1" stop-color="#101411" stop-opacity="0"/></radialGradient>'
    + '</defs>'
    + '<g class="m-all">'
    // coda
    + '<g class="m-tail"><path d="M156 176 Q214 174 208 130 Q204 104 180 108" stroke="#6DB88E" stroke-width="24" fill="none" stroke-linecap="round"/>'
    + '<path d="M201 164 l-20 -2 M208 138 l-22 0 M198 116 l-14 5" stroke="#173526" stroke-width="9" stroke-linecap="round"/>'
    + '<path d="M180 108 q-8 2 -10 8" stroke="#173526" stroke-width="13" stroke-linecap="round" fill="none"/></g>'
    // corpo
    + '<path d="M72 176 Q68 152 104 146 L136 146 Q172 152 168 176Z" fill="url(#mBody)"/>'
    // testa
    + '<g class="m-head">'
    + '<g class="m-ears">'
    + '<g class="m-ear m-ear-l"><ellipse cx="78" cy="54" rx="19" ry="21" fill="#8670A6"/><ellipse cx="78" cy="57" rx="11" ry="13" fill="#10261C"/><path d="M72 62 q3-8 6-10 M80 64 q1-7 5-10" stroke="#3F7D5C" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M68 44 q4-5 9-5" stroke="#7FC49F" stroke-width="2.5" fill="none" stroke-linecap="round"/></g>'
    + '<g class="m-ear m-ear-r"><ellipse cx="162" cy="54" rx="19" ry="21" fill="#8670A6"/><ellipse cx="162" cy="57" rx="11" ry="13" fill="#10261C"/><path d="M168 62 q-3-8 -6-10 M160 64 q-1-7 -5-10" stroke="#3F7D5C" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M172 44 q-4-5 -9-5" stroke="#7FC49F" stroke-width="2.5" fill="none" stroke-linecap="round"/></g></g>'
    + '<path d="M120 52 C168 52 186 82 184 112 C182 142 160 160 120 160 C80 160 58 142 56 112 C54 82 72 52 120 52Z" fill="url(#mFur)"/>'
    + '<path d="M90 60 Q120 50 150 60" stroke="#D5C6E8" stroke-width="5" fill="none" stroke-linecap="round" opacity=".6"/>'
    + '<path class="m-tuft" d="M111 55 Q112 42 119 49 Q121 38 127 48 Q132 40 132 55 Z" fill="#7FC49F"/>'
    + '<path d="M62 126 l8 3 l-5 5 M178 126 l-8 3 l5 5" stroke="#8670A6" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/>'
    + '<path d="M120 98 C140 98 150 112 148 132 C146 150 134 160 120 160 C106 160 94 150 92 132 C90 112 100 98 120 98Z" fill="#F7F0FB"/>'
    + '<path d="M58 108 Q70 86 100 94 Q120 100 140 94 Q170 86 182 108 Q180 130 156 128 Q142 122 134 112 Q120 106 106 112 Q98 122 84 128 Q60 130 58 108Z" fill="url(#mMask)"/>'
    + '<g class="m-brows"><path class="m-brow-l" d="M76 84 Q88 76 100 84" stroke="#F7F0FB" stroke-width="5.5" fill="none" stroke-linecap="round"/>'
    + '<path class="m-brow-r" d="M140 84 Q152 76 164 84" stroke="#F7F0FB" stroke-width="5.5" fill="none" stroke-linecap="round"/></g>'
    // occhi
    + '<g class="m-eyes">'
    + '<g class="m-eye"><ellipse cx="88" cy="106" rx="13" ry="14.5" fill="#fff"/><g class="m-pupil"><circle cx="90.5" cy="108" r="8" fill="#2B1810"/><circle cx="93" cy="104.5" r="3.2" fill="#fff"/></g></g>'
    + '<g class="m-eye"><ellipse cx="152" cy="106" rx="13" ry="14.5" fill="#fff"/><g class="m-pupil"><circle cx="149.5" cy="108" r="8" fill="#2B1810"/><circle cx="152" cy="104.5" r="3.2" fill="#fff"/></g></g>'
    + '</g>'
    // occhi felici ^ ^ (visibili solo da contento)
    + '<g class="m-joyeyes"><path d="M76 108 Q88 94 100 108" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M140 108 Q152 94 164 108" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/></g>'
    + '<path class="m-nose" d="M110 128 Q120 122 130 128 Q128 140 120 142 Q112 140 110 128Z" fill="#10261C"/><ellipse cx="116" cy="128" rx="3.6" ry="1.8" fill="#fff" opacity=".45"/>'
    + '<path class="m-mouth m-mouth-smile" d="M108 150 Q120 160 132 150" stroke="#10261C" stroke-width="3.2" fill="none" stroke-linecap="round"/>'
    + '<path class="m-mouth m-mouth-sad" d="M108 156 Q120 146 132 156" stroke="#10261C" stroke-width="3.2" fill="none" stroke-linecap="round"/>'
    + '<path class="m-mouth m-mouth-open" d="M106 148 Q120 148 134 148 Q132 168 120 168 Q108 168 106 148Z" fill="#E56F7B" stroke="#10261C" stroke-width="3" stroke-linejoin="round"/>'
    + '<path class="m-tongue" d="M113 160 Q120 154 127 160 Q125 167 120 167 Q115 167 113 160Z" fill="#FFB3B8"/>'
    + '<path d="M120 142 V149" stroke="#10261C" stroke-width="3.2" stroke-linecap="round"/>'
    + '<ellipse class="m-cheek" cx="70" cy="136" rx="8" ry="5.5" fill="#3F7D5C" opacity=".3"/><ellipse class="m-cheek" cx="170" cy="136" rx="8" ry="5.5" fill="#3F7D5C" opacity=".3"/>'
    + '<g fill="#8670A6"><circle cx="103" cy="140" r="1.5"/><circle cx="98" cy="146" r="1.5"/><circle cx="137" cy="140" r="1.5"/><circle cx="142" cy="146" r="1.5"/></g>'
    + '<path class="m-tear" d="M168 124 Q173 133 168 138 Q163 133 168 124Z" fill="#9FD2F2"/>'
    + '</g>'
    // bracci e zampe (disegnati da JS: si allungano e si alzano a coprire gli occhi)
    + '<path class="m-armshape m-arm-l" fill="url(#mBody)" stroke="#7A669A" stroke-width="2" stroke-linejoin="round"/><path class="m-armshape m-arm-r" fill="url(#mBody)" stroke="#7A669A" stroke-width="2" stroke-linejoin="round"/>'
    + '<g class="m-paw m-paw-l"><ellipse cx="0" cy="0" rx="19" ry="17" fill="#10261C"/><path d="M-8 -8 v7 M0 -10 v8 M8 -8 v7" stroke="#1F4430" stroke-width="2.4" stroke-linecap="round"/></g>'
    + '<g class="m-paw m-paw-r"><ellipse cx="0" cy="0" rx="19" ry="17" fill="#10261C"/><path d="M-8 -8 v7 M0 -10 v8 M8 -8 v7" stroke="#1F4430" stroke-width="2.4" stroke-linecap="round"/></g>'
    + '</g></svg>';

  function mount(el) {
    if (!el) return null;
    el.innerHTML = SVG;
    var svg = el.querySelector('svg');
    var pupils = svg.querySelectorAll('.m-pupil');
    var state = 'calm';
    var lookX = 0, lookY = 0;
    var reduce = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);

    /* ---- braccia e zampe ----
       Ogni zampa ha una posizione (x, y, angolo); il braccio e' una forma piena
       (larga alla spalla, un po' panciuta a meta', stretta al polso) disegnata
       dalla spalla alla zampa a ogni fotogramma. Si muovono con una piccola
       molla (rimbalzo finale). */
    var SHOULDER = { l: [88, 166], r: [152, 166] };
    var POSES = {
      calm:  { l: [77, 176, 0],   r: [163, 176, 0] },
      sad:   { l: [77, 176, 0],   r: [163, 176, 0] },
      hide:  { l: [90, 108, 6],   r: [150, 108, -6] },
      peek:  { l: [90, 108, 6],   r: [170, 150, -16] },
      happy: { l: [42, 92, -22],  r: [198, 92, 22] }
    };
    var cur = { l: POSES.calm.l.slice(), r: POSES.calm.r.slice() };
    var from = { l: cur.l.slice(), r: cur.r.slice() };
    var to = { l: cur.l.slice(), r: cur.r.slice() };
    var t0 = 0, raf = 0, DUR = 560;
    var armEls = { l: svg.querySelector('.m-arm-l'), r: svg.querySelector('.m-arm-r') };
    var pawEls = { l: svg.querySelector('.m-paw-l'), r: svg.querySelector('.m-paw-r') };
    function easeOutBack(x) { var c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
    function armPath(S, P, bow) {
      var dx = P[0] - S[0], dy = P[1] - S[1], len = Math.sqrt(dx * dx + dy * dy) || 1;
      var nx = -dy / len, ny = dx / len;
      var hs = 15, hw = 11, hm = 16.5;
      var mx = (S[0] + P[0]) / 2, my = (S[1] + P[1]) / 2;
      function pt(b, h, n) { return (b[0] + nx * h * n).toFixed(1) + ' ' + (b[1] + ny * h * n).toFixed(1); }
      var M = [mx + nx * bow, my + ny * bow];
      return 'M' + pt(S, hs, 1) + ' Q' + pt(M, hm * 1.12, 1) + ' ' + pt(P, hw, 1)
        + ' L' + pt(P, hw, -1) + ' Q' + pt(M, hm * 1.12, -1) + ' ' + pt(S, hs, -1) + 'Z';
    }
    function drawArms() {
      ['l', 'r'].forEach(function (k) {
        var p = cur[k], S = SHOULDER[k];
        pawEls[k].setAttribute('transform', 'translate(' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ') rotate(' + p[2].toFixed(1) + ')');
        var d = Math.sqrt(Math.pow(p[0] - S[0], 2) + Math.pow(p[1] - S[1], 2));
        armEls[k].setAttribute('d', armPath(S, [p[0], p[1]], (k === 'l' ? -1 : 1) * Math.min(9, d / 7)));
        armEls[k].style.opacity = d < 18 ? '0' : '1';
      });
    }
    function step(ts) {
      if (!t0) t0 = ts;
      var x = Math.min(1, (ts - t0) / DUR), e = easeOutBack(x);
      ['l', 'r'].forEach(function (k) {
        for (var i = 0; i < 3; i++) cur[k][i] = from[k][i] + (to[k][i] - from[k][i]) * e;
      });
      drawArms();
      raf = x < 1 ? global.requestAnimationFrame(step) : 0;
    }
    function movePaws(pose) {
      global.cancelAnimationFrame(raf);
      from = { l: cur.l.slice(), r: cur.r.slice() };
      to = { l: pose.l.slice(), r: pose.r.slice() };
      if (reduce) { cur = { l: to.l.slice(), r: to.r.slice() }; drawArms(); return; }
      t0 = 0; raf = global.requestAnimationFrame(step);
    }
    drawArms();

    function applyLook() {
      for (var i = 0; i < pupils.length; i++) {
        pupils[i].style.transform = 'translate(' + (lookX * 6).toFixed(1) + 'px,' + (lookY * 5).toFixed(1) + 'px)';
      }
    }
    /* felice mentre si scrive: sorriso aperto, guance rosse, coda veloce, testina che
       dondola; si ferma poco dopo l'ultimo tasto (non e' lo stato "contento" del login riuscito) */
    var typeTimer = 0;
    function typingPulse() {
      if (state !== 'calm') return;
      if (!svg.classList.contains('is-typing')) svg.classList.toggle('show-tongue', Math.random() < 0.3);
      svg.classList.add('is-typing');
      global.clearTimeout(typeTimer);
      typeTimer = global.setTimeout(function () { svg.classList.remove('is-typing'); }, 750);
    }
    function setState(s) {
      state = s;
      svg.classList.remove('is-typing');
      svg.classList.toggle('show-tongue', s === 'happy' && Math.random() < 0.5);
      svg.setAttribute('data-state', s);
      movePaws(POSES[s] || POSES.calm);
      if (s === 'sad' && !reduce) flash('shake', 650);
      if (s === 'hide') { lookX = 0; lookY = 0; applyLook(); }
      if (s === 'peek') { lookX = -0.55; lookY = 1; applyLook(); }
    }
    function look(x, y) {
      lookX = Math.max(-1, Math.min(1, x || 0));
      lookY = Math.max(-1, Math.min(1, y || 0));
      if (state === 'hide' || state === 'happy' || state === 'peek') return;
      applyLook();
    }
    /* guarda il testo mentre si scrive: da sinistra a destra man mano che il testo cresce */
    function watch(input) {
      if (!input) return;
      function upd() {
        if (state === 'happy' || state === 'sad') setState('calm');
        if (state === 'hide') setState('calm');
        var max = Math.max(18, input.maxLength > 0 && input.maxLength < 60 ? input.maxLength : 28);
        var pos = typeof input.selectionStart === 'number' ? input.selectionStart : (input.value || '').length;
        look(-0.9 + Math.min(1, pos / max) * 1.8, 0.7);
      }
      input.addEventListener('focus', upd);
      input.addEventListener('input', function () { upd(); typingPulse(); });
      input.addEventListener('click', upd);
      input.addEventListener('keyup', upd);
    }
    /* si copre gli occhi finche' il campo password e' in uso; se la password e'
       resa visibile (occhio nel campo) sbircia da un occhio solo */
    function coverOn(input) {
      if (!input) return;
      input.__mascotPw = true;
      function mode() { return input.type === 'password' ? 'hide' : 'peek'; }
      input.addEventListener('focus', function () { setState(mode()); });
      input.addEventListener('input', function () { if (state === 'hide' || state === 'peek') setState(mode()); else if (document.activeElement === input) setState(mode()); });
      input.addEventListener('blur', function () {
        global.setTimeout(function () {
          if (document.activeElement !== input && (state === 'hide' || state === 'peek')) { setState('calm'); look(0, 0.5); }
        }, 120);
      });
      // l'occhio "mostra password" cambia type: la mascotte segue subito
      if (global.MutationObserver) {
        new MutationObserver(function () {
          if (document.activeElement === input || state === 'hide' || state === 'peek') setState(mode());
        }).observe(input, { attributes: true, attributeFilter: ['type'] });
      }
    }
    function wireInputs(root) {
      Array.prototype.forEach.call((root || document).querySelectorAll('input'), function (inp) {
        var t = (inp.getAttribute('type') || 'text').toLowerCase();
        if (t === 'password') coverOn(inp);
        else if (t === 'text' || t === 'email') watch(inp);
      });
    }
    /* tastiera aperta (telefono): la mascotte si rimpicciolisce per lasciare spazio ai campi */
    var vv = window.visualViewport;
    function kbCheck() {
      var a = document.activeElement;
      var typing = !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
      var covered = vv ? (window.innerHeight - vv.height - vv.offsetTop) : 0;
      var open = typing && (covered > 120 || document.documentElement.classList.contains('kb-open'));
      el.classList.toggle('is-compact', !!open);
    }
    if (vv) { vv.addEventListener('resize', kbCheck); vv.addEventListener('scroll', kbCheck); }
    document.addEventListener('focusin', function () { global.setTimeout(kbCheck, 300); });
    document.addEventListener('focusout', function () { global.setTimeout(kbCheck, 200); });
    /* ---- piccoli movimenti spontanei (solo da calmo e se non si sta scrivendo) ----
       ogni tanto: si guarda intorno, inclina la testa, muove un orecchio, scodinzola
       forte, annusa. Con "riduci animazioni" non succede niente. */
    function flash(cls, ms) { svg.classList.add(cls); global.setTimeout(function () { svg.classList.remove(cls); }, ms); }
    function typingNow() { var a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); }
    var IDLE = [
      function () { look((Math.random() * 2 - 1) * 0.9, Math.random() * 0.9 - 0.1); global.setTimeout(function () { if (state === 'calm') look(0, 0.4); }, 900 + Math.random() * 600); },
      function () { flash(Math.random() < 0.5 ? 'tilt-l' : 'tilt-r', 1300); },
      function () { flash(Math.random() < 0.5 ? 'twitch-l' : 'twitch-r', 460); },
      function () { flash('flick', 1000); },
      function () { flash('sniff', 800); },
      function () { flash('blink2', 700); }
    ];
    var lastIdle = -1;
    function idleTick() {
      global.setTimeout(idleTick, 2400 + Math.random() * 3400);
      if (document.hidden || state !== 'calm' || typingNow()) return;
      var n; do { n = Math.floor(Math.random() * IDLE.length); } while (n === lastIdle);
      lastIdle = n; IDLE[n]();
    }
    if (!reduce) global.setTimeout(idleTick, 2200);
    setState('calm');
    look(0, 0.4);
    return {
      el: svg, look: look, watch: watch, coverOn: coverOn, wireInputs: wireInputs,
      happy: function () { setState('happy'); },
      sad: function () { setState('sad'); },
      calm: function () { setState('calm'); look(0, 0.4); },
      state: function () { return state; }
    };
  }

  global.SeevaMascot = { mount: mount };
})(window);
