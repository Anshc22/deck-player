  // ═══ Health watchdog: detect stalled / blocked / gone slots ═══
  const WD = {
    slots: {},               // i -> { el, state, attempts, watchStart, lastLoadAt, probedAt, reloadAt, reason }
    tick: 6000,
    loadTimeout: 22000,      // no load event in this window => stalled
    probeEvery: 60000,
    maxReloads: 3
  };
  function wdSt(i) {
    if (!WD.slots[i]) {
      WD.slots[i] = { el: null, state: 'idle', attempts: 0, watchStart: Date.now(), lastLoadAt: 0, probedAt: 0, reloadAt: 0, reason: '' };
    }
    return WD.slots[i];
  }
  function wdEl(i) {
    try { return screens[i].querySelector('iframe, webview, video, audio'); } catch (e) { return null; }
  }
  // Watchdog state resets whenever a slot is (re)built — the tick notices the
  // new element on its own, so every load path is covered.
  function wdSoftReset(i) {
    const st = wdSt(i);
    st.watchStart = Date.now();
    st.lastLoadAt = 0;
    st.reason = '';
    st.state = 'loading';
    return st;
  }
  function wdAttach(i, el) {
    const st = wdSt(i);
    st.el = el;
    wdSoftReset(i);
    if (!el || el.__deckWd) return;
    el.__deckWd = true;
    el.addEventListener('load', () => {
      const s2 = wdSt(i);
      s2.lastLoadAt = Date.now();
      s2.attempts = 0;
      if (s2.state === 'loading' || s2.state === 'stalled') {
        s2.state = 'ok';
        wdClear(i);
      }
    });
    el.addEventListener('error', () => {
      // Native players (local files, direct URLs) say exactly what failed.
      if ((el.tagName === 'VIDEO' || el.tagName === 'AUDIO') && el.error) {
        const c = el.error.code;
        wdMarkProblem(i, 'media', c === 2
          ? 'The file could not be read — it may have been moved or deleted, or its drive / network share is offline.'
          : (c === 3 || c === 4)
            ? 'Deck cannot decode this file. Its video or audio format (for example HEVC / x265 without hardware support, or DTS audio) is not supported here.'
            : 'The file failed to load.');
        return;
      }
      wdMarkProblem(i, 'error', 'The embed failed to load (network or embed block).');
    });
    el.addEventListener('stalled', () => {
      const s2 = wdSt(i);
      if (Date.now() - s2.lastLoadAt > WD.loadTimeout) wdMarkProblem(i, 'no-response', 'The stream stopped responding.');
    });
    // Liveness beyond load events: webview guests + local media.
    try {
      if (el.tagName === 'WEBVIEW' && typeof el.addEventListener === 'function') {
        el.addEventListener('did-finish-load', () => wdAlive(i));
      }
      if ((el.tagName === 'VIDEO' || el.tagName === 'AUDIO') && typeof el.addEventListener === 'function') {
        el.addEventListener('playing', () => wdAlive(i));
        // A file that loaded but is paused (restored session, user paused
        // before it started) is healthy, not "no response".
        el.addEventListener('loadeddata', () => wdAlive(i));
      }
    } catch (e) {}
  }
  // Positive life signal (player talking/playing): never flag this slot.
  function wdAlive(i) {
    try {
      const st = wdSt(i);
      st.lastLoadAt = Date.now();
      st.attempts = 0;
      if (st.state === 'loading' || st.state === 'stalled' || st.state === 'blocked') {
        st.state = 'ok';
      }
      wdClear(i);
    } catch (e) {}
  }

  // Cheap, key-free existence checks (YouTube oEmbed + public channel pages).
  // Only a hard 404/410 is treated as "gone" — anything else is ignored.
  function wdProbeTarget(parsed) {
    try {
      if (!parsed) return null;
      if (parsed.kind === 'youtube' && parsed.id) {
        return 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + parsed.id);
      }
      if (parsed.kind === 'twitch' && parsed.channel) return 'https://www.twitch.tv/' + encodeURIComponent(parsed.channel);
      if (parsed.kind === 'twitch-vod' && parsed.video) return 'https://www.twitch.tv/videos/' + encodeURIComponent(parsed.video);
      if (parsed.kind === 'twitch-clip' && parsed.clip) return 'https://clips.twitch.tv/' + encodeURIComponent(parsed.clip);
      if (parsed.kind === 'kick' && parsed.channel) return 'https://kick.com/' + encodeURIComponent(parsed.channel);
    } catch (e) {}
    return null;
  }
  async function wdProbe(i) {
    const s = slots[i];
    if (!s || !s.parsed) return;
    // Never condemn a slot that has shown life — the probe is only for
    // embeds that never rendered anything (avoids reload loops on healthy video).
    if (wdSt(i).lastLoadAt) return;
    if (!window.deck || !window.deck.probeUrl) return;
    const target = wdProbeTarget(s.parsed);
    if (!target) return;
    const st = wdSt(i);
    st.probedAt = Date.now();
    try {
      const r = await window.deck.probeUrl(target);
      if (!r) return;
      st.exists = !(r.status === 404 || r.status === 410);
      if (r.status === 404 || r.status === 410) {
        wdMarkProblem(i, 'gone', s.parsed.kind === 'youtube'
          ? 'This video is unavailable (deleted, private or region-locked).'
          : 'This channel / video no longer exists (404).');
      } else if ((r.status === 401 || r.status === 403) && s.parsed.kind === 'youtube') {
        // Video exists but the request was refused: the owner disabled
        // embedding (or made it private) — reloading the embed can't fix it.
        wdMarkProblem(i, 'owner-blocked', 'The owner blocked playback outside YouTube.');
      } else if (r.status === 401 || r.status === 403) {
        wdMarkProblem(i, 'owner-blocked', 'The source refused the request — embed may be blocked.');
      } else if (r.ok && st.state === 'gone') {
        wdClear(i);
      }
    } catch (e) {}
  }

  function wdTick() {
    wdPushState();
    if (!DECK25.watchdog) return;
    for (let i = 0; i < MAX_SLOTS; i++) {
      const s = slots[i];
      const st = wdSt(i);
      if (!s) {
        if (st.state !== 'idle' || st.el) {
          st.state = 'idle'; st.el = null; st.attempts = 0; st.reason = '';
          wdClear(i);
        }
        continue;
      }
      const el = wdEl(i);
      if (!el) continue;
      if (el !== st.el) wdAttach(i, el);
      const now = Date.now();
      // An ad playing inside the player is not a problem: badge it, never card it.
      if (wdAdTick(i)) continue;
      // Never loaded → no-response (covers embeds that refuse to render).
      // A Twitch live channel whose page loads fine almost certainly has
      // embeds disabled by the streamer (that block is invisible to us).
      // A native player that already has frames is alive, even when the
      // element was re-attached after 'loadeddata' / 'playing' had fired.
      if (!st.lastLoadAt && (el.tagName === 'VIDEO' || el.tagName === 'AUDIO') && !el.error && (el.readyState >= 2 || el.currentTime > 0)) { wdAlive(i); continue; }
      if (!st.lastLoadAt && now - st.watchStart > WD.loadTimeout && st.state !== 'blocked') {
        const liveTwitch = s.parsed && s.parsed.kind === 'twitch' && !!s.parsed.channel;
        if (liveTwitch && st.exists) wdMarkProblem(i, 'owner-blocked', 'This channel loads, but its embed never answers — the streamer likely disabled embedding.');
        else wdMarkProblem(i, 'no-response', 'No answer from this embed after ' + Math.round(WD.loadTimeout / 1000) + 's.');
        continue;
      }
      // Existence probe at most once a minute per slot.
      if (now - st.probedAt > WD.probeEvery && navigator.onLine) wdProbe(i);
      // Auto-reload with backoff (max 3 tries, then wait for a human).
      // Gone (404) and owner-blocked slots can never come back by reloading
      // — those wait for Retry / the page player instead.
      if (st.state === 'blocked' && (st.reason === 'no-response' || st.reason === 'error' || st.reason === 'stalled') && DECK25.watchdogReload && st.attempts < WD.maxReloads) {
        const wait = 4000 + st.attempts * 6000;
        if (now - st.reloadAt > wait) {
          st.reloadAt = now;
          slotReload(i, true);
        }
      }
    }
  }
  function wdStartWatchdog() {
    clearInterval(WD.timer);
    WD.timer = setInterval(wdTick, WD.tick);
    setTimeout(wdTick, 2500);
  }
  // Reason taxonomy with specific fix hints. Pure (tested):
  // gone = 404/410, owner-blocked = embed refused by uploader/streamer,
  // no-response = embed never answered, ad-playing = muted ad (info only).
  function wdExplain(reason, kind) {
    kind = String(kind || '');
    const yt = kind === 'youtube' || kind === 'youtube-channel';
    const tw = kind === 'twitch' || kind === 'twitch-vod';
    const dead = (kind && kind !== 'youtube-channel' && kind !== 'twitch' && kind !== 'kick') ? 'video / VOD' : 'channel';
    if (kind === 'local-file' || kind === 'local-video' || kind === 'local-audio') return {
      title: 'Can’t play this file',
      msg: 'The file failed to load.',
      hints: ['Moved or renamed? Open it again with File (or from its folder).', 'Unsupported format? Open in default app plays it in your usual player.', 'Network share or USB drive? Check it is connected, then Retry.']
    };
    if (reason === 'gone') return {
      title: 'Gone (404)',
      msg: yt ? 'This video is unavailable (deleted, private or region-locked).' : 'This ' + dead + ' no longer exists (404).',
      hints: ['Open link — if YouTube/Twitch also 404s, it is really gone.', 'Check the channel uploads for a re-upload.', 'More → Library health can prune dead links everywhere at once.']
    };
    if (reason === 'owner-blocked') return {
      title: 'Blocked by owner',
      msg: yt ? 'The uploader disabled playback outside YouTube.' : 'Embedding is disabled for this ' + (tw ? 'channel (streamer setting)' : 'source') + '.',
      hints: yt
        ? ['Page player (button below) plays it inside Deck via the YouTube page.', 'Open link always works — it is a normal YouTube watch page.']
        : ['Open link watches it on the site itself.', 'For Twitch: the streamer must allow embedding; nothing in Deck can override that.']
    };
    if (reason === 'no-response') return {
      title: 'No response',
      msg: 'The embed never answered. The page exists, but nothing renders.',
      hints: ['Retry — embeds often answer on the second try.', 'VPN / ad-blocker / DNS filtering can silently eat embeds.', tw ? 'If the channel page loads fine, the streamer likely disabled embedding (see Blocked by owner).' : 'If it stays dark for days, the source may have blocked embeds.']
    };
    if (reason === 'ad-playing') return {
      title: 'Ad playing',
      msg: 'An ad is playing inside the player — Deck muted it; sound returns when the ad ends.',
      hints: ['Nothing is broken: wait a few seconds.', 'More → Ad history shows every muted ad.']
    };
    return {
      title: 'Load failed',
      msg: 'The embed failed to load (network or embed block).',
      hints: ['Retry first.', 'Offline? Deck shows the same card with no connection.', 'Persistent on one video only → it is probably blocked or gone (see above).']
    };
  }
  // An ad inside the player: info badge, never an error card.
  function wdAdTick(i) {
    try {
      const s = slots[i];
      if (!s || !s._ad) return false;
      const badge = document.getElementById('health' + i);
      if (badge) { badge.className = 'health show ad'; badge.textContent = 'AD'; badge.title = wdExplain('ad-playing', s.parsed && s.parsed.kind).msg; }
      return true;
    } catch (e) { return false; }
  }
  // ═══ Offline / error state per slot (retry button) ═══
  function wdOverlay(i) {
    const frame = frames[i];
    if (!frame) return null;
    let el = frame.querySelector('.slot-offline');
    if (el) return el;
    el = document.createElement('div');
    el.className = 'slot-offline';
    el.setAttribute('data-slot', String(i));
    el.innerHTML =
      '<div class="so-title"></div>' +
      '<div class="so-msg"></div>' +
      '<ul class="so-hints"></ul>' +
      '<div class="so-row">' +
      '<button type="button" class="primary so-retry">Retry</button>' +
      '<button type="button" class="so-page" hidden>Page player</button>' +
      '<button type="button" class="so-restart">Restart stream</button>' +
      '<button type="button" class="so-open">Open link</button>' +
      '<button type="button" class="so-reveal" hidden>Show in folder</button>' +
      '<button type="button" class="so-dismiss">Dismiss</button>' +
      '</div>';
    el.querySelector('.so-retry').addEventListener('click', (e) => { e.stopPropagation(); slotRetry(i); });
    el.querySelector('.so-restart').addEventListener('click', (e) => { e.stopPropagation(); slotRetry(i); });
    el.querySelector('.so-page').addEventListener('click', (e) => {
      e.stopPropagation();
      try { if (typeof deckYtPageFallback === 'function' && deckYtPageFallback(i)) { wdHideOffline(i); return; } } catch (err) {}
      errorLine.textContent = 'Page player needs a YouTube video in this slot.';
    });
    el.querySelector('.so-open').addEventListener('click', (e) => {
      e.stopPropagation();
      const s = slots[i];
      // Local file: hand it to the system's default player.
      if (s && s.url && typeof deckLocalReal === 'function' && deckLocalReal(s.url)) {
        try { if (window.deck && window.deck.localOpen) window.deck.localOpen(s.url).then((r) => { if (!r || !r.ok) errorLine.textContent = 'Could not open the file: ' + ((r && r.error) || 'not found'); }); } catch (err) {}
        return;
      }
      if (s && s.url && window.deck && window.deck.openExternal) { try { window.deck.openExternal(s.url); return; } catch (err) {} }
      if (s && s.url) window.open(s.url, '_blank');
    });
    el.querySelector('.so-reveal').addEventListener('click', (e) => { e.stopPropagation(); const s = slots[i]; if (s && s.url) deckLocalReveal(s.url); });
    el.querySelector('.so-dismiss').addEventListener('click', (e) => { e.stopPropagation(); wdHideOffline(i); });
    frame.appendChild(el);
    return el;
  }
  function wdShowOffline(i, msg, reason) {
    const el = wdOverlay(i);
    if (!el) return;
    const s = slots[i];
    const isFile = !!(s && s.url && typeof deckLocalReal === 'function' && deckLocalReal(s.url));
    const kind = isFile ? 'local-file' : ((s && s.parsed && s.parsed.kind) || (s && s.kind) || '');
    const map = { stalled: 'no-response', blocked: 'error' };
    try {
      const isLocal = isFile || kind === 'local-video' || kind === 'local-audio';
      el.querySelector('.so-open').textContent = isLocal ? 'Open in default app' : 'Open link';
      el.querySelector('.so-open').hidden = isLocal && !isFile;
      el.querySelector('.so-reveal').hidden = !isFile;
      el.querySelector('.so-restart').hidden = isLocal;
    } catch (e) {}
    const ex = wdExplain(map[reason] || reason || 'error', kind);
    el.querySelector('.so-title').textContent = ex.title;
    el.querySelector('.so-msg').textContent = msg || ex.msg;
    try {
      const ul = el.querySelector('.so-hints');
      ul.innerHTML = '';
      ex.hints.forEach(h => { const li = document.createElement('li'); li.textContent = h; ul.appendChild(li); });
    } catch (e) {}
    try {
      const pg = el.querySelector('.so-page');
      const canPage = (reason === 'owner-blocked' || reason === 'gone') && kind === 'youtube' && s && s.parsed && s.parsed.id && !s._ytPage;
      pg.hidden = !canPage;
    } catch (e) {}
    frames[i].classList.add('offline');
    const st = wdSt(i);
    const autoLeft = DECK25.watchdogReload ? Math.max(0, WD.maxReloads - st.attempts) : 0;
    el.querySelector('.so-restart').textContent = autoLeft
      ? 'Retry now (' + autoLeft + ' auto left)'
      : 'Restart stream';
  }
  function wdHideOffline(i) {
    if (frames[i]) frames[i].classList.remove('offline');
  }
  function wdMarkProblem(i, reason, msg) {
    if (i < 0 || i >= MAX_SLOTS || !slots[i]) return;
    const st = wdSt(i);
    const badge = document.getElementById('health' + i);
    if (badge) { badge.className = 'health show blocked'; badge.textContent = reason === 'owner-blocked' ? '⛔' : (reason === 'gone' ? '✕' : '⚠'); badge.title = msg; }
    if (st.state === 'blocked' && st.reason === reason) {
      // Same problem as last tick: keep the card (and badge) pinned so a stray
      // load event can't flip the slot back to "ok" while the error is live.
      wdShowOffline(i, msg, reason);
      return;
    }
    st.state = 'blocked';
    st.reason = reason;
    st.attempts = st.attempts || 0;
    wdShowOffline(i, msg, reason);
    errorLine.textContent = 'Slot ' + (i + 1) + ': ' + msg + ' — use Retry in the slot (or /retry ' + (i + 1) + ').';
  }
  function wdClear(i) {
    const st = wdSt(i);
    st.reason = '';
    wdHideOffline(i);
    // A healthy embed must not erase bandwidth/quality badges: the slot is
    // still capped/paused even though the player is talking.
    try {
      const s = slots[i];
      if (s && s.bwPaused) { setBwBadge(i, true); return; }
      if (s && s._qCap) { deckQBadge(i, true); return; }
    } catch (e) {}
    if (st.state !== 'idle') {
      const badge = document.getElementById('health' + i);
      if (badge && !badge.className.includes('ok')) {
        badge.className = 'health show ok';
        badge.textContent = '●';
        badge.title = 'Embed loaded';
      }
    }
  }

  // Reload the embed without losing per-slot settings. Cross-origin embeds can
  // only be refreshed by re-assigning src; local media gets a real reload().
  function slotReload(i, auto) {
    const s = slots[i];
    if (!s) return false;
    const st = wdSt(i);
    if (auto) st.attempts = (st.attempts || 0) + 1;
    const iframe = screens[i] && screens[i].querySelector('iframe');
    const el = wdEl(i);
    let ok = false;
    try {
      // Native <video>/<audio>: el.load() is fine for plain sources, but it
      // breaks MSE (hls.js) attachments — those rebuild instead.
      if (el && (el.tagName === 'VIDEO' || el.tagName === 'AUDIO')) {
        if (el._deckHls) { rebuildSlotMedia(i); ok = true; }
        else if (typeof el.load === 'function') { el.load(); ok = true; }
      } else if (iframe && iframe.src && /^https?:/i.test(iframe.src)) {
        const u = new URL(iframe.src);
        u.searchParams.set('_deckr', String(Date.now()));
        iframe.src = u.toString();
        ok = true;
      } else if (el && el.tagName === 'WEBVIEW' && typeof el.reload === 'function') {
        // Detached guests throw async "Invalid guestInstanceId" page errors
        // that try/catch cannot swallow — only reload an attached guest.
        if (el.isConnected) { try { el.reload(); ok = true; } catch (e) { ok = false; } }
      } else if (el && typeof el.load === 'function') {
        el.load();
        ok = true;
      }
    } catch (e) { ok = false; }
    if (!ok) {
      try { rebuildSlotMedia(i); ok = true; } catch (e) { ok = false; }
    }
    if (ok) wdSoftReset(i);
    // A re-assigned iframe src keeps the URL's mute flag, but local media and
    // Solo-silenced slots need the audio state re-applied after the reload.
    try { deckReapplySlotMedia(i); } catch (e) {}
    if (auto) {
      const badge = document.getElementById('health' + i);
      if (badge) {
        badge.className = 'health show reloading';
        badge.textContent = '↻' + st.attempts;
        badge.title = 'Watchdog reload attempt ' + st.attempts + ' of ' + WD.maxReloads;
      }
      errorLine.textContent = 'Watchdog: auto-reloading slot ' + (i + 1) + ' (attempt ' + st.attempts + '/' + WD.maxReloads + ').';
    }
    return ok;
  }

  // Manual retry — used by the offline card, the R shortcut and /retry N.
  function slotRetry(i) {
    if (i < 0 || i >= MAX_SLOTS || !slots[i]) {
      errorLine.textContent = 'Nothing loaded in slot ' + (i + 1) + ' to retry.';
      return false;
    }
    const st = wdSt(i);
    st.attempts = 0;
    st.reason = '';
    st.state = 'loading';
    st.probedAt = 0;
    wdHideOffline(i);
    let ok = false;
    try { if (slots[i].parsed) { rebuildSlotMedia(i); ok = true; } } catch (e) { ok = false; }
    if (!ok) ok = slotReload(i, false);
    wdSoftReset(i);
    errorLine.textContent = ok
      ? 'Slot ' + (i + 1) + ' reloaded — watchdog is watching it again.'
      : 'Slot ' + (i + 1) + ' could not be reloaded.';
    return ok;
  }

  function deckFillWatchdogSettings() {
    if (deckEl('setWatchdog')) deckEl('setWatchdog').checked = !!DECK25.watchdog;
    if (deckEl('setWatchdogReload')) deckEl('setWatchdogReload').checked = !!DECK25.watchdogReload;
  }
  function deckSaveWatchdogSettings() {
    DECK25.watchdog = !!(deckEl('setWatchdog') && deckEl('setWatchdog').checked);
    DECK25.watchdogReload = !!(deckEl('setWatchdogReload') && deckEl('setWatchdogReload').checked);
    deckLS('deck_watchdog', DECK25.watchdog ? '1' : '0');
    deckLS('deck_watchdog_reload', DECK25.watchdogReload ? '1' : '0');
    wdStartWatchdog();
  }
  // __deck25 is created in part 22 — defer so these survive it.
  setTimeout(() => { try {
    Object.assign(window.__deck25 || {}, {
      wdExplain: (r, k) => wdExplain(r, k),
      wdState: (i) => { const st = wdSt(i); return { state: st.state, reason: st.reason, attempts: st.attempts, exists: !!st.exists }; },
      wdMark: (i, reason, msg) => { wdMarkProblem(i, reason, msg); const st = wdSt(i); return { state: st.state, reason: st.reason }; },
      wdShow: (i, msg, reason) => { wdShowOffline(i, msg, reason); const el = document.querySelector('.slot-offline[data-slot="' + i + '"]'); return el ? { title: el.querySelector('.so-title').textContent, hints: el.querySelectorAll('.so-hints li').length, page: !el.querySelector('.so-page').hidden } : null; },
      wdHide: (i) => { wdHideOffline(i); return true; },
      wdAd: (i) => wdAdTick(i)
    });
  } catch (e) {} }, 0);
  // ——— end: health watchdog + offline states ———
