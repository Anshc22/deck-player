  // ——— VOD chat replay: timestamp-synced Twitch + Kick comments ———
  const vodChatState = {};
  // Unread counts per chat tab (replay rows that arrived while another tab
  // was active; live embeds are opaque to us so only replay is counted).
  var deckChatUnread = {}, deckChatSeenT = {};
  function deckChatUnreadTick(i) {
    try {
      const st = vodChatState[i];
      if (!st || !st.msgs || !st.msgs.length) { delete deckChatUnread[i]; return; }
      const maxT = st.msgs[st.msgs.length - 1].t || 0;
      const visible = (typeof chatStackAll === 'undefined' || chatStackAll !== 'tabs') ||
        ((typeof activeChatTab === 'number') && i === activeChatTab);
      if (visible) {
        deckChatSeenT[i] = maxT;
        if (deckChatUnread[i]) { delete deckChatUnread[i]; deckPaintChatUnread(); }
      } else {
        const seen = deckChatSeenT[i] || 0;
        let n = 0;
        for (let k = st.msgs.length - 1; k >= 0; k--) {
          if ((st.msgs[k].t || 0) > seen) n++;
          else break;
        }
        if (n > 0) { deckChatUnread[i] = n; deckPaintChatUnread(); }
        else if (deckChatUnread[i]) { delete deckChatUnread[i]; deckPaintChatUnread(); }
      }
    } catch (e) {}
  }
  function deckPaintChatUnread() {
    try {
      document.querySelectorAll('#chatTabs .chat-tab').forEach(tab => {
        const si = parseInt(tab.getAttribute('data-slot'), 10);
        if (isNaN(si)) return;
        let badge = tab.querySelector('.chat-unread');
        const n = deckChatUnread[si] || 0;
        if (n > 0 && si !== activeChatTab) {
          if (!badge) {
            badge = document.createElement('span');
            badge.className = 'chat-unread';
            tab.appendChild(badge);
          }
          badge.textContent = n > 99 ? '99+' : String(n);
          badge.style.display = '';
        } else if (badge) {
          badge.style.display = 'none';
        }
      });
    } catch (e) {}
  }
  function twitchColor(name) {
    let h = 0;
    const s = String(name || '?');
    for (let k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) % 360;
    return 'hsl(' + h + ',70%,62%)';
  }
  function vodChatKey(i) {
    const s = slots[i];
    return s ? (s.parsed.kind + ':' + (s.parsed.video || s.url)) : null;
  }
  function vodChatPos(i) {
    try {
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
      if (v && isFinite(v.currentTime)) return v.currentTime;
    } catch (e) {}
    // Twitch embed-API VODs report time through the player object.
    try {
      const tp = (typeof deckTwApiPos === 'function') ? deckTwApiPos(i) : null;
      if (tp != null) return tp;
    } catch (e) {}
    // YouTube (and any iframe slot) has no media element: fall back to the
    // tracked player time so VOD replay works paused as well as playing.
    try {
      const s = slots[i];
      if (s && typeof s.ytTime === 'number' && isFinite(s.ytTime) && s.ytTime >= 0) return s.ytTime;
    } catch (e) {}
    return null;
  }
  function deckVodChatNudge(i) {
    try {
      if (i === undefined) Object.keys(vodChatState).forEach(k => { if (vodChatState[k]) vodChatState[k].lastFetch = 0; });
      else if (vodChatState[i]) vodChatState[i].lastFetch = 0;
    } catch (e) {}
  }
  function mergeVodRows(st, rows) {
    const seen = {};
    st.msgs.forEach(m => { seen[m.id] = 1; });
    rows.forEach(m => { if (!seen[m.id]) { seen[m.id] = 1; st.msgs.push(m); } });
    st.msgs.sort((a, b) => a.t - b.t);
    if (st.msgs.length > 400) st.msgs = st.msgs.slice(st.msgs.length - 400);
  }
  async function twitchChatWindow(vodId, posSec) {
    // NOTE: contentOffsetSeconds is a coarse page hint (server returns fixed
    // ~59-edge pages starting at/before the offset), NOT a precise seek. So
    // merge everything fetched and let the render filter (t <= pos) decide
    // visibility — filtering here starves the panel.
    const off = Math.max(0, Math.floor(posSec) - 20);
    const q = 'query { video(id: "' + String(vodId).replace(/"/g, '') + '") { comments(contentOffsetSeconds: ' + off + ', first: 100) { edges { node { contentOffsetSeconds commenter { displayName login } message { fragments { text } userBadges { setID version } } } cursor } } } }';
    // Twitch's public reader first (no Client-ID / sign-in needed — Twitch
    // answers HTTP 400 when an app's own Client-ID asks for comments), then
    // the signed-in path as a fallback.
    let edges = null, perr = '';
    try {
      const pr = window.deck && window.deck.twitchPublic ? await window.deck.twitchPublic({ op: 'comments', video: vodId, offset: off }) : null;
      if (pr && pr.ok) edges = pr.edges; else if (pr) perr = pr.error || '';
    } catch (e) {}
    if (!edges && twitchClientId()) {
      const res = await twitchGql(q, {}, undefined);
      const gerr = twitchGqlError(res);
      const d = twitchGqlData(res);
      edges = d && d.video && d.video.comments && d.video.comments.edges;
      if (!Array.isArray(edges)) return { error: perr || gerr || 'no comments' };
    }
    if (!Array.isArray(edges)) return { error: perr || 'no comments' };
    return {
      msgs: edges.map(e => {
        const n = e.node || {};
        const txt = ((n.message && n.message.fragments) || []).map(f => f.text || '').join('');
        const user = (n.commenter && n.commenter.displayName) || '???';
        const login = (n.commenter && n.commenter.login) || null;
        // NOTE: edge cursors are NOT unique per comment (whole pages share one
        // cursor), so the dedup key is content-based, not cursor-based.
        const badges = ((n.message && n.message.userBadges) || [])
          .filter(b => b && b.setID)
          .map(b => ({ set: b.setID, ver: b.version || '1' }));
        return {
          id: (+n.contentOffsetSeconds || 0) + '|' + user + '|' + txt.slice(0, 80),
          t: +n.contentOffsetSeconds || 0, user, login, badges,
          color: (n.message && n.message.userColor) || twitchColor(user), text: txt.slice(0, 500)
        };
      })
    };
  }
  // destiny.gg chat via polecat day-logs: fetched once per minute, shown
  // newest-last like a live room (wall-clock; not seek-synced to video).
  async function deckDggRefresh(i, st) {
    try {
      if (st.busy) return;
      if (st.ready && (Date.now() - st.lastFetch < 60000)) { st.pos = 1e12; return; }
      st.busy = true;
      const now = new Date();
      const day = now.toISOString().slice(0, 10);
      let r = null;
      if (window.deck && window.deck.fetchJson) {
        r = await window.deck.fetchJson('https://polecat.me/api/daylogs?date=' + day + '&size=1000');
      }
      const arr = (r && r.ok && Array.isArray(r.data)) ? r.data : (Array.isArray(r && r.data) ? r.data : []);
      if (!arr.length) {
        st.status = 'DGG chat empty right now.';
        st.busy = false;
        return;
      }
      const base = Date.parse(day + 'T00:00:00Z') || 0;
      const rows = arr.slice(-300).map(m => {
        const t = Math.max(0, (((+m.date || 0) - base) / 1000) || 0);
        return {
          id: 'dgg:' + (m.id || (t + ':' + m.nick)),
          t: t, user: m.nick || '???', login: null, badges: [],
          color: twitchColor(m.nick || '?'), text: String(m.text || '').slice(0, 500)
        };
      });
      mergeVodRows(st, rows);
      st.ready = true;
      st.status = '';
      st.pos = 1e12; // everything visible: live-room semantics
      st.lastFetch = Date.now();
      try { await ensureSlotChatAssets(i); } catch (e) {}
      st.busy = false;
    } catch (e) {
      try { st.busy = false; } catch (err) {}
    }
  }
  function kickIso(ms) {
    try { return new Date(ms).toISOString().split('.')[0] + 'Z'; } catch (e) { return null; }
  }
  // Badge harvest: the history API includes sender badges only on some
  // responses, so remember every badge set seen (keyed by username) and reuse
  // it for that user's other messages.
  const kickUserBadges = {};
  function kickSenderBadges(sender) {
    const badges = [];
    try {
      const b2 = sender.badges_v2 || sender.badgesV2 || [];
      (Array.isArray(b2) ? b2 : []).forEach(b => {
        const img = b && (b.image_url || b.imageUrl || (b.badge_image && (b.badge_image.src || b.badge_image.url)));
        if (img) badges.push({ img, name: b.name || b.title || 'badge' });
      });
      const b1 = sender.badges || [];
      (Array.isArray(b1) ? b1 : []).forEach(b => {
        if (b && (b.type || b.text) && !badges.some(x => (x.name || '').toLowerCase() === String(b.type || b.text).toLowerCase())) {
          badges.push({ pill: String(b.text || b.type).slice(0, 14), name: b.type || 'badge' });
        }
      });
    } catch (e) {}
    return badges;
  }
  async function kickChatPage(channelId, startAbsMs, useCursor) {
    const iso = kickIso(startAbsMs);
    if (!iso) return { msgs: [], cursor: null };
    let url = 'https://web.kick.com/api/v1/chat/' + encodeURIComponent(channelId) +
      (useCursor ? '/history?cursor=' + encodeURIComponent(useCursor)
        : '/history?start_time=' + encodeURIComponent(iso));
    try {
      const res = await window.deck.fetchJson(url);
      const d = res && res.data && res.data.data;
      const msgs = d && d.messages;
      if (!Array.isArray(msgs)) return { msgs: [], cursor: null };
      try {
        msgs.forEach(m => {
          const u = m && m.sender && m.sender.username;
          if (!u) return;
          const b = kickSenderBadges(m.sender);
          if (b.length) kickUserBadges[String(u).toLowerCase()] = b;
        });
      } catch (e) {}
      return { msgs, cursor: d.cursor || null };
    } catch (e) { return { msgs: [], cursor: null }; }
  }
  function kickChatRow(m, vodStartMs) {
    const sender = (m && m.sender) || {};
    const ident = sender.identity || {};
    let text = String((m && m.content) || '');
    const abs = Date.parse(m.created_at);
    if (!isFinite(abs)) return null;
    let color = ident.color || '';
    if (!/^#[0-9a-f]{6}$/i.test(color)) color = twitchColor(sender.username || '?');
    const badges = kickSenderBadges(sender);
    try {
      if (!badges.length && sender.username && kickUserBadges[String(sender.username).toLowerCase()]) {
        kickUserBadges[String(sender.username).toLowerCase()].forEach(b => badges.push(b));
      }
    } catch (e) {}
    return {
      id: m.id || (abs + ':' + text.slice(0, 24)),
      t: Math.max(0, (abs - vodStartMs) / 1000),
      user: sender.username || '???', color, badges, text: text.slice(0, 500)
    };
  }
  async function deckVodChatRefresh(i, force) {
    const s = slots[i];
    if (!s || !vodReplayable(s)) return;
    const kind = s.parsed.kind;
    // destiny.gg: DGG chat mirrors destiny's Kick/Twitch streams (polecat
    // day-logs, wall-clock synced). Not seekable, no replay API.
    const dgg = (kind === 'kick' || (kind === 'twitch' && s.parsed.channel && !s.parsed.video)) &&
      s.parsed.channel && String(s.parsed.channel).toLowerCase() === 'destiny';
    const pos = vodChatPos(i);
    const key = vodChatKey(i);
    let st = vodChatState[i];
    if (!st || st.key !== key) st = vodChatState[i] = { key, msgs: [], lastFetch: 0, pos: 0, ready: false, status: '' };
    if (deckChatHoverPause) { deckChatPausedNotice(i); return; }
    if (dgg) {
      try { await deckDggRefresh(i, st); } catch (e) { st.status = 'DGG chat failed.'; }
      st.busy = false;
      renderVodChatPanel(i);
      try { if (document.getElementById('vodMerged')) renderMergedChat(); } catch (e) {}
      return;
    }
    // Prune dead states.
    try {
      Object.keys(vodChatState).forEach(k => {
        const sl = slots[k];
        if (!sl || !vodReplayable(sl) || vodChatKey(+k) !== vodChatState[k].key) delete vodChatState[k];
      });
    } catch (e) {}
    if (pos == null) {
      if (kind === 'twitch-vod') {
        const c = screens[i] && screens[i].querySelector('.twapi-wrap');
        if (c && c._twApiFailed) {
          const why = (s.parsed.video && twitchHlsErr[s.parsed.video]) || 'native playback unavailable';
          st.status = 'Twitch player fallback (' + why + ') — chat replay needs the native player or the Twitch player to connect.';
        } else if (c) {
          st.status = 'Connecting to Twitch player…';
        } else {
          st.status = 'Play the video to sync chat.';
        }
      } else {
        st.status = kind === 'twitch-vod' && !twitchClientId()
          ? 'Set a Twitch Client-ID in Settings for chat replay.'
          : 'Play the video to sync chat.';
      }
      renderVodChatPanel(i);
      return;
    }
    const jumped = Math.abs(pos - (st.pos || 0)) > 45;
    const due = force || !st.ready || jumped || (Date.now() - st.lastFetch > 5000);
    if (!due) { renderVodChatPanel(i); return; }
    // The ticker fires every 4s but catch-up walks (YouTube fast-forward,
    // Kick cursor walk-back) take longer - never overlap two fetches.
    if (st.busy) return;
    st.busy = true;
    try {
      if (kind === 'twitch-vod') {
        const vid = s.parsed.video;
        if (!/^\d+$/.test(String(vid || ''))) st.status = 'Chat unavailable for Twitch VOD links — open a twitch.tv/videos/<id> link.';
        else {
          const r = await twitchChatWindow(vid, pos);
          if (r.error) st.status = 'Chat unavailable (' + r.error + ').';
          else {
            mergeVodRows(st, r.msgs);
            st.ready = true;
            st.status = '';
          }
        }
      } else if (kind === 'kick-vod') {
        const uuid = s.parsed.video;
        const meta = (uuid && kickChatMeta[uuid]) || null;
        if (!meta || !meta.channelId || !meta.vodStartMs) {
          st.status = 'Chat unavailable for this Kick VOD — it may predate chat history or need its channel link.';
        } else {
          const absMs = meta.vodStartMs + pos * 1000;
          if (!st.ready || jumped) {
            // Backfill: anchor slightly behind pos, then walk backwards until
            // ~5 min of context or 150 messages (pages are tiny: ~2 msgs).
            const first = await kickChatPage(meta.channelId, absMs - 30000, null);
            let raws = first.msgs.slice();
            let cur = first.cursor;
            for (let p = 0; p < 15 && cur && raws.length < 150; p++) {
              const pg = await kickChatPage(meta.channelId, 0, cur);
              if (!pg.msgs.length) break;
              raws = raws.concat(pg.msgs);
              cur = pg.cursor;
              try {
                const oldest = pg.msgs.map(x => Date.parse(x.created_at)).filter(isFinite);
                if (oldest.length && Math.min.apply(null, oldest) < absMs - 300000) break;
              } catch (e) {}
            }
            st.msgs = [];
            mergeVodRows(st, raws.map(m => kickChatRow(m, meta.vodStartMs)).filter(Boolean));
            st.ready = true;
            // Harvest badges from fresh pages (badges ride only some responses)
            // plus any messages the cursor walk missed. Points look forward;
            // the first sits exactly at the playhead.
            try {
              for (const back of [0, 60000, 120000, 180000, 240000]) {
                const hp = await kickChatPage(meta.channelId, absMs - back, null);
                if (hp.msgs && hp.msgs.length) {
                  mergeVodRows(st, hp.msgs.map(m => kickChatRow(m, meta.vodStartMs)).filter(Boolean));
                }
              }
            } catch (e) {}
          } else {
            // Steady-state: the history API returns a small page around the
            // requested time (not everything since), so anchor at the
            // playhead and walk the cursor back until we reach messages we
            // already have. Merge everything - the render filter decides
            // visibility; filtering here drops messages forever.
            const rowOf = (m) => kickChatRow(m, meta.vodStartMs);
            const newestBefore = st.msgs.length ? st.msgs[st.msgs.length - 1].t : -1;
            let pg = await kickChatPage(meta.channelId, absMs, null);
            let cur = pg.cursor;
            mergeVodRows(st, pg.msgs.map(rowOf).filter(Boolean));
            for (let w = 0; w < 5 && cur; w++) {
              const coversNew = pg.msgs.some(m => { const r = rowOf(m); return r && r.t > newestBefore; });
              if (!coversNew) break;
              pg = await kickChatPage(meta.channelId, 0, cur);
              if (!pg.msgs.length) break;
              mergeVodRows(st, pg.msgs.map(rowOf).filter(Boolean));
              cur = pg.cursor;
            }
          }
          if (!st.status.startsWith('Chat unavailable')) st.status = '';
        }
      } else if (kind === 'youtube' || kind === 'youtube-channel') {
        const vid = s.parsed.id;
        if (!vid) st.status = 'No video id.';
        else if (!window.deck || !window.deck.ytVodChat) st.status = 'Chat replay bridge missing.';
        else {
          const base = (typeof s._ytChatMsgs === 'number') ? s._ytChatMsgs : 0;
          let r = null;
          // Seek-accurate path: YouTube's replay answers "chat around 1:23:45"
          // in one request (the old walk from the start never got past the
          // first few minutes).
          if ((!st.ready || jumped) && window.deck.ytReplayAt) {
            const ra = await window.deck.ytReplayAt({ videoId: vid, offsetMs: Math.max(0, (pos - 40) * 1000) });
            if (ra && ra.ok) {
              st.msgs = [];
              mergeVodRows(st, ra.msgs || []);
              s._ytChatCont = ra.next || null;
              let guard = 0;
              const newestT = () => st.msgs.length ? st.msgs[st.msgs.length - 1].t : -1;
              while (s._ytChatCont && newestT() < pos + 5 && guard++ < 6) {
                const pg = await window.deck.ytReplayAt({ videoId: vid, continuation: s._ytChatCont });
                if (!pg || !pg.ok) break;
                s._ytChatCont = pg.next || null;
                if (pg.msgs && pg.msgs.length) mergeVodRows(st, pg.msgs); else break;
              }
              st.ready = true;
              st.status = '';
              r = { ok: true, handled: true };
            }
          } else if (st.ready && s._ytChatCont && window.deck.ytReplayAt) {
            // Keep ahead of the playhead (faster playback needs more pages).
            let guard = 0;
            const newestT = () => st.msgs.length ? st.msgs[st.msgs.length - 1].t : -1;
            while (s._ytChatCont && newestT() < pos + 8 && guard++ < 4) {
              const pg = await window.deck.ytReplayAt({ videoId: vid, continuation: s._ytChatCont });
              if (!pg || !pg.ok) break;
              s._ytChatCont = pg.next || null;
              if (pg.msgs && pg.msgs.length) mergeVodRows(st, pg.msgs); else break;
            }
            st.status = '';
            r = { ok: true, handled: true };
          }
          if (r && r.handled) {
            // done above
          } else if (!st.ready || jumped) {
            r = await window.deck.ytVodChat(vid);
            if (r && r.ok) {
              st.msgs = [];
              mergeVodRows(st, r.msgs || []);
              s._ytChatCont = r.continuation || null;
              // Continuations start at the beginning, so walk them forward
              // (bounded) until the playhead is covered - one page per tick
              // would take minutes to reach a mid-video position.
              let guard = 0;
              const newestT = () => st.msgs.length ? st.msgs[st.msgs.length - 1].t : -1;
              while (s._ytChatCont && newestT() < pos - 5 && guard++ < 25) {
                const pg = await window.deck.ytVodChatPage({ videoId: vid, continuation: s._ytChatCont });
                if (!pg || !pg.ok) break;
                s._ytChatCont = pg.continuation || null;
                if (pg.msgs && pg.msgs.length) mergeVodRows(st, pg.msgs);
                else if (!s._ytChatCont) break;
              }
              st.ready = true;
              st.status = '';
            } else {
              // Plain uploaded video: no live chat ever existed and there's no
              // replay to sync. Say so plainly instead of a technical error.
              st.status = 'No live chat — this is a watched video, not a livestream.' +
                (r && r.error ? ' (' + r.error + ')' : '');
            }
          } else if (s._ytChatCont) {
            r = await window.deck.ytVodChatPage({ videoId: vid, continuation: s._ytChatCont });
            if (r && r.ok) {
              s._ytChatCont = r.continuation || null;
              mergeVodRows(st, r.msgs || []);
              st.status = '';
            }
          }
        }
      }
      st.pos = pos;
      st.lastFetch = Date.now();
      try { await ensureSlotChatAssets(i); } catch (e) {}
    } catch (e) {
      st.status = 'Chat refresh failed.';
    }
    st.busy = false;
    try { deckChatUnreadTick(i); } catch (e) {}
    renderVodChatPanel(i);
    try { if (document.getElementById('vodMerged')) renderMergedChat(); } catch (e) {}
  }
  // While hover-paused the refresh loop stops rebuilding rows (so the hovered
  // link isn't detached under the cursor). Surface a one-line notice instead of
  // leaving the chat silently frozen — inserted without touching the rows.
  function deckChatPausedNotice(i) {
    try {
      const panel = document.querySelector('.vod-chat[data-slot="' + i + '"]');
      const list = panel && panel.querySelector('.vod-chat-list');
      if (list && !list.querySelector('.vod-chat-paused')) {
        const paused = document.createElement('div');
        paused.className = 'vod-chat-paused';
        paused.textContent = 'Paused while hovering — move the mouse away to resume.';
        list.insertBefore(paused, list.firstChild);
      }
      const merged = document.getElementById('vodMerged');
      if (merged && !merged.querySelector('.vod-chat-paused')) {
        const p2 = document.createElement('div');
        p2.className = 'vod-chat-paused';
        p2.textContent = 'Paused while hovering — move the mouse away to resume.';
        merged.insertBefore(p2, merged.firstChild);
      }
    } catch (e) {}
  }
  function renderVodChatPanel(i) {
    const panel = document.querySelector('.vod-chat[data-slot="' + i + '"]');
    if (!panel) return;
    const list = panel.querySelector('.vod-chat-list');
    const statusEl = panel.querySelector('.vod-chat-status');
    const st = vodChatState[i];
    const s = slots[i];
    if (!st || !s || !list) return;
    const pos = vodChatPos(i);
    let stTxt = st.status || ('Chat replay' + (pos != null ? ' · ' + fmtTime(pos) : ''));
    const setStatus = () => { if (statusEl && statusEl.textContent !== stTxt) statusEl.textContent = stTxt; };
    // Preserve reading position: only follow to the bottom when already there,
    // and never yank the scroll while hover-paused (the user is reading).
    let follow = true;
    try { follow = (list.scrollHeight - list.scrollTop - list.clientHeight) < 80; } catch (e) {}
    if (deckChatHoverPause) follow = false;
    const q = deckChatSearchQ();
    const cf = deckChatFilters();
    // Hover-pause: leave the rows exactly as they are (rebuilding would destroy
    // the message under the mouse) and just pin the notice on top.
    const pausedEl = list.querySelector('.vod-chat-paused');
    if (deckChatHoverPause) {
      if (!pausedEl) {
        try {
          const paused = document.createElement('div');
          paused.className = 'vod-chat-paused';
          paused.textContent = 'Paused while hovering — move the mouse away to resume.';
          list.insertBefore(paused, list.firstChild);
        } catch (e) {}
      }
      setStatus();
      return;
    }
    if (pausedEl) pausedEl.remove();
    const rows = st.msgs.filter(m => (pos == null || m.t <= pos + 1) && deckRowMatches(m, q) && deckMsgFiltered(m, i, cf) === 'show').slice(-70);
    if (q && st.msgs.length) stTxt = (stTxt ? stTxt + ' · ' : '') + rows.length + ' match' + (rows.length === 1 ? '' : 'es');
    setStatus();
    if (!rows.length && !st.status) {
      list._keys = null;
      const empty = '<div class="vod-chat-empty">No chat messages at this point yet.</div>';
      if (list.innerHTML !== empty) list.innerHTML = empty;
      return;
    }
    const makeRow = (m) => {
      const row = document.createElement('div');
      row.className = 'vc-row';
      const hl = deckMsgHighlight(m, cf);
      if (hl) {
        try { row.classList.add('vc-hl'); } catch (e) {}
        deckMaybeNotifyHighlight(m, i, hl);
      }
      try {
        row.innerHTML = deckRichMsg(m, i);
      } catch (e) {
        row.textContent = fmtTime(m.t) + ' ' + (m.user || '?') + ': ' + (m.text || '');
      }
      if (hl) {
        try {
          const tag = document.createElement('span');
          tag.className = 'vbd-pill';
          tag.textContent = '★ ' + hl;
          row.appendChild(tag);
        } catch (e) {}
      }
      if (deckTranslateOn() && /[^\x00-\x7F]/.test(String(m.text || ''))) {
        try {
          const tr = document.createElement('div');
          tr.className = 'vc-tr';
          tr.style.cssText = 'font-size:12px;color:var(--text-dim);font-style:italic;';
          tr.textContent = '…translating…';
          row.appendChild(tr);
          deckTranslateText(m.text, i).then(t => {
            try { if (t && document.contains(tr)) tr.textContent = '→ ' + t; else if (document.contains(tr)) tr.remove(); } catch (e) {}
          });
        } catch (e) {}
      }
      row.dataset.k = rowKey(m);
      return row;
    };
    // Patch the list (drop rows that left the window, append new ones)
    // instead of rebuilding it every tick — that re-created every emote image.
    const rowKey = (m) => String(m.id || (m.t + '|' + m.user));
    const rk = q + '|' + JSON.stringify(cf) + '|' + deckTranslateOn() + '|' + (typeof deckChatEmoteSig === 'function' ? deckChatEmoteSig(i) : '');
    const keys = rows.map(rowKey);
    let patched = false;
    if (list._rk === rk && Array.isArray(list._keys) && list._keys.length && rows.length) {
      const nset = new Set(keys), oset = new Set(list._keys);
      const keptNew = keys.filter(k => oset.has(k)), keptOld = list._keys.filter(k => nset.has(k));
      const firstAdded = keys.findIndex(k => !oset.has(k));
      const inOrder = keptNew.length === keptOld.length && keptNew.every((k, x) => k === keptOld[x]);
      if (keptNew.length && inOrder && (firstAdded < 0 || firstAdded === keptNew.length)) {
        Array.from(list.children).forEach((row) => { if (!row.dataset.k || !nset.has(row.dataset.k)) row.remove(); });
        if (firstAdded >= 0) rows.slice(firstAdded).forEach(m => list.appendChild(makeRow(m)));
        patched = true;
      }
    }
    if (!patched) {
      list.innerHTML = '';
      rows.forEach(m => list.appendChild(makeRow(m)));
    }
    list._rk = rk; list._keys = keys;
    try { if (follow) list.scrollTop = list.scrollHeight; } catch (e) {}
    try { deckNoteChatRerender(); } catch (e) {}
  }
  // ——— VOD recap: chat-spike density → jump to hype moments ———
  function deckSpikeBuckets(i, n, durHint) {
    try {
      const st = vodChatState[i];
      if (!st || !st.msgs.length) return [];
      let dur = durHint;
      if (!dur || !isFinite(dur)) {
        try {
          const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
          if (v && isFinite(v.duration)) dur = v.duration;
        } catch (e) {}
      }
      if (!dur || !isFinite(dur)) dur = Math.max.apply(null, st.msgs.map(m => m.t || 0).concat([60]));
      n = Math.max(12, Math.min(90, n || 60));
      const buckets = [];
      for (let b = 0; b < n; b++) buckets.push({ t: (dur * b) / n, n: 0, sample: null });
      st.msgs.forEach(m => {
        const t = +m.t || 0;
        const b = Math.max(0, Math.min(n - 1, Math.floor((t / dur) * n)));
        buckets[b].n++;
        if (!buckets[b].sample && m.text) buckets[b].sample = (m.user || '?') + ': ' + String(m.text).slice(0, 80);
      });
      return buckets;
    } catch (e) { return []; }
  }
  // Frame step for paused VODs (Shift+, / Shift+.). Native seeks 1/30s;
  // YouTube pauses first, then nudges from the last tracked position.
  function deckStepFrame(i, dir) {
    try {
      const s = slots[i];
      if (!s) return false;
      const step = 1 / 30;
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio'));
      if (v && isFinite(v.duration)) {
        try { if (!v.paused) v.pause(); } catch (e) {}
        try { v.currentTime = Math.max(0, Math.min(Math.max(0, v.duration - 0.1), v.currentTime + dir * step)); } catch (e) {}
        try { deckVodChatNudge(i); } catch (e) {}
        return true;
      }
      const f = screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]');
      if (f && f.contentWindow) {
        const cur = (typeof s.ytTime === 'number' && isFinite(s.ytTime)) ? s.ytTime : 0;
        const next = Math.max(0, cur + dir * step);
        try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*'); } catch (e) {}
        try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [next, true] }), '*'); } catch (e) {}
        try { s.ytTime = next; } catch (e) {}
        try { deckFlashMsg((dir < 0 ? '-' : '+') + '1 frame'); } catch (e) {}
        return true;
      }
    } catch (e) {}
    errorLine.textContent = 'Frame step needs a paused VOD in the active slot.';
    return false;
  }
  // Per-slot zoom/pan/crop: transform the media element (fit/fill/stretch
  // presets plus free zoom + pan for cropping overlays out).
  function deckZoomState(i) {
    try {
      const s = slots[i];
      if (!s) return null;
      if (!s.zoom || typeof s.zoom !== 'object') s.zoom = { mode: 'fit', z: 1, x: 0, y: 0 };
      return s.zoom;
    } catch (e) { return null; }
  }
  function deckApplyZoom(i) {
    try {
      const els = screens[i] ? screens[i].querySelectorAll('iframe, video') : [];
      if (!els || !els.length) return;
      const z = deckZoomState(i) || { mode: 'fit', z: 1, x: 0, y: 0 };
      els.forEach(el => {
        try {
          if (el.tagName === 'VIDEO') {
            el.style.objectFit = z.mode === 'fill' ? 'cover' : (z.mode === 'stretch' ? 'fill' : 'contain');
          }
          // Rotate (90 degree steps) and flip compose with zoom / pan. A quarter
          // turn swaps the element's sides, so it is scaled to still fit.
          const rot = (((z.rot | 0) % 360) + 360) % 360, fh = !!z.fh, fv = !!z.fv;
          const custom = z.mode === 'custom' && (z.z !== 1 || z.x || z.y);
          if (custom || rot || fh || fv || (z.mode === 'fill' && el.tagName === 'IFRAME')) {
            const sc = custom ? z.z : ((z.mode === 'fill' && el.tagName === 'IFRAME') ? 1.02 : 1);
            let fit = 1;
            if (rot === 90 || rot === 270) {
              const W = el.clientWidth, H = el.clientHeight;
              if (W && H) fit = Math.min(W / H, H / W);
            }
            el.style.transformOrigin = 'center center';
            el.style.transform = 'translate(' + (custom ? z.x : 0) + '%, ' + (custom ? z.y : 0) + '%) rotate(' + rot + 'deg) scale(' + (sc * fit * (fh ? -1 : 1)) + ', ' + (sc * fit * (fv ? -1 : 1)) + ')';
          } else {
            el.style.transform = '';
            el.style.transformOrigin = '';
          }
        } catch (e) {}
      });
    } catch (e) {}
  }
  function deckZoomStep(i, dz) {
    try {
      const z = deckZoomState(i);
      if (!z) return;
      z.mode = 'custom';
      z.z = Math.max(1, Math.min(4, Math.round((z.z + dz) * 20) / 20));
      if (z.z === 1) { z.x = 0; z.y = 0; }
      deckApplyZoom(i);
    } catch (e) {}
  }
  function deckZoomPan(i, dx, dy) {
    try {
      const z = deckZoomState(i);
      if (!z) return;
      if (z.mode !== 'custom') { z.mode = 'custom'; if (z.z <= 1) z.z = 1.5; }
      z.x = Math.max(-60, Math.min(60, z.x + dx));
      z.y = Math.max(-60, Math.min(60, z.y + dy));
      deckApplyZoom(i);
    } catch (e) {}
  }
  function deckZoomReset(i) {
    try {
      const s = slots[i];
      if (s) s.zoom = { mode: 'fit', z: 1, x: 0, y: 0 };
      deckApplyZoom(i);
    } catch (e) {}
  }
  function deckSeekSlot(i, sec) {
    try {
      sec = Math.max(0, +sec || 0);
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
      if (v && isFinite(v.duration)) { try { v.currentTime = Math.min(sec, (v.duration || sec + 1) - 0.5); } catch (e) {} deckVodChatNudge(i); return true; }
      try {
        const c = screens[i] && screens[i].querySelector('.twapi-wrap');
        if (c && c._twPlayer && c._twReady) { try { c._twPlayer.seek(sec); } catch (e) {} deckVodChatNudge(i); return true; }
      } catch (e) {}
      const f = screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]');
      if (f && f.contentWindow) {
        try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [sec, true] }), '*'); } catch (e) {}
        return true;
      }
      // YouTube page player (videos that refuse the embed play in a webview).
      const wv = screens[i] && screens[i].querySelector('webview');
      if (wv && wv.executeJavaScript) {
        try { wv.executeJavaScript('(()=>{const v=document.querySelector("video");if(!v)return false;v.currentTime=' + sec + ';v.play&&v.play();return true;})()').catch(() => {}); } catch (e) {}
        return true;
      }
    } catch (e) {}
    return false;
  }
  // Full chat transcript download (VOD replay): timestamped plain text.
  async function deckDownloadTranscript(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      const st = vodChatState[i];
      if (!s || !st || !st.msgs.length) { errorLine.textContent = 'No replay messages to export yet.'; return; }
      const lines = st.msgs.map(m => {
        const t = fmtTime(m.t || 0);
        const u = m.user || '?';
        const badges = ((m.badges || []).map(b => b.name || b.set).filter(Boolean).join(','));
        return '[' + t + '] ' + u + (badges ? ' [' + badges + ']' : '') + ': ' + (m.text || '');
      });
      const header = '# Deck chat transcript — ' + (s.label || s.url) + '\n# exported ' + new Date().toISOString() + ' · ' + lines.length + ' messages\n\n';
      const b64 = btoa(unescape(encodeURIComponent(header + lines.join('\n'))));
      const slug = deck26Slug(s.label || ('slot' + (i + 1)));
      const res = await window.deck.saveRecording({ data: b64, name: 'chat-' + slug, ext: '.txt' });
      if (res && res.ok) {
        errorLine.textContent = 'Transcript saved (' + lines.length + ' msgs): ' + res.file;
        try { window.deck.revealRecording(res.file); } catch (e) {}
      } else {
        errorLine.textContent = 'Transcript save failed: ' + ((res && res.error) || 'unknown');
      }
    } catch (e) {
      errorLine.textContent = 'Transcript failed: ' + String((e && e.message) || e).slice(0, 100);
    }
  }
  function deckOpenRecap(i) {    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      if (!s || !vodReplayable(s)) { errorLine.textContent = 'Recap needs a VOD slot with chat replay.'; return; }
      const st = vodChatState[i];
      if (!st || st.msgs.length < 10) { errorLine.textContent = 'Recap needs replay data — let the chat load first.'; return; }
      document.querySelectorAll('#recapModal').forEach(m => m.remove());
      const buckets = deckSpikeBuckets(i, 60, null);
      const ranked = buckets.map((b, idx) => ({ b, idx }))
        .filter(x => x.b.n > 0)
        .sort((a, b2) => b2.b.n - a.b.n)
        .slice(0, 10);
      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open';
      bd.id = 'recapModal';
      bd.innerHTML = '<div class="modal"><h2>Recap — slot ' + (i + 1) + ' chat spikes</h2>' +
        '<p class="hint">Top hype moments from ' + st.msgs.length + ' replay messages. Click to jump.</p>' +
        '<div id="recapList">' + ranked.map(x =>
          '<div class="recap-row" data-t="' + Math.round(x.b.t) + '"><span class="recap-time">' + escHtml(fmtTime(x.b.t)) + '</span>' +
          '<span class="recap-count">' + x.b.n + ' msgs</span>' +
          '<span class="recap-sample">' + escHtml(x.b.sample || '') + '</span></div>'
        ).join('') + '</div>' +
        '<div class="actions"><button type="button" id="recapTranscript">Transcript ↓</button><button type="button" class="primary" id="recapClose">Close</button></div></div>';
      document.body.appendChild(bd);
      const close = () => { try { bd.remove(); } catch (e) {} };
      bd.querySelector('#recapClose').addEventListener('click', close);
      bd.querySelector('#recapTranscript').addEventListener('click', () => { try { deckDownloadTranscript(i); } catch (e) {} });
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
      bd.querySelectorAll('.recap-row').forEach(row => row.addEventListener('click', () => {
        const t = parseFloat(row.getAttribute('data-t')) || 0;
        deckSeekSlot(i, t);
        close();
      }));
      const onKey = (e) => {
        if (e && e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey, true); }
      };
      document.addEventListener('keydown', onKey, true);
    } catch (e) {}
  }
  function buildVodChatPanel(i) {
    const box = document.createElement('div');
    box.className = 'vod-chat';
    box.setAttribute('data-slot', String(i));
    box.innerHTML = '<div class="vod-chat-status">Chat replay · loading…</div><div class="vod-chat-list"></div>';
    deckEnsureVodChatTicker();
    setTimeout(() => deckVodChatRefresh(i, true), 80);
    return box;
  }
  let vodChatTimer = null;
  function deckEnsureVodChatTicker() {
    if (vodChatTimer) return;
    vodChatTimer = setInterval(() => {
      try {
        // Drive by SLOT, not by panel element: merged view has no per-slot
        // panels, but its rows still need fresh data.
        for (let k = 0; k < MAX_SLOTS; k++) {
          if (slots[k] && vodReplayable(slots[k]) && k < layoutCount) deckVodChatRefresh(k, false);
        }
        try { if (typeof deckTwitchApiTick === 'function') deckTwitchApiTick(); } catch (e) {}
        try { deckChatTabAutoPauseTick(); } catch (e) {}
      } catch (e) {}
    }, 4000);
  }
  // Background behavior: pause when hidden, resume on return. Only touches
  // slots it paused itself (never fights deliberate pauses).
  function deckBgMode() {
    // Default: keep playing when minimized (Settings → When window hidden).
    try { return localStorage.getItem('deck_bg_mode') || 'always'; } catch (e) { return 'always'; }
  }
  function deckBgPlaying(i) {
    try {
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio'));
      if (v) return !v.paused && !v.ended;
      const s = slots[i];
      if (s && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) return !s.userPaused && !pausedGlobal;
      return false;
    } catch (e) { return false; }
  }
  function deckBgPauseSlot(i) {
    try {
      const s = slots[i];
      if (!s || s._bgPaused || s.userPaused || s.bwPaused) return false;
      let acted = false;
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio'));
      if (v && !v.paused) { try { v.pause(); acted = true; } catch (e) {} }
      const f = screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]');
      if (f && f.contentWindow) {
        try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*'); acted = true; } catch (e) {}
      }
      if (!acted && !s.muted) {
        // Live embeds expose no pause API — silence is the guarantee.
        s.muted = true;
        try { applyAudioStates(); } catch (e) {}
        acted = true;
      }
      if (acted) s._bgPaused = true;
      return acted;
    } catch (e) { return false; }
  }
  function deckBgResumeSlot(i) {
    try {
      const s = slots[i];
      if (!s || !s._bgPaused) return false;
      s._bgPaused = false;
      if (s.userPaused || s.bwPaused || pausedGlobal) return true;
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio'));
      if (v && v.paused) { try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
      const f = screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]');
      if (f && f.contentWindow) {
        try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*'); } catch (e) {}
      }
      if (s.muted) { s.muted = false; try { applyAudioStates(); } catch (e) {} }
      return true;
    } catch (e) { return false; }
  }
  // A Deck-owned child window (chat wall, video wall, PiP, Spotify login)
  // steals OS focus and can flip visibility without the main window ever
  // being backgrounded. While one is open we must NOT treat the main window
  // as hidden, otherwise the foreground video pauses for no reason.
  let deckChildWindowOpen = false;
  let deckWinHidden = false;
  function deckBgApply(hidden) {
    try {
      if (hidden && deckChildWindowOpen) return;
      const mode = deckBgMode();
      if (mode === 'always') return;
      if (hidden) {
        for (let i = 0; i < layoutCount; i++) {
          if (!slots[i]) continue;
          if (mode === 'pause-bg' && i === activeSlot) continue;
          if (deckBgPlaying(i)) deckBgPauseSlot(i);
        }
      } else {
        for (let i = 0; i < layoutCount; i++) deckBgResumeSlot(i);
        try { updateSlotChrome(); } catch (e) {}
      }
    } catch (e) {}
  }
  try {
    // Occlusion (any app opening on top of Deck) also flips document.hidden,
    // so it is NOT a pause signal. The main process is the source of truth:
    // only a real minimize/hide counts as backgrounded.
    document.addEventListener('visibilitychange', () => {
      try { if (deckWinHidden) deckBgApply(true); } catch (e) {}
    });
    if (window.deck && window.deck.onBgState) {
      window.deck.onBgState((d) => {
        try {
          if (!d) return;
          deckWinHidden = !!d.hidden;
          deckBgApply(!!d.hidden);
        } catch (e) {}
      });
    }
    // Focus loss alone is not "backgrounded" — a Deck child window taking
    // focus is the common case, so only react when the window is truly hidden.
    window.addEventListener('blur', () => {
      try { if (!deckChildWindowOpen && deckBgMode() === 'pause-bg') deckBgApply(true); } catch (e) {}
    });
    window.addEventListener('focus', () => { try { deckBgApply(false); } catch (e) {} });
    if (window.deck && window.deck.onChildWindow) {
      window.deck.onChildWindow((d) => {
        try {
          deckChildWindowOpen = !!(d && d.open);
          if (deckChildWindowOpen) deckBgApply(false);
        } catch (e) {}
      });
    }
  } catch (e) {}
  // Chat-tab auto-pause (opt-in): native slots whose chat tab isn't selected
  // pause; selecting the tab resumes them. Live embeds untouched.
  function deckChatTabAutoPauseTick() {
    try {
      if (localStorage.getItem('deck_chat_autopause') !== '1') return;
      for (let k = 0; k < layoutCount; k++) {
        const s = slots[k];
        if (!s) continue;
        const v = screens[k] && (screens[k].querySelector('.nv-main') || screens[k].querySelector('video, audio'));
        if (!v) continue;
        if (k !== activeChatTab && !v.paused && !s.userPaused && !s.bwPaused && !s._chatPaused) {
          try { v.pause(); s._chatPaused = true; } catch (e) {}
        } else if (k === activeChatTab && s._chatPaused) {
          s._chatPaused = false;
          if (!s.userPaused && !s.bwPaused && !pausedGlobal) {
            try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
          }
        } else if (k !== activeChatTab && v.paused && !s._chatPaused && s.userPaused) {
          s._chatPaused = false;
        }
      }
    } catch (e) {}
  }
  // ——— Continue-watching rail (resume positions) ———
  let continueTimer = null;
  // Resolve a friendly title for a resume entry (stored labels can be bare
  // YouTube ids when the position was saved before the title backfill ran).
  function continueLabelFor(url, storedLabel) {
    const lbl = String(storedLabel || '');
    let p = null;
    try { p = parseUrl(url); } catch (e) {}
    const bareId = /^YouTube\s*·\s*[A-Za-z0-9_-]{6,}$/.test(lbl) ||
      /^youtu\.be\/[A-Za-z0-9_-]{6,}/.test(lbl);
    if (p && p.kind === 'youtube' && p.id) {
      if (titleCache[p.id]) return condenseTitle(titleCache[p.id]);
      if (bareId || !lbl) {
        // Kick off a one-time title fetch; persist it and re-render.
        fetchYtTitle(p.id).then((t) => {
          if (!t) return;
          try {
            const map = loadResumeMap();
            const k = resumeKeyFor(url);
            const hit = map[k] ? k : (map[url] ? url : null);
            if (hit) { map[hit].label = t; saveResumeMap(map); }
          } catch (e) {}
          try { renderContinue(); } catch (e) {}
        }).catch(() => {});
        try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(url, lbl); } catch (e) {}
        return condenseTitle(lbl || p.id);
      }
    }
    try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(url, lbl || url); } catch (e) {}
    return condenseTitle(lbl || url);
  }
  function renderContinue() {
    try {
      const reel = document.getElementById('continueReel');
      const list = document.getElementById('continueList');
      if (!reel || !list) return;
      const m = loadResumeMap();
      const items = Object.keys(m).map(url => ({ url, r: m[url] }))
        .filter(x => x.r && typeof x.r.t === 'number' && x.r.t >= 3)
        // Finished (end reached, or past the 'fully watched' threshold) leaves the rail.
        .filter(x => !(x.r.dur && (x.r.t >= x.r.dur - 8 || x.r.t / x.r.dur * 100 >= deckWatchedPct(x.url))))
        .sort((a, b) => (b.r.ts || 0) - (a.r.ts || 0))
        .slice(0, 12);
      list.innerHTML = '';
      // Local files live in their own row under the online rail.
      const localWrap = document.getElementById('continueLocalWrap');
      const localList = document.getElementById('continueLocalList');
      if (localList) localList.innerHTML = '';
      reel.style.display = items.length ? 'block' : 'none';
      let rendered = 0, localShown = 0;
      const isLocalUrl = (u) => {
        try {
          if (/^(file|blob):/i.test(u || '')) return true;
          const lp = parseUrl(u);
          return !!lp && (((lp.kind || '').indexOf('local') === 0) || lp.kind === 'direct');
        } catch (e) { return false; }
      };
      // Online videos first, then local files as their own group: the two
      // never interleave (each keeps its own most-recent-first order).
      const playUrlOf = ({ url, r }) => r.u || (/^yt:[A-Za-z0-9_-]{6,}$/.test(url) ? 'https://www.youtube.com/watch?v=' + url.slice(3) : url);
      const online = [], local = [];
      items.forEach((it) => {
        const pu = playUrlOf(it);
        if (pu && /^https?:/i.test(pu) && !isLocalUrl(pu)) online.push(it);
        // Only files Deck knows the real path of can be reopened.
        else if (pu && typeof deckLocalReal === 'function' && deckLocalReal(pu)) local.push(it);
      });
      online.concat(local).forEach(({ url, r }) => {
        // One corrupt entry must never blank the whole rail.
        try {
        // Entries are keyed per video ('yt:<id>') but must still load a URL.
        const playUrl = playUrlOf({ url, r });
        const isLocal = local.some(x => x.url === url);
        const card = document.createElement('div');
        card.className = 'continue-card' + (isLocal ? ' cc-local' : '');
        // Later decorators (✓ done, screenshot thumbs) find their entry by key.
        card.dataset.ckey = url;
        // Duration can also come from enriched metadata (YouTube Data API)
        // when the player never reported one.
        let dur = r.dur;
        if (!dur) {
          try { const mm = metaFor(playUrl); if (mm && typeof mm.durSec === 'number' && mm.durSec > 0) dur = mm.durSec; } catch (e) {}
        }
        const pct = dur ? Math.max(0, Math.min(100, (r.t / dur) * 100)) : null;
        let ytThumb = '';
        try {
          let vid = null;
          if (/^yt:[A-Za-z0-9_-]{6,}$/.test(url)) vid = url.slice(3);
          else { const m = String(playUrl || '').match(/[?&]v=([A-Za-z0-9_-]{11})/); if (m) vid = m[1]; }
          if (vid) ytThumb = '<img class="cc-thumb" loading="lazy" alt="" src="https://i.ytimg.com/vi/' + vid + '/mqdefault.jpg" onerror="this.remove()">';
          else if (isLocal) ytThumb = deckLocalThumbHtml(playUrl, 'cc-thumb');
        } catch (e) {}
        card.innerHTML = ytThumb + '<button type="button" class="cc-x" title="Remove">×</button>' +
          (isLocal ? '<button type="button" class="cc-reveal" title="Show in folder">' + deckLocalFolderSvg() + '</button>' : '') +
          '<div class="cc-head">' + (isLocal ? '' : deckAvatarTag(playUrl, 18)) + '<div class="cc-label"></div></div><div class="cc-sub"></div>' +
          (pct != null ? '<div class="cc-bar"><div class="cc-fill" style="width:' + pct.toFixed(1) + '%"></div></div>' : '');
        const shown = continueLabelFor(playUrl, r.label);
        card.querySelector('.cc-label').textContent = shown;
        // Fresh entries (<10s) read as "just started", not "from 0:00".
        const subTxt = (r.t < 10)
          ? '○ just started'
          : ('▶ from ' + fmtTime(r.t) + (pct != null ? ' · ' + Math.round(pct) + '%' : '')) + (r.ts ? ' · ' + deckAgo(r.ts) : '');
        try {
          card.querySelector('.cc-sub').innerHTML = deckContentTag(playUrl) + '<span></span>';
          card.querySelector('.cc-sub > span:last-child').textContent = subTxt;
        } catch (e) {
          card.querySelector('.cc-sub').textContent = subTxt;
        }
        card.title = shown + '\n' + deckShortUrl(playUrl) + '\n' + (r.t < 10 ? 'Just started — click to play from the beginning.' : ('Click to resume from ' + fmtTime(r.t))) +
          (r.ts ? '\nLast watched ' + new Date(r.ts).toLocaleString() : '');
        // Hover: media card (title, channel, upload date, watched / left);
        // drag: onto a slot or into the media queue.
        card.dataset.tipUrl = playUrl;
        card.dataset.dragUrl = playUrl;
        card.dataset.tipHint = r.t < 10 ? 'Click to play · drag to a slot or the queue' : 'Click to resume from ' + fmtTime(r.t) + ' · drag to a slot or the queue';
        card.addEventListener('click', (e) => {
          if (e.target.closest('.cc-x, .cc-reveal, .cc-done')) return;
          input.value = playUrl;
          loadUrl(playUrl, activeSlot);
        });
        card.querySelector('.cc-x').addEventListener('click', (e) => {
          e.stopPropagation();
          clearResume(url);
          clearResume(playUrl);
          scheduleContinue();
        });
        if (isLocal) card.querySelector('.cc-reveal').addEventListener('click', (e) => { e.stopPropagation(); deckLocalReveal(playUrl); });
        if (isLocal && localList) { localList.appendChild(card); localShown++; }
        else list.appendChild(card);
        rendered++;
        } catch (err) {
          try { if (window.deck && window.deck.sendLog) window.deck.sendLog({ lvl: 'warn', msg: 'continue card skipped: ' + String((err && err.message) || err).slice(0, 120) }); } catch (e) {}
        }
      });
      if (localWrap) localWrap.style.display = localShown ? '' : 'none';
      if (!rendered) { reel.style.display = 'none'; }
    } catch (e) {}
  }
  function scheduleContinue() {
    clearTimeout(continueTimer);
    continueTimer = setTimeout(renderContinue, 400);
  }
  try {
    const cc = document.getElementById('continueClear');
    if (cc) cc.addEventListener('click', () => { deckConfirm('Clear Continue watching?', 'Every saved resume position is forgotten, so videos start from the beginning.', 'Clear').then((ok) => { if (ok) { clearAllResume(); renderContinue(); } }); });
  } catch (e) {}
  const __saveResumeMap = saveResumeMap;
  saveResumeMap = function(m) { __saveResumeMap(m); scheduleContinue(); };
  setInterval(renderContinue, 30000);
  setTimeout(renderContinue, 1200);
