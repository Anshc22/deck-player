  // ——— Per-slot view / viewer stats ———
  // Live streams show concurrent viewers; VODs and regular videos show total
  // views. Populated from yt-video-details (works key-free too).
  var deckViewStats = {};
  function deckSlotStatsText(i) {
    try {
      var s = slots[i];
      if (!s) return null;
      var st = (typeof liveStatus !== 'undefined') ? liveStatus[s.url] : null;
      var meta = (typeof liveMeta !== 'undefined' && liveMeta[s.url]) || {};
      if (st === 'on' && meta.viewers != null) return { text: deckCompactViewers(meta.viewers) + ' watching', live: true };
      var vs = deckViewStats[s.url];
      if (!vs || !vs.live) {
        try { var info = deckVinfoGet(s.url); if (info.live !== true && info.views != null) return { text: deckCompactViewers(info.views) + ' views', live: false }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:14', e); }
      }
      if (vs) {
        if (vs.live && vs.viewers != null) return { text: deckCompactViewers(vs.viewers) + ' watching', live: true };
        if (!vs.live && vs.views != null) return { text: deckCompactViewers(vs.views) + ' views', live: false };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:20', e); }
    return null;
  }
  function deckSlotStatsPaint() {
    try {
      for (var i = 0; i < MAX_SLOTS; i++) {
        var fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
        if (!fr) continue;
        var el = fr.querySelector('.slot-stats');
        if (!el) {
          el = document.createElement('span');
          el.className = 'slot-stats';
          fr.appendChild(el);
        }
        var r = deckSlotStatsText(i);
        var text=r?r.text:'';if(el.textContent!==text)el.textContent=text;
        el.classList.toggle('show', !!r);
        el.classList.toggle('live', !!(r && r.live));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:39', e); }
  }
  async function deckSlotStatsFetch(i) {
    try {
      var s = slots[i];
      if (!s || !s.parsed || !window.deck || !window.deck.ytVideoDetails) return;
      var k = s.parsed.kind;
      if (k !== 'youtube' && k !== 'youtube-channel') return;
      var id = s.parsed.id;
      if (!id) return;
      var url = s.url, now = Date.now();
      var cur = deckViewStats[url];
      // A cached entry with neither views nor viewers is a failed lookup —
      // never treat it as fresh, or the pill stays hidden for 10 minutes.
      var curUsable = !!(cur && (cur.views != null || cur.viewers != null));
      if (curUsable && now - cur.at < (cur.live ? 30000 : 600000)) return;
      var d = await window.deck.ytVideoDetails(id);
      if (!d || !d.ok) return;
      if (!slots[i] || slots[i].url !== url) return;
      var hasData = (d.viewCount != null || d.viewers != null);
      deckViewStats[url] = {
        views: (d.viewCount != null ? d.viewCount : null),
        viewers: (d.viewers != null ? d.viewers : null),
        live: !!d.live, at: hasData ? now : 0
      };
      try { deckVinfoSet(url, { views: d.viewCount, viewsAt: now, live: !!d.live, viewers: d.viewers }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:64', e); }
      deckSlotStatsPaint();
      try { deckChatViewerPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:66', e); }
      // No numbers yet (page parse missed): retry soon instead of waiting a
      // full minute, like the other slot buttons that always appear.
      if (!hasData) setTimeout(() => { try { deckSlotStatsFetch(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:69', e); } }, 15000);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:70', e); }
  }
  function deckSlotStatsRefreshAll() {
    for (var i = 0; i < MAX_SLOTS; i++) { try { deckSlotStatsFetch(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:73', e); } }
    deckSlotStatsPaint();
  }
  setInterval(function() { try { deckSlotStatsRefreshAll(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:76', e); } }, 60000);
  // Viewer count in the chat header ("Search chats…" row) when the active
  // chat's channel is live. Painted on every chat refresh + live update.
  function deckChatViewerPaint() {
    try {
      const cs = document.getElementById('chatSearch');
      if (!cs || !cs.parentElement) return;
      let el = document.getElementById('chatViewerCount');
      if (!el) {
        el = document.createElement('span');
        el.id = 'chatViewerCount';
        el.className = 'chat-search-count';
        cs.parentElement.insertBefore(el, cs.nextSibling);
      }
      let viewers = null, views = null;
      try {
        const si = (typeof activeChatTab === 'number') ? activeChatTab : -1;
        const s = (si >= 0 && slots[si]) ? slots[si] : null;
        if (s && typeof liveStatus !== 'undefined' && liveStatus[s.url] === 'on' &&
            typeof liveMeta !== 'undefined' && liveMeta[s.url] != null) {
          viewers = liveMeta[s.url].viewers;
        }
        if (s && viewers == null) {
          const vs = (typeof deckViewStats !== 'undefined') ? deckViewStats[s.url] : null;
          if (vs) {
            if (vs.live && vs.viewers != null) viewers = vs.viewers;
            else if (!vs.live && vs.views != null) views = vs.views;
          } else {
            try { if (typeof deckSlotStatsFetch === 'function') deckSlotStatsFetch(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:104', e); }
          }
        }
        // Kick / Twitch / YouTube through the shared live-viewer lookup, so a
        // loaded channel counts even when it is not a favorite (Twitch still
        // needs the Client-ID from Settings).
        if (s && viewers == null) {
          const vv = deckVVValue(s.url);
          if (vv != null) viewers = vv;
          else deckVVRequest(s.url, s.label);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:115', e); }
      // Per-chat chips: every chat tab whose stream is live shows its own count
      // (the header chip above only covers the active tab).
      try {
        document.querySelectorAll('#chatTabs .chat-tab[data-slot]').forEach(tab => {
          const si = parseInt(tab.getAttribute('data-slot'), 10);
          const s = (si >= 0 && slots[si]) ? slots[si] : null;
          if (!s) return;
          let chip = tab.querySelector('.tab-viewers');
          const v = deckVVValue(s.url);
          if (v == null) {
            if (chip) chip.remove();
            deckVVRequest(s.url, s.label);
            return;
          }
          if (!chip) {
            chip = document.createElement('span');
            chip.className = 'tab-viewers';
            tab.appendChild(chip);
          }
          chip.textContent = deckVVBadge(v);
          chip.title = deckCompactViewers(v) + ' watching now';
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:138', e); }
      if (viewers != null && isFinite(+viewers)) {
        el.textContent = deckCompactViewers(+viewers) + ' watching';
        el.style.display = '';
      } else if (views != null && isFinite(+views)) {
        el.textContent = deckCompactViewers(+views) + ' views';
        el.style.display = '';
      } else {
        el.style.display = 'none';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:148', e); }
  }
  const __refreshChatsViewer = refreshChats;
  refreshChats = function() {
    __refreshChatsViewer();
    try { deckChatViewerPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:153', e); }
  };
  function deckChatSearchSummary() {
    try {
      const q = deckChatSearchQ();
      const hits = deckChatAllMatches(q);
      const total = hits.reduce((a, h) => a + h.n, 0);
      let el = document.getElementById('chatSearchCount');
      if (q && total) {
        if (!el) {
          el = document.createElement('span');
          el.id = 'chatSearchCount';
          el.className = 'chat-search-count';
          const cs = document.getElementById('chatSearch');
          if (cs && cs.parentElement) cs.parentElement.insertBefore(el, cs.nextSibling);
        }
        el.textContent = total + ' hit' + (total === 1 ? '' : 's') + ' (' + hits.map(h => 'S' + (h.slot + 1) + ':' + h.n).join(' ') + ')';
        el.style.display = '';
      } else if (el) {
        el.style.display = 'none';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:174', e); }
  }
  function deckChatSearchJump() {
    try {
      const q = deckChatSearchQ();
      const hits = deckChatAllMatches(q);
      if (!hits.length) { errorLine.textContent = 'No chat messages match.'; return; }
      const h = hits[0];
      activeChatTab = h.slot;
      try { refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:183', e); }
      setTimeout(() => {
        try {
          const list = document.querySelector('.vod-chat[data-slot="' + h.slot + '"] .vod-chat-list');
          if (list) list.scrollTop = Math.max(0, list.scrollHeight - list.clientHeight - 1);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:188', e); }
      }, 120);
      errorLine.textContent = 'First match in slot ' + (h.slot + 1) + ' (' + h.n + ' match' + (h.n === 1 ? '' : 'es') + ').';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:191', e); }
  }
  // Fullscreen chrome: when a slot frame (or its native player wrap) owns
  // fullscreen, mouse movement over the video never reaches the frame, so the
  // motion-reveal chrome would stay hidden — pin it visible instead. An
  // embedded player (YouTube/Twitch iframe) owns its own fullscreen and Deck
  // cannot overlay it; say so once per session instead of failing silently.
  let deckFsNoticeShown = false;
  let deckFsUpgrading = false;
  let deckEmbedFsAt = 0;
  // Single-step fullscreen toggle from embedded player ⛶ buttons and video
  // double-clicks (hooked in main.js did-frame-finish-load): directly enters
  // or exits .screen-frame fullscreen without iframe-fullscreen flicker.
  window.addEventListener('message', (e) => {
    try {
      if (!e || !e.data || e.data.__deckEmbedFs !== 'toggle' || !e.source) return;
      const now = Date.now();
      if (now - deckEmbedFsAt < 250) return;
      let targetSlot = -1;
      const frames = document.querySelectorAll('#players .screen-frame');
      for (let k = 0; k < frames.length; k++) {
        const ifrs = frames[k].querySelectorAll('iframe');
        for (let j = 0; j < ifrs.length; j++) {
          if (ifrs[j] && ifrs[j].contentWindow === e.source) {
            const si = parseInt(frames[k].getAttribute('data-slot'), 10);
            if (!isNaN(si)) targetSlot = si;
            break;
          }
        }
        if (targetSlot >= 0) break;
      }
      if (targetSlot < 0 && e.data.topFrameUrl) {
        const wantUrl = String(e.data.topFrameUrl);
        for (let k = 0; k < frames.length; k++) {
          const ifrs = frames[k].querySelectorAll('iframe');
          for (let j = 0; j < ifrs.length; j++) {
            const src = ifrs[j] && (ifrs[j].src || ifrs[j].getAttribute('src') || '');
            if (src && (src === wantUrl || src.split('#')[0] === wantUrl.split('#')[0])) {
              const si = parseInt(frames[k].getAttribute('data-slot'), 10);
              if (!isNaN(si)) targetSlot = si;
              break;
            }
          }
          if (targetSlot >= 0) break;
        }
      }
      if (targetSlot < 0) return;
      deckEmbedFsAt = now;
      if (typeof deckWinFsOn === 'function' && deckWinFsOn()) {
        window.__deckFsExitedAt = now;
        if (typeof deckWinFsExit === 'function') deckWinFsExit();
        return;
      }
      if (document.fullscreenElement) {
        window.__deckFsExitedAt = now;
        if (typeof deckExitFullscreen === 'function') deckExitFullscreen();
        else document.exitFullscreen().catch(() => {});
        return;
      }
      window.__deckFsAt = now;
      if (window.deck && window.deck.fsFrame) {
        window.deck.fsFrame(targetSlot).catch(() => {});
      } else {
        const el = document.querySelector('.screen-frame[data-slot="' + targetSlot + '"]');
        if (el && el.requestFullscreen) el.requestFullscreen().catch(() => {});
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:embed-fs', err); }
  });
  // Previous fullscreen owner: an iframe that takes over while its own slot
  // frame is already fullscreen is a toggle-off, not an upgrade (F / ⛶
  // pressed inside the embed while frame-fullscreen must exit, not loop).
  let deckFsPrev = null;
  document.addEventListener('fullscreenchange', () => {
    try {
      const prev = deckFsPrev;
      const fe = document.fullscreenElement;
      deckFsPrev = fe;
      document.querySelectorAll('.screen-frame.fs-pinned, .nv-wrap.fs-pinned').forEach(el => el.classList.remove('fs-pinned'));
      if (!fe) { deckFsUpgrading = false; return; }
      if (fe.classList && fe.classList.contains('screen-frame')) fe.classList.add('fs-pinned');
      const wrap = (fe.classList && fe.classList.contains('nv-wrap')) ? fe : (fe.closest ? fe.closest('.nv-wrap') : null);
      if (wrap) wrap.classList.add('fs-pinned');
      // The upgrade below only runs while this flag is clear; without a
      // reset on the success path it stuck after the first YouTube
      // fullscreen and every later one silently stayed iframe-exclusive
      // (no Deck chrome, flaky player buttons).
      if (deckFsUpgrading && fe.classList && (fe.classList.contains('screen-frame') || fe.classList.contains('nv-wrap'))) deckFsUpgrading = false;
      // An embed's own fullscreen button (e.g. YouTube's ⛶) gives the IFRAME
      // exclusive fullscreen, hiding every Deck control. Upgrade it to the
      // slot frame instead so Deck chrome stays visible. Exit first, then
      // re-request, synchronously in this handler: the embed gets a clean
      // exit event (no nested stack for its state machine to choke on, which
      // previously left YouTube's own buttons missing) and the frame takes
      // over under the same user activation. If the frame request is
      // rejected the user is simply back in windowed mode with the embed's
      // own buttons intact.
      // Only upgrade IFRAME embeds to .screen-frame; WEBVIEW guests (integrated
      // browser, YouTube page fallback, Bilibili/Niconico, X feed, etc.) host
      // full webpages where calling document.exitFullscreen() kicks the guest's
      // video player back out of HTML fullscreen.
      if (fe.tagName === 'IFRAME' && !deckFsUpgrading) {
        let frame = null;
        try { frame = fe.closest ? fe.closest('.screen-frame') : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:230', e); }
        // Toggle-off: the frame is already fullscreen and the embed asks
        // again (its ⛶, or F inside it) — exit everything instead of looping
        // back into frame fullscreen, which trapped the user.
        try {
          if (frame && prev && (prev === frame || (prev.contains && prev.contains(fe)))) { deckExitFullscreen(); return; }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:236', e); }
        if (frame && frame.requestFullscreen) {
          deckFsUpgrading = true;
          // Exit the iframe first and WAIT for it to settle before taking
          // over with the frame. Firing requestFullscreen while the iframe
          // is still the fullscreen element rejects, and the already-issued
          // exit then dumps the user back to windowed (the flicker-revert).
          (async () => {
            // Preferred: main runs the hand-off as a trusted gesture with retries.
            try {
              const si = parseInt(frame.getAttribute('data-slot'), 10);
              if (window.deck && window.deck.fsFrame && !isNaN(si)) {
                const r = await window.deck.fsFrame(si);
                if (r && r.ok) { deckFsUpgrading = false; return; }
              }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:251', e); }
            if (document.fullscreenElement === frame) { deckFsUpgrading = false; return; }
            try { await document.exitFullscreen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:253', e); }
            try { await new Promise(r => setTimeout(r, 150)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:254', e); }
            // Still no other fullscreen owner? Then take over.
            if (!document.fullscreenElement) {
              try { await frame.requestFullscreen(); } catch (e) {
                // Frame request failed (activation spent, denied) — put the
                // embed back so the user stays fullscreen instead of windowed.
                try { await fe.requestFullscreen(); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:260', e2); }
                try { deckFsFallbackNotice(); } catch (e3) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:261', e3); }
              }
            }
            deckFsUpgrading = false;
          })().catch(() => { try { deckFsUpgrading = false; } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:265', e); } });
          return;
        }
        deckFsFallbackNotice();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:270', e); }
  });
  function deckFsFallbackNotice() {
    if (deckFsNoticeShown) return;
    deckFsNoticeShown = true;
    try {
      errorLine.textContent = 'Fullscreen is owned by the embedded player — use More ▸ Fullscreen active slot to keep Deck controls.';
      setTimeout(() => { try { if (errorLine.textContent.startsWith('Fullscreen is owned')) errorLine.textContent = ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:277', e); } }, 5000);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:278', e); }
  }
  // -- Chat send bar (Twitch + Kick + YouTube LIVE; VOD replay is read-only) --
  function deckSendTarget() {
    try {
      const s = slots[activeChatTab];
      if (!s || !s.parsed || appSettings.chatReadOnly) return null;
      const k = s.parsed.kind;
      if (k === 'twitch' && s.parsed.channel) return { platform: 'twitch', channel: s.parsed.channel };
      if (k === 'kick' && s.parsed.channel) return { platform: 'kick', channel: s.parsed.channel };
      if ((k === 'youtube' || k === 'youtube-channel') && s.parsed.id) {
        // Only a confirmed-live video has a writable chat.
        if (!deckYtSlotLive(s)) return null;
        return { platform: 'youtube', videoId: s.parsed.id };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:292', e); }
    return null;
  }
  function deckRefreshSendBar() {
    try {
      const bar = document.getElementById('chatSend');
      const inp = document.getElementById('chatSendInput');
      if (!bar || !inp) return;
      const t = deckSendTarget();
      bar.style.display = t ? 'flex' : 'none';
      if (t) {
        inp.placeholder = t.platform === 'twitch' ? ('Message #' + t.channel + '...') : t.platform === 'kick' ? ('Message #' + t.channel + ' (Kick)...') : 'Message live chat...';
        try {
          if (typeof ensureSlotChatAssets === 'function' && typeof activeChatTab === 'number' && slots[activeChatTab] && !slots[activeChatTab]._emotesWarmed) {
            slots[activeChatTab]._emotesWarmed = true;
            ensureSlotChatAssets(activeChatTab).catch(() => {});
          }
        } catch (_e) { deckDebugCatch('28-slot-stats-recording', _e); }
      }
      if (t && !document.getElementById('emotePickerBtn')) {
        const b = document.createElement('button');
        b.type = 'button'; b.id = 'emotePickerBtn'; b.textContent = '😀';
        b.title = 'Emote picker (7TV / BTTV / FFZ / Channel)';
        b.style.cssText = 'background:transparent;border:1px solid var(--line);border-radius:6px;color:var(--text);cursor:pointer;font-size:calc(14px * var(--font-scale, 1));padding:2px 7px;';
        b.addEventListener('click', () => deckEmotePickerOpen());
        const sendBtn = document.getElementById('chatSendBtn');
        if (sendBtn && sendBtn.parentElement) sendBtn.parentElement.insertBefore(b, sendBtn);
        else bar.appendChild(b);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:313', e); }
  }
  function deckRecentEmotesRead() {
    try { const a = JSON.parse(localStorage.getItem('deck_recent_emotes_v1') || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; }
  }
  function deckRecentEmotesPush(key, img) {
    try {
      const list = deckRecentEmotesRead().filter(x => x && x.key !== key);
      list.unshift({ key, img });
      localStorage.setItem('deck_recent_emotes_v1', JSON.stringify(list.slice(0, 24)));
    } catch (_e) { deckDebugCatch('28-slot-stats-recording', _e); }
  }
  // Emote picker + autocomplete (:emote, @user) in the send bar.
  function deckChatCompleteItems() {
    const out = [];
    try {
      const si = (typeof activeChatTab === 'number') ? activeChatTab : 0;
      let map = {};
      try { map = (typeof deckSlotEmotes === 'function') ? deckSlotEmotes(si) : {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:321', e); }
      const keys = Object.keys(map || {});
      if (!keys.length && typeof ensureSlotChatAssets === 'function') {
        try { ensureSlotChatAssets(si).catch(() => {}); } catch (_e) { deckDebugCatch('28-slot-stats-recording', _e); }
      }
      const seenEmote = {};
      deckRecentEmotesRead().forEach(r => {
        if (r && r.key && (map[r.key] || r.img) && !seenEmote[r.key]) {
          seenEmote[r.key] = 1;
          out.push({ kind: 'emote', key: r.key, label: r.key, img: map[r.key] || r.img, recent: true });
        }
      });
      keys.slice(0, 600).forEach(name => {
        if (seenEmote[name]) return;
        seenEmote[name] = 1;
        out.push({ kind: 'emote', key: name, label: name, img: map[name] });
      });
      const seen = {};
      for (let k = 0; k < MAX_SLOTS; k++) {
        const st = (typeof vodChatState !== 'undefined') ? vodChatState[k] : null;
        const lc = (typeof DECK_LC !== 'undefined' && DECK_LC) ? DECK_LC[k] : null;
        const msgs = ((st && st.msgs) || []).concat((lc && lc.msgs) || []);
        msgs.slice(-300).forEach(m => {
          const u = String(m.user || '');
          if (u && u !== '???' && !seen[u.toLowerCase()]) { seen[u.toLowerCase()] = 1; out.push({ kind: 'user', key: '@' + u, label: '@' + u }); }
        });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:334', e); }
    return out;
  }
  let deckCompleteBox = null, deckCompleteItems = [], deckCompleteSel = 0;
  function deckCompleteClose() {
    try { if (deckCompleteBox) deckCompleteBox.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:339', e); }
    deckCompleteBox = null;
    deckCompleteItems = [];
  }
  function deckCompleteToken() {
    try {
      const inp = document.getElementById('chatSendInput');
      if (!inp) return null;
      const pos = inp.selectionStart != null ? inp.selectionStart : inp.value.length;
      const before = inp.value.slice(0, pos);
      const m = before.match(/([:@][A-Za-z0-9_]{1,30})$/);
      if (!m) return null;
      return { tok: m[1], start: pos - m[1].length, end: pos };
    } catch (e) { return null; }
  }
  function deckCompleteShow() {
    try {
      const t = deckCompleteToken();
      if (!t) { deckCompleteClose(); return; }
      const all = deckChatCompleteItems();
      const isUser = t.tok.charAt(0) === '@';
      const needle = (isUser ? t.tok : t.tok.slice(1)).toLowerCase();
      if (isUser) {
        deckCompleteItems = all.filter(x => x.kind === 'user' && x.key.toLowerCase().indexOf(needle) === 0).slice(0, 8);
      } else {
        const emotes = all.filter(x => x.kind === 'emote');
        const pref = emotes.filter(x => x.key.toLowerCase().indexOf(needle) === 0);
        const sub = emotes.filter(x => x.key.toLowerCase().indexOf(needle) > 0);
        deckCompleteItems = pref.concat(sub).slice(0, 10);
      }
      if (!deckCompleteItems.length) { deckCompleteClose(); return; }
      deckCompleteSel = 0;
      const inp = document.getElementById('chatSendInput');
      if (!deckCompleteBox) {
        deckCompleteBox = document.createElement('div');
        deckCompleteBox.id = 'deckCompleteBox';
        deckCompleteBox.className = 'chat-complete-box';
        document.body.appendChild(deckCompleteBox);
      }
      deckCompleteBox.innerHTML = '';
      deckCompleteItems.forEach((it, idx) => {
        const row = document.createElement('div');
        row.className = 'chat-complete-row' + (idx === deckCompleteSel ? ' on' : '');
        row.innerHTML = (it.img ? '<img src="' + escHtml(it.img) + '" loading="lazy" alt="">' : '<span class="cc-kind">' + (it.kind === 'user' ? '@' : ':') + '</span>') +
          '<span></span>';
        row.querySelector('span:last-child').textContent = it.label;
        row.addEventListener('mousedown', (e) => {
          try { e.preventDefault(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:378', err); }
          deckCompletePick(idx);
        });
        deckCompleteBox.appendChild(row);
      });
      const r = inp.getBoundingClientRect();
      deckCompleteBox.style.left = Math.max(8, Math.min(window.innerWidth - 250, r.left)) + 'px';
      deckCompleteBox.style.top = Math.max(8, r.top - deckCompleteBox.offsetHeight - 8) + 'px';
      deckCompleteBox.style.display = 'block';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:387', e); }
  }
  function deckCompletePaint() {
    try {
      if (!deckCompleteBox) return;
      deckCompleteBox.querySelectorAll('.chat-complete-row').forEach((row, idx) => {
        row.classList.toggle('on', idx === deckCompleteSel);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:395', e); }
  }
  function deckCompletePick(idx) {
    try {
      const it = deckCompleteItems[idx != null ? idx : deckCompleteSel];
      const t = deckCompleteToken();
      const inp = document.getElementById('chatSendInput');
      if (!it || !t || !inp) { deckCompleteClose(); return; }
      if (it.kind === 'emote') deckRecentEmotesPush(it.key, it.img);
      const v = inp.value;
      inp.value = v.slice(0, t.start) + it.key + ' ' + v.slice(t.end);
      try { inp.focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:405', e); }
      deckCompleteClose();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:407', e); }
  }
  async function deckEmotePickerOpen(targetInput) {
    try {
      deckCompleteClose();
      let items = deckChatCompleteItems().filter(x => x.kind === 'emote');
      if (!items.length && typeof ensureSlotChatAssets === 'function') {
        const si = (typeof activeChatTab === 'number') ? activeChatTab : (typeof activeSlot === 'number' ? activeSlot : 0);
        try { errorLine.textContent = 'Loading 7TV / BTTV / FFZ / Channel emotes…'; } catch (_e) { deckDebugCatch('28-slot-stats-recording', _e); }
        await ensureSlotChatAssets(si).catch(() => {});
        try { errorLine.textContent = ''; } catch (_e) { deckDebugCatch('28-slot-stats-recording', _e); }
        items = deckChatCompleteItems().filter(x => x.kind === 'emote');
      }
      if (!items.length) { errorLine.textContent = 'No emotes cached yet — open a stream first.'; return; }
      const existing = document.getElementById('emotePickerModal');
      if (existing) existing.remove();
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'emotePickerModal';
      bd.innerHTML = '<div class="modal" style="width:min(540px,100%)"><h2>Emotes (' + items.length + ')</h2>' +
        '<input type="search" id="emotePickerQ" placeholder="Search 7TV, BTTV, FFZ &amp; channel emotes…" autocomplete="off" style="width:100%">' +
        '<div id="emotePickerGrid" class="emote-grid" style="max-height:340px;overflow-y:auto"></div>' +
        '<div class="actions"><button type="button" class="primary" id="emotePickerClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const grid = bd.querySelector('#emotePickerGrid');
      const paint = (q) => {
        grid.innerHTML = '';
        const needle = String(q || '').trim().toLowerCase();
        items.filter(x => !needle || x.key.toLowerCase().indexOf(needle) >= 0).slice(0, 180).forEach(x => {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'emote-cell'; b.title = x.key + (x.recent ? ' (recent)' : '');
          b.innerHTML = '<img loading="lazy" alt=""><span></span>';
          b.querySelector('img').src = x.img;
          b.querySelector('span').textContent = x.key;
          b.addEventListener('click', () => {
            try {
              deckRecentEmotesPush(x.key, x.img);
              const inp = targetInput || document.getElementById('chatSendInput');
              if (inp) {
                const pos = inp.selectionStart != null ? inp.selectionStart : inp.value.length;
                inp.value = inp.value.slice(0, pos) + x.key + ' ' + inp.value.slice(pos);
                inp.focus();
              }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:439', e); }
            close();
          });
          grid.appendChild(b);
        });
      };
      paint('');
      bd.querySelector('#emotePickerQ').addEventListener('input', (e) => paint(e.target.value));
      const close = () => { try { bd.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:447', e); } };
      bd.querySelector('#emotePickerClose').addEventListener('click', close);
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
      setTimeout(() => { try { bd.querySelector('#emotePickerQ').focus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:450', e); } }, 60);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:451', e); }
  }
  async function deckSendChat() {
    const inp = document.getElementById('chatSendInput');
    const btn = document.getElementById('chatSendBtn');
    const t = deckSendTarget();
    if (!t || !inp) return;
    const msg = inp.value.trim();
    if (!msg) return;
    // Slash moderation commands (/timeout, /ban, /unban, /warn, /slow, /slowoff) on Twitch & Kick.
    if (msg.charAt(0) === '/' && (t.platform === 'twitch' || t.platform === 'kick') && typeof deckMod === 'function') {
      const parts = msg.slice(1).trim().split(/\s+/);
      const cmd = (parts[0] || '').toLowerCase();
      if (['timeout', 'ban', 'unban', 'warn', 'slow', 'slowoff'].indexOf(cmd) >= 0) {
        btn.disabled = true;
        try {
          let ok = false;
          if (cmd === 'timeout') {
            const user = (parts[1] || '').replace(/^@/, '');
            if (!user) { errorLine.textContent = 'Usage: /timeout <user> [seconds] [reason]'; return; }
            const dur = parseInt(parts[2], 10);
            const duration = isFinite(dur) && dur > 0 ? dur : 600;
            const reason = (isFinite(dur) ? parts.slice(3) : parts.slice(2)).join(' ');
            ok = await deckMod('timeout', { platform: t.platform, channel: t.channel, user, duration, reason });
          } else if (cmd === 'ban') {
            const user = (parts[1] || '').replace(/^@/, '');
            if (!user) { errorLine.textContent = 'Usage: /ban <user> [reason]'; return; }
            const reason = parts.slice(2).join(' ');
            ok = await deckMod('ban', { platform: t.platform, channel: t.channel, user, reason });
          } else if (cmd === 'unban') {
            const user = (parts[1] || '').replace(/^@/, '');
            if (!user) { errorLine.textContent = 'Usage: /unban <user>'; return; }
            ok = await deckMod('unban', { platform: t.platform, channel: t.channel, user });
          } else if (cmd === 'warn' && t.platform === 'twitch') {
            const user = (parts[1] || '').replace(/^@/, '');
            if (!user) { errorLine.textContent = 'Usage: /warn <user> [reason]'; return; }
            const reason = parts.slice(2).join(' ') || 'Follow chat rules';
            ok = await deckMod('warn', { platform: t.platform, channel: t.channel, user, reason });
          } else if (cmd === 'slow' && t.platform === 'twitch') {
            const secs = parseInt(parts[1], 10) || 10;
            ok = await deckMod('slow', { platform: t.platform, channel: t.channel, seconds: secs });
          } else if (cmd === 'slowoff' && t.platform === 'twitch') {
            ok = await deckMod('slow', { platform: t.platform, channel: t.channel, seconds: null });
          }
          if (ok) inp.value = '';
        } finally {
          btn.disabled = false;
        }
        return;
      }
    }
    btn.disabled = true;
    try {
      let res = null;
      if (t.platform === 'twitch' && window.deck && window.deck.twitchSend) {
        res = await window.deck.twitchSend(t.channel, msg);
      } else if (t.platform === 'kick' && window.deck && window.deck.kickSend) {
        res = await window.deck.kickSend(t.channel, msg);
      } else if (t.platform === 'youtube' && window.deck && window.deck.youtubeSend) {
        res = await window.deck.youtubeSend(t.videoId, msg);
      } else {
        errorLine.textContent = 'Send bridge missing - restart Deck fully.';
        btn.disabled = false;
        return;
      }
      if (res && res.ok) {
        inp.value = '';
        errorLine.textContent = 'Message sent.';
        setTimeout(() => { if (errorLine.textContent === 'Message sent.') errorLine.textContent = ''; }, 2000);
      } else {
        errorLine.textContent = (res && res.error) || 'Send failed.';
      }
    } catch (e) {
      errorLine.textContent = 'Send failed: ' + String((e && e.message) || e).slice(0, 100);
    }
    btn.disabled = false;
  }
  try {
    const csi = document.getElementById('chatSendInput');
    if (csi && !csi.dataset.wired) {
      csi.dataset.wired = '1';
      csi.addEventListener('input', () => deckCompleteShow());
      csi.addEventListener('click', () => deckCompleteShow());
      csi.addEventListener('blur', () => setTimeout(deckCompleteClose, 120));
      csi.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          if (deckCompleteBox) deckCompletePick();
          else deckSendChat();
          return;
        }
        if (e.key === 'Tab' && deckCompleteBox) { e.preventDefault(); deckCompletePick(); return; }
        if (e.key === 'Escape') { e.preventDefault(); deckCompleteClose(); return; }
        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && deckCompleteBox && deckCompleteItems.length) {
          e.preventDefault();
          const delta = e.key === 'ArrowDown' ? 1 : -1;
          deckCompleteSel = (deckCompleteSel + delta + deckCompleteItems.length) % deckCompleteItems.length;
          deckCompletePaint();
        }
      });
    }
    const csb = document.getElementById('chatSendBtn');
    if (csb && !csb.dataset.wired) { csb.dataset.wired = '1'; csb.addEventListener('click', deckSendChat); }
    ['cfBots', 'cfEmote', 'cfNew', 'cfMute', 'cfHi'].forEach(id => {
      const el = document.getElementById(id);
      if (!el || el.dataset.wired) return;
      el.dataset.wired = '1';
      const rerender = () => {
        try { renderMergedChat(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:516', e); }
        try { for (let k = 0; k < MAX_SLOTS; k++) renderVodChatPanel(k); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:517', e); }
      };
      el.addEventListener(id === 'cfMute' || id === 'cfHi' ? 'change' : 'change', rerender);
      if (el.tagName === 'INPUT' && el.type === 'text') el.addEventListener('input', rerender);
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:522', e); }
  // ——— Record slot / whole window (getDisplayMedia + MediaRecorder) ———
  const deckRec = { active: false, rec: null, chunks: [], stream: null, raf: 0, canvas: null, startedAt: 0, slot: null };
  function deckRecStop() {
    if (!deckRec.active) return;
    try { if (deckRec.raf) cancelAnimationFrame(deckRec.raf); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:527', e); }
    deckRec.raf = 0;
    try { if (deckRec.crop) deckRec.crop.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:529', e); }
    deckRec.crop = null;
    try { if (deckRec.rec && deckRec.rec.state !== 'inactive') deckRec.rec.stop(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:531', e); }
    try { if (deckRec.stream) deckRec.stream.getTracks().forEach(t => t.stop()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:532', e); }
    deckRec.active = false;
    const btn = document.getElementById('recordSlotBtn');
    if (btn) btn.textContent = 'Record';
  }
  function deckRecCodec() {
    try {
      const v = localStorage.getItem('deck_rec_codec');
      if (v === 'h264' || v === 'vp9' || v === 'vp8') return v;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:541', e); }
    return 'auto';
  }
  function deckRecPickRecorder(stream, onData) {
    // H.264 records through the OS/GPU media pipeline (MediaFoundation on
    // Windows — hardware when a GPU encoder exists); VP9/VP8 usually fall back
    // to software. Auto prefers H.264/MP4 so files play everywhere.
    const prefer = [
      { t: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: '.mp4', kind: 'h264' },
      { t: 'video/mp4;codecs=avc1', ext: '.mp4', kind: 'h264' },
      { t: 'video/mp4', ext: '.mp4', kind: 'h264' },
      { t: 'video/webm;codecs=vp9,opus', ext: '.webm', kind: 'vp9' },
      { t: 'video/webm;codecs=vp8,opus', ext: '.webm', kind: 'vp8' },
      { t: 'video/webm', ext: '.webm', kind: 'vp8' }
    ];
    const want = deckRecCodec();
    const ordered = (want === 'auto') ? prefer : prefer.filter(p => p.kind === want).concat(prefer.filter(p => p.kind !== want));
    let pick = null;
    for (const p of ordered) {
      try { if (MediaRecorder.isTypeSupported(p.t)) { pick = p; break; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:560', e); }
    }
    const mime = pick ? pick.t : '';
    const ext = pick ? pick.ext : '.webm';
    const rec = mime
      ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000 })
      : new MediaRecorder(stream);
    rec.ondataavailable = (e) => { if (e.data && e.data.size) onData(e.data); };
    return { rec, mime: mime || (rec.mimeType || 'video/webm'), ext };
  }
  async function deckStartRecord(slotArg) {
    if (deckRec.active) { deckRecStop(); errorLine.textContent = 'Recording stopped — saving...'; return true; }
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        errorLine.textContent = 'Recording needs the Electron shell (getDisplayMedia unavailable).';
        return false;
      }
      const slot = (typeof slotArg === 'number') ? slotArg
        : (slots[activeSlot] ? activeSlot : slots.findIndex(Boolean));
      let stream = null;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30, max: 60 } },
          audio: false
        });
      } catch (err1) {
        // Fallback: legacy desktop-capture constraints with a concrete source id.
        try {
          const list = window.deck.listCaptureSources ? await window.deck.listCaptureSources() : null;
          const src = list && list.ok && list.sources && (list.sources.find(s => /Deck/i.test(s.name)) || list.sources[0]);
          if (!src) throw err1;
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: src.id, maxFrameRate: 30 } }
          });
        } catch (err2) {
          errorLine.textContent = 'Recording failed: ' + String((err1 && err1.message) || err1).slice(0, 100);
          return false;
        }
      }
      let recStream = stream;
      if (slot >= 0 && (screens[slot] || frames[slot])) {
        // Only the slot's player: Element Capture when available, else the
        // older rectangle crop of the window capture.
        await deckRestrictStream(stream, slot);
        const crop = deck26CropStream(stream, slot);
        if (crop.mismatch) {
          crop.stop();
          try { stream.getTracks().forEach(t => t.stop()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:608', e); }
          errorLine.textContent = 'Recording failed: the capture is not the Deck window.';
          return false;
        }
        recStream = crop.recStream;
        deckRec.canvas = crop.canvas;
        deckRec.crop = crop;
      }
      try { if (typeof deckComAttach === 'function') await deckComAttach(recStream, (slot >= 0 && slots[slot] && slots[slot].label) || 'window'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:616', e); }
      const picked = deckRecPickRecorder(recStream, (d) => deckRec.chunks.push(d));
      const rec = picked.rec;
      deckRec.ext = picked.ext;
      rec.onstop = async () => {
        try {
          const blob = new Blob(deckRec.chunks, { type: picked.mime });
          deckRec.chunks = [];
          // Raw bytes over IPC: base64-in-a-string ran out of memory on long captures.
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const label = (slot >= 0 && slots[slot] && slots[slot].label) ? slots[slot].label : 'window';
          const name = 'deck-' + String(label).replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40) + '-' + Date.now();
          errorLine.textContent = 'Saving recording...';
          const res = await window.deck.saveRecording({ data: bytes, name, ext: picked.ext });
          if (res && res.ok) {
            errorLine.textContent = 'Recording saved (' + picked.ext.replace('.', '').toUpperCase() + '): ' + res.file;
            try { window.deck.revealRecording(res.file); } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:632', e); }
            // Chapter markers sidecar (name.markers.json) for the jump list.
            try {
              const marks = (deckRec.markers || []).slice();
              deckLastMarkers = { file: res.file, markers: marks };
              if (marks.length) {
                const mk = JSON.stringify({ file: res.file, label: label, startedAt: deckRec.startedAt, markers: marks }, null, 2);
                const mb = btoa(unescape(encodeURIComponent(mk)));
                await window.deck.saveRecording({ data: mb, name: name + '.markers', ext: '.json' });
                errorLine.textContent += ' · ' + marks.length + ' marker(s) in .markers.json';
              }
              deckRec.markers = [];
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:644', e); }
          } else {
            errorLine.textContent = 'Save failed: ' + ((res && res.error) || 'unknown');
          }
        } catch (e) {
          errorLine.textContent = 'Recording save error: ' + String((e && e.message) || e).slice(0, 100);
        }
        try { if (deckRec.canvas) { deckRec.canvas = null; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('28-slot-stats-recording:651', e); }
      };
      deckRec.active = true;
      deckRec.rec = rec;
      deckRec.stream = stream;
      deckRec.slot = slot >= 0 ? slot : null;
      deckRec.startedAt = Date.now();
      rec.start(1000);
      const btn = document.getElementById('recordSlotBtn');
      if (btn) btn.textContent = 'Stop recording';
      errorLine.textContent = 'Recording ' + (slot >= 0 ? ('slot ' + (slot + 1)) : 'window') + ' — click Record again to stop.';
      stream.getVideoTracks()[0].addEventListener('ended', () => deckRecStop());
      return true;
    } catch (e) {
      errorLine.textContent = 'Recording failed: ' + String((e && e.message) || e).slice(0, 120);
      deckRecStop();
      return false;
    }
  }
