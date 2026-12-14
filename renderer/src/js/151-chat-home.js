  // ═══ Chat + home upgrades batch ═══
  // Cross-platform mentions feed, emote autocomplete in the send box,
  // Spotify library browser in-slot. (Translate target language lands in
  // Settings ▸ AI next to the provider row; home hover-motion + richer
  // reasons ride in small edits + CSS.)
  // ——— Mentions feed: every recent match, every loaded slot ———
  function deckMentionsFeed() {
    try {
      const hits = [];
      const n = (typeof layoutCount !== 'undefined' ? layoutCount : 0);
      for (let i = 0; i < n; i++) {
        let msgs = [];
        try {
          const st = (typeof DECK_LC !== 'undefined' && DECK_LC[i]) || null;
          msgs = (st && (st.msgs || st.rows)) || [];
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:16', e); }
        msgs.slice(-300).forEach((m) => {
          try {
            if (typeof mnMatch !== 'function') return;
            const r = mnMatch(m, i);
            if (!r) return;
            const s = slots[i];
            hits.push({
              i, rule: r.label, user: m.user || '?', text: String(m.text || '').slice(0, 160),
              at: m.arrived || m.t || Date.now(),
              where: s ? String(s.label || s.url || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 30) : ('slot ' + (i + 1))
            });
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:28', e); }
        });
      }
      hits.sort((a, b) => (b.at || 0) - (a.at || 0));
      const list = hits.slice(0, 80);
      const bd = msModal('menFeedModal', '<h2>Mentions feed</h2><p class="hint">Matches across every loaded chat — newest first. Rules live in More ▸ Mentions &amp; keywords…</p>' +
        (list.length ? '<div class="ev-list">' + list.map((h, k) => '<div class="tg-row" data-k="' + k + '"><b></b><em></em><span class="tg-sp"></span><button type="button">Open</button></div>').join('') + '</div>'
          : '<div class="ms-empty">No mentions in recent messages. Add names/keywords in More ▸ Mentions &amp; keywords…</div>') +
        '<div class="actions"><button type="button" class="primary" id="menClose">Done</button></div>', 'ms-modal');
      list.forEach((h, k) => {
        try {
          const row = bd.querySelector('[data-k="' + k + '"]');
          row.querySelector('b').textContent = (h.user + ': ' + h.text).slice(0, 90);
          row.querySelector('em').textContent = (h.rule + ' · S' + (h.i + 1) + ' ' + h.where).slice(0, 60);
          row.querySelector('button').addEventListener('click', () => {
            try { setActiveSlot(h.i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:43', e); }
            try { if (typeof chatVisible !== 'undefined' && !chatVisible) { const t = document.getElementById('chatToggle'); if (t) t.click(); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:44', e); }
            try { activeChatTab = h.i; if (typeof refreshChats === 'function') refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:45', e); }
            bd.remove();
          });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:48', e); }
      });
      bd.querySelector('#menClose').addEventListener('click', () => bd.remove());
      return true;
    } catch (e) { return false; }
  }
  // ——— Emote autocomplete in the send box (:code → pick) ———
  function deckEmoteImg(v) {
    try {
      if (!v) return '';
      if (typeof v === 'string') return v;
      return v.url || v.src || v.img || '';
    } catch (e) { return ''; }
  }
  try {
    const sendInput = document.getElementById('chatSendInput');
    if (sendInput && !sendInput.dataset.emoteWired) {
      sendInput.dataset.emoteWired = '1';
      let emBox = null;
      const emClose = () => { try { if (emBox) emBox.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:67', e); } emBox = null; };
      sendInput.addEventListener('input', () => {
        try {
          emClose();
          const pos = sendInput.selectionStart || 0;
          const before = String(sendInput.value || '').slice(0, pos);
          const m = before.match(/:([A-Za-z0-9_]{2,})$/);
          if (!m) return;
          const q = m[1].toLowerCase();
          let map = {};
          try { map = (typeof deckSlotEmotes === 'function') ? deckSlotEmotes(activeSlot) || {} : {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:77', e); }
          const hits = Object.keys(map).filter(k => k.toLowerCase().indexOf(q) === 0).slice(0, 8);
          if (!hits.length) return;
          emBox = document.createElement('div');
          emBox.className = 'chat-complete-box';
          emBox.style.display = 'block';
          hits.forEach((code) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'chat-complete-row';
            const img = deckEmoteImg(map[code]);
            b.innerHTML = (img ? '<img alt="" loading="lazy">' : '<span></span>') + '<span></span>';
            if (img) b.querySelector('img').src = img;
            b.querySelector('span:last-child').textContent = code;
            b.addEventListener('mousedown', (e) => {
              try {
                e.preventDefault();
                const v = String(sendInput.value || '');
                const p = sendInput.selectionStart || 0;
                const nv = v.slice(0, p - m[0].length) + code + ' ' + v.slice(p);
                sendInput.value = nv;
                const np = p - m[0].length + code.length + 1;
                sendInput.focus();
                try { sendInput.setSelectionRange(np, np); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:100', e2); }
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:101', e); }
              emClose();
            });
            emBox.appendChild(b);
          });
          const r = sendInput.getBoundingClientRect();
          emBox.style.left = Math.max(8, r.left) + 'px';
          emBox.style.top = Math.max(8, r.top - Math.min(260, 34 * hits.length + 8)) + 'px';
          document.body.appendChild(emBox);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:110', e); }
      });
      sendInput.addEventListener('blur', () => setTimeout(emClose, 150));
      sendInput.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && emBox) { emClose(); }
        else if (e.key === 'ArrowDown' && emBox) { e.preventDefault(); const f = emBox.querySelector('button'); if (f) f.focus(); }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:118', e); }
  // ——— Spotify library browser in-slot ———
  async function deckSpApi(method, path) {
    try {
      if (!window.deck || !window.deck.spotifyApi) throw new Error('bridge missing — restart Deck');
      return await window.deck.spotifyApi(method, path, null);
    } catch (e) { return { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
  }
  function deckSpOpenUrl(url) {
    try {
      if (!url) return false;
      const m = String(url).match(/open\.spotify\.com\/(track|album|playlist|episode|show)\/([A-Za-z0-9]+)/);
      const link = m ? 'https://open.spotify.com/' + m[1] + '/' + m[2] : url;
      try { input.value = link; } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:131', e); }
      try { loadUrl(link, activeSlot); return true; } catch (e) { return false; }
    } catch (e) { return false; }
  }
  async function deckSpBrowse() {
    try {
      const bd = msModal('spLibModal', '<h2>Spotify library</h2><p class="hint">Playlists, liked songs, top tracks — plays in the active slot.</p>' +
        '<div class="menu-group-label">Playlists</div><div class="ev-list" id="spPl"><div class="ms-empty">Loading…</div></div>' +
        '<div class="menu-group-label">Liked songs</div><div class="ev-list" id="spLiked"><div class="ms-empty">Loading…</div></div>' +
        '<div class="actions"><button type="button" class="primary" id="spLibClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#spLibClose').addEventListener('click', () => bd.remove());
      const row = (name, sub, url) =>
        '<div class="tg-row"><b>' + escHtml(String(name || '').slice(0, 60)) + '</b><em>' + escHtml(String(sub || '').slice(0, 50)) + '</em><span class="tg-sp"></span><button type="button" data-u="' + escHtml(url || '') + '">▶</button></div>';
      const wire = (box) => {
        box.querySelectorAll('button[data-u]').forEach((b) => b.addEventListener('click', () => { deckSpOpenUrl(b.dataset.u); }));
      };
      try {
        const pl = await deckSpApi('GET', '/v1/me/playlists?limit=20');
        const box = bd.querySelector('#spPl');
        if (!box.isConnected) return true;
        const items = (pl && pl.ok && pl.data && pl.data.items) || [];
        box.innerHTML = items.length ? items.map(p => row(p.name, ((p.tracks && p.tracks.total) || '?') + ((p.tracks && p.tracks.total) === 1 ? ' track' : ' tracks'), (p.external_urls && p.external_urls.spotify) || '')).join('') : '<div class="ms-empty">' + escHtml((pl && pl.error) || 'No playlists (connect Spotify in Settings).') + '</div>';
        wire(box);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:154', e); }
      try {
        const liked = await deckSpApi('GET', '/v1/me/tracks?limit=15');
        const box = bd.querySelector('#spLiked');
        if (!box.isConnected) return true;
        const items = (liked && liked.ok && liked.data && liked.data.items) || [];
        box.innerHTML = items.length ? items.map(it => row((it.track && it.track.name) || '', (it.track && it.track.artists && it.track.artists.map(a => a.name).join(', ')) || '', (it.track && it.track.external_urls && it.track.external_urls.spotify) || '')).join('') : '<div class="ms-empty">' + escHtml((liked && liked.error) || 'No liked songs yet.') + '</div>';
        wire(box);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:162', e); }
      return true;
    } catch (e) { return false; }
  }
  try {
    deckPaletteExtra.push(
      { label: 'Mentions feed: every match, every chat…', run: () => deckMentionsFeed(), icon: 'bell', hay: 'mentions feed keywords matches all chats' },
      { label: 'Spotify library: playlists, liked songs…', run: () => deckSpBrowse(), icon: 'music', hay: 'spotify library playlists liked songs browse' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:171', e); }
  try {
    Object.assign(window.__deck25, {
      mentionsFeed: () => deckMentionsFeed(), spBrowse: () => deckSpBrowse()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('151-chat-home:176', e); }
