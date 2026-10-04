  // Pin / Mini
  if (window.deck && window.deck.toggleAlwaysOnTop) {
    const syncPin = (v) => { try { pinToggle.classList.toggle('active', !!v); } catch (e) {} };
    if (window.deck.getAlwaysOnTop) {
      window.deck.getAlwaysOnTop().then(syncPin).catch(() => {});
    }
    pinToggle.addEventListener('click', async () => {
      try {
        const v = await window.deck.toggleAlwaysOnTop();
        syncPin(v);
        errorLine.textContent = 'Always on top ' + (v ? 'ON' : 'OFF');
      } catch (e) {
        errorLine.textContent = 'Pin failed: ' + String((e && e.message) || e);
      }
    });
  } else pinToggle.style.display = 'none';
  if (window.deck && window.deck.toggleMiniPlayer) {
    async function doMini() { try { miniToggle.classList.toggle('active', await window.deck.toggleMiniPlayer()); } catch(e){} }
    miniToggle.addEventListener('click', doMini);
    if (window.deck.onToggleMiniFromTray) window.deck.onToggleMiniFromTray(doMini);
  } else miniToggle.style.display = 'none';

  pasteBtn.addEventListener('click', async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t && t.trim()) { input.value = t.trim(); input.focus(); errorLine.textContent = 'Pasted — press Play (or Enter) to load it.'; }
      else errorLine.textContent = 'Clipboard is empty — copy a stream link first.';
    }
    catch(e) { errorLine.textContent = "Couldn't read clipboard."; }
  });
  stopBtn.addEventListener('click', () => {
    for (let i = 0; i < MAX_SLOTS; i++) if (slots[i]) closeSlot(i);
    try { localStorage.removeItem('deck_last_url'); } catch(e){}
  });

  function kindColor(kind) {
    if (!kind) return 'var(--text-dim)';
    if (kind.startsWith('twitch')) return 'var(--twitch)';
    if (kind.startsWith('kick')) return 'var(--kick)';
    if (kind.startsWith('spotify')) return '#1DB954';
    if (kind.startsWith('rumble')) return 'var(--rumble)';
    if (kind.startsWith('trovo')) return 'var(--trovo)';
    if (kind.startsWith('facebook')) return 'var(--facebook)';
    if (kind.startsWith('local')) return '#8b93a1';
    return 'var(--youtube)';
  }

  function parseUrl(raw) {
    let url;
    try { url = new URL(raw.trim()); } catch(e) { return null; }
    const host = url.hostname.replace(/^www\./,'').replace(/^m\./,'').replace(/^web\./,'');

    if (host === 'youtu.be') {
      const id = url.pathname.slice(1).split('/')[0];
      if (id) return { kind: 'youtube', id, label: 'youtu.be/' + id };
    }
    if (host === 'youtube.com' || host === 'music.youtube.com') {
      if (url.pathname === '/watch' && url.searchParams.get('v')) {
        const id = url.searchParams.get('v');
        return { kind: 'youtube', id, label: 'YouTube · ' + id };
      }
      const m = url.pathname.match(/^\/(embed|live|shorts)\/([A-Za-z0-9_-]{6,})/);
      if (m) return { kind: 'youtube', id: m[2], label: 'YouTube · ' + m[2] };
      // Channel URLs → resolve to latest upload (or uploads playlist)
      const ch = url.pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]+)/);
      if (ch) return { kind: 'youtube-channel', channelId: ch[1], label: 'YouTube · ' + ch[1].slice(0, 12) };
      const at = url.pathname.match(/^\/@([A-Za-z0-9._-]+)/);
      if (at) return { kind: 'youtube-channel', handle: at[1], label: 'YouTube · @' + at[1] };
      const cu = url.pathname.match(/^\/(c|user)\/([A-Za-z0-9._-]+)/);
      if (cu) return { kind: 'youtube-channel', legacy: cu[2], label: 'YouTube · ' + cu[2] };
    }
    if (host === 'youtube-nocookie.com') {
      const m = url.pathname.match(/^\/embed\/([A-Za-z0-9_-]{6,})/);
      if (m) return { kind: 'youtube', id: m[1], label: 'YouTube · ' + m[1] };
    }
    if (host === 'clips.twitch.tv') {
      const slug = url.pathname.slice(1).split('/')[0];
      if (slug) return { kind: 'twitch-clip', clip: slug, label: 'Twitch clip · ' + slug };
    }
    if (host === 'twitch.tv') {
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] === 'videos' && parts[1]) return { kind: 'twitch-vod', video: parts[1], label: 'Twitch VOD · ' + parts[1] };
      if (parts.length >= 3 && parts[1] === 'clip') return { kind: 'twitch-clip', clip: parts[2], label: 'Twitch clip · ' + parts[2] };
      if (parts.length === 1 && parts[0]) return { kind: 'twitch', channel: parts[0], label: 'twitch.tv/' + parts[0] };
    }
    if (host === 'kick.com') {
      const parts = url.pathname.split('/').filter(Boolean);
      // Kick clips (kick.com/<channel>/clips/<id>) have no public embed —
      // normalize to the channel so they play + dedupe with it.
      if ((parts[1] === 'clips' || parts[1] === 'clip') && parts[0] && parts[0] !== 'clip' && parts[0] !== 'clips') {
        return { kind: 'kick', channel: parts[0], label: 'kick.com/' + parts[0] };
      }
      if (parts[0] === 'video' && parts[1]) return { kind: 'kick-vod', video: parts[1], label: 'Kick VOD · ' + parts[1].slice(0, 8) };
      if (parts[0] && parts[1] === 'videos' && parts[2]) return { kind: 'kick-vod', video: parts[2], channel: parts[0], label: 'Kick VOD · ' + parts[0] };
      if (parts[0]) return { kind: 'kick', channel: parts[0], label: 'kick.com/' + parts[0] };
    }
    // Rumble
    if (host === 'rumble.com') {
      const emb = url.pathname.match(/^\/embed\/([A-Za-z0-9]+)\/?/);
      if (emb) return { kind: 'rumble', id: emb[1], label: 'Rumble · ' + emb[1] };
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] && parts[0].startsWith('v')) return { kind: 'rumble', id: parts[0], label: 'Rumble · ' + parts[0] };
      if (parts[0]) return { kind: 'rumble-channel', channel: parts[0], label: 'rumble.com/' + parts[0] };
    }
    // Trovo
    if (host === 'trovo.live' || host === 'player.trovo.live') {
      const parts = url.pathname.split('/').filter(Boolean);
      const ch = url.searchParams.get('streamer') || parts[0];
      if (ch && ch !== 'embed' && ch !== 'player') return { kind: 'trovo', channel: ch, label: 'trovo.live/' + ch };
    }
    // Facebook Gaming / facebook video
    if (host === 'facebook.com' || host === 'fb.watch' || host === 'gaming.facebook.com') {
      const href = url.href;
      return { kind: 'facebook', href, label: 'Facebook · video' };
    }
    return null;
  }

  function buildIframe(parsed, muted) {
    const iframe = document.createElement('iframe');
    iframe.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write';
    iframe.allowFullscreen = true;
    const parent = location.hostname || 'localhost';
    const muteQ = muted ? '1' : '0';
    if (parsed.kind === 'youtube') {
      iframe.src = 'https://www.youtube.com/embed/' + encodeURIComponent(parsed.id) +
        '?autoplay=1&rel=0&enablejsapi=1&origin=' + encodeURIComponent(location.origin || 'http://127.0.0.1') + '&mute=' + muteQ +
        (parsed._resumeStart ? '&start=' + parsed._resumeStart : '') +
        (parsed._vq ? '&vq=' + parsed._vq : '') +
        (parsed._cc ? '&cc_load_policy=1' : '');
    } else if (parsed.kind === 'youtube-channel') {
      // Only embed resolved long-form/live video id — never uploads playlist (often starts with Shorts)
      if (parsed.id) {
        iframe.src = 'https://www.youtube.com/embed/' + encodeURIComponent(parsed.id) +
          '?autoplay=1&rel=0&enablejsapi=1&origin=' + encodeURIComponent(location.origin || 'http://127.0.0.1') + '&mute=' + muteQ +
          (parsed._resumeStart ? '&start=' + parsed._resumeStart : '') +
          (parsed._vq ? '&vq=' + parsed._vq : '') +
          (parsed._cc ? '&cc_load_policy=1' : '');
      } else {
        iframe.src = 'about:blank';
      }
    } else if (parsed.kind === 'twitch') {
      iframe.src = 'https://player.twitch.tv/?channel=' + encodeURIComponent(parsed.channel) +
        '&parent=' + encodeURIComponent(parent) + '&parent=127.0.0.1&autoplay=true&muted=' + (muted ? 'true' : 'false') +
        (parsed._tq ? '&quality=' + parsed._tq : '');
    } else if (parsed.kind === 'twitch-vod') {
      // Native HLS when resolved (seek/speed/chat-replay work); otherwise a
      // Twitch Embed-API player (chat sync works, no Client-ID needed);
      // raw iframe only if the API library itself fails to load.
      const thit = parsed.video && twitchHlsCache[parsed.video];
      if (thit && thit.hls) {
        const twrap = deckBuildNativePlayer({ hlsUrl: thit.hls, muted, urlKey: null, label: parsed.label });
        const tmain = twrap.querySelector('.nv-main');
        setTimeout(() => deckResolveAndPlayTwitch(tmain, parsed), 30);
        return twrap;
      }
      const tcont = document.createElement('div');
      tcont.className = 'twapi-wrap';
      tcont.setAttribute('data-twvid', parsed.video || '');
      tcont.setAttribute('data-twmuted', muted ? '1' : '0');
      setTimeout(() => { try { deckTwitchApiInit(tcont); } catch (e) {} }, 30);
      return tcont;
    } else if (parsed.kind === 'twitch-clip') {
      iframe.src = 'https://clips.twitch.tv/embed?clip=' + encodeURIComponent(parsed.clip) +
        '&parent=' + encodeURIComponent(parent) + '&parent=127.0.0.1&autoplay=true&muted=' + (muted ? 'true' : 'false');
    } else if (parsed.kind === 'kick-vod') {
      // Kick publishes no iframe embed for VODs ("misconfigured") — a native
      // player is built here; the HLS URL resolves (and labels + resume land)
      // via deckResolveAndPlayKick, from cache when pre-warmed by loadUrl.
      const hit0 = parsed.video && kickHlsCache[parsed.video];
      const wrap0 = deckBuildNativePlayer({
        hlsUrl: (hit0 && hit0.hls) || null,
        muted, urlKey: null, label: parsed.label
      });
      const main0 = wrap0.querySelector('.nv-main');
      setTimeout(() => deckResolveAndPlayKick(main0, parsed), 30);
      return wrap0;
    } else if (parsed.kind === 'kick') {
      iframe.src = 'https://player.kick.com/' + encodeURIComponent(parsed.channel) + '?autoplay=true&muted=' + (muted ? 'true' : 'false');
    } else if (parsed.kind === 'rumble') {
      const id = parsed.id.replace(/^v/, '');
      iframe.src = 'https://rumble.com/embed/' + encodeURIComponent(parsed.id) + '/?pub=4';
    } else if (parsed.kind === 'rumble-channel') {
      iframe.src = 'https://rumble.com/embed/v1/' + encodeURIComponent(parsed.channel);
    } else if (parsed.kind === 'trovo') {
      iframe.src = 'https://player.trovo.live/embed/player?streamer=' + encodeURIComponent(parsed.channel) +
        '&autoplay=1&muted=' + muteQ;
    } else if (parsed.kind === 'facebook') {
      iframe.src = 'https://www.facebook.com/plugins/video.php?href=' + encodeURIComponent(parsed.href) +
        '&show_text=false&autoplay=true';
    }
    return iframe;
  }

  function buildChatSrc(parsed) {
    const parent = location.hostname || 'localhost';
    if (parsed.kind === 'twitch') {
      return 'https://www.twitch.tv/embed/' + encodeURIComponent(parsed.channel) + '/chat?parent=' + encodeURIComponent(parent) + '&parent=127.0.0.1&darkpopout';
    }
    if (parsed.kind === 'youtube' || parsed.kind === 'youtube-channel') {
      if (!parsed.id) return null;
      return 'https://www.youtube.com/live_chat?v=' + encodeURIComponent(parsed.id) + '&embed_domain=' + encodeURIComponent(parent);
    }
    if (parsed.kind === 'kick') {
      return 'https://kick.com/popout/' + encodeURIComponent(parsed.channel) + '/chat';
    }
    return null;
  }
  function buildChatIframe(parsed) {
    const src = buildChatSrc(parsed);
    if (!src) return null;
    const iframe = document.createElement('iframe');
    iframe.src = src;
    return iframe;
  }
  function chatable(slot) {
    if (!slot || !slot.parsed) return false;
    const k = slot.parsed.kind;
    if (k === 'youtube-channel' && !slot.parsed.id) return false;
    return k === 'twitch' || k === 'youtube' || k === 'youtube-channel' || k === 'kick' ||
      k === 'twitch-vod' || k === 'kick-vod';
  }
  function vodReplayable(slot) {
    if (!slot || !slot.parsed) return false;
    const k = slot.parsed.kind;
    if (k === 'twitch-vod' || k === 'kick-vod') return true;
    // destiny.gg mirror for destiny's rooms — but only when NOT live. A live
    // channel must show the live chat (platform popout); the replay snapshot
    // goes stale within seconds and that was the "frozen chat" report.
    if ((k === 'kick' || k === 'twitch') && slot.parsed.channel &&
        String(slot.parsed.channel).toLowerCase() === 'destiny') {
      return liveStatus[slot.url] !== 'on';
    }
    // YouTube: live videos use the live-chat embed; uploaded/live-archived
    // videos go through the replay API (says so plainly when unavailable).
    if ((k === 'youtube' || k === 'youtube-channel') && slot.parsed.id) {
      // Live videos use the live-chat embed (the replay API answers HTTP 400).
      return !deckYtSlotLive(slot);
    }
    return false;
  }
  // A YouTube slot is live when the badge poll says so, or when a channel link
  // resolved to its current live stream (known before the next badge poll).
  function deckYtSlotLive(slot) {
    try {
      if (!slot || !slot.parsed) return false;
      if (liveStatus[slot.url] === 'on' || slot.parsed._isLive) return true;
      const id = slot.parsed.id;
      if (!id) return false;
      if (ytLiveVideo[slot.url] === id) return true;
      if (slot.parsed.channelId && ytLiveVideo['https://www.youtube.com/channel/' + slot.parsed.channelId] === id) return true;
      if (slot.parsed.handle && ytLiveVideo['https://www.youtube.com/@' + slot.parsed.handle] === id) return true;
    } catch (e) {}
    return false;
  }

  function refreshChats() {
    const chatableSlots = [];
    for (let i = 0; i < layoutCount; i++) if (chatable(slots[i])) chatableSlots.push(i);
    chatTabs.innerHTML = '';
    if (!chatableSlots.length) {
      chatBody.innerHTML = '<div class="chat-placeholder">Load a live Twitch, YouTube or Kick channel for chat — or a Twitch / Kick VOD for its chat replay.</div>';
      try { deckRefreshSendBar(); } catch (e) {}
      return;
    }
    const readonlyBanner = appSettings.chatReadOnly
      ? '<div class="chat-readonly-banner">Read-only mode — open chat on the platform to send messages</div>' : '';

    if (chatStackAll === 'merged') {
      chatableSlots.forEach(i => {
        const tab = document.createElement('button');
        tab.type = 'button'; tab.className = 'chat-tab active';
        tab.title = 'Slot ' + (i+1) + ' chat · ' + (slots[i].label || slots[i].url || ''); tab.innerHTML = deckAvatarTag(slots[i].url, 13) + '<span class="dot" style="background:'+kindColor(slots[i].kind)+'"></span>S'+(i+1);
        chatTabs.appendChild(tab);
      });
      chatBody.innerHTML = '';
      chatBody.appendChild(buildMergedChat(chatableSlots));
      if (readonlyBanner) chatBody.insertAdjacentHTML('beforeend', readonlyBanner);
      try { deckRefreshSendBar(); } catch (e) {}
      return;
    }
    if (chatStackAll === 'stack') {
      chatableSlots.forEach(i => {
        const tab = document.createElement('button');
        tab.type = 'button'; tab.className = 'chat-tab active';
        tab.title = 'Slot ' + (i+1) + ' chat · ' + (slots[i].label || slots[i].url || ''); tab.innerHTML = deckAvatarTag(slots[i].url, 13) + '<span class="dot" style="background:'+kindColor(slots[i].kind)+'"></span>S'+(i+1);
        chatTabs.appendChild(tab);
      });
      const stack = document.createElement('div'); stack.className = 'chat-stack';
      chatableSlots.forEach(i => {
        if (slots[i] && vodReplayable(slots[i])) { stack.appendChild(buildVodChatPanel(i)); return; }
        const f = buildChatIframe(slots[i].parsed); if (f) stack.appendChild(f);
      });
      chatBody.innerHTML = ''; chatBody.appendChild(stack);
      if (readonlyBanner) chatBody.insertAdjacentHTML('beforeend', readonlyBanner);
      try { deckRefreshSendBar(); } catch (e) {}
      return;
    }
    if (chatStackAll === 'grid') {
      chatableSlots.forEach(i => {
        const tab = document.createElement('button');
        tab.type = 'button'; tab.className = 'chat-tab active';
        tab.title = 'Slot ' + (i+1) + ' chat — ' + (slots[i].label || slots[i].url || ''); tab.innerHTML = deckAvatarTag(slots[i].url, 13) + '<span class="dot" style="background:'+kindColor(slots[i].kind)+'"></span>S'+(i+1);
        chatTabs.appendChild(tab);
      });
      const grid = document.createElement('div'); grid.className = 'chat-stack chat-grid';
      chatableSlots.forEach(i => {
        const col = document.createElement('div'); col.className = 'chat-col';
        const head = document.createElement('div'); head.className = 'chat-col-head';
        head.textContent = 'S' + (i + 1) + ' · ' + (function() {
          try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(slots[i].url, slots[i].label || slots[i].url).slice(0, 40); } catch (e) {}
          return String(slots[i].label || slots[i].url || '').slice(0, 40);
        })();
        col.appendChild(head);
        if (slots[i] && vodReplayable(slots[i])) { col.appendChild(buildVodChatPanel(i)); }
        else { const f = buildChatIframe(slots[i].parsed); if (f) col.appendChild(f); }
        grid.appendChild(col);
      });
      chatBody.innerHTML = ''; chatBody.appendChild(grid);
      if (readonlyBanner) chatBody.insertAdjacentHTML('beforeend', readonlyBanner);
      try { deckRefreshSendBar(); } catch (e) {}
      return;
    }
    if (!chatableSlots.includes(activeChatTab)) activeChatTab = chatableSlots[0];
    chatableSlots.forEach(i => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'chat-tab' + (i === activeChatTab ? ' active' : '');
      tab.setAttribute('data-slot', String(i));
      tab.title = 'Slot ' + (i+1) + ' chat · ' + (slots[i].label || slots[i].url || ''); tab.innerHTML = deckAvatarTag(slots[i].url, 13) + '<span class="dot" style="background:'+kindColor(slots[i].kind)+'"></span>S'+(i+1);
      tab.addEventListener('click', () => { activeChatTab = i; try { delete deckChatUnread[i]; } catch (e) {} refreshChats(); });
      chatTabs.appendChild(tab);
    });
    try { deckPaintChatUnread(); } catch (e) {}
    const activeParsed = slots[activeChatTab].parsed;
    chatBody.innerHTML = '';
    if (slots[activeChatTab] && vodReplayable(slots[activeChatTab])) {
      chatBody.appendChild(buildVodChatPanel(activeChatTab));
    } else {
      const iframe = buildChatIframe(activeParsed);
      if (iframe) chatBody.appendChild(iframe);
      else chatBody.innerHTML = '<div class="chat-placeholder">No chat for this type.</div>';
    }
    if (readonlyBanner) chatBody.insertAdjacentHTML('beforeend', readonlyBanner);
    try { deckRefreshSendBar(); } catch (e) {}
  }

  detachChatBtn.addEventListener('click', async () => {
    if (!window.deck || !window.deck.openChatWindow) {
      errorLine.textContent = 'Detach chat needs the Electron shell.';
      return;
    }
    const chatableSlots = [];
    for (let i = 0; i < layoutCount; i++) if (chatable(slots[i])) chatableSlots.push(i);
    if (!chatableSlots.length) { errorLine.textContent = 'No chat to detach.'; return; }
    const i = chatableSlots.includes(activeChatTab) ? activeChatTab : chatableSlots[0];
    const src = buildChatSrc(slots[i].parsed);
    const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Deck Chat</title></head><body style="margin:0;background:#0b0d11">' +
      (src ? '<iframe src="'+src.replace(/"/g,'&quot;')+'" style="border:0;width:100%;height:100vh"></iframe>' : '<p style="color:var(--text-dim);font-family:sans-serif;padding:20px">No chat URL</p>') +
      '</body></html>';
    await window.deck.openChatWindow({ html });
  });

  function setLive(on, label) {
    tallyLight.classList.toggle('live', on);
    statusReadout.classList.toggle('live', on);
    // The readout element is only in the layout while live (see CSS:
    // .status-readout.live), so the bar can never overlap the slot grid or
    // header controls while offline. Offline the pill is display:none.
    statusReadout.textContent = on ? label : '';
    try { statusReadout.removeAttribute('data-state'); } catch (e) {}
  }
  function updateStatus() {
    const live = slots.filter((s,i) => s && i < layoutCount);
    if (!live.length) { setLive(false); stopBtn.disabled = true; return; }
    stopBtn.disabled = false;
    const kinds = live.map(s => {
      if (s.kind.startsWith('twitch')) return 'TWITCH';
      if (s.kind.startsWith('kick')) return 'KICK';
      if (s.kind.startsWith('rumble')) return 'RUMBLE';
      if (s.kind.startsWith('trovo')) return 'TROVO';
      if (s.kind.startsWith('facebook')) return 'FB';
      if (s.kind.startsWith('spotify')) return 'SPOTIFY';
      return 'YT';
    });
    // ON AIR only when something is actually live — and the readout element is
    // only in the layout then (see CSS: .status-readout.live),
    // so the bar can never hover over the grid or header while offline.
    const anyLive = live.some(s => liveStatus[s.url] === 'on');
    if (anyLive) {
      setLive(true, 'ON AIR · ' + kinds.join('+') + (live.length > 1 ? ' · ' + live.length : ''));
    } else {
      setLive(false);
    }
  }
  // Loaded slots go stale (a stream ends while open): re-check them on the
  // same cadence as favorites; on an on→off flip, say so and fix the tally.
  setInterval(() => {
    (async () => {
      try {
        const loaded = [];
        for (let i = 0; i < layoutCount; i++) {
          const s = slots[i];
          if (!s || !s.url) continue;
          let p = null;
          try { p = parseUrl(s.url); } catch (e) {}
          if (!p) continue;
          if (p.kind === 'twitch' || p.kind === 'kick' || p.kind === 'youtube' || p.kind === 'youtube-channel') loaded.push(s.url);
        }
        if (!loaded.length) return;
        const before = {};
        loaded.forEach(u => { before[u] = liveStatus[u]; });
        await Promise.all(loaded.map(u => { try { return checkLive({ url: u }); } catch (e) { return null; } }));
        let flipped = null;
        loaded.forEach(u => {
          if (before[u] === 'on' && liveStatus[u] && liveStatus[u] !== 'on' && !flipped) flipped = u;
        });
        try { updateStatus(); } catch (e) {}
        if (flipped) {
          try {
            const fav = favorites.find(f => f.url === flipped);
            errorLine.textContent = 'Went offline: ' + ((fav && fav.label) || flipped) + '.';
          } catch (e) {}
        }
      } catch (e) {}
    })();
  }, 60000);

  function countLoaded() {
    return slots.filter((s,i) => s && i < layoutCount).length;
  }

