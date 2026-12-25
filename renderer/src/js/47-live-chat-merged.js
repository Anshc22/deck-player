  // ——— All chats merged: one live timeline across Twitch, Kick, YouTube + DGG ———
  // "Chats: merged" now reads each live chat itself (read-only) and shows every
  // message in one timeline with its platform mark and slot: Twitch over its
  // anonymous IRC socket, Kick over its Pusher socket, YouTube through
  // main-modules/live-chat, DGG through the main-process tail (Both/DGG mode,
  // pinned slots, destiny.gg pages). VOD replays join the same timeline as
  // they play.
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
      // Bare destiny.gg pages only have a native reader in DGG mode (their
      // chat pane still shows the DGG embed in every mode via buildChatSrc).
      // Both mode counts too: bare pages have no platform chat to prefer.
      if (k === 'destiny') { try { const m = (typeof deckDggMode === 'function' ? deckDggMode() : 'dgg'); return m === 'dgg' || m === 'both'; } catch (e) { return true; } }
      if (k === 'twitch' || k === 'kick') return !!s.parsed.channel;
      if (k === 'youtube') return !!s.parsed.id;
      if (k === 'youtube-channel') return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:25', e); }
    return false;
  }
  function deckLcKey(s) {
    const baseOf = () => {
      const k = s.parsed.kind;
      if (k === 'youtube-channel' && !s.parsed.id) return 'ytch:' + String(s.parsed.channel || s.url || '').toLowerCase();
      return k.indexOf('youtube') === 0 ? 'yt:' + s.parsed.id : k + ':' + String(s.parsed.channel).toLowerCase();
    };
    try {
      if (typeof deckDggApplies === 'function' && deckDggApplies(s)) {
        // Shared timeline (Both mode, or a pinned slot): one state per slot
        // for the two feeds. Bare destiny.gg pages stay exclusive.
        if (s.parsed.kind !== 'destiny' && (dggPinned(s.url) || (typeof deckDggMode === 'function' && deckDggMode() === 'both'))) {
          return baseOf() + '+dgg';
        }
        return 'dgg:' + String(s.parsed.channel || 'live').toLowerCase();
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:40', e); }
    return baseOf();
  }
  function deckLcPush(i, st, m) {
    if (DECK_LC[i] !== st) return;
    if (st.ids[m.id]) return;
    st.ids[m.id] = 1;
    m.arrived = Date.now();
    m.t = 0;
    st.msgs.push(m);
    if (st.msgs.length > DECK_LC_MAX) { const old = st.msgs.splice(0, st.msgs.length - DECK_LC_MAX); old.forEach(o => delete st.ids[o.id]); }
    st.status = 'live';
    try {
      const inTabs = typeof chatStackAll !== 'undefined' && chatStackAll === 'tabs';
      if (inTabs && typeof activeChatTab === 'number' && activeChatTab !== i && typeof deckChatUnread === 'object') {
        deckChatUnread[i] = Math.min(999, (deckChatUnread[i] || 0) + 1);
        if (typeof deckPaintChatUnread === 'function') deckPaintChatUnread();
      }
      if (typeof deckChatIsReading === 'function' && typeof deckChatNewMsgPill === 'function') {
        const klist = document.querySelector('.kchat[data-slot="' + i + '"] .kchat-list');
        if (klist && deckChatIsReading(klist)) deckChatNewMsgPill(klist, 1);
        const merged = document.getElementById('vodMerged');
        if (merged && deckChatIsReading(merged)) deckChatNewMsgPill(merged, 1);
      }
    } catch (_) {}
    deckLcRenderSoon();
  }
  function deckLcSafeColor(c) {
    const s = String(c || '').trim();
    return /^#[0-9a-f]{3,8}$|^hsl\(\d{1,3},\s*\d{1,3}%,\s*\d{1,3}%\)$/i.test(s) ? s : 'inherit';
  }
  function deckLcStop(i) {
    const st = DECK_LC[i];
    if (!st) return;
    st.dead = true;
    try {
      if (st.ws) {
        st.ws.onopen = st.ws.onmessage = st.ws.onerror = st.ws.onclose = null;
        st.ws.close();
        st.ws = null;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:57', e); }
    clearTimeout(st.timer);
    clearTimeout(st.refreshTimer);
    clearTimeout(st.connectTimer);
    delete DECK_LC[i];
  }
  function deckLcDeleteMsg(i, st, mid) {
    try {
      if (!mid || !st || st.dead) return;
      const idStr = String(mid);
      const before = st.msgs.length;
      st.msgs = st.msgs.filter(x => String(x.id) !== idStr);
      delete st.ids[idStr];
      if (st.msgs.length !== before) st.modRev = (st.modRev || 0) + 1;
      const key = i + '|' + idStr;
      const sel = '[data-k="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(key) : key.replace(/["\\]/g, '\\$&')) + '"]';
      document.querySelectorAll('#vodMerged ' + sel + ', .kchat-list ' + sel).forEach(r => r.remove());
      if (st.msgs.length !== before) deckLcRenderSoon();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:delMsg', e); }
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
        if (st.dead || DECK_LC[i] !== st || st.ws !== ws) return;
        tries = 0;
        st.lastRx = Date.now();
        ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
        ws.send('PASS SCHMOOPIIE');
        ws.send('NICK justinfan' + Math.floor(10000 + Math.random() * 80000));
        ws.send('JOIN #' + channel.toLowerCase());
        st.status = 'connected';
        deckLcRenderSoon();
      };
      ws.onmessage = (ev) => {
        if (st.dead || DECK_LC[i] !== st || st.ws !== ws) return;
        st.lastRx = Date.now();
        String(ev.data).split('\r\n').forEach((line) => {
          if (!line) return;
          if (line.indexOf('PING') === 0) { try { ws.send('PONG :tmi.twitch.tv'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:95', e); } return; }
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
            if (s && !s._twId) { s._twId = p.tags['room-id']; try { ensureSlotChatAssets(i).then(() => deckLcRenderSoon()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:109', e); } }
            return;
          }
          if (p.cmd !== 'PRIVMSG') {
            if (p.cmd === 'CLEARMSG') {
              try {
                const mid = p.tags['target-msg-id'];
                if (mid && !st.dead) deckLcDeleteMsg(i, st, mid);
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:122', e); }
              return;
            }
            if (p.cmd === 'CLEARCHAT') {
              try {
                const who = (p.tags['target-user-login'] || '').toLowerCase();
                const dur = p.tags['ban-duration'];
                if (who && !st.dead) {
                  const removed = st.msgs.filter(x => String(x.login || x.user || '').toLowerCase() === who);
                  if (removed.length) {
                    removed.forEach(x => { if (x && x.id) delete st.ids[String(x.id)]; });
                    st.msgs = st.msgs.filter(x => String(x.login || x.user || '').toLowerCase() !== who);
                    st.modRev = (st.modRev || 0) + 1;
                    deckLcRenderSoon();
                  }
                  deckLcPush(i, st, {
                    id: 'un' + Date.now() + Math.floor(Math.random() * 1e6),
                    user: who, sys: dur != null ? 'timeout' : 'ban',
                    text: who + (dur != null ? ' timed out for ' + dur + 's' : ' banned'),
                    plat: 'twitch'
                  });
                }
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:138', e); }
              return;
            }
            if (p.cmd === 'USERNOTICE') {
              try { deckLcUserNotice(i, st, p); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:142', e); }
              return;
            }
            return;
          }
          let text = p.text;
          if (/^\u0001ACTION /.test(text)) text = text.replace(/^\u0001ACTION /, '').replace(/\u0001$/, '');
          const plainText = text;
          const tw = {};
          if (p.tags.emotes) {
            const cps = Array.from(text);
            const reps = [];
            p.tags.emotes.split('/').forEach(g => { const c = g.indexOf(':'); const id = g.slice(0, c); g.slice(c + 1).split(',').forEach(r => { const ab = r.split('-').map(Number); if (isFinite(ab[0]) && isFinite(ab[1])) reps.push({ a: ab[0], b: ab[1], id }); }); });
            reps.sort((x, y) => y.a - x.a).forEach(r => { tw[r.id] = cps.slice(r.a, r.b + 1).join(''); cps.splice(r.a, r.b - r.a + 1, '⁣TW' + r.id + '⁣'); });
            text = cps.join('');
          }
          const badges = String(p.tags.badges || '').split(',').filter(Boolean).map(b => { const x = b.split('/'); return { set: x[0], ver: x[1] || '1' }; });
          const rpId = p.tags['reply-thread-parent-msg-id'] || p.tags['reply-parent-msg-id'] || '';
          const rpUser = p.tags['reply-thread-parent-user-login'] || p.tags['reply-parent-user-login'] || '';
          const rpBody = p.tags['reply-parent-msg-body'] || '';
          const login = String(p.prefix.split('!')[0] || '').toLowerCase();
          const msg = { id: p.tags.id || (Date.now() + ':' + Math.random()), user: p.tags['display-name'] || login, login, color: deckLcSafeColor(p.tags.color), badges, text: plainText, _twText: text, _tw: tw, plat: 'twitch' };
          if (rpId) msg.reply = { id: rpId, user: rpUser, body: rpBody };
          deckLcPush(i, st, msg);
        });
      };
      // A socket that errors before opening may never emit close (blocked by
      // policy, transport failure): mark it and retry from onerror too, or the
      // pane sits at "connecting…" forever.
      let retried = false;
      const retry = () => {
        if (retried || st.dead || DECK_LC[i] !== st || st.ws !== ws) return;
        retried = true;
        clearTimeout(st.timer);
        st.status = 'reconnecting';
        st.timer = setTimeout(open, Math.min(30000, 1500 * Math.pow(2, tries++)));
        deckLcRenderSoon();
      };
      ws.onclose = retry;
      ws.onerror = () => { if (st.dead || DECK_LC[i] !== st || st.ws !== ws) return; try { ws.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:168', e); } retry(); };
    };
    st.reopen = open;
    open();
  }
  function deckLcUserNotice(i, st, p) {
    if (!st || st.dead) return;
    const tags = p.tags || {};
    const kind = tags['msg-id'] || '';
    const login = (tags.login || '').toLowerCase();
    const name = tags['display-name'] || login || 'Twitch';
    const par = (k) => tags['msg-param-' + k];
    let text = '';
    if (kind === 'raid') text = name + ' is raiding with ' + (par('viewerCount') || '?') + ' viewers';
    else if (kind === 'unraid') text = 'Raid ended';
    else if (kind === 'sub') text = name + ' subscribed' + (par('cumulative-months') ? ' (' + par('cumulative-months') + ' months)' : '');
    else if (kind === 'resub') text = name + ' resubscribed' + (par('cumulative-months') ? ' (' + par('cumulative-months') + ' months)' : '') + (par('streak-months') && +par('streak-months') > 1 ? ', ' + par('streak-months') + '-month streak' : '');
    else if (kind === 'subgift') text = name + ' gifted a sub to ' + (par('recipient-display-name') || par('recipient-user-name') || 'someone') + (par('months') && +par('months') > 1 ? ' (' + par('months') + ' months)' : '');
    else if (kind === 'submysterygift') text = name + ' is gifting ' + (par('mass-gift-count') || 'several') + ' subs';
    else if (kind === 'giftpaidupgrade' || kind === 'anongiftpaidupgrade') text = name + ' continued a gifted sub';
    else if (kind === 'rewardgift') text = name + ' rewarded ' + (par('trigger-amount') || 'several') + ' subs';
    else if (kind === 'ritual') text = 'Say hi to new chatter ' + name;
    else if (kind === 'announcement') text = 'Announcement from ' + name + ': ' + (p.text || '');
    else if (kind === 'bitsbadgetier') text = name + ' reached a new Bits badge tier';
    else if (kind === 'primepaidupgrade') text = name + ' upgraded to a Prime sub';
    else if (kind === 'standardpayforward' || kind === 'communitypayforward') text = name + ' is paying subs forward';
    else if (!kind) return;
    else text = name + ': ' + kind;
    deckLcPush(i, st, { id: 'un' + Date.now() + Math.floor(Math.random() * 1e6), user: name, sys: kind || 'notice', text, plat: 'twitch' });
  }
  function deckSysCardHtml(m) {
    try {
      const icons = { raid: '📯', unraid: '📯', sub: '⭐', resub: '⭐', subgift: '🎁', submysterygift: '🎁', giftpaidupgrade: '🎁', anongiftpaidupgrade: '🎁', rewardgift: '🎁', ritual: '👋', announcement: '📣', bitsbadgetier: '💎', primepaidupgrade: '👑', standardpayforward: '🎁', communitypayforward: '🎁', timeout: '⏱', ban: '🔨' };
      const ic = icons[m.sys] || '🔔';
      return '<div class="vc-sys"><span class="vc-sys-ic">' + ic + '</span><span>' + subEscChat(String(m.text || '')) + '</span></div>';
    } catch (e) { return ''; }
  }
  function subEscChat(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  async function deckLcKick(i, st, slug) {
    let room = null, channelId = null;
    const pushKickEvent = (evName, rawData) => {
      const name = String(evName || '');
      let d = null;
      try { d = typeof rawData === 'string' ? JSON.parse(rawData) : rawData; } catch (e) { return; }
      if (!d) return;
      if (/(?:Chat)?MessageDeletedEvent$/.test(name)) {
        const mid = (d.message && d.message.id) || d.message_id || d.id;
        if (mid) deckLcDeleteMsg(i, st, mid);
        return;
      }
      if (/UserBannedEvent$/.test(name)) {
        const who = String((d.user && d.user.username) || '').toLowerCase();
        if (who && !st.dead) {
          st.msgs = st.msgs.filter(x => String(x.user || '').toLowerCase() !== who);
          const dur = d.duration;
          deckLcPush(i, st, {
            id: 'kban' + Date.now() + Math.floor(Math.random() * 1e6),
            user: who, sys: dur != null ? 'timeout' : 'ban',
            text: who + (dur != null ? ' timed out' : ' banned'),
            plat: 'kick'
          });
        }
        return;
      }
      if (!/ChatMessage(?:Sent)?Event$/.test(name)) return;
      const sd = d.sender || {}, idt = sd.identity || {};
      deckLcPush(i, st, { id: d.id, user: sd.username || '?', color: deckLcSafeColor(idt.color), badges: (idt.badges || []).map(b => ({ pill: String(b.type || 'badge').toUpperCase().slice(0, 10), name: b.text || b.type })), text: String(d.content || ''), plat: 'kick' });
    };
    let tries = 0;
    const scheduleRetry = () => {
      if (st.dead || DECK_LC[i] !== st) return;
      clearTimeout(st.timer);
      clearTimeout(st.refreshTimer);
      clearTimeout(st.connectTimer);
      st.status = 'reconnecting';
      st.timer = setTimeout(open, Math.min(30000, 1500 * Math.pow(2, tries++)));
      deckLcRenderSoon();
    };
    const open = async () => {
      if (st.dead || DECK_LC[i] !== st) return;
      clearTimeout(st.refreshTimer);
      clearTimeout(st.connectTimer);
      if (!room) {
        let chRes = null;
        try {
          chRes = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug.toLowerCase()));
          room = chRes && chRes.data && chRes.data.chatroom && chRes.data.chatroom.id;
          channelId = chRes && chRes.data && chRes.data.id;
          const s = slots[i];
          if (s && chRes && chRes.data && !s._kickId) { s._kickId = String(chRes.data.user_id || (chRes.data.user && chRes.data.user.id) || ''); try { ensureSlotChatAssets(i).then(() => deckLcRenderSoon()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:212', e); } }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:213', e); }
        if (st.dead || DECK_LC[i] !== st) return;
        if (!room) {
          if (chRes && chRes.status === 404) {
            st.status = 'error';
            st.err = 'Kick channel not found.';
            deckLcRenderSoon();
            return;
          }
          scheduleRetry();
          return;
        }
      }
      let cfg = null;
      try {
        cfg = window.deck && window.deck.kickRealtime ? await window.deck.kickRealtime({ channelId }) : null;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:kickRealtime', e); }
      if (st.dead || DECK_LC[i] !== st) return;
      if (!cfg || !cfg.ok || !cfg.url) { scheduleRetry(); return; }
      const ws = new WebSocket(cfg.url);
      st.ws = ws;
      let retried = false;
      const retry = () => {
        if (retried || st.dead || DECK_LC[i] !== st || st.ws !== ws) return;
        retried = true;
        scheduleRetry();
      };
      // Guard against sockets that open or stall without completing handshake.
      st.connectTimer = setTimeout(() => {
        if (st.dead || DECK_LC[i] !== st || st.ws !== ws) return;
        try { ws.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:kickConnTimeout', e); }
        retry();
      }, 15000);
      if (cfg.provider === 'centrifugo') {
        let nextId = 1, subId = 0;
        const scheduleRefresh = (ttlSec) => {
          clearTimeout(st.refreshTimer);
          const delayMs = Math.max(60, Number(ttlSec || 0) - 120) * 1000;
          st.refreshTimer = setTimeout(async () => {
            if (st.dead || DECK_LC[i] !== st || st.ws !== ws || ws.readyState !== 1) return;
            try {
              const ref = await window.deck.kickRealtime({ action: 'refresh', clientId: cfg.clientId });
              if (st.dead || DECK_LC[i] !== st || st.ws !== ws || ws.readyState !== 1) return;
              if (ref && ref.ok && ref.token) {
                ws.send(JSON.stringify({ refresh: { token: ref.token }, id: nextId++ }));
              } else {
                try { ws.close(); } catch (_) {}
                retry();
              }
            } catch (e) {
              if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:kickRefresh', e);
              try { ws.close(); } catch (_) {}
              retry();
            }
          }, delayMs);
        };
        ws.onopen = () => {
          if (st.dead || DECK_LC[i] !== st || st.ws !== ws) return;
          try {
            ws.send(JSON.stringify({ connect: { token: cfg.token, name: 'js' }, id: nextId++ }));
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:kickConnect', e); retry(); }
        };
        ws.onmessage = (ev) => {
          if (st.dead || DECK_LC[i] !== st || st.ws !== ws) return;
          st.lastRx = Date.now();
          const lines = String(ev.data || '').split('\n');
          for (let li = 0; li < lines.length; li++) {
            const line = lines[li].trim();
            if (!line) continue;
            let m = null;
            try { m = JSON.parse(line); } catch (e) { continue; }
            if (!m || typeof m !== 'object') continue;
            if (Object.keys(m).length === 0) {
              try { ws.send('{}'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:kickPong', e); }
              continue;
            }
            if (m.error) {
              if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:kickCentrifugoErr', m.error);
              clearTimeout(st.connectTimer);
              try { ws.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:kickErrClose', e); }
              retry();
              return;
            }
            if (m.connect) {
              tries = 0;
              st.lastRx = Date.now();
              subId = nextId++;
              try { ws.send(JSON.stringify({ subscribe: { channel: 'chatrooms.' + room + '.v2', flag: 1 }, id: subId })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:kickSub', e); }
              if (m.connect.expires && m.connect.ttl > 0) scheduleRefresh(m.connect.ttl);
              continue;
            }
            if (m.subscribe !== undefined && (!subId || m.id === subId)) {
              clearTimeout(st.connectTimer);
              if (st.status !== 'live') st.status = 'connected';
              deckLcRenderSoon();
              continue;
            }
            if (m.refresh) {
              if (m.refresh.expires && m.refresh.ttl > 0) scheduleRefresh(m.refresh.ttl);
              continue;
            }
            if (m.disconnect) {
              clearTimeout(st.connectTimer);
              try { ws.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:kickDisc', e); }
              return;
            }
            if (m.push && m.push.pub && m.push.pub.data) {
              clearTimeout(st.connectTimer);
              pushKickEvent(m.push.pub.data.event, m.push.pub.data.data);
            }
          }
        };
      } else {
        ws.onmessage = (ev) => {
          if (st.dead || DECK_LC[i] !== st || st.ws !== ws) return;
          st.lastRx = Date.now();
          let j = null;
          try { j = JSON.parse(ev.data); } catch (e) { return; }
          if (j.event === 'pusher:connection_established') { clearTimeout(st.connectTimer); tries = 0; st.lastRx = Date.now(); ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { auth: '', channel: 'chatrooms.' + room + '.v2' } })); st.status = 'connected'; deckLcRenderSoon(); return; }
          if (j.event === 'pusher:ping') { try { ws.send(JSON.stringify({ event: 'pusher:pong', data: {} })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:226', e); } return; }
          if (j.event === 'pusher:error') { clearTimeout(st.connectTimer); try { ws.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:pusherErr', e); } retry(); return; }
          pushKickEvent(j.event, j.data);
        };
      }
      ws.onclose = retry;
      ws.onerror = () => { if (st.dead || DECK_LC[i] !== st || st.ws !== ws) return; try { ws.close(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:235', e); } retry(); };
    };
    st.reopen = open;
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
        st.lastRx = Date.now();
        (r.msgs || []).forEach(m => deckLcPush(i, st, { id: m.id, user: m.user, authorId: m.authorId || '', color: '', badges: m.badges || [], text: (m.paid ? '[' + m.paid + '] ' : '') + m.text, _ye: m.emojis || [], plat: 'youtube' }));
        if (Array.isArray(r.deletedIds) && r.deletedIds.length) {
          r.deletedIds.forEach(mid => deckLcDeleteMsg(i, st, mid));
        }
        if (Array.isArray(r.deletedAuthors) && r.deletedAuthors.length) {
          const authSet = new Set(r.deletedAuthors.map(String));
          const before = st.msgs.length;
          st.msgs = st.msgs.filter(x => !x.authorId || !authSet.has(String(x.authorId)));
          if (st.msgs.length !== before) deckLcRenderSoon();
        }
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
      const dggFn = (typeof deckDggApplies === 'function' && deckDggApplies(s));
      const dggEx = dggFn && (typeof deckDggExclusive === 'function' ? deckDggExclusive(s) : (deckDggMode() === 'dgg' || k === 'destiny'));
      // Bare destiny.gg pages have no platform chat: always exclusive-DGG,
      // never the YouTube reader with an undefined video id.
      if (k === 'destiny') { if (dggFn) deckLcDgg(i, st); else { st.status = 'error'; st.err = 'DGG chat is off (DGG / Both mode reads it).'; } }
      else if (dggEx) deckLcDgg(i, st);
      else {
        if (k === 'twitch') deckLcTwitch(i, st, s.parsed.channel);
        else if (k === 'kick') deckLcKick(i, st, s.parsed.channel);
        else if (k === 'youtube-channel' && !s.parsed.id) {
          st.status = 'connecting';
          st.err = 'Resolving live stream for this YouTube channel…';
          deckLcRenderSoon();
        }
        else deckLcYouTube(i, st, s.parsed.id);
        // Shared timeline (Both mode, or a pinned slot): platform reader
        // above + DGG tail into the same state.
        if (dggFn) deckLcDggTail(i, st);
      }
    } catch (e) { st.status = 'error'; st.err = String(e && e.message || e); }
  }
  // Readers stop when the merged view is gone for a while, or the slot changed.
  // Sockets can also die silently (half-open: no close event, no messages,
  // and Twitch only PINGs every few minutes): a reader that heard nothing
  // for 8 minutes is presumed dead and reconnected. Quiet channels still get
  // PINGs, so this only fires on genuinely stalled sockets.
  var DECK_LC_STALE_MS = 8 * 60 * 1000;
  function deckLcStale(st) {
    try {
      if (!st || st.dead) return false;
      if (st.status !== 'connected' && st.status !== 'live') return false;
      return Date.now() - (st.lastRx || 0) > DECK_LC_STALE_MS;
    } catch (e) { return false; }
  }
  function deckLcForceReconnect(i) {
    const st = DECK_LC[i];
    if (!st || st.dead || typeof st.reopen !== 'function') return false;
    try { clearTimeout(st.timer); clearTimeout(st.refreshTimer); clearTimeout(st.connectTimer); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:308', e); }
    try { if (st.ws) { st.ws.onopen = st.ws.onmessage = st.ws.onerror = st.ws.onclose = null; st.ws.close(); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:310', e); }
    st.ws = null;
    st.status = 'reconnecting';
    try { st.reopen(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:313', e); }
    deckLcRenderSoon();
    return true;
  }
  function deckChatReload() {
    try {
      Object.keys(DECK_LC).forEach((k) => deckLcStop(+k));
      refreshChats(true);
      for (let i = 0; i < MAX_SLOTS; i++) { try { if (deckLiveReadable(slots[i])) deckLiveChatEnsure(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:321', e); } }
      try { if (typeof deckChatViewerPaint === 'function') deckChatViewerPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:322', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:323', e); }
    try { errorLine.textContent = 'Chats reloaded — video keeps playing.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:324', e); }
    return true;
  }
  try {
    window.addEventListener('online', () => {
      try { deckChatReload(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:329', e); }
      try { errorLine.textContent = 'Back online — chats reloaded.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:330', e); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:332', e); }
  setInterval(() => {
    const box = document.getElementById('vodMerged');
    const inView = box && document.contains(box) ? String(box.dataset.slots || '').split(',').map(Number) : [];
    Object.keys(DECK_LC).forEach((k) => {
      const i = +k, st = DECK_LC[k], s = slots[i];
      if (!s || !deckLiveReadable(s) || deckLcKey(s) !== st.key) { deckLcStop(i); return; }
      if (inView.indexOf(i) >= 0) st.seen = Date.now();
      else if (Date.now() - st.seen > 45000) deckLcStop(i);
    });
    Object.keys(DECK_LC).forEach((k) => { if (deckLcStale(DECK_LC[k])) deckLcForceReconnect(+k); });
  }, 10000);

  // ——— Timeline ———
  // Changes when a slot's emote/badge sets finish loading, so rendered rows
  // get repainted with images once (and only then).
  function deckChatEmoteSig(i) {
    try {
      const m = deckSlotEmotes(i); let n = m ? Object.keys(m).length : 0;
      const bk = 'tw-badge:' + ((slots[i] && slots[i]._twId) || 'global');
      n += ':' + Object.keys(((emoteCache[bk] || {}).map) || {}).length;
      return n + ':' + deckEmoteRevision;
    } catch (e) { return '0'; }
  }
  const deckReplaySeenAt = {};
  let deckLcRenderT = 0;
  // The merged box itself scrolls (.vod-merged has the overflow), not the
  // outer chatBody — measuring the wrong element froze follow (and hid new
  // arrivals below the fold).
  function deckChatScroller() {
    try {
      const box = document.getElementById('vodMerged');
      if (box && document.contains(box)) return box;
      if (deckChatLastScroller && deckChatLastScroller.isConnected) return deckChatLastScroller;
      const list = document.querySelector('#chatBody .kchat-list, #chatBody .vod-chat-list');
      if (list) return list;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:365', e); }
    try { return document.getElementById('chatBody'); } catch (e) { return null; }
  };
  function deckLcRenderSoon() { if (deckLcRenderT) return; deckLcRenderT = requestAnimationFrame(() => { deckLcRenderT = 0; try { if (!deckAppHidden) renderMergedChat(); } catch (e) { deckWarn('chat.render', e); } }); }
  function deckLcClock(ms) { try { return deckTime(new Date(ms)); } catch (e) { return ''; } }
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
  let deckChatSourcesCollapsed = false;
  try { deckChatSourcesCollapsed = localStorage.getItem('deck_chat_sources_collapsed') === '1'; } catch (e) { /* expanded by default */ }
  function deckLcBindSources(root) {
    root.querySelectorAll('.dk-ac-pop').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); deckChatPopout(+b.dataset.slot, e.shiftKey ? false : undefined); }));
    const section = root.matches('.dk-ac-srcs') ? root : root.querySelector('.dk-ac-srcs');
    if (!section || section.dataset.collapseWired) return;
    section.dataset.collapseWired = '1';
    section.open = !deckChatSourcesCollapsed;
    section.addEventListener('toggle', () => {
      if (!section.isConnected) return;
      deckChatSourcesCollapsed = !section.open;
      try { localStorage.setItem('deck_chat_sources_collapsed', section.open ? '0' : '1'); } catch (e) { /* keep the session preference */ }
    });
  }
  buildMergedChat = function(slotList) {
    const box = document.createElement('div');
    box.className = 'vod-merged dk-allchat';
    box.id = 'vodMerged';
    box.dataset.slots = slotList.join(',');
    slotList.forEach(i => deckLiveChatEnsure(i));
    try { deckEnsureVodChatTicker(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:390', e); }
    setTimeout(() => { try { renderMergedChat(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:391', e); } }, 0);
    return box;
  };
  renderMergedChat = function() {
    const box = document.getElementById('vodMerged');
    if (!box || !document.contains(box)) return;
    if (deckChatIsReading(box) && box.querySelector('.dk-ac-srcs')) return;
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
        // Keep each message's own platform (a shared +dgg state mixes feeds —
        // stamping everything with the slot platform mislabels DGG rows and
        // breaks the DGG filter for them).
        if (st) st.msgs.forEach(m => rows.push({ m, i, at: m.arrived, plat: (m && m.plat) || plat }));
      } else if (vodReplayable(s)) {
        const st = vodChatState[i];
        const pos = vodChatPos(i);
        srcs.push({ i, s, plat, status: st ? 'replay' : 'loading', n: st && st.msgs ? st.msgs.length : 0 });
        if (st && st.msgs) st.msgs.filter(m => pos == null || m.t <= pos + 1).slice(-120).forEach((m) => {
          const k = i + '|' + (m.id || m.t + m.user);
          if (!deckReplaySeenAt[k]) {
            const seenKeys = Object.keys(deckReplaySeenAt);
            if (seenKeys.length > 2000) {
              seenKeys.sort((a, b) => deckReplaySeenAt[a] - deckReplaySeenAt[b]).slice(0, seenKeys.length - 1500).forEach(old => delete deckReplaySeenAt[old]);
            }
            deckReplaySeenAt[k] = Date.now();
          }
          rows.push({ m, i, at: deckReplaySeenAt[k], plat, replay: true });
        });
      } else {
        srcs.push({ i, s, plat, status: 'none' });
      }
      try {
        const extra = (typeof deckSlotCommentRows === 'function') ? deckSlotCommentRows(i, s) : null;
        if (extra) extra.forEach(m => rows.push({ m, i, at: m.arrived || Date.now(), plat: m.plat || plat }));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:433', e); }
    });
    // Chat delay (sync chat to a delayed video source): live rows younger
    // than the delay stay hidden until they age in.
    const chatDlMs = (typeof deckChatDelayMs === 'function') ? (deckChatDelayMs() || 0) : 0;
    const nowMs = Date.now();
    const vis = rows.filter(r => deckRowMatches(r.m, q) && deckMsgFiltered(r.m, r.i, cf) === 'show' && (r.replay || !chatDlMs || (nowMs - (r.m.arrived || 0)) >= chatDlMs))
      .sort((a, b) => a.at - b.at).slice(-220);
    const srcHtml = '<details class="dk-ac-srcs" open><summary class="dk-ac-src-toggle"><span>Streams</span><span class="dk-ac-src-count">' + srcs.length + '</span></summary><div class="dk-ac-src-list">' + srcs.map((x) => {
      const st = { live: 'live', connected: 'connected', connecting: 'connecting…', reconnecting: 'reconnecting…', replay: 'replay', loading: 'loading replay…', error: 'unavailable', none: 'not readable' }[x.status] || x.status;
      let dggMark = '';
      try {
        const key = (typeof DECK_LC !== 'undefined' && DECK_LC[x.i] && DECK_LC[x.i].key) || '';
        if (typeof deckPlatSvg === 'function' && /\+dgg$/.test(key)) dggMark = '<span class="dk-ac-dgg" title="DGG also merges here">' + deckPlatSvg('dgg') + '</span>';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:447', e); }
      return '<span class="dk-ac-src st-' + x.status + '" title="' + escHtml('Slot ' + (x.i + 1) + ' · ' + (x.s.label || x.s.url) + (x.err ? ' — ' + x.err : '')) + '">' + deckPlatSvg(x.plat) + dggMark + '<b>S' + (x.i + 1) + '</b><span>' + escHtml((function() { try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(x.s.url, x.s.label || ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:448', e); } return String(x.s.label || '').replace(/^(YouTube|Twitch|Kick)\s*·\s*/, '').slice(0, 22); })()) + '</span><em>' + escHtml(st) + '</em>' +
        (x.plat && x.status !== 'replay' && x.status !== 'loading' ? '<button type="button" class="dk-ac-pop" data-slot="' + x.i + '" title="Pop out this chat (its own window)">' + deckIcon('window') + '</button>' : '') + '</span>';
    }).join('') + (typeof deckEvStripHtml === 'function' ? (deckEvStripHtml(slotList) || '') : '') + '</div></details>';
    // Patch instead of rebuilding: a full innerHTML swap on every message
    // re-created every emote/avatar image and the source pills (flicker).
    const rowKey = (r) => r.i + '|' + (r.m.id || (r.m.t + '|' + r.m.user));
    const rowHtml = (r) => {
      const mhl = deckMsgHighlight(r.m, cf);
      // Replays are old VOD chat — never a Windows notification (the central
      // highlight gate also drops them; this skips the work outright).
      if (mhl && !r.replay) deckMaybeNotifyHighlight(r.m, r.i, mhl);
      let body = '';
      try { body = (r.m && r.m.sys) ? deckSysCardHtml(r.m) : deckLcRowHtml(r.m, r.i); } catch (e) { body = escHtml((r.m.user || '?') + ': ' + (r.m.text || '')); }
      return '<div class="vm-row dk-ac-row' + (r.replay ? ' is-replay' : '') + '" data-platform="' + escHtml(r.plat || '') + '" data-slot="' + r.i + '" data-k="' + escHtml(rowKey(r)) + '">' +
        '<span class="vm-tag dk-ac-tag" title="Slot ' + (r.i + 1) + (r.replay ? ' · replay' : '') + '">' + deckPlatSvg(r.plat) + 'S' + (r.i + 1) + '</span>' +
        (r.replay && typeof fxReplayLabel === 'function' ? '<button type="button" data-slot="'+r.i+'" data-fx-replay-seek="'+(fxReplayMedia(r.i,r.m.t)??'')+'" title="Replay clock mapping">'+escHtml(fxReplayLabel(r.i,r.m.t))+'</button>' : '') + '<div class="vc-row' + (mhl ? ' vc-hl' : '') + '" style="flex:1">' + body + '</div></div>';
    };
    const rk = q + '|' + JSON.stringify(cf) + '|' + slotList.map(deckChatEmoteSig).join(',') + '|' + (typeof deckEvStripSig === 'function' ? deckEvStripSig(slotList) : '') + '|' + localStorage.getItem('deck_replay_clock');
    const keys = vis.map(rowKey);
    const srcEl = box.firstElementChild && box.firstElementChild.classList.contains('dk-ac-srcs') ? box.firstElementChild : null;
    if (srcEl && box._srcHtml !== srcHtml) {
      // Keep the disclosure and its focused summary while source statuses,
      // counts or event cards change underneath it.
      const next = document.createElement('div'); next.innerHTML = srcHtml;
      srcEl.querySelector('.dk-ac-src-count').textContent = String(srcs.length);
      srcEl.querySelector('.dk-ac-src-list').replaceWith(next.querySelector('.dk-ac-src-list'));
      deckLcBindSources(srcEl);
    }
    let patched = false;
    if (vis.length && srcEl && box._rk === rk && Array.isArray(box._keys) && box._keys.length) {
      const nset = new Set(keys), oset = new Set(box._keys);
      const keptNew = keys.filter(k => oset.has(k)), keptOld = box._keys.filter(k => nset.has(k));
      const firstAdded = keys.findIndex(k => !oset.has(k));
      const inOrder = keptNew.length === keptOld.length && keptNew.every((k, x) => k === keptOld[x]);
      if (keptNew.length && inOrder && (firstAdded < 0 || firstAdded === keptNew.length)) {
        box.querySelectorAll('.dk-ac-row').forEach((row) => { if (!nset.has(row.dataset.k)) row.remove(); });
        if (firstAdded >= 0) box.insertAdjacentHTML('beforeend', vis.slice(firstAdded).map(rowHtml).join(''));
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
      if (box._html !== html) {
        const focusedSummary = srcEl && srcEl.querySelector('summary') === document.activeElement;
        box.innerHTML = html;
        if (srcEl) box.firstElementChild.replaceWith(srcEl);
        else deckLcBindSources(box);
        if (focusedSummary) srcEl.querySelector('summary').focus({ preventScroll: true });
      }
      box._html = html;
    } else box._html = '';
    box._rk = rk; box._keys = keys; box._srcHtml = srcHtml;
    deckChatPinLatest(box);
    deckChatScheduleFollow();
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
      cb.addEventListener('change', () => { try { localStorage.setItem('deck_chat_ping', cb.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:507', e); } });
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
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:528', e); }
  }
  try {
    const __notifyHi = deckMaybeNotifyHighlight;
    deckMaybeNotifyHighlight = function(m, slotIdx, word) {
      let fresh = false;
      try { fresh = !!word && !deckHiNotified[word + '|' + (m.id || (m.user + ':' + String(m.text || '').slice(0, 40)))]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:534', e); }
      const r = __notifyHi.apply(this, arguments);
      if (fresh) deckChatPing();
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:539', e); }

  // ——— Chat pop-out per slot (+ always on top) ———
  // DGG-exclusive slots pop the official DGG embed (same room as the tabs);
  // shared slots keep the platform popout.
  function deckPopoutSrc(s) {
    const p = s && s.parsed;
    if (!p) return '';
    try {
      if ((typeof deckDggExclusive === 'function' && deckDggExclusive(s)) ||
        (p.kind === 'destiny' && typeof deckDggApplies === 'function' && deckDggApplies(s))) {
        return 'https://www.destiny.gg/embed/chat';
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:552', e); }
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
    try { const cs = getComputedStyle(document.documentElement); accent = cs.getPropertyValue('--focus').trim() || accent; bg = cs.getPropertyValue('--bg').trim() || bg; } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:565', e); }
    const r = await window.deck.chatPopout({ key: 'slot' + i + ':' + deckLcKey(s), src, title: 'Chat · S' + (i + 1) + ' · ' + String(s.label || '').replace(/^(YouTube|Twitch|Kick|DGG)\s*·\s*/, ''), onTop: !!onTop, accent, bg });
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
    try { deckCtxClose(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:579', err); }
    const menu = document.createElement('div');
    menu.className = 'deck-ctx-menu';
    menu.innerHTML = '<div class="ctx-head"></div>' +
      '<button type="button" class="ctx-item" data-a="pop">' + deckIcon('window') + '<span>Pop out this chat</span></button>' +
      '<button type="button" class="ctx-item" data-a="top">' + deckIcon('pin') + '<span>Pop out · always on top</span></button>';
    const chatLabel = 'S' + (i + 1) + ' · ' + (slots[i].label || '');
    if (typeof deckCtxHeadFill === 'function') deckCtxHeadFill(menu.querySelector('.ctx-head'), slots[i].url, chatLabel);
    else { menu.querySelector('.ctx-head').innerHTML = deckPlatSvg(deckPlatOf(slots[i].url)) + '<span></span>'; menu.querySelector('.ctx-head span').textContent = chatLabel; }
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
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:603', e); }
  // Palette entries for each slot with a live chat.
  try {
    const __bpiPop = buildPaletteItems;
    buildPaletteItems = function(q) {
      for (let k = deckPaletteExtra.length - 1; k >= 0; k--) if (deckPaletteExtra[k] && deckPaletteExtra[k].__pop) deckPaletteExtra.splice(k, 1);
      for (let i = 0; i < layoutCount; i++) {
        if (!deckPopoutSrc(slots[i])) continue;
        const nm = 'S' + (i + 1) + ' ' + String(slots[i].label || '').replace(/^(YouTube|Twitch|Kick|DGG)\s*·\s*/, '').slice(0, 40);
        deckPaletteExtra.push({ label: 'Pop out chat: ' + nm, run: ((k) => () => deckChatPopout(k, false))(i), icon: 'window', hay: 'detach chat window', __pop: true });
        deckPaletteExtra.push({ label: 'Pop out chat (always on top): ' + nm, run: ((k) => () => deckChatPopout(k, true))(i), icon: 'pin', hay: 'detach chat window float', __pop: true });
      }
      deckPaletteExtra.push({ label: 'Chats: merged view (all chats in one timeline)', run: () => { chatStackAll = 'merged'; try { localStorage.setItem('deck_chat_view', 'merged'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:615', e); } applyChatViewLabel(); refreshChats(); }, icon: 'chat', hay: 'all chats combined together', __pop: true });
      return __bpiPop.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:618', e); }
  try {
    Object.assign(window.__deck25, {
      liveChat: () => { const o = {}; Object.keys(DECK_LC).forEach(k => { const st = DECK_LC[k]; o[k] = { key: st.key, status: st.status, err: st.err, n: st.msgs.length, plat: st.plat, last: st.msgs.slice(-3).map(m => ({ user: m.user, text: String(m.text).slice(0, 60), plat: m.plat })) }; }); return o; },
      liveChatStart: (i) => { deckLiveChatEnsure(i); return !!DECK_LC[i]; },
      pingCount: () => deckPingCount,
      popout: (i, onTop) => deckChatPopout(i, onTop),
      popoutSrc: (i) => deckPopoutSrc(slots[i])
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('47-live-chat-merged:627', e); }
