  // ═══ Kick native live chat · countdown cards (premieres, schedules, drops) ═══

  // ——— Kick live chat, natively in the chat pane ———
  // The pane reads Kick's chat itself (the same reader as "Chats: merged") and
  // shows it with Deck's emotes, filters, search and highlight words — instead
  // of Kick's popout page. Reading only; Kick's page (button) lets you send.
  function kcOn() { try { return localStorage.getItem('deck_kick_native') !== '0'; } catch (e) { return true; } }
  const KC_LABEL = { live: 'live', connected: 'connected', connecting: 'connecting…', reconnecting: 'reconnecting…', error: 'unavailable' };
  function kcPane(i) {
    deckLiveChatEnsure(i);
    const box = document.createElement('div');
    box.className = 'kchat';
    box.dataset.slot = String(i);
    box.innerHTML = '<div class="kchat-h"><span class="kchat-dot"></span><span class="kchat-st">connecting…</span><span class="kchat-n"></span>' +
      '<button type="button" class="kchat-web" title="Show Kick’s own chat page instead (lets you send messages)">Kick’s chat ↗</button></div><div class="kchat-list vod-merged dk-allchat"></div>';
    box.querySelector('.kchat-web').addEventListener('click', () => {
      try { localStorage.setItem('deck_kick_native', '0'); } catch (e) {}
      refreshChats();
      errorLine.textContent = 'Showing Kick’s own chat. Ctrl+K ▸ “Kick chat: native” switches back.';
    });
    setTimeout(() => kcRender(box), 0);
    return box;
  }
  function kcRender(box) {
    try {
      if (!box.isConnected) return;
      const i = +box.dataset.slot;
      const s = slots[i];
      if (!s || !s.parsed || s.parsed.kind !== 'kick') return;
      if (!DECK_LC[i]) deckLiveChatEnsure(i);
      const st = DECK_LC[i];
      if (!st) return;
      st.seen = Date.now();   // keeps the reader alive while this pane is up
      if (deckChatHoverPause) return;
      const q = deckChatSearchQ(), cf = deckChatFilters();
      const last = st.msgs.length ? st.msgs[st.msgs.length - 1].id : '';
      const sig = st.status + '|' + st.msgs.length + '|' + last + '|' + q + '|' + JSON.stringify(cf);
      if (box._sig === sig) return;
      box._sig = sig;
      const stEl = box.querySelector('.kchat-st');
      stEl.textContent = KC_LABEL[st.status] || st.status;
      box.querySelector('.kchat-dot').className = 'kchat-dot st-' + st.status;
      box.querySelector('.kchat-n').textContent = st.msgs.length ? st.msgs.length + ' msgs' : '';
      const list = box.querySelector('.kchat-list');
      const sc = box.querySelector('.kchat-list');
      const follow = (sc.scrollHeight - sc.scrollTop - sc.clientHeight) < 120;
      const vis = st.msgs.filter(m => deckRowMatches(m, q) && deckMsgFiltered(m, i, cf) === 'show').slice(-200);
      if (!vis.length) {
        box._rk = ''; box._lastId = '';
        list.innerHTML = '<div class="vod-chat-empty">' + (st.status === 'error' ? escHtml(st.err || 'Kick chat unavailable.') : (q ? 'No messages match “' + escHtml(q) + '”.' : 'Waiting for chat messages…')) + '</div>';
        return;
      }
      const rowHtml = (m) => {
        const hl = deckMsgHighlight(m, cf);
        if (hl) deckMaybeNotifyHighlight(m, i, hl);
        let body = '';
        try { body = deckLcRowHtml(m, i); } catch (e) { body = escHtml((m.user || '?') + ': ' + (m.text || '')); }
        return '<div class="vc-row' + (hl ? ' vc-hl' : '') + '">' + body + '</div>';
      };
      // Append only the new messages: rebuilding the whole list every tick
      // re-created every emote and badge image (visible flicker).
      const rk = q + '|' + JSON.stringify(cf) + '|' + deckChatEmoteSig(i);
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
      if (follow) list.scrollTop = list.scrollHeight;
    } catch (e) {}
  }
  setInterval(() => { document.querySelectorAll('.kchat').forEach(kcRender); }, 600);
  const __buildChatIframeKc = buildChatIframe;
  buildChatIframe = function(parsed) {
    try {
      if (parsed && parsed.kind === 'kick' && parsed.channel && kcOn()) {
        const i = slots.findIndex(s => s && s.parsed === parsed);
        if (i >= 0) return kcPane(i);
      }
    } catch (e) {}
    return __buildChatIframeKc.apply(this, arguments);
  };
  function kcToggle(force) {
    const on = typeof force === 'boolean' ? force : !kcOn();
    try { localStorage.setItem('deck_kick_native', on ? '1' : '0'); } catch (e) {}
    refreshChats();
    errorLine.textContent = on ? 'Kick chat: native pane (Deck’s emotes, filters, search).' : 'Kick chat: Kick’s own page.';
  }
  (function() {
    const cb = document.getElementById('setKickNative');
    if (cb) { cb.checked = kcOn(); cb.addEventListener('change', () => kcToggle(cb.checked)); }
    deckPaletteExtra.push({ label: 'Kick chat: native pane ⇄ Kick’s own page', run: () => kcToggle(), icon: 'chat', hay: 'kick chat native live pane' });
  })();

  // ═══ Countdown cards ═══
  const EV_KEY = 'deck_events_v1';
  const EV = { list: [], fav: {}, slotInfo: {}, drops: {}, done: {}, busy: false, lastFav: 0 };
  function evLoad() { try { const o = JSON.parse(localStorage.getItem(EV_KEY) || 'null'); if (o && Array.isArray(o.pins)) return o; } catch (e) {} return { pins: [], handled: {} }; }
  function evSave(o) { try { localStorage.setItem(EV_KEY, JSON.stringify(o)); } catch (e) {} }
  function evAutoDefault() { try { return localStorage.getItem('deck_events_auto') !== '0'; } catch (e) { return true; } }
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
  async function evRefresh(full) {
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
    } catch (e) {}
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
        try { pbPaintPills(i); } catch (e) {}
      }
    } catch (e) {}
  }
  setInterval(evDropsTick, 60000);
  setTimeout(evDropsTick, 8000);
  setInterval(() => evRefresh(false), 5 * 60 * 1000);
  setTimeout(() => evRefresh(true), 6000);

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
        chip.addEventListener('click', () => evOpen());
        const host = document.querySelector('.header-actions');
        if (host) host.insertBefore(chip, host.firstChild);
      }
      chip.style.display = '';
      const left = n.start - Date.now();
      chip.textContent = '⏱ ' + String(n.title).slice(0, 26) + ' · ' + evFmt(left);
      chip.title = (n.platform === 'youtube' ? (n.premiere ? 'Premiere' : 'Scheduled stream') : 'Twitch schedule') + ' — ' + new Date(n.start).toLocaleString() + '\nClick for all upcoming events';
      chip.classList.toggle('soon', left < 5 * 60 * 1000);
    } catch (e) {}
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
    } catch (err) {}
    if (!live) { if (Date.now() - e.start > 40 * 60 * 1000) EV.done[e.key] = 'expired'; return; }
    EV.done[e.key] = 'started';
    evRemovePin(e.ref, e.platform);
    try { if (typeof deckNotify === 'function') deckNotify({ title: 'Starting now: ' + e.title, body: e.channel || e.url, url: e.url }); } catch (err) {}
    if (!evAutoFor(e)) { errorLine.textContent = e.title + ' has started — Ctrl+K ▸ Upcoming events.'; return; }
    // The slot that holds the premiere reloads; otherwise a free slot takes it.
    let target = slots.findIndex((s, i) => i < layoutCount && s && s.url && (e.platform === 'youtube' ? (s.parsed && s.parsed.id === e.ref) : (s.parsed && s.parsed.channel && s.parsed.channel.toLowerCase() === e.ref)));
    if (target >= 0) { const u = slots[target].url; errorLine.textContent = e.title + ' is live — reloading slot ' + (target + 1) + '.'; loadUrl(u, target); return; }
    target = -1;
    for (let i = 0; i < layoutCount; i++) if (!slots[i]) { target = i; break; }
    if (target < 0 && layoutCount < MAX_SLOTS) { try { target = layoutCount; } catch (err) {} }
    if (target < 0) { errorLine.textContent = e.title + ' has started — no free slot to open it in.'; return; }
    errorLine.textContent = e.title + ' is live — opened in slot ' + (target + 1) + '.';
    loadUrl(e.url, target);
  }
  setInterval(() => {
    evPaintChip();
    evSlotCards();
    const now = Date.now();
    EV.list.forEach((e) => { if (e.start <= now + 1500) evStartCheck(e); });
    if (document.getElementById('evModal')) evPaintList();
  }, 1000);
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
    const av = e.avatar ? '<img class="ev-av" alt="" src="' + escHtml(e.avatar) + '">' : '';
    if (e.thumb) return '<span class="ev-media"><img class="ev-th" alt="" src="' + escHtml(e.thumb) + '">' + av + '</span>';
    if (e.avatar) return '<span class="ev-media ev-media-av"><img class="ev-bg" alt="" src="' + escHtml(e.avatar) + '">' + av + '</span>';
    return '<span class="ev-media ev-media-av">' + evInitial(e) + '</span>';
  }
  async function evImgRetry(img) {
    const src = img.getAttribute('src') || '';
    if (img.dataset.retried || !/^https:/i.test(src) || !window.deck || !window.deck.fetchImageData) return false;
    img.dataset.retried = '1';
    try { const r = await window.deck.fetchImageData(src); if (r && r.ok && r.dataUrl) { img.src = r.dataUrl; return true; } } catch (err) {}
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
        try { img = (typeof avatarCacheGet === 'function' && avatarCacheGet(e.url)) || null; } catch (err) {}
        try { if (!img && e.platform === 'twitch' && e.ref && typeof fetchTwitchAvatar === 'function') img = await fetchTwitchAvatar(e.ref); } catch (err) {}
        try { if (!img && e.channelId && typeof fetchYoutubeAvatar === 'function') img = await fetchYoutubeAvatar(e.channelId); } catch (err) {}
        try { if (!img && typeof deckAvatarResolve === 'function') img = await deckAvatarResolve(e.url); } catch (err) {}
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
        : '<div class="ms-empty">Nothing upcoming yet. Favorites are checked every 15 minutes (YouTube scheduled streams &amp; premieres, Twitch schedules); pin a premiere link or a Twitch channel above to be sure.</div>';
      box.querySelectorAll('.ev-row').forEach((row, j) => {
        const e = rows[j];
        try { evMediaWire(row, e); } catch (err) {}
        row.querySelector('b').textContent = e.title;
        row.querySelector('.ev-m span').textContent = (e.platform === 'youtube' ? (e.premiere ? 'YouTube premiere' : 'YouTube stream') : 'Twitch' + (e.game ? ' · ' + e.game : '')) + (e.channel ? ' · ' + e.channel : '') + ' · ' + new Date(e.start).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
      });
    }
    box.querySelectorAll('.ev-row').forEach((row) => {
      const e = EV.list.find(x => x.key === row.dataset.k);
      if (e) row.querySelector('.ev-cd').textContent = evFmt(e.start - now);
    });
  }
  function evOpen() {
    const bd = msModal('evModal', '<h2>Upcoming events</h2><p class="hint">Countdown cards for scheduled streams and premieres. When one starts, Deck opens it (in its slot, or a free one) and notifies you.</p>' +
      '<form class="pod-search" id="evForm"><input type="text" id="evInput" placeholder="Pin a premiere / scheduled-stream link, or a Twitch channel…" autocomplete="off"><button type="submit" class="primary">Pin</button></form>' +
      '<div class="ev-list" id="evList"></div>' +
      '<div class="row"><label for="evAutoAll">Open favorites’ events automatically when they start</label><input type="checkbox" id="evAutoAll"></div>' +
      '<div class="actions"><button type="button" id="evRefreshBtn">Check now</button><button type="button" class="primary" id="evClose">Close</button></div>', 'ms-modal');
    bd.querySelector('#evClose').addEventListener('click', () => bd.remove());
    bd.querySelector('#evForm').addEventListener('submit', async (e) => { e.preventDefault(); const i = bd.querySelector('#evInput'); await evAddPin(i.value); i.value = ''; evPaintList(); });
    bd.querySelector('#evRefreshBtn').addEventListener('click', async (e) => { e.target.disabled = true; await evRefresh(true); e.target.disabled = false; evPaintList(); });
    const all = bd.querySelector('#evAutoAll');
    all.checked = evAutoDefault();
    all.addEventListener('change', () => { try { localStorage.setItem('deck_events_auto', all.checked ? '1' : '0'); } catch (e) {} });
    bd.querySelector('#evList').addEventListener('click', (ev) => {
      const row = ev.target.closest('.ev-row');
      if (!row) return;
      const e = EV.list.find(x => x.key === row.dataset.k);
      if (!e) return;
      if (ev.target.closest('[data-x]')) { EV.done[e.key] = 'dismissed'; evRemovePin(e.ref, e.platform); evPaintList(); evPaintChip(); }
      else if (ev.target.closest('[data-open]')) { bd.remove(); loadUrl(e.url, activeSlot); }
      else if (ev.target.matches('[data-auto]')) evSetAuto(e.key, ev.target.checked);
    });
    evPaintList();
    evRefresh(false).then(evPaintList);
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
    } catch (e) {}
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
      evRefresh: (full) => evRefresh(full),
      drops: () => EV.drops
    });
  } catch (e) {}
