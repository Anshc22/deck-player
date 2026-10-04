  // ═══ Chat user notes ═══
  // Click any username in live or replay chat to attach a note ("mod here",
  // "spoilers!"). Notes show on hover and persist per channel+user.
  const CHUN_KEY = 'deck_chat_user_notes_v1';
  function chunAll() { try { return JSON.parse(localStorage.getItem(CHUN_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function chunKey(si, user) {
    try {
      const s = slots[si];
      const p = s && s.parsed;
      let scope = 'chat';
      if (p) {
        if ((p.kind === 'twitch' || p.kind === 'twitch-vod') && p.channel) scope = 'twitch:' + p.channel.toLowerCase();
        else if ((p.kind === 'kick' || p.kind === 'kick-vod') && p.channel) scope = 'kick:' + p.channel.toLowerCase();
        else if (p.kind === 'youtube' && p.id) scope = 'yt:' + p.id;
        else if (p.kind === 'youtube-channel') scope = 'ytch:' + (p.channelId || p.handle || p.id || '');
      }
      return scope + '|' + String(user || '').toLowerCase();
    } catch (e) { return 'chat|' + String(user || '').toLowerCase(); }
  }
  async function chunEdit(si, user) {
    try {
      const k = chunKey(si, user);
      const m = chunAll();
      const cur = (m[k] && m[k].note) || '';
      const v = await askText('Note for ' + user, cur, 'Shown on hover in chat. Empty clears it.');
      if (v == null) return false;
      if (String(v).trim()) m[k] = { note: String(v).slice(0, 200), ts: Date.now() };
      else delete m[k];
      try { localStorage.setItem(CHUN_KEY, JSON.stringify(m)); } catch (e) {}
      errorLine.textContent = String(v).trim() ? ('Noted for ' + user + '.') : ('Note cleared for ' + user + '.');
      return true;
    } catch (e) { return false; }
  }
  document.addEventListener('click', (e) => {
    try {
      const u = e.target && e.target.closest ? e.target.closest('.vc-u') : null;
      if (!u) return;
      const row = u.closest('[data-slot]');
      const si = row ? +row.dataset.slot : activeSlot;
      const user = u.textContent.trim();
      if (!user) return;
      e.stopPropagation();
      chunEdit(si, user);
    } catch (err) {}
  }, true);
  document.addEventListener('mouseover', (e) => {
    try {
      const u = e.target && e.target.closest ? e.target.closest('.vc-u') : null;
      if (!u || u.dataset.chun === '1') return;
      u.dataset.chun = '1';
      const row = u.closest('[data-slot]');
      const si = row ? +row.dataset.slot : activeSlot;
      const k = chunKey(si, u.textContent.trim());
      const n = chunAll()[k];
      if (n && n.note) {
        u.title = '📝 ' + n.note + ' (click to edit)';
        u.style.borderBottom = '1px dotted var(--focus)';
      } else u.title = 'Click to attach a note for ' + u.textContent.trim();
    } catch (err) {}
  }, true);
  // ═══ Replay match jumping (next/prev search hit seeks the video) ═══
  function replayJumpSlot() {
    try {
      const order = [activeSlot];
      for (let i = 0; i < MAX_SLOTS; i++) if (order.indexOf(i) < 0) order.push(i);
      for (const i of order) {
        const st = vodChatState[i];
        if (st && st.msgs && st.msgs.length) return i;
      }
    } catch (e) {}
    return -1;
  }
  function replayJump(dir) {
    try {
      const i = replayJumpSlot();
      if (i < 0) { errorLine.textContent = 'No chat replay loaded.'; return false; }
      const q = (typeof deckChatSearchQ === 'function') ? deckChatSearchQ() : '';
      const st = vodChatState[i];
      const pos = (typeof vodChatPos === 'function') ? vodChatPos(i) : 0;
      const pool = st.msgs.filter(m => !q || deckRowMatches(m, q));
      if (!pool.length) { errorLine.textContent = q ? 'No replay messages match.' : 'Replay is empty.'; return false; }
      let pick = null;
      if (dir > 0) {
        pick = pool.find(m => (m.t || 0) > (pos || 0) + 0.5) || pool[0];
      } else {
        const before = pool.filter(m => (m.t || 0) < (pos || 0) - 0.5);
        pick = before.length ? before[before.length - 1] : pool[pool.length - 1];
      }
      deckSeekSlot(i, Math.max(0, (pick.t || 0) - 1));
      errorLine.textContent = (q ? 'Match' : 'Message') + ' @ ' + fmtTime(pick.t || 0) + ' — ' + String(pick.user || '?') + ': ' + String(pick.text || '').slice(0, 60);
      return true;
    } catch (e) { return false; }
  }
  // ═══ Emote panel (click-to-copy from this chat's emote map) ═══
  function emotePanel(i) {
    try {
      if (typeof i !== 'number') {
        i = activeSlot;
        if (typeof deckSlotEmotes !== 'function') return false;
        const probe = deckSlotEmotes(i);
        if ((!probe || !Object.keys(probe).length)) {
          for (let k = 0; k < MAX_SLOTS; k++) {
            try { const m = deckSlotEmotes(k); if (m && Object.keys(m).length) { i = k; break; } } catch (e) {}
          }
        }
      }
      const map = deckSlotEmotes(i) || {};
      const codes = Object.keys(map).sort().slice(0, 300);
      if (!codes.length) { errorLine.textContent = 'No emotes cached for this chat yet.'; return false; }
      const bd = msModal('emoteModal', '<h2>Emotes · slot ' + (i + 1) + '</h2><p class="hint">Click to copy the code.</p>' +
        '<div class="ev-list" style="display:flex;flex-wrap:wrap;gap:6px;max-height:50vh;overflow:auto;">' +
        codes.map(c => '<button type="button" data-c="' + escHtml(c) + '" title="' + escHtml(c) + '" style="background:var(--bg-inset);border:1px solid var(--line);border-radius:6px;padding:4px;cursor:pointer;"><img alt="" loading="lazy" src="' + escHtml(map[c]) + '" style="height:28px;max-width:56px;object-fit:contain;display:block;"><small style="color:var(--text-dim);font-size:10.5px;">' + escHtml(c.slice(0, 14)) + '</small></button>').join('') +
        '</div><div class="actions"><button type="button" class="primary" id="emClose">Done</button></div>', 'ms-modal');
      bd.querySelector('#emClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
      bd.addEventListener('click', (e) => {
        const b = e.target.closest('[data-c]');
        if (!b) return;
        const code = b.dataset.c;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code);
          else if (typeof deckCopyUrl === 'function') deckCopyUrl(code);
          errorLine.textContent = 'Copied ' + code;
        } catch (err) {}
      });
      return true;
    } catch (e) { return false; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Chat replay: jump to next search match', run: () => replayJump(1), hay: 'chat replay search next match jump seek' },
        { label: 'Chat replay: jump to previous search match', run: () => replayJump(-1), hay: 'chat replay search previous match' },
        { label: 'Emotes for the active chat (click to copy)…', run: () => emotePanel(), hay: 'emotes emoji copy panel chat' },
        { label: 'Chat user notes…', run: async () => {
          const m = chunAll(), ks = Object.keys(m).sort((a, b) => (m[b].ts || 0) - (m[a].ts || 0));
          const bd = msModal('chunModal', '<h2>Chat user notes</h2>' +
            (ks.length ? ks.slice(0, 100).map(k => '<div class="nch-row" data-k="' + escHtml(k) + '"><span class="lp-m"></span><span class="tg-sp"></span><button type="button" data-a="del">×</button></div>').join('')
              : '<div class="ms-empty">None yet — click any username in chat.</div>') +
            '<div class="actions"><button type="button" class="primary" id="chunClose">Done</button></div>', 'ms-modal');
          bd.querySelectorAll('.nch-row .lp-m').forEach(el => {
            const k = el.closest('.nch-row').dataset.k;
            const parts = k.split('|');
            el.textContent = parts.slice(1).join('|') + ' @ ' + parts[0] + ' — ' + (m[k].note || '');
          });
          bd.querySelector('#chunClose').addEventListener('click', () => { try { bd.remove(); } catch (e) {} });
          bd.addEventListener('click', (e) => {
            const b = e.target.closest('[data-a="del"]');
            if (!b) return;
            const mm = chunAll(); delete mm[b.closest('.nch-row').dataset.k];
            try { localStorage.setItem(CHUN_KEY, JSON.stringify(mm)); } catch (e2) {}
            b.closest('.nch-row').remove();
          });
        }, hay: 'chat user notes people remember' }
      );
    } catch (e) {}
  })();
  try {
    window.__deck25 = Object.assign({}, window.__deck25, {
      chatNote: (si, user, note) => {
        const k = chunKey(si, user);
        const m = chunAll();
        if (note) m[k] = { note: String(note).slice(0, 200), ts: Date.now() };
        else delete m[k];
        try { localStorage.setItem(CHUN_KEY, JSON.stringify(m)); } catch (e) {}
        return k;
      },
      chatNotes: () => chunAll(),
      replayJump: (d) => replayJump(d < 0 ? -1 : 1),
      emotePanel: (i) => emotePanel(i)
    });
  } catch (e) {}
