  // ═══ Perf + safety ═══
  //   • Decoder watchdog: sustained dropped frames (native) or frozen
  //     position (embeds) steps the slot down the quality ladder — 720p,
  //     480p, then audio-only for HLS where offered — with a toast each step.
  //   • Toxic-slot quarantine: URLs loaded when the renderer died repeatedly
  //     are quarantined (heartbeat + clean-exit flag) instead of auto-loading.
  //   • Diagnostics bundle: GPU/driver/displays, redacted settings, logs,
  //     per-slot playback stats — one click, copy or download.
  //   • Network pill in the header (hls.js estimate, else connection
  //     downlink): warns once per session before heavy walls on slow links.
  //   • Bluetooth/OS-lock auto-pause: an audio-output device vanishing (or
  //     the OS locking) pauses VODs; live keeps playing.
  const PF = { dw: {}, warnedNet: false, btDevs: null, netEst: null };
  const pfGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const pfPut = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:15', e); } };
  const pfOn = (k, d) => pfGet(k, d ? '1' : '0') === '1';

  // ——— Decoder watchdog ———
  // Pure decision (tested): dropped/total deltas + consecutive bad windows.
  function dwDecide(dropped, total, badWindows, atFloor, audioLast) {
    dropped = Math.max(0, +dropped || 0); total = Math.max(0, +total || 0);
    if (total < 120) return null;                        // too little data
    if (dropped / total < 0.12) return null;             // healthy
    if (badWindows < 2) return 'watch';                  // sustained only
    if (!atFloor) return 'stepdown';
    return audioLast ? null : 'audioonly';
  }
  function dwCfg() { return { on: pfOn('deck_decwatch', true), audioLast: pfOn('deck_decwatch_audio', false) }; }
  function dwVideo(i) {
    try { return screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video')); } catch (e) { return null; }
  }
  // Slots and their media can be replaced independently. Numeric identities
  // reset recovery state without retaining detached player DOM in PF.dw.
  const DW_IDS = new WeakMap(); let dwNextId = 1;
  function dwId(obj) { if (!obj) return 0; if (!DW_IDS.has(obj)) DW_IDS.set(obj, dwNextId++); return DW_IDS.get(obj); }
  function dwState(i) {
    const s = slots[i];
    const owner = dwId(s), media = dwId(dwVideo(i) || screens[i]?.querySelector('iframe,webview'));
    let st = PF.dw[i];
    if (!st || st._owner !== owner || st._media !== media || st._url !== s?.url) st = PF.dw[i] = { _owner: owner, _media: media, _url: s?.url };
    return st;
  }
  function dwDropDelta(i) {
    const v = dwVideo(i);
    if (!v || !v.getVideoPlaybackQuality) return null;
    let q = null;
    try { q = v.getVideoPlaybackQuality(); } catch (e) { return null; }
    if (!q) return null;
    const st = dwState(i);
    const pd = st._pd || { d: 0, t: 0 };
    const out = { dropped: q.droppedVideoFrames - pd.d, total: q.totalVideoFrames - pd.t };
    st._pd = { d: q.droppedVideoFrames, t: q.totalVideoFrames };
    return out;
  }
  function dwAtFloor(i) {
    try {
      const m = dwVideo(i);
      const h = m && m._deckHls;
      if (h && h.levels && h.levels.length) {
        const cur = h.currentLevel >= 0 ? h.currentLevel : h.loadLevel;
        const height = h.levels[cur]?.height;
        const hs = h.levels.filter(l => l.height > 0).map(l => l.height);
        return typeof height === 'number' && height <= Math.min.apply(null, hs);
      }
      const s = slots[i];
      if (s && (s._qlRung || 0) >= 2) return true;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:55', e); }
    return false;
  }
  function dwAudioOnly(i) {
    // HLS audio-only rendition where offered; else leave picture, say so.
    try {
      const m = dwVideo(i);
      const h = m && m._deckHls;
      if (h && h.levels && h.levels.length) {
        const at = h.levels.findIndex(l => !(l.height > 0));
        if (at >= 0) {
          try { h.nextLevel = at; } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:66', e); }
          errorLine.textContent = 'Slot ' + (i + 1) + ': decoder still dropping at 480p — audio-only rendition.';
          return true;
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:71', e); }
    errorLine.textContent = 'Slot ' + (i + 1) + ': decoder still dropping at the floor — try audio-only mode (More menu) or close a slot.';
    return false;
  }
  function dwStepDown(i, why) {
    const s = slots[i];
    if (!s) return false;
    // Prefer the ladder (badges + step-up included); else a direct one-shot cap.
    try {
      if (typeof qlSetRung === 'function' && typeof qlOn === 'function' && qlOn(i)) {
        qlSetRung(i, (s._qlRung || 0) + 1, 'decoder');
        return true;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:84', e); }
    try {
      if (typeof pbApplyHeight === 'function' && pbApplyHeight(i, 480)) {
        s._qCap = 'decoder'; s._qCapAt = Date.now();
        try { deckQBadge(i, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:88', e); }
        errorLine.textContent = 'Slot ' + (i + 1) + ': decoder dropping frames — capped at 480p (' + why + ').';
        return true;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:92', e); }
    return false;
  }
  function dwTickSlot(i) {
    const s = slots[i];
    if (!s || !s.url) { delete PF.dw[i]; return 'empty'; }
    const d = dwDropDelta(i);
    if (!d) return 'no-video';
    const st = PF.dw[i];
    const v = dwVideo(i);
    if (v.paused || v.seeking || v.ended || v.readyState < 3) { st._bad = 0; return 'inactive'; }
    const act = dwDecide(d.dropped, d.total, st._bad || 0, dwAtFloor(i), !dwCfg().audioLast);
    if (act === 'watch') { st._bad = (st._bad || 0) + 1; return 'watch'; }
    if (act === 'stepdown') {
      st._bad = 0; st._at = Date.now();
      return dwStepDown(i, Math.round(d.dropped / Math.max(1, d.total) * 100) + '% dropped') ? 'stepdown' : 'stuck';
    }
    if (act === 'audioonly') {
      st._bad = 0;
      return dwAudioOnly(i) ? 'audioonly' : 'stuck';
    }
    st._bad = 0;
    return 'ok';
  }
  setInterval(() => {
    try {
      if (!dwCfg().on) return;
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s) { delete PF.dw[i]; continue; }
        if (s.private) continue;
        const st = dwState(i);
        if (st._at && Date.now() - st._at < 60000) continue;   // cooldown
        dwTickSlot(i);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:124', e); }
  }, 5000);
  // YouTube embeds expose no drop counters: frozen position while unpaused
  // steps the ladder (or a direct medium→small) the same way.
  setInterval(() => {
    try {
      if (!dwCfg().on) return;
      for (let i = 0; i < layoutCount; i++) {
        const s = slots[i];
        if (!s || !s.parsed || (s.parsed.kind !== 'youtube' && s.parsed.kind !== 'youtube-channel')) continue;
        const st = dwState(i);
        const iframe = screens[i] && screens[i].querySelector('iframe');
        // A pause, an ended video, or missing API reports is not evidence
        // of a frozen decoder. Native/page players have their own polling.
        if (!iframe || !Number.isFinite(s.ytTime) || s.userPaused || s.bwPaused ||
            (s._ytState !== 1 && s._ytState !== 3) || !s._ytAt || Date.now() - s._ytAt > 15000 ||
            (typeof pausedGlobal !== 'undefined' && pausedGlobal)) {
          delete st._yt; delete st._ytAt; st._yBad = 0; continue;
        }
        if (st._yt == null) { st._yt = s.ytTime; st._ytAt = Date.now(); continue; }
        if (Math.abs(s.ytTime - st._yt) > 1) { st._yt = s.ytTime; st._ytAt = Date.now(); st._yBad = 0; st._yStepped = false; continue; }
        if (Date.now() - st._ytAt > 10000) {
          st._ytAt = Date.now(); st._yBad = (st._yBad || 0) + 1;
          if (st._yStepped && st._yBad >= 2 && typeof deckYtPageFallback === 'function') {
            st._yBad = 0; st._yStepped = false; st._at = Date.now();
            try { if (deckYtPageFallback(i, 5)) continue; } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:yt-fallback', e); }
          }
          if (st._yBad >= 2 && (!st._at || Date.now() - st._at > 90000)) {
            st._at = Date.now(); st._yBad = 0; st._yStepped = true;
            try {
              if (typeof qlSetRung === 'function' && typeof qlOn === 'function' && qlOn(i)) qlSetRung(i, (s._qlRung || 0) + 1, 'decoder');
              else if (typeof pbYtFrame === 'function' && typeof pbYtCmd === 'function') {
                const f = pbYtFrame(i);
                if (f) { pbYtCmd(f, 'setPlaybackQuality', ['small']); errorLine.textContent = 'Slot ' + (i + 1) + ': picture frozen — dropped the embed to 240p.'; }
              }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:148', e); }
          }
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:152', e); }
  }, 5000);

  // ——— Toxic-slot quarantine ———
  const TQ_KEY = 'deck_toxic_v1', TQ_Q = 'deck_quarantine_v1', TQ_ALIVE = 'deck_alive_v1';
  function tqToxic() { try { return JSON.parse(pfGet(TQ_KEY, '{}')) || {}; } catch (e) { return {}; } }
  function tqQuar() { try { return JSON.parse(pfGet(TQ_Q, '{}')) || {}; } catch (e) { return {}; } }
  function tqCanon(u) { try { return deckCanonUrl(u); } catch (e) { return String(u || ''); } }
  function tqHeartbeat() {
    try {
      if (typeof deckSessionMainWindow === 'function' && !deckSessionMainWindow()) return;
      const urls = [];
      for (let i = 0; i < MAX_SLOTS; i++) if (slots[i] && slots[i].url) urls.push(tqCanon(slots[i].url));
      localStorage.setItem(TQ_ALIVE, JSON.stringify({ urls, ts: Date.now(), clean: false }));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:165', e); }
  }
  try {
    setInterval(tqHeartbeat, 5000);
    window.addEventListener('beforeunload', () => {
      try {
        if (typeof deckSessionMainWindow === 'function' && !deckSessionMainWindow()) return;
        localStorage.setItem(TQ_ALIVE, JSON.stringify({ urls: [], ts: Date.now(), clean: true }));
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:169', e); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:170', e); }
  // Returns URLs newly quarantined (also runs at boot).
  function tqBootCheck(now) {
    const out = [];
    try {
      const a = JSON.parse(localStorage.getItem(TQ_ALIVE) || 'null');
      if (a && !a.clean && Array.isArray(a.urls) && a.urls.length && (now || Date.now()) - (a.ts || 0) < 10 * 60 * 1000) {
        const toxic = tqToxic(), quar = tqQuar();
        a.urls.forEach(u => {
          const c = tqCanon(u);
          toxic[c] = (toxic[c] || 0) + 1;
          if (toxic[c] >= 2 && !quar[c]) { quar[c] = { ts: Date.now(), count: toxic[c], url: u }; out.push(c); }
        });
        pfPut(TQ_KEY, JSON.stringify(toxic));
        pfPut(TQ_Q, JSON.stringify(quar));
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:186', e); }
    return out;
  }
  function tqIsQuarantined(url) { try { return !!tqQuar()[tqCanon(url)]; } catch (e) { return false; } }
  function tqForget(url) {
    try {
      const c = tqCanon(url), toxic = tqToxic(), quar = tqQuar();
      delete toxic[c]; delete quar[c];
      pfPut(TQ_KEY, JSON.stringify(toxic)); pfPut(TQ_Q, JSON.stringify(quar));
      return true;
    } catch (e) { return false; }
  }
  function tqOpen() {
    const bd = msModal('tqModal', '<h2>Quarantined URLs</h2><p class="hint">Loaded both times the window died — kept out of auto-load so one bad page can’t loop the app. Loading one is at your own risk.</p><div class="ev-list" id="tqList"></div><div class="actions"><button type="button" id="tqClear">Clear all</button><button type="button" id="tqClose">Close</button></div>', 'ms-modal');
    const paint = () => {
      const q = tqQuar();
      const ks = Object.keys(q);
      bd.querySelector('#tqList').innerHTML = ks.length ? ks.map(k => '<div class="tg-row" data-k="' + escHtml(k) + '"><b></b><em></em><span class="tg-sp"></span><button type="button" data-a="load">Load anyway</button><button type="button" data-a="forget">Forget</button></div>').join('') : '<div class="ms-empty">Nothing quarantined.</div>';
      bd.querySelector('#tqClear').disabled = !ks.length;
      bd.querySelectorAll('.tg-row').forEach(row => {
        const k = row.dataset.k;
        const url = (q[k] && q[k].url) || k;
        const b = row.querySelector('b');
        const friendly = (q[k] && q[k].label) || (typeof deckFriendlyLabel === 'function' ? deckFriendlyLabel(url, '') : '') || (typeof deckWebsiteLabel === 'function' ? deckWebsiteLabel(url) : '') || k.slice(0, 70);
        b.textContent = friendly;
        b.title = url;
        const uBtn = typeof deckUrlIconEl === 'function' ? deckUrlIconEl(url, { cls: 'tq-url-ic' }) : null;
        if (uBtn) b.after(uBtn);
        row.querySelector('em').textContent = 'died ' + ((q[k] && q[k].count) || 2) + '×';
      });
    };
    paint();
    bd.querySelector('#tqList').addEventListener('click', (e) => {
      const row = e.target.closest('.tg-row');
      const b = e.target.closest('[data-a]');
      if (!row || !b) return;
      const k = row.dataset.k;
      if (b.dataset.a === 'forget') { tqForget(k); paint(); }
      else {
        const q = tqQuar();
        const url = (q[k] && q[k].url) || k;
        bd.remove();
        errorLine.textContent = 'Loading a quarantined URL once — remove it from quarantine to auto-load.';
        try { loadUrl._tqOnce = true; loadUrl(url, activeSlot); } catch (err) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:223', err); }
      }
    });
    bd.querySelector('#tqClear').addEventListener('click', () => { pfPut(TQ_KEY, '{}'); pfPut(TQ_Q, '{}'); paint(); });
    bd.querySelector('#tqClose').addEventListener('click', () => bd.remove());
    return bd;
  }
  try {

    deckHook('loadUrl', '66-perf-safety-__loadUrlTq', function(next, args) { const __loadUrlTq = function() { return next(Array.from(arguments)); }; return (function(raw, targetSlot) {
      try {
        if (raw && tqIsQuarantined(raw) && !loadUrl._tqOnce) {
          errorLine.textContent = 'Quarantined: this URL died with the app twice — Ctrl+K → Quarantined URLs to load it anyway.';
          return false;
        }
        loadUrl._tqOnce = false;
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:239', e); }
      return __loadUrlTq.apply(this, arguments);
    }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:242', e); }
  // Quarantine auto-expiry: after an app update every quarantined URL gets
  // one retest — a new build may have fixed whatever killed the renderer.
  async function tqVersionCheck() {
    try {
      if (!window.deck || !window.deck.appVersion) return 'no-bridge';
      const r = await window.deck.appVersion();
      const v = r && r.ok ? String(r.version || '') : '';
      if (!v) return 'unknown';
      const seen = pfGet('deck_app_version', '');
      if (seen === v) return 'same';
      pfPut('deck_app_version', v);
      if (!seen) return 'first-run';
      const n = Object.keys(tqQuar()).length;
      pfPut(TQ_KEY, '{}'); pfPut(TQ_Q, '{}');
      if (n) {
        try { errorLine.textContent = 'Deck updated to v' + v + ' — cleared ' + n + ' quarantined URL' + (n === 1 ? '' : 's') + ' for one retest.'; } catch (err) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:258', err); }
      }
      return 'cleared:' + n;
    } catch (e) { return 'error'; }
  }
  setTimeout(() => {
    try {
      const fresh = tqBootCheck();
      if (fresh.length) errorLine.textContent = 'Quarantined ' + fresh.length + ' URL' + (fresh.length === 1 ? '' : 's') + ' that kept dying with the app (Ctrl+K → Quarantined URLs…).';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:267', e); }
    try { tqVersionCheck(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:268', e); }
  }, 4000);

  // ——— Diagnostics bundle ———
  const REDACT = /secret|token|password|apikey|api_key/i;
  function pfRedactSettings(o) {
    const out = {};
    try {
      Object.keys(o || {}).forEach(k => { out[k] = REDACT.test(k) ? '<redacted>' : o[k]; });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:277', e); }
    return out;
  }
  async function pfDebugBundle() {
    const b = { app: 'deck', at: new Date().toISOString(), version: null };
    try { b.version = (document.title || '').slice(0, 40); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:282', e); }
    try { b.gpu = await window.deck.gpuInfo(); } catch (e) { b.gpu = { ok: false }; }
    try { b.settings = pfRedactSettings(typeof appSettings !== 'undefined' ? appSettings : {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:284', e); }
    try { b.logs = await window.deck.getLogs(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:285', e); }
    try {
      b.slots = [];
      for (let i = 0; i < (typeof layoutCount !== 'undefined' ? layoutCount : 0); i++) {
        const s = slots[i];
        if (!s) continue;
        let stats = null;
        try { stats = (typeof pbStatsLines === 'function' ? pbStatsLines(i) : null); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:292', e); }
        b.slots.push({ slot: i + 1, kind: (s.parsed && s.parsed.kind) || s.kind, label: String(s.label || '').slice(0, 80), quality: s.quality || 'auto', stats });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:295', e); }
    try { b.watchdog = window.__deck25.fsGuard(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:296', e); }
    return b;
  }
  async function pfBundleCopy() {
    const b = await pfDebugBundle();
    const txt = JSON.stringify(b, null, 1);
    try { await navigator.clipboard.writeText(txt); errorLine.textContent = 'Diagnostics copied (' + txt.length + ' chars) — GPU, settings (redacted), logs, slot stats.'; }
    catch (e) { errorLine.textContent = 'Copy failed: ' + String((e && e.message) || e).slice(0, 80); }
    return b;
  }
  async function pfBundleDownload() {
    const b = await pfDebugBundle();
    const blob = new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'deck-diagnostics-' + new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-') + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:313', e); } }, 4000);
    errorLine.textContent = 'Diagnostics saved — attach it when reporting lag or black screens.';
    return true;
  }

  // ——— Network pill ———
  function pfNetEstimate() {
    let best = null;
    try {
      for (let i = 0; i < MAX_SLOTS; i++) {
        const v = screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video'));
        const h = v && v._deckHls;
        if (h && isFinite(h.bandwidthEstimate)) best = Math.max(best || 0, h.bandwidthEstimate);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:327', e); }
    if (best == null) {
      try { const c = navigator.connection; if (c && isFinite(c.downlink)) best = c.downlink * 1e6; } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:329', e); }
    }
    PF.netEst = best;
    return best;
  }
  function pfNetFmt(bps) {
    if (bps == null || !isFinite(bps)) return '?';
    if (bps >= 1e6) return (bps / 1e6).toFixed(bps >= 1e7 ? 0 : 1) + ' Mbps';
    return Math.max(1, Math.round(bps / 1e3)) + ' Kbps';
  }
  // Only the pill's text node changes. Rewriting textContent dropped the menu
  // icon until the decorator put it back; the pinned copy mirrored each
  // drop, so every repaint shoved the pins after it sideways and back.
  function pfNetSetText(pill, txt) {
    const pin = pill.querySelector(':scope > .menu-pin');
    const texts = Array.from(pill.childNodes).filter(n => n.nodeType === 3);
    let tn = texts.find(n => n.textContent.trim());
    texts.forEach(n => { if (n !== tn) n.remove(); });
    if (!tn) { tn = document.createTextNode(''); pill.insertBefore(tn, pin); }
    if (tn.textContent !== txt) tn.textContent = txt;
  }
  function pfNetPaint() {
    try {
      let pill = document.getElementById('netPill');
      if (!pill) {
        const host = document.querySelector('.header-actions');
        if (!host) return;
        pill = document.createElement('span');
        pill.id = 'netPill'; pill.className = 'pin-btn';
        pill.title = 'Measured download bandwidth (hls.js estimate, else connection downlink)';
        pill.style.cursor = 'default';
        host.appendChild(pill);
      }
      const est = pfNetEstimate();
      pfNetSetText(pill, (est != null && est < 2e6 ? '▼ ' : '▲ ') + pfNetFmt(est));
      pill.classList.toggle('active', est != null && est < 2e6);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:365', e); }
  }
  // Through the binding, not the reference: a later part replaces pfNetPaint
  // and two painters fighting made the pill's text/title flip every few seconds.
  // Hidden windows skip repaints (the pill is not visible; measuring continues).
  deckEvery(5000, () => { try { if (!document.hidden) pfNetPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:370', e); } });
  setTimeout(() => pfNetPaint(), 3000);
  setInterval(() => {
    try {
      if (PF.warnedNet) return;
      let n = 0;
      for (let i = 0; i < MAX_SLOTS; i++) if (slots[i] && slots[i].url) n++;
      const est = PF.netEst;
      if (n >= 7 && est != null && est < 2e6) {
        PF.warnedNet = true;
        errorLine.textContent = 'Slow link (~' + pfNetFmt(est) + ') with ' + n + ' streams — expect stalls; drop quality (slot ⚙) or close a slot.';
        try { if (typeof deckNotify === 'function') deckNotify({ title: 'Slow connection', body: '~' + pfNetFmt(est) + ' with ' + n + ' streams playing', url: null }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:381', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:383', e); }
  }, 15000);

  // ——— Bluetooth / OS-lock auto-pause ———
  function btCfg() { return pfOn('deck_bt_pause', true); }
  // Pure diff (tested): removed audio-output device ids.
  function btRemoved(prev, cur) {
    const was = {}, now = {};
    (prev || []).forEach(d => { if (d && d.kind === 'audiooutput') was[d.id || d.label] = 1; });
    (cur || []).forEach(d => { if (d && d.kind === 'audiooutput') now[d.id || d.label] = 1; });
    return Object.keys(was).filter(k => !now[k]);
  }
  async function btSnap() {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return null;
      const ds = await navigator.mediaDevices.enumerateDevices();
      return ds.map(d => ({ kind: d.kind, id: d.deviceId, label: d.label || '' }));
    } catch (e) { return null; }
  }
  function btPauseWhy(why) {
    try {
      const n = (typeof lfIdlePauseNow === 'function') ? lfIdlePauseNow() : 0;
      errorLine.textContent = why + (n ? ' — paused ' + n + ' video' + (n === 1 ? '' : 's') + ' (live keeps playing).' : ' — nothing pausable playing.');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:406', e); }
  }
  // Deferred to the first played slot: enumerating devices at launch starts
  // Chromium's audio + camera services for good (~200 MB while idle).
  let btStarted = false;
  function btInit() {
    if (btStarted) return;
    btStarted = true;
    btSnap().then(ds => { PF.btDevs = ds; }).catch(() => {});
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
        navigator.mediaDevices.addEventListener('devicechange', async () => {
          try {
            const cur = await btSnap();
            // Transient empty enumeration during Windows audio/HDMI wake is not an unplug.
            if (!cur || !cur.length) return;
            if (!btCfg()) { PF.btDevs = cur; return; }
            const gone = PF.btDevs ? btRemoved(PF.btDevs, cur) : [];
            if (!gone.length) { PF.btDevs = cur; return; }
            // Re-verify after 450 ms so brief USB/HDMI/Bluetooth re-enumeration never pauses playback.
            await new Promise(r => setTimeout(r, 450));
            const cur2 = await btSnap();
            if (!cur2 || !cur2.length) return;
            const stillGone = PF.btDevs ? btRemoved(PF.btDevs, cur2) : [];
            PF.btDevs = cur2;
            if (stillGone.length) btPauseWhy('Audio device unplugged');
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:424', e); }
        });
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:427', e); }
  }
  try {
    if (window.deck && window.deck.onOsLock) window.deck.onOsLock(() => { try { if (btCfg()) btPauseWhy('Screen locked'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:430', e); } });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:431', e); }
  try {

    deckHook('loadUrl', '66-perf-safety-__loadUrlBt', function(next, args) { const __loadUrlBt = function() { return next(Array.from(arguments)); }; return (function() { try { if (!btStarted && btCfg()) setTimeout(btInit, 1500); } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:434', e); } return __loadUrlBt.apply(this, arguments); }).apply(this, args); }, { order: deckWrapperOrder() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:435', e); }

  // ——— Menu, palette, settings ———
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#pfDiagBtn')) {
        [['deckErrorsBtn', 'Diagnostics: recent errors', () => deckDiagnosticsOpen()],
         ['pfDiagBtn', 'Diagnostics: copy bundle…', () => pfBundleCopy()],
         ['pfDiagDlBtn', 'Diagnostics: save bundle…', () => pfBundleDownload()],
         ['pfTqBtn', 'Quarantined URLs…', () => tqOpen()]].forEach(([id, t, fn]) => {
          const b = document.createElement('button'); b.type = 'button'; b.id = id; b.setAttribute('data-dm', '1'); b.textContent = t; b.addEventListener('click', fn); menu.appendChild(b);
        });
      }
      [
        { label: 'Diagnostics: copy bundle (GPU, settings, logs, stats)…', run: () => pfBundleCopy(), hay: 'diagnostic debug gpu log report lag black' },
        { label: 'Diagnostics: save bundle to a file…', run: () => pfBundleDownload(), hay: 'diagnostic save file report' },
        { label: 'Quarantined URLs…', run: () => tqOpen(), hay: 'quarantine crash toxic blocked loop' },
        { label: 'Decoder watchdog: on / off', run: () => { pfPut('deck_decwatch', dwCfg().on ? '0' : '1'); errorLine.textContent = 'Decoder watchdog ' + (dwCfg().on ? 'on' : 'off') + '.'; }, hay: 'decoder watchdog lag freeze drop quality' }
      ].forEach(x => deckPaletteExtra.push(x));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:454', e); }
  })();
  function pfSyncSettings() {
    try {
      const dw = document.getElementById('setDecWatch'); if (dw) dw.checked = dwCfg().on;
      const da = document.getElementById('setDecAudio'); if (da) da.checked = pfOn('deck_decwatch_audio', false);
      const bt = document.getElementById('setBtPause'); if (bt) bt.checked = btCfg();
      const tq = document.getElementById('quarCount');
      if (tq) { const n = Object.keys(tqQuar()).length; tq.textContent = n ? n + ' URL' + (n === 1 ? '' : 's') + ' quarantined.' : 'Nothing quarantined.'; }
      const qb = document.getElementById('quarOpenBtn');
      if (qb && !qb.dataset.pf) { qb.dataset.pf = '1'; qb.addEventListener('click', () => tqOpen()); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:465', e); }
  }
  function pfSaveSettings() {
    try {
      const dw = document.getElementById('setDecWatch'); if (dw) pfPut('deck_decwatch', dw.checked ? '1' : '0');
      const da = document.getElementById('setDecAudio'); if (da) pfPut('deck_decwatch_audio', da.checked ? '1' : '0');
      const bt = document.getElementById('setBtPause'); if (bt) pfPut('deck_bt_pause', bt.checked ? '1' : '0');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:472', e); }
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(pfSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) deckSettingsOnCommit(ssave, pfSaveSettings);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:479', e); }
  try {
    Object.assign(window.__deck25, {
      dwDecide: (d, t, b, f, a) => dwDecide(d, t, b, f, a),
      dwCfg: (v) => { if (v !== undefined) pfPut('deck_decwatch', v ? '1' : '0'); return dwCfg(); },
      dwTick: (i) => dwTickSlot(i),
      tqBootCheck: (now) => tqBootCheck(now), tqList: () => tqQuar(), tqIs: (u) => tqIsQuarantined(u),
      tqForget: (u) => tqForget(u), tqOpen: () => { tqOpen(); return true; },
      tqHeartbeat: () => { tqHeartbeat(); return true; },
      tqVersionCheck: () => tqVersionCheck(),
      redact: (o) => pfRedactSettings(o), debugBundle: () => pfDebugBundle(),
      netFmt: (b) => pfNetFmt(b), netEst: () => pfNetEstimate(),
      btDiff: (a, b) => btRemoved(a, b), btCfg: (v) => { if (v !== undefined) pfPut('deck_bt_pause', v ? '1' : '0'); return btCfg(); },
      btPauseNow: () => { btPauseWhy('Test pause'); return true; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('66-perf-safety:494', e); }
