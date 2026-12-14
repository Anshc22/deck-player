  // ═══ Voice commands via the commentary mic ═══
  // "Deck, next" / "mute slot two" etc., using the browser speech recognizer
  // (Chrome/Electron service — needs mic permission + network). Anything the
  // recognizer cannot do degrades to a plain message; commands map 1:1 onto
  // the same functions the keys and palette call.
  const deckVC = { rec: null, on: false, want: false, restarts: 0, timer: 0 };
  // A remote speech service that is blocked or unreachable must turn listening
  // off, not restart on every `end` (which produced an endless error loop).
  const DECK_VC_FATAL = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported', 'bad-grammar']);
  const VC_NUMS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
  function deckVCNum(s) {
    const m = String(s || '').match(/\b([1-9]|one|two|three|four|five|six|seven|eight|nine)\b/i);
    if (!m) return null;
    const w = m[1].toLowerCase();
    return VC_NUMS[w] || parseInt(w, 10);
  }
  function deckVCRun(text) {
    const t = ' ' + String(text || '').toLowerCase().replace(/^[\s,]*(deck|hey deck|ok deck)[\s,]+/, '') + ' ';
    const num = deckVCNum(t);
    const slot = num != null ? num - 1 : activeSlot;
    const say = (m) => { try { errorLine.textContent = '🎙 ' + m; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:18', e); } };
    try {
      if (/\b(next|skip)\b/.test(t)) {
        try {
          if (typeof ytQueue !== 'undefined' && ytQueue.length && ytQueueIndex + 1 < ytQueue.length) { playQueueIndex(ytQueueIndex + 1); say('Next in queue.'); return true; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:23', e); }
        try { playNextInSeries(activeSlot, true); say('Up next.'); return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:24', e); }
        say('Nothing next.'); return false;
      }
      if (/\b(previous|back|last)\b/.test(t)) {
        try {
          if (typeof ytQueue !== 'undefined' && ytQueueIndex > 0) { playQueueIndex(ytQueueIndex - 1); say('Previous.'); return true; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:30', e); }
        say('Nothing previous.'); return false;
      }
      if (/\b(unmute|un-mute)\b/.test(t)) {
        try {
          if (/\ball\b/.test(t)) { if (slots.some(s => s && s.muted)) toggleMuteAll(); say('Unmuted.'); }
          else { const s = slots[slot]; if (s && s.muted) toggleMute(slot); setActiveSlot(slot); say('Slot ' + (slot + 1) + ' unmuted.'); }
          return true;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:38', e); }
      }
      if (/\bmute\b/.test(t)) {
        try {
          if (/\ball\b/.test(t)) { toggleMuteAll(); say('Mute all toggled.'); }
          else { toggleMute(slot); setActiveSlot(slot); say('Slot ' + (slot + 1) + ' mute toggled.'); }
          return true;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:45', e); }
      }
      if (/\bsolo\b/.test(t)) {
        try { toggleSolo(slot); setActiveSlot(slot); say('Slot ' + (slot + 1) + ' solo toggled.'); return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:48', e); }
      }
      if (/\b(volume up|louder|turn it up)\b/.test(t)) {
        try { bumpVolume(activeSlot, 10); say('Volume up.'); return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:51', e); }
      }
      if (/\b(volume down|quieter|turn it down)\b/.test(t)) {
        try { bumpVolume(activeSlot, -10); say('Volume down.'); return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:54', e); }
      }
      if (/\bfullscreen\b/.test(t)) {
        try { document.getElementById('fullscreenSlotBtn').click(); say('Fullscreen toggled.'); return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:57', e); }
      }
      if (/\btheater\b/.test(t)) {
        try { toggleTheater(); say('Theater toggled.'); return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:60', e); }
      }
      if (/\b(pause|play)\b/.test(t)) {
        try {
          const m = (function() { try { return pbMedia(activeSlot); } catch (e) { return null; } })();
          if (m) { if (m.paused) m.play(); else m.pause(); say(m.paused ? 'Paused.' : 'Playing.'); return true; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:66', e); }
        say('Nothing pausable here.');
        return false;
      }
      if (/\bstop\b/.test(t)) {
        try { if (typeof stopBtn !== 'undefined' && stopBtn) stopBtn.click(); say('Stopped.'); return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:71', e); }
      }
      if (/\bretry\b/.test(t)) {
        try { slotRetry(num != null ? slot : activeSlot); say('Retrying slot ' + ((num != null ? slot : activeSlot) + 1) + '.'); return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:74', e); }
      }
      if (/\bclose\b/.test(t)) {
        try { closeSlot(num != null ? slot : activeSlot); say('Closed slot ' + ((num != null ? slot : activeSlot) + 1) + '.'); return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:77', e); }
      }
      if (/\bsleep\b/.test(t)) {
        try { deckSleepClock ? null : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:80', e); }
        try {
          if (typeof deckAskSlotSleep === 'function') { deckAskSlotSleep(activeSlot); say('Sleep for which slot? — pick one.'); return true; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:83', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:85', e); }
    try { errorLine.textContent = '🎙 Heard "' + String(text).slice(0, 60) + '" — try “next”, “mute slot two”, “pause”, “fullscreen”.'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:86', err); }
    return false;
  }
  function deckVCRec() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    return SR ? new SR() : null;
  }
  function deckVCStart() {
    const rec = deckVCRec();
    if (!rec) { errorLine.textContent = 'Voice commands need the SpeechRecognition API — not in this shell.'; return false; }
    try { rec.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:96', e); }
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.onresult = (ev) => {
      try {
        deckVC.restarts = 0;
        for (let k = ev.resultIndex; k < ev.results.length; k++) {
          if (ev.results[k].isFinal) deckVCRun(ev.results[k][0].transcript || '');
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:105', e); }
    };
    rec.onerror = (ev) => {
      try {
        const m = String((ev && ev.error) || '');
        if (m === 'no-speech' || m === 'aborted') return;
        if (m === 'not-allowed' || m === 'service-not-allowed') {
          errorLine.textContent = '?? Mic blocked ? allow microphone access, then toggle voice commands again.';
          deckVCStop(true);
          return;
        }
        errorLine.textContent = m === 'network'
          ? '?? Voice commands are offline or unreachable ? check the connection, then toggle them again.'
          : '?? Voice error: ' + m.slice(0, 60);
        if (DECK_VC_FATAL.has(m)) deckVCStop(true);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:113', e); }
    };
    rec.onend = () => {
      try {
        if (!(deckVC.want && deckVC.on) || deckVC.rec !== rec) { deckVC.on = false; return; }
        if (Date.now() - rec._vcStarted > 3000) deckVC.restarts = 0;
        if (++deckVC.restarts > 6) {
          errorLine.textContent = '?? Voice commands keep stopping ? turned off. Toggle them again when you are ready.';
          deckVCStop(true);
          return;
        }
        clearTimeout(deckVC.timer);
        deckVC.timer = setTimeout(() => {
          deckVC.timer = 0;
          try { if (deckVC.want && deckVC.on && deckVC.rec === rec) { rec._vcStarted = Date.now(); rec.start(); } } catch (e) { deckVCStop(true); }
        }, Math.min(3000, 300 * deckVC.restarts));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:119', e); }
    };
    try {
      rec._vcStarted = Date.now();
      rec.start();
      deckVC.rec = rec; deckVC.on = true; deckVC.want = true; deckVC.restarts = 0;
      errorLine.textContent = '🎙 Listening — “Deck, next”, “mute slot two”, “pause”, “fullscreen”…';
      return true;
    } catch (e) {
      errorLine.textContent = '🎙 Could not start listening: ' + String((e && e.message) || e).slice(0, 80);
      return false;
    }
  }
  function deckVCStop(silent) {
    deckVC.want = false; deckVC.on = false;
    try { clearTimeout(deckVC.timer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:133', e); }
    deckVC.timer = 0;
    try { if (deckVC.rec) deckVC.rec.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:133', e); }
    deckVC.rec = null; deckVC.restarts = 0;
    try { if (!silent) errorLine.textContent = '?? Voice commands off.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:135', e); }
  }
  function deckVCToggle() {
    if (deckVC.on) { deckVCStop(); return false; }
    return deckVCStart();
  }
  try {
    const __comOpenV = deckComOpen;
    deckComOpen = async function() {
      const bd = await __comOpenV.apply(this, arguments);
      try {
        if (bd && !bd.querySelector('#comVoice')) {
          const row = document.createElement('div');
          row.className = 'row';
          row.innerHTML = '<label class="mp-t"><input type="checkbox" id="comVoice"> Voice commands (“Deck, next”…)</label>';
          const acts = bd.querySelector('.actions');
          if (acts) acts.insertAdjacentElement('beforebegin', row);
          else bd.appendChild(row);
          const cb = row.querySelector('#comVoice');
          cb.checked = !!(deckVC.on);
          cb.addEventListener('change', () => {
            if (cb.checked) { if (!deckVCStart()) cb.checked = false; }
            else deckVCStop();
          });
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:160', e); }
      return bd;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:163', e); }
  try {
    deckPaletteExtra.push({ label: 'Voice commands: listen for “Deck, …” on / off', run: () => deckVCToggle(), hay: 'voice commands speech recognition mic deck next' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:166', e); }
  try {
    Object.assign(window.__deck25, {
      voiceToggle: () => deckVCToggle(),
      voiceOn: () => !!deckVC.on,
      voiceRun: (t) => deckVCRun(t)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('141-voice-cmd:173', e); }
