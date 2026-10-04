  // ——— Themes / layout / snap ———
  function applyTheme(name) {
    document.documentElement.classList.remove('theme-midnight','theme-ember','theme-forest','theme-mono');
    if (name && name !== 'default') document.documentElement.classList.add('theme-' + name);
    try { localStorage.setItem('deck_theme', name || 'default'); } catch(e){}
  }
  function applyLayoutStyle(name) {
    document.documentElement.classList.toggle('layout-compact', name === 'compact');
    try { localStorage.setItem('deck_layout_style', name || 'default'); } catch(e){}
  }
  function applyChatSnap(mode) {
    const st = document.getElementById('stage');
    if (!st) return;
    st.classList.remove('snap-chat-left','snap-chat-bottom');
    if (mode === 'left') st.classList.add('snap-chat-left');
    if (mode === 'bottom') st.classList.add('snap-chat-bottom');
    try { localStorage.setItem('deck_chat_snap', mode || 'right'); } catch(e){}
    try {
      const sel = document.getElementById('setChatSnap');
      if (sel) sel.value = mode || 'right';
    } catch (e) {}
  }
  try {
    applyTheme(localStorage.getItem('deck_theme') || 'default');
    applyLayoutStyle(localStorage.getItem('deck_layout_style') || 'default');
    // One-time migration: bottom chat is deprecated real estate — chat lives
    // on the side now. Stored 'bottom' snaps back to 'right'.
    let snap = 'right';
    try { snap = localStorage.getItem('deck_chat_snap') || 'right'; } catch (e) {}
    if (snap === 'bottom') {
      snap = 'right';
      try { localStorage.setItem('deck_chat_snap', 'right'); } catch (e) {}
    }
    applyChatSnap(snap);
  } catch(e){}

  // Wire settings fields when modal opens / save
  const __openSettingsFeat = typeof openSettings === 'function' ? openSettings : null;
  // On settings save, read new fields
  const setThemeEl = document.getElementById('setTheme');
  const setLayoutStyleEl = document.getElementById('setLayoutStyle');
  const setChatSnapEl = document.getElementById('setChatSnap');
  const setAudioDuckEl = document.getElementById('setAudioFocus');
  const setLowLatencyEl = document.getElementById('setLowLatency');
  try {
    if (setThemeEl) setThemeEl.value = localStorage.getItem('deck_theme') || 'default';
    if (setLayoutStyleEl) setLayoutStyleEl.value = localStorage.getItem('deck_layout_style') || 'default';
    if (setChatSnapEl) setChatSnapEl.value = localStorage.getItem('deck_chat_snap') || 'right';
    if (setAudioDuckEl) setAudioDuckEl.value = deckAudioFocus();
    if (setLowLatencyEl) setLowLatencyEl.checked = localStorage.getItem('deck_low_latency') === '1';
    try {
      const up = deckUpNextPrefs();
      const ud = document.getElementById('setUpNextDef');
      if (ud) ud.value = up.def === false ? 'off' : 'on';
      document.querySelectorAll('.upnext-plat').forEach(sel => {
        const k = sel.getAttribute('data-plat');
        const v = up.plat && up.plat[k];
        sel.value = v === true ? 'on' : (v === false ? 'off' : '');
      });
      const lp = document.getElementById('setLivePoll');
      if (lp) lp.value = String(Math.round(deckLivePollMs() / 1000));
      const midi = document.getElementById('setMidi');
      if (midi) midi.checked = localStorage.getItem('deck_midi') === '1';
      const midiBase = document.getElementById('setMidiBase');
      if (midiBase) midiBase.value = String(deckMidiBase());
      try { deckMidiStatus(''); deckMidiEnsure(); } catch (e) {}
    } catch (e) {}
  } catch(e){}

  // Patch settings save button
  const settingsSaveBtn = document.getElementById('settingsSave');
  if (settingsSaveBtn) {
    settingsSaveBtn.addEventListener('click', () => {
      if (setThemeEl) applyTheme(setThemeEl.value);
      if (setLayoutStyleEl) applyLayoutStyle(setLayoutStyleEl.value);
      if (setChatSnapEl) applyChatSnap(setChatSnapEl.value);
      try {
        if (setAudioDuckEl) deckSetAudioFocus(setAudioDuckEl.value);
        localStorage.setItem('deck_low_latency', setLowLatencyEl && setLowLatencyEl.checked ? '1' : '0');
        const ud = document.getElementById('setUpNextDef');
        const plat = {};
        document.querySelectorAll('.upnext-plat').forEach(sel => {
          const k = sel.getAttribute('data-plat');
          if (!k) return;
          if (sel.value === 'on') plat[k] = true;
          else if (sel.value === 'off') plat[k] = false;
        });
        localStorage.setItem('deck_upnext_v1', JSON.stringify({ def: !ud || ud.value !== 'off', plat }));
        const lp = document.getElementById('setLivePoll');
        if (lp) {
          const s = Math.max(20, Math.min(900, parseInt(lp.value, 10) || 60));
          try { localStorage.setItem('deck_live_poll_s', String(s)); } catch (e) {}
          try { deckScheduleLivePoll(); deckScheduleLiveBatched(); } catch (e2) {}
        }
        const midi = document.getElementById('setMidi');
        const midiBase = document.getElementById('setMidiBase');
        if (midi) localStorage.setItem('deck_midi', midi.checked ? '1' : '0');
        if (midiBase) localStorage.setItem('deck_midi_base', String(Math.max(0, Math.min(100, parseInt(midiBase.value, 10) || 36))));
        try { deckMidiAccess = null; deckMidiEnsure(); } catch (e) {}
      } catch(e){}
    });
  }

  // Tags & folders for favorites
  const TAGS_KEY = 'deck_fav_tags_v1';
  let favTags = {};
  try { favTags = JSON.parse(localStorage.getItem(TAGS_KEY) || '{}'); } catch(e){}
  function getTags(url) { return favTags[url] || []; }
  function setTags(url, tags) {
    favTags[url] = tags.filter(Boolean);
    if (!favTags[url].length) delete favTags[url];
    try { localStorage.setItem(TAGS_KEY, JSON.stringify(favTags)); } catch(e){}
  }
  // Context: Alt+T on favorite → edit tags (hook after render)
  document.addEventListener('keydown', async (e) => {
    if (e.altKey && (e.key === 't' || e.key === 'T') && document.activeElement && document.activeElement.classList.contains('chip')) {
      const chip = document.activeElement;
      const label = chip.querySelector('.label');
      // find url from title
      const url = (chip.title || '').split(' — ').pop() || '';
      if (!url.startsWith('http')) return;
      const cur = getTags(url).join(', ');
      const next = await askText('Tags (comma-separated)', cur);
      if (next !== null) {
        setTags(url, next.split(',').map(s => s.trim()).filter(Boolean));
        renderFavorites();
      }
    }
  });

  // Smart: all live favorites
  const smartLiveBtn = document.getElementById('smartLiveBtn');
  if (smartLiveBtn) {
    smartLiveBtn.addEventListener('click', async () => {
      errorLine.textContent = 'Checking which favorites are live…';
      // Don't wait forever on slow platforms — use what the badges know after 10s.
      try { await Promise.race([refreshLiveBadges(), new Promise(r => setTimeout(r, 10000))]); } catch(e){}
      const live = favorites.filter(f => liveStatus[f.url] === 'on');
      if (!live.length) {
        errorLine.textContent = 'No favorites are live right now.';
        return;
      }
      // A channel favorite plays under its resolved video URL, so match on the
      // canonical URL, the channel id, or the channel's current live video id.
      const isPlaying = (f) => {
        try {
          const fk = deckCanonUrl(f.url);
          const fp = parseUrl(f.url) || {};
          const liveVid = ytLiveVideo[f.url];
          return slots.some(s => {
            if (!s) return false;
            if (deckCanonUrl(s.url) === fk) return true;
            const sp = s.parsed || {};
            if (fp.channelId && sp.channelId === fp.channelId) return true;
            if (liveVid && sp.id === liveVid) return true;
            return false;
          });
        } catch (e) { return false; }
      };
      if (live.every(isPlaying)) {
        errorLine.textContent = live.length === 1 ? 'Your live favorite is already playing.' : 'All ' + live.length + ' live favorites are already playing.';
        return;
      }
      layoutCount = live.length >= 9 ? 9 : live.length >= 6 ? 6 : live.length >= 4 ? 4 : live.length >= 2 ? 2 : 1;
      applyLayout();
      live.slice(0, layoutCount).forEach((f, i) => setTimeout(() => loadUrl(f.url, i), 80 + i * 100));
      // Smart queue: whatever does not fit the grid goes straight into the queue.
      let overflow = 0;
      live.slice(layoutCount).forEach((f) => {
        if (ytQueue.some(q => q.url === f.url)) return;
        const pp = parseUrl(f.url);
        ytQueue.push({ url: f.url, label: f.label, id: pp && pp.id });
        overflow++;
      });
      if (overflow) {
        ytQueueIndex = 0;
        saveQueue(); renderQueue();
        document.body.classList.remove('queue-hidden');
      }
      errorLine.textContent = 'Opened ' + Math.min(9, live.length) + ' live stream(s)' + (overflow ? ' · queued ' + overflow + ' more' : '');
    });
  }

  // PiP
  const pipBtn = document.getElementById('pipBtn');
  if (pipBtn && window.deck && window.deck.openPipSlot) {
    pipBtn.addEventListener('click', async () => {
      const s = slots[activeSlot];
      if (!s || !s.url) {
        errorLine.textContent = 'Load a stream in the active slot first';
        return;
      }
      const res = await window.deck.openPipSlot({ url: s.url });
      errorLine.textContent = res && res.ok ? 'PiP window opened' : (res && res.error) || 'PiP failed';
    });
  }

  // Fullscreen per-slot
  // Exit every nested level (an embed iframe can hold a level under the
  // frame after an upgrade): one exit call only pops the top.
  async function deckExitFullscreen() {
    try {
      for (let k = 0; k < 3 && document.fullscreenElement; k++) {
        try { await document.exitFullscreen(); } catch (e) { break; }
        await new Promise(r => setTimeout(r, 250));
      }
      return !document.fullscreenElement;
    } catch (e) { return false; }
  }
  // Every fullscreen slot gets the exit button, however it got there
  // (Deck's command, the embed's own ⛶ hand-off, a native player).
  function deckEnsureFsExit(el) {
    try {
      if (!el || !el.classList || !el.classList.contains('screen-frame') || el.querySelector('.fs-exit-btn')) return;
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'fs-exit-btn';
      x.textContent = '✕ Exit fullscreen (Esc)';
      x.addEventListener('click', (ev) => { ev.stopPropagation(); deckExitFullscreen(); });
      el.appendChild(x);
    } catch (e) {}
  }
  document.addEventListener('fullscreenchange', () => { try { deckEnsureFsExit(document.fullscreenElement); } catch (e) {} });
  const fullscreenSlotBtn = document.getElementById('fullscreenSlotBtn');
  if (fullscreenSlotBtn) {
    fullscreenSlotBtn.addEventListener('click', async () => {
      const frame = document.querySelector('.screen-frame[data-slot="'+activeSlot+'"]') ||
        document.querySelectorAll('.screen-frame')[activeSlot];
      const el = frame || document.getElementById('stage');
      if (!el) return;
      if (document.fullscreenElement) { deckExitFullscreen(); return; }
      if (!slots[activeSlot]) {
        errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty — load something there before going fullscreen.';
        return;
      }
      if (!el.querySelector('.fs-exit-btn')) {
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'fs-exit-btn';
        x.textContent = '✕ Exit fullscreen (Esc)';
        x.addEventListener('click', (ev) => { ev.stopPropagation(); deckExitFullscreen(); });
        el.appendChild(x);
      }
      let fsErr = '';
      try {
        // A request made while the window is still leaving fullscreen can hang: cap it.
        if (el.requestFullscreen) await Promise.race([el.requestFullscreen(), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 700))]);
      } catch (e) { fsErr = String((e && e.message) || e || 'denied'); }
      // Refused (palette / shortcut without a fresh click, or the window was
      // mid-transition): main retries as a trusted gesture.
      if (document.fullscreenElement !== el && frame && window.deck && window.deck.fsFrame) {
        try { const r = await window.deck.fsFrame(activeSlot); if (r && r.ok) fsErr = ''; else fsErr = fsErr || (r && r.err) || 'denied'; } catch (e) {}
      }
      if (fsErr && document.fullscreenElement !== el) errorLine.textContent = 'Fullscreen was blocked (' + fsErr.slice(0, 100) + ') — try again, or use the player ⛶ button.';
    });
  }

  // VOD browser — open recent VODs for twitch channel
  const vodBrowserBtn = document.getElementById('vodBrowserBtn');
  if (vodBrowserBtn) {
    vodBrowserBtn.addEventListener('click', async () => {
      const s = slots[activeSlot];
      const parsed = s && s.parsed ? s.parsed : (s && s.url ? parseUrl(s.url) : null);
      if (!parsed || parsed.kind !== 'twitch' || !parsed.channel) {
        errorLine.textContent = 'VOD browser needs a Twitch channel in the active slot';
        return;
      }
      if (!appSettings.twitchClientId || !window.deck) {
        errorLine.textContent = 'Add Twitch Client-ID in Settings';
        return;
      }
      errorLine.textContent = 'Fetching VODs…';
      try {
        const ures = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/users?login=' + encodeURIComponent(parsed.channel.toLowerCase())
        );
        const user = ures && ures.data && ures.data.data && ures.data.data[0];
        if (!user) { errorLine.textContent = 'User not found'; return; }
        const vods = await window.deck.fetchJson(
          'https://api.twitch.tv/helix/videos?user_id=' + encodeURIComponent(user.id) + '&type=archive&first=30'
        );
        const list = (vods && vods.data && vods.data.data) || [];
        if (!list.length) { errorLine.textContent = 'No VODs found'; return; }
        const pick = list.map((v, i) => (i+1) + '. ' + (v.title || v.id).slice(0, 60)).join('\n');
        const n = await askText('Open VOD number', '1', pick);
        if (n === null) { errorLine.textContent = 'VOD pick cancelled'; return; }
        const idx = Math.max(0, (parseInt(n, 10) || 1) - 1);
        if (list[idx]) loadUrl('https://www.twitch.tv/videos/' + list[idx].id, activeSlot);
      } catch (e) {
        errorLine.textContent = String(e.message || e);
      }
    });
  }

  // Multi-slot sync-watch: followers mirror the active slot's playhead.
  // Native VODs only (local/Kick/Twitch VOD); leader = active slot.
  function deckSyncWatchOn() {
    try { return localStorage.getItem('deck_syncwatch') === '1'; } catch (e) { return false; }
  }
  function deckSyncWatchTick() {
    try {
      if (!deckSyncWatchOn()) return;
      const L = slots[activeSlot];
      if (!L || !L.parsed) return;
      const lk = L.parsed.kind || '';
      if (!(lk.startsWith('local') || lk === 'kick-vod' || lk === 'twitch-vod')) return;
      const lm = screens[activeSlot] && (screens[activeSlot].querySelector('.nv-main') || screens[activeSlot].querySelector('video, audio'));
      if (!lm || !isFinite(lm.duration) || lm.duration <= 0) return;
      for (let i = 0; i < MAX_SLOTS; i++) {
        if (i === activeSlot) continue;
        const s = slots[i];
        if (!s || !s.parsed) continue;
        const k = s.parsed.kind || '';
        if (!(k.startsWith('local') || k === 'kick-vod' || k === 'twitch-vod')) continue;
        const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio'));
        if (!m || !isFinite(m.duration) || m.duration <= 0) continue;
        try {
          if (Math.abs(m.currentTime - lm.currentTime) > 2) m.currentTime = Math.max(0, Math.min(lm.currentTime, m.duration - 0.05));
          if (lm.paused && !m.paused) m.pause();
          else if (!lm.paused && m.paused && !s.userPaused) { const p = m.play && m.play(); if (p && p.catch) p.catch(() => {}); }
        } catch (e) {}
      }
    } catch (e) {}
  }
  setInterval(() => { try { deckSyncWatchTick(); } catch (e) {} }, 2000);
  // VODs): pause, land every slot on the exact same timestamp, resume those
  // that were playing. YouTube embeds only get best-effort postMessage seeks.
  function deckSyncSeekLocal(sec) {
    let n = 0;
    try {
      sec = Math.max(0, +sec || 0);
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i];
        if (!s || !s.parsed) continue;
        const k = s.parsed.kind || '';
        if (!(k.startsWith('local') || k === 'kick-vod' || k === 'twitch-vod')) continue;
        const m = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio'));
        if (!m || !isFinite(m.duration) || m.duration <= 0) continue;
        try {
          const wasPaused = m.paused;
          const target = Math.max(0, Math.min(sec, m.duration - 0.05));
          m.pause();
          m.currentTime = target;
          if (s) s.ytTime = target;
          if (!wasPaused && !(s && s.userPaused)) {
            const p = m.play && m.play();
            if (p && p.catch) p.catch(() => {});
          }
          n++;
        } catch (e) {}
      }
    } catch (e) {}
    return n;
  }
  // Sync seek VODs — YouTube postMessage best effort
  const syncSeekBtn = document.getElementById('syncSeekBtn');
  if (syncSeekBtn) {
    syncSeekBtn.addEventListener('click', async () => {
      const seekable = slots.some(s => s && !(s.parsed && /^(twitch|kick|spotify|rumble-channel|trovo|facebook)$/.test(s.parsed.kind)));
      if (!seekable) {
        errorLine.textContent = 'Sync seek needs a loaded VOD or video (live channels cannot seek).';
        return;
      }
      const raw = await askText('Seek all VODs to seconds', '0');
      if (raw === null) return;
      const sec = parseFloat(raw);
      if (isNaN(sec)) return;
      document.querySelectorAll('iframe[src*="youtube.com/embed"]').forEach(f => {
        try {
          f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [sec, true] }), '*');
        } catch (e) {}
      });
      const n = deckSyncSeekLocal(sec);
      errorLine.textContent = 'Seek to ' + sec + 's: YouTube embeds (best effort)' + (n ? ' + ' + n + ' native slot' + (n === 1 ? '' : 's') + ' frame-accurate' : '');
    });
  }

  // Record: capture the active slot (cropped) or the whole window to MP4.
  const recordSlotBtn = document.getElementById('recordSlotBtn');
  if (recordSlotBtn) {
    recordSlotBtn.addEventListener('click', async () => {
      const busy = (typeof deckRec !== 'undefined' && deckRec.active) ||
        (typeof deckAudioRec !== 'undefined' && deckAudioRec && deckAudioRec.active);
      if (!busy && !slots.some(Boolean)) {
        errorLine.textContent = 'Nothing is playing — load a stream before recording.';
        return;
      }
      try { await deckStartRecord(slots[activeSlot] ? activeSlot : undefined); } catch (e) {}
    });
  }

  // Audio focus rules on slot change: off / solo-active / duck-others.
  function deckAudioFocus() {
    try {
      let f = localStorage.getItem('deck_audio_focus');
      if (!f && localStorage.getItem('deck_audio_duck') === '1') f = 'solo';
      return (f === 'solo' || f === 'duck') ? f : 'off';
    } catch (e) { return 'off'; }
  }
  function deckDuckAmount(i) {
    try {
      const s = slots[i];
      if (s && typeof s.duckLevel === 'number' && isFinite(s.duckLevel)) {
        return Math.max(0.05, Math.min(1, s.duckLevel));
      }
      const g = parseFloat(localStorage.getItem('deck_duck_amount'));
      if (isFinite(g)) return Math.max(0.05, Math.min(1, g));
    } catch (e) {}
    return 0.3;
  }
  function deckFocusScale(i) {
    try {
      if (deckAudioFocus() === 'duck' && slots[i] && i !== activeSlot) return deckDuckAmount(i);
    } catch (e) {}
    return 1;
  }
  function deckSetAudioFocus(f) {
    try {
      f = (f === 'solo' || f === 'duck') ? f : 'off';
      localStorage.setItem('deck_audio_focus', f);
      try { localStorage.removeItem('deck_audio_duck'); } catch (e) {}
      deckApplyAudioFocus();
      updateSlotChrome();
      errorLine.textContent = 'Audio focus: ' + (f === 'off' ? 'off' : f === 'solo' ? 'solo active slot' : 'duck others to 30%') + '.';
    } catch (e) {}
  }
  // Swap audio: hear slot A's audio while watching slot B.
  // Native slots re-point their gain at A's analyser chain; YouTube/Twitch
  // embeds have no audio API, so the swap applies to native players.
  function deckAudioFrom(i) {
    try {
      const s = slots[i];
      if (!s || typeof s.audioFrom !== 'number' || !slots[s.audioFrom]) {
        if (s) delete s.audioFrom;
        return -1;
      }
      return s.audioFrom;
    } catch (e) { return -1; }
  }
  function deckSetAudioFrom(i, from) {
    try {
      const s = slots[i];
      if (!s) return false;
      from = (typeof from === 'number') ? from : -1;
      if (from < 0 || from === i || !slots[from]) {
        delete s.audioFrom;
        try { deckAttachSlotAudio(i); deckApplySlotAudio(i); } catch (e) {}
        try { renderMixer(); updateSlotChrome(); } catch (e) {}
        errorLine.textContent = 'Slot ' + (i + 1) + ' audio: own stream.';
        return true;
      }
      s.audioFrom = from;
      try { deckAttachSlotAudio(i); deckApplySlotAudio(i); } catch (e) {}
      try { renderMixer(); updateSlotChrome(); } catch (e) {}
      errorLine.textContent = 'Slot ' + (i + 1) + ' video, slot ' + (from + 1) + ' audio.';
      return true;
    } catch (e) { return false; }
  }
  // Live-edge latency per slot + low-latency toggle state in the health badge.
  // Native HLS exposes fragment age; embeds report nothing (badge: n/a).
  function deckSlotLatency(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed) return null;
      const k = s.parsed.kind || '';
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
      if (v && v._deckHls) {
        const h = v._deckHls;
        let edge = NaN;
        try {
          if (h.liveSyncPosition != null && isFinite(h.liveSyncPosition)) edge = h.liveSyncPosition;
          else if (h.media && isFinite(h.media.duration) && h.media.seekable && h.media.seekable.length) {
            edge = h.media.seekable.end(h.media.seekable.length - 1);
          }
        } catch (e) {}
        if (isFinite(edge) && isFinite(v.currentTime)) return { sec: Math.max(0, edge - v.currentTime), live: !!h.config || true };
      }
      if (k === 'twitch' || k === 'kick' || k === 'youtube' || k === 'youtube-channel') {
        return { sec: null, live: true };
      }
      return null;
    } catch (e) { return null; }
  }
  function deckLatencyTick() {
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const badge = document.getElementById('health' + i);
        if (!badge || !slots[i]) continue;
        if (!badge.classList.contains('show')) continue;
        const cur = badge.textContent || '';
        if (/^(⏸|⚠|✖|Q↓|BW)/.test(cur)) continue;
        // The badge stays a compact dot. A LIVE/latency readout used to stretch
        // across the slot chrome and cover the controls — details live in the
        // tooltip now, never in the badge text.
        badge.textContent = '●';
        const lat = deckSlotLatency(i);
        const ll = localStorage.getItem('deck_low_latency') === '1';
        badge.title = 'Embed loaded' + (lat
          ? (lat.sec == null ? ' · LIVE' : ' · ' + (lat.sec < 10 ? lat.sec.toFixed(1) : Math.round(lat.sec)) + 's behind live') + (ll ? ' · low-latency' : '')
          : '');
      }
    } catch (e) {}
  }
  setInterval(deckLatencyTick, 5000);
  function deckCycleAudioFocus() {
    const cur = deckAudioFocus();
    deckSetAudioFocus(cur === 'off' ? 'solo' : cur === 'solo' ? 'duck' : 'off');
  }
  function deckApplyAudioFocus() {
    try { applyAudioStates(); } catch (e) {}
    try {
      for (let si = 0; si < layoutCount; si++) {
        const s = slots[si];
        if (!s || !s.parsed) continue;
        // Native gain follows the duck scale (bypasses the applied-mute guard).
        try {
          if (deckAudioNodes && deckAudioNodes[si]) deckApplySlotAudio(si);
        } catch (e) {}
        // YouTube volume API follows the duck scale.
        try {
          const frame = screens[si] && screens[si].querySelector('iframe[src*="youtube.com"]');
          if (frame && frame.contentWindow && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
            const sl = document.querySelector('.vol-slider[data-slot="' + si + '"]');
            const v = sl ? Math.max(0, Math.min(100, parseInt(sl.value, 10) || 100)) : 100;
            frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [Math.round(v * deckFocusScale(si))] }), '*');
          }
        } catch (e) {}
      }
    } catch (e) {}
  }
  const __setActiveDuck = typeof setActiveSlot === 'function' ? setActiveSlot : null;
  if (__setActiveDuck) {
    setActiveSlot = function(i) {
      __setActiveDuck(i);
      if (deckAudioFocus() === 'off') return;
      deckApplyAudioFocus();
    };
  }

  // Low-latency Twitch: patch buildIframe for twitch
  const __buildTwitchLL = buildIframe;
  buildIframe = function(parsed, muted) {
    const iframe = __buildTwitchLL(parsed, muted);
    if (parsed && parsed.kind === 'twitch' && iframe && iframe.src && localStorage.getItem('deck_low_latency') === '1') {
      // Twitch embed already uses player; add quality hint via parent only — keep as-is
      iframe.src = iframe.src.replace('&autoplay=true', '&autoplay=true'); // placeholder for future param
    }
    return iframe;
  };

  // Now-playing overlay retired: Spotify hover toolbar removed on request.
  // Drop any overlay left from an older build and keep the hook a no-op so
  // Spotify callers can't bring it back.
  try { document.getElementById('nowPlayingOverlay')?.remove(); } catch (e) {}
  window.__deckSetNowPlaying = function() {
    try { document.getElementById('nowPlayingOverlay')?.remove(); } catch (e) {}
  };

  // Global search already on librarySearch — enhance to include tags
  const __matchesQuery = typeof matchesQuery === 'function' ? matchesQuery : null;
  // favorites filter already uses libraryQuery

  // Customizable toolbar — hide buttons via settings keys
  try {
    const hidden = JSON.parse(localStorage.getItem('deck_hidden_toolbar') || '[]');
    hidden.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add('toolbar-hidden');
    });
  } catch(e){}

  // PiP mode page (?pip=1)
  try {
    const params = new URLSearchParams(location.search);
    if (params.get('pip') === '1') {
      document.body.innerHTML = '<div style="background:#0c0e12;height:100vh;margin:0"></div>';
      const src = params.get('src');
      if (src) {
        const parsed = parseUrl(src);
        if (parsed) {
          document.body.innerHTML = '';
          document.body.style.margin = '0';
          document.body.style.background = '#0c0e12';
          const el = buildIframe(parsed, false);
          el.style.cssText = 'width:100vw;height:100vh;border:0';
          document.body.appendChild(el);
        }
      }
    }
  } catch(e){}

  /* ══════════════════════════════════════════════════════════════════════════
     Deck feature pack v25 (renderer)
     Shared state + appearance, watchdog/offline states, remappable shortcuts,
     URL-bar commands, custom grid splits, slot move/swap, PiP + mini player,
     window snaps, per-slot theater, second window, boot wiring.
     ══════════════════════════════════════════════════════════════════════════ */
