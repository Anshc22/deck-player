  // ═══ Universal video URLs: any video page on any site ═══
  // Unknown http(s) links no longer die with "Unsupported link". They parse
  // as {kind:'webvideo'} and resolve at load time: (1) direct media probe,
  // (2) yt-dlp when installed (site extractors, signed URLs), (3) page scrape
  // for og:video / og:audio / twitter:player:stream / <source> / JSON-LD
  // contentUrl / .m3u8 / .mpd / audio files / jwplayer entries, (4) network
  // sniff of the page in a hidden window (players that fetch their stream
  // with JavaScript), (5) oEmbed/iframe page embed as a generic frame. Each
  // found stream plays as a direct file with the headers its CDN expects.
  // Failures say what was tried. Covers loadUrl,
  // palette Play-URL, queue adds, pastes and drops (they all funnel through
  // parseUrl/loadUrl).
  const __parseUrlWeb = parseUrl;
  parseUrl = function(raw) {
    const base = __parseUrlWeb.apply(this, arguments);
    if (base) return base;
    try {
      const u = new URL(String(raw || '').trim());
      if (!/^https?:$/i.test(u.protocol)) return null;
      if (/^(www\.)?(youtube\.com|youtu\.be|twitch\.tv|kick\.com|rumble\.com|open\.spotify\.com|spotify\.com|tiktok\.com|x\.com|twitter\.com|destiny\.gg)$/i.test(u.hostname)) return null;
      return { kind: 'webvideo', url: String(raw).trim(), label: u.hostname.replace(/^www\./, '') + u.pathname.slice(0, 32) };
    } catch (e) { return null; }
  };
  function deckWebEnt(s) {
    return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  }
  async function deckWebPageText(url) {
    // Direct fetch first (same-origin/local pages, CORS-open pages), then the
    // main-process fetcher (rides its session/cookies). Length gate rejects
    // block pages, not small real ones.
    try {
      const r = await fetch(url, { headers: { Accept: 'text/html' } });
      if (r.ok) {
        const t = await r.text();
        if (t && t.length > 60 && /<html|<!doctype/i.test(t)) return deckWebEnt(t);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:37', e); }
    try {
      if (window.deck && window.deck.fetchText) {
        const r = await window.deck.fetchText(url);
        if (r && r.ok !== false && r.text && r.text.length > 60) return deckWebEnt(r.text);
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:43', e); }
    return '';
  }
  // Media extension of a candidate (path, ?…m3u8 query, or #deck= tag).
  const deckWebExt = (u) => { try { return dirExt(u); } catch (e) { return ''; } };
  function deckWebPickFile(html, base) {
    try {
      const abs = (u) => {
        try { return new URL(u, base).toString(); } catch (e) { return null; }
      };
      const unesc = (u) => String(u || '').replace(/\\\//g, '/');
      const cands = [];
      const push = (u, tag) => { const a = u && abs(unesc(u)); if (a && /^https?:/i.test(a) && !cands.some(c => c.u === a)) cands.push({ u: a, tag }); };
      let m;
      const metas = [
        [/property=["']og:video(?::secure_url|:url)?["'][^>]*content=["']([^"']+)/gi, 'meta'],
        [/name=["']twitter:player:stream["'][^>]*content=["']([^"']+)/gi, 'meta'],
        [/property=["']og:audio(?::secure_url|:url)?["'][^>]*content=["']([^"']+)/gi, 'meta-audio']
      ];
      metas.forEach(([re, tag]) => { while ((m = re.exec(html))) push(m[1], tag); });
      const srcRe = /<(video|audio|source)\b([^>]*?)\s(?:src|data-src)=["']([^"']+)/gi;
      while ((m = srcRe.exec(html))) push(m[3], /audio/i.test(m[1]) || /type=["']audio\//i.test(m[2]) ? 'tag-audio' : 'tag');
      const ldRe = /"contentUrl"\s*:\s*"(https?:[^"]+)"/gi;
      while ((m = ldRe.exec(html))) push(m[1], 'meta');
      const fileRe = /["'](https?:[^"'\s<>]+\.(?:mp4|webm|ogv|mov|m4v|mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav)(?:\?[^"'\s<>]*)?)["']/gi;
      while ((m = fileRe.exec(html))) push(m[1], 'file');
      const hlsRe = /["'](https?:[^"'\s<>]+\.(?:m3u8|mpd)(?:\?[^"'\s<>]*)?)["']/gi;
      while ((m = hlsRe.exec(html))) push(m[1], 'hls');
      const jwRe = /["']?file["']?\s*:\s*["'](https?:[^"']+)["']/gi;
      while ((m = jwRe.exec(html))) push(m[1], 'jw');
      // A candidate is playable when its URL names a media type; a bare
      // <video>/<audio> src counts too (tagged so the player knows the kind).
      // Extensionless og:video is usually an embed page: deckWebEmbed's job.
      const ok = cands.map((c) => {
        const ext = deckWebExt(c.u);
        if (DIR_HTTP_EXT.indexOf(ext) >= 0) return Object.assign(c, { ext });
        if (c.tag === 'tag' || c.tag === 'tag-audio' || c.tag === 'meta-audio') return Object.assign(c, { ext: c.tag === 'tag' ? 'mp4' : 'mp3' });
        return null;
      }).filter(Boolean);
      const rank = (c) => (/^(m3u8|mpd)$/.test(c.ext) ? 0 : /meta|jw/.test(c.tag) ? 1 : DIR_AUDIO_EXT.indexOf(c.ext) >= 0 ? 3 : 2);
      ok.sort((a, b) => rank(a) - rank(b));
      return ok[0] || null;
    } catch (e) { return null; }
  }
  function deckWebEmbed(html, base) {
    try {
      let m = html.match(/property=["']og:video["'][^>]*content=["']([^"']+)/i) ||
        html.match(/property=["']og:video:url["'][^>]*content=["']([^"']+)/i);
      if (m && m[1]) {
        try { return new URL(deckWebEnt(m[1]), base).toString(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:92', e); }
      }
      m = html.match(/<iframe[^>]*src=["']([^"']+)["']/i);
      if (m && m[1] && !/youtube\.com|player\.twitch\.tv|player\.kick\.com|twitch\.tv\/embed|facebook\.com\/plugins/i.test(m[1])) {
        try { return new URL(deckWebEnt(m[1]), base).toString(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:96', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:98', e); }
    return null;
  }
  const deckYtdlpOn = () => { try { return localStorage.getItem('deck_ytdlp_on') !== '0'; } catch (e) { return true; } };
  const deckSniffOn = () => { try { return localStorage.getItem('deck_web_sniff') !== '0'; } catch (e) { return true; } };
  // The string the direct player takes: media type tagged when the URL hides
  // it (#deck=ext), CDN headers as a Kodi-style |Header=value suffix.
  function deckWebPlayable(r) {
    let u = String(r.url || '');
    const ext = String(r.ext || '').toLowerCase();
    if (ext && DIR_HTTP_EXT.indexOf(ext) >= 0 && deckWebExt(u) !== ext) u = u.replace(/#.*$/, '') + '#deck=' + ext;
    const h = r.headers || {};
    const q = Object.keys(h).filter(k => h[k]).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(h[k])).join('&');
    return q ? u + '|' + q : u;
  }
  async function deckUniversalResolve(url, opts) {
    opts = opts || {};
    const tried = [];
    const say = (t) => { try { if (opts.status) errorLine.textContent = t; } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:116', e); } };
    // 1) Direct media probe (local player stack answers for real files).
    try {
      if (window.deck && window.deck.mediaProbe) {
        const pr = await window.deck.mediaProbe(url);
        if (pr && (pr.ok || pr.playable)) return { t: 'direct', url };
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:123', e); }
    // 2) Obvious media types play direct without a page fetch.
    const ext0 = deckWebExt(url);
    if (DIR_HTTP_EXT.indexOf(ext0) >= 0) return { t: 'direct', url, ext: ext0 };
    // 3) yt-dlp knows the site: its stream + headers beat any guess.
    let ytMissing = false;
    if (deckYtdlpOn() && window.deck && window.deck.ytdlpResolve) {
      say('Asking yt-dlp…');
      try {
        const y = await window.deck.ytdlpResolve({ url });
        if (y && y.ok && y.url) return { t: 'direct', url: y.url, ext: y.ext, headers: y.headers, title: y.title, thumb: y.thumb, via: 'yt-dlp' };
        if (y && y.missing) ytMissing = true;
        else if (y && y.drm) return { ok: false, error: y.error };
        else tried.push('yt-dlp: ' + ((y && y.error) || 'no result'));
      } catch (e) { tried.push('yt-dlp failed'); }
    }
    // 4) Page scrape for a playable file.
    say('Reading video page…');
    const html = await deckWebPageText(url);
    if (html) {
      const file = deckWebPickFile(html, url);
      if (file) return { t: 'direct', url: file.u, ext: file.ext, via: file.tag };
      tried.push('page has no media link');
    } else tried.push('page unreadable');
    // 5) Load the page for real and catch the stream it requests.
    if (deckSniffOn() && window.deck && window.deck.webSniff) {
      say('Loading the page to find its stream…');
      try {
        const sn = await window.deck.webSniff({ url, ms: opts.sniffMs });
        if (sn && sn.ok && sn.url) return { t: 'direct', url: sn.url, ext: sn.ext, headers: sn.headers, title: sn.title, via: 'sniff' };
        tried.push((sn && sn.error) || 'no stream seen');
      } catch (e) { tried.push('page load failed'); }
    }
    // 6) Generic embed frame.
    const embed = html && deckWebEmbed(html, url);
    if (embed) return { t: 'embed', url: embed };
    return { ok: false, error: tried.join('; ') || 'no playable video found in that page', ytMissing };
  }
  const __buildIframeWeb = buildIframe;
  buildIframe = function(parsed, muted) {
    if (parsed && parsed.kind === 'webvideo' && parsed.embed) {
      const f = document.createElement('iframe');
      f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write';
      f.allowFullscreen = true;
      try { f.src = parsed.embed; } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:167', e); }
      return f;
    }
    return __buildIframeWeb(parsed, muted);
  };
  
  deckHook('loadUrl', '143-universal-url-__loadUrlWeb', function(next, args) { const __loadUrlWeb = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
    let parsed = null;
    try { parsed = parseUrl(raw); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:175', e); }
    if (!parsed || parsed.kind !== 'webvideo') return __loadUrlWeb(raw, targetSlot, arguments[2]);
    const url = String(raw).trim();
    errorLine.textContent = 'Reading video page…';
    const r = await deckUniversalResolve(url, { status: true }).catch(() => ({ ok: false, error: 'resolve failed' }));
    if (!r || r.ok === false) {
      errorLine.textContent = 'No playable video in that link (' + ((r && r.error) || 'empty page') + ').' +
        (r && r.ytMissing ? ' Installing yt-dlp (Settings ▸ Custom streams) adds 1,800+ sites.' : ' Direct .mp4/.m3u8 links always work.');
      return;
    }
    if (r.t === 'direct') {
      errorLine.textContent = '';
      const play = deckWebPlayable(r);
      if (r.title || r.thumb) { try { dmSetMeta(play, { title: String(r.title || '').slice(0, 120) || undefined, art: r.thumb || undefined }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:188', e); } }
      return __loadUrlWeb(play, targetSlot, arguments[2]);
    }
    if (typeof deckSessionRequestCurrent === 'function' && !deckSessionRequestCurrent(arguments[2])) return;
    // Generic embed page: own the slot with a plain frame.
    try { ensureLayoutForSlot(typeof targetSlot === 'number' ? targetSlot : activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:193', e); }
    let slot = typeof targetSlot === 'number' ? Math.min(targetSlot, MAX_SLOTS - 1) : activeSlot;
    if (slot >= layoutCount) slot = 0;
    try { setActiveSlot(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:196', e); }
    const prev = slots[slot];
    const keep = deckSlotPlaybackFlags(slot);
    try { if (prev && prev.parsed && prev.parsed.kind === 'webvideo') ['muted', 'volume', 'note', 'tags'].forEach(k => { if (prev[k] !== undefined) keep[k] = prev[k]; }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:199', e); }
    slots[slot] = Object.assign({ url, label: parsed.label, kind: 'webvideo', parsed: { kind: 'webvideo', embed: r.url, page: url, label: parsed.label }, muted: false, bwPaused: false, touchedAt: Date.now() }, keep, pendingSlotFlagsMap[slot]);
    delete pendingSlotFlagsMap[slot];
    try { destroySlotMedia(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:202', e); }
    try {
      screens[slot].innerHTML = '';
      screens[slot].appendChild(buildIframe(slots[slot].parsed, !!slots[slot].muted));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:206', e); }
    try { wireHealth(slot, screens[slot].querySelector('iframe, webview, video, audio')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:207', e); }
    try { updateStatus(); updateSlotPicker(); updateSlotChrome(); refreshChats(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:208', e); }
    try { recent = recent.filter(x => x.url !== url); recent.unshift({ url, label: parsed.label, kind: 'webvideo' }); saveRecent(); renderChips(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:209', e); }
    errorLine.textContent = '';
  }).apply(this, args); }, { order: deckWrapperOrder() });
  try {
    const __addToQueueWeb = addToQueue;
    addToQueue = function(url) {
      let p = null;
      try { p = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:216', e); }
      if (p && (p.kind === 'webvideo' || (p.kind !== 'youtube'))) {
        ytQueue.push({ url, label: (p && p.label) || url, id: (p && p.id) || undefined });
        try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:219', e); }
        return;
      }
      return __addToQueueWeb(url);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:224', e); }
  try {
    const __kcWeb = kindColor;
    kindColor = function(kind) {
      if (kind === 'webvideo') return '#4fc3ff';
      return __kcWeb.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:231', e); }
  try {
    deckPaletteExtra.push({ label: 'Play any video page URL…', run: async () => { const u = await askText('Play a video page', '', 'Any public video page — Deck finds the playable file or embed'); if (u && String(u).trim()) { if (typeof deckWebsiteVideo === 'function') deckWebsiteVideo(String(u).trim(), activeSlot); else loadUrl(String(u).trim(), activeSlot); } }, hay: 'universal any video page url webpage embed' });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:234', e); }
  // ——— Settings ▸ Any web page: yt-dlp helper + sniff toggle ———
  async function deckYtdlpRefresh(force) {
    const el = document.getElementById('ytdlpState');
    let st = null;
    try { st = window.deck && window.deck.ytdlpStatus ? await window.deck.ytdlpStatus({ force: !!force }) : null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:239', e); }
    const set = (id, on) => { const b = document.getElementById(id); if (b) b.style.display = on ? '' : 'none'; };
    if (el) {
      el.textContent = !st ? 'yt-dlp: unavailable' :
        st.busy ? 'yt-dlp: working…' :
        st.installed ? 'yt-dlp ' + (st.version || '') + (st.own ? ' (installed by Deck)' : ' (found on PATH)') :
        'yt-dlp: not installed';
    }
    set('ytdlpInstallBtn', !!st && !st.installed);
    set('ytdlpUpdateBtn', !!st && !!st.installed);
    set('ytdlpRemoveBtn', !!st && !!st.installed && !!st.own);
    return st;
  }
  async function deckYtdlpAct(kind) {
    const fn = window.deck && window.deck[{ install: 'ytdlpInstall', update: 'ytdlpUpdate', remove: 'ytdlpRemove' }[kind]];
    if (!fn) return null;
    const el = document.getElementById('ytdlpState');
    if (el) el.textContent = kind === 'remove' ? 'Removing yt-dlp…' : kind === 'install' ? 'Downloading yt-dlp…' : 'Updating yt-dlp…';
    else if (kind === 'install') errorLine.textContent = 'Downloading yt-dlp…';
    let r = null;
    try { r = await fn(); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    await deckYtdlpRefresh(false);
    const msg = r && r.ok === false ? 'yt-dlp ' + kind + ' failed: ' + (r.error || 'unknown error') :
      kind === 'remove' ? 'yt-dlp removed.' : 'yt-dlp ' + ((r && r.version) || '') + ' ready.';
    try { deckToast(msg, r && r.ok === false ? 'err' : 'ok'); } catch (e) { errorLine.textContent = msg; }
    return r;
  }
  (function() {
    try {
      const sync = () => {
        const a = document.getElementById('webYtdlpOn'); if (a) a.checked = deckYtdlpOn();
        const b = document.getElementById('webSniffOn'); if (b) b.checked = deckSniffOn();
        deckYtdlpRefresh(false);
      };
      const save = () => {
        try {
          const a = document.getElementById('webYtdlpOn'); if (a) localStorage.setItem('deck_ytdlp_on', a.checked ? '1' : '0');
          const b = document.getElementById('webSniffOn'); if (b) localStorage.setItem('deck_web_sniff', b.checked ? '1' : '0');
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:277', e); }
      };
      const sb = document.getElementById('settingsBtn'); if (sb) sb.addEventListener('click', () => setTimeout(sync, 80));
      const sv = document.getElementById('settingsSave'); if (sv) deckSettingsOnCommit(sv, save);
      document.addEventListener('click', (e) => {
        const id = e.target && e.target.id;
        if (id === 'ytdlpInstallBtn') deckYtdlpAct('install');
        else if (id === 'ytdlpUpdateBtn') deckYtdlpAct('update');
        else if (id === 'ytdlpRemoveBtn') deckYtdlpAct('remove');
      });
      deckPaletteExtra.push(
        { label: 'Install yt-dlp (more sites for any-page links)', run: () => deckYtdlpAct('install'), hay: 'yt-dlp ytdlp youtube-dl install download sites universal' },
        { label: 'Update yt-dlp', run: () => deckYtdlpAct('update'), hay: 'yt-dlp ytdlp youtube-dl update upgrade' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:291', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      universalResolve: (u, o) => deckUniversalResolve(u, o),
      webPickFile: (html, base) => deckWebPickFile(html, base),
      webPlayable: (r) => deckWebPlayable(r),
      webParse: (u) => { const p = parseUrl(u); return p ? { kind: p.kind, ext: p.ext, href: p.href, headers: p.headers, label: p.label } : null; },
      slotLabel: (i) => (slots[i] && slots[i].label) || '',
      ytdlpRefresh: () => deckYtdlpRefresh(true),
      webvideoKind: () => 'webvideo'
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('143-universal-url:303', e); }
