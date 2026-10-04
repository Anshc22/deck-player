  // ——— All chats merged: one live timeline across Twitch, Kick and YouTube ———
  // "Chats: merged" now reads each live chat itself (read-only) and shows every
  // message in one timeline with its platform mark and slot: Twitch over its
  // anonymous IRC socket, Kick over its Pusher socket, YouTube through
  // main-modules/live-chat. VOD replays join the same timeline as they play.
  // Emotes: Twitch, BTTV, FFZ, 7TV, Kick, YouTube. The chat search box filters
  // it, highlight words mark (and ping), and the filters above apply.
  const DECK_LC = {};          // slot -> reader state
  const DECK_LC_MAX = 400;
  function deckLiveReadable(s) {
    try {
      if (!s || !s.parsed || !chatable(s) || vodReplayable(s)) return false;
      const k = s.parsed.kind;
      if (k === 'twitch' || k === 'kick') return !!s.parsed.channel;
      if (k === 'youtube' || k === 'youtube-channel') return !!s.parsed.id;
    } catch (e) {}
    return false;
  }
  function deckLcKey(s) { const k = s.parsed.kind; return k.indexOf('youtube') === 0 ? 'yt:' + s.parsed.id : k + ':' + String(s.parsed.channel).toLowerCase(); }
  function deckLcPush(i, st, m) {
    if (DECK_LC[i] !== st) return;
    if (st.ids[m.id]) return;
    st.ids[m.id] = 1;
    m.arrived = Date.now();
    m.t = 0;
    st.msgs.push(m);
    if (st.msgs.length > DECK_LC_MAX) { const old = st.msgs.splice(0, st.msgs.length - DECK_LC_MAX); old.forEach(o => delete st.ids[o.id]); }
    st.status = 'live';
    deckLcRenderSoon();
  }
  function deckLcStop(i) {
    const st = DECK_LC[i];
    if (!st) return;
    st.dead = true;
    try { if (st.ws) st.ws.close(); } catch (e) {}
    clearTimeout(st.timer);
    delete DECK_LC[i];
  }
  // IRC line → { tags, prefix, cmd, chan, text }
  function deckIrcParse(line) {
    const tags = {};
    let rest = line;
    if (line.charAt(0) === '@') {
      const sp = line.indexOf(' ');
      line.slice(1, sp).split(';').forEach(kv => { const k = kv.indexOf('='); tags[kv.slice(0, k)] = kv.slice(k + 1).replace(/\\s/g, ' ').replace(/\\:/g, ';').replace(/\\\\/g, '\\'); });
      rest = line.slice(sp + 1);
    }
    const m = rest.match(/^(?::(\S+) )?(\S+)(?: (#\S+))?(?: :([\s\S]*))?$/) || [];
    return { tags, prefix: m[1] || '', cmd: m[2] || '', chan: m[3] || '', text: m[4] || '' };
  }
  function deckLcTwitch(i, st, channel) {
    let tries = 0;
    const open = () => {
      if (st.dead) return;
      const ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
      st.ws = ws;
      ws.onopen = () => {
        tries = 0;
        ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
        ws.send('PASS SCHMOOPIIE');
        ws.send('NICK justinfan' + Math.floor(10000 + Math.random() * 80000));
        ws.send('JOIN #' + channel.toLowerCase());
        st.status = 'connected';
        deckLcRenderSoon();
      };
      ws.onmessage = (ev) => {
        String(ev.data).split('\r\n').forEach((line) => {
          if (!line) return;
          if (line.indexOf('PING') === 0) { try { ws.send('PONG :tmi.twitch.tv'); } catch (e) {} return; }
          const p = deckIrcParse(line);
          if (p.cmd === 'ROOMSTATE') {
            st.room = Object.assign(st.room || {}, {
              slow: p.tags.slow != null ? +p.tags.slow : (st.room || {}).slow,
              followers: p.tags['followers-only'] != null ? +p.tags['followers-only'] : (st.room || {}).followers,
              subs: p.tags['subs-only'] != null ? p.tags['subs-only'] === '1' : (st.room || {}).subs,
              emote: p.tags['emote-only'] != null ? p.tags['emote-only'] === '1' : (st.room || {}).emote,
              r9k: p.tags.r9k != null ? p.tags.r9k === '1' : (st.room || {}).r9k,
              at: Date.now()
            });
          }
          if (p.cmd === 'ROOMSTATE' && p.tags['room-id']) {
            const s = slots[i];
            if (s && !s._twId) { s._twId = p.tags['room-id']; try { ensureSlotChatAssets(i).then(() => deckLcRenderSoon()); } catch (e) {} }
            return;
          }
          if (p.cmd !== 'PRIVMSG') return;
          let text = p.text;
          if (/^\u0001ACTION /.test(text)) text = text.replace(/^\u0001ACTION /, '').replace(/\u0001$/, '');
          const tw = {};
          if (p.tags.emotes) {
            const cps = Array.from(text);
            const reps = [];
            p.tags.emotes.split('/').forEach(g => { const c = g.indexOf(':'); const id = g.slice(0, c); g.slice(c + 1).split(',').forEach(r => { const ab = r.split('-').map(Number); if (isFinite(ab[0]) && isFinite(ab[1])) reps.push({ a: ab[0], b: ab[1], id }); }); });
            reps.sort((x, y) => y.a - x.a).forEach(r => { tw[r.id] = cps.slice(r.a, r.b + 1).join(''); cps.splice(r.a, r.b - r.a + 1, '⁣TW' + r.id + '⁣'); });
            text = cps.join('');
          }
          const badges = String(p.tags.badges || '').split(',').filter(Boolean).map(b => { const x = b.split('/'); return { set: x[0], ver: x[1] || '1' }; });
          deckLcPush(i, st, { id: p.tags.id || (Date.now() + ':' + Math.random()), user: p.tags['display-name'] || p.prefix.split('!')[0], color: p.tags.color || '', badges, text, _tw: tw, plat: 'twitch' });
        });
      };
      ws.onclose = () => { if (st.dead) return; st.status = 'reconnecting'; st.timer = setTimeout(open, Math.min(30000, 1500 * Math.pow(2, tries++))); deckLcRenderSoon(); };
      ws.onerror = () => { try { ws.close(); } catch (e) {} };
    };
    open();
  }
  async function deckLcKick(i, st, slug) {
    let room = null;
    try {
      const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug.toLowerCase()));
      room = r && r.data && r.data.chatroom && r.data.chatroom.id;
      const s = slots[i];
      if (s && r && r.data && !s._kickId) { s._kickId = String(r.data.user_id || (r.data.user && r.data.user.id) || ''); try { ensureSlotChatAssets(i).then(() => deckLcRenderSoon()); } catch (e) {} }
    } catch (e) {}
    if (st.dead) return;
    if (!room) { st.status = 'error'; st.err = 'Kick did not return this channel’s chat room.'; deckLcRenderSoon(); return; }
    let tries = 0;
    const open = () => {
      if (st.dead) return;
      const ws = new WebSocket('wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0-rc2&flash=false');
      st.ws = ws;
      ws.onmessage = (ev) => {
        let j = null;
        try { j = JSON.parse(ev.data); } catch (e) { return; }
        if (j.event === 'pusher:connection_established') { tries = 0; ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: 'chatrooms.' + room + '.v2' } })); st.status = 'connected'; deckLcRenderSoon(); return; }
        if (j.event === 'pusher:ping') { try { ws.send(JSON.stringify({ event: 'pusher:pong', data: {} })); } catch (e) {} return; }
        if (!/ChatMessageEvent$/.test(j.event || '')) return;
        let d = null;
        try { d = typeof j.data === 'string' ? JSON.parse(j.data) : j.data; } catch (e) { return; }
        if (!d) return;
        const sd = d.sender || {}, idt = sd.identity || {};
        deckLcPush(i, st, { id: d.id, user: sd.username || '?', color: idt.color || '', badges: (idt.badges || []).map(b => ({ pill: String(b.type || 'badge').toUpperCase().slice(0, 10), name: b.text || b.type })), text: String(d.content || ''), plat: 'kick' });
      };
      ws.onclose = () => { if (st.dead) return; st.status = 'reconnecting'; st.timer = setTimeout(open, Math.min(30000, 1500 * Math.pow(2, tries++))); deckLcRenderSoon(); };
      ws.onerror = () => { try { ws.close(); } catch (e) {} };
    };
    open();
  }
  function deckLcYouTube(i, st, videoId) {
    let p = { videoId }, fails = 0;
    const tick = async () => {
      if (st.dead) return;
      let r = null;
      try { r = window.deck && window.deck.ytLiveChat ? await window.deck.ytLiveChat(p) : { ok: false, error: 'Restart Deck to read YouTube chat here.' }; } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
      if (st.dead) return;
      if (r && r.ok) {
        fails = 0;
        (r.msgs || []).forEach(m => deckLcPush(i, st, { id: m.id, user: m.user, color: '', badges: m.badges || [], text: (m.paid ? '[' + m.paid + '] ' : '') + m.text, _ye: m.emojis || [], plat: 'youtube' }));
        if (st.status !== 'live') st.status = 'connected';
        p = { videoId, continuation: r.continuation, apiKey: r.apiKey, context: r.context };
        if (!r.continuation) { st.status = 'error'; st.err = 'This live chat has ended.'; deckLcRenderSoon(); return; }
        st.timer = setTimeout(tick, r.timeoutMs || 4000);
      } else {
        fails++;
        st.status = 'error';
        st.err = (r && r.error) || 'YouTube chat unavailable.';
        p = { videoId };
        st.timer = setTimeout(tick, Math.min(60000, 8000 * fails));
      }
      deckLcRenderSoon();
    };
    tick();
  }
  function deckLiveChatEnsure(i) {
    const s = slots[i];
    if (!deckLiveReadable(s)) { deckLcStop(i); return; }
    const key = deckLcKey(s);
    if (DECK_LC[i] && DECK_LC[i].key === key) { DECK_LC[i].seen = Date.now(); return; }
    deckLcStop(i);
    const st = { key, msgs: [], ids: {}, status: 'connecting', err: '', plat: deckPlatOf(s.url), seen: Date.now() };
    DECK_LC[i] = st;
    const k = s.parsed.kind;
    try {
      if (k === 'twitch') deckLcTwitch(i, st, s.parsed.channel);
      else if (k === 'kick') deckLcKick(i, st, s.parsed.channel);
      else deckLcYouTube(i, st, s.parsed.id);
    } catch (e) { st.status = 'error'; st.err = String(e && e.message || e); }
  }
  // Readers stop when the merged view is gone for a while, or the slot changed.
  setInterval(() => {
    const box = document.getElementById('vodMerged');
    const inView = box && document.contains(box) ? String(box.dataset.slots || '').split(',').map(Number) : [];
    Object.keys(DECK_LC).forEach((k) => {
      const i = +k, st = DECK_LC[k], s = slots[i];
      if (!s || !deckLiveReadable(s) || deckLcKey(s) !== st.key) { deckLcStop(i); return; }
      if (inView.indexOf(i) >= 0) st.seen = Date.now();
      else if (Date.now() - st.seen > 45000) deckLcStop(i);
    });
  }, 10000);

  // ——— Timeline ———
  // Changes when a slot's emote/badge sets finish loading, so rendered rows
  // get repainted with images once (and only then).
  function deckChatEmoteSig(i) {
    try {
      const m = deckSlotEmotes(i); let n = m ? Object.keys(m).length : 0;
      const bk = 'tw-badge:' + ((slots[i] && slots[i]._twId) || 'global');
      n += ':' + Object.keys(((emoteCache[bk] || {}).map) || {}).length;
      return n;
    } catch (e) { return '0'; }
  }
  const deckReplaySeenAt = {};
  let deckLcRenderT = 0;
  function deckLcRenderSoon() { if (deckLcRenderT) return; deckLcRenderT = setTimeout(() => { deckLcRenderT = 0; try { renderMergedChat(); } catch (e) {} }, 250); }
  function deckLcClock(ms) { try { return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
  function deckLcRowHtml(m, i) {
    let html = deckRichMsg(m, i);
    // Twitch native emotes (IRC positions) and YouTube custom emoji.
    html = html.replace(/⁣TW([^⁣]+)⁣/g, (x, id) => {
      const name = (m._tw && m._tw[id]) || '';
      return '<img class="vem" src="https://static-cdn.jtvnw.net/emoticons/v2/' + encodeURIComponent(id) + '/default/dark/1.0" alt="' + escHtml(name) + '" title="' + escHtml(name) + '" loading="lazy">';
    });
    html = html.replace(/⁣YE(\d+)⁣/g, (x, k) => {
      const e = m._ye && m._ye[+k];
      return e ? '<img class="vem" src="' + escHtml(e.url) + '" alt="' + escHtml(e.alt) + '" title="' + escHtml(e.alt) + '" loading="lazy">' : '';
    });
    if (m.arrived && m.plat) html = html.replace(/<span class="vc-t">[^<]*<\/span>/, '<span class="vc-t">' + escHtml(deckLcClock(m.arrived)) + '</span>');
    return html;
  }
  buildMergedChat = function(slotList) {
    const box = document.createElement('div');
    box.className = 'vod-merged dk-allchat';
    box.id = 'vodMerged';
    box.dataset.slots = slotList.join(',');
    slotList.forEach(i => deckLiveChatEnsure(i));
    try { deckEnsureVodChatTicker(); } catch (e) {}
    setTimeout(() => { try { renderMergedChat(); } catch (e) {} }, 0);
    return box;
  };
  renderMergedChat = function() {
    const box = document.getElementById('vodMerged');
    if (!box || !document.contains(box)) return;
    if (deckChatHoverPause) return;
    const sc = document.getElementById('chatBody');
    let follow = true;
    try { follow = sc ? (sc.scrollHeight - sc.scrollTop - sc.clientHeight) < 120 : true; } catch (e) {}
    const slotList = String(box.dataset.slots || '').split(',').map(x => parseInt(x, 10)).filter(x => !isNaN(x));
    const q = deckChatSearchQ();
    const cf = deckChatFilters();
    const rows = [];
    const srcs = [];
    slotList.forEach((i) => {
      const s = slots[i];
      if (!s) return;
      const plat = deckPlatOf(s.url);
      if (deckLiveReadable(s)) {
        deckLiveChatEnsure(i);
        const st = DECK_LC[i];
        srcs.push({ i, s, plat, status: st ? st.status : 'connecting', err: st && st.err, n: st ? st.msgs.length : 0 });
        if (st) st.msgs.forEach(m => rows.push({ m, i, at: m.arrived, plat }));
      } else if (vodReplayable(s)) {
        const st = vodChatState[i];
        const pos = vodChatPos(i);
        srcs.push({ i, s, plat, status: st ? 'replay' : 'loading', n: st && st.msgs ? st.msgs.length : 0 });
        if (st && st.msgs) st.msgs.filter(m => pos == null || m.t <= pos + 1).slice(-120).forEach((m) => {
          const k = i + '|' + (m.id || m.t + m.user);
          if (!deckReplaySeenAt[k]) deckReplaySeenAt[k] = Date.now();
          rows.push({ m, i, at: deckReplaySeenAt[k], plat, replay: true });
        });
      } else {
        srcs.push({ i, s, plat, status: 'none' });
      }
    });
    const vis = rows.filter(r => deckRowMatches(r.m, q) && deckMsgFiltered(r.m, r.i, cf) === 'show')
      .sort((a, b) => a.at - b.at).slice(-220);
    const srcHtml = '<div class="dk-ac-srcs">' + srcs.map((x) => {
      const st = { live: 'live', connected: 'connected', connecting: 'connecting…', reconnecting: 'reconnecting…', replay: 'replay', loading: 'loading replay…', error: 'unavailable', none: 'not readable' }[x.status] || x.status;
      return '<span class="dk-ac-src st-' + x.status + '" title="' + escHtml('Slot ' + (x.i + 1) + ' · ' + (x.s.label || x.s.url) + (x.err ? ' — ' + x.err : '')) + '">' + deckPlatSvg(x.plat) + '<b>S' + (x.i + 1) + '</b><span>' + escHtml((function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(x.s.url, x.s.label || ''); } catch (e) {} return String(x.s.label || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 22); })()) + '</span><em>' + escHtml(st) + '</em>' +
        (x.plat && x.status !== 'replay' && x.status !== 'loading' ? '<button type="button" class="dk-ac-pop" data-slot="' + x.i + '" title="Pop out this chat (its own window)">' + deckIcon('window') + '</button>' : '') + '</span>';
    }).join('') + '</div>';
    // Patch instead of rebuilding: a full innerHTML swap on every message
    // re-created every emote/avatar image and the source pills (flicker).
    const bindPops = (root) => root.querySelectorAll('.dk-ac-pop').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); deckChatPopout(+b.dataset.slot, e.shiftKey ? false : undefined); }));
    const rowKey = (r) => r.i + '|' + (r.m.id || (r.m.t + '|' + r.m.user));
    const rowHtml = (r) => {
      const mhl = deckMsgHighlight(r.m, cf);
      if (mhl) deckMaybeNotifyHighlight(r.m, r.i, mhl);
      let body = '';
      try { body = deckLcRowHtml(r.m, r.i); } catch (e) { body = escHtml((r.m.user || '?') + ': ' + (r.m.text || '')); }
      return '<div class="vm-row dk-ac-row' + (r.replay ? ' is-replay' : '') + '" data-slot="' + r.i + '" data-k="' + escHtml(rowKey(r)) + '">' +
        '<span class="vm-tag dk-ac-tag" title="Slot ' + (r.i + 1) + (r.replay ? ' · replay' : '') + '">' + deckPlatSvg(r.plat) + 'S' + (r.i + 1) + '</span>' +
        '<div class="vc-row' + (mhl ? ' vc-hl' : '') + '" style="flex:1">' + body + '</div></div>';
    };
    const rk = q + '|' + JSON.stringify(cf) + '|' + slotList.map(deckChatEmoteSig).join(',');
    const keys = vis.map(rowKey);
    const srcEl = box.firstElementChild && box.firstElementChild.classList.contains('dk-ac-srcs') ? box.firstElementChild : null;
    let patched = false;
    if (vis.length && srcEl && box._rk === rk && Array.isArray(box._keys) && box._keys.length) {
      const nset = new Set(keys), oset = new Set(box._keys);
      const keptNew = keys.filter(k => oset.has(k)), keptOld = box._keys.filter(k => nset.has(k));
      const firstAdded = keys.findIndex(k => !oset.has(k));
      const inOrder = keptNew.length === keptOld.length && keptNew.every((k, x) => k === keptOld[x]);
      if (keptNew.length && inOrder && (firstAdded < 0 || firstAdded === keptNew.length)) {
        box.querySelectorAll('.dk-ac-row').forEach((row) => { if (!nset.has(row.dataset.k)) row.remove(); });
        if (firstAdded >= 0) box.insertAdjacentHTML('beforeend', vis.slice(firstAdded).map(rowHtml).join(''));
        if (box._srcHtml !== srcHtml) { srcEl.outerHTML = srcHtml; bindPops(box.firstElementChild); }
        patched = true;
      }
    }
    if (!patched) {
      let html = srcHtml;
      if (!vis.length) {
        const errs = srcs.filter(x => x.status === 'error').map(x => 'S' + (x.i + 1) + ': ' + x.err);
        html += '<div class="vod-chat-empty">' + (q ? 'No messages match “' + escHtml(q) + '”.' : 'Waiting for chat messages…') + (errs.length ? '<br>' + escHtml(errs.join(' · ')) : '') + '</div>';
      }
      html += vis.map(rowHtml).join('');
      if (box._html !== html) { box.innerHTML = html; bindPops(box); }
      box._html = html;
    } else box._html = '';
    box._rk = rk; box._keys = keys; box._srcHtml = srcHtml;
    if (follow && sc) sc.scrollTop = sc.scrollHeight;
  };

  // ——— Highlight ping ———
  (function() {
    const hi = document.getElementById('cfHi');
    if (hi && !document.getElementById('cfPing')) {
      const lab = document.createElement('label');
      lab.className = 'cf-ping';
      lab.title = 'Play a short sound when a message contains a highlight word';
      lab.innerHTML = '<input type="checkbox" id="cfPing"> ' + deckIcon('bell') + '<span>ping</span>';
      hi.insertAdjacentElement('afterend', lab);
      const cb = lab.querySelector('input');
      cb.checked = localStorage.getItem('deck_chat_ping') !== '0';
      cb.addEventListener('change', () => { try { localStorage.setItem('deck_chat_ping', cb.checked ? '1' : '0'); } catch (e) {} });
    }
  })();
  let deckPingAt = 0, deckPingCtx = null, deckPingCount = 0;
  function deckChatPing() {
    if (localStorage.getItem('deck_chat_ping') === '0') return;
    if (Date.now() - deckPingAt < 1500) return;
    deckPingAt = Date.now();
    deckPingCount++;
    try {
      deckPingCtx = deckPingCtx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = deckPingCtx.currentTime;
      [[880, 0], [1320, 0.11]].forEach(([f, dt]) => {
        const o = deckPingCtx.createOscillator(), g = deckPingCtx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + dt);
        g.gain.exponentialRampToValueAtTime(0.09, t0 + dt + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.12);
        o.connect(g); g.connect(deckPingCtx.destination);
        o.start(t0 + dt); o.stop(t0 + dt + 0.14);
      });
    } catch (e) {}
  }
  try {
    const __notifyHi = deckMaybeNotifyHighlight;
    deckMaybeNotifyHighlight = function(m, slotIdx, word) {
      let fresh = false;
      try { fresh = !!word && !deckHiNotified[word + '|' + (m.id || (m.user + ':' + String(m.text || '').slice(0, 40)))]; } catch (e) {}
      const r = __notifyHi.apply(this, arguments);
      if (fresh) deckChatPing();
      return r;
    };
  } catch (e) {}

  // ——— Chat pop-out per slot (+ always on top) ———
  function deckPopoutSrc(s) {
    const p = s && s.parsed;
    if (!p) return '';
    if (p.kind === 'twitch' && p.channel) return 'https://www.twitch.tv/popout/' + encodeURIComponent(p.channel.toLowerCase()) + '/chat?popout=';
    if (p.kind === 'kick' && p.channel) return 'https://kick.com/popout/' + encodeURIComponent(p.channel.toLowerCase()) + '/chat';
    if ((p.kind === 'youtube' || p.kind === 'youtube-channel') && p.id) return 'https://www.youtube.com/live_chat?is_popout=1&v=' + encodeURIComponent(p.id);
    return '';
  }
  async function deckChatPopout(i, onTop) {
    const s = slots[i];
    const src = deckPopoutSrc(s);
    if (!src) { errorLine.textContent = 'Slot ' + (i + 1) + ' has no live chat to pop out' + (s && vodReplayable(s) ? ' (VOD replays stay in the chat panel).' : '.'); return null; }
    if (!window.deck || !window.deck.chatPopout) { errorLine.textContent = 'Restart Deck to pop out chats.'; return null; }
    if (onTop == null) onTop = localStorage.getItem('deck_popout_ontop') === '1';
    let accent = '#ffb64a', bg = '#0b0d11';
    try { const cs = getComputedStyle(document.documentElement); accent = cs.getPropertyValue('--focus').trim() || accent; bg = cs.getPropertyValue('--bg').trim() || bg; } catch (e) {}
    const r = await window.deck.chatPopout({ key: 'slot' + i + ':' + deckLcKey(s), src, title: 'Chat · S' + (i + 1) + ' · ' + String(s.label || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, ''), onTop: !!onTop, accent, bg });
    if (r && r.ok) errorLine.textContent = 'Chat for slot ' + (i + 1) + ' popped out' + (r.onTop ? ' (always on top — click “On top” in it to change).' : ' — click “On top” in it to keep it above other windows.');
    else errorLine.textContent = (r && r.error) || 'Could not pop out that chat.';
    return r;
  }
  // Right-click a chat tab: pop out (normal / on top).
  document.addEventListener('contextmenu', (e) => {
    const tab = e.target && e.target.closest ? e.target.closest('#chatTabs .chat-tab') : null;
    if (!tab) return;
    let i = tab.hasAttribute('data-slot') ? +tab.getAttribute('data-slot') : NaN;
    if (isNaN(i)) { const m = tab.textContent.match(/S(\d+)/); i = m ? +m[1] - 1 : NaN; }
    if (isNaN(i) || !slots[i]) return;
    e.preventDefault(); e.stopPropagation();
    try { deckCtxClose(); } catch (err) {}
    const menu = document.createElement('div');
    menu.className = 'deck-ctx-menu';
    menu.innerHTML = '<div class="ctx-head">' + deckPlatSvg(deckPlatOf(slots[i].url)) + '<span></span></div>' +
      '<button type="button" class="ctx-item" data-a="pop">' + deckIcon('window') + '<span>Pop out this chat</span></button>' +
      '<button type="button" class="ctx-item" data-a="top">' + deckIcon('pin') + '<span>Pop out · always on top</span></button>';
    menu.querySelector('.ctx-head span').textContent = 'S' + (i + 1) + ' · ' + (slots[i].label || '');
    document.body.appendChild(menu);
    deckCtxEl = menu;
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(e.clientX, innerWidth - r.width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(e.clientY, innerHeight - r.height - 8)) + 'px';
    menu.addEventListener('click', (ev) => { const b = ev.target.closest('[data-a]'); if (!b) return; deckCtxClose(); deckChatPopout(i, b.dataset.a === 'top'); });
  }, true);
  // Detach chat window = pop out the active chat tab (per slot now).
  try {
    detachChatBtn.addEventListener('click', (e) => {
      if (!window.deck || !window.deck.chatPopout) return;
      e.stopImmediatePropagation();
      let i = activeChatTab;
      if (!slots[i] || !deckPopoutSrc(slots[i])) { for (let k = 0; k < layoutCount; k++) if (deckPopoutSrc(slots[k])) { i = k; break; } }
      deckChatPopout(i);
    }, true);
    detachChatBtn.title = 'Pop out the active chat into its own window (right-click a chat tab for always-on-top)';
  } catch (e) {}
  // Palette entries for each slot with a live chat.
  try {
    const __bpiPop = buildPaletteItems;
    buildPaletteItems = function(q) {
      for (let k = deckPaletteExtra.length - 1; k >= 0; k--) if (deckPaletteExtra[k] && deckPaletteExtra[k].__pop) deckPaletteExtra.splice(k, 1);
      for (let i = 0; i < layoutCount; i++) {
        if (!deckPopoutSrc(slots[i])) continue;
        const nm = 'S' + (i + 1) + ' ' + String(slots[i].label || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 40);
        deckPaletteExtra.push({ label: 'Pop out chat: ' + nm, run: ((k) => () => deckChatPopout(k, false))(i), icon: 'window', hay: 'detach chat window', __pop: true });
        deckPaletteExtra.push({ label: 'Pop out chat (always on top): ' + nm, run: ((k) => () => deckChatPopout(k, true))(i), icon: 'pin', hay: 'detach chat window float', __pop: true });
      }
      deckPaletteExtra.push({ label: 'Chats: merged view (all chats in one timeline)', run: () => { chatStackAll = 'merged'; try { localStorage.setItem('deck_chat_view', 'merged'); } catch (e) {} applyChatViewLabel(); refreshChats(); }, icon: 'chat', hay: 'all chats combined together', __pop: true });
      return __bpiPop.apply(this, arguments);
    };
  } catch (e) {}
  try {
    Object.assign(window.__deck25, {
      liveChat: () => { const o = {}; Object.keys(DECK_LC).forEach(k => { const st = DECK_LC[k]; o[k] = { key: st.key, status: st.status, err: st.err, n: st.msgs.length, plat: st.plat, last: st.msgs.slice(-3).map(m => ({ user: m.user, text: String(m.text).slice(0, 60) })) }; }); return o; },
      liveChatStart: (i) => { deckLiveChatEnsure(i); return !!DECK_LC[i]; },
      pingCount: () => deckPingCount,
      popout: (i, onTop) => deckChatPopout(i, onTop),
      popoutSrc: (i) => deckPopoutSrc(slots[i])
    });
  } catch (e) {}
