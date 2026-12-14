  // ═══ Chat + platform batch: chatter profiles, all-chat search,
  // Rumble/TikTok on-page chat panes ═══
  // ——— Chatter profiles from recent messages + your notes ———
  function deckChatterNotes() { try { return JSON.parse(localStorage.getItem('deck_chatter_notes_v1') || '{}') || {}; } catch (e) { return {}; } }
  function deckChatterScan(name) {
    try {
      const want = String(name || '').trim().toLowerCase().replace(/^@/, '');
      if (!want) return null;
      const out = { name: String(name).trim(), count: 0, first: 0, slots: {}, emotes: {}, sample: '' };
      const consider = (m, i) => {
        try {
          if (!m || String(m.user || '').toLowerCase() !== want) return;
          out.count++;
          const at = m.arrived || m.t || 0;
          if (at && (!out.first || at < out.first)) out.first = at;
          if (i != null) out.slots[i] = (out.slots[i] || 0) + 1;
          if (!out.sample && m.text) out.sample = String(m.text).slice(0, 120);
          String(m.text || '').replace(/:([A-Za-z0-9_]{2,}):/g, (mm, code) => { out.emotes[code] = (out.emotes[code] || 0) + 1; return mm; });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:19', e); }
      };
      try {
        const n = (typeof layoutCount !== 'undefined' ? layoutCount : 0);
        for (let i = 0; i < n; i++) {
          try {
            const st = (typeof DECK_LC !== 'undefined' && DECK_LC[i]) || null;
            ((st && (st.msgs || st.rows)) || []).slice(-600).forEach(m => consider(m, i));
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:27', e); }
          try {
            const vst = (typeof vodChatState !== 'undefined' && vodChatState[i]) || null;
            ((vst && (vst.msgs || vst.rows)) || []).forEach(m => consider(m, i));
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:31', e); }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:33', e); }
      return out.count ? out : null;
    } catch (e) { return null; }
  }
  async function deckChatterOpen(prefill) {
    try {
      const name = (prefill && String(prefill)) || await askText('Chatter profile', '', 'Username (without @) — scanned across loaded chats');
      if (!name || !String(name).trim()) return false;
      const p = deckChatterScan(name);
      const notes = deckChatterNotes();
      const key = String(name).trim().toLowerCase().replace(/^@/, '');
      const note = notes[key] || '';
      const top = p ? Object.keys(p.emotes).sort((a, b) => p.emotes[b] - p.emotes[a]).slice(0, 5) : [];
      const bd = msModal('chatterModal', '<h2>' + escHtml(String(name).trim().slice(0, 30)) + '</h2>' +
        (p ? '<div class="ev-list"><div class="tg-row"><b>Messages (recent)</b><em>' + p.count + '</em></div>' +
          '<div class="tg-row"><b>First seen</b><em>' + (p.first ? escHtml(deckDateTime(new Date(p.first))) : '—') + '</em></div>' +
          (top.length ? '<div class="tg-row"><b>Top emotes</b><em>' + escHtml(top.map(t => ':' + t + ': ×' + p.emotes[t]).join('  ')) + '</em></div>' : '') +
          (p.sample ? '<div class="tg-row"><b>Recently</b><em>' + escHtml(p.sample) + '</em></div>' : '') + '</div>'
          : '<div class="ms-empty">No recent messages from this name in loaded chats.</div>') +
        '<div class="row"><label for="chatterNote">Your note</label><input type="text" id="chatterNote" autocomplete="off" placeholder="e.g. mod, friend, funny"></div>' +
        '<div class="actions"><button type="button" id="chatterSave">Save note</button><button type="button" class="primary" id="chatterClose">Done</button></div>', 'ms-modal');
      const inp = bd.querySelector('#chatterNote');
      inp.value = note;
      bd.querySelector('#chatterSave').addEventListener('click', () => {
        try {
          const all = deckChatterNotes();
          const v = String(inp.value || '').trim();
          if (v) all[key] = v; else delete all[key];
          localStorage.setItem('deck_chatter_notes_v1', JSON.stringify(all));
          errorLine.textContent = 'Note saved for ' + key + '.';
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:63', e); }
      });
      bd.querySelector('#chatterClose').addEventListener('click', () => bd.remove());
      return true;
    } catch (e) { return false; }
  }
  // ——— One search across every loaded chat ———
  async function deckChatSearchAll(prefill) {
    try {
      const q0 = (prefill && String(prefill)) || await askText('Search all loaded chats', '', 'Text or user — scans live buffers + VOD replay');
      if (!q0 || !String(q0).trim()) return false;
      const q = String(q0).trim().toLowerCase();
      const hits = [];
      const n = (typeof layoutCount !== 'undefined' ? layoutCount : 0);
      for (let i = 0; i < n; i++) {
        const push = (m, vod) => {
          try {
            if (!m) return;
            const hay = (String(m.user || '') + ' ' + String(m.text || '')).toLowerCase();
            if (hay.indexOf(q) < 0) return;
            hits.push({ i, user: m.user || '?', text: String(m.text || '').slice(0, 140), t: (m.t != null ? m.t : (m.arrived || 0)), vod: !!vod });
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:84', e); }
        };
        try {
          const st = (typeof DECK_LC !== 'undefined' && DECK_LC[i]) || null;
          ((st && (st.msgs || st.rows)) || []).slice(-500).forEach(m => push(m, false));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:89', e); }
        try {
          const vst = (typeof vodChatState !== 'undefined' && vodChatState[i]) || null;
          ((vst && (vst.msgs || vst.rows)) || []).forEach(m => push(m, true));
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:93', e); }
      }
      hits.sort((a, b) => (b.t || 0) - (a.t || 0));
      const list = hits.slice(0, 60);
      const bd = msModal('chatAllModal', '<h2>All chats · ' + escHtml(String(q0).slice(0, 40)) + '</h2>' +
        (list.length ? '<div class="ev-list">' + list.map((h, k) => '<div class="tg-row" data-k="' + k + '"><b></b><em></em><span class="tg-sp"></span><button type="button">Jump</button></div>').join('') + '</div>'
          : '<div class="ms-empty">No loaded chat contains that.</div>') +
        '<div class="actions"><button type="button" class="primary" id="caClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#caClose').addEventListener('click', () => bd.remove());
      list.forEach((h, k) => {
        try {
          const row = bd.querySelector('[data-k="' + k + '"]');
          row.querySelector('b').textContent = (h.user + ': ' + h.text).slice(0, 90);
          row.querySelector('em').textContent = ('S' + (h.i + 1) + (h.vod && isFinite(+h.t) ? ' · ' + fmtTime(+h.t) : '')).slice(0, 40);
          row.querySelector('button').addEventListener('click', () => {
            try { setActiveSlot(h.i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:108', e); }
            try { if (h.vod && isFinite(+h.t) && typeof deckSeekSlot === 'function') deckSeekSlot(h.i, +h.t); } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:109', e); }
            try { if (typeof chatVisible !== 'undefined' && !chatVisible) { const t = document.getElementById('chatToggle'); if (t) t.click(); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:110', e); }
            try { activeChatTab = h.i; if (typeof refreshChats === 'function') refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:111', e); }
            bd.remove();
          });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:114', e); }
      });
      return true;
    } catch (e) { return false; }
  }
  // ——— Rumble / TikTok on-page chat panes ———
  // Neither platform offers a key-free chat-only endpoint, so the pane hosts
  // the stream page itself in the same session: read and write where the
  // platform puts its chat, beside your slots instead of behind them.
  function deckSidecarChat(i, platform) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      if (!s || !s.url) { errorLine.textContent = 'Slot ' + (i + 1) + ' is empty.'; return false; }
      const k = (s.parsed && s.parsed.kind) || '';
      if (platform === 'rumble' && k !== 'rumble' && k !== 'rumble-channel') { errorLine.textContent = 'Slot ' + (i + 1) + ' is not Rumble.'; return false; }
      if (platform === 'tiktok' && k !== 'tiktok') { errorLine.textContent = 'Slot ' + (i + 1) + ' is not TikTok LIVE.'; return false; }
      const title = platform === 'rumble' ? 'Rumble chat (on-page)' : 'TikTok LIVE chat (on-page)';
      const bd = msModal('sidecarModal', '<h2>' + title + ' — slot ' + (i + 1) + '</h2><p class="hint">The platform puts its chat on the stream page, so the pane hosts the page itself (same sign-in). Video keeps playing in the slot.</p>' +
        '<div class="vm-live" style="height:min(56vh,480px)"><webview allowpopups style="width:100%;height:100%;border:0"></webview></div>' +
        '<div class="actions"><button type="button" id="scOpen">Open page…</button><button type="button" class="primary" id="scClose">Done</button></div>', 'ms-modal');
      const wv = bd.querySelector('webview');
      try { wv.src = s.url; } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:136', e); }
      bd.querySelector('#scClose').addEventListener('click', () => bd.remove());
      bd.querySelector('#scOpen').addEventListener('click', () => { try { if (window.deck && window.deck.openExternal) window.deck.openExternal(s.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:138', e); } });
      return true;
    } catch (e) { return false; }
  }
  try {
    deckPaletteExtra.push(
      { label: 'Chatter profile…', run: () => deckChatterOpen(), icon: 'follow', hay: 'chatter profile user stats notes first seen emotes' },
      { label: 'Search every loaded chat…', run: () => deckChatSearchAll(), icon: 'search', hay: 'chat search all tabs live replay find' },
      { label: 'Rumble chat pane (active slot)…', run: () => deckSidecarChat(activeSlot, 'rumble'), icon: 'chat', hay: 'rumble chat live pane' },
      { label: 'TikTok LIVE chat pane (active slot)…', run: () => deckSidecarChat(activeSlot, 'tiktok'), icon: 'chat', hay: 'tiktok live chat pane' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:149', e); }
  try {
    Object.assign(window.__deck25, {
      chatter: (n) => deckChatterOpen(n), chatSearchAll: (q) => deckChatSearchAll(q), sidecar: (i, p) => deckSidecarChat(typeof i === 'number' ? i : activeSlot, p)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('155-chat-platforms:154', e); }
