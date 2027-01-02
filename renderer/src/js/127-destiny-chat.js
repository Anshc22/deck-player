  // ═══ destiny.gg (DGG) chat integration ═══
  // DGG chat is the community room for destiny's streams (Kick/Twitch) and
  // the bigscreen page. Two verified routes, both key-free and read-tested
  // against the live server (`TYPE <json>` frames over wss://chat.destiny.gg
  // — probed 2026-10-05; the socket refuses renderer origins, so it lives in
  // the main process and the reader below polls its tail):
  //   • Native reader: the slot's live chat IS DGG (merged timeline, day-log
  //     logging, mentions/highlights, filters) via deckLcPush — the same seam
  //     Twitch IRC and Kick Pusher use. Read-only: DGG send needs a DGG login.
  //   • Embed fallback: tabs/stack/grid chat panes show the official
  //     https://www.destiny.gg/embed/chat (which has its own send box).
  // destiny.gg links parse too: bigscreen#twitch/<ch>, #kick/<ch> and
  // #youtube/<id> resolve to the underlying stream; bare destiny.gg/ loads
  // bigscreen itself. Mode (Settings ▸ Live & channels, default Platform)
  // picks DGG vs platform chat for destiny streams; the send bar stays hidden
  // for DGG-fed slots (Deck can't send as your DGG identity — chat on the
  // site instead).
  const DGG_EMBED = 'https://www.destiny.gg/embed/chat';
  function dggGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function dggPut(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:20', e); } }
  function deckDggMode(v) {
    if (v !== undefined) dggPut('deck_dgg_mode', v === 'dgg' || v === 'both' ? v : 'platform');
    const m = dggGet('deck_dgg_mode', 'platform');
    return m === 'dgg' || m === 'both' ? m : 'platform';
  }
  function deckDggApplies(s) {
    try {
      if (!s || !s.parsed) return false;
      if (dggPinned(s.url)) return true;
      if (deckDggMode() === 'platform') return false;
      const k = s.parsed.kind || '';
      if (k === 'destiny') return true;
      if ((k === 'twitch' || k === 'kick') && String(s.parsed.channel || '').toLowerCase() === 'destiny') return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:34', e); }
    return false;
  }
  // Pinned URLs always show DGG, even in Platform mode: "watch this slot
  // with DGG chat". Persisted by canonical URL so it survives restarts.
  function dggPinsAll() { try { return JSON.parse(dggGet('deck_dgg_pins_v1', '{}') || '{}') || {}; } catch (e) { return {}; } }
  function dggPinsSave(m) { dggPut('deck_dgg_pins_v1', JSON.stringify(m || {})); }
  function dggCanon(u) { try { return (typeof deckCanonUrl === 'function' ? deckCanonUrl(u) : String(u || '')).slice(0, 200); } catch (e) { return String(u || '').slice(0, 200); } }
  function dggPinned(url) {
    try { const c = dggCanon(url); return !!c && !!dggPinsAll()[c]; } catch (e) { return false; }
  }
  function dggPinToggle(url) {
    try {
      if (url === undefined) { const s = slots[typeof activeSlot === 'number' ? activeSlot : 0]; url = s && s.url; }
      const c = dggCanon(url);
      if (!c) { errorLine.textContent = 'Slot is empty — load something first.'; return false; }
      const m = dggPinsAll();
      if (m[c]) delete m[c]; else m[c] = { ts: Date.now() };
      dggPinsSave(m);
      try { if (typeof deckChatReload === 'function') deckChatReload(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:53', e); }
      try { errorLine.textContent = m[c] ? 'This video now also shows DGG chat.' : 'DGG pin removed.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:54', e); }
      return !!m[c];
    } catch (e) { return false; }
  }
  // Exclusive DGG (platform chat replaced) vs shared (platform + DGG tail).
  // Pinned non-destiny content is always shared; bare destiny.gg pages and
  // DGG-mode destiny streams are exclusive.
  function deckDggExclusive(s) {
    try {
      if (!deckDggApplies(s)) return false;
      const k = (s.parsed && s.parsed.kind) || '';
      if (k === 'destiny') return true;
      if (dggPinned(s.url)) return false;
      return deckDggMode() === 'dgg';
    } catch (e) { return false; }
  }
  // Both mode: the platform reader runs as normal and this tail-poller adds
  // DGG messages into the same slot state (own timer/cursor, no shared
  // fields with the platform reader). Bare destiny.gg pages have no platform
  // chat, so they stay exclusive-DGG in every non-platform mode.
  function deckLcDggTail(i, st) {
    const sub = { dead: false, seq: 0, timer: null };
    try { st.dggTimer = sub; } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:76', e); }
    let fails = 0;
    const tick = async () => {
      if (sub.dead || st.dead) return;
      let r = null;
      try { r = window.deck && window.deck.dggTail ? await window.deck.dggTail({ since: sub.seq }) : { ok: false, error: 'Restart Deck for DGG chat.' }; }
      catch (e) { r = { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
      if (sub.dead || st.dead) return;
      if (r && r.ok) {
        fails = 0;
        // Track DGG poll freshness separately from st.lastRx so DGG polls in
        // Both mode never mask a half-open primary Twitch/Kick socket.
        st.dggLastRx = Date.now();
        (r.msgs || []).forEach(m => {
          try {
            sub.seq = Math.max(sub.seq, +m.seq || 0);
            deckLcPush(i, st, {
              id: 'dgg:' + m.id, user: m.nick || '???', color: dggColor(m.nick || '?'),
              badges: dggBadges(m), text: String(m.text || '').slice(0, 500), plat: 'dgg'
            });
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:94', e); }
        });
      } else {
        fails++;
        sub.timer = setTimeout(tick, Math.min(15000, 2500 * fails));
        return;
      }
      sub.timer = setTimeout(tick, 2500);
    };
    tick();
  }
  const __lcStopDgg = deckLcStop;
  deckLcStop = function(i) {
    try { const st = DECK_LC[i]; if (st && st.dggTimer) { st.dggTimer.dead = true; try { clearTimeout(st.dggTimer.timer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:107', e); } } } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:107', e); }
    return __lcStopDgg.apply(this, arguments);
  };
  function dggColor(nick) {
    try { if (typeof twitchColor === 'function') return twitchColor(nick); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:111', e); }
    let h = 0;
    String(nick || '?').split('').forEach(c => { h = ((h * 31) + c.charCodeAt(0)) >>> 0; });
    return 'hsl(' + (h % 360) + ', 65%, 62%)';
  }
  function dggBadges(m) {
    const out = [];
    try {
      (m.roles || []).forEach(r => {
        const u = String(r || '').toUpperCase();
        if (u === 'MODERATOR') out.push({ pill: 'MOD', name: 'Moderator' });
        else if (u === 'ADMIN') out.push({ pill: 'ADMIN', name: 'Admin' });
        else if (u === 'BOT') out.push({ pill: 'BOT', name: 'Bot' });
      });
      if ((m.features || []).some(f => String(f || '').toLowerCase() === 'subscriber')) out.push({ pill: 'SUB', name: 'Subscriber' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:126', e); }
    return out;
  }
  function deckLcDgg(i, st) {
    // The DGG socket refuses renderer origins, so it lives in the main
    // process (main-modules/dgg-live) and this polls its tail.
    try { st.plat = 'dgg'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:132', e); }
    st.dggSeq = 0;
    let fails = 0;
    const tick = async () => {
      if (st.dead) return;
      let r = null;
      try { r = window.deck && window.deck.dggTail ? await window.deck.dggTail({ since: st.dggSeq }) : { ok: false, error: 'Restart Deck for DGG chat.' }; }
      catch (e) { r = { ok: false, error: String((e && e.message) || e).slice(0, 120) }; }
      if (st.dead) return;
      if (r && r.ok) {
        fails = 0;
        st.lastRx = Date.now();
        (r.msgs || []).forEach(m => {
          try {
            st.dggSeq = Math.max(st.dggSeq, +m.seq || 0);
            deckLcPush(i, st, {
              id: 'dgg:' + m.id, user: m.nick || '???', color: dggColor(m.nick || '?'),
              badges: dggBadges(m), text: String(m.text || '').slice(0, 500), plat: 'dgg'
            });
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:151', e); }
        });
        st.status = 'live';
        st.timer = setTimeout(tick, 2500);
      } else {
        fails++;
        st.status = 'reconnecting';
        st.err = (r && r.error) || 'DGG chat unavailable.';
        st.timer = setTimeout(tick, Math.min(15000, 2500 * fails));
      }
      try { deckLcRenderSoon(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:161', e); }
    };
    st.reopen = () => { try { clearTimeout(st.timer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:163', e); } st.dggSeq = 0; st.status = 'connecting'; tick(); };
    tick();
  }
  // destiny.gg links: bigscreen#<platform>/<id> unwraps to the real stream.
  const __parseUrlDgg = parseUrl;
  parseUrl = function(raw) {
    const base = __parseUrlDgg.apply(this, arguments);
    if (base) return base;
    let url;
    try { url = new URL(String(raw || '').trim()); } catch (e) { return null; }
    const host = url.hostname.replace(/^www\.|^m\./, '').toLowerCase();
    if (host === 'linkers.ooo') {
      const m = url.pathname.replace(/\/$/, '').match(/^\/streaming\/(?:embed\/player\/)?([\w-]{1,64})$/i);
      if (m) return { kind: 'linkers', channel: m[1].toLowerCase(), label: m[1] + ' (Linkers)' };
      return null;
    }
    if (host !== 'destiny.gg') return null;
    const parts = String(url.hash || '').replace(/^#\/?/, '').split('/').filter(Boolean);
    if (parts[0] === 'twitch' && parts[1]) return { kind: 'twitch', channel: parts[1], label: deckChanLabelFor('twitch', parts[1]) };
    if (parts[0] === 'kick' && parts[1]) return { kind: 'kick', channel: parts[1], label: 'kick.com/' + parts[1] };
    if (parts[0] === 'youtube' && parts[1]) { const id = parts[1].split('?')[0]; return { kind: 'youtube', id, label: 'YouTube · ' + id.slice(0, 8) }; }
    if (parts[0] === 'linkers' && parts[1]) { const slug = parts[1].split('?')[0]; return { kind: 'linkers', channel: slug.toLowerCase(), label: slug + ' (Linkers)' }; }
    return { kind: 'destiny', label: 'destiny.gg' };
  };
  const __buildIframeDgg = buildIframe;
  buildIframe = function(parsed, muted) {
    if (parsed && parsed.kind === 'destiny') {
      const f = document.createElement('iframe');
      f.allow = 'autoplay; fullscreen; encrypted-media';
      f.allowFullscreen = true;
      f.src = 'https://www.destiny.gg/bigscreen';
      return f;
    }
    if (parsed && parsed.kind === 'linkers' && parsed.channel) {
      const f = document.createElement('iframe');
      f.allow = 'autoplay; fullscreen; encrypted-media';
      f.allowFullscreen = true;
      f.src = 'https://linkers.ooo/streaming/embed/player/' + encodeURIComponent(parsed.channel) + '?autoplay=1';
      return f;
    }
    return __buildIframeDgg(parsed, muted);
  };
  // Chat panes (tabs/stack/grid) show the official DGG embed for DGG-fed
  // slots; the merged timeline uses the native reader instead.
  const __buildChatSrcDgg = buildChatSrc;
  buildChatSrc = function(parsed) {
    try {
      if (parsed && (parsed.kind === 'destiny' || parsed.kind === 'linkers')) return DGG_EMBED;
      if (parsed && (parsed.kind === 'twitch' || parsed.kind === 'kick') && parsed.channel &&
        String(parsed.channel).toLowerCase() === 'destiny' && deckDggMode() === 'dgg') return DGG_EMBED;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:199', e); }
    return __buildChatSrcDgg.apply(this, arguments);
  };
  // The send bar hides only for exclusive-DGG slots (no DGG identity to
  // send as). Shared slots (Both mode, pinned) keep the platform send box.
  const __sendTargetDgg = deckSendTarget;
  deckSendTarget = function() {
    try {
      const s = slots[typeof activeChatTab === 'number' ? activeChatTab : 0];
      if (s && typeof deckDggExclusive === 'function' && deckDggExclusive(s)) return null;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:209', e); }
    return __sendTargetDgg.apply(this, arguments);
  };
  function dggToggle(v) {
    const cur = deckDggMode();
    const next = v !== undefined ? ((v === 'dgg' || v === 'both') ? v : 'platform')
      : (cur === 'platform' ? 'dgg' : (cur === 'dgg' ? 'both' : 'platform'));
    deckDggMode(next);
    try { if (typeof deckChatReload === 'function') deckChatReload(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:217', e); }
    try { errorLine.textContent = next === 'dgg' ? 'Destiny streams now show DGG chat (read-only in Deck — chat on destiny.gg).' : (next === 'both' ? 'Destiny streams now show platform + DGG chat together.' : 'Destiny streams show their platform chat again.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:218', e); }
    return next;
  }
  // Chat-tab tooltips show the video TITLE, never a bare id/URL: the parsed
  // label ('YouTube · <id>') is only the fallback until metadata lands.
  function deckChatTabTitle(i) {
    try {
      const s = (typeof slots !== 'undefined') ? slots[i] : null;
      if (!s) return 'Slot ' + (i + 1) + ' chat';
      const base = s.label || s.url || '';
      try {
        if (s.url && typeof deckFriendlyLabel === 'function') return 'Slot ' + (i + 1) + ' chat · ' + deckFriendlyLabel(s.url, base);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:230', e); }
      return 'Slot ' + (i + 1) + ' chat · ' + base;
    } catch (e) { return 'Chat'; }
  }
  // Metadata arrives after the tabs are built — repaint their titles then.
  let dggVinfoT = null;
  function deckChatTabTitleRefresh() {
    try {
      document.querySelectorAll('#chatTabs .chat-tab[data-slot]').forEach((tab) => {
        try { tab.title = deckChatTabTitle(+tab.dataset.slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:239', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:241', e); }
  }
  (function() {
    try {
      const __vinfoSetDgg = deckVinfoSet;
      deckVinfoSet = function(url, patch) {
        const r = __vinfoSetDgg.apply(this, arguments);
        try {
          if (patch && patch.title) {
            clearTimeout(dggVinfoT);
            dggVinfoT = setTimeout(() => { try { deckChatTabTitleRefresh(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:251', e); } }, 400);
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:253', e); }
        return r;
      };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:256', e); }
  })();
  // DGG chat tab (tabs view): a standing DGG tab after the slot tabs, so the
  // room is one click away without merging. Stack/grid/merged keep their own
  // paradigms (merged carries DGG natively; standalone modal covers the rest).
  let dggPanelOn = false;
  function dggTabWanted() {
    try {
      if (deckDggMode() !== 'platform') return true;
      const pins = dggPinsAll();
      if (Object.keys(pins).length) return true;
      for (let i = 0; i < (typeof layoutCount === 'number' ? layoutCount : 0); i++) {
        const s = slots[i];
        if (!s || !s.parsed) continue;
        const k = s.parsed.kind || '';
        if (k === 'destiny') return true;
        if ((k === 'twitch' || k === 'kick') && String(s.parsed.channel || '').toLowerCase() === 'destiny') return true;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:274', e); }
    return false;
  }
  function deckDggTabEl() {
    try {
      if (!dggTabWanted()) { dggPanelOn = false; return null; }
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'chat-tab' + (dggPanelOn ? ' active' : '') + ((typeof deckChatLockSlot === 'function' && deckChatLockSlot() === 'dgg') ? ' chat-locked' : '');
      tab.setAttribute('data-dgg-tab', '1');
      tab.title = 'DGG chat · live 24/7';
      tab.innerHTML = '<span class="dot" style="background:#59aeea"></span>DGG' + (typeof deckChatLockHtml === 'function' ? deckChatLockHtml('dgg') : '');
      tab.addEventListener('click', (e) => {
        try { e.stopPropagation(); e.preventDefault(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:287', err); }
        let cleared = false;
        try {
          if (typeof deckChatSetLock === 'function' && typeof deckChatLockSlot === 'function' && deckChatLockSlot() !== -1 && deckChatLockSlot() !== 'dgg') {
            deckChatSetLock(-1);
            cleared = true;
          }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:lock-clear', err); }
        if (cleared) {
          const tabs = document.getElementById('chatTabs');
          if (tabs) {
            tabs.querySelectorAll('.chat-tab.chat-locked').forEach(t => t.classList.remove('chat-locked'));
            tabs.querySelectorAll('[data-chat-lock]').forEach(b => {
              b.classList.remove('locked');
              b.setAttribute('aria-pressed', 'false');
              const k = b.getAttribute('data-chat-lock');
              const nm = k === 'dgg' ? 'DGG' : 'slot ' + (+k + 1);
              b.title = 'Lock this chat on screen';
              b.setAttribute('aria-label', 'Lock chat for ' + nm);
            });
          }
        }
        dggShowPanel();
      });
      return tab;
    } catch (e) { return null; }
  }
  function deckDggPanelActive() {
    try { return !!(dggPanelOn && dggTabWanted()); } catch (e) { return false; }
  }
  function dggShowPanel(force) {
    try {
      const body = document.getElementById('chatBody');
      const tabs = document.getElementById('chatTabs');
      if (!body) return false;
      if (tabs) tabs.querySelectorAll('.chat-tab').forEach(t => t.classList.toggle('active', t.hasAttribute('data-dgg-tab')));
      const existing = body.querySelector(':scope > iframe[data-dgg-embed="1"]');
      if (force !== true && existing && existing.isConnected && body.children.length === 1) {
        dggPanelOn = true;
        return true;
      }
      body.innerHTML = '';
      const f = document.createElement('iframe');
      f.setAttribute('data-dgg-embed', '1');
      f.src = DGG_EMBED;
      f.style.cssText = 'width:100%;height:100%;border:0;';
      body.appendChild(f);
      dggPanelOn = true;
      return true;
    } catch (e) { return false; }
  }
  (function() {
    try {
      // Slot-tab clicks return to slot chat; the DGG tab handles itself.
      const tabs = document.getElementById('chatTabs');
      if (tabs) tabs.addEventListener('click', (e) => {
        try { if (e.target.closest('[data-dgg-tab]')) return; } catch (err) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:313', err); }
        dggPanelOn = false;
      }, true);
      const __refreshChatsDgg = refreshChats;
      refreshChats = function(force) {
        const r = __refreshChatsDgg.apply(this, arguments);
        try {
          if (!dggTabWanted()) dggPanelOn = false;
          else if ((dggPanelOn || (typeof deckChatLockSlot === 'function' && deckChatLockSlot() === 'dgg')) && chatStackAll === 'tabs') dggShowPanel(force === true);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:322', e); }
        return r;
      };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:325', e); }
  })();
  function dggStandalone() {
    let bd = document.getElementById('dggStandalone');
    if (bd) { bd.classList.add('open'); return bd; }
    bd = msModal('dggStandalone', '<h2>DGG chat</h2>' +
      '<p class="hint">The destiny.gg room, live around the clock — no slot needed. Sending uses your destiny.gg login.</p>' +
      '<iframe src="' + DGG_EMBED + '" style="width:100%;height:62vh;border:0;border-radius:8px;background:#000;" allow="autoplay; encrypted-media"></iframe>' +
      '<div class="actions"><button type="button" class="primary" id="dggStClose">Close</button></div>', 'ms-modal');
    bd.querySelector('#dggStClose').addEventListener('click', () => {document.dispatchEvent(new Event('deck-hide-tooltip'));bd.remove();});
    return bd;
  }
  // DGG bigscreen: what the room is watching right now, by watcher count.
  function dggStreamUrl(platform, id) {
    return window.DeckChannelArtwork.identity({platform,id})?.url || null;
  }
  const dggArtwork=window.DeckChannelArtwork.create({
    getInfo:url=>deckVinfoGet(url),fetchInfo:url=>deckVinfoFetch(url,{live:true}),saveInfo:(url,info)=>deckVinfoSet(url,info),
    getPreview:url=>deckChanPrevSync(url),fetchPreview:(url,force)=>deckChanPrev(url,force),
    getAvatar:url=>avatarCacheGet(url),fetchAvatar:url=>deckAvatarResolve(url),saveAvatar:(url,img)=>avatarCacheSet(url,img),
    getVideoThumb:url=>deckTipThumb(url),getLiveThumb:url=>deckLiveThumb(url)
  });
  async function dggStreamsOpen(refresh) {
    if (!window.deck || !window.deck.dggStreams) { errorLine.textContent = 'DGG streams need the app bridge — restart Deck.'; return null; }
    const bd = msModal('dggStreamsModal', '<h2>DGG bigscreen</h2>' +
      '<p class="hint">What the room is watching now, by watcher count.</p>' +
      '<div id="dggStList"></div>' +
      '<div class="actions"><span class="hint" id="dggStInfo" style="margin:0;flex:1"></span><button type="button" id="dggStRefresh">Refresh</button><button type="button" class="primary" id="dggStClose">Close</button></div>', 'ms-modal');
    const platformLabel = p => ({ twitch: 'Twitch', kick: 'Kick', youtube: 'YouTube', linkers: 'Linkers' }[p] || p);
    const channelName = s => {
      const n = dggArtwork.snapshot(s)?.channelName || s.channelName || '';
      return n && n !== 'YouTube channel' ? n : 'Channel';
    };
    const streamTitle = s => dggArtwork.snapshot(s)?.title || s.title || '';
    const keyOf = s => String(s.platform || '') + ':' + String(s.id || '');
    let loadSeq = 0;
    let observer = null, jobs = [], running = 0, rowsByKey = new Map();
    const alive = seq => bd.isConnected && seq === loadSeq;
    const pump = () => {
      while (bd.isConnected && running < 3 && jobs.length) {
        const job = jobs.shift(); if (!alive(job.seq)) continue; running++;
        dggArtwork.resolve(job.item, job.force).then(meta => { if (alive(job.seq) && job.row.isConnected) job.paint(meta); }).catch(() => {}).finally(() => { running--; pump(); });
      }
    };
    let autoRefreshTimer = null;
    const disposed = new MutationObserver(() => { if (!bd.isConnected) { jobs = []; observer?.disconnect(); if (autoRefreshTimer) { clearInterval(autoRefreshTimer); autoRefreshTimer = null; } disposed.disconnect(); } });
    disposed.observe(bd.parentNode, { childList: true });
    const paintImage = (container, src) => {
      if (!container) return;
      const img = container.querySelector('img'), safe = window.DeckChannelArtwork.image(src);
      if (!img || !safe || img.getAttribute('src') === safe || img.dataset.failedSrc === safe) return;
      img.classList.remove('loaded'); img.onload = () => { if (img.isConnected) img.classList.add('loaded'); };
      img.onerror = () => { img.dataset.failedSrc = safe; img.removeAttribute('src'); img.classList.remove('loaded'); };
      img.src = safe;
    };
    const setupArtwork = (seq, body, force) => {
      jobs = []; observer?.disconnect(); observer = null;
      const work = new Map();
      body.querySelectorAll('tr.dgg-stream').forEach(tr => {
        const s = rowsByKey.get(tr.dataset.rowKey);
        if (!s) return;
        const url = dggStreamUrl(s.platform, s.id);
        if (!url) return;
        const paint = (meta = dggArtwork.snapshot(s)) => {
          if (!alive(seq) || !tr.isConnected || !meta) return;
          s.channelName = meta.channelName; s.title = meta.title;
          const name = tr.querySelector('.lp-m'); if (name) name.textContent = meta.channelName;
          const title = tr.querySelector('.dgg-stream-title'); if (title) title.textContent = meta.title || '';
          const type=tr.querySelector('.dgg-media-type');if(type)type.textContent=meta.mediaType;
          const viewers=tr.querySelector('.dgg-provider-viewers');if(viewers){viewers.textContent=meta.mediaType==='LIVE'&&meta.viewers!=null?Number(meta.viewers).toLocaleString():meta.mediaType==='Offline'?'Offline':meta.mediaType==='VOD'?'VOD':'Unavailable';viewers.title='Concurrent viewers on '+platformLabel(s.platform)+'. DGG watchers are counted separately.';if(meta.mediaType==='LIVE'){viewers.dataset.vvUrl=url;viewers.dataset.vvFmt='number';viewers.dataset.vvEmpty='Unavailable';}else delete viewers.dataset.vvUrl;}
          const combo = tr.querySelector('.dgg-avatar-combo'); if (combo) combo.title = meta.channelName + ' · ' + platformLabel(s.platform);
          const initial = tr.querySelector('.dgg-stream-avatar > span'); if (initial) initial.textContent = Array.from(meta.channelName || '?')[0]?.toUpperCase() || '?';
          paintImage(tr.querySelector('.dgg-stream-avatar'), meta.avatar);
          paintImage(tr.querySelector('.dgg-stream-thumb'), meta.thumb);
          tr.querySelector('[data-a="queue"]')?.setAttribute('aria-label', 'Queue ' + meta.channelName);
          tr.querySelector('[data-a="play"]')?.setAttribute('aria-label', 'Play ' + meta.channelName);
        };
        paint();
        work.set(tr, { item: { ...s, channelName: s.channelName === 'YouTube channel' ? '' : s.channelName }, seq, row: tr, paint, force });
      });
      if (typeof IntersectionObserver === 'function') {
        const root = bd.querySelector('#dggStList .dt-scroll') || null;
        observer = new IntersectionObserver(entries => {
          for (const entry of entries) if (entry.isIntersecting) {
            observer?.unobserve(entry.target); const job = work.get(entry.target);
            if (job) { jobs.push(job); work.delete(entry.target); }
          }
          pump();
        }, { root, rootMargin: '160px' });
        work.forEach((_, row) => observer.observe(row));
      } else { jobs.push(...work.values()); pump(); }
    };
    const tableConfig = (rows, seq, force) => ({
      id: 'dgg-bigscreen',
      label: 'DGG bigscreen',
      rows,
      defaultSort: 'watching',
      defaultDir: -1,
      rowKey: keyOf,
      rowAttributes: (s, i) => 'class="nch-row dgg-stream" tabindex="0" data-tip-url="' + escHtml(dggStreamUrl(s.platform, s.id) || '') + '" data-j="' + i + '" draggable="true" data-drag-url="' + escHtml(dggStreamUrl(s.platform, s.id) || '') + '"',
      empty: 'Nobody is watching anything countable right now.',
      columns: [
        { id: 'preview', className:'dgg-col-preview', label: 'Preview', sort: false, search: false, hideable: false, export: false,
          render: s => '<span class="dgg-stream-thumb" aria-hidden="true">' + deckIcon('film') + '<img alt="" loading="lazy" decoding="async"></span><span class="dgg-media-type">'+escHtml(dggArtwork.snapshot(s)?.mediaType||'Unknown')+'</span>' },
        { id: 'channel', className:'dgg-col-channel', label: 'Channel', hideable: false,
          value: s => channelName(s),
          text: s => channelName(s) + ' (' + platformLabel(s.platform) + ')',
          render: s => '<span class="dgg-table-channel"><span class="dk-avp dgg-avatar-combo" title="' + escHtml(channelName(s) + ' · ' + platformLabel(s.platform)) + '"><span class="dgg-stream-avatar" aria-hidden="true"><span>' + escHtml(Array.from(channelName(s))[0]?.toUpperCase() || '?') + '</span><img alt="" loading="lazy" decoding="async"></span>' + deckPlatSvg(s.platform, 'dk-plat-badge') + '</span><span class="lp-m">' + escHtml(channelName(s)) + '</span></span>' },
        { id: 'title', className:'dgg-col-title', label: 'Title', value: s => streamTitle(s), render: s => '<span class="dgg-stream-title">' + escHtml(streamTitle(s)) + '</span>' },
        { id: 'watching', className:'dgg-col-watching', label: 'Watching in DGG', value: s => Number(s.watchers) || 0,
          text: s => Number(s.watchers || 0).toLocaleString(), render: s => '<span class="dgg-watching">' + escHtml(Number(s.watchers || 0).toLocaleString()) + '</span>' },
        { id:'viewers',className:'dgg-col-viewers',label:'Stream viewers',value:s=>dggArtwork.snapshot(s)?.viewers??-1,text:s=>dggArtwork.snapshot(s)?.viewers??'',render:s=>'<span class="dgg-provider-viewers">'+escHtml(dggArtwork.snapshot(s)?.viewers?.toLocaleString()||'Unavailable')+'</span>' },
        { id: 'actions', className:'dgg-col-actions', label: 'Actions', sort: false, search: false, hideable: false, export: false,
          render: s => '<span class="dgg-stream-actions"><button type="button" data-a="queue">' + deckIcon('queue') + 'Queue</button><button type="button" data-a="play" class="primary">' + deckIcon('play') + 'Play</button></span>' }
      ],
      filters: [{ id: 'platform', label: 'Platform', options: rows => [...new Set(rows.map(s => s.platform))].sort().map(p => [p, platformLabel(p)]), test: (s, v) => s.platform === v }],
      afterPaint: body => setupArtwork(seq, body, force)
    });
    const load = async (ref, silent) => {
      const seq = ++loadSeq;
      const force = !!ref;
      const host = bd.querySelector('#dggStList');
      if (!silent) {
        bd.querySelector('#dggStInfo').textContent = 'Asking the room…';
        if (!host.classList.contains('deck-data-table')) DeckTables.mount(host, { ...tableConfig([], seq, force), busy: true });
      }
      let r = null;
      try { r = await window.deck.dggStreams(force ? { refresh: true } : null); } catch (e) { r = { ok: false, error: String((e && e.message) || e).slice(0, 80) }; }
      if (!bd.isConnected || seq !== loadSeq) return;
      const rows = ((r && r.ok && r.streams) || []).filter(s => dggStreamUrl(s.platform, s.id));
      rowsByKey = new Map(rows.map(s => [keyOf(s), s]));
      const namesAge = r && typeof r.namesAgeMs === 'number' && r.namesAgeMs >= 0 ? r.namesAgeMs : null;
      const updatedTxt = namesAge != null && namesAge < 60000 ? ' · updated ' + Math.max(1, Math.round(namesAge / 1000)) + 's ago · auto-updates every 30s' : ' · auto-updates every 30s';
      bd.querySelector('#dggStInfo').textContent = rows.length
        ? (rows.length + (rows.length === 1 ? ' stream' : ' streams') + updatedTxt)
        : ((r && (r.error || r.note)) || '');
      DeckTables.mount(host, { ...tableConfig(rows, seq, force), busy: false, error: (r && !r.ok && r.error) || '' });
      if (r && r.ok && r.hasNames === false && bd.isConnected) {
        setTimeout(() => { if (bd.isConnected && seq === loadSeq) load(false, true); }, 3000);
      }
    };
    bd.querySelector('#dggStClose').addEventListener('click', () => bd.remove());
    bd.querySelector('#dggStRefresh').addEventListener('click', () => load(true, false));
    autoRefreshTimer = setInterval(() => {
      if (bd.isConnected && !document.hidden) load(false, true);
    }, 30000);
    bd.querySelector('#dggStList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (!b) return;
      const tr = b.closest('tr');
      const s = tr && rowsByKey.get(tr.dataset.rowKey);
      if (!s) return;
      const url = dggStreamUrl(s.platform, s.id);
      if (!url) return;
      try {
        if (b.dataset.a === 'play') { bd.remove(); loadUrl(url, activeSlot); }
        else {
          e.stopPropagation();
          const lbl = s.platform + ' · ' + channelName(s);
          if (typeof deckAddMenuOpen === 'function') { deckAddMenuOpen(b, url, lbl); return; }
          if (typeof deckQueueAddItem === 'function' && deckInQueue(url) < 0) {
            deckQueueAddItem(url, lbl);
            try { saveQueue(); renderQueue(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:382', err); }
            errorLine.textContent = 'Queued from DGG bigscreen.';
          }
        }
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:385', err); }
    });
    load(!!refresh);
    return bd;
  }
  function dggChatSite() {
    try {
      if (window.deck && window.deck.openExternal) window.deck.openExternal('https://www.destiny.gg');
      else window.open('https://www.destiny.gg', '_blank');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:394', e); }
    return true;
  }
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#dggBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'dggBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'DGG chat (no slot needed)…'; b.addEventListener('click', () => dggStandalone()); menu.appendChild(b);
      }
      if (menu && !menu.querySelector('#dggBsBtn')) {
        const b2 = document.createElement('button'); b2.type = 'button'; b2.id = 'dggBsBtn'; b2.setAttribute('data-dm', '1');
        b2.textContent = 'DGG bigscreen: what the room is watching…'; b2.addEventListener('click', () => dggStreamsOpen()); menu.appendChild(b2);
      }
      const syncDgg = () => { try { const el = document.getElementById('setDggMode'); if (el) el.value = deckDggMode(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:408', e); } };
      const saveDgg = () => { try { const el = document.getElementById('setDggMode'); if (el) deckDggMode(el.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:409', e); } };
      const b = document.getElementById('settingsBtn'); if (b) b.addEventListener('click', () => setTimeout(syncDgg, 80));
      const s = document.getElementById('settingsSave'); if (s) deckSettingsOnCommit(s, saveDgg);
      deckPaletteExtra.push(
        { label: 'DGG chat for destiny streams: platform / DGG / both', run: () => dggToggle(), hay: 'destiny dgg chat read live both together' },
        { label: 'Watch this slot with DGG chat: on / off', run: () => dggPinToggle(), hay: 'destiny dgg pin slot video watch with' },
        { label: 'DGG chat (no slot needed)…', run: () => dggStandalone(), hay: 'destiny dgg chat room standalone window' },
        { label: 'DGG bigscreen: what the room is watching…', run: () => dggStreamsOpen(), hay: 'destiny dgg bigscreen streams watching viewers' },
        { label: 'Chat on destiny.gg (opens your browser)', run: () => dggChatSite(), hay: 'destiny dgg send write chat site' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:419', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      dggMode: (v) => (v === undefined ? deckDggMode() : dggToggle(v)),
      dggPin: (url) => dggPinToggle(url),
      dggPinned: (url) => dggPinned(url),
      dggKey: (url) => { try { return deckLcKey({ parsed: parseUrl(url), url }); } catch (e) { return null; } },
      dggApplies: (s) => deckDggApplies(s),
      dggParse: (u) => { try { return parseUrl(u); } catch (e) { return null; } },
      dggSrc: (u) => { try { return buildChatSrc(parseUrl(u)); } catch (e) { return null; } },
      dggSendTarget: () => { try { return deckSendTarget(); } catch (e) { return null; } },
      dggStandalone: () => { dggStandalone(); return true; },
      dggStreams: (refresh) => dggStreamsOpen(refresh),
      dggTabTitle: (i) => deckChatTabTitle(typeof i === 'number' ? i : activeSlot),
      dggVinfo: (url, patch) => { try { if (patch) deckVinfoSet(url, patch); return deckVinfoGet(url) || {}; } catch (e) { return {}; } },
      dggForceLive: (i) => { try { const s = slots[typeof i === 'number' ? i : activeSlot]; if (!s || !s.url) return false; liveStatus[s.url] = 'on'; return s.url; } catch (e) { return false; } },
      dggSlot: (i) => { try { const s = slots[typeof i === 'number' ? i : 0]; if (!s || !s.parsed) return null; return { kind: s.parsed.kind, channel: s.parsed.channel || null, live: liveStatus[s.url] || null, readable: deckLiveReadable(s), key: deckLcKey(s) }; } catch (e) { return { err: String(e) }; } },
      dggFrame: (raw) => { // offline unit seam: parse one `TYPE <json>` frame
        try {
          const sp = String(raw).indexOf(' ');
          return { type: sp < 0 ? raw : raw.slice(0, sp), json: JSON.parse(sp < 0 ? '{}' : raw.slice(sp + 1)) };
        } catch (e) { return null; }
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('127-destiny-chat:444', e); }
