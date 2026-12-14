  // Chat upgrades: 7TV/BTTV/FFZ inline everywhere, per-message + per-channel
  // translation, Twitch polls / predictions voting.
  // 1) Third-party emotes already resolve into deckSlotEmotes; make sure every
  // merged slot warms them (live + VOD) so inline images appear, not text.
  try {
    const __bmcUp = buildMergedChat;
    buildMergedChat = function(slotList) {
      try {
        (slotList || []).forEach((i) => {
          try { if (typeof ensureSlotChatAssets === 'function') ensureSlotChatAssets(i).then(() => { try { renderMergedChat(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:10', e); } }).catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:10', e); }
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:12', e); }
      return __bmcUp.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:15', e); }
  // 2) Translation: existing auto-translate is VOD-only + non-ASCII gated.
  // Add per-message toggle (click a message to translate it) and per-channel
  // auto-translate (remembers choice per channel key).
  function deckTrChanKey(i) {
    try {
      const s = slots[i];
      if (!s || !s.url) return null;
      if (typeof deckChannelOf === 'function') {
        const c = deckChannelOf(s.url);
        if (c && c.channel) return c.platform + ':' + String(c.channel).toLowerCase();
      }
      if (s.parsed && (s.parsed.kind === 'twitch' || s.parsed.kind === 'kick') && s.parsed.channel) return s.parsed.kind + ':' + String(s.parsed.channel).toLowerCase();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:28', e); }
    return null;
  }
  function deckTrChanAuto(i) {
    try {
      const k = deckTrChanKey(i);
      if (!k) return false;
      const m = JSON.parse(localStorage.getItem('deck_chat_tr_chan') || '{}') || {};
      return !!m[k];
    } catch (e) { return false; }
  }
  function deckTrChanSet(i, on) {
    try {
      const k = deckTrChanKey(i);
      if (!k) return;
      const m = JSON.parse(localStorage.getItem('deck_chat_tr_chan') || '{}') || {};
      if (on) m[k] = 1; else delete m[k];
      localStorage.setItem('deck_chat_tr_chan', JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:46', e); }
  }
  async function deckTrOne(text) {
    try {
      if (typeof deckTranslateText === 'function') {
        const r = await deckTranslateText(text, activeSlot);
        if (r) return r;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:54', e); }
    // Fallback through the same language-aware Google path.
    try {
      if (typeof deckTranslateGoogle === 'function') {
        const r = await deckTranslateGoogle(text);
        if (r) return r;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:61', e); }
    return null;
  }
  try {
    document.addEventListener('click', async (e) => {
      try {
        const b = e.target && e.target.closest ? e.target.closest('[data-tr-msg]') : null;
        if (!b) return;
        e.stopPropagation();
        const row = b.closest ? b.closest('.vc-row') : null;
        const orig = b.dataset.orig || '';
        if (b.dataset.on === '1') {
          b.dataset.on = '';
          if (row) { const t = row.querySelector('.vc-tr'); if (t) t.remove(); }
          b.textContent = 'Translate';
          return;
        }
        b.textContent = '…';
        const t = await deckTrOne(orig);
        b.dataset.on = '1';
        b.textContent = 'Hide';
        if (row && t && !row.querySelector('.vc-tr')) {
          const d = document.createElement('div');
          d.className = 'vc-tr';
          d.textContent = t;
          row.appendChild(d);
        } else if (!t) { b.textContent = 'Translate'; b.dataset.on = ''; }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:88', err); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:90', e); }
  try {
    const __richTr = deckRichMsg;
    deckRichMsg = function(m, slotIdx) {
      const html = __richTr.apply(this, arguments);
      try {
        const auto = (typeof deckTranslateOn === 'function' && deckTranslateOn()) || deckTrChanAuto(slotIdx);
        const txt = String((m && m.text) || '');
        if (!txt || txt.length < 2) return html;
        if (m && m._trDone) {
          return html + '<div class="vc-tr">' + escHtml(m._trDone) + '</div><button type="button" class="vc-tr-btn" data-tr-msg data-on="1" data-orig="' + escHtml(txt).replace(/"/g, '&quot;') + '">Hide</button>';
        }
        if (auto && m && !m._trPending) {
          m._trPending = true;
          deckTrOne(txt).then((t) => {
            try {
              m._trPending = false;
              if (!t || t === txt) return;
              m._trDone = t;
              if (typeof renderMergedChat === 'function') renderMergedChat();
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:106', e); }
          }).catch(() => { if (m) m._trPending = false; });
        }
        return html + '<button type="button" class="vc-tr-btn" data-tr-msg data-orig="' + escHtml(txt).replace(/"/g, '&quot;') + '">Translate</button>';
      } catch (e) { return html; }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:113', e); }
  // 3) Polls + predictions voting UI in the chat panel strip.
  async function deckPollVote(kind, bid, id, choiceId, points) {
    try {
      if (!window.deck || !window.deck.twitchVote) { errorLine.textContent = 'Restart Deck to vote (new bridge).'; return false; }
      errorLine.textContent = 'Voting…';
      const r = await window.deck.twitchVote({ kind, broadcasterId: bid, id, choiceId, points });
      errorLine.textContent = (r && r.ok) ? 'Vote counted ✓.' : ('Vote failed: ' + ((r && r.error) || '?'));
      try { if (typeof deckEvCardsTick === 'function') deckEvCardsTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:121', e); }
      return !!(r && r.ok);
    } catch (e) { return false; }
  }
  try {
    const __evStrip = deckEvStripHtml;
    deckEvStripHtml = function(slotList) {
      let html = '';
      try { html = __evStrip.apply(this, arguments) || ''; } catch (e) { html = ''; }
      try {
        const extra = [];
        (slotList || []).forEach((i) => {
          let ch = '';
          try { const s = slots[i]; if (s && s.parsed && s.parsed.kind === 'twitch' && s.parsed.channel) ch = s.parsed.channel; } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:134', e); }
          if (!ch) return;
          let ev = null;
          try { ev = EV['liveCardsData:' + i + ':' + ch.toLowerCase()]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:137', e); }
          if (!ev) return;
          const bids = [];
          const addVotes = (list, kind) => {
            (list || []).slice(0, 1).forEach((p) => {
              if (!p || String(p.status || '').toUpperCase() !== 'ACTIVE') return;
              const bid = p.broadcaster_id || p.broadcasterId || '';
              const btns = ((kind === 'poll' ? p.choices : p.outcomes) || []).slice(0, 5).map((c, k) =>
                '<button type="button" data-vote="' + kind + '" data-bid="' + escHtml(bid) + '" data-pid="' + escHtml(p.id) + '" data-cid="' + escHtml(c.id) + '">' + escHtml(String(c.title || ('Choice ' + (k + 1))).slice(0, 24)) + '</button>').join('');
              if (btns) bids.push('<div class="vc-vote" data-slot="' + i + '"><span>' + (kind === 'poll' ? 'Vote' : 'Predict') + ':</span>' + btns + (kind === 'prediction' ? '<input type="number" class="vc-vote-pts" value="100" min="10" max="2000000" title="Channel points">' : '') + '</div>');
            });
          };
          try { addVotes(ev.polls && ev.polls.ok ? ev.polls.data : [], 'poll'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:149', e); }
          try { addVotes(ev.predictions && ev.predictions.ok ? ev.predictions.data : [], 'prediction'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:150', e); }
          if (bids.length) extra.push('<div class="vc-evs" data-slot="' + i + '">' + bids.join('') + '</div>');
        });
        if (extra.length) {
          if (html.indexOf('vc-evs') >= 0) html += extra.join('');
          else html = '<div>' + extra.join('') + '</div>' + html;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:157', e); }
      return html;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:160', e); }
  try {
    document.addEventListener('click', (e) => {
      try {
        const b = e.target && e.target.closest ? e.target.closest('[data-vote]') : null;
        if (!b) return;
        e.stopPropagation();
        const wrap = b.closest ? b.closest('.vc-vote') : null;
        const pts = wrap ? parseInt((wrap.querySelector('.vc-vote-pts') || {}).value || '100', 10) : 100;
        deckPollVote(b.dataset.vote, b.dataset.bid, b.dataset.pid, b.dataset.cid, pts);
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:170', err); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:172', e); }
  try {
    if (typeof deckPaletteExtra !== 'undefined' && deckPaletteExtra) {
      deckPaletteExtra.push(
        { label: 'Chat: auto-translate this channel on / off', run: () => { try { const on = !deckTrChanAuto(activeSlot); deckTrChanSet(activeSlot, on); errorLine.textContent = 'Auto-translate for this channel ' + (on ? 'on.' : 'off.'); if (typeof renderMergedChat === 'function') renderMergedChat(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:176', e); } }, hay: 'translate channel auto language' },
        { label: 'Twitch: refresh polls + predictions', run: () => { try { if (typeof deckEvCardsTick === 'function') deckEvCardsTick(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:177', e); } }, hay: 'poll prediction vote refresh twitch' }
      );
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:180', e); }
  try {
    Object.assign(window.__deck25, {
      trChanAuto: (i) => deckTrChanAuto(typeof i === 'number' ? i : activeSlot),
      trChanSet: (i, on) => { deckTrChanSet(typeof i === 'number' ? i : activeSlot, on === undefined ? true : !!on); return true; },
      pollVote: (k, bid, pid, cid, pts) => deckPollVote(k, bid, pid, cid, pts)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('132-chat-upgrades:187', e); }
