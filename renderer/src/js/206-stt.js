  // ═══ Speech-to-text for anything ═══
  // Dictate into the chat send box (or whatever text field is focused) and/or
  // show Deck-drawn live captions over the active slot — same browser speech
  // recognizer the voice commands (141) use, same caption styling as
  // everything else (197's deckCaptionBoxCss). Needs mic permission + network
  // (Chrome/Electron recognition service); without the API every entry point
  // says so instead of failing silently.
  const STT = { rec: null, mode: null, lang: null, lines: [], restarts: 0, timer: 0 };
  // Errors that cannot recover by restarting the recognizer. Network is
  // included: the Chrome/Electron speech service is remote, and retrying it
  // immediately produced an endless "Speech error: network" loop that also
  // overwrote unrelated status messages.
  const STT_FATAL = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported', 'bad-grammar']);
  function sttApi() { try { return window.SpeechRecognition || window.webkitSpeechRecognition || null; } catch (e) { return null; } }
  function sttLang() {
    try { return STT.lang || localStorage.getItem('deck_stt_lang') || 'en-US'; } catch (e) { return STT.lang || 'en-US'; }
  }
  function sttSetLang(l) {
    try { STT.lang = String(l || 'en-US'); localStorage.setItem('deck_stt_lang', STT.lang); } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:14', e); }
    return sttLang();
  }
  function sttActive() { try { return STT.mode; } catch (e) { return null; } }
  // Route one transcript: finals commit (send box / focused field / captions),
  // interims only paint the caption box.
  function sttOnResult(text, isFinal) {
    try {
      text = String(text || '').trim();
      if (!text) return false;
      if (STT.mode === 'dictate' && isFinal) {
        const inp = document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) ? document.activeElement : document.getElementById('chatSendInput');
        if (!inp) return false;
        const pos = inp.selectionStart != null ? inp.selectionStart : inp.value.length;
        inp.value = inp.value.slice(0, pos) + (pos > 0 && !/\s$/.test(inp.value.slice(0, pos)) ? ' ' : '') + text + ' ' + inp.value.slice(inp.selectionEnd != null ? inp.selectionEnd : pos);
        inp.selectionStart = inp.selectionEnd = Math.min(inp.value.length, pos + text.length + 2);
        try { inp.focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:30', e); }
        try { inp.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:31', e); }
        return true;
      }
      if (STT.mode === 'captions') {
        sttPaintCaption(text, isFinal);
        return true;
      }
      return false;
    } catch (e) { return false; }
  }
  function sttCaptionBox(si) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + si + '"] .screen');
      if (!fr) return null;
      let box = fr.querySelector('.deck-live-captions');
      if (!box) {
        box = document.createElement('div');
        box.className = 'deck-live-captions';
        box.style.cssText = 'position:absolute;left:8%;right:8%;bottom:9%;z-index:7;text-align:center;pointer-events:none;';
        fr.style.position = fr.style.position || 'relative';
        fr.appendChild(box);
        sttStyleCaptionBox(box);
      }
      return box;
    } catch (e) { return null; }
  }
  function sttStyleCaptionBox(box) {
    try {
      if (typeof deckCaptionBoxCss !== 'function') return;
      const c = deckCaptionBoxCss();
      box.style.cssText += ';' + String(c.decl || '') + (c.up ? ';margin-bottom:' + Math.min(40, c.up * 4) + '%' : '');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:62', e); }
  }
  try { document.addEventListener('deck-caption-style', () => { document.querySelectorAll('.deck-live-captions').forEach(sttStyleCaptionBox); }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:64', e); }
  function sttPaintCaption(text, isFinal) {
    try {
      const box = sttCaptionBox(typeof activeSlot === 'number' ? activeSlot : 0);
      if (!box) return;
      if (isFinal) {
        STT.lines.push(text);
        if (STT.lines.length > 2) STT.lines.shift();
        box.innerHTML = '';
        STT.lines.forEach((l) => {
          const d = document.createElement('div');
          d.textContent = l;
          d.style.cssText = 'display:inline-block;margin:2px 0;padding:2px 10px;border-radius:6px;background:rgba(0,0,0,.55)';
          box.appendChild(d);
          box.appendChild(document.createElement('br'));
        });
      } else {
        let iv = box.querySelector('.stt-interim');
        if (!iv) { iv = document.createElement('div'); iv.className = 'stt-interim'; iv.style.opacity = '0.75'; box.appendChild(iv); }
        iv.textContent = text;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:85', e); }
  }
  function sttStop(silent) {
    try { clearTimeout(STT.timer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:88', e); }
    STT.timer = 0;
    try { if (STT.rec) { STT.mode = null; try { STT.rec.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:88', e); } } } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:88', e); }
    STT.rec = null; STT.mode = null; STT.restarts = 0;
    try { if (!silent) errorLine.textContent = 'Dictation off.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:90', e); }
  }
  function sttStart(mode) {
    try {
      const SR = sttApi();
      if (!SR) { try { errorLine.textContent = 'Speech-to-text needs the SpeechRecognition API — not in this shell.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:95', e); } return false; }
      sttStop(true);
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = (mode === 'captions');
      rec.lang = sttLang();
      rec.onresult = (ev) => {
        try {
          for (let k = ev.resultIndex; k < ev.results.length; k++) {
            const r = ev.results[k];
            sttOnResult(r[0] && r[0].transcript, !!r.isFinal);
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:107', e); }
      };
      rec.onerror = (ev) => {
        try {
          const m = String((ev && ev.error) || '');
          if (m === 'no-speech' || m === 'aborted') return;
          if (m === 'not-allowed' || m === 'service-not-allowed') {
            errorLine.textContent = '🎙 Mic blocked — allow microphone access, then start again.';
            sttStop(true);
            return;
          }
          errorLine.textContent = m === 'network'
            ? '🎙 Speech recognition is offline or unreachable — check the connection, then start again.'
            : '🎙 Speech error: ' + m.slice(0, 60);
          if (STT_FATAL.has(m)) sttStop(true);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:114', e); }
      };
      rec.onend = () => {
        try {
          if (STT.rec !== rec || !STT.mode) return;
          // A normal pause should restart; a service that dies immediately
          // must not spin. Back off, and stop after repeated quick failures.
          if (Date.now() - rec._sttStarted > 3000) STT.restarts = 0;
          if (++STT.restarts > 6) {
            errorLine.textContent = '🎙 Speech recognition keeps stopping — turned off. Start it again when you are ready.';
            sttStop(true);
            return;
          }
          clearTimeout(STT.timer);
          STT.timer = setTimeout(() => {
            STT.timer = 0;
            try { if (STT.rec === rec && STT.mode) { rec._sttStarted = Date.now(); rec.start(); } } catch (e) { sttStop(true); }
          }, Math.min(3000, 300 * STT.restarts));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:116', e); }
      };
      rec._sttStarted = Date.now();
      rec.start();
      STT.rec = rec; STT.mode = mode; STT.restarts = 0;
      STT.lines = [];
      try { errorLine.textContent = mode === 'dictate' ? '🎙 Dictating — finals go to the message box (or the focused field).' : '🎙 Live captions on slot ' + (((typeof activeSlot === 'number' ? activeSlot : 0)) + 1) + ' — speak now.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:120', e); }
      return true;
    } catch (e) {
      try { errorLine.textContent = '🎙 Could not start: ' + String((e && e.message) || e).slice(0, 80); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('206-stt:123', e2); }
      return false;
    }
  }
  try {
    deckPaletteExtra.push({ label: 'Dictate into the message box…', run: () => sttStart('dictate'), hay: 'speech to text dictate dictation stt message box microphone' });
    deckPaletteExtra.push({ label: 'Live captions over the active slot…', run: () => sttStart('captions'), hay: 'speech to text live captions stt subtitle microphone overlay' });
    deckPaletteExtra.push({ label: 'Stop speech-to-text', run: () => sttStop(), hay: 'stop speech to text stt dictation captions off' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:131', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      sttApi: () => !!sttApi(), sttActive: () => sttActive(), sttStart: (m) => sttStart(m), sttStop: () => sttStop(),
      sttLang: () => sttLang(), sttSetLang: (l) => sttSetLang(l),
      sttResult: (t, f) => sttOnResult(t, f),
      sttCaptionText: () => { try { const b = document.querySelector('.deck-live-captions'); return b ? b.textContent : ''; } catch (e) { return ''; } },
      sttBoxCount: () => { try { return document.querySelectorAll('.deck-live-captions').length; } catch (e) { return 0; } },
      sttTestMode: (m) => { try { STT.mode = m; return sttActive(); } catch (e) { return null; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('206-stt:141', e); }
