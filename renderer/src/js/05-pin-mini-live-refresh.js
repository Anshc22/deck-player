  // Pin / Mini
  if (window.deck && window.deck.toggleAlwaysOnTop) {
    const syncPin = (v) => { try { pinToggle.classList.toggle('active', !!v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:3', e); } };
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
    async function doMini() { try { miniToggle.classList.toggle('active', await window.deck.toggleMiniPlayer()); } catch(e){ if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:18', e); } }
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
    try { localStorage.removeItem('deck_last_url'); } catch(e){ if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:33', e); }
  });

  function kindColor(kind) {
    if (!kind) return 'var(--text-dim)';
    if (kind.startsWith('twitch')) return 'var(--twitch)';
    if (kind.startsWith('kick')) return 'var(--kick)';
    if (kind.startsWith('destiny')) return '#59aeea';
    if (kind.startsWith('spotify')) return '#1DB954';
    if (kind.startsWith('rumble')) return 'var(--rumble)';
    if (kind.startsWith('trovo')) return 'var(--trovo)';
    if (kind.startsWith('facebook')) return 'var(--facebook)';
    if (kind.startsWith('local')) return '#8b93a1';
    return 'var(--youtube)';
  }

  // Channel links label as the channel name (cached display name, else the
  // Proper-Cased login / handle) — never "twitch.tv/x" or "YouTube · @x".
  // var + lazy load: parseUrl runs during boot, before later parts exist.
  var deckChanLabelCache = null;
  function deckChanLabelFor(plat, login, prefix) {
    try {
      if (!deckChanLabelCache) deckChanLabelCache = JSON.parse(localStorage.getItem('deck_chan_names_v1') || '{}') || {};
      const n = deckChanLabelCache[plat + ':' + String(login || '').toLowerCase()];
      if (n) return n;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:58', e); }
    const s = String(login || '');
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : (prefix || '') + s;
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
      const clipM = url.pathname.match(/^\/clip\/([A-Za-z0-9_-]{8,})/);
      if (clipM) return { kind: 'youtube-clip', clipId: clipM[1], url: raw.trim(), label: 'YouTube clip' };
      // Channel URLs → resolve to latest upload (or uploads playlist)
      const ch = url.pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]+)/);
      if (ch) return { kind: 'youtube-channel', channelId: ch[1], label: 'YouTube · ' + ch[1].slice(0, 12) };
      const at = url.pathname.match(/^\/@([A-Za-z0-9._-]+)/);
      if (at) return { kind: 'youtube-channel', handle: at[1], label: deckChanLabelFor('yt', at[1], '@') };
      const cu = url.pathname.match(/^\/(c|user)\/([A-Za-z0-9._-]+)/);
      if (cu) return { kind: 'youtube-channel', legacy: cu[2], label: deckChanLabelFor('yt', cu[2]) };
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
      if (parts.length === 1 && parts[0]) return { kind: 'twitch', channel: parts[0], label: deckChanLabelFor('twitch', parts[0]) };
    }
    if (host === 'kick.com') {
      const parts = url.pathname.split('/').filter(Boolean);
      // Kick clips (kick.com/<channel>/clips/<id>) have no public embed —
      // let them open in the integrated browser rather than hijacking to the
      // live channel or latest VOD.
      if ((parts[1] === 'clips' || parts[1] === 'clip') && parts[2]) {
        return null;
      }
      if (parts[0] === 'video' && parts[1]) return { kind: 'kick-vod', video: parts[1], label: 'Kick VOD · ' + parts[1].slice(0, 8) };
      if (parts[0] && parts[1] === 'videos' && parts[2]) return { kind: 'kick-vod', video: parts[2], channel: parts[0], label: 'Kick VOD · ' + parts[0] };
      if (parts[0]) return { kind: 'kick', channel: parts[0], label: deckChanLabelFor('kick', parts[0]) };
    }
    // Rumble
    if (host === 'rumble.com') {
      const emb = url.pathname.match(/^\/embed\/((?:[A-Za-z0-9]+\.)?[A-Za-z0-9]+)\/?$/);
      if (emb) return { kind: 'rumble', id: emb[1], embed:true, url:'https://rumble.com'+url.pathname+url.search, label: 'Rumble · ' + emb[1] };
      const parts = url.pathname.split('/').filter(Boolean);
      const watch=url.pathname.match(/^\/(v[a-z0-9]+)(?:-[^/]+)?\.html$/i);
      if (watch) return { kind: 'rumble', id: watch[1], url:'https://rumble.com'+url.pathname, label: 'Rumble · ' + parts[0].replace(/^v[a-z0-9]+-?/i,'').replace(/\.html$/i,'').replace(/-/g,' ') };
      if(parts[0]==='embed')return null;
      if (parts[0]) return { kind: 'rumble-channel', channel: parts[0], label: 'rumble.com/' + parts[0] };
    }
    // Trovo shut down and Facebook Gaming embeds are dead: not parsed, so
    // those links fall through to the unsupported-link path below.
    return null;
  }

  function buildIframe(parsed, muted) {
    const iframe = document.createElement('iframe');
    iframe.name = 'deck-player-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    iframe.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write';
    iframe.allowFullscreen = true;
    const parent = location.hostname || 'localhost';
    const muteQ = muted ? '1' : '0';
    if (parsed.kind === 'youtube') {
      let hlQ = '';
      try { const hl = (typeof deckYtAudioHl === 'function' && parsed.id) ? deckYtAudioHl(parsed.id) : ''; if (hl) hlQ = '&hl=' + encodeURIComponent(hl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:132', e); }
      iframe.src = 'https://www.youtube.com/embed/' + encodeURIComponent(parsed.id) +
        '?autoplay=1&rel=0&enablejsapi=1&origin=' + encodeURIComponent(location.origin || 'http://127.0.0.1') + '&mute=' + muteQ +
        (parsed._resumeStart ? '&start=' + parsed._resumeStart : '') +
        (parsed._vq ? '&vq=' + parsed._vq : '') +
        (parsed._cc ? '&cc_load_policy=1' : '') + hlQ;
    } else if (parsed.kind === 'youtube-channel') {
      // Only embed resolved long-form/live video id — never uploads playlist (often starts with Shorts)
      if (parsed.id) {
        let hlQ = '';
        try { const hl = (typeof deckYtAudioHl === 'function' && parsed.id) ? deckYtAudioHl(parsed.id) : ''; if (hl) hlQ = '&hl=' + encodeURIComponent(hl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:142', e); }
        iframe.src = 'https://www.youtube.com/embed/' + encodeURIComponent(parsed.id) +
          '?autoplay=1&rel=0&enablejsapi=1&origin=' + encodeURIComponent(location.origin || 'http://127.0.0.1') + '&mute=' + muteQ +
          (parsed._resumeStart ? '&start=' + parsed._resumeStart : '') +
          (parsed._vq ? '&vq=' + parsed._vq : '') +
          (parsed._cc ? '&cc_load_policy=1' : '') + hlQ;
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
        const owner = slots.find(s => s && s.parsed === parsed);
        const twrap = deckBuildNativePlayer({ hlsUrl: thit.hls, muted, urlKey: (owner && owner.url) || ('https://www.twitch.tv/videos/' + parsed.video), label: parsed.label });
        const tmain = twrap.querySelector('.nv-main');
        setTimeout(() => deckResolveAndPlayTwitch(tmain, parsed), 30);
        return twrap;
      }
      const tcont = document.createElement('div');
      tcont.className = 'twapi-wrap';
      tcont.setAttribute('data-twvid', parsed.video || '');
      tcont.setAttribute('data-twmuted', muted ? '1' : '0');
      setTimeout(() => { try { deckTwitchApiInit(tcont); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:171', e); } }, 30);
      return tcont;
    } else if (parsed.kind === 'twitch-clip') {
      iframe.src = 'https://clips.twitch.tv/embed?clip=' + encodeURIComponent(parsed.clip) +
        '&parent=' + encodeURIComponent(parent) + '&parent=127.0.0.1&autoplay=true&muted=' + (muted ? 'true' : 'false');
    } else if (parsed.kind === 'kick-vod') {
      // Kick publishes no iframe embed for VODs ("misconfigured") — a native
      // player is built here; the HLS URL resolves (and labels + resume land)
      // via deckResolveAndPlayKick, from cache when pre-warmed by loadUrl.
      const hit0 = parsed.video && kickHlsCache[parsed.video];
      const owner = slots.find(s => s && s.parsed === parsed);
      const wrap0 = deckBuildNativePlayer({
        hlsUrl: (hit0 && hit0.hls) || null,
        muted, urlKey: owner && !owner._liveRestart ? owner.url : null, label: parsed.label, skip: true,
        resumeByLabel: false
      });
      const main0 = wrap0.querySelector('.nv-main');
      setTimeout(() => deckResolveAndPlayKick(main0, parsed), 30);
      return wrap0;
    } else if (parsed.kind === 'kick') {
      // Native HD HLS when the channel is live and playback_url resolved
      // (player.kick.com embeds cap quality and show "Visit KICK for HD quality").
      // Falls back to the embed iframe when offline or if HLS is unavailable.
      const kslug = parsed.channel ? String(parsed.channel).toLowerCase() : '';
      const liveHit = kslug && !parsed._forceEmbed && typeof kickLiveHlsCache === 'object' && kickLiveHlsCache[kslug];
      if (liveHit && liveHit.hls && (Date.now() - (liveHit.ts || 0)) < 90000 && typeof deckBuildNativePlayer === 'function') {
        const wrapK = deckBuildNativePlayer({
          hlsUrl: liveHit.hls,
          muted, urlKey: null, label: parsed.label,
          live: true, skip: false, resumeByLabel: false,
          kickChannel: parsed.channel
        });
        const mainK = wrapK.querySelector('.nv-main');
        if (typeof deckResolveAndPlayKickLive === 'function') {
          setTimeout(() => deckResolveAndPlayKickLive(mainK, parsed), 30);
        }
        return wrapK;
      }
      iframe.src = 'https://player.kick.com/' + encodeURIComponent(parsed.channel) + '?autoplay=true&muted=' + (muted ? 'true' : 'false');
    } else if (parsed.kind === 'rumble') {
      const id = parsed.id.replace(/^v/, '');
      iframe.src = 'https://rumble.com/embed/' + encodeURIComponent(parsed.id) + '/?pub=4';
    } else if (parsed.kind === 'rumble-channel') {
      iframe.src = 'https://rumble.com/embed/v1/' + encodeURIComponent(parsed.channel);
    }
    // Trovo shut down and Facebook Gaming embeds are dead: those hosts are
    // intentionally unparsed (see parseUrl) so pasting one reports an
    // unsupported link instead of loading a broken player.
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
  function buildSlotLiveChat(i) {
    const inner = buildChatIframe(slots[i].parsed);
    return typeof ytcChatPanel === 'function' ? ytcChatPanel(i, inner, true) : inner;
  }
  function chatable(slot) {
    if (!slot || !slot.parsed) return false;
    const k = slot.parsed.kind;
    return k === 'twitch' || k === 'youtube' || k === 'youtube-channel' || k === 'kick' || k === 'destiny' ||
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
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:266', e); }
    return false;
  }

  if (typeof chatBody !== 'undefined' && chatBody && !chatBody._emptyActsWired) {
    chatBody._emptyActsWired = true;
    chatBody.addEventListener('click', (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-chat-empty-act]') : null;
      if (!btn) return;
      const act = btn.getAttribute('data-chat-empty-act');
      if (act === 'dgg') {
        const dggBtn = document.getElementById('dggBtn');
        if (dggBtn) dggBtn.click();
        else if (typeof dggShowPanel === 'function') dggShowPanel(true);
      } else if (act === 'load') {
        const u = document.getElementById('urlInput');
        if (u) { u.focus(); u.select(); }
      }
    });
  }

  function refreshChats() {
    const chatableSlots = [];
    for (let i = 0; i < layoutCount; i++) if (chatable(slots[i])) chatableSlots.push(i);
    chatTabs.innerHTML = '';
    if (!chatableSlots.length) {
      let hasDggTab = false;
      if (chatStackAll === 'tabs') {
        try { const dt = (typeof deckDggTabEl === 'function') ? deckDggTabEl() : null; if (dt) { chatTabs.appendChild(dt); hasDggTab = true; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:dgg-empty', e); }
      }
      const lockedDgg = hasDggTab && typeof deckChatLockSlot === 'function' && deckChatLockSlot() === 'dgg';
      const keepDgg = hasDggTab && (lockedDgg || (typeof deckDggPanelActive === 'function' && deckDggPanelActive()));
      if (!keepDgg) {
        chatBody.innerHTML =
          '<div class="chat-placeholder">' +
            '<div class="chat-empty-card">' +
              '<strong>No active chat</strong>' +
              '<p>Load a live Twitch, YouTube or Kick stream — or a Twitch / Kick VOD for chat replay.</p>' +
              '<div class="chat-empty-acts">' +
                '<button type="button" class="chat-empty-btn" data-chat-empty-act="dgg">Open DGG chat</button>' +
                '<button type="button" class="chat-empty-btn" data-chat-empty-act="load">Load a stream</button>' +
              '</div>' +
            '</div>' +
          '</div>';
        if (!chatBody._emptyActsWired) {
          chatBody._emptyActsWired = true;
          chatBody.addEventListener('click', (ev) => {
            const btn = ev.target && ev.target.closest ? ev.target.closest('[data-chat-empty-act]') : null;
            if (!btn) return;
            const act = btn.getAttribute('data-chat-empty-act');
            if (act === 'dgg') {
              const dggBtn = document.getElementById('dggBtn');
              if (dggBtn) dggBtn.click();
              else if (typeof dggShowPanel === 'function') dggShowPanel(true);
            } else if (act === 'load') {
              const u = document.getElementById('urlInput');
              if (u) { u.focus(); u.select(); }
            }
          });
        }
      }
      try { deckRefreshSendBar(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:276', e); }
      return;
    }
    const readonlyBanner = appSettings.chatReadOnly
      ? '<div class="chat-readonly-banner">Read-only mode — open chat on the platform to send messages</div>' : '';

    if (chatStackAll === 'merged') {
      chatableSlots.forEach(i => {
        const tab = document.createElement('button');
        tab.type = 'button'; tab.className = 'chat-tab active';
        try { tab.setAttribute('data-slot', String(i)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:286', e); }
        tab.title = deckChatTabTitle(i); tab.innerHTML = deckAvatarTag(slots[i].url, 13) + '<span class="dot" style="background:'+kindColor(slots[i].kind)+'"></span>S'+(i+1);
        chatTabs.appendChild(tab);
      });
      chatBody.innerHTML = '';
      chatBody.appendChild(buildMergedChat(chatableSlots));
      if (readonlyBanner) chatBody.insertAdjacentHTML('beforeend', readonlyBanner);
      try { deckRefreshSendBar(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:293', e); }
      return;
    }
    if (chatStackAll === 'stack') {
      chatableSlots.forEach(i => {
        const tab = document.createElement('button');
        tab.type = 'button'; tab.className = 'chat-tab active';
        try { tab.setAttribute('data-slot', String(i)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:300', e); }
        tab.title = deckChatTabTitle(i); tab.innerHTML = deckAvatarTag(slots[i].url, 13) + '<span class="dot" style="background:'+kindColor(slots[i].kind)+'"></span>S'+(i+1);
        chatTabs.appendChild(tab);
      });
      const stack = document.createElement('div'); stack.className = 'chat-stack';
      chatableSlots.forEach(i => {
        if (slots[i] && vodReplayable(slots[i])) { stack.appendChild(buildVodChatPanel(i)); return; }
        const f = buildSlotLiveChat(i); if (f) stack.appendChild(f);
      });
      chatBody.innerHTML = ''; chatBody.appendChild(stack);
      if (readonlyBanner) chatBody.insertAdjacentHTML('beforeend', readonlyBanner);
      try { deckRefreshSendBar(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:311', e); }
      return;
    }
    if (chatStackAll === 'grid') {
      chatableSlots.forEach(i => {
        const tab = document.createElement('button');
        tab.type = 'button'; tab.className = 'chat-tab active';
        tab.setAttribute('data-slot', String(i));
        tab.title = 'Slot ' + (i+1) + ' chat — ' + (slots[i].label || slots[i].url || ''); tab.innerHTML = deckAvatarTag(slots[i].url, 13) + '<span class="dot" style="background:'+kindColor(slots[i].kind)+'"></span>S'+(i+1);
        chatTabs.appendChild(tab);
      });
      const grid = document.createElement('div'); grid.className = 'chat-stack chat-grid';
      chatableSlots.forEach(i => {
        const col = document.createElement('div'); col.className = 'chat-col';
        const head = document.createElement('div'); head.className = 'chat-col-head';
        head.textContent = 'S' + (i + 1) + ' · ' + (function() {
          try { if (typeof deckFriendlyLabel === 'function') return deckFriendlyLabel(slots[i].url, slots[i].label || slots[i].url).slice(0, 40); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:326', e); }
          return String(slots[i].label || slots[i].url || '').slice(0, 40);
        })();
        col.appendChild(head);
        if (slots[i] && vodReplayable(slots[i])) { col.appendChild(buildVodChatPanel(i)); }
        else { const f = buildSlotLiveChat(i); if (f) col.appendChild(f); }
        grid.appendChild(col);
      });
      chatBody.innerHTML = ''; chatBody.appendChild(grid);
      if (readonlyBanner) chatBody.insertAdjacentHTML('beforeend', readonlyBanner);
      try { deckRefreshSendBar(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:336', e); }
      return;
    }
    const lockedChatSlot = (typeof deckChatLockSlot === 'function') ? deckChatLockSlot() : -1;
    const dggLocked = lockedChatSlot === 'dgg';
    const dggActive = dggLocked || (typeof deckDggPanelActive === 'function' && deckDggPanelActive());
    if (lockedChatSlot >= 0 && chatableSlots.includes(lockedChatSlot)) activeChatTab = lockedChatSlot;
    if (!chatableSlots.includes(activeChatTab)) activeChatTab = chatableSlots[0];
    chatableSlots.forEach(i => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'chat-tab' + (!dggActive && i === activeChatTab ? ' active' : '') + (i === lockedChatSlot ? ' chat-locked' : '');
      tab.setAttribute('data-slot', String(i));
      tab.title = deckChatTabTitle(i); tab.innerHTML = deckAvatarTag(slots[i].url, 13) + '<span class="dot" style="background:'+kindColor(slots[i].kind)+'"></span>S'+(i+1) + (typeof deckChatLockHtml === 'function' ? deckChatLockHtml(i) : '');
      tab.addEventListener('click', () => { const curLk = typeof deckChatLockSlot === 'function' ? deckChatLockSlot() : -1; if (curLk !== -1 && curLk !== i && typeof deckChatSetLock === 'function') deckChatSetLock(-1); activeChatTab = i; try { delete deckChatUnread[i]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:346', e); } refreshChats(); });
      chatTabs.appendChild(tab);
    });
    try { const dt = (typeof deckDggTabEl === 'function') ? deckDggTabEl() : null; if (dt) chatTabs.appendChild(dt); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:349', e); }
    try { deckPaintChatUnread(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:350', e); }
    if (!dggActive) {
      chatBody.innerHTML = '';
      if (slots[activeChatTab] && vodReplayable(slots[activeChatTab])) {
        chatBody.appendChild(buildVodChatPanel(activeChatTab));
      } else {
        const iframe = buildSlotLiveChat(activeChatTab);
        if (iframe) chatBody.appendChild(iframe);
        else chatBody.innerHTML = '<div class="chat-placeholder">No chat for this type.</div>';
      }
      if (readonlyBanner) chatBody.insertAdjacentHTML('beforeend', readonlyBanner);
    }
    try { deckRefreshSendBar(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:360', e); }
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
    if (!src) {
      errorLine.textContent = 'This chat view (VOD replay or custom chat) cannot be popped out to an external URL.';
      return;
    }
    // Detached chat follows the Settings theme at the chrome level.
    let chatBg = '#0b0d11';
    try { const cs = getComputedStyle(document.documentElement); chatBg = cs.getPropertyValue('--bg').trim() || chatBg; } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:375', e); }
    const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Deck Chat</title></head><body style="margin:0;background:' + chatBg.replace(/"/g, '') + '">' +
      '<iframe src="'+src.replace(/"/g,'&quot;')+'" style="border:0;width:100%;height:100vh"></iframe>' +
      '</body></html>';
    await window.deck.openChatWindow({ html });
  });

  function setLive(on, label) {
    tallyLight.classList.toggle('live', on);
    statusReadout.classList.toggle('live', on);
    // The readout element is only in the layout while live (see CSS:
    // .status-readout.live), so the bar can never overlap the slot grid or
    // header controls while offline. Offline the pill is display:none.
    if (!on) { statusReadout.textContent = ''; delete statusReadout.dataset.streams; }
    else if (typeof label === 'string' && statusReadout.textContent !== label) statusReadout.textContent = label;
    try { statusReadout.removeAttribute('data-state'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:389', e); }
  }
  function updateStatus() {
    const live = slots.filter((s,i) => s && i < layoutCount);
    if (!live.length) { setLive(false); stopBtn.disabled = true; return; }
    stopBtn.disabled = false;
    // ON AIR only when something is actually live — and the readout element is
    // only in the layout then (see CSS: .status-readout.live),
    // so the bar can never hover over the grid or header while offline.
    const anyLive = live.some(s => liveStatus[s.url] === 'on');
    if (anyLive) {
      setLive(true);
      deckOnAirSlots();
    } else {
      setLive(false);
    }
  }
  // Loaded slots go stale (a stream ends while open): re-check them on the
  // same cadence as favorites; on an on→off flip, say so and fix the tally.
  var deckLoadedLiveChecking = false;
  const DECK_OFF_NOTICE = {};   // url → last "Went offline" notice
  async function deckRefreshLoadedLive() {
    if (deckLoadedLiveChecking) return;
    deckLoadedLiveChecking = true;
    try {
      const loaded = new Map();
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.url) continue;
        let p = null;
        try { p = parseUrl(s.url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:429', e); }
        if (!p) continue;
        if (p.kind === 'twitch' || p.kind === 'kick' || p.kind === 'youtube' || p.kind === 'youtube-channel') {
          if (!loaded.has(s.url)) loaded.set(s.url, { item: s, before: liveStatus[s.url], slots: [] });
          loaded.get(s.url).slots.push({ index: i, item: s });
        }
      }
      if (!loaded.size) return;
      await Promise.all(Array.from(loaded.keys(), async u => { try { if(!deckLiveShouldCheck(u))return;await checkLive({ url: u });deckLiveRecorded(u,true); } catch (e) { deckLiveRecorded(u,false);if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:437', e); } }));
      try { updateStatus(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:438', e); }
      loaded.forEach((entry, url) => {
        // An unknown/failed check is not an ended stream. A user may also
        // have closed or replaced the slot while the check was in flight.
        if (entry.before !== 'on' || liveStatus[url] !== 'off' || !entry.slots.some(ref =>
          ref.index < layoutCount && slots[ref.index] === ref.item && ref.item.url === url)) return;
        // A flapping check (or a network drop) must not repeat it.
        if ((typeof navigator !== 'undefined' && navigator.onLine === false) || Date.now() - (DECK_OFF_NOTICE[url] || 0) < 10 * 60000) return;
        DECK_OFF_NOTICE[url] = Date.now();
        try { deckChannelNotice(url, entry.item, name => 'Went offline: ' + name + '.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:447', e); }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('05-pin-mini-live-refresh:449', e); } finally { deckLoadedLiveChecking = false; }
  }
  setInterval(deckRefreshLoadedLive, 60000);

  function countLoaded() {
    return slots.filter((s,i) => s && i < layoutCount && s.parsed?.kind !== 'website').length;
  }

