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
    + '<linearGradient id="mFur" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#B3A0CE"/><stop offset="1" stop-color="#9984BA"/></linearGradient>'
    + '<linearGradient id="mBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A794C4"/><stop offset="1" stop-color="#8670A6"/></linearGradient>'
    + '<linearGradient id="mMask" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A2D57"/><stop offset="1" stop-color="#2E1A38"/></linearGradient>'
    + '<radialGradient id="mShadow"><stop offset="0" stop-color="#3D2244" stop-opacity=".22"/><stop offset="1" stop-color="#3D2244" stop-opacity="0"/></radialGradient>'
    + '</defs>'
    + '<g class="m-all">'
    // coda
    + '<g class="m-tail"><path d="M156 176 Q214 174 208 130 Q204 104 180 108" stroke="#9984BA" stroke-width="24" fill="none" stroke-linecap="round"/>'
    + '<path d="M201 164 l-20 -2 M208 138 l-22 0 M198 116 l-14 5" stroke="#3A2147" stroke-width="9" stroke-linecap="round"/>'
    + '<path d="M180 108 q-8 2 -10 8" stroke="#3A2147" stroke-width="13" stroke-linecap="round" fill="none"/></g>'
    // corpo
    + '<path d="M72 176 Q68 152 104 146 L136 146 Q172 152 168 176Z" fill="url(#mBody)"/>'
    // testa
    + '<g class="m-head">'
    + '<g class="m-ears"><ellipse cx="78" cy="54" rx="19" ry="21" fill="#8670A6"/><ellipse cx="162" cy="54" rx="19" ry="21" fill="#8670A6"/>'
    + '<ellipse cx="78" cy="57" rx="11" ry="13" fill="#2E1A38"/><ellipse cx="162" cy="57" rx="11" ry="13" fill="#2E1A38"/></g>'
    + '<path d="M120 52 C168 52 186 82 184 112 C182 142 160 160 120 160 C80 160 58 142 56 112 C54 82 72 52 120 52Z" fill="url(#mFur)"/>'
    + '<path d="M90 60 Q120 50 150 60" stroke="#D5C6E8" stroke-width="5" fill="none" stroke-linecap="round" opacity=".6"/>'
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
    + '<path d="M110 128 Q120 122 130 128 Q128 140 120 142 Q112 140 110 128Z" fill="#2E1A38"/><ellipse cx="116" cy="128" rx="3.6" ry="1.8" fill="#fff" opacity=".45"/>'
    + '<path class="m-mouth m-mouth-smile" d="M108 150 Q120 160 132 150" stroke="#2E1A38" stroke-width="3.2" fill="none" stroke-linecap="round"/>'
    + '<path class="m-mouth m-mouth-sad" d="M108 156 Q120 146 132 156" stroke="#2E1A38" stroke-width="3.2" fill="none" stroke-linecap="round"/>'
    + '<path class="m-mouth m-mouth-open" d="M106 148 Q120 148 134 148 Q132 168 120 168 Q108 168 106 148Z" fill="#2E1A38"/>'
    + '<path class="m-mouth-open m-tongue" d="M113 160 Q120 154 127 160 Q125 167 120 167 Q115 167 113 160Z" fill="#FF8A8A"/>'
    + '<path d="M120 142 V149" stroke="#2E1A38" stroke-width="3.2" stroke-linecap="round"/>'
    + '<ellipse cx="70" cy="136" rx="8" ry="5.5" fill="#FF7A29" opacity=".3"/><ellipse cx="170" cy="136" rx="8" ry="5.5" fill="#FF7A29" opacity=".3"/>'
    + '<path class="m-tear" d="M168 124 Q173 133 168 138 Q163 133 168 124Z" fill="#9FD2F2"/>'
    + '</g>'
    // zampe (si alzano a coprire gli occhi)
    + '<g class="m-paw m-paw-l"><rect class="m-arm" x="64" y="184" width="26" height="64" rx="13" fill="#8670A6"/><ellipse cx="77" cy="176" rx="19" ry="17" fill="#2E1A38"/>'
    + '<path d="M69 168 v7 M77 166 v8 M85 168 v7" stroke="#4A2D57" stroke-width="2.4" stroke-linecap="round"/></g>'
    + '<g class="m-paw m-paw-r"><rect class="m-arm" x="150" y="184" width="26" height="64" rx="13" fill="#8670A6"/><ellipse cx="163" cy="176" rx="19" ry="17" fill="#2E1A38"/>'
    + '<path d="M155 168 v7 M163 166 v8 M171 168 v7" stroke="#4A2D57" stroke-width="2.4" stroke-linecap="round"/></g>'
    + '</g></svg>';

  function mount(el) {
    if (!el) return null;
    el.innerHTML = SVG;
    var svg = el.querySelector('svg');
    var pupils = svg.querySelectorAll('.m-pupil');
    var state = 'calm';
    var lookX = 0, lookY = 0;

    function applyLook() {
      for (var i = 0; i < pupils.length; i++) {
        pupils[i].style.transform = 'translate(' + (lookX * 6).toFixed(1) + 'px,' + (lookY * 5).toFixed(1) + 'px)';
      }
    }
    function setState(s) {
      state = s;
      svg.setAttribute('data-state', s);
      if (s === 'hide') { lookX = 0; lookY = 0; applyLook(); }
    }
    function look(x, y) {
      lookX = Math.max(-1, Math.min(1, x || 0));
      lookY = Math.max(-1, Math.min(1, y || 0));
      if (state === 'hide' || state === 'happy') return;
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
      input.addEventListener('input', upd);
      input.addEventListener('click', upd);
      input.addEventListener('keyup', upd);
    }
    /* si copre gli occhi finche' il campo e' in uso */
    function coverOn(input) {
      if (!input) return;
      input.addEventListener('focus', function () { setState('hide'); });
      input.addEventListener('blur', function () { if (state === 'hide') { setState('calm'); look(0, 0.5); } });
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
