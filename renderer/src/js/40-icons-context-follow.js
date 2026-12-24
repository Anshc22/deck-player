  // ——— Icons ———
  // Small line icons (24px grid, stroke = currentColor, so they follow the
  // theme text / accent colours). deckIcon(name) → inline SVG markup.
  const DECK_ICON_PATHS = window.DeckActionIcons.paths;
  function deckIcon(name, cls) {
    const d = DECK_ICON_PATHS[name];
    if (!d) return '';
    return '<svg class="dk-ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + d + '"/></svg>';
  }
  // More menu, header, queue tools and Settings sections get icons.
  const DECK_MENU_ICONS = {
    syncToggle: 'sync', queueToggleBtn: 'folder', playQueueOpenBtn: 'queue', syncSeekBtn: 'syncSeek', recordSlotBtn: 'record', clipBufferBtn: 'scissors',
    clipSaveBtn: 'save', screenshotBtn: 'camera', recMarkerBtn: 'flagPlus', recMarkersBtn: 'flag', videoMarkerAddBtn: 'bookmarkPlus', videoMarkersBtn: 'bookmark', songIdBtn: 'songId', recAudioBtn: 'mic',
    recSchedBtn: 'calendar', relatedBtn: 'upNext', wlAddBtn: 'clock', wlImportBtn: 'clockImport', chatAllToggle: 'chatTabs', detachChatBtn: 'window',
    smartLiveBtn: 'zap', queueLiveBtn: 'queueLive', vodBrowserBtn: 'film', pipBtn: 'pip',
    fullscreenSlotBtn: 'maximize', spotifyLoginBtn: 'login', spotifyLogoutBtn: 'logout', spRemoteToggle: 'music',
    miniToggle: 'minimize', theaterBtn: 'theater', historyBtn: 'chart', updateBtn: 'refresh', playlistsBtn: 'playlist',
    layoutToggle: 'layout', mixerToggle: 'mixer', focusToggle: 'focus', chatToggle: 'chat', settingsBtn: 'gear', pinToggle: 'pin', moreBtn: 'more',
    queueAddBtn: 'plus', queueClearBtn: 'trash', queueToolsBtn: 'queueTools', favAddBtn: 'star', pasteBtn: 'copy',
    resumeAllBtn: 'play', sleepBtn: 'moon', audioOnlyToggle: 'headphones', wallBtn: 'grid', controlBtn: 'monitor',
    commandsBtn: 'terminal', shortcutsBtn: 'keyboard', slotTheaterBtn: 'slotExpand', gridHandlesBtn: 'dragHandles', gridResetBtn: 'gridReset',
    pipChatBtn: 'pipChat', pipAllBtn: 'pipAll', pipFollowBtn: 'pipFollow', pipCloseBtn: 'pipClose', historySearchBtn: 'history',
    lfDlBtn: 'download', podBtn: 'podcast', wdBtn: 'multiWindow', comBtn: 'headsetMic', cbBtn: 'topClips', wallBtn2: 'liveWall',
    lfContBtn: 'containerBox', pfDiagBtn: 'copy', pfDiagDlBtn: 'bundleSave', pfTqBtn: 'quarantine', catBtn: 'category', lgBtn: 'chatLog',
    ewBtn: 'emoteWall', hlHiBtn: 'spikeWave', mnBtn: 'bell', evBtn: 'upcomingEvent', obsBtn: 'obsAperture', lfPrivBtn: 'eye',
    adHistBtn: 'adHistory', dvrBtn: 'rewindLive', hlBtn: 'libraryHealth', msBtn: 'mediaSources', tgBtn: 'tag', lfOffBtn: 'offlineTray',
    prfBtn: 'mapPin', tnBtn: 'noteTime',
    cdBtn: 'star', kcBtn: 'kickClip', esBtn: 'trophy', dggBtn: 'chatRoom', dggBsBtn: 'bigscreen',
    aiMenuChapters: 'chapters', aiMenuRecap: 'recap', aiMenuSetup: 'aiKey', aiMenuSearch: 'aiSearch', aiMenuTranscript: 'text', relatedRefresh: 'refresh',
    homeFeedBtn: 'homeFeed', ytPlImportBtn: 'playlistImport', trSearchBtn: 'docSearch', localTranscriptsBtn: 'subDoc', shareTsBtn: 'share',
    storeBtn: 'database', safeBtn: 'shield', cfgResetBtn: 'factoryReset',
    lyrBtn: 'lyrics', podMemBtn: 'podMemory', recBufBtn: 'replayBuffer', mtRecBtn: 'multiTrack',
    netHealthBtn: 'wifi', netPill: 'netBandwidth', memoryBtn: 'chip',
    tvLibraryBtn: 'tvSeries', nowPlayingBtn: 'nowPlaying',
    blueskyFeedToggle: 'butterfly', redditFeedToggle: 'reddit', liveSchedBtn: 'liveSchedule',
    torrentBrowserBtn: 'magnet', websiteOpenBtn: 'browserTab', switchDisplayBtn: 'displaySwap',
    aiUsageBtn: 'aiGauge', duDiagnosticsBtn: 'diagnostics', deckErrorsBtn: 'errorLog', scrobbleBtn: 'scrobble',
    hdrCustomizeBtn: 'slidersHdr', setxHistoryBtn: 'settingsHistory', resMeterBtn: 'meter', resHeavyBtn: 'suspendSlot',
    curatorBtn: 'wand', chanHealthBtn: 'heartbeat', vfeedBtn: 'verticalFeed',
    latPanelBtn: 'latencyGauge', grpPanelBtn: 'link', afToggleBtn: 'audioFocus',
    slotDockMenu_queue: 'dockLibrary', slotDockMenu_related: 'dockRelated', slotDockMenu_chat: 'dockChat',
    slotDockMenu_xfeed: 'dockFeed', slotDockMenu_move: 'dockSwap', emptyHomeToggle: 'homeShelf',
    rememberWindowBtn: 'windowAnchor'
  };
  const DECK_SECTION_ICONS = {
    'general': 'gear', 'playback': 'play', 'updates': 'refresh', 'screenshots': 'camera', 'automation': 'zap', 'playback speed': 'play',
    'playback extras': 'play', 'direct streams': 'wifi', 'notifications': 'bell', 'offline library': 'download', 'integrations': 'share',
    'connect accounts': 'login', 'layout': 'layout', 'library': 'playlist', 'appearance': 'brush', 'reliability': 'shield',
    'hotkeys': 'keyboard', 'backups': 'database', 'shortcuts': 'keyboard',
    'live': 'live', 'ai': 'sparkles', 'video filters': 'filter', 'animations': 'speed',
    'ads': 'volume', 'subtitles': 'captions', 'streams': 'wifi', 'accounts': 'login', 'keyboard': 'keyboard', 'chat': 'chat', 'audio': 'headphones'
  };
  const DECK_MENU_GROUP_ICONS = {
    'pinned': 'pin', 'playback': 'play', 'recording & capture': 'record', 'chat & live': 'chat',
    'view & windows': 'layout', 'view & slots': 'layout', 'view': 'layout', 'windows': 'window',
    'picture-in-picture': 'pip', 'ai': 'sparkles', 'library': 'playlist', 'discover': 'globe',
    'spotify': 'music', 'tools & app': 'wrench', 'app & data': 'wrench', 'app & help': 'wrench',
    'slot': 'monitor', 'notes': 'text', 'sources & events': 'wifi', 'automation': 'zap',
    'more commands': 'more'
  };
  let deckIconT = 0;
  function deckApplyIconsSoon() { clearTimeout(deckIconT); deckIconT = setTimeout(deckApplyIcons, 60); }
  function deckApplyIcons() {
    try {
      Object.keys(DECK_MENU_ICONS).forEach((id) => {
        const b = document.getElementById(id);
        if (!b || b.querySelector(':scope > .dk-ic')) return;
        const stale = b.querySelector(':scope > svg.action-ic');
        if (stale) stale.remove();
        b.insertAdjacentHTML('afterbegin', deckIcon(DECK_MENU_ICONS[id]));
        b.classList.add('has-ic');
      });
      // Any menu / header / queue-tool button without an explicit mapping
      // gets a keyword icon, so no action is ever icon-less (same fallback
      // the palette rows use; future buttons included).
      document.querySelectorAll('#moreMenu button[id], .header-actions button, .queue-tools-pop button').forEach((b) => {
        try {
          if (!b || b.querySelector(':scope > .dk-ic')) return;
          const lbl = String(b.textContent || '').trim().toLowerCase();
          let ic = '';
          if (/^a[–-]z$/.test(lbl)) ic = 'azSort';
          else if (lbl.startsWith('when channels go live')) ic = 'liveSchedule';
          else if (lbl.startsWith('chat layout:')) ic = 'chatTabs';
          else if (lbl.startsWith('customize header')) ic = 'slidersHdr';
          else ic = (typeof deckMpIconFor === 'function') ? deckMpIconFor(b.textContent) : 'zap';
          if (!ic) return;
          b.insertAdjacentHTML('afterbegin', deckIcon(ic));
          b.classList.add('has-ic');
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:131', e); }
      });
      document.querySelectorAll('#moreMenu .menu-group-label').forEach((g) => {
        if (!g || g.querySelector(':scope > .dk-ic')) return;
        const t = g.textContent.replace(/\d+\s*$/, '').trim().toLowerCase();
        const ic = DECK_MENU_GROUP_ICONS[t] || DECK_SECTION_ICONS[t] || (typeof deckMpIconFor === 'function' ? deckMpIconFor(t) : '') || 'more';
        if (ic) g.insertAdjacentHTML('afterbegin', deckIcon(ic));
      });
      document.querySelectorAll('#settingsModal .settings-section').forEach((sec) => {
        if (sec.querySelector('.dk-ic')) return;
        const t = sec.textContent.trim().toLowerCase();
        const k = Object.keys(DECK_SECTION_ICONS).find((x) => t.indexOf(x) === 0);
        if (k) sec.insertAdjacentHTML('afterbegin', deckIcon(DECK_SECTION_ICONS[k]));
        else {
          // Unknown/future section: keyword icon, else a neutral gear, so a
          // section can never ship without one.
          const fallback = (typeof deckMpIconFor === 'function' ? deckMpIconFor(t) : '') || 'gear';
          sec.insertAdjacentHTML('afterbegin', deckIcon(fallback));
        }
      });
      // Keep Settings sidebar nav icons synchronized with their section icons.
      document.querySelectorAll('#settingsModal .set-nav .set-nav-item').forEach((btn) => {
        const secIc = btn._sec && btn._sec.querySelector(':scope > .dk-ic');
        const curIc = btn.querySelector(':scope > .dk-ic');
        if (secIc && curIc && curIc.innerHTML !== secIc.innerHTML) curIc.replaceWith(secIc.cloneNode(true));
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:139', e); }
  }
  deckApplyIcons();
  // Some buttons rewrite their own text (toggles): re-add the icon when lost.
  // Ignore pin-span mutations, our own .dk-ic inserts, and #netPill speed ticks.
  try {
    const iconNeedsWork = (m) => {
      if (m.target && (m.target.id === 'netPill' || m.target.closest?.('#netPill,.menu-pin'))) return false;
      if (m.type === 'characterData') {
        const b = m.target.parentElement?.closest?.('button[id]');
        return !!(b && !b.querySelector(':scope > .dk-ic'));
      }
      for (const n of m.addedNodes) {
        if (n.nodeType === 1 && !n.classList?.contains('menu-pin') && !n.classList?.contains('dk-ic')) {
          if (n.tagName === 'BUTTON' ? !n.querySelector(':scope > .dk-ic') : !!n.querySelector?.('button[id]:not(.has-ic)')) return true;
        }
      }
      for (const n of m.removedNodes) {
        if (n.nodeType === 1 && n.classList?.contains('dk-ic')) return true;
      }
      return false;
    };
    new MutationObserver((muts) => {
      if (muts.some(iconNeedsWork)) deckApplyIconsSoon();
    }).observe(document.getElementById('moreMenu') || document.body, { childList: true, subtree: true, characterData: true });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:145', e); }
  // Backstop only: the MutationObserver above covers live updates. A hidden
  // window needs no repaint, so skip it (timers keep firing while backgrounded).
  deckEvery(30000, () => { try { if (!document.hidden) deckApplyIcons(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:150', e); } });

  // ——— Follow / subscribe on the platform ———
  // YouTube: the YouTube API when your account is connected (Settings →
  // Connect accounts), else the website. Twitch / Kick: the website, in the
  // background, signed in with the same session as Deck's chat panes.
  function deckKickClipChannel(url) {
    try {
      const m = String(url || '').match(/^https?:\/\/(?:www\.)?kick\.com\/([^/?#]+)\/clips?\/[^/?#]+/i);
      return m && m[1] ? m[1] : '';
    } catch (_) { return ''; }
  }
  function deckChannelOf(url) {
    let p = null;
    try { p = parseUrl(String(url || '')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:158', e); }
    if (!p || p.kind === 'website') {
      const kc = deckKickClipChannel(url);
      if (kc) return { platform: 'kick', channel: kc, name: kc };
      if (!p) return null;
    }
    if (p.kind === 'twitch' || p.kind === 'twitch-vod' || p.kind === 'twitch-clip') {
      let ch = p.channel;
      try { if (!ch && p.video && deckVodChannel[p.video]) ch = deckVodChannel[p.video]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:162', e); }
      return ch ? { platform: 'twitch', channel: ch, name: ch } : null;
    }
    if (p.kind === 'kick' || p.kind === 'kick-vod' || p.kind === 'kick-clip') {
      let ch = p.channel;
      try { if (!ch && p.video && deckVodChannel[p.video]) ch = deckVodChannel[p.video]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:165', e); }
      return ch ? { platform: 'kick', channel: ch, name: ch } : null;
    }
    if (p.kind === 'destiny') return { platform: 'dgg', channel: 'destiny', name: 'DGG chat' };
    if (p.kind === 'youtube-channel') return { platform: 'youtube', channel: p.channelId || ('@' + (p.handle || p.legacy)), name: String(p.label || '').replace(/^YouTube\s*·\s*/, '') };
    if (p.kind === 'youtube' && p.id) {
      const v = deckVinfoGet(url);
      return v.channelId ? { platform: 'youtube', channel: v.channelId, name: v.channel || '', pendingVideo: null } : { platform: 'youtube', channel: '', name: v.channel || '', pendingVideo: url };
    }
    return null;
  }
  // ——— Channel favorite identity for a video URL ———
  // A video playing from a channel gets its own channel favorite next to
  // the video one: youtube → the canonical channel URL from the video's
  // channelId, twitch / kick → the channel URL. Returns
  // { url, label, kind, pending } or null when no channel is derivable
  // (local files, spotify, clips without a mapping, …). pending is set
  // when a YouTube video's channelId is not known yet: the menu still
  // shows the channel item, and the click resolves it first (never dead).
  function deckFavChannelFor(url) {
    let p = null;
    try { p = parseUrl(String(url || '')); } catch (e) { return null; }
    if (!p || p.kind === 'website') {
      const kc = deckKickClipChannel(url);
      if (kc) return { url: 'https://kick.com/' + kc, label: kc, kind: 'kick', pending: null };
      if (!p) return null;
    }
    // Display name with the same preference as the Browse row in
    // deckCtxOpen: the known channel name, else the cleaned follow name —
    // never a raw UC id or URL (falls back to the plain word "channel").
    const dispName = (raw) => {
      try {
        const known = (typeof deckChanNameFor === 'function') ? deckChanNameFor(url) : '';
        if (known) return known;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:193', e); }
      try {
        const n = String(raw || '').replace(/^\d+\.\s*/, '')
          .replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, '')
          .replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, '').trim();
        if (!n || /^(?:from your library|same channel|channel you watch|youtube|twitch|kick|unknown)$/i.test(n)) return '';
        if (typeof deckRawName === 'function' && deckRawName(n, (p && p.kind) || '')) return '';
        return n;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:201', e); }
      return '';
    };
    if (p.kind === 'youtube' && p.id) {
      let v = {};
      try { v = (typeof deckVinfoGet === 'function' ? deckVinfoGet(url) : {}) || {}; } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:206', e); }
      const nm = dispName(v.channel) || 'channel';
      if (v.channelId) return { url: 'https://www.youtube.com/channel/' + v.channelId, label: nm, kind: 'youtube-channel', pending: null };
      return { url: null, label: nm, kind: 'youtube-channel', pending: url };
    }
    if (p.kind === 'twitch-vod' || p.kind === 'twitch-clip') {
      let chan = p.channel || '';
      try { if (!chan && p.video && deckVodChannel[p.video]) chan = deckVodChannel[p.video]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:213', e); }
      if (!chan) return null;
      return { url: 'https://www.twitch.tv/' + chan, label: dispName(chan) || chan, kind: 'twitch', pending: null };
    }
    if (p.kind === 'kick-vod' || p.kind === 'kick-clip') {
      // kick.com/<channel>/videos/<id> or clips carry the channel; bare
      // kick.com/video/<id> uses deckVodChannel when available.
      let chan = p.channel || '';
      try { if (!chan && p.video && deckVodChannel[p.video]) chan = deckVodChannel[p.video]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:221', e); }
      if (!chan) return null;
      return { url: 'https://kick.com/' + chan, label: dispName(chan) || chan, kind: 'kick', pending: null };
    }
    return null;
  }
  const PLAT_NAME = { twitch: 'Twitch', kick: 'Kick', youtube: 'YouTube', dgg: 'DGG' };
  async function deckFollowFlow(url) {
    let ch = deckChannelOf(url);
    if (!ch) { errorLine.textContent = 'Follow / subscribe works for YouTube, Twitch and Kick channels and their videos.'; return; }
    if (ch.platform === 'dgg') { errorLine.textContent = 'DGG is one community room — nothing to follow. Favorite the stream instead.'; return; }
    if (ch.platform === 'youtube' && !ch.channel && ch.pendingVideo) {
      errorLine.textContent = 'Finding the channel…';
      try { await deckVinfoFetch(ch.pendingVideo); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:234', e); }
      ch = deckChannelOf(url);
      if (!ch || !ch.channel) { errorLine.textContent = 'Could not find the channel of that video.'; return; }
    }
    const P = PLAT_NAME[ch.platform];
    const verbOn = ch.platform === 'youtube' ? 'Subscribe' : 'Follow';
    const verbOff = ch.platform === 'youtube' ? 'Unsubscribe' : 'Unfollow';
    const name = ch.name || ch.channel;
    // YouTube with a connected account: the API.
    if (ch.platform === 'youtube' && deckOAuthConnected.youtube && /^UC/.test(ch.channel) && window.deck.youtubeSubStatus) {
      errorLine.textContent = 'Checking your YouTube subscription…';
      const st = await window.deck.youtubeSubStatus(ch.channel);
      if (st && st.ok) {
        const ok = await deckConfirm((st.subscribed ? verbOff : verbOn) + ' — ' + name + '?',
          st.subscribed ? 'You are subscribed to ' + name + ' on YouTube.' : 'You are not subscribed to ' + name + ' on YouTube yet.',
          st.subscribed ? verbOff : verbOn);
        if (!ok) { errorLine.textContent = 'Nothing changed.'; return; }
        const r = st.subscribed ? await window.deck.youtubeUnsubscribe(st.subId) : await window.deck.youtubeSubscribe(ch.channel);
        errorLine.textContent = (r && r.ok) ? (st.subscribed ? 'Unsubscribed from ' : 'Subscribed to ') + name + ' on YouTube.' : (verbOn + ' failed: ' + ((r && r.error) || '?'));
        return;
      }
      // API failed (scope / quota): fall through to the website.
    }
    if (!window.deck || !window.deck.webFollow) { errorLine.textContent = 'Follow bridge missing — restart Deck.'; return; }
    errorLine.textContent = 'Checking ' + P + ' for ' + name + '… (a few seconds)';
    const wfPart = (sel, plat) => {
      try {
        const o = { platform: sel.platform, channel: sel.channel, action: sel.action };
        const part = (typeof lfActivePartition === 'function') ? lfActivePartition(plat) : null;
        if (part) o.partition = part;
        return o;
      } catch (e) { return { platform: sel.platform, channel: sel.channel, action: sel.action }; }
    };
    let st = await window.deck.webFollow(wfPart({ platform: ch.platform, channel: ch.channel, action: 'status' }, ch.platform));
    if (st && st.needLogin) {
      const go = await deckConfirm('Sign in to ' + P + '?', 'To ' + verbOn.toLowerCase() + ' channels from Deck, sign in to ' + P + ' once in the window that opens (same sign-in as Deck’s chat). Close that window when you are done.', 'Sign in');
      if (!go) { errorLine.textContent = 'Not signed in to ' + P + ' — nothing changed.'; return; }
      let loginArg = ch.platform;
      try { const lp = (typeof lfActivePartition === 'function') ? lfActivePartition(ch.platform) : null; if (lp) loginArg = { platform: ch.platform, partition: lp }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:272', e); }
      await window.deck.webLogin(loginArg);
      errorLine.textContent = 'Checking ' + P + ' again…';
      st = await window.deck.webFollow(wfPart({ platform: ch.platform, channel: ch.channel, action: 'status' }, ch.platform));
      if (st && st.needLogin) { errorLine.textContent = 'Still not signed in to ' + P + '.'; return; }
    }
    if (!st || !st.ok) { errorLine.textContent = P + ': ' + ((st && st.error) || 'no answer') ; return; }
    const ok = await deckConfirm((st.following ? verbOff : verbOn) + ' — ' + name + '?',
      st.following ? 'You follow ' + name + ' on ' + P + '.' : 'You do not follow ' + name + ' on ' + P + ' yet.',
      st.following ? verbOff : verbOn);
    if (!ok) { errorLine.textContent = 'Nothing changed.'; return; }
    errorLine.textContent = (st.following ? 'Unfollowing ' : 'Following ') + name + ' on ' + P + '…';
    const r = await window.deck.webFollow(wfPart({ platform: ch.platform, channel: ch.channel, action: st.following ? 'unfollow' : 'follow' }, ch.platform));
    errorLine.textContent = (r && r.ok) ? (r.following ? (ch.platform === 'youtube' ? 'Subscribed to ' : 'Following ') : (ch.platform === 'youtube' ? 'Unsubscribed from ' : 'Unfollowed ')) + name + ' on ' + P + '.'
      : P + ': ' + ((r && r.error) || 'failed');
  }
  // Slot extras "Sub ±" / "Follow ±" and the palette use the same flow.
  deckSlotFollowToggle = function(i) { const s = slots[i]; if (s && s.url) deckFollowFlow(s.url); };
  deckSlotSubToggle = function(i) { const s = slots[i]; if (s && s.url) deckFollowFlow(s.url); };
  // QA hooks for test/qa/qa-fav-ctxmenu.js: seed the channel lookups the
  // menu reads, open/close the menu, and read favorites — the wrapper
  // scope is otherwise unreachable from the test.
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      qaFavChannel: (u) => { try { return deckFavChannelFor(u); } catch (e) { return null; } },
      qaCtxOpen: (t) => { try { deckCtxOpen(120, 120, t); return true; } catch (e) { return false; } },
      qaCtxClose: () => { try { deckCtxClose(); return true; } catch (e) { return false; } },
      qaVinfoSeed: (u, patch) => { try { deckVinfoSet(u, patch || {}); return true; } catch (e) { return false; } },
      qaVodMap: (id, chan) => { try { deckVodChannel[String(id)] = chan; return true; } catch (e) { return false; } },
      qaFavList: () => { try { return (favorites || []).map((f) => ({ url: f.url, label: f.label, kind: f.kind })); } catch (e) { return []; } },
      qaFavClear: () => { try { favorites = []; saveFavorites(); renderFavorites(); renderChips(); return true; } catch (e) { return false; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:304', e); }

  // ——— Right-click menu for anything that plays ———
  // Cards, rows, chips, slots, Up Next, VOD browser, playlists: play, queue,
  // add to a playlist, watch later, favorite, follow, VODs of the channel,
  // copy. Editable fields keep the normal menu.
  let deckCtxEl = null;
  // The body-level menu is an extension of the preview it was opened from.
  // Keep that relationship across pointer travel, submenus and dismissal.
  function deckCtxPreviewOwner(menu=deckCtxEl) {
    const owner=menu?._previewOwner;
    return menu?.isConnected&&owner?.isConnected&&owner.classList.contains('show')?owner:null;
  }
  function deckCtxPreviewFocus(menu) {
    const owner=menu?._previewOwner;if(!owner?.isConnected||!owner.classList.contains('show'))return;
    const original=menu._previewTarget;
    let target=original?.closest?.('button,[tabindex]');
    if(!target?.isConnected||!owner.contains(target)){
      const row=Array.from(owner.querySelectorAll('.section-preview-row')).find(el=>el.dataset.url===menu._url);
      target=row?.querySelector('.section-preview-play')||owner.querySelector('.section-preview-items,.deck-tip-pin');
    }
    target?.focus({preventScroll:true});
  }
  function deckCtxClose() {
    const menu=deckCtxEl,restore=deckCtxPreviewOwner(menu)&&(menu.contains(document.activeElement)||document.activeElement===document.body);
    deckCtxEl=null;
    try { const sub = menu && menu.querySelector(':scope > .ctx-submenu'); if (sub && typeof sub._closeNow === 'function') sub._closeNow(); if (menu && menu._offKey) menu._offKey(); if (menu) menu.remove();if(restore)deckCtxPreviewFocus(menu); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:311', e); }
  }
  function deckCtxTarget(t, x, y) {
    if (!t || !t.closest) return null;
    // Right-clicks on a slot's edge can report the grid container as the
    // target: use the slot under the pointer instead.
    let frame = t.closest('.screen-frame');
    if (!frame && t.closest('.players') && x != null) {
      try {
        frame = Array.from(document.querySelectorAll('.screen-frame')).find((el) => {
          const r = el.getBoundingClientRect();
          return r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        }) || null;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:323', e); }
    }
    if (frame && !t.closest('.slot-popup')) {
      const i = +(frame.getAttribute('data-slot') || -1);
      const s = (i >= 0 && slots[i]) || null;
      if (s && s.url) return { url: s.url, title: s.label || '', slot: i };
      // Video wall mirrors without local slots: fall back to the mirrored state.
      try {
        const w = DECK25.lastWallState && DECK25.lastWallState.slots;
        const wu = w && w[i] && w[i].url;
        if (wu) return { url: wu, title: (w[i] && w[i].label) || '', slot: i };
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:334', e); }
      return null;
    }
    const row = t.closest('.queue-item');
    if (row && queueList && queueList.contains(row)) {
      const idx = Array.from(deckQueueRows()).indexOf(row);
      const it = ytQueue[idx];
      return it ? { url: it.url, title: it.label || '', queueIdx: idx } : null;
    }
    const el = t.closest('[data-tip-url], [data-drag-url], .chip[data-url], button[data-url], [data-pl-item]');
    if (!el) return null;
    const url = el.getAttribute('data-tip-url') || el.getAttribute('data-drag-url') || el.getAttribute('data-url');
    if (!url || !/^(https?:|blob:|file:)/.test(url)) return null;
    let title = '';
    try { title = deckBestLabel(url, ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:348', e); }
    const target={ url, title: title === url ? '' : title, plName: el.getAttribute('data-pl-name') || null, plIdx: el.hasAttribute('data-pl-item') ? +el.getAttribute('data-pl-item') : null };
    const owner=t.closest('#deckFloatTip.show');if(owner){target.previewOwner=owner;target.previewTarget=t;}
    return target;
  }
  function deckCtxHeadFill(head, url, shownName) {
    if (!head) return;
    const plat = typeof deckPlatOf === 'function' ? deckPlatOf(url) : '';
    const parsed = (function() { try { return parseUrl(String(url || '')) || {}; } catch (e) { return {}; } })();
    const vinfo = (function() { try { return (typeof deckVinfoGet === 'function' ? deckVinfoGet(url) : {}) || {}; } catch (e) { return {}; } })();
    let avUrl = url;
    try {
      const hasDirectAv = typeof avatarCacheGet === 'function' && !!avatarCacheGet(url);
      if (!hasDirectAv && parsed.kind === 'youtube' && vinfo.channelId) {
        avUrl = 'https://www.youtube.com/channel/' + vinfo.channelId;
      }
    } catch (e) {}
    let idHtml = '';
    if (plat && typeof deckAvatarTag === 'function') {
      try {
        idHtml = deckAvatarTag(avUrl, 22) || '';
        if (idHtml && typeof deckAvHasPlat === 'function' && !deckAvHasPlat(idHtml)) {
          idHtml += (typeof deckSiteIcon === 'function' ? deckSiteIcon(url, parsed.kind || '', 'dk-plat') : '') || deckPlatSvg(plat) || '';
        }
      } catch (e) { idHtml = ''; }
    }
    if (!idHtml) {
      try { idHtml = (typeof deckSiteIcon === 'function' ? deckSiteIcon(url, parsed.kind || '', 'dk-plat') : '') || deckPlatSvg(plat) || ''; } catch (e) { idHtml = ''; }
    }
    let thumb = '';
    try { thumb = (typeof deckTipThumb === 'function' ? deckTipThumb(url) : '') || vinfo.thumb || ''; } catch (e) { thumb = ''; }
    try {
      const cachedAv = (typeof avatarCacheGet === 'function' ? (avatarCacheGet(avUrl) || avatarCacheGet(url)) : '') || '';
      if (thumb && cachedAv && thumb === cachedAv) thumb = '';
    } catch (e) {}
    const thumbHtml = thumb ? '<img class="ctx-thumb" src="' + escHtml(thumb) + '" alt="" loading="lazy">' : '';
    head.innerHTML = idHtml + thumbHtml + '<span class="ctx-title"></span>';
    const img = head.querySelector('img.ctx-thumb');
    if (img) img.addEventListener('error', () => { if (img.isConnected) img.remove(); }, { once: true });
    const span = head.querySelector('.ctx-title');
    if (span) span.textContent = String(shownName || '').slice(0, 70);
  }
  function deckCtxOpen(x, y, tg) {
    deckCtxClose();
    const m = document.createElement('div');
    m.className = 'deck-ctx-menu';
    m.setAttribute('role', 'menu');
    m.tabIndex = -1;
    const onCtxKey = (e) => {
      if (!m.isConnected) { window.removeEventListener('keydown', onCtxKey, true); return; }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'ArrowRight', 'ArrowLeft', 'Enter'].includes(e.key)) return;
      const activeSub = m.querySelector(':scope > .ctx-submenu');
      if (activeSub && activeSub.contains(document.activeElement)) {
        const subItems = Array.from(activeSub.querySelectorAll('.ctx-item:not(:disabled)'));
        if (e.key === 'ArrowLeft') {
          e.preventDefault(); e.stopImmediatePropagation();
          const anc = activeSub._anchor;
          if (typeof activeSub._closeNow === 'function') activeSub._closeNow();
          try { anc?.focus({ preventScroll: true }); } catch (_e) { deckDebugCatch('40-icons-context-follow', _e); }
          return;
        }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) && subItems.length) {
          e.preventDefault(); e.stopImmediatePropagation();
          const sIdx = subItems.indexOf(document.activeElement);
          let next = 0;
          if (e.key === 'ArrowDown') next = sIdx < 0 ? 0 : (sIdx + 1) % subItems.length;
          else if (e.key === 'ArrowUp') next = sIdx <= 0 ? subItems.length - 1 : sIdx - 1;
          else if (e.key === 'End') next = subItems.length - 1;
          subItems[next]?.focus({ preventScroll: true });
          return;
        }
        return;
      }
      const items = Array.from(m.querySelectorAll(':scope > .ctx-item:not(:disabled)'));
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement);
      if (e.key === 'ArrowRight' || (e.key === 'Enter' && items[idx]?.classList.contains('ctx-sub'))) {
        const cur = items[idx];
        if (cur && cur.classList.contains('ctx-sub')) {
          e.preventDefault(); e.stopImmediatePropagation();
          cur.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
          const sub = m.querySelector(':scope > .ctx-submenu');
          const firstSub = sub && sub.querySelector('.ctx-item:not(:disabled)');
          if (firstSub) {
            if (typeof sub._cancelClose === 'function') sub._cancelClose();
            try { firstSub.focus({ preventScroll: true }); } catch (_e) { deckDebugCatch('40-icons-context-follow', _e); }
          }
        }
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'Enter') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      let next = 0;
      if (e.key === 'ArrowDown') next = idx < 0 ? 0 : (idx + 1) % items.length;
      else if (e.key === 'ArrowUp') next = idx <= 0 ? items.length - 1 : idx - 1;
      else if (e.key === 'End') next = items.length - 1;
      items[next]?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onCtxKey, true);
    m._offKey = () => window.removeEventListener('keydown', onCtxKey, true);
    if(tg.previewOwner?.isConnected&&tg.previewOwner.classList.contains('show')){
      m._previewOwner=tg.previewOwner;m._previewTarget=tg.previewTarget;
      m.classList.add('preview-owned');m.dataset.previewUrl=tg.url;
    }
    const url = tg.url;
    const title = tg.title || deckBestLabel(url, '');
    const ch = deckChannelOf(url);
    const isChannel = (() => { try { const k = (parseUrl(url) || {}).kind; return k === 'twitch' || k === 'kick' || k === 'youtube-channel'; } catch (e) { return false; } })();
    const head = document.createElement('div');
    head.className = 'ctx-head';
    // The name the rest of Deck shows for it (a slot's resolved title first).
    let shownName = '';
    try { if (tg.slot != null) shownName = slotDisplayLabel(tg.slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:364', e); }
    try {
      if (!shownName || (typeof deckRawName === 'function' && deckRawName(shownName))) {
        const better = deckNameFor(url, title && title !== url ? title : '');
        if (better && (typeof deckRawName !== 'function' || !deckRawName(better))) shownName = better;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:365', e); }
    if (!shownName) shownName = String(title || url);
    deckCtxHeadFill(head, url, shownName);
    m.appendChild(head);
    const add = (icon, label, fn, cls) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ctx-item' + (cls ? ' ' + cls : '');
      b.setAttribute('role', 'menuitem');
      b.innerHTML = deckIcon(icon) + '<span></span>';
      b.querySelector('span').textContent = label;
      b.addEventListener('click', (e) => { e.stopPropagation(); if (!b.classList.contains('ctx-sub')) deckCtxClose(); fn(b); });
      m.appendChild(b);
      return b;
    };
    const sep = () => { const d = document.createElement('div'); d.className = 'ctx-sep'; m.appendChild(d); };
    // A dim hint on the right: a shortcut (for the active slot) or a value.
    const hint = (b, text) => { if (!b || !text) return b; const e = document.createElement('em'); e.textContent = text; b.appendChild(e); return b; };
    const keyOf = (id, si) => { try { if (si !== activeSlot) return ''; const c = deckCurrentCombo(id); return c ? deckComboLabel(c) : ''; } catch (e) { return ''; } };
    if (tg.fromWebsite) {
      if (typeof tg.onOpenHere === 'function') add('globe', 'Open link here', () => tg.onOpenHere());
      if (typeof tg.onPlayHere === 'function') add('play', 'Play in current slot', () => tg.onPlayHere());
      if (typeof deckVisibleEmptySlots === 'function' && typeof deckOpenInEmptySlot === 'function') {
        const empties = deckVisibleEmptySlots();
        if (empties.length) {
          add('grid', 'Open in empty slot (Slot ' + (empties[0] + 1) + ')', () => deckOpenInEmptySlot(url));
        }
      }
      if (Array.isArray(tg.extraItems)) {
        for (const it of tg.extraItems) {
          if (it && it.label && typeof it.run === 'function') add(it.icon || 'copy', it.label, () => it.run());
        }
      }
    } else if (deckWebsiteNorm(url)) {
      add('globe', 'Open in integrated browser', () => deckWebsiteOpen(url, tg.slot ?? activeSlot));
    }
    // Loaded slot: mirror / reload / mute / active / capture / browser / close.
    // (Right-clicks that reach the document — slot chrome, empty areas and
    // native players. Cross-origin embeds swallow the gesture inside the
    // video itself; that's a browser limit, not a Deck gap.)
    if (tg.slot != null) {
      const si = tg.slot;
      const slotTag = 'slot ' + (si + 1);
      const mirBtn = add('grid', 'Play this in another slot', (b) => deckCtxSlotMirror(m, b, url, si), 'ctx-sub');
      mirBtn.addEventListener('mouseenter', () => deckCtxSlotMirror(m, mirBtn, url, si));
      hint(add('refresh', 'Reload ' + slotTag, () => { try { loadUrl(url, si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:392', e); } }), keyOf('retry-slot', si));
      // Labels say what the click will do in the slot's current state.
      const muted = !!(slots[si] && slots[si].muted);
      hint(add('volume', (muted ? 'Unmute ' : 'Mute ') + slotTag, () => { try { toggleMute(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:393', e); } }), keyOf('mute-slot', si));
      if (si !== activeSlot) add('monitor', 'Make ' + slotTag + ' active', () => { try { setActiveSlot(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:394', e); } });
      try { if (typeof deckScreenshot === 'function') hint(add('camera', 'Screenshot ' + slotTag, () => { try { deckScreenshot(si, false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:395', e); } }), keyOf('screenshot', si)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:395', e); }
      add('window', 'Open in browser', () => { try { if (window.deck && window.deck.openExternal) window.deck.openExternal(url); else window.open(url, '_blank'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:396', e); } });
      // Transcription: local files and web videos / streams (212-local-transcription).
      try {
        const dk = window.__deck25 || {}, tk = dk.transcribeSlotKind ? dk.transcribeSlotKind(si) : null;
        if (tk) add('text', 'Transcribe…', () => { try { dk.transcribeSlot(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:transcribe', e); } });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:transcribe-kind', e); }
      sep();
    }
    if (tg.slot == null) {
      // Channels open their videos first; live ones can still play in a slot.
      if (isChannel) add('film', 'Open channel videos…', () => {
        try {
          const c = (typeof vbFromUrl === 'function') ? vbFromUrl(url) : null;
          if (c && typeof deckVodBrowserOpen === 'function') deckVodBrowserOpen({ platform: c.platform, channel: c.channel });
          else if (window.deck && window.deck.openExternal) window.deck.openExternal(url);
          else window.open(url, '_blank');
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:407', e); }
      });
      const hasOpenSlot = (() => {
        for (let n = 0; n < layoutCount; n++) if (!(slots[n] && slots[n].url)) return true;
        return false;
      })();
      if (tg.fromWebsite && typeof deckOpenInNewSlot === 'function') {
        add('grid', 'Open in new slot', () => {
          try { deckOpenInNewSlot(url, { forceNew: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:open-new-slot', e); }
        });
      } else {
        // The picker always exists (busy slots get replaced); when every
        // visible slot is busy, also offer growing the layout.
        const slotBtn = add('play', 'Play in slot…', (b) => deckCtxSlotPick(m, b, url), 'ctx-sub');
        slotBtn.addEventListener('mouseenter', () => deckCtxSlotPick(m, slotBtn, url));
        if (!hasOpenSlot && layoutCount < MAX_SLOTS && typeof deckOpenInNewSlot === 'function') {
          add('grid', 'Open in new slot', () => {
            try { deckOpenInNewSlot(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:open-new-slot', e); }
          });
        }
      }
    }
    const youtubePlaylist = typeof deckYouTubePlaylistId === 'function' && deckYouTubePlaylistId(url);
    if (youtubePlaylist) {
      add('playlist', 'Browse YouTube playlist…', () => deckYouTubePlaylistOpen(url,title));
      add('queue', 'Add playlist to Media queue', () => deckYouTubePlaylistAction(url,'playQueue',title));
      add('folder', 'Add playlist to Media library', () => deckYouTubePlaylistAction(url,'queue',title));
      add('play', 'Play playlist in this slot', () => deckYouTubePlaylistAction(url,'play',title));
      add('download', 'Save as a Deck playlist', () => deckYouTubePlaylistAction(url,'save',title));
      sep();
    }
    // Both Media queue (manual Play Queue) and Media library (sidebar ytQueue)
    // actions are offered side-by-side in the context menu.
    let queueTitle = title;
    try { if (isChannel) queueTitle = deckChannelNoticeIdentity(url).name; } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:416', e); }
    const inPlayQueue = !!(window.DeckPlayQueue && window.DeckPlayQueue.has && window.DeckPlayQueue.has(url));
    if (inPlayQueue) add('queue', 'Remove from Media queue', () => {
      try { window.DeckPlayQueue.remove(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:pq-rm', e); }
    });
    else add('queue', 'Add to Media queue', () => {
      try { window.DeckPlayQueue.add(url, tg.title || queueTitle); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:pq-add', e); }
    });
    const inLibrary = tg.queueIdx != null || deckInQueue(url) >= 0;
    if (inLibrary) add('folder', 'Remove from Library', () => {
      deckQueueRemoveUrl(tg.queueIdx != null && ytQueue[tg.queueIdx] ? ytQueue[tg.queueIdx].url : url, '"' + String(queueTitle).slice(0, 50) + '"');
    });
    else add('folder', 'Add to Library', () => {
      deckQueueReport([deckQueueAddItem(url, tg.title)], '"' + String(queueTitle).slice(0, 50) + '"');
    });
    const plBtn = add('playlist', 'Add to playlist', (b) => deckCtxPlaylists(m, b, url, title), 'ctx-sub');
    plBtn.addEventListener('mouseenter', () => deckCtxPlaylists(m, plBtn, url, title));
    // Watch Later remains a collection of individual videos.
    const inWL = !isChannel && typeof deckWLHas === 'function' && deckWLHas(url);
    if (inWL) add('clock', 'Remove from Watch later', () => { try { deckWLRemove(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:wlr', e); } });
    else if (!isChannel) add('clock', 'Watch later', () => {
      // Detached windows don't own Watch Later: forward, main applies.
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
        try { deckPanelRemote({ type: 'watchlater-add', url, title, kind: ((parseUrl(url) || {}).kind) || '' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:425', e); }
        try { deckSecondarySay('Sent to Watch Later on the main window.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:426', e); }
        return;
      }
      try { deckWLAdd(url, title, ((parseUrl(url) || {}).kind) || ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:429', e); }
    });
    if (!isChannel) {
      if (typeof deckWatchToggle === 'function') {
        const isDone = typeof deckIsWatched === 'function' && deckIsWatched(url);
        const actual = typeof deckWatchActualProgress === 'function' ? deckWatchActualProgress(url) : { pct: 0 };
        const wLabel = isDone
          ? (actual.pct > 0 ? 'Restore actual watch time' : 'Mark as unwatched')
          : 'Mark as fully watched';
        const wHint = isDone
          ? (actual.pct > 0 ? actual.pct + '%' : '0%')
          : (actual.pct > 0 ? actual.pct + '% → 100%' : '100%');
        const wb = hint(add('check', wLabel, () => deckWatchToggle(url, title)), wHint);
        wb.title = isDone
          ? (actual.pct > 0 ? 'Toggle back from fully watched to actual calculated watch time (' + actual.pct + '%)' : 'Unmark as watched')
          : 'Mark as fully watched (preserves actual watch time so you can toggle back)';
      }
      const ov = deckFinishOverride(url);
      const fb = hint(add('eye', 'Mark as watched at…', () => deckFinishPrompt(url, title)), ov != null ? ov + '%' : deckWatchedPct() + '%');
      fb.title = ov != null ? 'Counts as watched at ' + ov + '% (set for this item)' : 'Counts as watched at ' + deckWatchedPct() + '% (the default) — set a different point for this item';
    }
    // Prefer a real channel name: ch.name can be a raw channel id
    // (UC…) when the URL carries no label — fall back to the item title.
    // Never an id or URL ("LIVE · UC7V…", "jfKfPfyJRdk"): the channel's
    // name, else the plain word "channel".
    const browseName = (() => {
      const kind = ((parseUrl(url) || {}).kind) || '';
      const known = deckChanNameFor(url);
      if (known) return known;
      const clean = (s) => String(s || '').replace(/^\d+\.\s*/, '').replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, '').replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, '').trim();
      const n = clean(ch && ch.name);
      if (n && !/^(?:from your library|same channel|channel you watch|youtube|twitch|kick|unknown)$/i.test(n) && !deckRawName(n, kind)) return n;
      return '';
    })();
    // Favorites: a video with a derivable channel gets TWO toggles — the
    // video itself plus its channel. A channel target keeps a single
    // channel toggle. A slot video with no derivable channel (local file,
    // spotify, unmapped clip) keeps the single video toggle; other
    // targets with no derivable channel keep none (today's behavior).
    // Every target funnels through here (slots, queue, fav/recent chips,
    // Up Next rows, VOD browser cards, playlists, history rows), so the
    // pair appears wherever a channel is derivable.
    const favKindOf = (u) => { try { return ((parseUrl(u) || {}).kind || '').split('-')[0]; } catch (e) { return ''; } };
    const favToggle = (furl, flabel, fkind) => {
      // Detached windows don't own favorites: forward, main applies.
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
        try { deckPanelRemote({ type: 'fav-toggle', url: furl, title: flabel || furl, kind: fkind || '' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:461', e); }
        try { deckSecondarySay('★ favorites updated on the main window.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:462', e); }
        return;
      }
      try { toggleFavorite({ url: furl, label: flabel || furl, kind: fkind || '' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:465', e); }
      try { if (typeof tg.onFavoriteChange === 'function') tg.onFavoriteChange(); } catch (_) {}
    };
    // Already a favorite (the row offers "Remove…"): show the ★ filled.
    const starOn = (b, on) => { try { if (on) b.querySelector('.dk-ic').classList.add('dk-ic-fill'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:468', e); } return b; };
    const favFail = (msg) => {
      try { errorLine.textContent = msg; } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:470', e); }
      try { if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) deckSecondarySay(msg); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:471', e); }
    };
    if (isChannel) {
      const fav = (favorites || []).some(f => f.url === url);
      const nm = browseName || 'channel';
      starOn(add('star', fav ? 'Remove channel “' + nm + '” from favorites' : 'Favorite channel: ' + nm, () => {
        favToggle(url, title || url, favKindOf(url));
      }), fav);
    } else {
      const cf = deckFavChannelFor(url);
      if (tg.slot != null || cf) {
        const fav = (favorites || []).some(f => f.url === url);
        starOn(add('star', fav ? 'Remove video from favorites' : 'Add video to favorites', () => {
          favToggle(url, title || url, favKindOf(url));
        }), fav);
      }
      if (cf) {
        const chanFav = cf.url && (favorites || []).some(f => f.url === cf.url);
        const nm = cf.label || 'channel';
        const chanLabel = nm === 'channel'
          ? (chanFav ? 'Remove this channel from favorites' : 'Favorite this channel')
          : (chanFav ? 'Remove channel “' + nm + '” from favorites' : 'Favorite channel: ' + nm);
        const chanBtn = add('star', chanLabel, async () => {
          try {
            let target = cf;
            if (target.pending) {
              // The video's channel is not known yet: resolve it on click
              // (the same read the follow flow uses), then toggle.
              favFail('Finding the channel…');
              try { const f = (typeof deckVinfoFetch === 'function') ? deckVinfoFetch(target.pending) : null; if (f && f.then) await f; } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:497', e); }
              target = deckFavChannelFor(url);
              if (!target || !target.url) { favFail('Could not find the channel of that video.'); return; }
            }
            favToggle(target.url, target.label, target.kind);
          } catch (e) { favFail('Could not find the channel of that video.'); }
        });
        starOn(chanBtn, chanFav);
      }
    }
    if (ch) {
      if (ch.platform === 'youtube') add('playlist', 'Browse channel playlists…', () => {
        const channel = vbFromUrl(url); if(channel) deckVodBrowserOpen({platform:'youtube',channel:channel.channel,tab:'playlists'});
      });
      sep();
      const P = PLAT_NAME[ch.platform];
      if (ch.platform !== 'dgg') {
        const folLbl = (ch.platform === 'youtube' ? 'Subscribe / unsubscribe' : 'Follow / unfollow') + ' on ' + P + '…';
        add(ch.platform === 'youtube' ? 'bell' : 'follow', typeof deckFollowMenuLabel === 'function' ? deckFollowMenuLabel(url, folLbl) : folLbl, () => deckFollowFlow(url));
      }
      // browseName (hoisted above the favorites rows) is reused here.
      if (ch.platform !== 'dgg') {
        add('film', 'Browse ' + (browseName ? browseName + '’s' : 'channel') + ' videos…', () => {
          const c = vbFromUrl(url);
          if (c) deckVodBrowserOpen({ platform: c.platform, channel: c.channel });
        });
      }
      try {
        if (typeof deckBlockToggle === 'function' && typeof deckIsChanBlocked === 'function') {
          const ref = ch.channel || ch.name;
          const off = deckIsChanBlocked(ref);
          add('x', (off ? 'Unblock ' : 'Block ') + (browseName || 'channel') + (off ? '' : ' (hide everywhere)'), () => deckBlockToggle(ref, browseName || ref));
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:527', e); }
    }
    try {
      if (typeof deckBlockVideoToggle === 'function' && typeof deckBlockedVideo === 'function' && url && !/^(file:|[a-z]:[\\/])/i.test(String(url)) && !(function() { try { return !!DECK_CHANNEL_KINDS[(parseUrl(url) || {}).kind]; } catch (e) { return false; } })() && shownName && shownName !== url && !/^https?:\/\//i.test(shownName) && !/^(LIVE · )?(video|YouTube video|YouTube channel)$/i.test(shownName)) {
        const vlabel = shownName.slice(0, 40);
        const off = deckBlockedVideo({ url, title });
        add('x', (off ? 'Unblock ' : 'Block ') + '“' + vlabel + '”' + (off ? '' : ' (hide everywhere)'), () => deckBlockVideoToggle(url, title, vlabel));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:535', e); }
    if (tg.plName != null && tg.plIdx != null) add('trash', 'Remove from “' + tg.plName + '”', () => { deckPlRemoveAt(tg.plName, tg.plIdx); });
    sep();
    if (tg.fromWebsite) {
      add('window', 'Open in browser', () => { try { if (window.deck && window.deck.openExternal) window.deck.openExternal(url); else window.open(url, '_blank'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:ext-web', e); } });
    }
    add('link', 'Copy link', () => deckCopyUrl(url));
    if (title && title !== url) add('copy', 'Copy title', () => deckCopyUrl(title));
    // Closing is destructive: last, on its own.
    if (tg.slot != null) {
      const si = tg.slot;
      sep();
      const cs = hint(add('x', 'Close slot ' + (si + 1), () => { try { closeSlot(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:544', e); } }, 'ctx-danger'), keyOf('close-slot', si));
      const csSep = cs.previousElementSibling;
      // Later parts append their own rows: keep Close at the very end.
      queueMicrotask(() => { try { if (m.isConnected && m.lastElementChild !== cs) { m.appendChild(csSep); m.appendChild(cs); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:547', e); } });
    }
    document.body.appendChild(m);
    const place = () => {
      if (!m.isConnected) return;
      const r = m.getBoundingClientRect();
      const natural = m.scrollHeight || r.height;
      const vw = window.innerWidth, vh = window.innerHeight, gap = 8;
      // Keep the corner nearest the pointer on the pointer, like a native
      // menu: flip left/up instead of sliding a tall menu far from the click.
      m.style.maxHeight = '';
      const width = Math.min(r.width, vw - gap * 2);
      const left = x + width + gap <= vw ? x : Math.max(gap, x - width);
      const spaceBelow = vh - y - gap, spaceAbove = y - gap;
      let top = y, maxH = 0;
      if (natural > spaceBelow) {
        if (natural <= spaceAbove) top = y - natural;
        else if (spaceAbove > spaceBelow) { maxH = spaceAbove; top = y - maxH; }
        else { maxH = spaceBelow; top = y; }
      }
      if (maxH > 0) m.style.maxHeight = Math.max(120, maxH) + 'px';
      m.style.left = Math.max(gap, Math.min(left, vw - width - gap)) + 'px';
      m.style.top = Math.max(gap, Math.min(top, vh - gap - Math.min(natural, maxH || natural))) + 'px';
    };
    place();
    try { m.focus({ preventScroll: true }); } catch (e) {}
    // Late rows (AI, plugins) grow the menu after this module builds it.
    requestAnimationFrame(place);
    deckCtxEl = m;
    m._openedAt = performance.now();
    m._openedEpoch = Date.now();
    m._url = url || null;
    try {
      const ae = deckCtxLastTarget;
      if (ae && ae.getBoundingClientRect) { const r = ae.getBoundingClientRect(); m._arect = { x: r.left, y: r.top }; }
    } catch (err) { m._arect = null; }
  }
  // Submenus are fixed to the window (not the menu), so a long menu can
  // scroll without clipping them; they open beside the row that spawned them.
  function deckCtxPlaceSub(menu, anchor, sub) {
    const ar = anchor.getBoundingClientRect();
    const mr = menu.getBoundingClientRect();
    sub.style.position = 'fixed';
    const sw = sub.offsetWidth || 220;
    sub.style.left = (mr.right + sw < window.innerWidth - 4 ? mr.right : Math.max(4, mr.left - sw)) + 'px';
    sub.style.top = Math.max(8, Math.min(ar.top, window.innerHeight - sub.offsetHeight - 8)) + 'px';
  }
  // One submenu at a time, owned by the row that opened it: hovering/focusing a
  // different row, scrolling, resizing, or blurring closes it immediately (0 ms);
  // leaving the anchor/submenu closes it after a brief 70 ms grace.
  function deckCtxSubFor(menu, anchor) {
    const cur = menu.querySelector(':scope > .ctx-submenu');
    if (cur && cur._anchor === anchor) {
      if (typeof cur._cancelClose === 'function') cur._cancelClose();
      return null;
    }
    if (cur) {
      if (typeof cur._closeNow === 'function') cur._closeNow();
      else cur.remove();
    }
    const sub = document.createElement('div');
    sub.className = 'deck-ctx-menu ctx-submenu';
    sub.setAttribute('role', 'menu');
    sub._anchor = anchor;
    let closeTimer = null;
    const cancelClose = () => { if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; } };
    const pointInRect = (x, y, r, pad) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
    const isOtherMenuRow = (t) => {
      const row = t && t.closest ? t.closest('.ctx-item') : null;
      return !!(row && menu.contains(row) && row !== anchor && !sub.contains(row));
    };
    const inBridge = (x, y) => {
      const ar = anchor.getBoundingClientRect();
      const sr = sub.getBoundingClientRect();
      const bx1 = Math.min(ar.right, sr.left) - 4;
      const bx2 = Math.max(ar.left, sr.right) + 4;
      const by1 = Math.min(ar.top, sr.top) - 8;
      const by2 = Math.max(ar.bottom, sr.bottom) + 8;
      return x >= bx1 && x <= bx2 && y >= by1 && y <= by2;
    };
    const onMenuOver = (e) => {
      if (!sub.isConnected) { cleanup(); return; }
      const t = e.target;
      if (t && (anchor.contains(t) || sub.contains(t))) { cancelClose(); return; }
      if (isOtherMenuRow(t)) { closeNow(); return; }
    };
    const onMenuFocusIn = (e) => {
      if (!sub.isConnected) { cleanup(); return; }
      const t = e.target;
      if (t && (anchor.contains(t) || sub.contains(t))) { cancelClose(); return; }
      if (isOtherMenuRow(t)) closeNow();
    };
    const onSubKey = (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        closeNow();
        try { anchor.focus({ preventScroll: true }); } catch (_e) { deckDebugCatch('40-icons-context-follow', _e); }
      }
    };
    const onDocMove = (e) => {
      if (!sub.isConnected) { cleanup(); return; }
      const t = e.target;
      if (t && (anchor.contains(t) || sub.contains(t))) { cancelClose(); return; }
      if (isOtherMenuRow(t)) { closeNow(); return; }
      const ar = anchor.getBoundingClientRect();
      const sr = sub.getBoundingClientRect();
      if (pointInRect(e.clientX, e.clientY, ar, 4) || pointInRect(e.clientX, e.clientY, sr, 4) || inBridge(e.clientX, e.clientY)) { cancelClose(); return; }
      scheduleClose(70);
    };
    const scheduleClose = (ms = 70) => {
      if (closeTimer) return;
      closeTimer = setTimeout(() => {
        closeTimer = null;
        if (!sub.isConnected) { cleanup(); return; }
        if (!anchor.matches(':hover') && !sub.matches(':hover')) closeNow();
      }, ms);
    };
    const onLeave = () => scheduleClose(70);
    const onEnter = () => cancelClose();
    const cleanup = () => {
      cancelClose();
      menu.removeEventListener('mouseover', onMenuOver);
      menu.removeEventListener('focusin', onMenuFocusIn);
      menu.removeEventListener('scroll', closeNow);
      menu.removeEventListener('mouseleave', onLeave);
      anchor.removeEventListener('mouseleave', onLeave);
      anchor.removeEventListener('mouseenter', onEnter);
      sub.removeEventListener('mouseleave', onLeave);
      sub.removeEventListener('mouseenter', onEnter);
      sub.removeEventListener('keydown', onSubKey);
      document.removeEventListener('pointermove', onDocMove, true);
      window.removeEventListener('blur', closeNow);
      window.removeEventListener('resize', closeNow);
    };
    const closeNow = () => {
      cleanup();
      if (sub.isConnected) sub.remove();
    };
    sub._cancelClose = cancelClose;
    sub._closeNow = closeNow;
    menu.addEventListener('mouseover', onMenuOver);
    menu.addEventListener('focusin', onMenuFocusIn);
    menu.addEventListener('scroll', closeNow, { passive: true });
    menu.addEventListener('mouseleave', onLeave);
    anchor.addEventListener('mouseleave', onLeave);
    anchor.addEventListener('mouseenter', onEnter);
    sub.addEventListener('mouseleave', onLeave);
    sub.addEventListener('mouseenter', onEnter);
    sub.addEventListener('keydown', onSubKey);
    document.addEventListener('pointermove', onDocMove, true);
    window.addEventListener('blur', closeNow);
    window.addEventListener('resize', closeNow);
    return sub;
  }
  // Slot right-click ▸ "Play this in another slot": every remaining slot,
  // empty or busy (busy ones get replaced). This moves the stream: the
  // source slot is closed once the destination takes it.
  // Play in slot → submenu with exactly the slots in the current layout,
  // each marked busy (what plays) or empty.
  function deckCtxSlotPick(menu, anchor, url) {
    let sub = deckCtxSubFor(menu, anchor);
    if (!sub) return;
    for (let n = 0; n < layoutCount; n++) {
      const busy = !!(slots[n] && slots[n].url);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ctx-item';
      b.innerHTML = deckIcon(busy ? 'sync' : 'grid') + '<span></span><em>' + (busy ? 'busy' : 'empty') + '</em>';
      try {
        b.querySelector('span').textContent = 'Slot ' + (n + 1) + (busy ? ' · ' + String(slots[n].label || slots[n].kind || '').slice(0, 28) : '') + (n === activeSlot ? ' (active)' : '');
      } catch (e) { b.querySelector('span').textContent = 'Slot ' + (n + 1); }
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        deckCtxClose();
        try { setActiveSlot(n); } catch (err) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:601', err); }
        try { input.value = url; loadUrl(url, n); } catch (err) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:602', err); }
      });
      sub.appendChild(b);
    }
    menu.appendChild(sub);
    deckCtxPlaceSub(menu, anchor, sub);
  }
  function deckCtxSlotMirror(menu, anchor, url, fromSlot) {
    let sub = deckCtxSubFor(menu, anchor);
    if (!sub) return;
    for (let n = 0; n < MAX_SLOTS; n++) {
      if (n === fromSlot) continue;
      const busy = !!(slots[n] && slots[n].url);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ctx-item';
      b.innerHTML = deckIcon(busy ? 'sync' : 'grid') + '<span></span><em>' + (busy ? 'busy' : 'empty') + '</em>';
      try {
        b.querySelector('span').textContent = 'Slot ' + (n + 1) + (busy ? ' · ' + String(slots[n].label || slots[n].kind || '').slice(0, 28) : '');
      } catch (e) { b.querySelector('span').textContent = 'Slot ' + (n + 1); }
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        deckCtxClose();
        // Expand layout if moving into a slot beyond current layoutCount (even if layoutAutoFit is off).
        if (n >= layoutCount) {
          try { if (typeof deckReserveSlot === 'function') deckReserveSlot(n); } catch (_e) { deckDebugCatch('40-icons-context-follow', _e); }
          layoutCount = Math.max(layoutCount, (typeof layoutAutoFit !== 'undefined' && layoutAutoFit && typeof minimalLayoutFor === 'function') ? minimalLayoutFor(n + 1) : (n + 1));
          try { applyLayout(); } catch (_e) { deckDebugCatch('40-icons-context-follow', _e); }
        }
        // Active slot first: it keeps auto-fit from shrinking the grown grid
        // back before the load lands (same order as queue drag-to-slot).
        try { setActiveSlot(n); } catch (err) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:626', err); }
        try { loadUrl(url, n); } catch (err) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:627', err); }
        // Move, not copy: the source slot is released once the new slot
        // takes the stream (closeSlot saves resume and stays undoable).
        try { if (fromSlot !== n && slots[fromSlot] && slots[fromSlot].url === url) closeSlot(fromSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:630', err); }
      });
      sub.appendChild(b);
    }
    menu.appendChild(sub);
    deckCtxPlaceSub(menu, anchor, sub);
  }
  function deckCtxPlIndex(name, url) {
    const list = deckPlaylists[name] || [];
    let c = url;
    try { c = deckCanonUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:plc', e); }
    return list.findIndex((it) => { if (it.url === url) return true; try { return deckCanonUrl(it.url) === c; } catch (e) { return false; } });
  }
  function deckCtxPlaylists(menu, anchor, url, title) {
    let sub = deckCtxSubFor(menu, anchor);
    if (!sub) return;
    const names = Object.keys(deckPlaylists).sort((a, b) => a.localeCompare(b));
    names.forEach((n) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ctx-item';
      // In it already: ✓, and the click takes it out again.
      const at = deckCtxPlIndex(n, url);
      const has = at >= 0;
      b.innerHTML = deckIcon(has ? 'check' : 'playlist') + '<span></span><em>' + (has ? 'remove' : deckPlaylists[n].length) + '</em>';
      b.querySelector('span').textContent = n;
      b.title = has ? 'In “' + n + '” — click to remove it' : 'Add to “' + n + '” (' + deckPlaylists[n].length + ' items)';
      if (has) b.classList.add('ctx-on');
      b.addEventListener('click', (e) => {
        e.stopPropagation(); deckCtxClose();
        const i = deckCtxPlIndex(n, url);
        if (i >= 0) deckPlRemoveAt(n, i); else deckPlAddItems(n, [{ url, label: title }]);
      });
      sub.appendChild(b);
    });
    const nb = document.createElement('button');
    nb.type = 'button'; nb.className = 'ctx-item';
    nb.innerHTML = deckIcon('plus') + '<span>New playlist…</span>';
    nb.addEventListener('click', async (e) => {
      e.stopPropagation(); deckCtxClose();
      const name = await deckPlAskName('');
      if (name) deckPlAddItems(name, [{ url, label: title }]);
    });
    sub.appendChild(nb);
    menu.appendChild(sub);
    deckCtxPlaceSub(menu, anchor, sub);
  }
  // What was right-clicked, for every menu (this one and the custom menus
  // other modules open into deckCtxEl). Window capture runs before them all.
  let deckCtxLastTarget = null;
  window.addEventListener('contextmenu', (e) => { deckCtxLastTarget = e.target; }, true);
  document.addEventListener('contextmenu', (e) => {
    try {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) return;
      const tg = deckCtxTarget(e.target, e.clientX, e.clientY);
      if (!tg) return;
      e.preventDefault();
      e.stopImmediatePropagation();   // replaces the older copy-only menu
      deckCtxOpen(e.clientX, e.clientY, tg);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:675', err); }
  }, true);
  // Right-click inside a slot's embedded player (forwarded by the main
  // process — those clicks never reach this DOM): same slot menu, anywhere
  // in the slot, not just on its border.
  try {
    if (window.deck && window.deck.onFrameCtx) window.deck.onFrameCtx((d) => {
      try {
        let x = +d.x || 0, y = +d.y || 0;
        if (!d.absolute && d.guestId != null) {
          const wv = Array.from(document.querySelectorAll('webview')).find((w) => { try { return w.getWebContentsId() === d.guestId; } catch (e) { return false; } });
          if (!wv) return;
          const r = wv.getBoundingClientRect();
          x += r.left; y += r.top;
        }
        if (d.link && /^https?:\/\//i.test(d.link) && typeof deckLinkMenuOpen === 'function') {
          deckLinkMenuOpen({
            x, y,
            url: d.link,
            label: String(d.linkText || d.link).trim(),
            source: d.source || 'chat'
          });
          return;
        }
        const frame = Array.from(document.querySelectorAll('.screen-frame')).find((el) => {
          const r = el.getBoundingClientRect();
          return r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        });
        if (!frame) return;
        const tg = deckCtxTarget(frame, x, y);
        if (tg) { deckCtxOpen(x, y, tg); if (deckCtxEl) { deckCtxEl._anchor = frame; try { const fr = frame.getBoundingClientRect(); deckCtxEl._arect = { x: fr.left, y: fr.top }; } catch (e2) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:696', e2); } } }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:697', e); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:699', e); }
  document.addEventListener('mousedown', (e) => { if (deckCtxEl && !deckCtxEl.contains(e.target)) deckCtxClose(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') deckCtxClose(); });
  // Leaving Deck closes the menu — but an embed inside Deck taking focus
  // (a live player or chat iframe autofocusing, a hover preview) also blurs
  // the window, and used to shut the menu right after it opened. Clicks that
  // land inside an embed never reach this DOM (no mousedown/focusin here —
  // only window blur fires), so a focus jump into one past the grace window
  // is treated as the user left-clicking into it, and the menu closes like
  // a native one.
  window.addEventListener('blur', () => {
    setTimeout(() => {
      try {
        const ae = document.activeElement;
        if (ae && /^(IFRAME|WEBVIEW)$/.test(ae.tagName) && document.hasFocus() &&
          deckCtxEl && performance.now() - (deckCtxEl._openedAt || 0) <= 800) return;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:715', e); }
      deckCtxClose();
    }, 0);
  });
  // Scroll-to-close only answers the user scrolling (wheel, keys, dragging a
  // scrollbar), never a list re-rendering or a layout shift under the menu.
  let deckCtxUserScrollAt = 0;
  const deckCtxMarkScroll = () => { deckCtxUserScrollAt = performance.now(); };
  document.addEventListener('wheel', deckCtxMarkScroll, { capture: true, passive: true });
  document.addEventListener('keydown', (e) => { if (/^(Arrow|Page|Home|End| )/.test(e.key)) deckCtxMarkScroll(); }, true);
  document.addEventListener('pointerdown', deckCtxMarkScroll, true);
  // The right-click itself can scroll a list (focusing a half-hidden row): ignore
  // scrolls in the first moments after opening.
  // Only a scroll that moves what was right-clicked closes the menu: a live
  // chat auto-scrolling (or any other list elsewhere) fires scroll events
  // every few hundred ms and used to shut the menu as soon as it opened.
  // Lists also re-render under an open menu (the favorites live-badge poll
  // rebuilds every row), detaching the recorded anchor: re-resolve it by URL
  // so an unrelated scroll doesn't kill the menu. And re-renders, focus
  // scrolls and layout shifts fire scroll events without the item visibly
  // moving — only close when an affected item actually moved on screen.
  // Anchors that can't be re-resolved keep the old behavior (close).
  const deckCtxUrlSel = (u) => { try { return '[data-url="' + CSS.escape(String(u)) + '"]'; } catch (e) { return '[data-url="' + String(u).replace(/"/g, '') + '"]'; } };
  const deckCtxSamePos = (n, r0) => {
    try {
      if (!n || !n.getBoundingClientRect || !r0) return false;
      const r = n.getBoundingClientRect();
      return Math.abs(r.left - r0.x) <= 3 && Math.abs(r.top - r0.y) <= 3;
    } catch (e) { return false; }
  };
  document.addEventListener('scroll', (e) => {
    if (!deckCtxEl || deckCtxEl.contains(e.target) || performance.now() - (deckCtxEl._openedAt || 0) <= 250) return;
    if (performance.now() - deckCtxUserScrollAt > 500) return;
    const t = e.target;
    let nodes = [];
    const a = deckCtxEl._anchor;
    if (a && a.isConnected) nodes = [a];
    else if (deckCtxEl._url) { try { nodes = Array.from(document.querySelectorAll(deckCtxUrlSel(deckCtxEl._url))); } catch (err) { nodes = []; } }
    else if (deckCtxLastTarget && deckCtxLastTarget.isConnected) nodes = [deckCtxLastTarget];
    if (!nodes.length) { deckCtxClose(); return; }
    let inTarget = [];
    try { inTarget = nodes.filter((n) => t && t.contains && t.contains(n)); } catch (err) { if (typeof deckWarn === 'function') deckWarn('40-icons-context-follow:756', err); }
    if (!inTarget.length) return;
    const r0 = deckCtxEl._arect;
    if (r0 && inTarget.every((n) => deckCtxSamePos(n, r0))) return;
    deckCtxClose();
  }, true);
