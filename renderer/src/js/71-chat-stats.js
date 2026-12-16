  (function(run){if(DeckPanelRuntime.panel)DeckStartup.register("chat-statistics",run);else run();})(function(){
  // ═══ Chat stats per stream ═══
  // Top chatters, emote leaderboard and a messages/minute graph, read from
  // the same stores the timeline uses (live readers + VOD replay). Opened
  // from the chat header (this slot) — pure aggregation (tested).
  function csSlot() {
    try {
      if (typeof activeChatTab === 'number' && slots[activeChatTab]) return activeChatTab;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('71-chat-stats:8', e); }
    return activeSlot;
  }
  function csMessages(i) {
    const out = [];
    try {
      const st = (typeof DECK_LC !== 'undefined' && DECK_LC[i]) || null;
      if (st && st.msgs) st.msgs.forEach(m => out.push({ user: m.user || '?', text: m.text || '', at: m.arrived || Date.now(), tw: m._tw || null, ye: m._ye || null }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('71-chat-stats:16', e); }
    try {
      const s = slots[i];
      if (s && typeof vodChatState !== 'undefined' && vodChatState[i] && vodChatState[i].msgs) {
        vodChatState[i].msgs.forEach(m => out.push({ user: m.user || '?', text: m.text || '', at: Date.now(), t: m.t || 0, tw: null, ye: null }));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('71-chat-stats:22', e); }
    return out;
  }
  // Pure (tested): msgs [{user, text, tw}] + emote name→url map → leaders.
  function csAggregate(msgs, emotes) {
    const users = {}, ems = {};
    const ecount = (name, url) => { const k = name; ems[k] = ems[k] || { n: 0, url: url || null }; ems[k].n++; };
    (msgs || []).forEach(m => {
      const u = String(m.user || '?');
      users[u] = (users[u] || 0) + 1;
      const tw = m.tw || {};
      Object.keys(tw).forEach(id => ecount(tw[id], 'https://static-cdn.jtvnw.net/emoticons/v2/' + id + '/default/dark/1.0'));
      String(m.text || '').split(/\s+/).forEach(tok => {
        if (!tok) return;
        let base = tok;
        if (base.length > 2 && base.charAt(0) === ':' && base.charAt(base.length - 1) === ':') base = base.slice(1, -1);
        const hit = emotes && (emotes[tok] || emotes[base]);
        if (hit) ecount(base, typeof hit === 'string' ? hit : null);
        const km = /^\[emote:(\d+)(?::([^\]]+)|([A-Za-z_][^\]]*))?\]/.exec(tok);
        if (km) ecount(km[2] || km[3] || km[1], 'https://files.kick.com/emotes/' + km[1] + '/fullsize');
      });
    });
    const top = (o, k) => Object.keys(o).map(name => ({ name, n: o[name].n != null ? o[name].n : o[name], url: o[name].url || null })).sort((a, b) => b.n - a.n).slice(0, k || 10);
    return { topChatters: top(users, 10).map(x => ({ name: x.name, n: x.n })), topEmotes: top(ems, 12), total: (msgs || []).length };
  }
  // Per-minute message counts, oldest→newest, last 30 min (or fewer).
  function csRate(msgs, now) {
    now = now || Date.now();
    const out = new Array(30).fill(0);
    (msgs || []).forEach(m => {
      const age = Math.floor((now - (+m.at || now)) / 60000);
      if (age >= 0 && age < 30) out[29 - age]++;
    });
    return out;
  }
  function csOpen() {
    const i = csSlot(), s = slots[i];
    if (!s) { errorLine.textContent = 'No chat loaded here.'; return null; }
    const msgs = csMessages(i);
    let emotes = {};
    try { emotes = (typeof deckSlotEmotes === 'function') ? (deckSlotEmotes(i) || {}) : {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('71-chat-stats:62', e); }
    const agg = csAggregate(msgs, emotes);
    const rate = csRate(msgs);
    const max = Math.max.apply(null, [1].concat(rate));
    const bd = msModal('csModal', '<h2>Chat stats — slot ' + (i + 1) + '</h2>' +
      '<p class="hint">' + agg.total + ' messages read.</p>' +
      '<div class="menu-group-label">Messages / minute (last 30 min)</div><div class="cat-rate" id="csRate">' + rate.map(n => '<span style="height:' + Math.max(6, Math.round(n / max * 100)) + '%" title="' + n + '/min"></span>').join('') + '</div>' +
      '<div class="menu-group-label">Top chatters</div><div class="ev-list" id="csUsers"></div>' +
      '<div class="menu-group-label">Top emotes</div><div class="ew-grid" id="csEmotes" style="max-height:180px;overflow:auto"></div>' +
      '<div class="actions"><button type="button" class="primary" id="csClose">Close</button></div>', 'ms-modal');
    bd.querySelector('#csUsers').innerHTML = agg.topChatters.length ? agg.topChatters.map(u => '<div class="lp-series-row"><span class="lp-m"></span><span class="lp-s">' + Number(u.n) + '</span></div>').join('') : '<div class="ms-empty">Nobody yet.</div>';
    bd.querySelectorAll('#csUsers .lp-m').forEach((el, j) => { el.textContent = agg.topChatters[j].name; });
    bd.querySelector('#csEmotes').innerHTML = agg.topEmotes.length ? agg.topEmotes.map(x => '<div class="ew-cell" title="' + escHtml(String(x.name)) + ' ×' + x.n + '">' + (x.url ? '<img loading="lazy" alt="" src="' + escHtml(String(x.url)) + '">' : '<span></span>') + '<em>×' + x.n + '</em></div>').join('') : '<div class="ms-empty">No emotes yet.</div>';
    bd.querySelector('#csClose').addEventListener('click', () => bd.remove());
    return bd;
  }
  (function() {
    try {
      // 📊 button next to the chat-pro tools (and palette entry).
      const bar = document.querySelector('#chatPro .cp-tools');
      if (bar && !bar.querySelector('[data-a="stats"]')) {
        const b = document.createElement('button');
        b.type = 'button'; b.dataset.a = 'stats'; b.innerHTML = deckIcon('chart');
        b.title = 'Chat stats for this chat: top chatters, emotes, rate';
        b.addEventListener('click', (e) => { e.stopPropagation(); csOpen(); });
        bar.appendChild(b);
      }
      deckPaletteExtra.push({ label: 'Chat stats for this chat…', run: () => csOpen(), hay: 'chat stats top chatter emote rate graph' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('71-chat-stats:90', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      chatAgg: (msgs, em) => csAggregate(msgs, em),
      chatRate: (msgs, now) => csRate(msgs, now),
      chatMsgs: (i) => csMessages(i == null ? csSlot() : i).length,
      chatStats: () => { csOpen(); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('71-chat-stats:99', e); }

  });
