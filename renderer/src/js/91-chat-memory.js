  // ═══ Per-channel chat visibility ═══
  // "Hide chat" sticks to the channel you hid it on; "Show chat" sticks too.
  // Channels you never chose for follow the global toggle. YouTube video
  // channels resolve a few seconds after load (vinfo) and are picked up then.
  const CHATPV_KEY = 'deck_chat_perchan_v1';
  function chatPvAll() { try { return JSON.parse(localStorage.getItem(CHATPV_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function chatPvGlobal() {
    try { const v = localStorage.getItem('deck_chat_visible'); return v === null ? true : v === '1'; } catch (e) { return true; }
  }
  function chatPvIsLocalSlot(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      if (!s) return false;
      const k = s.kind || (s.parsed && s.parsed.kind) || '';
      if (k === 'local-video' || k === 'local-audio' || k === 'local') return true;
      if (s.parsed && s.parsed.file) return true;
      if (/^(file:|blob:)/i.test(String(s.url || ''))) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:local', e); }
    return false;
  }
  function chatPvKey(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      if (chatPvIsLocalSlot(i)) return '__local__';
      const ch = (typeof deckSlotChannel === 'function') ? deckSlotChannel(i) : null;
      if (ch && ch.key) return ch.key;
      const s = slots[i];
      if (s && s.parsed && s.parsed.kind === 'youtube-channel' && s.parsed.id) return 'ytchan:' + s.parsed.id;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:17', e); }
    return null;
  }
  function chatPvPref(key) {
    if (key === '__local__') return false;
    try {
      const m = chatPvAll();
      if (key && Object.prototype.hasOwnProperty.call(m, key)) return !!m[key];
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:24', e); }
    return chatPvGlobal();
  }
  let chatPvLastKey = null;
  function chatPvApply(force) {
    try {
      if (!force && typeof deckChatLockSlot === 'function' && deckChatLockSlot() !== -1) return false;
      const key = chatPvKey(activeSlot);
      if (!force && key === chatPvLastKey) return false;
      chatPvLastKey = key;
      if (key === '__local__') {
        const isVis = !(typeof stage !== 'undefined' && stage && stage.classList.contains('chat-hidden'));
        if (isVis && typeof setChatVisible === 'function') setChatVisible(false, { persist: false });
        return true;
      }
      const want = chatPvPref(key);
      if (typeof setChatVisible === 'function') setChatVisible(want, { persist: false });
      return true;
    } catch (e) { return false; }
  }
  // Save on every user toggle (button + palette both go through the click).
  document.addEventListener('click', (e) => {
    try {
      const t = e.target && e.target.closest ? e.target.closest('#chatToggle') : null;
      if (!t) return;
      setTimeout(() => {
        try {
          const visible = !(typeof stage !== 'undefined' && stage && stage.classList.contains('chat-hidden'));
          const key = chatPvKey(activeSlot);
          if (key && key !== '__local__') {
            const m = chatPvAll();
            m[key] = visible ? 1 : 0;
            try { localStorage.setItem(CHATPV_KEY, JSON.stringify(m)); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:50', e2); }
            chatPvLastKey = key;
          }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:53', err); }
      }, 0);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:55', err); }
  }, true);
  try {
    deckHookAfter('setActiveSlot', '91-chat-memory', () => {
      try { chatPvApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:61', e); }
    }, { order: 50 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:64', e); }
  try {
    if (typeof refreshChats === 'function') {
      const __refreshChatsPv = refreshChats;
      refreshChats = function() {
        const r = __refreshChatsPv.apply(this, arguments);
        try { chatPvApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:rc', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:rcw', e); }
  try {

    deckHook('loadUrl', '91-chat-memory-__loadUrlChatPv', function(next, args) { const __loadUrlChatPv = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot) {
      const r = __loadUrlChatPv.apply(this, arguments);
      const si = typeof targetSlot === 'number' ? targetSlot : activeSlot;
      const apply = () => {
        try {
          if (si !== activeSlot) return;
          chatPvLastKey = null;
          chatPvApply();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:74', e); }
      };
      apply();
      if (r && typeof r.then === 'function') r.then(apply, () => {});
      return r;
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:77', e); }
  setInterval(() => { try { chatPvApply(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:78', e); } }, 3000);
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Chat: remember visible for this channel', run: () => { const k = chatPvKey(activeSlot); if (!k || k === '__local__') { errorLine.textContent = k === '__local__' ? 'Chat auto-hides for local files.' : 'Channel unknown yet.'; return; } const m = chatPvAll(); m[k] = 1; localStorage.setItem(CHATPV_KEY, JSON.stringify(m)); chatPvLastKey = k; setChatVisible(true, { persist: false }); }, hay: 'chat show channel remember visible' },
        { label: 'Chat: remember hidden for this channel', run: () => { const k = chatPvKey(activeSlot); if (!k || k === '__local__') { errorLine.textContent = k === '__local__' ? 'Chat auto-hides for local files.' : 'Channel unknown yet.'; return; } const m = chatPvAll(); m[k] = 0; localStorage.setItem(CHATPV_KEY, JSON.stringify(m)); chatPvLastKey = k; setChatVisible(false, { persist: false }); }, hay: 'chat hide channel remember hidden' },
        { label: 'Chat: forget this channel (use global)', run: () => { const k = chatPvKey(activeSlot); if (!k || k === '__local__') return; const m = chatPvAll(); delete m[k]; localStorage.setItem(CHATPV_KEY, JSON.stringify(m)); chatPvLastKey = null; chatPvApply(true); errorLine.textContent = 'Channel chat preference forgotten.'; }, hay: 'chat forget channel global' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:86', e); }
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      chatVis: () => { try { return !(stage && stage.classList.contains('chat-hidden')); } catch (e) { return true; } },
      chatPref: (key, v) => {
        if (v === undefined) return key ? chatPvPref(key) : chatPvGlobal();
        if (!key) return false;
        const m = chatPvAll();
        m[key] = v ? 1 : 0;
        try { localStorage.setItem(CHATPV_KEY, JSON.stringify(m)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:96', e); }
        return true;
      },
      chatKey: (i) => chatPvKey(typeof i === 'number' ? i : activeSlot),
      chatApply: () => chatPvApply(true)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('91-chat-memory:102', e); }
