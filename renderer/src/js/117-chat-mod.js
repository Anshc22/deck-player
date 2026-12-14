  // ═══ Chat user cards + Twitch moderation + chat delay + event cards ═══
  // Clicking a chatter opens a card: session history, note, follow state,
  // and (Twitch, when connected) timeout / ban / unban / warn / delete /
  // slow-mode. Replies render threaded with jump-to-parent; USERNOTICE
  // events (raids, subs, gifts, announcements) render as live cards, and
  // active polls / predictions / hype trains show as a strip above chat.
  function deckChatDelayMs() {
    try {
      const s = parseFloat(localStorage.getItem('deck_chat_delay_s'));
      if (isFinite(s) && s > 0) return Math.min(300000, Math.round(s * 1000));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:11', e); }
    return 0;
  }
  function deckModCall(p) {
    if (p && p.platform === 'kick') {
      return (window.deck && window.deck.kickMod)
        ? window.deck.kickMod(p)
        : Promise.resolve({ ok: false, error: 'Restart Deck to moderate Kick (new bridge).' });
    }
    return (window.deck && window.deck.twitchMod)
      ? window.deck.twitchMod(p)
      : Promise.resolve({ ok: false, error: 'Restart Deck to moderate (new bridge).' });
  }
  async function deckMod(action, o) {
    o = o || {};
    const platLabel = o.platform === 'kick' ? 'Kick' : 'Twitch';
    try { errorLine.textContent = 'Moderating on ' + platLabel + '…'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:21', e); }
    let r = null;
    try { r = await deckModCall(Object.assign({ action }, o)); }
    catch (e) { r = { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
    if (r && r.ok) {
      try { errorLine.textContent = 'Done (' + action + ').'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:26', e); }
      return true;
    }
    try {
      errorLine.textContent = (r && r.needAuth)
        ? (platLabel + ' refused — reconnect ' + platLabel + ' with moderation permission, then retry.')
        : ('Moderation failed: ' + ((r && r.error) || 'unknown'));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:33', e); }
    return false;
  }
  function deckCardHistory(si, user) {
    const out = [];
    try {
      const st = (typeof DECK_LC !== 'undefined' && DECK_LC) ? DECK_LC[si] : null;
      const want = String(user || '').toLowerCase();
      ((st && st.msgs) || []).forEach(m => {
        if (String(m.user || '').toLowerCase() === want) out.push(m);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:44', e); }
    return out.slice(-8).reverse();
  }
  function deckCardFollowBtn(slotUrl, box) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Follow / unfollow channel…';
    b.title = 'Shows follow state, then follows or unfollows';
    b.addEventListener('click', () => { try { deckFollowFlow(slotUrl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:52', e); } });
    box.appendChild(b);
  }
  async function deckUserCard(si, user, msgId) {
    try {
      user = String(user || '').trim();
      if (!user) return false;
      const s = (typeof slots !== 'undefined' && slots) ? slots[si] : null;
      const kind = (s && s.parsed && s.parsed.kind) || '';
      const isTwitch = kind === 'twitch' && s.parsed.channel;
      const isKick = (kind === 'kick' || kind === 'kick-vod') && s.parsed.channel;
      const canMod = isTwitch || isKick;
      const modPlat = isKick ? 'kick' : 'twitch';
      const modPlatLabel = isKick ? 'Kick' : 'Twitch';
      const channel = canMod ? s.parsed.channel : '';
      const hist = deckCardHistory(si, user);
      const first = hist.length ? hist[hist.length - 1] : null;
      let note = '';
      try {
        const k = chunKey(si, user);
        const m = chunAll()[k];
        if (m && m.note) note = m.note;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:70', e); }
      let connected = false;
      try {
        if (window.deck && window.deck.getOAuthStatus) {
          const st = await window.deck.getOAuthStatus();
          connected = !!(st && (isKick ? st.kick : st.twitch));
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:77', e); }
      const bd = msModal('ucardModal',
        '<h2></h2><div class="uc-meta"></div>' +
        '<div class="menu-group-label">Recent messages (' + hist.length + ' this session)</div>' +
        '<div class="ev-list uc-hist"></div>' +
        '<div class="menu-group-label">Note</div><div class="row"><span class="uc-note"></span><button type="button" id="ucNoteEdit">Edit note</button></div>' +
        '<div class="menu-group-label">Channel</div><div class="row" id="ucFollowRow"></div>' +
        (canMod ? '<div class="menu-group-label">Moderate' + (connected ? '' : ' (connect ' + modPlatLabel + ' first)') + '</div><div class="row uc-mod" id="ucModRow" style="flex-wrap:wrap"></div>' : '') +
        '<div class="actions"><button type="button" class="primary" id="ucClose">Done</button></div>', 'ms-modal');
      bd.querySelector('h2').textContent = user;
      const meta = bd.querySelector('.uc-meta');
      try {
        meta.textContent = (canMod ? modPlatLabel + ' · #' + channel : (kind || 'chat')) +
          (first && first.arrived ? ' · first seen ' + deckTime(new Date(first.arrived)) : '');
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:91', e); }
      const hb = bd.querySelector('.uc-hist');
      hb.innerHTML = hist.length ? '' : '<div class="ms-empty">No messages from them in this session.</div>';
      hist.forEach(m => {
        const d = document.createElement('div');
        d.className = 'nch-row';
        const t = document.createElement('em');
        t.className = 'lp-s';
        try { t.textContent = m.arrived ? deckTime(new Date(m.arrived)) : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:99', e); }
        const tx = document.createElement('b');
        tx.textContent = String(m.text || '').slice(0, 140);
        d.appendChild(t); d.appendChild(tx);
        hb.appendChild(d);
      });
      const noteEl = bd.querySelector('.uc-note');
      noteEl.textContent = note || '—';
      bd.querySelector('#ucNoteEdit').addEventListener('click', async () => {
        try { await chunEdit(si, user); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:108', e); }
        let n2 = '';
        try { const m2 = chunAll()[chunKey(si, user)]; if (m2 && m2.note) n2 = m2.note; } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:110', e); }
        noteEl.textContent = n2 || '—';
      });
      try { if (s && s.url) deckCardFollowBtn(s.url, bd.querySelector('#ucFollowRow')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:113', e); }
      if (canMod) {
        const row = bd.querySelector('#ucModRow');
        const mk = (label, title, fn, allowWhenDisconnected) => {
          const b = document.createElement('button');
          b.type = 'button'; b.textContent = label; b.title = title || label;
          if (!connected && !allowWhenDisconnected) b.disabled = true;
          b.addEventListener('click', async () => {
            b.disabled = true;
            try { await fn(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:122', e); }
            b.disabled = (!connected && !allowWhenDisconnected) ? true : false;
            try { deckUserCardRefresh(si, user, msgId); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:124', e); }
          });
          row.appendChild(b);
          return b;
        };
        const dropUserRows = () => {
          try {
            const st = (typeof DECK_LC !== 'undefined' && DECK_LC) ? DECK_LC[si] : null;
            if (st) {
              const want = user.toLowerCase();
              st.msgs = (st.msgs || []).filter(x => String(x.user || '').toLowerCase() !== want);
              renderMergedChat();
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:137', e); }
        };
        mk('Timeout 1m', 'Time out for 60 seconds', () => deckMod('timeout', { platform: modPlat, channel, user, duration: 60 }).then(ok => { if (ok) dropUserRows(); }));
        mk('Timeout 10m', 'Time out for 10 minutes', () => deckMod('timeout', { platform: modPlat, channel, user, duration: 600 }).then(ok => { if (ok) dropUserRows(); }));
        mk('Ban', 'Ban from the channel', async () => {
          let go = true;
          try { go = await deckConfirm('Ban ' + user + '?', 'They cannot chat until unbanned.', 'Ban'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:143', e); }
          if (go) deckMod('ban', { platform: modPlat, channel, user }).then(ok => { if (ok) dropUserRows(); });
        });
        mk('Unban', 'Lift ban / timeout', () => deckMod('unban', { platform: modPlat, channel, user }));
        if (isTwitch) mk('Warn', 'Send an official warning', () => deckMod('warn', { platform: modPlat, channel, user }));
        if (msgId) mk('Delete msg', 'Delete this message', () => deckMod('delete', { platform: modPlat, channel, user, messageId: msgId }).then(ok => {
          if (ok) {
            try {
              const st = (typeof DECK_LC !== 'undefined' && DECK_LC) ? DECK_LC[si] : null;
              if (st) st.msgs = (st.msgs || []).filter(x => x.id !== msgId);
              const box = document.getElementById('vodMerged');
              const rowEl = box && box.querySelector('[data-k="' + si + '|' + msgId + '"]');
              if (rowEl) rowEl.remove(); else renderMergedChat();
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:156', e); }
          }
        }));
        if (isTwitch) {
          mk('Slow 10s', 'Slow mode, 10 seconds between messages', () => deckMod('slow', { platform: modPlat, channel, seconds: 10 }));
          mk('Slow off', 'Turn slow mode off', () => deckMod('slow', { platform: modPlat, channel, seconds: null }));
        }
        if (isKick && window.deck && window.deck.startKickOAuth) {
          mk('Authorize mod scope…', 'Connect/reconnect Kick with moderation:ban permission', () => window.deck.startKickOAuth({ mod: true }), true);
        }
      }
      bd.querySelector('#ucClose').addEventListener('click', () => bd.remove());
      return true;
    } catch (e) { return false; }
  }
  function deckUserCardRefresh(si, user, msgId) {
    try {
      const bd = document.getElementById('ucardModal');
      if (bd) bd.remove();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:170', e); }
    try { deckUserCard(si, user, msgId); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:171', e); }
  }
  // Reply jump: parent preview → scroll the parent row into view + flash.
  document.addEventListener('click', (e) => {
    try {
      const r = e.target && e.target.closest ? e.target.closest('.vc-reply') : null;
      if (!r || !r.dataset.mid) return;
      e.stopPropagation();
      const mid = r.dataset.mid;
      const box = document.getElementById('vodMerged') || document.getElementById('chatBody');
      if (!box) return;
      let hit = null;
      const rows = box.querySelectorAll('[data-k]');
      for (let k = 0; k < rows.length; k++) {
        const kk = rows[k].dataset.k || '';
        if (kk.split('|').slice(1).join('|') === mid) { hit = rows[k]; break; }
      }
      if (!hit) { try { errorLine.textContent = 'Parent message already scrolled away.'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:188', err); } return; }
      try { hit.scrollIntoView({ block: 'center' }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:189', err); }
      try {
        hit.classList.add('vc-flash');
        setTimeout(() => { try { hit.classList.remove('vc-flash'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:192', err); } }, 1600);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:193', err); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:194', e); }
  });
  // ——— Live event cards: active polls / predictions / hype per Twitch slot ———
  // (EV lives in the events part; same scope, initialized before this runs.)
  try { EV.liveCards = EV.liveCards || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:198', e); }
  async function deckEvCardsTick() {
    try {
      if (!document.getElementById('vodMerged')) return;
      if (!window.deck || !window.deck.twitchChannelEvents) return;
      const targets = [];
      for (let i = 0; i < (typeof MAX_SLOTS !== 'undefined' ? MAX_SLOTS : 9); i++) {
        try {
          const s = slots[i];
          if (s && s.parsed && s.parsed.kind === 'twitch' && s.parsed.channel && deckLiveReadable(s)) targets.push({ i, ch: s.parsed.channel });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:208', e); }
      }
      let changed = false;
      for (const t of targets.slice(0, 4)) {
        try {
          const r = await window.deck.twitchChannelEvents(t.ch);
          const key = t.i + ':' + t.ch.toLowerCase();
          const sig = JSON.stringify(r && r.events ? Object.keys(r.events).map(k => {
            const e = r.events[k];
            return k + ':' + (e && e.ok ? ((e.data || []).length + ':' + JSON.stringify(e.data).length) : 'x');
          }) : null);
          if (EV.liveCards[key] !== sig) { EV.liveCards[key] = sig; EV['liveCardsData:' + key] = (r && r.events) || null; changed = true; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:220', e); }
      }
      if (changed) { try { renderMergedChat(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:222', e); } }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:223', e); }
  }
  setInterval(() => { try { deckEvCardsTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:225', e); } }, 60000);
  setTimeout(() => { try { deckEvCardsTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:226', e); } }, 15000);
  function deckEvStripHtml(slotList) {
    try {
      let html = '';
      (slotList || []).forEach(i => {
        let ch = '';
        try {
          const s = slots[i];
          if (s && s.parsed && s.parsed.kind === 'twitch' && s.parsed.channel) ch = s.parsed.channel;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:235', e); }
        if (!ch) return;
        const ev = EV['liveCardsData:' + i + ':' + ch.toLowerCase()];
        if (!ev) return;
        const cards = [];
        (ev.predictions && ev.predictions.ok ? (ev.predictions.data || []) : []).slice(0, 1).forEach(p => {
          const outs = (p.outcomes || []).map(o => escHtml(String(o.title || '')) + ' ' + Number(o.channel_points || 0).toLocaleString()).join(' · ');
          cards.push('<div class="vc-ev"><b>Prediction:</b> ' + escHtml(String(p.title || '').slice(0, 80)) + ' <span>' + outs + '</span> <em>' + escHtml(String(p.status || '')) + '</em></div>');
        });
        (ev.polls && ev.polls.ok ? (ev.polls.data || []) : []).slice(0, 1).forEach(p => {
          const chs = (p.choices || []).map(c => escHtml(String(c.title || '')) + ' ' + Number(c.votes || 0).toLocaleString()).join(' · ');
          cards.push('<div class="vc-ev"><b>Poll:</b> ' + escHtml(String(p.title || '').slice(0, 80)) + ' <span>' + chs + '</span></div>');
        });
        (ev.hype && ev.hype.ok ? (ev.hype.data || []) : []).slice(0, 1).forEach(h => {
          cards.push('<div class="vc-ev"><b>Hype train' + (h.level ? ' Lv' + h.level : '') + '</b> <span>' + Number(h.total || h.progress || 0).toLocaleString() + ' / ' + Number(h.goal || 0).toLocaleString() + '</span></div>');
        });
        if (cards.length) html += '<div class="vc-evs" data-slot="' + i + '">' + cards.join('') + '</div>';
      });
      return html;
    } catch (e) { return ''; }
  }
  function deckEvStripSig(slotList) {
    try {
      return (slotList || []).map(i => {
        let ch = '';
        try {
          const s = slots[i];
          if (s && s.parsed && s.parsed.kind === 'twitch' && s.parsed.channel) ch = s.parsed.channel;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:263', e); }
        return ch ? (EV.liveCards[i + ':' + ch.toLowerCase()] || '') : '';
      }).join('|');
    } catch (e) { return ''; }
  }
  // ——— Chat delay (sync chat to a delayed video source) ———
  function deckChatDelaySet(v) {
    try {
      if (v === null || v === undefined || v === '') { try { localStorage.removeItem('deck_chat_delay_s'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:271', e); } }
      else {
        const s = Math.max(0, Math.min(300, parseFloat(v) || 0));
        try { localStorage.setItem('deck_chat_delay_s', String(s)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:274', e); }
      }
      try { renderMergedChat(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:276', e); }
      return deckChatDelayMs();
    } catch (e) { return 0; }
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Chat user card: open for a chatter…', run: async () => { const u = await askText('Chatter name', ''); if (u) deckUserCard(activeSlot, u, ''); }, hay: 'chat user card chatter history moderate timeout ban' },
        { label: 'Chat delay (sync chat to delayed video)…', run: async () => {
          const cur = deckChatDelayMs() / 1000;
          const v = await askText('Delay live chat by seconds (0 = off)', String(cur), 'Hides each message until it is this old.');
          if (v == null) return;
          deckChatDelaySet(v);
          errorLine.textContent = deckChatDelayMs() ? ('Live chat delayed ' + (deckChatDelayMs() / 1000) + 's.') : 'Chat delay off.';
        }, hay: 'chat delay sync offset behind video latency' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:292', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      userCard: (si, user, mid) => deckUserCard(si == null ? activeSlot : si, user, mid || ''),
      mod: (action, o) => deckMod(action, o),
      chatDelay: (v) => (v === undefined ? deckChatDelayMs() / 1000 : deckChatDelaySet(v) / 1000),
      evCards: () => { deckEvCardsTick(); return true; },
      evStrip: (slots_) => deckEvStripHtml(slots_),
      lcTestOpen: (si) => {
        try {
          const box = buildMergedChat([si]);
          document.getElementById('chatBody').appendChild(box);
          return true;
        } catch (e) { return false; }
      },
      lcTestInject: (si, msgs) => {
        try {
          let key = 'test';
          try { key = deckLcKey(slots[si]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:311', e); }
          const st = { key, msgs: [], ids: {}, status: 'live', err: '', plat: 'twitch', seen: Date.now(), lastRx: Date.now() };
          (msgs || []).forEach((m, k) => {
            const msg = Object.assign({ id: 't' + k, arrived: Date.now() }, m);
            st.msgs.push(msg);
            st.ids[msg.id] = 1;
          });
          DECK_LC[si] = st;
          renderMergedChat();
          return st.msgs.length;
        } catch (e) { return -1; }
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('117-chat-mod:324', e); }
