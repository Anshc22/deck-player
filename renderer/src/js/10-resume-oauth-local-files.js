  // ——— VOD resume (YouTube embeds + local files; Twitch embeds expose no position API) ———
  const RESUME_KEY = 'deck_resume_v1';
  const RESUME_TTL = 90 * 24 * 3600 * 1000;
  function loadResumeMap() { try { return JSON.parse(localStorage.getItem(RESUME_KEY) || '{}'); } catch (e) { return {}; } }
  function saveResumeMap(m) { try { localStorage.setItem(RESUME_KEY, JSON.stringify(m)); } catch (e) {} }
  // Progress belongs to a VIDEO, not to whatever text was pasted: the same
  // watch link with extra params, or a channel URL that later plays a different
  // stream, used to share one entry — that is what made the bar jump around.
  function resumeKeyFor(url, parsed) {
    try {
      const p = parsed || parseUrl(url);
      if (p && p.id && (p.kind === 'youtube' || p.kind === 'youtube-channel')) return 'yt:' + p.id;
      if (p && p.kind === 'youtube-channel') {
        const t = p.channelId || p.handle || p.legacy;
        if (t) return 'ytch:' + String(t).toLowerCase();
      }
    } catch (e) {}
    return String(url || '');
  }
  function getResume(url) {
    const m = loadResumeMap();
    const keys = [resumeKeyFor(url), String(url || '')];
    for (let i = 0; i < keys.length; i++) {
      const r = m[keys[i]];
      if (!r || typeof r.t !== 'number' || r.t < 10) continue;
      if (Date.now() - (r.ts || 0) > RESUME_TTL) continue;
      return r;
    }
    return null;
  }
  function setResume(url, t, label, dur, parsed) {
    if (!url || !(t >= 0)) return;
    try { if (typeof lfPrivateUrl === 'function' && lfPrivateUrl(url)) return; } catch (e) {}
    const m = loadResumeMap();
    const key = resumeKeyFor(url, parsed);
    const prev = m[key] || m[url] || {};
    m[key] = { t: Math.floor(t), ts: Date.now(), label: String(label || prev.label || '').slice(0, 80),
      dur: (dur && isFinite(dur) && dur > 0) ? Math.floor(dur) : (prev.dur || null),
      // Keep a loadable URL: 'yt:<id>' keys still need watch?v=<id> to replay.
      u: (/^https?:/i.test(String(url)) || (typeof deckLocalReal === 'function' && deckLocalReal(url))) ? url : (prev.u || null) };
    if (key !== url && m[url] && m[url].u) delete m[url];
    const keys = Object.keys(m);
    if (keys.length > 200) {
      keys.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0));
      keys.slice(0, keys.length - 200).forEach(k => delete m[k]);
    }
    saveResumeMap(m);
    try { deckWatchLog(url, t, dur, label, parsed); } catch (e) {}
  }
  // ——— Watch log: how much of each video was watched, and when ———
  // Separate from resume points (those are dropped when a video is finished
  // or cleared) so lists can keep showing "✓ 71% · 2d ago" / "✓ Watched".
  const WATCHLOG_KEY = 'deck_watched_v1';
  function deckWatchLoad() { try { return JSON.parse(localStorage.getItem(WATCHLOG_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function deckWatchSave(m) {
    try {
      const keys = Object.keys(m);
      if (keys.length > 1500) {
        keys.sort((a, b) => (m[a].last || 0) - (m[b].last || 0));
        keys.slice(0, keys.length - 1500).forEach(k => delete m[k]);
      }
      localStorage.setItem(WATCHLOG_KEY, JSON.stringify(m));
    } catch (e) {}
  }
  function deckWatchLog(url, t, dur, label, parsed) {
    if (!url || !(t >= 0)) return;
    try { if (typeof lfPrivateUrl === 'function' && lfPrivateUrl(url)) return; } catch (e) {}
    const key = resumeKeyFor(url, parsed);
    if (!/^yt:|^https?:|^file:/i.test(key)) return;
    const m = deckWatchLoad();
    const now = Date.now();
    const e = m[key] || { first: now, max: 0 };
    e.last = now;
    e.max = Math.max(e.max || 0, Math.floor(t));
    if (dur && isFinite(dur) && dur > 0) e.dur = Math.floor(dur);
    if (label) e.label = String(label).slice(0, 80);
    if (e.dur && e.max >= e.dur - 8) e.done = true;
    m[key] = e;
    deckWatchSave(m);
  }
  function deckWatchMarkDone(url, label) {
    if (!url) return;
    try { if (typeof lfPrivateUrl === 'function' && lfPrivateUrl(url)) return; } catch (e) {}
    const key = resumeKeyFor(url);
    const m = deckWatchLoad();
    const now = Date.now();
    const e = m[key] || { first: now, max: 0 };
    e.last = now; e.done = true;
    if (e.dur) e.max = e.dur;
    if (label && !e.label) e.label = String(label).slice(0, 80);
    m[key] = e;
    deckWatchSave(m);
  }
  // "Fully watched" threshold (Settings → Library & recommendations), 50–100%.
  // A video / VOD / playlist item can have its own (right-click ▸ Finish
  // threshold…), which wins over the global one.
  const FINISH_OVR_KEY = 'deck_finish_overrides_v1';
  function deckFinishOverrides() { try { return JSON.parse(localStorage.getItem(FINISH_OVR_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function deckFinishOverride(url) {
    try { if (!url) return null; const v = deckFinishOverrides()[resumeKeyFor(url)]; return isFinite(v) ? Math.max(10, Math.min(100, v)) : null; } catch (e) { return null; }
  }
  function deckWatchedPct(url) {
    const o = deckFinishOverride(url);
    if (o != null) return o;
    try { const v = parseFloat(localStorage.getItem('deck_watched_pct')); if (isFinite(v)) return Math.max(50, Math.min(100, v)); } catch (e) {}
    return 95;
  }
  function deckWatchInfo(url) {
    try {
      if (!url) return null;
      const e = deckWatchLoad()[resumeKeyFor(url)];
      if (!e || !(e.max > 0 || e.done)) return null;
      // Applied on read, so changing the threshold also re-rates past videos.
      const reached = !!(e.dur && e.max / e.dur * 100 >= deckWatchedPct(url));
      const done = !!e.done || reached;
      const pct = done ? 100 : (e.dur ? Math.max(1, Math.min(99, Math.round(e.max / e.dur * 100))) : null);
      return { pct, done, first: e.first, last: e.last, max: e.max, dur: e.dur || null };
    } catch (e) { return null; }
  }
  function deckAgo(ts) {
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 90) return 'just now';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    if (s < 86400 * 30) return Math.round(s / 86400) + 'd ago';
    return new Date(ts).toLocaleDateString();
  }
  // Small "watched" badge for any list row; '' when never watched.
  function deckWatchedBadge(url) {
    const w = deckWatchInfo(url);
    if (!w) return '';
    const what = w.done ? 'Watched' : (w.pct != null ? w.pct + '%' : fmtTime(w.max));
    const tip = (w.done ? 'Watched to the end' : 'Watched ' + (w.pct != null ? w.pct + '% (' + fmtTime(w.max) + (w.dur ? ' of ' + fmtTime(w.dur) : '') + ')' : 'up to ' + fmtTime(w.max))) +
      ' · last ' + new Date(w.last).toLocaleString() + (w.first && w.first !== w.last ? ' · first ' + new Date(w.first).toLocaleDateString() : '');
    return '<span class="watched-badge' + (w.done ? ' done' : '') + '" title="' + tip.replace(/"/g, '&quot;') + '">✓ ' + what + ' · ' + deckAgo(w.last) + '</span>';
  }
  function deckWatchedBar(url) {
    const w = deckWatchInfo(url);
    if (!w || w.pct == null) return '';
    return '<div class="watched-bar" title="Watched ' + w.pct + '% — resume position"><div style="width:' + w.pct + '%"></div></div>';
  }
  function clearResume(url) {
    if (!url) return;
    const m = loadResumeMap();
    const key = resumeKeyFor(url);
    let hit = false;
    [key, String(url)].forEach((k) => { if (m[k]) { delete m[k]; hit = true; } });
    if (hit) saveResumeMap(m);
  }
  function clearAllResume() { try { localStorage.removeItem(RESUME_KEY); } catch (e) {} }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  }
  // Runs on a short timer (below) as well as on pause/seek/close, so the
  // continue-watching bar tracks real playback instead of stale jumps.
  function saveResumeForSlot(i, force) {
    try {
      const s = slots[i];
      if (!s || !s.url) return;
      // Live DVR resume: native HLS players (twitch/kick VOD + live DVR window) expose currentTime.
      try {
        if (s.parsed && (s.parsed.kind === 'twitch' || s.parsed.kind === 'kick' || s.parsed.kind === 'twitch-vod' || s.parsed.kind === 'kick-vod')) {
          const med = screens[i] && screens[i].querySelector('video.nv-main, video');
          if (med && isFinite(med.currentTime) && med.currentTime > 5) {
            setResume(s.url, med.currentTime, s.label, (isFinite(med.duration) ? med.duration : null), s.parsed);
            try { renderContinue(); } catch (e8) {}
            return;
          }
        }
      } catch (e8) {}
      if (s.parsed && (s.parsed.kind === 'youtube' || s.parsed.kind === 'youtube-channel')) {
        // Create the entry on first position report (play start) so Continue
        // Watching picks it up immediately; the 10s floor only gates resume.
        if (!(s.ytTime >= 0)) return;
        if (!force && typeof s._resumeSavedT === 'number' && Math.abs(s.ytTime - s._resumeSavedT) < 3) return;
        s._resumeSavedT = s.ytTime;
        setResume(s.url, s.ytTime, s.label, s.ytDur, s.parsed);
        try { renderContinue(); } catch (e8) {}
        return;
      }
      if (s.parsed && s.parsed.kind && (s.parsed.kind.startsWith('local') || s.parsed.kind === 'kick-vod' || s.parsed.kind === 'twitch-vod')) {
        const media = screens[i] && screens[i].querySelector('video, audio');
        if (media && media.currentTime >= 0 && isFinite(media.duration || NaN) &&
            media.currentTime < (media.duration || Infinity) - 5) {
          if (!force && typeof s._resumeSavedT === 'number' && Math.abs(media.currentTime - s._resumeSavedT) < 3) return;
          s._resumeSavedT = media.currentTime;
          setResume(s.url, media.currentTime, s.label, media.duration, s.parsed);
        }
      }
    } catch (e) {}
  }
  // Central restore for local <video>/<audio>: seeks on metadata load
  function attachResumeRestore(mediaEl, urlKey, label) {
    if (!mediaEl || !urlKey) return;
    try {
      const rs = getResume(urlKey);
      if (!rs) return;
      mediaEl.addEventListener('loadedmetadata', () => {
        try {
          const dur = mediaEl.duration;
          mediaEl.currentTime = Math.max(0, Math.min(rs.t, (isFinite(dur) ? dur : rs.t + 1) - 2));
        } catch (e) {}
        let resumeName2 = label || 'file';
        try { if (typeof deckFriendlyLabel === 'function' && urlKey) resumeName2 = deckFriendlyLabel(urlKey, resumeName2); } catch (e) {}
        errorLine.textContent = 'Resumed ' + resumeName2 + ' from ' + fmtTime(rs.t) + ' — ↻ restarts.';
      }, { once: true });
    } catch (e) {}
  }
  // Every 5s (not 20s) so the continue-watching bar follows playback live.
  setInterval(() => { for (let i = 0; i < MAX_SLOTS; i++) saveResumeForSlot(i); }, 3000);
  window.addEventListener('beforeunload', () => { for (let i = 0; i < MAX_SLOTS; i++) saveResumeForSlot(i, true); });

  // ——— OAuth UI ———
  // Status pill + buttons that only make sense once connected (Import,
  // Disconnect) are disabled until then; Connect turns into Reconnect….
  function deckOAuthPaint(st) {
    try {
      st = st || {};
      deckOAuthConnected = { twitch: !!st.twitch, youtube: !!st.youtube, spotify: !!st.spotify };
      [
        ['twitch', 'Twitch', 'twitchOAuthStatus', 'btnTwitchConnect', ['btnTwitchImport', 'btnTwitchDisconnect']],
        ['youtube', 'YouTube', 'ytOAuthStatus', 'btnYtConnect', ['btnYtImport', 'btnYtDisconnect']],
        ['spotify', 'Spotify', 'spOAuthStatus', 'btnSpConnect', ['btnSpDisconnect']]
      ].forEach(([k, name, sid, cid, deps]) => {
        const on = !!st[k];
        const pill = document.getElementById(sid);
        if (pill) { pill.textContent = on ? 'Connected' : 'Not connected'; pill.style.color = ''; pill.classList.add('oauth-pill'); pill.classList.toggle('on', on); }
        const c = document.getElementById(cid);
        if (c) { c.textContent = (on ? 'Reconnect ' : 'Connect ') + name + (on ? '…' : ''); c.classList.toggle('primary', !on); }
        deps.forEach((id) => {
          const b = document.getElementById(id);
          if (!b) return;
          b.disabled = !on;
          b.title = on ? '' : 'Connect ' + name + ' first';
        });
      });
    } catch (e) {}
  }
  async function refreshOAuthStatus() {
    if (!window.deck || !window.deck.getOAuthStatus) return;
    try {
      const st = await window.deck.getOAuthStatus();
      const ts = document.getElementById('twitchOAuthStatus');
      const ys = document.getElementById('ytOAuthStatus');
      const ss = document.getElementById('spOAuthStatus');
      deckOAuthPaint(st);
    } catch (e) {}
    try { if (typeof refreshSpotifyPanel === 'function') refreshSpotifyPanel(); } catch (e) {}
  }
  if (window.deck && window.deck.onOAuthUpdate) {
    window.deck.onOAuthUpdate((d) => {
      refreshOAuthStatus();
      try {
        if (d && d.provider === 'spotify' && typeof refreshSpotifyPanel === 'function') refreshSpotifyPanel();
      } catch (e) {}
    });
  }
  settingsBtn.addEventListener('click', () => {
    setTimeout(() => {
      refreshOAuthStatus();
      const sec = document.getElementById('setTwitchSecret');
      const yid = document.getElementById('setYtClientId');
      const ysec = document.getElementById('setYtClientSecret');
      if (sec) sec.value = appSettings.twitchClientSecret || '';
      if (yid) yid.value = appSettings.youtubeClientId || '';
      if (ysec) ysec.value = appSettings.youtubeClientSecret || '';
    }, 80);
  });
  const saveBtn2 = document.getElementById('settingsSave');
  if (saveBtn2) {
    saveBtn2.addEventListener('click', () => {
      const partial = {
        twitchClientSecret: (document.getElementById('setTwitchSecret') || {}).value || '',
        youtubeClientId: (document.getElementById('setYtClientId') || {}).value || '',
        youtubeClientSecret: (document.getElementById('setYtClientSecret') || {}).value || ''
      };
      Object.assign(appSettings, partial);
      if (window.deck && window.deck.setSettings) window.deck.setSettings(partial);
    });
  }
  // Already signed in: "Reconnect…" asks first instead of silently starting a
  // brand-new sign-in (Twitch shows a fresh activation code every time).
  var deckOAuthConnected = { twitch: false, youtube: false, spotify: false };
  let deckReconnectOk = null;
  document.addEventListener('click', async (e) => {
    const b = e.target && e.target.closest ? e.target.closest('#btnTwitchConnect, #btnYtConnect, #btnSpConnect') : null;
    if (!b) return;
    const prov = b.id === 'btnTwitchConnect' ? 'twitch' : b.id === 'btnYtConnect' ? 'youtube' : 'spotify';
    if (!deckOAuthConnected[prov] || deckReconnectOk === b.id) { deckReconnectOk = null; return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    const name = prov === 'twitch' ? 'Twitch' : prov === 'youtube' ? 'YouTube' : 'Spotify';
    const ok = await deckConfirm('Reconnect ' + name + '?',
      'You are already connected to ' + name + '. Reconnecting signs you in again from scratch — only needed if chat sending or imports stopped working.',
      'Reconnect');
    if (!ok) { errorLine.textContent = name + ' is still connected — nothing changed.'; return; }
    deckReconnectOk = b.id;
    const cur = document.getElementById(b.id);
    if (cur) cur.click();
  }, true);

  // Connect uses what is typed in Settings right now (saved first — no
  // separate Save needed) and reports inside the dialog: the status line is
  // hidden behind it, which made a refused Connect look like a dead button.
  const DECK_OAUTH_FIELDS = {
    btnTwitchConnect: { status: 'twitchOAuthStatus', fields: { setTwitch: 'twitchClientId', setTwitchSecret: 'twitchClientSecret' } },
    btnYtConnect: { status: 'ytOAuthStatus', fields: { setYtClientId: 'youtubeClientId', setYtClientSecret: 'youtubeClientSecret' } },
    btnSpConnect: { status: 'spOAuthStatus', fields: { setSpotifyId: 'spotifyClientId', setSpotifySecret: 'spotifyClientSecret' } },
    btnTwitchDisconnect: { status: 'twitchOAuthStatus' },
    btnYtDisconnect: { status: 'ytOAuthStatus' },
    btnSpDisconnect: { status: 'spOAuthStatus' }
  };
  function deckOAuthSay(id, text, bad) {
    const cfg = DECK_OAUTH_FIELDS[id];
    const st = cfg && document.getElementById(cfg.status);
    if (st) { st.textContent = text; st.style.color = bad ? '#ff7b72' : ''; }
    errorLine.textContent = text;
  }
  function deckSpotifyIdProblem(v) {
    v = String(v || '').trim();
    if (!v) return 'Paste your Spotify app’s Client ID first (developer.spotify.com → your app → Settings).';
    if (/^[0-9a-f]{32}$/i.test(v)) return '';
    if (/^[a-z0-9]{30}$/.test(v)) return 'That is not a Spotify Client ID (it looks like a Twitch app ID). Spotify IDs are 32 characters, 0–9 and a–f: developer.spotify.com → your app → Settings → Client ID.';
    return 'That does not look like a Spotify Client ID (' + v.length + ' characters; expected 32, only 0–9 and a–f). Copy the Client ID, not the secret.';
  }
  function bindOAuthBtn(id, fn) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', async () => {
      try {
        const cfg = DECK_OAUTH_FIELDS[id];
        if (cfg && cfg.fields && window.deck && window.deck.setSettings) {
          const partial = {};
          Object.keys(cfg.fields).forEach(fid => {
            const f = document.getElementById(fid);
            if (!f) return;
            const v = String(f.value || '').trim();
            if (v !== String(appSettings[cfg.fields[fid]] || '')) partial[cfg.fields[fid]] = v;
          });
          if (id === 'btnSpConnect') {
            const f = document.getElementById('setSpotifyId');
            const bad = deckSpotifyIdProblem(f ? f.value : appSettings.spotifyClientId);
            if (bad) { deckOAuthSay(id, bad, true); return; }
          }
          if (Object.keys(partial).length) { Object.assign(appSettings, partial); await window.deck.setSettings(partial); }
        }
        deckOAuthSay(id, 'Working…');
        const res = await fn();
        if (res && res.error) deckOAuthSay(id, res.error, true);
        else if (res && res.message) deckOAuthSay(id, res.message);
        else { errorLine.textContent = ''; refreshOAuthStatus(); }
      } catch (e) { deckOAuthSay(id, String(e.message || e), true); }
    });
  }
  // Live check while typing the Spotify Client ID.
  try {
    const spf = document.getElementById('setSpotifyId');
    if (spf) spf.addEventListener('input', () => {
      const v = spf.value.trim();
      const bad = v ? deckSpotifyIdProblem(v) : '';
      spf.style.borderColor = bad ? '#ff7b72' : '';
      spf.title = bad || '';
      const st = document.getElementById('spOAuthStatus');
      if (st && (bad || st.style.color)) { st.textContent = bad || ''; st.style.color = bad ? '#ff7b72' : ''; }
    });
  } catch (e) {}
  bindOAuthBtn('btnTwitchConnect', () => window.deck.startTwitchOAuth());
  bindOAuthBtn('btnTwitchDisconnect', () => window.deck.disconnectTwitch());
  bindOAuthBtn('btnYtConnect', () => window.deck.startYouTubeOAuth());
  bindOAuthBtn('btnYtDisconnect', () => window.deck.disconnectYouTube());
  bindOAuthBtn('btnSpConnect', () => window.deck.startSpotifyOAuth());
  bindOAuthBtn('btnSpDisconnect', () => window.deck.disconnectSpotify());

  const btnTwitchImport = document.getElementById('btnTwitchImport');
  if (btnTwitchImport) {
    btnTwitchImport.addEventListener('click', async () => {
      try {
        if (!window.deck || !window.deck.importTwitchFollows) {
          errorLine.textContent = 'Import bridge missing — restart Deck fully';
          return;
        }
        // Fast pre-check: never leave the button hanging on network/OAuth.
        try {
          if (window.deck.getOAuthStatus) {
            const st = await Promise.race([
              window.deck.getOAuthStatus(),
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))
            ]);
            if (st && !st.twitch) { errorLine.textContent = 'Connect Twitch first (Settings → Connect Twitch)'; return; }
          }
        } catch (e) {}
        errorLine.textContent = 'Importing Twitch follows…';
        const res = await Promise.race([
          window.deck.importTwitchFollows(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Import timed out — check connection and retry')), 25000))
        ]);
        if (!res || !res.ok) {
          const msg = (res && res.error) || 'Import failed';
          errorLine.textContent = msg;
          return;
        }
        let added = 0;
        (res.follows || []).forEach(f => {
          if (!deckFindFavorite(f.url)) {
            favorites.push({ url: f.url, label: f.label, kind: 'twitch' });
            added++;
          }
        });
        saveFavorites();
        const lib = document.getElementById('library');
        if (lib) lib.classList.remove('collapsed');
        renderFavorites();
        renderChips();
        errorLine.textContent = 'Imported ' + added + ' new Twitch follows (' + (res.follows || []).length + ' total). Open LIBRARY to see them.';
      } catch (e) {
        errorLine.textContent = 'Import error: ' + (e.message || e);
      }
    });
  }
  const btnYtImport = document.getElementById('btnYtImport');
  if (btnYtImport) {
    btnYtImport.addEventListener('click', async () => {
      try {
        if (!window.deck || !window.deck.importYouTubeSubs) {
          errorLine.textContent = 'Import bridge missing — restart Deck fully';
          return;
        }
        // Fast pre-check: never leave the button hanging on network/OAuth.
        try {
          if (window.deck.getOAuthStatus) {
            const st = await Promise.race([
              window.deck.getOAuthStatus(),
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))
            ]);
            if (st && !st.youtube) { errorLine.textContent = 'Connect YouTube first (Settings → Connect YouTube)'; return; }
          }
        } catch (e) {}
        errorLine.textContent = 'Importing YouTube subscriptions…';
        const res = await Promise.race([
          window.deck.importYouTubeSubs(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Import timed out — check connection and retry')), 25000))
        ]);
        if (!res || !res.ok) {
          errorLine.textContent = (res && res.error) || 'Import failed';
          return;
        }
        let added = 0;
        (res.channels || []).forEach(f => {
          if (!deckFindFavorite(f.url)) {
            favorites.push({ url: f.url, label: f.label, kind: f.kind || 'youtube-channel' });
            added++;
          }
        });
        saveFavorites();
        const lib = document.getElementById('library');
        if (lib) lib.classList.remove('collapsed');
        renderFavorites();
        renderChips();
        errorLine.textContent = 'Imported ' + added + ' new YouTube subscriptions (' + (res.channels || []).length + ' total). Open LIBRARY to see them.';
      } catch (e) {
        errorLine.textContent = 'Import error: ' + (e.message || e);
      }
    });
  }

  // Palette: play next in queue
  // (openPalette already defined; patch buildPaletteItems if exists)
  try {
    const _bpi = buildPaletteItems;
    buildPaletteItems = function(q) {
      _bpi(q);
      if (ytQueue.length) {
        paletteItems.unshift({
          label: 'Play next in queue',
          run: () => {
            const next = Math.min(ytQueueIndex + 1, ytQueue.length - 1);
            playQueueIndex(next);
          }
        });
        // re-render list roughly
        if (paletteList) {
          const qq = (q || '').trim().toLowerCase();
          const filtered = paletteItems.filter(it => !qq || it.label.toLowerCase().includes(qq));
          paletteList.innerHTML = '';
          filtered.slice(0, 14).forEach((it, idx) => {
            const div = document.createElement('div');
            div.className = 'palette-item' + (idx === 0 ? ' active' : '');
            div.textContent = it.label;
            div.addEventListener('click', () => { it.run(); closePalette(); });
            paletteList.appendChild(div);
          });
          paletteItems = filtered;
        }
      }
    };
  } catch (e) {}


  // ——— Motion-only slot chrome (not idle hover) ———
  const chromeTimers = {};
  frames.forEach((f, i) => {
    f.addEventListener('mousemove', () => {
      f.classList.add('chrome-visible');
      clearTimeout(chromeTimers[i]);
      chromeTimers[i] = setTimeout(() => f.classList.remove('chrome-visible'), 1200);
    });
    f.addEventListener('mouseleave', () => {
      clearTimeout(chromeTimers[i]);
      f.classList.remove('chrome-visible');
    });
  });

  // Native bar: shows on a real mouse move over the player and hides 2 s
  // after the pointer stops (Chromium also fires mousemove when the page
  // changes under a still cursor, so moves are compared by position). It
  // stays while the pointer is on the bar or one of its menus is open.
  const nvBarTimers = new WeakMap();
  const nvBarPos = { x: -1, y: -1 };
  function nvBarHold(nv) {
    try {
      const bar = nv.querySelector('.nv-bar');
      return !!((bar && bar.matches(':hover')) || nv.querySelector('.pl-menu'));
    } catch (err) { return false; }
  }
  function nvBarShow(nv) {
    nv.classList.add('controls-visible');
    clearTimeout(nvBarTimers.get(nv));
    const arm = () => nvBarTimers.set(nv, setTimeout(() => {
      if (nvBarHold(nv)) { arm(); return; }
      nv.classList.remove('controls-visible');
    }, 2000));
    arm();
  }
  document.addEventListener('mousemove', (e) => {
    try {
      if (e.screenX === nvBarPos.x && e.screenY === nvBarPos.y) return;
      nvBarPos.x = e.screenX; nvBarPos.y = e.screenY;
      const nv = e.target && e.target.closest ? e.target.closest('.nv-wrap') : null;
      if (nv) nvBarShow(nv);
    } catch (err) {}
  }, { passive: true });
  document.addEventListener('mousedown', (e) => {
    try { const nv = e.target && e.target.closest ? e.target.closest('.nv-wrap') : null; if (nv) nvBarShow(nv); } catch (err) {}
  }, true);
  document.addEventListener('mouseout', (e) => {
    try {
      const nv = e.target && e.target.closest ? e.target.closest('.nv-wrap') : null;
      if (!nv || (e.relatedTarget && nv.contains(e.relatedTarget)) || nvBarHold(nv)) return;
      clearTimeout(nvBarTimers.get(nv));
      nvBarTimers.set(nv, setTimeout(() => nv.classList.remove('controls-visible'), 600));
    } catch (err) {}
  }, { passive: true });

  // ——— Local file playback ———
  const fileInput = document.getElementById('fileInput');
  const openFileBtn = document.getElementById('openFileBtn');
  if (openFileBtn && fileInput) {
    // Native open dialog first: it hands back real paths, so the file keeps
    // working after a restart (resume, Continue watching, subtitles, thumbs).
    openFileBtn.addEventListener('click', async () => {
      if (window.deck && window.deck.mediaPick) {
        try {
          const r = await window.deck.mediaPick();
          if (r && r.ok && r.files && r.files.length) { deckOpenLocalPaths(r.files, activeSlot); return; }
          if (r && (r.canceled || r.cancelled)) return;
        } catch (e) {}
      }
      fileInput.click();
    });
    fileInput.addEventListener('change', () => {
      const files = Array.from(fileInput.files || []).filter(Boolean);
      if (!files.length) return;
      // Files with a real path go through the normal file:// route.
      const paths = files.map(f => { try { return (window.deck && window.deck.pathForFile && window.deck.pathForFile(f)) || ''; } catch (e) { return ''; } });
      if (paths.every(Boolean)) { deckOpenLocalPaths(paths, activeSlot); fileInput.value = ''; return; }
      const file = files[0];
      const url = URL.createObjectURL(file);
      const isVideo = (file.type || '').startsWith('video') || /\.(mp4|webm|mkv|mov)$/i.test(file.name);
      const slot = activeSlot;
      setActiveSlot(slot);
      slots[slot] = {
        url: 'file://' + file.name,
        label: file.name,
        kind: isVideo ? 'local-video' : 'local-audio',
        parsed: { kind: isVideo ? 'local-video' : 'local-audio', blobUrl: url, name: file.name },
        muted: false
      };
      try { destroySlotMedia(slot); } catch (e) {}
      try { if (typeof deckClearChapterStrip === 'function') deckClearChapterStrip(slot); } catch (e) {}
      screens[slot].innerHTML = '';
      if (isVideo) {
        const wrap = deckBuildNativePlayer({ src: url, muted: false, urlKey: 'file://' + file.name, label: file.name });
        screens[slot].appendChild(wrap);
        try { if (typeof wdAttach === 'function') wdAttach(slot, wrap.querySelector('.nv-main')); } catch (e) {}
        try { deckAttachSlotAudio(slot); } catch (e) {}
      } else {
        // Unified native player (same bar + fullscreen + auto-hide as
        // video): a bare <audio controls> tag loses its controls in
        // fullscreen, the nv-bar does not.
        const wrap = deckBuildNativePlayer({ src: url, muted: false, urlKey: 'file://' + file.name, label: file.name });
        try {
          wrap.classList.add('nv-audio');
          const art = document.createElement('div');
          art.className = 'nv-art';
          art.innerHTML = '<div class="nv-art-ph">♪</div><div class="nv-art-t"></div>';
          art.querySelector('.nv-art-t').textContent = file.name;
          wrap.insertBefore(art, wrap.firstChild);
        } catch (e) {}
        screens[slot].appendChild(wrap);
        try { if (typeof wdAttach === 'function') wdAttach(slot, wrap.querySelector('.nv-main')); } catch (e) {}
        try { deckAttachSlotAudio(slot); } catch (e) {}
      }
      updateStatus(); updateSlotPicker(); updateSlotChrome();
      stopBtn.disabled = false;
      try { recent = recent.filter(r => r.label !== file.name); recent.unshift({ url: 'file://' + file.name, label: file.name, kind: isVideo ? 'local-video' : 'local-audio' }); saveRecent(); renderChips(); } catch(e){}
      // Bulk drop: everything after the first file joins the media queue
      // (blob URLs live this session — re-open via File after a restart).
      if (files.length > 1) {
        let queued = 0;
        files.slice(1).forEach((f) => {
          try {
            if (!f) return;
            const bu = URL.createObjectURL(f);
            const k = ((f.type || '').startsWith('video') || /\.(mp4|webm|mkv|mov)$/i.test(f.name || '')) ? 'local-video' : 'local-audio';
            ytQueue.push({ url: 'file://' + f.name, label: f.name, kind: k, blobUrl: bu });
            queued++;
          } catch (e) {}
        });
        if (queued) {
          try { saveQueue(); renderQueue(); } catch (e) {}
          try { document.body.classList.remove('queue-hidden'); } catch (e) {}
          try { errorLine.textContent = 'Playing ' + file.name + ' — ' + queued + ' more file' + (queued === 1 ? '' : 's') + ' queued.'; } catch (e) {}
        }
      }
      fileInput.value = '';
    });
  }

