  // ═══ Per-channel chat visibility ═══
  // "Hide chat" sticks to the channel you hid it on; "Show chat" sticks too.
  // Channels you never chose for follow the global toggle. YouTube video
  // channels resolve a few seconds after load (vinfo) and are picked up then.
  const CHATPV_KEY = 'deck_chat_perchan_v1';
  function chatPvAll() { try { return JSON.parse(localStorage.getItem(CHATPV_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function chatPvGlobal() {
    try { const v = localStorage.getItem('deck_chat_visible'); return v === null ? true : v === '1'; } catch (e) { return true; }
  }
  function chatPvKey(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const ch = (typeof deckSlotChannel === 'function') ? deckSlotChannel(i) : null;
      if (ch && ch.key) return ch.key;
      const s = slots[i];
      if (s && s.parsed && s.parsed.kind === 'youtube-channel' && s.parsed.id) return 'ytchan:' + s.parsed.id;
    } catch (e) {}
    return null;
  }
  function chatPvPref(key) {
    try {
      const m = chatPvAll();
      if (key && Object.prototype.hasOwnProperty.call(m, key)) return !!m[key];
    } catch (e) {}
    return chatPvGlobal();
  }
  let chatPvLastKey = null;
  function chatPvApply(force) {
    try {
      const key = chatPvKey(activeSlot);
      if (!force && key === chatPvLastKey) return false;
      chatPvLastKey = key;
      const want = chatPvPref(key);
      if (typeof setChatVisible === 'function') setChatVisible(want);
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
          if (key) {
            const m = chatPvAll();
            m[key] = visible ? 1 : 0;
            try { localStorage.setItem(CHATPV_KEY, JSON.stringify(m)); } catch (e2) {}
            chatPvLastKey = key;
          }
        } catch (err) {}
      }, 0);
    } catch (err) {}
  }, true);
  try {
    const __setActiveChatPv = setActiveSlot;
    setActiveSlot = function(i) {
      const r = __setActiveChatPv.apply(this, arguments);
      try { chatPvApply(); } catch (e) {}
      return r;
    };
  } catch (e) {}
  try {
    const __loadUrlChatPv = loadUrl;
    loadUrl = function(raw, targetSlot) {
      const r = __loadUrlChatPv.apply(this, arguments);
      try {
        // New video, maybe new channel: apply now if known, else the poll
        // picks it up once vinfo resolves the channel.
        chatPvLastKey = null;
        chatPvApply();
      } catch (e) {}
      return r;
    };
  } catch (e) {}
  setInterval(() => { try { chatPvApply(); } catch (e) {} }, 3000);
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Chat: remember visible for this channel', run: () => { const k = chatPvKey(activeSlot); if (!k) { errorLine.textContent = 'Channel unknown yet.'; return; } const m = chatPvAll(); m[k] = 1; localStorage.setItem(CHATPV_KEY, JSON.stringify(m)); chatPvLastKey = k; setChatVisible(true); }, hay: 'chat show channel remember visible' },
        { label: 'Chat: remember hidden for this channel', run: () => { const k = chatPvKey(activeSlot); if (!k) { errorLine.textContent = 'Channel unknown yet.'; return; } const m = chatPvAll(); m[k] = 0; localStorage.setItem(CHATPV_KEY, JSON.stringify(m)); chatPvLastKey = k; setChatVisible(false); }, hay: 'chat hide channel remember hidden' },
        { label: 'Chat: forget this channel (use global)', run: () => { const k = chatPvKey(activeSlot); if (!k) return; const m = chatPvAll(); delete m[k]; localStorage.setItem(CHATPV_KEY, JSON.stringify(m)); chatPvLastKey = null; chatPvApply(true); errorLine.textContent = 'Channel chat preference forgotten.'; }, hay: 'chat forget channel global' }
      );
    } catch (e) {}
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      chatVis: () => { try { return !(stage && stage.classList.contains('chat-hidden')); } catch (e) { return true; } },
      chatPref: (key, v) => {
        if (v === undefined) return key ? chatPvPref(key) : chatPvGlobal();
        if (!key) return false;
        const m = chatPvAll();
        m[key] = v ? 1 : 0;
        try { localStorage.setItem(CHATPV_KEY, JSON.stringify(m)); } catch (e) {}
        return true;
      },
      chatKey: (i) => chatPvKey(typeof i === 'number' ? i : activeSlot),
      chatApply: () => chatPvApply(true)
    });
  } catch (e) {}
