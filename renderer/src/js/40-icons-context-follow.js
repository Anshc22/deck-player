  // ——— Icons ———
  // Small line icons (24px grid, stroke = currentColor, so they follow the
  // theme text / accent colours). deckIcon(name) → inline SVG markup.
  const DECK_ICON_PATHS = {
    play: 'M7 4.5v15l12-7.5z',
    queue: 'M3 6h13M3 12h13M3 18h8M18 15v6M15 18h6',
    playlist: 'M3 6h12M3 12h12M3 18h7M17 18.5a2 2 0 1 1-1-1.7V9l5-1.5',
    film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4',
    filter: 'M4 5h16l-6.5 8v6l-3 2v-8z',
    search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4',
    star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z',
    clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3 2',
    follow: 'M15 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 3 17.5V19M9 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM19 8v6M16 11h6',
    unfollow: 'M15 19v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 3 17.5V19M9 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM16 11h6',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    gear: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.1a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    record: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
    camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
    scissors: 'M6 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM6 15.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 8l12 10M8 16L20 6',
    bookmark: 'M6 3h12v18l-6-4-6 4z',
    mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
    calendar: 'M4 5h16v15H4zM4 9h16M8 3v4M16 3v4',
    sparkles: 'M12 3l1.8 4.6L18 9.5l-4.2 1.9L12 16l-1.8-4.6L6 9.5l4.2-1.9zM19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z',
    chat: 'M4 5h16v11H9l-5 4z',
    window: 'M3 5h18v14H3zM3 9h18',
    live: 'M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM8 8a5.5 5.5 0 0 0 0 8M16 8a5.5 5.5 0 0 1 0 8M5 5a9.5 9.5 0 0 0 0 14M19 5a9.5 9.5 0 0 1 0 14',
    zap: 'M13 2L4 14h7l-1 8 9-12h-7z',
    pip: 'M3 5h18v14H3zM12 12h7v5h-7z',
    maximize: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    music: 'M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM9 18V5l11-2v13M20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z',
    login: 'M14 4h5v16h-5M10 8l4 4-4 4M14 12H3',
    logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
    minimize: 'M4 14h6v6M20 10h-6V4M14 10l6-6M4 20l6-6',
    monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
    sync: 'M4 10a8 8 0 0 1 14-4l2 2M20 14a8 8 0 0 1-14 4l-2-2M20 4v4h-4M4 20v-4h4',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    brush: 'M18 3l3 3-9 9-3-3zM9 12l3 3-2 2a3 3 0 0 1-4 0l-.5-.5a3 3 0 0 0-2.5-1c2-1.5 3-2.5 4-4.5z',
    shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
    keyboard: 'M3 6h18v12H3zM7 10h1M11 10h1M15 10h1M7 14h10',
    save: 'M5 3h12l3 3v15H5zM8 3v5h8M8 21v-7h8v7',
    download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
    upload: 'M12 21V9M7 14l5-5 5 5M4 3h16',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
    plus: 'M12 5v14M5 12h14',
    edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
    share: 'M18 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM6 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM18 15a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
    shuffle: 'M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3',
    layout: 'M3 4h18v16H3zM12 4v16M3 12h9',
    mixer: 'M6 3v18M12 3v18M18 3v18M4 8h4M10 15h4M16 10h4',
    focus: 'M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
    pin: 'M12 17v5M8 3h8l-1 5 3 4H6l3-4z',
    chevDown: 'M6 9l6 6 6-6',
    chevRight: 'M9 6l6 6-6 6',
    ban: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM5.6 5.6l12.8 12.8',
    smile: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8M9 9.2v.8M15 9.2v.8',
    globe: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18zM3.6 9h16.8M3.6 15h16.8M12 3c2.4 2.6 3.6 5.6 3.6 9s-1.2 6.4-3.6 9c-2.4-2.6-3.6-5.6-3.6-9S9.6 5.6 12 3z',
    more: 'M4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M10.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M16.8 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0',
    volume: 'M4 9h4l5-4v14l-5-4H4zM17 8a5 5 0 0 1 0 8',
    bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
    info: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v6M12 7.5h.01',
    text: 'M4 6h16M4 12h10M4 18h14',
    wifi: 'M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
    moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
    headphones: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H4zM17 14h3v6h-3z',
    captions: 'M3 5.5h18v13H3zM10.5 10.2a2.2 2.2 0 1 0 0 3.6M17 10.2a2.2 2.2 0 1 0 0 3.6',
    x: 'M6 6l12 12M18 6L6 18',
    thumb: 'M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 3 2l-1 5h5.5a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 17.2 20H7',
    history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
    touch: 'M9 11V5a2 2 0 0 1 4 0v6M13 10a2 2 0 0 1 4 0v2M17 11a2 2 0 0 1 4 0v4a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L5 15a2 2 0 0 1 3.3-2.3L9 14',
    database: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'
  };
  function deckIcon(name, cls) {
    const d = DECK_ICON_PATHS[name];
    if (!d) return '';
    return '<svg class="dk-ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
  }
  // More menu, header, queue tools and Settings sections get icons.
  const DECK_MENU_ICONS = {
    syncToggle: 'sync', queueToggleBtn: 'queue', syncSeekBtn: 'sync', recordSlotBtn: 'record', clipBufferBtn: 'scissors',
    clipSaveBtn: 'save', screenshotBtn: 'camera', recMarkerBtn: 'bookmark', recMarkersBtn: 'bookmark', recAudioBtn: 'mic',
    recSchedBtn: 'calendar', relatedBtn: 'sparkles', wlAddBtn: 'clock', chatAllToggle: 'chat', detachChatBtn: 'window',
    liveDashBtn: 'live', smartLiveBtn: 'zap', queueLiveBtn: 'queue', vodBrowserBtn: 'film', pipBtn: 'pip',
    fullscreenSlotBtn: 'maximize', spotifyLoginBtn: 'login', spotifyLogoutBtn: 'logout', spRemoteToggle: 'music',
    miniToggle: 'minimize', theaterBtn: 'monitor', historyBtn: 'chart', updateBtn: 'refresh', playlistsBtn: 'playlist',
    layoutToggle: 'layout', mixerToggle: 'mixer', focusToggle: 'focus', chatToggle: 'chat', settingsBtn: 'gear', pinToggle: 'pin', moreBtn: 'more',
    queueAddBtn: 'plus', queueClearBtn: 'trash', queueToolsBtn: 'more', favAddBtn: 'star', pasteBtn: 'copy',
    resumeAllBtn: 'play', sleepBtn: 'moon', audioOnlyToggle: 'headphones', wallBtn: 'grid', controlBtn: 'monitor',
    commandsBtn: 'text', shortcutsBtn: 'keyboard', slotTheaterBtn: 'focus', gridHandlesBtn: 'layout', gridResetBtn: 'grid',
    pipChatBtn: 'chat', pipAllBtn: 'pip', pipFollowBtn: 'sync', pipCloseBtn: 'x', historySearchBtn: 'history',
    lfDlBtn: 'download', podBtn: 'headphones', wdBtn: 'monitor', comBtn: 'mic', cbBtn: 'scissors', wallBtn2: 'grid',
    lfContBtn: 'shield', pfDiagBtn: 'copy', pfDiagDlBtn: 'save', pfTqBtn: 'shield', catBtn: 'grid', lgBtn: 'text',
    ewBtn: 'sparkles', hlHiBtn: 'zap', mnBtn: 'bell', evBtn: 'calendar', obsBtn: 'record', lfPrivBtn: 'eye',
    adHistBtn: 'history', dvrBtn: 'clock', hlBtn: 'database', msBtn: 'wifi', tgBtn: 'bookmark', lfOffBtn: 'download',
    prfBtn: 'clock', tnBtn: 'edit',
    aiMenuChapters: 'sparkles', aiMenuRecap: 'sparkles', aiMenuSetup: 'gear', aiMenuSearch: 'search', aiMenuTranscript: 'text', relatedRefresh: 'refresh'
  };
  const DECK_SECTION_ICONS = {
    'general': 'gear', 'updates': 'refresh', 'screenshots': 'camera', 'automation': 'zap', 'playback speed': 'play',
    'playback extras': 'play', 'direct streams': 'wifi', 'notifications': 'bell', 'offline library': 'download', 'integrations': 'share',
    'connect accounts': 'login', 'layout': 'layout', 'library': 'playlist', 'appearance': 'brush', 'reliability': 'shield',
    'hotkeys': 'keyboard', 'backups': 'database', 'shortcuts': 'keyboard',
    'live': 'live', 'ai': 'sparkles', 'video filters': 'filter'
  };
  function deckApplyIcons() {
    try {
      Object.keys(DECK_MENU_ICONS).forEach((id) => {
        const b = document.getElementById(id);
        if (!b || b.querySelector(':scope > .dk-ic')) return;
        b.insertAdjacentHTML('afterbegin', deckIcon(DECK_MENU_ICONS[id]));
        b.classList.add('has-ic');
      });
      document.querySelectorAll('#settingsModal .settings-section').forEach((sec) => {
        if (sec.querySelector('.dk-ic')) return;
        const t = sec.textContent.trim().toLowerCase();
        const k = Object.keys(DECK_SECTION_ICONS).find((x) => t.indexOf(x) === 0);
        if (k) sec.insertAdjacentHTML('afterbegin', deckIcon(DECK_SECTION_ICONS[k]));
      });
    } catch (e) {}
  }
  deckApplyIcons();
  // Some buttons rewrite their own text (toggles): re-add the icon when lost.
  try {
    new MutationObserver(() => { deckApplyIconsSoon(); }).observe(document.getElementById('moreMenu') || document.body, { childList: true, subtree: true, characterData: true });
  } catch (e) {}
  let deckIconT = 0;
  function deckApplyIconsSoon() { clearTimeout(deckIconT); deckIconT = setTimeout(deckApplyIcons, 60); }
  setInterval(deckApplyIcons, 5000);

  // ——— Follow / subscribe on the platform ———
  // YouTube: the YouTube API when your account is connected (Settings →
  // Connect accounts), else the website. Twitch / Kick: the website, in the
  // background, signed in with the same session as Deck's chat panes.
  function deckChannelOf(url) {
    let p = null;
    try { p = parseUrl(String(url || '')); } catch (e) {}
    if (!p) return null;
    if (p.kind === 'twitch' || p.kind === 'twitch-vod' || p.kind === 'twitch-clip') {
      let ch = p.channel;
      try { if (!ch && p.video && deckVodChannel[p.video]) ch = deckVodChannel[p.video]; } catch (e) {}
      return ch ? { platform: 'twitch', channel: ch, name: ch } : null;
    }
    if (p.kind === 'kick' || p.kind === 'kick-vod') return p.channel ? { platform: 'kick', channel: p.channel, name: p.channel } : null;
    if (p.kind === 'youtube-channel') return { platform: 'youtube', channel: p.channelId || ('@' + (p.handle || p.legacy)), name: String(p.label || '').replace(/^YouTube\s*·\s*/, '') };
    if (p.kind === 'youtube' && p.id) {
      const v = deckVinfoGet(url);
      return v.channelId ? { platform: 'youtube', channel: v.channelId, name: v.channel || '', pendingVideo: null } : { platform: 'youtube', channel: '', name: v.channel || '', pendingVideo: url };
    }
    return null;
  }
  const PLAT_NAME = { twitch: 'Twitch', kick: 'Kick', youtube: 'YouTube' };
  async function deckFollowFlow(url) {
    let ch = deckChannelOf(url);
    if (!ch) { errorLine.textContent = 'Follow / subscribe works for YouTube, Twitch and Kick channels and their videos.'; return; }
    if (ch.platform === 'youtube' && !ch.channel && ch.pendingVideo) {
      errorLine.textContent = 'Finding the channel…';
      try { await deckVinfoFetch(ch.pendingVideo); } catch (e) {}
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
    let st = await window.deck.webFollow({ platform: ch.platform, channel: ch.channel, action: 'status' });
    if (st && st.needLogin) {
      const go = await deckConfirm('Sign in to ' + P + '?', 'To ' + verbOn.toLowerCase() + ' channels from Deck, sign in to ' + P + ' once in the window that opens (same sign-in as Deck’s chat). Close that window when you are done.', 'Sign in');
      if (!go) { errorLine.textContent = 'Not signed in to ' + P + ' — nothing changed.'; return; }
      await window.deck.webLogin(ch.platform);
      errorLine.textContent = 'Checking ' + P + ' again…';
      st = await window.deck.webFollow({ platform: ch.platform, channel: ch.channel, action: 'status' });
      if (st && st.needLogin) { errorLine.textContent = 'Still not signed in to ' + P + '.'; return; }
    }
    if (!st || !st.ok) { errorLine.textContent = P + ': ' + ((st && st.error) || 'no answer') ; return; }
    const ok = await deckConfirm((st.following ? verbOff : verbOn) + ' — ' + name + '?',
      st.following ? 'You follow ' + name + ' on ' + P + '.' : 'You do not follow ' + name + ' on ' + P + ' yet.',
      st.following ? verbOff : verbOn);
    if (!ok) { errorLine.textContent = 'Nothing changed.'; return; }
    errorLine.textContent = (st.following ? 'Unfollowing ' : 'Following ') + name + ' on ' + P + '…';
    const r = await window.deck.webFollow({ platform: ch.platform, channel: ch.channel, action: st.following ? 'unfollow' : 'follow' });
    errorLine.textContent = (r && r.ok) ? (r.following ? (ch.platform === 'youtube' ? 'Subscribed to ' : 'Following ') : (ch.platform === 'youtube' ? 'Unsubscribed from ' : 'Unfollowed ')) + name + ' on ' + P + '.'
      : P + ': ' + ((r && r.error) || 'failed');
  }
  // Slot extras "Sub ±" / "Follow ±" and the palette use the same flow.
  deckSlotFollowToggle = function(i) { const s = slots[i]; if (s && s.url) deckFollowFlow(s.url); };
  deckSlotSubToggle = function(i) { const s = slots[i]; if (s && s.url) deckFollowFlow(s.url); };

  // ——— Right-click menu for anything that plays ———
  // Cards, rows, chips, slots, Up Next, VOD browser, playlists: play, queue,
  // add to a playlist, watch later, favorite, follow, VODs of the channel,
  // copy. Editable fields keep the normal menu.
  let deckCtxEl = null;
  function deckCtxClose() { try { if (deckCtxEl) deckCtxEl.remove(); } catch (e) {} deckCtxEl = null; }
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
      } catch (e) {}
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
      } catch (e) {}
      return null;
    }
    const row = t.closest('.queue-item');
    if (row && queueList && queueList.contains(row)) {
      const idx = Array.from(queueList.querySelectorAll('.queue-item')).indexOf(row);
      const it = ytQueue[idx];
      return it ? { url: it.url, title: it.label || '', queueIdx: idx } : null;
    }
    const el = t.closest('[data-tip-url], [data-drag-url], .chip[data-url], button[data-url], [data-pl-item]');
    if (!el) return null;
    const url = el.getAttribute('data-tip-url') || el.getAttribute('data-drag-url') || el.getAttribute('data-url');
    if (!url || !/^(https?:|blob:|file:)/.test(url)) return null;
    let title = '';
    try { title = deckBestLabel(url, ''); } catch (e) {}
    return { url, title: title === url ? '' : title, plName: el.getAttribute('data-pl-name') || null, plIdx: el.hasAttribute('data-pl-item') ? +el.getAttribute('data-pl-item') : null };
  }
  function deckCtxOpen(x, y, tg) {
    deckCtxClose();
    const m = document.createElement('div');
    m.className = 'deck-ctx-menu';
    const url = tg.url;
    const title = tg.title || deckBestLabel(url, '');
    const ch = deckChannelOf(url);
    const isChannel = (() => { try { const k = (parseUrl(url) || {}).kind; return k === 'twitch' || k === 'kick' || k === 'youtube-channel'; } catch (e) { return false; } })();
    const head = document.createElement('div');
    head.className = 'ctx-head';
    head.innerHTML = deckPlatSvg(deckPlatOf(url)) + '<span></span>';
    try {
      head.querySelector('span').textContent = deckNameFor(url, title && title !== url ? title : '').slice(0, 70);
    } catch (e) { head.querySelector('span').textContent = String(title || url).slice(0, 70); }
    m.appendChild(head);
    const add = (icon, label, fn, cls) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ctx-item' + (cls ? ' ' + cls : '');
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
    // Loaded slot: mirror / reload / mute / active / capture / browser / close.
    // (Right-clicks that reach the document — slot chrome, empty areas and
    // native players. Cross-origin embeds swallow the gesture inside the
    // video itself; that's a browser limit, not a Deck gap.)
    if (tg.slot != null) {
      const si = tg.slot;
      const slotTag = 'slot ' + (si + 1);
      const mirBtn = add('grid', 'Play this in another slot', (b) => deckCtxSlotMirror(m, b, url, si), 'ctx-sub');
      mirBtn.addEventListener('mouseenter', () => deckCtxSlotMirror(m, mirBtn, url, si));
      hint(add('refresh', 'Reload ' + slotTag, () => { try { loadUrl(url, si); } catch (e) {} }), keyOf('retry-slot', si));
      hint(add('volume', 'Mute / unmute ' + slotTag, () => { try { toggleMute(si); } catch (e) {} }), keyOf('mute-slot', si));
      add('monitor', 'Make ' + slotTag + ' active', () => { try { setActiveSlot(si); } catch (e) {} });
      try { if (typeof deckScreenshot === 'function') hint(add('camera', 'Screenshot ' + slotTag, () => { try { deckScreenshot(si, false); } catch (e) {} }), keyOf('screenshot', si)); } catch (e) {}
      add('window', 'Open in browser', () => { try { if (window.deck && window.deck.openExternal) window.deck.openExternal(url); else window.open(url, '_blank'); } catch (e) {} });
      sep();
    }
    if (tg.slot == null) add('play', 'Play in slot ' + (activeSlot + 1), () => { input.value = url; loadUrl(url, activeSlot); });
    const empty = (() => { for (let i = 0; i < layoutCount; i++) if (!slots[i]) return i; return -1; })();
    if (tg.slot == null && empty >= 0 && empty !== activeSlot) add('grid', 'Play in empty slot ' + (empty + 1), () => { loadUrl(url, empty); });
    if (tg.queueIdx == null) add('queue', 'Add to Media queue', () => deckQueueReport([deckQueueAddItem(url, tg.title)], '"' + String(title).slice(0, 50) + '"'));
    const plBtn = add('playlist', 'Add to playlist', (b) => deckCtxPlaylists(m, b, url, title), 'ctx-sub');
    plBtn.addEventListener('mouseenter', () => deckCtxPlaylists(m, plBtn, url, title));
    add('clock', 'Watch later', () => {
      // Detached windows don't own Watch Later: forward, main applies.
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
        try { deckPanelRemote({ type: 'watchlater-add', url, title, kind: ((parseUrl(url) || {}).kind) || '' }); } catch (e) {}
        try { deckSecondarySay('Sent to Watch Later on the main window.'); } catch (e) {}
        return;
      }
      try { deckWLAdd(url, title, ((parseUrl(url) || {}).kind) || ''); } catch (e) {}
    });
    if (!isChannel) {
      const ov = deckFinishOverride(url);
      const fb = hint(add('eye', 'Mark as watched at…', () => deckFinishPrompt(url, title)), ov != null ? ov + '%' : deckWatchedPct() + '%');
      fb.title = ov != null ? 'Counts as watched at ' + ov + '% (set for this item)' : 'Counts as watched at ' + deckWatchedPct() + '% (the default) — set a different point for this item';
    }
    if (isChannel || tg.slot != null) {
      const fav = (favorites || []).some(f => f.url === url);
      add('star', fav ? 'Remove from favorites' : 'Add to favorites', () => {
        // Detached windows don't own favorites: forward, main applies.
        if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) {
          try { deckPanelRemote({ type: 'fav-toggle', url, title: title || url, kind: ((parseUrl(url) || {}).kind || '').split('-')[0] }); } catch (e) {}
          try { deckSecondarySay('★ favorites updated on the main window.'); } catch (e) {}
          return;
        }
        try { toggleFavorite({ url, label: title || url, kind: ((parseUrl(url) || {}).kind || '').split('-')[0] }); } catch (e) {}
      });
    }
    if (ch) {
      sep();
      const P = PLAT_NAME[ch.platform];
      add(ch.platform === 'youtube' ? 'bell' : 'follow', (ch.platform === 'youtube' ? 'Subscribe / unsubscribe' : 'Follow / unfollow') + ' on ' + P + '…', () => deckFollowFlow(url));
      // Prefer a real channel name: ch.name can be a raw channel id
      // (UC…) when the URL carries no label — fall back to the item title.
      // Never an id or URL ("LIVE · UC7V…", "jfKfPfyJRdk"): the channel's
      // name, else the plain word "channel".
      const browseName = (() => {
        const kind = ((parseUrl(url) || {}).kind) || '';
        const known = deckChanNameFor(url);
        if (known) return known;
        const clean = (s) => String(s || '').replace(/^\d+\.\s*/, '').replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, '').replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, '').trim();
        const n = clean(ch.name);
        if (n && !deckRawName(n, kind)) return n;
        return '';
      })();
      add('film', 'Browse ' + (browseName ? browseName + '’s' : 'channel') + ' videos…', () => {
        const c = vbFromUrl(url);
        if (c) deckVodBrowserOpen({ platform: c.platform, channel: c.channel });
      });
      try {
        if (typeof deckBlockToggle === 'function' && typeof deckIsChanBlocked === 'function') {
          const ref = ch.channel || ch.name;
          const off = deckIsChanBlocked(ref);
          add('x', (off ? 'Unblock ' : 'Block ') + (browseName || 'channel') + (off ? '' : ' (hide everywhere)'), () => deckBlockToggle(ref, browseName || ref));
        }
      } catch (e) {}
    }
    if (tg.plName != null && tg.plIdx != null) add('trash', 'Remove from “' + tg.plName + '”', () => { deckPlRemoveAt(tg.plName, tg.plIdx); });
    sep();
    add('link', 'Copy link', () => deckCopyUrl(url));
    if (title && title !== url) add('copy', 'Copy title', () => deckCopyUrl(title));
    // Closing is destructive: last, on its own.
    if (tg.slot != null) {
      const si = tg.slot;
      sep();
      const cs = hint(add('x', 'Close slot ' + (si + 1), () => { try { closeSlot(si); } catch (e) {} }, 'ctx-danger'), keyOf('close-slot', si));
      const csSep = cs.previousElementSibling;
      // Later parts append their own rows: keep Close at the very end.
      queueMicrotask(() => { try { if (m.isConnected && m.lastElementChild !== cs) { m.appendChild(csSep); m.appendChild(cs); } } catch (e) {} });
    }
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';
    deckCtxEl = m;
    m._openedAt = performance.now();
  }
  // Submenus are fixed to the window (not the menu), so a long menu can
  // scroll without clipping them; they open beside the row that spawned them.
  function deckCtxPlaceSub(menu, anchor, sub) {
    const ar = anchor.getBoundingClientRect();
    const mr = menu.getBoundingClientRect();
    sub.style.position = 'fixed';
    const sw = sub.offsetWidth || 220;
    sub.style.left = (mr.right + 2 + sw < window.innerWidth - 4 ? mr.right + 2 : Math.max(4, mr.left - sw - 2)) + 'px';
    sub.style.top = Math.max(8, Math.min(ar.top, window.innerHeight - sub.offsetHeight - 8)) + 'px';
  }
  // Slot right-click ▸ "Play this in another slot": every remaining slot,
  // empty or busy (busy ones get replaced).
  function deckCtxSlotMirror(menu, anchor, url, fromSlot) {
    let sub = menu.querySelector('.ctx-submenu');
    if (sub) return;
    sub = document.createElement('div');
    sub.className = 'deck-ctx-menu ctx-submenu';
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
        // Active slot first: it keeps auto-fit from shrinking the grown grid
        // back before the load lands (same order as queue drag-to-slot).
        try { setActiveSlot(n); } catch (err) {}
        try { loadUrl(url, n); } catch (err) {}
      });
      sub.appendChild(b);
    }
    menu.appendChild(sub);
    deckCtxPlaceSub(menu, anchor, sub);
  }
  function deckCtxPlaylists(menu, anchor, url, title) {
    let sub = menu.querySelector('.ctx-submenu');
    if (sub) return;
    sub = document.createElement('div');
    sub.className = 'deck-ctx-menu ctx-submenu';
    const names = Object.keys(deckPlaylists).sort((a, b) => a.localeCompare(b));
    names.forEach((n) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ctx-item';
      const has = deckPlaylists[n].some(it => it.url === url);
      b.innerHTML = deckIcon(has ? 'eye' : 'playlist') + '<span></span><em>' + deckPlaylists[n].length + '</em>';
      b.querySelector('span').textContent = n + (has ? ' (already in it)' : '');
      b.addEventListener('click', (e) => { e.stopPropagation(); deckCtxClose(); deckPlAddItems(n, [{ url, label: title }]); });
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
    } catch (err) {}
  }, true);
  // Right-click inside a slot's embedded player (forwarded by the main
  // process — those clicks never reach this DOM): same slot menu, anywhere
  // in the slot, not just on its border.
  try {
    if (window.deck && window.deck.onFrameCtx) window.deck.onFrameCtx((d) => {
      try {
        let x = +d.x || 0, y = +d.y || 0;
        if (d.guestId != null) {
          const wv = Array.from(document.querySelectorAll('webview')).find((w) => { try { return w.getWebContentsId() === d.guestId; } catch (e) { return false; } });
          if (!wv) return;
          const r = wv.getBoundingClientRect();
          x += r.left; y += r.top;
        }
        const frame = Array.from(document.querySelectorAll('.screen-frame')).find((el) => {
          const r = el.getBoundingClientRect();
          return r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
        });
        if (!frame) return;
        const tg = deckCtxTarget(frame, x, y);
        if (tg) { deckCtxOpen(x, y, tg); if (deckCtxEl) deckCtxEl._anchor = frame; }
      } catch (e) {}
    });
  } catch (e) {}
  document.addEventListener('mousedown', (e) => { if (deckCtxEl && !deckCtxEl.contains(e.target)) deckCtxClose(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') deckCtxClose(); });
  window.addEventListener('blur', deckCtxClose);
  // The right-click itself can scroll a list (focusing a half-hidden row): ignore
  // scrolls in the first moments after opening.
  // Only a scroll that moves what was right-clicked closes the menu: a live
  // chat auto-scrolling (or any other list elsewhere) fires scroll events
  // every few hundred ms and used to shut the menu as soon as it opened.
  document.addEventListener('scroll', (e) => {
    if (!deckCtxEl || deckCtxEl.contains(e.target) || performance.now() - (deckCtxEl._openedAt || 0) <= 250) return;
    const t = e.target, a = deckCtxEl._anchor || deckCtxLastTarget;
    const page = t === document || t === document.documentElement || t === document.body;
    if (page || !a || !a.isConnected || (t && t.contains && t.contains(a))) deckCtxClose();
  }, true);
