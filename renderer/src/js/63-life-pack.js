  // ═══ Life pack ═══
  //   • Binge v2: auto-play the next UNWATCHED item from the same channel when
  //     a video ends; per-series resume positions; per-series intro/recap skip
  //   • Idle auto-pause: VODs + local files pause after X min without input
  //     (live audio is never touched)
  //   • Per-item settings full: mute + theater join speed/volume/quality/cc/zoom
  //     (see 50-per-item-settings.js + 07 slot creation)
  //   • History: notes in full-text search, chat-mentions section, day buckets
  //     with counts (see 48-history-search.js)
  //   • Compact list density for library / queue / history
  //   • Status color language: live red / VOD blue / video gray / upcoming
  //     amber / offline hollow — chips, queue, dashboard, VOD grid, continue
  //   • Tray live indicator (dot + "N live", click opens the live list)
  //   • Notifications v2: quiet hours + per-channel override + Watch/Queue
  //     actions (deckNotify upgrades every alert at once: quiet hours,
  //   • Associated files: media opens as file://, .deckpl imports a playlist
  //   • Minimized-to-tray live pop; metered-connection preload pause;
  //     prevent-sleep while recording
  const LF = { seriesCache: {}, seriesPending: {}, skipDone: {}, popped: {}, lastInput: Date.now(), idleFired: false, recHeld: null };
  const lfGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const lfPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:21', e); } };
  const lfBool = (k, d) => lfGet(k, d ? '1' : '0') === '1';

  // ——— Binge v2: next unwatched ———
  function lfBinge2() { return lfGet('deck_binge2', '1') === '1'; }
  const __playNextInSeriesLf = playNextInSeries;
  playNextInSeries = async function(i) {
    try {
      if (lfBinge2()) {
        const s = slots[i];
        const ch = s && s.url ? await deckBingeChannel(s.url) : null;
        if (ch) {
          let hop = s.url;
          for (let k = 0; k < 8; k++) {
            const nx = await deckBingeNextOf(hop, ch);
            if (!nx || !nx.url) break;
            if (deckCanonUrl(nx.url) === deckCanonUrl(s.url)) break;
            if (!deckIsWatched(nx.url)) {
              loadUrl(nx.url, i);
              errorLine.textContent = 'Binge: next unwatched — “' + String(nx.title || '').slice(0, 70) + '”.';
              return;
            }
            hop = nx.url;
          }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:47', e); }
    return __playNextInSeriesLf.apply(this, arguments);
  };

  // ——— Series keys, positions, skips ———
  const SERPOS_KEY = 'deck_series_pos_v1';
  const SERSKIP_KEY = 'deck_series_skips_v1';
  function lfSeriesPosAll() { try { return JSON.parse(lfGet(SERPOS_KEY, '{}')) || {}; } catch (e) { return {}; } }
  function lfSkipsAll() { try { return JSON.parse(lfGet(SERSKIP_KEY, '{}')) || {}; } catch (e) { return {}; } }
  function lfSeriesKeySync(url) {
    try {
      const p = parseUrl(url);
      if (!p) return null;
      if (p.kind === 'youtube' && p.id) { const v = deckVinfoGet(url); if (v && v.channelId) return 'yt:' + v.channelId; return null; }
      if (p.kind === 'twitch-vod' && p.video) return null;
      if ((p.kind === 'twitch' || p.kind === 'kick') && p.channel) return p.kind.slice(0, 2) + ':' + String(p.channel).toLowerCase();
      if (p.kind === 'kick-vod' && p.channel) return 'ki:' + String(p.channel).toLowerCase();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:64', e); }
    return null;
  }
  async function lfSeriesKey(url) {
    const canon = (function() { try { return deckCanonUrl(url); } catch (e) { return String(url); } })();
    if (LF.seriesCache[canon]) return LF.seriesCache[canon];
    const sync = lfSeriesKeySync(url);
    if (sync) { LF.seriesCache[canon] = sync; return sync; }
    if (LF.seriesPending[canon]) return null;
    LF.seriesPending[canon] = true;
    try {
      const ch = await deckBingeChannel(url);
      if (ch && ch.key) { LF.seriesCache[canon] = ch.key; return ch.key; }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:77', e); }
    return null;
  }
  function lfSlotPos(i) {
    try {
      const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
      if (v && isFinite(v.currentTime) && v.currentTime > 0) return v.currentTime;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:84', e); }
    try { const s = slots[i]; if (s && typeof s.ytTime === 'number' && isFinite(s.ytTime) && s.ytTime > 0) return s.ytTime; } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:85', e); }
    return null;
  }
  // Remember where each series was left (throttled: at most one write per tick).
  setInterval(() => {
    try {
      let dirty = false;
      const all = lfSeriesPosAll();
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.url) continue;
        const t = lfSlotPos(i);
        if (t == null || t < 30) continue;
        lfSeriesKey(s.url);
        const canon = (function() { try { return deckCanonUrl(s.url); } catch (e) { return s.url; } })();
        const key = LF.seriesCache[canon];
        if (!key) continue;
        const prev = all[key];
        if (!prev || prev.url !== s.url || Math.abs((prev.t || 0) - t) > 20) {
          all[key] = { url: s.url, t: Math.round(t), label: String(s.label || '').slice(0, 80), ts: Date.now() };
          dirty = true;
        }
      }
      if (dirty) { const ks = Object.keys(all); while (ks.length > 60) delete all[ks.shift()]; lfPut(SERPOS_KEY, JSON.stringify(all)); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:109', e); }
  }, 30000);
  function lfSeriesList() {
    const all = lfSeriesPosAll();
    return Object.keys(all).map(k => Object.assign({ key: k }, all[k])).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }
  function lfSeriesOpen() {
    const rows = lfSeriesList();
    const bd = msModal('lfSeriesModal', '<h2>Continue a series</h2><p class="hint">Where you left each channel’s videos / VODs. Click to resume — the list stays open.</p><div class="ev-list" id="lfSeriesList"></div><div class="actions"><button type=\"button\" id=\"lfSeriesClear\">Forget all</button><button type=\"button\" class=\"primary\" id=\"lfSeriesClose\">Close</button></div>', 'ms-modal');
    const paint = () => {
      const list = lfSeriesList();
      bd.querySelector('#lfSeriesList').innerHTML = list.length ? list.map((r, j) => '<div class=\"lp-series-row\" data-j=\"' + j + '\"><span class=\"lp-m\"></span><span class=\"lp-s\"></span></div>').join('') : '<div class=\"ms-empty\">Nothing yet — play videos from a channel and Deck remembers the spot.</div>';
      bd.querySelectorAll('.lp-series-row').forEach((row, j) => {
        const r = list[j];
        let seriesName = (r.label || r.url || '').slice(0, 70);
        try { if (typeof deckFriendlyLabel === 'function' && r.url) seriesName = deckFriendlyLabel(r.url, seriesName); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:124', e); }
        row.querySelector('.lp-m').textContent = seriesName;
        row.querySelector('.lp-s').textContent = (r.t ? fmtTime(r.t) + ' · ' : '') + deckAgo(r.ts);
      });
      bd.querySelector('#lfSeriesList')._rows = list;
    };
    paint();
    bd.querySelector('#lfSeriesList').addEventListener('click', (e) => {
      const row = e.target.closest('.lp-series-row');
      if (!row) return;
      const r = bd.querySelector('#lfSeriesList')._rows[+row.dataset.j];
      if (!r) return;
      loadUrl(r.url, activeSlot);
      if (r.t) setTimeout(() => { try { for (let k = 0; k < MAX_SLOTS; k++) if (slots[k] && slots[k].url === r.url) { deckSeekSlot(k, r.t); break; } } catch (err) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:137', err); } }, 2600);
    });
    bd.querySelector('#lfSeriesClear').addEventListener('click', () => { lfPut(SERPOS_KEY, '{}'); paint(); });
    bd.querySelector('#lfSeriesClose').addEventListener('click', () => bd.remove());
    return bd;
  }
  // Intro / recap skip windows per series: { key: { intro: [a,b], recap: [a,b], label } }
  function lfSkipAt(key, t) {
    try {
      const e = lfSkipsAll()[key];
      if (!e) return null;
      for (const k of ['intro', 'recap']) {
        const w = e[k];
        if (w && t >= w[0] && t < w[1]) return w[1] + 0.5;
      }
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:152', err); }
    return null;
  }
  function lfSkipSet(key, which, a, b, label) {
    const all = lfSkipsAll();
    const e = all[key] || {};
    e[which] = [Math.max(0, a), Math.max(a + 1, b)];
    if (label) e.label = String(label).slice(0, 60);
    all[key] = e;
    lfPut(SERSKIP_KEY, JSON.stringify(all));
    return e;
  }
  function lfParseTs(s) {
    s = String(s || '').trim();
    if (/^\d+(\.\d+)?$/.test(s)) return +s;
    const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    return m ? (+m[1] || 0) * 3600 + (+m[2]) * 60 + (+m[3]) : NaN;
  }
  async function lfSkipPrompt() {
    const s = slots[activeSlot];
    if (!s || !s.url) { errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty.'; return; }
    const key = await lfSeriesKey(s.url);
    if (!key) { errorLine.textContent = 'Could not tell which series this is yet — play a little first.'; return; }
    const cur = lfSkipsAll()[key] || {};
    const v = await askText('Skip intro / recap for this series', (cur.intro ? cur.intro.join('-') : '') + (cur.recap ? '  recap ' + cur.recap.join('-') : ''), 'Seconds or m:ss, e.g. “0-85” for the intro and “720-810” for the recap. One or both: “0-85 recap 720-810”. Empty clears.');
    if (v == null) return;
    const t = String(v).trim();
    if (!t) { const all = lfSkipsAll(); delete all[key]; lfPut(SERSKIP_KEY, JSON.stringify(all)); errorLine.textContent = 'Series skips cleared.'; return; }
    const mIntro = t.match(/(\d+(?::\d{1,2})?(?::\d{2})?)\s*[-–]\s*(\d+(?::\d{1,2})?(?::\d{2})?)/);
    const mRecap = t.match(/recap\s+(\d+(?::\d{1,2})?(?::\d{2})?)\s*[-–]\s*(\d+(?::\d{1,2})?(?::\d{2})?)/i);
    if (!mIntro && !mRecap) { errorLine.textContent = 'Could not read that — try “0-85” or “0-85 recap 720-810”.'; return; }
    if (mIntro) { const a = lfParseTs(mIntro[1]), b = lfParseTs(mIntro[2]); if (isFinite(a) && isFinite(b) && b > a) lfSkipSet(key, 'intro', a, b, s.label); }
    if (mRecap) { const a = lfParseTs(mRecap[1]), b = lfParseTs(mRecap[2]); if (isFinite(a) && isFinite(b) && b > a) lfSkipSet(key, 'recap', a, b, s.label); }
    for (let k = 0; k < MAX_SLOTS; k++) { try { if (slots[k]) delete slots[k]._skipDone; } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:185', e); } }
    errorLine.textContent = 'Series skips saved — intro/recap parts jump ahead automatically.';
  }
  setInterval(() => {
    try {
      if (lfGet('deck_skip_intro', '1') !== '1') return;
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.url) continue;
        const canon = (function() { try { return deckCanonUrl(s.url); } catch (e) { return s.url; } })();
        const key = LF.seriesCache[canon] || lfSeriesKeySync(s.url);
        if (!key) continue;
        const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
        if (v && isFinite(v.currentTime)) {
          const to = lfSkipAt(key, v.currentTime);
          const doneK = canon + '@' + Math.round(v.currentTime);
          if (to != null && !s._skipDone) {
            s._skipDone = doneK;
            try { v.currentTime = Math.min(to, (v.duration || to + 1) - 0.5); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:203', e); }
            errorLine.textContent = 'Slot ' + (i + 1) + ': skipped the ' + fmtTime(v.currentTime) + ' intro/recap.';
          } else if (to == null && s._skipDone) s._skipDone = null;
          continue;
        }
        if (typeof s.ytTime === 'number' && isFinite(s.ytTime)) {
          const to = lfSkipAt(key, s.ytTime);
          if (to != null && !s._skipDone) {
            s._skipDone = canon + '@' + Math.round(s.ytTime);
            const f = screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]');
            if (f && f.contentWindow) { try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [to, true] }), '*'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:213', e); } }
            errorLine.textContent = 'Slot ' + (i + 1) + ': skipped the intro/recap.';
          } else if (to == null && s._skipDone) s._skipDone = null;
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:218', e); }
  }, 1500);

  // ——— Idle auto-pause ———
  function lfIdleMin() { return Math.max(0, parseInt(lfGet('deck_idle_min', '0'), 10) || 0); }
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousedown'].forEach(ev => {
    try { window.addEventListener(ev, () => { LF.lastInput = Date.now(); LF.idleFired = false; }, { capture: true, passive: true }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:224', e); }
  });
  function lfIdleDue() {
    const m = lfIdleMin();
    if (!m) return false;
    return Date.now() - LF.lastInput >= m * 60000;
  }
  function lfIdlePauseNow() {
    let n = 0;
    try {
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.parsed) continue;
        const k = s.parsed.kind || '';
        const isLiveKind = k === 'twitch' || k === 'kick' || k === 'youtube-channel';
        const liveNow = liveStatus[s.url] === 'on';
        if (isLiveKind || liveNow) continue;   // live audio is never touched
        if (!/^(youtube|twitch-vod|kick-vod|local|direct|file)/.test(k)) continue;
        const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video, audio'));
        if (v && !v.paused) { try { v.pause(); n++; } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:243', e); } continue; }
        const f = screens[i] && screens[i].querySelector('iframe[src*="youtube.com"]');
        if (f && f.contentWindow && !s.userPaused) {
          try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*'); n++; } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:246', e); }
          s.userPaused = true;
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:250', e); }
    return n;
  }
  setInterval(() => {
    try {
      if (!lfIdleDue() || LF.idleFired) return;
      const n = lfIdlePauseNow();
      LF.idleFired = true;
      if (n) errorLine.textContent = 'Idle ' + lfIdleMin() + ' min — paused ' + n + ' video' + (n === 1 ? '' : 's') + ' (live keeps playing). Press play to resume.';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:259', e); }
  }, 30000);

  // ——— Compact list density ———
  function lfDensityApply() {
    try { document.body.classList.toggle('list-compact', lfGet('deck_list_density', 'comfortable') === 'compact'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:264', e); }
  }
  lfDensityApply();

  // ——— Status color language ———
  const ST_META = {
    live: { emoji: '🔴', label: 'live' }, vod: { emoji: '🔵', label: 'VOD' },
    video: { emoji: '⚪', label: 'video' }, upcoming: { emoji: '🟡', label: 'upcoming' },
    offline: { emoji: '⚫', label: 'offline' }
  };
  function lfUpcomingKey(url) {
    try {
      const evs = (typeof EV !== 'undefined' && EV.list) || [];
      if (!evs.length) return false;
      const p = parseUrl(url);
      if (!p) return false;
      if (p.kind === 'youtube' && p.id) return evs.some(e => e.key === 'yt:' + p.id);
      if (p.kind === 'twitch' && p.channel) return evs.some(e => e.key.indexOf('tw:' + String(p.channel).toLowerCase() + ':') === 0);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:282', e); }
    return false;
  }
  function lfStatusOf(url) {
    try {
      if (liveStatus[url] === 'on') return 'live';
      const p = parseUrl(url);
      const k = (p && p.kind) || '';
      if (lfUpcomingKey(url)) return 'upcoming';
      if (k === 'twitch' || k === 'kick' || k === 'youtube-channel') return liveStatus[url] === 'off' ? 'offline' : 'video';
      if (k === 'youtube' || k === 'twitch-vod' || k === 'kick-vod' || k === 'twitch-clip') return 'vod';
      return 'video';
    } catch (e) { return 'video'; }
  }
  function lfDot(el, url) {
    try {
      const st = lfStatusOf(url);
      let d = el.querySelector(':scope > .st-dot');
      if (!d) { d = document.createElement('span'); d.className = 'st-dot'; el.insertBefore(d, el.firstChild); }
      d.className = 'st-dot st-' + st;
      const tip = ST_META[st].emoji + ' ' + ST_META[st].label;
      // Favorite chips strip titles into data-fulltitle on arrival; writing
      // the title again each paint just ping-ponged the attribute.
      if (el.closest('#favChips')) { if (d.dataset.fulltitle !== tip) d.title = tip; }
      else d.title = tip;
      if (el.dataset.stp !== st) el.dataset.stp = st;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:308', e); }
  }
  function lfStatusPaint() {
    try {
      document.querySelectorAll('#favChips .chip[data-url]').forEach(c => { if (c.dataset.url) lfDot(c, c.dataset.url); });
      const ql = document.getElementById('queueList');
      if (ql) Array.from(ql.children).forEach((row, j) => { if (ytQueue[j] && row.classList && row.classList.contains('queue-item')) lfDot(row, ytQueue[j].url); });
      document.querySelectorAll('#dashItems .item').forEach(it => {
        const b = it.querySelector('button[data-url]');
        if (b && b.dataset.url) lfDot(it, b.dataset.url);
      });
      // VOD browser cards and Continue Watching cards are always VODs (blue)
      // — the dot is redundant and collides with the NEW badge / progress
      // bar, so strip any dots there instead of painting them.
      try { document.querySelectorAll('#vodBrowser .vb-card > .st-dot').forEach(d => d.remove()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:322', e); }
      try { document.querySelectorAll('#continueList .continue-card > .st-dot').forEach(d => d.remove()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:323', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:324', e); }
  }
  try { const __rfLf = renderFavorites; renderFavorites = function() { if(!DeckPanelRuntime.owns('favorites'))return; const r = __rfLf.apply(this, arguments); try { lfStatusPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:326', e); } return r; }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:326', e); }
  try {  deckHook('renderQueue', '63-life-pack-__rqLf', function(next, args) { const __rqLf = function() { return next(Array.from(arguments)); }; return (function() { const r = __rqLf.apply(this, arguments); try { lfStatusPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:327', e); } return r; }).apply(this, args); }, { order: deckWrapperOrder() }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:327', e); }
  try { const __rcLf = renderContinue; renderContinue = function() { if(!DeckPanelRuntime.owns('continue'))return; const r = __rcLf.apply(this, arguments); try { lfStatusPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:328', e); } return r; }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:328', e); }
  try { const __vbLf = vbRender; vbRender = function() { const r = __vbLf.apply(this, arguments); try { lfStatusPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:329', e); } return r; }; } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:329', e); }
  deckEvery(20000, lfStatusPaint);
  setTimeout(lfStatusPaint, 2500);

  // ——— Notifications v2: quiet hours + per-channel override + actions ———
  const NQ_KEY = 'deck_notif_quiet_v1';
  const NCH_KEY = 'deck_notif_ch_v1';
  function lfQuiet() { try { return JSON.parse(lfGet(NQ_KEY, '{"on":false,"from":"23:00","to":"07:00"}')); } catch (e) { return { on: false }; } }
  function lfQuietSet(o) { lfPut(NQ_KEY, JSON.stringify(o)); }
  function lfHM(s) { const m = String(s || '').match(/^(\d{1,2}):(\d{2})/); return m ? (+m[1]) * 60 + (+m[2]) : null; }
  function lfQuietActive(now) {
    const q = lfQuiet();
    if (!q.on) return false;
    const f = lfHM(q.from), t = lfHM(q.to);
    if (f == null || t == null) return false;
    const d = now || new Date();
    const cur = d.getHours() * 60 + d.getMinutes();
    return f <= t ? (cur >= f && cur < t) : (cur >= f || cur < t);
  }
  function lfChanKey(url) {
    try {
      if (typeof cpScopeKey === 'function') return cpScopeKey(url);
      const c = deckChannelOf(url);
      if (c && c.channel) return c.platform + ':' + String(c.channel).toLowerCase().replace(/^@/, '');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:353', e); }
    return null;
  }
  function lfNchAll() { try { return JSON.parse(lfGet(NCH_KEY, '{}')) || {}; } catch (e) { return {}; } }
  function lfNchMode(key) { return lfNchAll()[key] || 'default'; }
  function lfNchSet(key, mode) { const m = lfNchAll(); if (mode === 'default') delete m[key]; else m[key] = mode; lfPut(NCH_KEY, JSON.stringify(m)); }
  function lfNchOpen() {
    const bd = msModal('lfNchModal', '<h2>Channel notification overrides</h2><p class=\"hint\">“Always” toasts even in quiet hours; “Never” stays silent. Everything else follows the global switch + quiet hours.</p><div class=\"ev-list\" id=\"lfNchList\"></div><div class=\"actions\"><button type=\"button\" class=\"primary\" id=\"lfNchClose\">Done</button></div>', 'ms-modal');
    const paint = () => {
      const m = lfNchAll();
      const ks = Object.keys(m);
      bd.querySelector('#lfNchList').innerHTML = ks.length ? ks.map(k => '<div class=\"nch-row\" data-k=\"' + escHtml(k) + '\"><b></b><select data-m=\"1\"><option value=\"on\">Always</option><option value=\"off\">Never</option></select><button type=\"button\" data-x=\"1\">×</button></div>').join('') : '<div class=\"ms-empty\">No overrides. Mute a channel from its favorite chip (right-click ▸ Notifications…).</div>';
      bd.querySelectorAll('.nch-row').forEach(row => {
        const k = row.dataset.k;
        row.querySelector('b').textContent = k;
        row.querySelector('select').value = m[k] || 'on';
      });
    };
    paint();
    bd.querySelector('#lfNchList').addEventListener('change', (e) => {
      const row = e.target.closest('.nch-row');
      if (row && e.target.dataset.m) lfNchSet(row.dataset.k, e.target.value === 'off' ? 'off' : 'on');
    });
    bd.querySelector('#lfNchList').addEventListener('click', (e) => {
      const row = e.target.closest('.nch-row');
      if (row && e.target.dataset.x) { lfNchSet(row.dataset.k, 'default'); paint(); }
    });
    bd.querySelector('#lfNchClose').addEventListener('click', () => bd.remove());
    return bd;
  }
  // Central alert path for every toast (live, mentions, rules, uploads).
  // window.deck is a frozen bridge so it cannot be wrapped in place — every
  // caller goes through this helper instead. It applies quiet hours +
  // per-channel overrides, adds Watch/Queue actions, shows an in-app
  // toaster, then fires the OS notification via the bridge.
  // Video thumbnail for an alert URL (YouTube ids + Twitch live previews are
  // public and key-free; Kick needs its API, so those fall back to avatar).
  function deckNotifThumb(p) {
    try {
      if (p.thumbUrl && /^https?:\/\//i.test(p.thumbUrl)) return p.thumbUrl;
      const url = String(p.url || '');
      const m = url.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
      if (m) return 'https://i.ytimg.com/vi/' + m[1] + '/mqdefault.jpg';
      try {
        const lv = (typeof ytLiveVideo !== 'undefined' && (ytLiveVideo[p.url] || ytLiveVideo[url])) || null;
        if (lv) return 'https://i.ytimg.com/vi/' + lv + '/mqdefault.jpg';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:399', e); }
      try {
        const q = parseUrl(url);
        if (q && q.kind === 'twitch' && q.channel) return 'https://static-cdn.jtvnw.net/previews-ttv/live_user_' + String(q.channel).toLowerCase() + '-320x180.jpg';
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:403', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:404', e); }
    return '';
  }
  // Composite notification image: video thumbnail with the circular channel
  // avatar overlaid (bottom-left). Never return a thumbnail-only composite:
  // the native path can load the portrait even when canvas CORS fails.
  function deckNotifImageValid(value) {
    return typeof value === 'string' && /^(https?:\/\/|data:image\/[a-z0-9.+-]+;base64,)/i.test(value);
  }
  function deckNotifWait(work, ms) {
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), ms);
      Promise.resolve(work).then(value => { clearTimeout(timer); resolve(value); }, () => { clearTimeout(timer); resolve(null); });
    });
  }
  var deckNotifAvatarRequests = new Map();
  function deckNotifAvatar(url) {
    if (!url || typeof deckAvatarResolve !== 'function') return Promise.resolve(null);
    if (deckNotifAvatarRequests.has(url)) return deckNotifAvatarRequests.get(url);
    const resolveAvatar = Promise.resolve().then(() => deckAvatarResolve(url)).then(avatar => {
      if (!deckNotifImageValid(avatar)) return null;
      try { avatarCacheSet(url, avatar); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:425', e); }
      return avatar;
    }).catch(() => null);
    // Every waiter gets the same budget, including concurrent alerts.
    const work = deckNotifWait(resolveAvatar, 1500).finally(() => {
      if (deckNotifAvatarRequests.get(url) === work) deckNotifAvatarRequests.delete(url);
    });
    deckNotifAvatarRequests.set(url, work);
    // A stalled provider must not delay alerts or keep this map growing.
    return work;
  }
  function deckNotifComposite(thumbUrl, avatarUrl) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
      const timer = setTimeout(() => finish(null), 2500);
      const load = (u) => new Promise((res) => {
        if (!deckNotifImageValid(u)) return res(null);
        const im = new Image();
        const timer = setTimeout(() => { im.onload = im.onerror = null; im.src = ''; res(null); }, 2400);
        const end = value => { clearTimeout(timer); im.onload = im.onerror = null; res(value); };
        im.crossOrigin = 'anonymous';
        im.onload = () => end(im);
        im.onerror = () => end(null);
        im.src = u;
      });
      Promise.all([load(thumbUrl), load(avatarUrl)]).then(([ti, ai]) => {
        try {
          if (!ai || !ti) return finish(null);
          const cv = document.createElement('canvas');
          cv.width = 360; cv.height = 200;
          const cx = cv.getContext('2d');
          const s = Math.max(360 / ti.naturalWidth, 200 / ti.naturalHeight);
          const w = ti.naturalWidth * s, h = ti.naturalHeight * s;
          cx.drawImage(ti, (360 - w) / 2, (200 - h) / 2, w, h);
          cx.save();
          cx.beginPath(); cx.arc(46, 154, 32, 0, 7); cx.clip();
          cx.drawImage(ai, 14, 122, 64, 64);
          cx.restore();
          cx.beginPath(); cx.arc(46, 154, 32, 0, 7);
          cx.strokeStyle = 'rgba(255,255,255,0.85)'; cx.lineWidth = 3; cx.stroke();
          finish(cv.toDataURL('image/jpeg', 0.85));
        } catch (e) { finish(null); }
      });
    });
  }
  const DECK_NOTIFY_RECENT = {};
  // Declared here (it used to be an implicit global); callers check typeof.
  var deckNotify = function(p) {
    try {
      p = Object.assign({}, p || {});
      // Secondary windows never notify: the main window owns alerts, so one
      // event means one toast + one OS notification (no doubles).
      if (typeof deckSecondaryAll === 'function' && deckSecondaryAll()) return Promise.resolve({ ok: true, secondary: true });
      // Two independent channels. Both off means no live/mention alerts at
      // all; Windows-only also suppresses the in-app toast.
      const deckOn = !(typeof appSettings === 'object' && appSettings && appSettings.notifyDeck === false);
      const systemOn = !!(typeof appSettings === 'object' && appSettings && appSettings.notifySystem);
      if (!deckOn && !systemOn) return Promise.resolve({ ok: false, suppressed: 'off' });
      let item = null, identity = null;
      try { if (Number.isInteger(p.slot) && p.slot >= 0) item = slots[p.slot] || null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:480', e); }
      // Context is separate from the click URL: mentions/highlights focus
      // their slot, and an upload opens the video rather than its channel.
      const contextUrl = p.channelUrl || p.url || (item && item.url) || '';
      try { if (contextUrl) identity = deckChannelNoticeIdentity(contextUrl, item && item.url === contextUrl ? item : null); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:484', e); }
      const avatarUrl = (identity && identity.channelUrl) || contextUrl;
      const key = contextUrl ? lfChanKey(contextUrl) : null;
      const mode = key ? lfNchMode(key) : 'default';
      if (mode === 'off') return Promise.resolve({ ok: false, suppressed: 'channel' });
      // Go-live alerts: one per channel per live session, whichever path
      // gets there first (see deckLiveAlertClaim).
      if (p.liveKey && !p.liveClaimed && typeof deckLiveAlertClaim === 'function' && !deckLiveAlertClaim(p.liveKey)) return Promise.resolve({ ok: false, suppressed: 'live-repeat' });
      // The same notice twice in a short window (two paths, one event).
      try {
        const dk = String(p.title || '') + '|' + String(p.body || '') + '|' + (key || contextUrl || '');
        const now = Date.now();
        Object.keys(DECK_NOTIFY_RECENT).forEach(k => { if (now - DECK_NOTIFY_RECENT[k] > 120000) delete DECK_NOTIFY_RECENT[k]; });
        if (DECK_NOTIFY_RECENT[dk]) return Promise.resolve({ ok: false, suppressed: 'duplicate' });
        DECK_NOTIFY_RECENT[dk] = now;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:499', e); }
      if (mode !== 'on' && lfQuietActive()) return Promise.resolve({ ok: false, suppressed: 'quiet' });
      if (p.url && !p.actions) p.actions = [{ id: 'watch', title: 'Watch now' }, { id: 'queue', title: 'Queue' }];
      let av = deckNotifImageValid(p.avatar) ? p.avatar : identity && deckNotifImageValid(identity.avatar) ? identity.avatar : null;
      let plat = identity && identity.platform || '';
      try { if (!plat && contextUrl) plat = deckPlatOf(contextUrl); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:504', e); }
      if (!p.channelName && identity && plat) p.channelName = identity.name;
      if (av) p.avatar = av;
      try {
        // toast:false — the caller already showed its own in-app notice.
        if (deckOn && typeof deckToast === 'function' && p.toast !== false) {
          deckToast(String(p.title || 'Live now') + (p.body ? ' — ' + String(p.body).slice(0, 160) : ''), 'info', {
            avatar: av, platform: plat, url: avatarUrl, channelName: p.channelName
          });
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:514', e); }
      const thumb = deckNotifThumb(p);
      if (thumb && !p.thumbUrl) p.thumbUrl = thumb;
      const fire = () => {
        try { if (window.deck && window.deck.notifyLive) return window.deck.notifyLive(p); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:518', e); }
        return Promise.resolve({ ok: true, toastOnly: true });
      };
      const send = async resolved => {
        if (deckNotifImageValid(resolved)) { av = resolved; p.avatar = resolved; }
        if (thumb && av) {
          const composite = await deckNotifComposite(thumb, av).catch(() => null);
          if (composite) p.composite = composite;
        }
        return fire();
      };
      // Cold caches need the same portrait resolution as in-app toasts.
      // Native downloading doesn't require the provider to allow canvas CORS.
      return av || !plat ? send(av) : deckNotifAvatar(avatarUrl).then(send);
    } catch (e) {
      try { if (window.deck && window.deck.notifyLive) return window.deck.notifyLive(p); } catch (e2) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:533', e2); }
      return Promise.resolve({ ok: false });
    }
  };
  try { deckNotify = deckHookable('notify', deckNotify); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:537', e); }   // hooks: 01a
  try {
    if (window.deck && window.deck.onNotifAction) window.deck.onNotifAction((d) => {
      try {
        const url = d && d.url;
        if (!url) return;
        if (d.action === 'queue' || d.action === 'library') {
          const label = (d.title && String(d.title).slice(0, 80)) || (function() { try { return deckBestLabel(url, ''); } catch (e) { return ''; } })() || String(url).slice(0, 80);
          if (d.action === 'queue' && window.DeckPlayQueue && typeof window.DeckPlayQueue.add === 'function') {
            window.DeckPlayQueue.add(url, label);
            errorLine.textContent = 'Added to Media queue from notification.';
          } else {
            if (deckInQueue(url) < 0) {
              ytQueue.push({ url, label });
              saveQueue(); renderQueue();
            }
            errorLine.textContent = 'Added to Media library from notification.';
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:552', e); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:554', e); }

  // ——— Tray live indicator + click checks live elsewhere ———
  // The Who-is-live dashboard is gone; a tray click opens the category
  // browser so live channels stay one click away without touching slots.
  function lfOpenLive() {
    try {
      if (typeof catOpen === 'function') { catOpen(); return; }
      const live = (favorites || []).filter(f => liveStatus[f.url] === 'on');
      errorLine.textContent = live.length ? live.map(f => f.label || f.url).slice(0, 6).join(', ') : 'No favorites live right now.';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:564', e); }
  }
  setInterval(() => {
    try {
      const live = (favorites || []).filter(f => liveStatus[f.url] === 'on');
      if (window.deck && window.deck.trayLive) window.deck.trayLive({ count: live.length }).catch(() => {});
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:570', e); }
  }, 30000);
  setTimeout(() => {
    try {
      const live = (favorites || []).filter(f => liveStatus[f.url] === 'on');
      if (window.deck && window.deck.trayLive) window.deck.trayLive({ count: live.length }).catch(() => {});
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:576', e); }
  }, 12000);
  try { if (window.deck && window.deck.onShowLiveList) window.deck.onShowLiveList(() => lfOpenLive()); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:578', e); }

  // ——— Associated files: .deckpl import ———
  function lfPlImportContent(content, name) {
    const t = String(content || '').trim();
    if (!t) { errorLine.textContent = 'That playlist file is empty.'; return null; }
    let obj = null;
    try {
      if (t.indexOf('deckpl1.') === 0) obj = JSON.parse(decodeURIComponent(escape(atob(t.slice(8)))));
      else obj = JSON.parse(t);
    } catch (e) { errorLine.textContent = 'Could not read ' + (name || 'that playlist file') + ' as a Deck playlist.'; return null; }
    const items = (obj && obj.items) || [];
    if (!items.length) { errorLine.textContent = (name || 'Playlist') + ' has no items.'; return null; }
    const nm = String((obj && obj.name) || name || 'Imported').replace(/\.deckpl$/i, '').slice(0, 60);
    const added = deckPlAddItems(nm, items.map(it => ({ url: it.url, label: it.label || it.url })));
    errorLine.textContent = 'Imported playlist ' + nm + ' (' + added + ' new items).';
    return { name: nm, n: added };
  }
  try {
    if (window.deck && window.deck.onOpenPlaylistFile) window.deck.onOpenPlaylistFile((d) => lfPlImportContent(d && d.content, d && d.name));
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:598', e); }

  // ——— Minimized-to-tray live pop ———
  // Session floor: lives already running at boot are marked popped silently
  // on the first pass — only a fresh off→on while open pops + toasts.
  setInterval(() => {
    try {
      if (lfGet('deck_min_livepop', '0') !== '1') return;
      if (!appSettings.startMinimized) return;
      if (slots.some(Boolean)) return;
      const live = (favorites || []).filter(f => liveStatus[f.url] === 'on' && !LF.popped[f.url]);
      if (!live.length) return;
      live.forEach(f => { LF.popped[f.url] = 1; });
      let baselining = false;
      try { if (!window.__deckLivePopBased) { window.__deckLivePopBased = true; baselining = true; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:612', e); }
      if (baselining) return;
      if (window.deck && window.deck.showWindow) window.deck.showWindow().catch(() => {});
      let popName = live[0].label || '';
      try { if (typeof deckFriendlyLabel === 'function') popName = deckFriendlyLabel(live[0].url, popName); } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:616', e); }
      deckNotify({ title: 'LIVE: ' + popName, body: popName + (live.length > 1 ? ' (+' + (live.length - 1) + ' more)' : ''), url: live[0].url, liveKey: live[0].url });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:618', e); }
  }, 45000);

  // ——— Power / network awareness ———
  function lfMetered() {
    try {
      const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (c && (c.saveData || c.type === 'cellular')) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:626', e); }
    return false;
  }
  window.__deckNoPreload = function() {
    try { return lfMetered() && lfGet('deck_metered_preload', '1') === '1'; } catch (e) { return false; }
  };
  setInterval(() => {
    try {
      const active = (typeof deckRec !== 'undefined' && deckRec.active) || (typeof deckAudioRec !== 'undefined' && deckAudioRec.active);
      if (!!active === !!LF.recHeld || !window.deck || !window.deck.recPower) return;
      LF.recHeld = !!active;
      window.deck.recPower(!!active).catch(() => {});
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:638', e); }
  }, 5000);

  // ——— History: chat-mentions section + day-bucket counts ———
  const __deckHistOpenLf = deckHistOpen;
  deckHistOpen = function() {
    const r = __deckHistOpenLf.apply(this, arguments);
    try {
      const bd = document.getElementById('histSearchModal');
      const bar = bd && bd.querySelector('.hs-filters');
      if (bar && !bar.querySelector('#hsChat')) { // last item of the filter row, next to the other filters
        const lab = document.createElement('label');
        lab.className = 'hs-chat';
        lab.title = 'Also search chat day-logs for the same text';
        lab.style.cssText = 'display:flex;align-items:center;gap:4px;font-size:calc(12px * var(--font-scale, 1));color:var(--text-dim);white-space:nowrap;cursor:pointer;';
        lab.innerHTML = '<input type=\"checkbox\" id=\"hsChat\"> Include chat logs';
        bar.appendChild(lab);
        lab.querySelector('input').checked = lfBool('deck_hist_chat', false);
        lab.querySelector('input').addEventListener('change', (e) => { lfPut('deck_hist_chat', e.target.checked ? '1' : '0'); deckHistRender(); });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:658', e); }
    return r;
  };
  const __deckHistRenderLf = deckHistRender;
  deckHistRender = function() {
    const r = __deckHistRenderLf.apply(this, arguments);
    try {
      const bd = document.getElementById('histSearchModal');
      const box = bd && bd.querySelector('.hs-list');
      if (!box) return r;
      // Day buckets: Today / Yesterday prefix + counts.
      const today=DeckDateTime.format(Date.now(),'yyyy-MM-dd',deckDatePrefs(),'date'),previous=new Date(today+'T12:00:00Z');previous.setUTCDate(previous.getUTCDate()-1);const yest=previous.toISOString().slice(0,10);
      box.querySelectorAll('.hs-day').forEach(h => {
        if (h.dataset.lf) return;
        h.dataset.lf = '1';
        let n = 0, el = h.nextElementSibling;
        while (el && !el.classList.contains('hs-day')) { if (el.classList.contains('hs-row')) n++; el = el.nextElementSibling; }
        const txt = h.textContent;
        let when = txt;
        try {
          const key=h.dataset.day;
          if(key)when=key===today?'Today':key===yest?'Yesterday':deckDate(key);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:680', e); }
        h.textContent = when + ' (' + n + ')';
      });
      // Chat mentions for the same query.
      const q = (HS.q || '').trim();
      if (q.length >= 2 && lfBool('deck_hist_chat', false) && window.deck && window.deck.chatLogSearch) {
        const stamp = HS.q;
        window.deck.chatLogSearch({ q, limit: 60 }).then(res => {
          try {
            if (HS.q !== stamp || !bd.isConnected) return;
            box.querySelectorAll('.lp-chat-sec').forEach(x => x.remove());
            const rows = (res && res.rows) || [];
            if (!rows.length) return;
            const sec = document.createElement('div');
            sec.className = 'lp-chat-sec';
            sec.innerHTML = '<div class=\"lp-chat-head\">Chat mentions (' + rows.length + ') — click to open the day in Chat logs</div>';
            rows.slice(0, 40).forEach(m => {
              const row = document.createElement('div');
              row.className = 'lp-chat-row';
              row.innerHTML = '<time></time><b></b><span></span>';
              row.querySelector('time').textContent = deckDateTime(new Date(m.t));
              row.querySelector('b').textContent = (m.c || '') + ' · ' + (m.u || '');
              row.querySelector('span').textContent = m.m || '';
              row.title = 'Open ' + new Date(m.t).toISOString().slice(0, 10) + ' in Chat logs';
              row.addEventListener('click', async () => {
                try {
                  if (typeof lgOpen === 'function') {
                    await lgOpen();
                    const inp = document.getElementById('lgQ');
                    if (inp) { inp.value = q; inp.dispatchEvent(new Event('input', { bubbles: true })); }
                  }
                } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:711', e); }
              });
              sec.appendChild(row);
            });
            box.appendChild(sec);
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:716', e); }
        }).catch(() => {});
      } else {
        box.querySelectorAll('.lp-chat-sec').forEach(x => x.remove());
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:721', e); }
    return r;
  };

  // ——— Settings wiring ———
  function lfSyncSettings() {
    try {
      const set = (id, key, def) => { const el = document.getElementById(id); if (el) { if (el.type === 'checkbox') el.checked = lfBool(key, def); else el.value = lfGet(key, def); } };
      set('setBinge2', 'deck_binge2', '1');
      set('setSkipIntro', 'deck_skip_intro', '1');
      set('setIdleMin', 'deck_idle_min', '0');
      set('setListDensity', 'deck_list_density', 'comfortable');
      set('setMinLivePop', 'deck_min_livepop', '0');
      set('setMeteredPreload', 'deck_metered_preload', '1');
      const q = lfQuiet();
      const nq = document.getElementById('setNotifQuiet'); if (nq) nq.checked = !!q.on;
      const qf = document.getElementById('setQuietFrom'); if (qf && q.from) qf.value = q.from;
      const qt = document.getElementById('setQuietTo'); if (qt && q.to) qt.value = q.to;
      const mb = document.getElementById('notifMutedBtn');
      if (mb && !mb.dataset.lf) { mb.dataset.lf = '1'; mb.addEventListener('click', () => lfNchOpen()); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:741', e); }
  }
  function lfSaveSettings() {
    try {
      const get = (id) => document.getElementById(id);
      const cb = (id, key) => { const el = get(id); if (el) lfPut(key, el.checked ? '1' : '0'); };
      cb('setBinge2', 'deck_binge2'); cb('setSkipIntro', 'deck_skip_intro'); cb('setMinLivePop', 'deck_min_livepop'); cb('setMeteredPreload', 'deck_metered_preload');
      const im = get('setIdleMin'); if (im) lfPut('deck_idle_min', im.value);
      const ld = get('setListDensity'); if (ld) lfPut('deck_list_density', ld.value);
      lfDensityApply();
      const nq = get('setNotifQuiet'), qf = get('setQuietFrom'), qt = get('setQuietTo');
      if (nq) lfQuietSet({ on: nq.checked, from: qf ? qf.value : '23:00', to: qt ? qt.value : '07:00' });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:753', e); }
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(lfSyncSettings, 80));
    const ssave = document.getElementById('settingsSave');
    if (ssave) deckSettingsOnCommit(ssave, lfSaveSettings);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:760', e); }

  // ——— Menu, palette, shortcuts ———
  (function() {
    try {
      [
        { label: 'Continue a series…', run: () => lfSeriesOpen(), hay: 'binge series continue resume episode' },
        { label: 'Skip intro / recap for this series…', run: () => lfSkipPrompt(), hay: 'intro recap skip opening credits' },
        { label: 'Binge v2: auto-play next unwatched — on / off', run: () => { lfPut('deck_binge2', lfBinge2() ? '0' : '1'); errorLine.textContent = 'Binge v2 ' + (lfBinge2() ? 'on' : 'off') + '.'; }, hay: 'binge auto next unwatched' },
        { label: 'Idle auto-pause now', run: () => { const n = lfIdlePauseNow(); errorLine.textContent = n ? ('Paused ' + n + ' video' + (n === 1 ? '' : 's') + '.') : 'Nothing pausable playing.'; }, hay: 'idle pause afk away' },
        { label: 'List density: comfortable / compact', run: () => { lfPut('deck_list_density', lfGet('deck_list_density', 'comfortable') === 'compact' ? 'comfortable' : 'compact'); lfDensityApply(); }, hay: 'density compact list comfortable' },
        { label: 'Channel notification overrides…', run: () => lfNchOpen(), hay: 'notify mute channel quiet' }
      ].forEach(x => deckPaletteExtra.push(x));
      if (!DECK_SC.defs.some(x => x.id === 'series-continue')) DECK_SC.defs.push({ id: 'series-continue', label: 'Continue a series', def: '' }, { id: 'skip-intro-set', label: 'Skip intro/recap for this series', def: '' });
      deckRebuildShortcutIndex();
      const __runLf = deckRunAction;
      deckRunAction = function(id) {
        if (id === 'series-continue') { lfSeriesOpen(); return true; }
        if (id === 'skip-intro-set') { lfSkipPrompt(); return true; }
        return __runLf.apply(this, arguments);
      };
      // Right-click a favorite chip: per-channel notification override.
      document.addEventListener('contextmenu', (e) => {
        try {
          const chip = e.target && e.target.closest ? e.target.closest('#favChips .chip[data-url]') : null;
          if (!chip || !chip.dataset.url || e.shiftKey || e.altKey) return;
          e.preventDefault(); e.stopPropagation();
          try { deckCtxClose(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:787', err); }
          const key = lfChanKey(chip.dataset.url);
          if (!key) return;
          const menu = document.createElement('div');
          menu.className = 'deck-ctx-menu';
          const mode = lfNchMode(key);
          menu.innerHTML = '<div class=\"ctx-head\"><span></span></div>' +
            '<button type=\"button\" class=\"ctx-item\" data-m=\"default\"><span>Follow global' + (mode === 'default' ? ' ✓' : '') + '</span></button>' +
            '<button type=\"button\" class=\"ctx-item\" data-m=\"on\"><span>Always notify' + (mode === 'on' ? ' ✓' : '') + '</span></button>' +
            '<button type=\"button\" class=\"ctx-item\" data-m=\"off\"><span>Never notify' + (mode === 'off' ? ' ✓' : '') + '</span></button>';
          menu.querySelector('.ctx-head span').textContent = key + ' — notifications';
          document.body.appendChild(menu);
          deckCtxEl = menu;
          const r = menu.getBoundingClientRect();
          menu.style.left = Math.max(8, Math.min(e.clientX, innerWidth - r.width - 8)) + 'px';
          menu.style.top = Math.max(8, Math.min(e.clientY, innerHeight - r.height - 8)) + 'px';
          menu.addEventListener('click', (ev) => {
            const b = ev.target.closest('[data-m]');
            if (!b) return;
            lfNchSet(key, b.dataset.m);
            errorLine.textContent = key + ': notifications ' + (b.dataset.m === 'default' ? 'follow the global switch.' : b.dataset.m === 'on' ? 'always (even in quiet hours).' : 'muted.');
            try { deckCtxClose(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:808', err); }
          });
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:810', err); }
      }, true);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:812', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      notifThumb: (p) => { try { return deckNotifThumb(p || {}); } catch (e) { return ''; } },
      notifComposite: (t, a) => deckNotifComposite(t, a),
      binge2: (v) => { if (v !== undefined) lfPut('deck_binge2', v ? '1' : '0'); return lfBinge2(); },
      seriesOpen: () => { lfSeriesOpen(); return true; },
      seriesPosSave: (key, e) => { const all = lfSeriesPosAll(); all[key] = e; lfPut(SERPOS_KEY, JSON.stringify(all)); return true; },
      seriesPosList: () => lfSeriesList(), seriesPosClear: () => lfPut(SERPOS_KEY, '{}'),
      seriesKeyOf: (u) => lfSeriesKey(u), seriesKeySync: (u) => lfSeriesKeySync(u),
      skipSet: (key, which, a, b) => lfSkipSet(key, which, a, b),
      skipGet: () => lfSkipsAll(), skipAt: (key, t) => lfSkipAt(key, t),
      skipClear: (key) => { const all = lfSkipsAll(); delete all[key]; lfPut(SERSKIP_KEY, JSON.stringify(all)); },
      idleCfg: (v) => { if (v !== undefined) lfPut('deck_idle_min', String(v)); return lfIdleMin(); },
      idleSetLast: (ts) => { LF.lastInput = ts; }, idleDue: () => lfIdleDue(), idlePauseNow: () => lfIdlePauseNow(),
      itemSet: (url, patch) => {
        try {
          const m = imemAll(); const k = imemKey(url);
          const cur = m[k] || {};
          Object.assign(cur, patch, { ts: Date.now() });
          const keys = Object.keys(cur).filter(x => x !== 'ts' && x !== 'label');
          if (!keys.length) delete m[k]; else m[k] = cur;
          imemSave(m); return true;
        } catch (e) { return false; }
      },
      histChat: (q) => window.deck.chatLogSearch({ q, limit: 60 }),
      densitySet: (v) => { lfPut('deck_list_density', v); lfDensityApply(); return document.body.classList.contains('list-compact'); },
      statusOf: (u) => lfStatusOf(u), statusPaint: () => { lfStatusPaint(); return document.querySelectorAll('.st-dot').length; },
      liveSet: (u, s) => { liveStatus[u] = s; return liveStatus[u]; },
      noteSet: (u, n) => { setNote(u, n); return getNote(u); },
      trayLive: () => window.deck.trayLive({ count: (favorites || []).filter(f => liveStatus[f.url] === 'on').length }),
      openLive: () => { lfOpenLive(); return true; },
      quietSet: (o) => lfQuietSet(o), quietGet: () => lfQuiet(), quietActive: (d) => lfQuietActive(d),
      nchSet: (k, m) => lfNchSet(k, m), nchGet: (k) => lfNchMode(k),
      plImportContent: (c, n) => lfPlImportContent(c, n),
      minPopCfg: (v) => { if (v !== undefined) lfPut('deck_min_livepop', v ? '1' : '0'); return lfGet('deck_min_livepop', '0') === '1'; },
      netMetered: () => lfMetered(), noPreload: () => window.__deckNoPreload(),
      recPowerNow: () => window.deck.recPower(true).then(r => window.deck.recPower(false).then(() => r)),
      showWindow: () => window.deck.showWindow()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('63-life-pack:853', e); }
