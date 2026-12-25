  // ═══ Kick native live chat · countdown cards (premieres, schedules, drops) ═══

  // ——— Kick live chat, natively in the chat pane ———
  // The pane reads Kick's chat itself (the same reader as "Chats: merged") and
  // shows it with Deck's emotes, filters, search and highlight words — instead
  // of Kick's popout page. Reading only; Kick's page (button) lets you send.
  function kcOn() { try { return localStorage.getItem('deck_kick_native') !== '0'; } catch (e) { return true; } }
  function tcOn() { try { return localStorage.getItem('deck_twitch_native') !== '0'; } catch (e) { return true; } }
  const KC_LABEL = { live: 'live', connected: 'connected', connecting: 'connecting…', reconnecting: 'reconnecting…', error: 'unavailable' };
  function kcPane(i) {
    deckLiveChatEnsure(i);
    const platform = slots[i].parsed.kind === 'twitch' ? 'Twitch' : 'Kick';
    const box = document.createElement('div');
    box.className = 'kchat';
    box.dataset.slot = String(i);
    box.innerHTML = '<div class="kchat-h"><span class="kchat-dot"></span><span class="kchat-st">connecting…</span><span class="kchat-n"></span>' +
      '<button type="button" class="kchat-web" title="Show ' + platform + '’s own chat page instead">' + platform + '’s chat ↗</button></div><div class="kchat-list vod-merged dk-allchat"></div>';
    box.querySelector('.kchat-web').addEventListener('click', () => {
      try { localStorage.setItem(platform === 'Twitch' ? 'deck_twitch_native' : 'deck_kick_native', '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:19', e); }
      const cb = document.getElementById(platform === 'Twitch' ? 'setTwitchNative' : 'setKickNative'); if (cb) cb.checked = false;
      refreshChats(true);
      errorLine.textContent = 'Showing ' + platform + '’s own chat. Ctrl+K ▸ “' + platform + ' chat: native” switches back.';
    });
    setTimeout(() => kcRender(box), 0);
    return box;
  }
  function kcRender(box) {
    try {
      if (!box.isConnected) return;
      const i = +box.dataset.slot;
      const s = slots[i];
      if (!s || !s.parsed || !/^(kick|twitch)$/.test(s.parsed.kind)) return;
      const platform = s.parsed.kind === 'twitch' ? 'Twitch' : 'Kick';
      if (!DECK_LC[i]) deckLiveChatEnsure(i);
      const st = DECK_LC[i];
      if (!st) return;
      st.seen = Date.now();   // keeps the reader alive while this pane is up
      if (!box._assetAt || Date.now() - box._assetAt > 30000) {
        box._assetAt = Date.now();
        ensureSlotChatAssets(i).then(() => { if (box.isConnected && slots[i] === s) kcRender(box); }).catch(() => {});
      }
      const list = box.querySelector('.kchat-list');
      if (deckChatIsReading(list)) return;
      const q = deckChatSearchQ(), cf = deckChatFilters();
      const last = st.msgs.length ? st.msgs[st.msgs.length - 1].id : '';
      const assets = deckChatEmoteSig(i);
      const sig = st.status + '|' + st.msgs.length + '|' + last + '|' + q + '|' + JSON.stringify(cf) + '|' + assets;
      if (box._sig === sig) return;
      box._sig = sig;
      const stEl = box.querySelector('.kchat-st');
      stEl.textContent = KC_LABEL[st.status] || st.status;
      box.querySelector('.kchat-dot').className = 'kchat-dot st-' + st.status;
      box.querySelector('.kchat-n').textContent = st.msgs.length ? st.msgs.length + ' msgs' : '';
      const vis = st.msgs.filter(m => deckRowMatches(m, q) && deckMsgFiltered(m, i, cf) === 'show').slice(-200);
      if (!vis.length) {
        box._rk = ''; box._lastId = '';
        list.innerHTML = '<div class="vod-chat-empty">' + (st.status === 'error' ? escHtml(st.err || platform + ' chat unavailable.') : (q ? 'No messages match “' + escHtml(q) + '”.' : 'Waiting for chat messages…')) + '</div>';
        return;
      }
      const rowHtml = (m) => {
        const hl = deckMsgHighlight(m, cf);
        if (hl) deckMaybeNotifyHighlight(m, i, hl);
        let body = '';
        try { body = deckLcRowHtml(m, i); } catch (e) { body = escHtml((m.user || '?') + ': ' + (m.text || '')); }
        return '<div class="vc-row' + (hl ? ' vc-hl' : '') + '" data-k="' + escHtml(i + '|' + String(m.id || '')) + '">' + body + '</div>';
      };
      // Append only the new messages: rebuilding the whole list every tick
      // re-created every emote and badge image (visible flicker). Include st.modRev
      // so moderation deletes/bans trigger a clean patch instead of leaving stale rows.
      const rk = q + '|' + JSON.stringify(cf) + '|' + deckChatEmoteSig(i) + '|' + (st.modRev || 0);
      const at = box._rk === rk && box._lastId ? vis.findIndex(m => m.id === box._lastId) : -1;
      if (at >= 0) {
        const fresh = vis.slice(at + 1);
        if (fresh.length) list.insertAdjacentHTML('beforeend', fresh.map(rowHtml).join(''));
        while (list.children.length > 200) list.firstElementChild.remove();
      } else {
        list.innerHTML = vis.map(rowHtml).join('');
      }
      box._rk = rk;
      box._lastId = vis[vis.length - 1].id || '';
      deckChatPinLatest(list);
      deckChatScheduleFollow();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:83', e); }
  }
  deckEvery(600, () => { document.querySelectorAll('.kchat').forEach(kcRender); }, { when: () => !document.hidden && slots.some(s => s && s.parsed && /^(kick|twitch)$/.test(s.parsed.kind)) });
  const __buildChatIframeKc = buildChatIframe;
  buildChatIframe = function(parsed) {
    try {
      if (parsed && parsed.channel && ((parsed.kind === 'kick' && kcOn()) || (parsed.kind === 'twitch' && tcOn()))) {
        const i = slots.findIndex(s => s && s.parsed === parsed);
        if (i >= 0) return kcPane(i);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:93', e); }
    return __buildChatIframeKc.apply(this, arguments);
  };
  function kcToggle(force) {
    const on = typeof force === 'boolean' ? force : !kcOn();
    try { localStorage.setItem('deck_kick_native', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:98', e); }
    refreshChats(true);
    errorLine.textContent = on ? 'Kick chat: native pane (Deck’s emotes, filters, search).' : 'Kick chat: Kick’s own page.';
  }
  function tcToggle(force) {
    const on = typeof force === 'boolean' ? force : !tcOn();
    try { localStorage.setItem('deck_twitch_native', on ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:104', e); }
    const cb = document.getElementById('setTwitchNative'); if (cb) cb.checked = on;
    refreshChats(true);
    errorLine.textContent = on ? 'Twitch chat: native pane (Twitch, 7TV, BTTV and FFZ emotes).' : 'Twitch chat: Twitch’s own page.';
  }
  (function() {
    const cb = document.getElementById('setKickNative');
    if (cb) { cb.checked = kcOn(); cb.addEventListener('change', () => kcToggle(cb.checked)); }
    deckPaletteExtra.push({ label: 'Kick chat: native pane ⇄ Kick’s own page', run: () => kcToggle(), icon: 'chat', hay: 'kick chat native live pane' });
    const tw = document.getElementById('setTwitchNative');
    if (tw) { tw.checked = tcOn(); tw.addEventListener('change', () => tcToggle(tw.checked)); }
    const settings = document.getElementById('settingsBtn');
    if (settings) settings.addEventListener('click', () => { if (tw) tw.checked = tcOn(); });
    deckPaletteExtra.push({ label: 'Twitch chat: native pane ⇄ Twitch’s own page', run: () => tcToggle(), icon: 'chat', hay: 'twitch chat emotes 7tv bttv ffz native live pane' });
  })();

  // ═══ Countdown cards ═══
  const EV_KEY = 'deck_events_v1';
  const EV = { list: [], fav: {}, slotInfo: {}, drops: {}, done: {}, busy: false, lastFav: 0 };
  function evLoad() { try { const o = JSON.parse(localStorage.getItem(EV_KEY) || 'null'); if (o && Array.isArray(o.pins)) return o; } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:123', e); } return { pins: [], handled: {} }; }
  function evSave(o) { try { localStorage.setItem(EV_KEY, JSON.stringify(o)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:124', e); } }
  function evAutoDefault() { try { return localStorage.getItem('deck_events_auto') !== '0'; } catch (e) { return true; } }
  // Master switch + cadence for everything automatic: countdown tracking,
  // auto-open and the periodic checks. Manual actions (opening the dialog,
  // Check now) always work.
  function evEventsOn() { try { return localStorage.getItem('deck_events_on') !== '0'; } catch (e) { return true; } }
  function evEventsMins() {
    try {
      const n = parseInt(localStorage.getItem('deck_events_mins'), 10);
      if (isFinite(n)) return Math.max(5, Math.min(1440, n));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:134', e); }
    return 60;
  }
  var evPollTimer = null;
  function evScheduleChecks() {
    try { if (evPollTimer) clearInterval(evPollTimer); evPollTimer = null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:139', e); }
    EV.pollMs = 0;
    if (!evEventsOn()) {
      // Off: no auto-schedule, no checks. Tracked events are dropped so
      // countdowns and auto-opens stop too; pins stay saved for a manual
      // Check now, and come back on the next check after re-enabling.
      EV.list = [];
      try { evPaintChip(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:146', e); }
      try { document.querySelectorAll('.ev-card').forEach(c => c.remove()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:147', e); }
      try { evPaintList(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:148', e); }
      return false;
    }
    const ms = evEventsMins() * 60000;
    EV.pollMs = ms;
    evPollTimer = setInterval(() => { try { evRefresh(false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:153', e); } }, ms);
    return true;
  }
  function deckFillEventsSettings() {
    try {
      const on = document.getElementById('setEventsOn');
      if (on) on.checked = evEventsOn();
      const mins = document.getElementById('setEventsMins');
      if (mins) mins.value = String(evEventsMins());
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:162', e); }
  }
  function deckSaveEventsSettings() {
    try {
      const on = document.getElementById('setEventsOn');
      if (on) { try { localStorage.setItem('deck_events_on', on.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:167', e); } }
      const mins = document.getElementById('setEventsMins');
      if (mins) {
        const n = parseInt(mins.value, 10);
        try { localStorage.setItem('deck_events_mins', String(isFinite(n) ? Math.max(5, Math.min(1440, n)) : 60)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:171', e); } }
      evScheduleChecks();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:173', e); }
  }
  function evFmt(ms) {
    if (ms <= 0) return 'now';
    let s = Math.floor(ms / 1000);
    const d = Math.floor(s / 86400); s -= d * 86400;
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); s -= m * 60;
    if (d) return d + 'd ' + h + 'h';
    if (h) return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    return m + ':' + String(s).padStart(2, '0');
  }
  const evYtId = (url) => { try { const p = parseUrl(url); return p && p.kind === 'youtube' ? p.id : null; } catch (e) { return null; } };
  const evTwLogin = (url) => { try { const p = parseUrl(url); return p && p.kind === 'twitch' ? String(p.channel).toLowerCase() : null; } catch (e) { return null; } };
  function evMerge(fresh, source) {
    const now = Date.now();
    fresh.forEach((e) => {
      if (!e.start || e.start < now - 45 * 60 * 1000 || e.start > now + 14 * 86400000) return;
      const i = EV.list.findIndex(x => x.key === e.key);
      const row = Object.assign({}, i >= 0 ? EV.list[i] : {}, e, { source: (i >= 0 && EV.list[i].source === 'pin') ? 'pin' : source });
      if (i >= 0) EV.list[i] = row; else EV.list.push(row);
    });
    EV.list.sort((a, b) => a.start - b.start);
  }
  function evYtEvent(r, id) {
    return { key: 'yt:' + id, platform: 'youtube', ref: id, title: r.title, channel: r.channel || '', start: r.start, thumb: r.thumb || ('https://i.ytimg.com/vi/' + id + '/mqdefault.jpg'), url: 'https://www.youtube.com/watch?v=' + id, premiere: !!r.premiere, channelId: r.channelId || '', avatar: r.avatar || '' };
  }
  async function evRefresh(full, manual) {
    if (!manual && !evEventsOn()) return;
    if (EV.busy || !window.deck) return;
    EV.busy = true;
    try {
      const st = evLoad();
      // Pinned premieres / streams.
      for (const p of st.pins) {
        if (p.platform === 'youtube' && window.deck.ytUpcomingVideo) {
          const r = await window.deck.ytUpcomingVideo(p.ref);
          if (r && r.ok && r.upcoming && r.start) evMerge([Object.assign(evYtEvent(r, p.ref), { source: 'pin', auto: p.auto !== false })], 'pin');
          else if (r && r.ok && !r.upcoming) { EV.list = EV.list.filter(x => x.key !== 'yt:' + p.ref); }
        } else if (p.platform === 'twitch' && window.deck.twitchEventInfo) {
          const r = await window.deck.twitchEventInfo(p.ref);
          if (r && r.ok && r.next) evMerge([{ key: 'tw:' + p.ref + ':' + r.next.start, platform: 'twitch', ref: p.ref, title: r.next.title || (r.name + ' stream'), channel: r.name, start: r.next.start, url: 'https://www.twitch.tv/' + p.ref, game: r.next.game, avatar: r.avatar || '', source: 'pin', auto: p.auto !== false }], 'pin');
        }
      }
      // Favorites (a few per pass; the whole list every ~15 min).
      if (full || Date.now() - EV.lastFav > 15 * 60 * 1000) {
        EV.lastFav = Date.now();
        let n = 0;
        for (const f of favorites) {
          if (n >= 14) break;
          const p = parseUrl(f.url);
          if (!p) continue;
          if ((p.kind === 'youtube-channel') && window.deck.ytUpcomingChannel) {
            n++;
            const r = await window.deck.ytUpcomingChannel(p.channelId || (p.handle ? '@' + p.handle : f.url));
            if (r && r.ok) evMerge((r.events || []).map(e => Object.assign(evYtEvent(Object.assign({}, e, { channel: r.channel, avatar: r.avatar }), e.id), { title: e.title })), 'fav');
          } else if (p.kind === 'twitch' && window.deck.twitchEventInfo) {
            n++;
            const r = await window.deck.twitchEventInfo(p.channel);
            if (r && r.ok && r.next) evMerge([{ key: 'tw:' + p.channel.toLowerCase() + ':' + r.next.start, platform: 'twitch', ref: p.channel.toLowerCase(), title: r.next.title || (r.name + ' stream'), channel: r.name, start: r.next.start, url: f.url, game: r.next.game, avatar: r.avatar || '' }], 'fav');
          }
        }
      }
      // Loaded YouTube slots: is this video a premiere that has not started?
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        const id = s && s.parsed && s.parsed.kind === 'youtube' && s.parsed.id;
        if (!id || !window.deck.ytUpcomingVideo) continue;
        const known = EV.slotInfo[id];
        if (known && Date.now() - known.at < 60000 && !known.upcoming) continue;
        const r = await window.deck.ytUpcomingVideo(id);
        EV.slotInfo[id] = { at: Date.now(), upcoming: !!(r && r.ok && r.upcoming), start: r && r.start };
        if (r && r.ok && r.upcoming && r.start) evMerge([Object.assign(evYtEvent(r, id), { auto: evAutoDefault(), slot: true })], 'slot');
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:247', e); }
    EV.busy = false;
    evPaintChip();
  }
  // Drops: is a loaded Twitch stream's Drops tag on?
  async function evDropsTick() {
    try {
      if (!window.deck || !window.deck.twitchEventInfo) return;
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.parsed || s.parsed.kind !== 'twitch' || !s.parsed.channel) continue;
        const c = EV.drops[s.parsed.channel.toLowerCase()];
        if (c && Date.now() - c.at < 5 * 60 * 1000) { s._drops = c.on; continue; }
        const r = await window.deck.twitchEventInfo(s.parsed.channel);
        const on = !!(r && r.ok && r.live && r.drops);
        EV.drops[s.parsed.channel.toLowerCase()] = { at: Date.now(), on, game: r && r.game };
        s._drops = on;
        s._dropsGame = r && r.game;
        try { pbPaintPills(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:265', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:267', e); }
  }
  setInterval(evDropsTick, 60000);
  setTimeout(evDropsTick, 8000);
  evScheduleChecks();
  setTimeout(() => { try { if (evEventsOn()) evRefresh(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:272', e); } }, 6000);

  // Header chip + slot cards + auto-open.
  function evNext() { const now = Date.now(); return EV.list.find(e => e.start > now - 2 * 60 * 1000 && !EV.done[e.key]) || null; }
  function evPaintChip() {
    try {
      let chip = document.getElementById('evChip');
      const n = evNext();
      if (!n || n.start - Date.now() > 24 * 3600000) { if (chip) chip.style.display = 'none'; return; }
      if (!chip) {
        chip = document.createElement('button');
        chip.type = 'button'; chip.id = 'evChip'; chip.className = 'pin-btn ev-chip';
        chip.setAttribute('data-truncate', '');
        chip.addEventListener('click', () => evOpen());
        const host = document.querySelector('.header-actions');
        if (host) host.insertBefore(chip, host.firstChild);
      }
      chip.style.display = '';
      const left = n.start - Date.now();
      // Countdown first: when the header is tight the title, not the time, is clipped.
      chip.textContent = '⏱ ' + evFmt(left) + ' · ' + String(n.title).slice(0, 26);
      chip.title = (n.platform === 'youtube' ? (n.premiere ? 'Premiere' : 'Scheduled stream') : 'Twitch schedule') + ' — ' + deckDateTime(new Date(n.start)) + '\nClick for all upcoming events';
      chip.classList.toggle('soon', left < 5 * 60 * 1000);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:293', e); }
  }
  function evSlotCards() {
    for (let i = 0; i < MAX_SLOTS; i++) {
      const fr = pbFrameEl(i);
      if (!fr) continue;
      const s = slots[i];
      const id = s && s.parsed && s.parsed.kind === 'youtube' && s.parsed.id;
      const ev = id && EV.list.find(e => e.key === 'yt:' + id && e.start > Date.now() - 30 * 60 * 1000);
      let card = fr.querySelector('.ev-card');
      if (!ev || i >= layoutCount) { if (card) card.remove(); continue; }
      if (!card) {
        card = document.createElement('div');
        card.className = 'ev-card';
        card.innerHTML = '<div class="ev-t"></div><div class="ev-c"></div><label class="ev-a"><input type="checkbox"> open automatically when it starts</label>';
        card.querySelector('input').addEventListener('change', (e) => { ev.auto = e.target.checked; evSetAuto(ev.key, ev.auto); });
        fr.appendChild(card);
      }
      const left = ev.start - Date.now();
      card.querySelector('.ev-t').textContent = (ev.premiere ? 'Premiere' : 'Scheduled') + ' · ' + String(ev.title).slice(0, 60);
      card.querySelector('.ev-c').textContent = left > 0 ? 'starts in ' + evFmt(left) : 'starting…';
      const cb = card.querySelector('input');
      if (document.activeElement !== cb) cb.checked = ev.auto !== false;
    }
  }
  function evSetAuto(key, on) {
    const st = evLoad();
    const p = st.pins.find(x => ('yt:' + x.ref) === key || key.indexOf('tw:' + x.ref + ':') === 0);
    if (p) { p.auto = on; evSave(st); }
    const e = EV.list.find(x => x.key === key);
    if (e) e.auto = on;
    if (!p) { st.auto = st.auto || {}; st.auto[key] = on; evSave(st); }
  }
  function evAutoFor(e) {
    if (e.auto === false) return false;
    const st = evLoad();
    if (st.auto && st.auto[e.key] === false) return false;
    return e.source === 'fav' ? evAutoDefault() : true;
  }
  // When an event's time comes: wait for it to go live, then open it.
  async function evStartCheck(e) {
    if (EV.done[e.key]) return;
    if (e.checkAt && Date.now() < e.checkAt) return;
    e.checkAt = Date.now() + 10000;
    let live = false;
    try {
      if (e.platform === 'youtube') {
        const r = await window.deck.ytUpcomingVideo(e.ref);
        live = !!(r && r.ok && !r.upcoming && r.status !== 'LIVE_STREAM_OFFLINE');
      } else {
        const r = await window.deck.twitchEventInfo(e.ref);
        live = !!(r && r.ok && r.live);
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:346', err); }
    if (!live) { if (Date.now() - e.start > 40 * 60 * 1000) EV.done[e.key] = 'expired'; return; }
    EV.done[e.key] = 'started';
    evRemovePin(e.ref, e.platform);
    // Session floor: an event whose start time predates the app opening was
    // already started — open it, but don't toast for it.
    try {
      const boot = (function() { try { if (typeof deckSessionBootTs === 'number') return deckSessionBootTs; if (window.__deckBootTs) return window.__deckBootTs; } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:353', err); } return 0; })();
      if (!(e.start && boot && e.start < boot)) {
        try { if (typeof deckNotify === 'function') deckNotify({ title: 'Starting now: ' + e.title, body: e.channel || e.url, url: e.url, avatar: e.avatar, channelName: e.channel, liveKey: e.url }); } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:355', err); }
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:357', err); }
    if (!evAutoFor(e)) { errorLine.textContent = e.title + ' has started — Ctrl+K ▸ Upcoming events.'; return; }
    // The slot that holds the premiere reloads; otherwise a free slot takes it.
    let target = slots.findIndex((s, i) => i < layoutCount && s && s.url && (e.platform === 'youtube' ? (s.parsed && s.parsed.id === e.ref) : (s.parsed && s.parsed.channel && s.parsed.channel.toLowerCase() === e.ref)));
    if (target >= 0) { const u = slots[target].url; errorLine.textContent = e.title + ' is live — reloading slot ' + (target + 1) + '.'; loadUrl(u, target); return; }
    target = -1;
    for (let i = 0; i < layoutCount; i++) if (!slots[i]) { target = i; break; }
    if (target < 0 && layoutCount < MAX_SLOTS) { try { target = layoutCount; } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:364', err); } }
    if (target < 0) { errorLine.textContent = e.title + ' has started — no free slot to open it in.'; return; }
    errorLine.textContent = e.title + ' is live — opened in slot ' + (target + 1) + '.';
    loadUrl(e.url, target);
  }
  deckEvery(1000, () => {
    if (!evEventsOn() || (!EV.list.length && !document.getElementById('evModal'))) return;
    evPaintChip();
    evSlotCards();
    const now = Date.now();
    EV.list.forEach((e) => { if (e.start <= now + 1500) evStartCheck(e); });
    if (document.getElementById('evModal')) evPaintList();
  }, { when: () => !document.hidden && !deckAppHidden });
  function evRemovePin(ref, platform) {
    const st = evLoad();
    const n = st.pins.length;
    st.pins = st.pins.filter(p => !(p.ref === ref && p.platform === platform));
    if (st.pins.length !== n) evSave(st);
  }
  async function evAddPin(text) {
    text = String(text || '').trim();
    if (!text) return;
    const yid = evYtId(text) || (/^[A-Za-z0-9_-]{11}$/.test(text) ? text : null);
    const tw = evTwLogin(text) || (/^[A-Za-z0-9_]{3,25}$/.test(text) && !yid ? text.toLowerCase() : null);
    const st = evLoad();
    if (yid) {
      const r = await window.deck.ytUpcomingVideo(yid);
      if (!r || !r.ok) { errorLine.textContent = 'Could not read that video.'; return; }
      if (!r.upcoming) { errorLine.textContent = 'That video is not upcoming' + (r.live ? ' — it is live now.' : '.'); return; }
      if (!st.pins.some(p => p.ref === yid)) st.pins.push({ platform: 'youtube', ref: yid, auto: true, added: Date.now() });
      evSave(st);
      evMerge([Object.assign(evYtEvent(r, yid), { source: 'pin', auto: true })], 'pin');
      errorLine.textContent = 'Pinned “' + r.title.slice(0, 50) + '” — starts in ' + evFmt(r.start - Date.now()) + '.';
    } else if (tw) {
      const r = await window.deck.twitchEventInfo(tw);
      if (!r || !r.ok) { errorLine.textContent = 'Twitch channel “' + tw + '” not found.'; return; }
      if (!st.pins.some(p => p.ref === tw)) st.pins.push({ platform: 'twitch', ref: tw, auto: true, added: Date.now() });
      evSave(st);
      if (r.next) evMerge([{ key: 'tw:' + tw + ':' + r.next.start, platform: 'twitch', ref: tw, title: r.next.title || (r.name + ' stream'), channel: r.name, start: r.next.start, url: 'https://www.twitch.tv/' + tw, game: r.next.game, avatar: r.avatar || '', source: 'pin', auto: true }], 'pin');
      errorLine.textContent = r.live ? r.name + ' is live right now.' : (r.next ? 'Watching ' + r.name + '’s schedule — next stream in ' + evFmt(r.next.start - Date.now()) + '.' : r.name + ' has no scheduled stream; Deck will watch for one.');
    } else { errorLine.textContent = 'Paste a YouTube premiere / scheduled-stream link or a Twitch channel.'; return; }
    evPaintChip();
  }
  // Picture for an event row: the stream / premiere thumbnail with the
  // channel's profile picture on it; Twitch schedules (no thumbnail) show the
  // profile picture itself. Only when no picture exists at all: the channel's
  // initial on a colored circle. Twitch / Kick CDNs sometimes refuse direct
  // image loads, so a failed picture retries through the main-process proxy.
  function evInitial(e) {
    const n = String(e.channel || e.ref || e.title || '?').replace(/^[@#\s]+/, '');
    let h = 0;
    for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 360;
    return '<span class="ev-letter" style="background:hsl(' + h + ' 55% 42%)">' + escHtml((n.charAt(0) || '?').toUpperCase()) + '</span>';
  }
  function evMediaHtml(e) {
    const av = e.avatar ? '<img loading="lazy" decoding="async" class="ev-av" alt="" src="' + escHtml(e.avatar) + '">' : '';
    if (e.thumb) return '<span class="ev-media"><img loading="lazy" decoding="async" class="ev-th" alt="" src="' + escHtml(e.thumb) + '">' + av + '</span>';
    if (e.avatar) return '<span class="ev-media ev-media-av"><img loading="lazy" decoding="async" class="ev-bg" alt="" src="' + escHtml(e.avatar) + '">' + av + '</span>';
    return '<span class="ev-media ev-media-av">' + evInitial(e) + '</span>';
  }
  async function evImgRetry(img) {
    const src = img.getAttribute('src') || '';
    if (img.dataset.retried || !/^https:/i.test(src) || !window.deck || !window.deck.fetchImageData) return false;
    img.dataset.retried = '1';
    try { const r = await window.deck.fetchImageData(src); if (r && r.ok && r.dataUrl) { img.src = r.dataUrl; return true; } } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:428', err); }
    return false;
  }
  function evMediaWire(row, e) {
    const media = row.querySelector('.ev-media');
    if (!media) return;
    media.querySelectorAll('img').forEach((img) => {
      img.addEventListener('error', async () => {
        if (await evImgRetry(img)) return;
        if (img.classList.contains('ev-th')) { img.remove(); media.classList.add('ev-media-av'); if (!media.querySelector('.ev-av')) media.insertAdjacentHTML('beforeend', evInitial(e)); return; }
        if (img.classList.contains('ev-av') && e.avatar) { e.avatar = ''; }
        img.remove();
        if (!media.querySelector('img') && !media.querySelector('.ev-letter')) media.insertAdjacentHTML('beforeend', evInitial(e));
      });
    });
    // No profile picture from the event source: ask the avatar resolver.
    if (!e.avatar && !e._avTried) {
      e._avTried = true;
      (async () => {
        let img = null;
        try { img = (typeof avatarCacheGet === 'function' && avatarCacheGet(e.url)) || null; } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:448', err); }
        try { if (!img && e.platform === 'twitch' && e.ref && typeof fetchTwitchAvatar === 'function') img = await fetchTwitchAvatar(e.ref); } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:449', err); }
        try { if (!img && e.channelId && typeof fetchYoutubeAvatar === 'function') img = await fetchYoutubeAvatar(e.channelId); } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:450', err); }
        try { if (!img && typeof deckAvatarResolve === 'function') img = await deckAvatarResolve(e.url); } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:451', err); }
        if (!img) return;
        e.avatar = img;
        const box = document.getElementById('evList');
        if (box) box._sig = '';
        evPaintList();
      })();
    }
  }
  function evPaintList() {
    const box = document.getElementById('evList');
    if (!box) return;
    const now = Date.now();
    const rows = EV.list.filter(e => e.start > now - 40 * 60 * 1000 && !EV.done[e.key]);
    const sig = rows.map(r => r.key + r.start).join('|');
    if (box._sig !== sig) {
      box._sig = sig;
      box.innerHTML = rows.length ? rows.map((e, j) => '<div class="ev-row" data-k="' + escHtml(e.key) + '">' +
        evMediaHtml(e) +
        '<div class="ev-m"><b></b><span></span></div><div class="ev-cd"></div>' +
        '<label title="Open automatically when it starts"><input type="checkbox" data-auto="1"' + (evAutoFor(e) ? ' checked' : '') + '> auto</label>' +
        '<button type="button" data-open="1">Open</button><button type="button" data-x="1" title="Dismiss">×</button></div>').join('')
        : '<div class="ms-empty">Nothing upcoming yet. Favorites are checked every ' + (function() { try { const m = evEventsMins(); return m >= 60 && m % 60 === 0 ? (m === 60 ? 'hour' : (m / 60) + ' hours') : m + ' minutes'; } catch (e) { return 'hour'; } })() + ' (YouTube scheduled streams &amp; premieres, Twitch schedules); pin a premiere link or a Twitch channel above to be sure.</div>';
      box.querySelectorAll('.ev-row').forEach((row, j) => {
        const e = rows[j];
        try { evMediaWire(row, e); } catch (err) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:476', err); }
        row.querySelector('b').textContent = e.title;
        row.querySelector('.ev-m span').textContent = (e.platform === 'youtube' ? (e.premiere ? 'YouTube premiere' : 'YouTube stream') : 'Twitch' + (e.game ? ' · ' + e.game : '')) + (e.channel ? ' · ' + e.channel : '') + ' · ' + deckDateTime(new Date(e.start));
      });
    }
    box.querySelectorAll('.ev-row').forEach((row) => {
      const e = EV.list.find(x => x.key === row.dataset.k);
      if (e) row.querySelector('.ev-cd').textContent = evFmt(e.start - now);
    });
  }
  function evOpen() {
    const bd = msModal('evModal', '<h2>Upcoming events</h2><p class="hint">Countdown cards for scheduled streams and premieres. When one starts, Deck opens it (in its slot, or a free one) and notifies you.</p>' +
      '<form class="pod-search" id="evForm"><input type="text" id="evInput" aria-label="Scheduled stream or channel link" placeholder="Pin a premiere / scheduled-stream link, or a Twitch channel…" autocomplete="off"><button type="submit" class="primary">Pin</button></form>' +
      '<div class="ev-list" id="evList"></div>' +
      '<div class="row"><label for="evAutoAll">Open favorites’ events automatically when they start</label><input type="checkbox" id="evAutoAll"></div>' +
      '<div class="actions"><button type="button" id="evRefreshBtn">Check now</button><button type="button" id="evClearAll" title="Dismiss every countdown card (pins stay saved)">Dismiss cards</button><button type="button" class="primary" id="evClose">Close</button></div>', 'ms-modal');
    bd.querySelector('#evClose').addEventListener('click', () => bd.remove());
    bd.querySelector('#evClearAll').addEventListener('click', async () => {
      if (!EV.list.length) return;
      if (!(await deckConfirm('Dismiss every upcoming event?', 'All countdown cards go away. Pinned links stay saved and cards return as their times update.', 'Dismiss all'))) return;
      EV.list.forEach(e => { EV.done[e.key] = 'dismissed'; });
      evPaintList(); evPaintChip();
    });
    bd.querySelector('#evForm').addEventListener('submit', async (e) => { e.preventDefault(); const i = bd.querySelector('#evInput'); await evAddPin(i.value); i.value = ''; evPaintList(); });
    bd.querySelector('#evRefreshBtn').addEventListener('click', async (e) => { e.target.disabled = true; await evRefresh(true, true); e.target.disabled = false; evPaintList(); });
    const all = bd.querySelector('#evAutoAll');
    all.checked = evAutoDefault();
    all.addEventListener('change', () => { try { localStorage.setItem('deck_events_auto', all.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:503', e); } });
    bd.querySelector('#evList').addEventListener('click', (ev) => {
      const row = ev.target.closest('.ev-row');
      if (!row) return;
      const e = EV.list.find(x => x.key === row.dataset.k);
      if (!e) return;
      if (ev.target.closest('[data-x]')) { EV.done[e.key] = 'dismissed'; evRemovePin(e.ref, e.platform); evPaintList(); evPaintChip(); }
      else if (ev.target.closest('[data-open]')) { loadUrl(e.url, activeSlot); }
      else if (ev.target.matches('[data-auto]')) evSetAuto(e.key, ev.target.checked);
    });
    try {
      deckListKeys(bd.querySelector('#evList'), {
        itemSel: '.ev-row',
        onPick: (row) => { const b = row.querySelector('[data-open]'); if (b) b.click(); },
        onDelete: (row) => { const b = row.querySelector('[data-x]'); if (b) b.click(); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:519', e); }
    evPaintList();
    evRefresh(false, true).then(evPaintList);
    return bd;
  }
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#evBtn')) {
        const b = document.createElement('button'); b.type = 'button'; b.id = 'evBtn'; b.setAttribute('data-dm', '1');
        b.textContent = 'Upcoming events: premieres & schedules…'; b.title = 'Countdown cards, auto-open when they start';
        b.addEventListener('click', () => evOpen()); menu.appendChild(b);
      }
      deckPaletteExtra.push({ label: 'Upcoming events: premieres, schedules, drops…', run: () => evOpen(), hay: 'premiere countdown schedule twitch drops upcoming live' });
      if (!DECK_SC.defs.some(x => x.id === 'events')) DECK_SC.defs.push({ id: 'events', label: 'Upcoming events (countdown cards)', def: '' });
      deckRebuildShortcutIndex();
      const __runEv = deckRunAction;
      deckRunAction = function(id) { if (id === 'events') { evOpen(); return true; } return __runEv.apply(this, arguments); };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:537', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      kickNative: () => kcOn(),
      kickPane: (i) => { const p = document.querySelector('.kchat[data-slot="' + i + '"]'); return p ? { status: (p.querySelector('.kchat-st') || {}).textContent, rows: p.querySelectorAll('.kchat-list .vc-row').length } : null; },
      evList: () => EV.list.map(e => ({ key: e.key, title: e.title, start: e.start, source: e.source, auto: evAutoFor(e) })),
      evAdd: (t) => evAddPin(t),
      evInject: (e) => { EV.list.push(e); EV.list.sort((a, b) => a.start - b.start); evPaintChip(); return EV.list.length; },
      evOpen: () => { evOpen(); return true; },
      evDone: () => Object.assign({}, EV.done),
      evFmt: (ms) => evFmt(ms),
      evRefresh: (full, manual) => evRefresh(full, manual),
      evCfg: (v) => {
        if (v !== undefined) {
          try {
            if (v.on !== undefined) localStorage.setItem('deck_events_on', v.on ? '1' : '0');
            if (v.mins !== undefined) localStorage.setItem('deck_events_mins', String(Math.max(5, Math.min(1440, parseInt(v.mins, 10) || 60))));
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:555', e); }
          evScheduleChecks();
        }
        return { on: evEventsOn(), mins: evEventsMins(), pollMs: EV.pollMs || 0 };
      },
      drops: () => EV.drops
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('56-kick-chat-events:562', e); }
