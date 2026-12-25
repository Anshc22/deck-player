  // ═══ Direct URLs · folders & network shares · DLNA · podcasts ═══
  //   • Paste any .m3u8 / .mpd / .mp4 / .mkv / .webm / .mp3 … URL: it plays in
  //     Deck's native player (seek preview, speed, EQ). Request headers
  //     (Referer, User-Agent…) come from Settings ▸ Direct streams, or from a
  //     Kodi-style  url|Referer=…&User-Agent=…  suffix.
  //   • Media sources: local folders / UNC network shares / DLNA servers.
  //     A watched folder keeps its playlist up to date; position is remembered
  //     per file and the folder remembers where you stopped.
  //   • Podcasts & audiobooks: paste an RSS feed (or search) → episodes →
  //     audio-only slot with speed, ±skip and chapters.
  const DM = { meta: {}, alive: 0, cors: {} };
  const DM_META_KEY = 'deck_dir_meta_v1';
  try { DM.meta = JSON.parse(localStorage.getItem(DM_META_KEY) || '{}') || {}; } catch (e) { DM.meta = {}; }
  function dmSaveMeta() {
    try {
      const ks = Object.keys(DM.meta);
      if (ks.length > 250) ks.sort((a, b) => (DM.meta[a].ts || 0) - (DM.meta[b].ts || 0)).slice(0, ks.length - 250).forEach(k => delete DM.meta[k]);
      const slim = {};
      Object.keys(DM.meta).forEach(k => { const m = DM.meta[k]; slim[k] = { title: m.title, art: m.art, feed: m.feed, folder: m.folder, chaptersUrl: m.chaptersUrl, ts: m.ts }; });
      localStorage.setItem(DM_META_KEY, JSON.stringify(slim));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:21', e); }
  }
  function dmSetMeta(url, m) { DM.meta[url] = Object.assign({ ts: Date.now() }, DM.meta[url] || {}, m); dmSaveMeta(); }
  function dmGetMeta(url) { return DM.meta[String(url || '')] || null; }
  const DIR_HTTP_EXT = ['m3u8', 'mpd', 'mp4', 'm4v', 'mkv', 'webm', 'mov', 'ogv', 'mp3', 'm4a', 'm4b', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav'];
  const DIR_AUDIO_EXT = ['mp3', 'm4a', 'm4b', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav', 'wma', 'ac3', 'dts', 'mka', 'eac3'];
  const DIR_FILE_EXT = DIR_HTTP_EXT.concat(['avi', 'wmv', 'flv', 'mpg', 'mpeg', '3gp', 'ts', 'm2ts', 'mts', 'vob', 'wma', 'ac3', 'dts', 'mka', 'eac3']).filter(e => e !== 'm3u8' && e !== 'mpd');
  const DIR_WEAK = ['avi', 'wmv', 'flv', 'mpg', 'mpeg', '3gp', 'ts', 'm2ts', 'wma'];   // often no codec support in Chromium
  const isWin = /win/i.test(navigator.platform || '');
  function dirSplit(raw) {
    const s = String(raw || '').trim();
    const bar = s.indexOf('|');
    if (bar < 0 || !/^https?:/i.test(s)) return { url: s, headers: null };
    const headers = {};
    s.slice(bar + 1).split('&').forEach((kv) => {
      const i = kv.indexOf('=');
      if (i > 0) { try { headers[decodeURIComponent(kv.slice(0, i)).trim()] = decodeURIComponent(kv.slice(i + 1)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:37', e); } }
    });
    return { url: s.slice(0, bar), headers: Object.keys(headers).length ? headers : null };
  }
  function dirExt(url) {
    try {
      const u = new URL(url);
      const h = /^#deck=([a-z0-9]{2,4})$/i.exec(u.hash);
      if (h) return h[1].toLowerCase();
      const m = /\.([a-z0-9]{2,4})$/i.exec(u.pathname);
      if (m) return m[1].toLowerCase();
      const q = /\.(m3u8|mpd)(?:[?#&]|$)/i.exec(u.pathname + u.search);
      if (q) return q[1].toLowerCase();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:50', e); }
    return '';
  }
  function fileUrlToPath(u) {
    try {
      const U = new URL(u);
      const p = decodeURIComponent(U.pathname);
      if (isWin) {
        if (U.host) return '\\\\' + U.host + p.replace(/\//g, '\\');
        return p.replace(/^\/([A-Za-z]:)/, '$1').replace(/\//g, '\\');
      }
      return p;
    } catch (e) { return ''; }
  }
  function pathToFileUrl(p) {
    p = String(p || '');
    if (/^\\\\/.test(p)) return 'file://' + encodeURI(p.slice(2).replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F');
    return 'file://' + (isWin ? '/' : '') + encodeURI(p.replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F');
  }
  const baseName = (p) => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || String(p || '');
  function dirLabel(href, meta) {
    if (meta && meta.title) return meta.title;
    try {
      const u = new URL(href);
      const seg = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
      return (seg || u.hostname).slice(0, 70);
    } catch (e) { return 'Direct stream'; }
  }

  const __parseUrlDir = parseUrl;
  parseUrl = function(raw) {
    const r = __parseUrlDir.apply(this, arguments);
    if (r) return r;
    try {
      const t = String(raw || '').trim();
      if (/^file:\/\//i.test(t)) {
        const p = fileUrlToPath(t);
        const ext = (p.split('.').pop() || '').toLowerCase();
        if (!p || DIR_FILE_EXT.indexOf(ext) < 0) return null;
        const meta = dmGetMeta(t);
        return { kind: 'local-direct', direct: true, file: p, ext, audio: DIR_AUDIO_EXT.indexOf(ext) >= 0, label: dirLabel('file:///' + baseName(p), meta || { title: baseName(p) }), art: meta && meta.art };
      }
      const sp = dirSplit(t);
      if (!/^https?:\/\//i.test(sp.url)) return null;
      const ext = dirExt(sp.url);
      if (DIR_HTTP_EXT.indexOf(ext) < 0) return null;
      const meta = dmGetMeta(t);
      return { kind: 'local-direct', direct: true, href: sp.url, ext, audio: DIR_AUDIO_EXT.indexOf(ext) >= 0, headers: sp.headers, label: dirLabel(sp.url, meta), art: meta && meta.art };
    } catch (e) { return null; }
  };
  function isDirectUrl(u) { try { const p = parseUrl(u); return !!(p && p.kind === 'local-direct'); } catch (e) { return false; } }

  // ——— Headers / CORS registration with the main process ———
  function dmRulesText() { try { return localStorage.getItem('deck_direct_headers') || ''; } catch (e) { return ''; } }
  async function dmPushRules() {
    try { if (window.deck && window.deck.streamHeaders) await window.deck.streamHeaders({ rules: dmRulesText(), active: DM.alive > 0 }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:105', e); }
  }
  async function dmRegister(p) {
    if (!p || !p.href || !window.deck || !window.deck.streamHeaders) return;
    let host = '';
    try { host = new URL(p.href).hostname; } catch (e) { return; }
    try { await window.deck.streamHeaders({ rules: dmRulesText(), hosts: [host], active: true, session: p.headers ? [{ host, headers: p.headers, all: true }] : [] }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:111', e); }
    // Does the host now answer with CORS? Only then can the mixer (Web Audio)
    // and hls.js use it; without, it still plays but bypasses the mixer.
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 7000);
      const r = await fetch(p.href, { method: 'GET', headers: { Range: 'bytes=0-1023' }, mode: 'cors', cache: 'no-store', signal: ctl.signal });
      clearTimeout(t);
      DM.cors[p.href] = r.status < 400;
      // A ranged answer is tiny: read it out (a reset connection can trip the
      // player's own first request). Servers that ignore Range send it all: cut it.
      if (r.status === 206) { try { await r.arrayBuffer(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:122', e); } }
      else { try { ctl.abort(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:123', e); } await new Promise(res => setTimeout(res, 250)); }
    } catch (e) { DM.cors[p.href] = false; }
  }
  setInterval(() => {
    let n = 0;
    for (let i = 0; i < MAX_SLOTS; i++) { const s = slots[i]; if (s && s.parsed && s.parsed.kind === 'local-direct' && s.parsed.href) n++; }
    DM.alive = n;
    if (n) dmPushRules();
  }, 30000);
  setTimeout(dmPushRules, 1500);

  // ——— The player ———
  let dashLoading = null;
  function dmLoadDash() {
    if (window.dashjs) return Promise.resolve(window.dashjs);
    if (dashLoading) return dashLoading;
    dashLoading = new Promise((resolve) => {
      const sc = document.createElement('script');
      sc.src = 'vendor/dash.all.min.js';
      sc.onload = () => resolve(window.dashjs || null);
      sc.onerror = () => resolve(null);
      document.head.appendChild(sc);
    });
    return dashLoading;
  }
  function dmSlotOf(el) { for (let k = 0; k < MAX_SLOTS; k++) if (screens[k] && el && screens[k].contains(el)) return k; return -1; }
  function dmCurChapter(v) {
    const ch = v._chapters;
    if (!ch || !ch.length) return -1;
    let k = -1;
    for (let j = 0; j < ch.length; j++) if (ch[j].t <= (v.currentTime || 0) + 0.25) k = j;
    return k;
  }
  function dmSetChapters(v, list) {
    v._chapters = (list || []).filter(c => c && isFinite(c.t)).sort((a, b) => a.t - b.t);
    const wrap = v.closest('.nv-wrap');
    if (!wrap) return;
    let btn = wrap.querySelector('.nv-chapbtn');
    if(!btn&&v._chapters.length){const bar=wrap.querySelector('.nv-bar');if(bar){btn=document.createElement('button');btn.type='button';btn.className='nv-chapbtn';btn.textContent='Chapters';btn.setAttribute('aria-label','Open chapter browser');btn.addEventListener('click',event=>{event.stopPropagation();dmChapterPopup(v,btn);});bar.insertBefore(btn,bar.lastElementChild);}}
    if (btn) btn.style.display = v._chapters.length ? '' : 'none';
    dmPaintChapterMarks(v);
  }
  function dmPaintChapterMarks(v) {
    try {
      if (v._chapterFiles) return;
      const track = v.closest('.nv-wrap').querySelector('.nv-track');
      if (!track) return;
      track.querySelectorAll('.dm-tick').forEach(x => x.remove());
      if (!(v.duration > 0) || !isFinite(v.duration)) { v.addEventListener('durationchange', () => dmPaintChapterMarks(v), { once: true }); return; }
      (v._chapters || []).forEach((c) => {
        if (c.t <= 0 || c.t >= v.duration) return;
        const d = document.createElement('div');
        d.className = 'dm-tick';
        d.style.left = (c.t / v.duration * 100) + '%';
        d.setAttribute('aria-label', c.title + ' · ' + fmtTime(c.t));
        track.appendChild(d);
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:179', e); }
  }
  function dmChapterPopup(v, anchor) {
    if(!v._chapterFiles){const frame=v.closest('.screen-frame'),i=frame?Number(frame.dataset.slot):-1;if(i>=0&&screens[i]?.contains(v))return chapterBrowserOpenForSlot(i);}
    document.querySelectorAll('.dm-chap-pop').forEach(x => x.remove());
    const items = (v._chapters || []).map((c, j) => ({ title: c.title, t: c.t, j }));
    if (!items.length) return;
    const pop = document.createElement('div');
    pop.className = 'dm-chap-pop';
    const cur = dmCurChapter(v);
    pop.innerHTML = items.map(c => '<button type="button" data-j="' + Number(c.j) + '"' + (c.j === cur ? ' class="on"' : '') + '><span>' + escHtml(c.title || ('Chapter ' + (c.j + 1))) + '</span><em>' + (v._chapterFiles ? '' : fmtTime(c.t)) + '</em></button>').join('');
    pop.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-j]');
      if (!b) return;
      const c = v._chapters[+b.dataset.j];
      if (c && c.url) { const qi = ytQueue.findIndex(q => q.url === c.url); if (qi >= 0) playQueueIndex(qi); }
      else if (c) { try { v.currentTime = c.t; } catch (err) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:194', err); } }
      pop.remove();
    });
    (anchor.closest('.nv-wrap') || document.body).appendChild(pop);
    setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
  }
  function dmChapterStep(i, dir) {
    const v = pbMedia(i);
    const ch = v && v._chapters;
    if (!ch || !ch.length) { pbFlash('No chapters in this slot.'); return false; }
    const cur = dmCurChapter(v);
    let j;
    if (v._chapterFiles) j = dir > 0 ? cur + 1 : (v.currentTime > 3 ? cur : cur - 1);
    else j = dir > 0 ? cur + 1 : ((v.currentTime - (ch[cur] ? ch[cur].t : 0)) > 3 ? cur : cur - 1);
    j = Math.max(0, Math.min(ch.length - 1, j));
    if (ch[j].url) {
      const qi = ytQueue.findIndex(q => q.url === ch[j].url);
      if (qi === ytQueueIndex) { v.currentTime = 0; return true; }
      if (qi >= 0) { playQueueIndex(qi); return true; }
    }
    v.currentTime = ch[j].t;
    pbFlash('Chapter ' + (j + 1) + '/' + ch.length + ' · ' + ch[j].title);
    return true;
  }
  function dmAudioBar(wrap, v, parsed) {
    const bar = wrap.querySelector('.nv-bar');
    const full = bar.querySelector('button:last-child');
    const mk = (txt, title, fn, cls) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.title = title; if (cls) b.className = cls; b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); }); bar.insertBefore(b, full); return b; };
    mk('↺15', 'Back 15 s', () => { v.currentTime = Math.max(0, v.currentTime - 15); });
    mk('30↻', 'Forward 30 s', () => { v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 30); });
    const spd = mk('1×', 'Playback speed (click to cycle)', (b) => {
      const si = dmSlotOf(v);
      if (si < 0 || !slots[si]) return;
      const ladder = [0.8, 1, 1.15, 1.25, 1.5, 1.75, 2, 2.5, 3];
      const cur = slotSpeed(si);
      const nx = ladder.find(x => x > cur + 0.01) || ladder[0];
      slots[si].speed = nx;
      applySlotSpeed(si);
      b.textContent = nx + '×';
    }, 'dm-spd');
    mk('☰', 'Chapters', (b) => dmChapterPopup(v, b), 'nv-chapbtn').style.display = 'none';
    const paintAudioBar = () => {
      const si = dmSlotOf(v);
      if (si >= 0) spd.textContent = (Math.round(slotSpeed(si) * 100) / 100) + '×';
      const cur = dmCurChapter(v);
      const ce = wrap.querySelector('.nv-chap');
      if (ce) ce.textContent = cur >= 0 && v._chapters[cur] ? v._chapters[cur].title : '';
    };
    // Media events update the bar without a timer retaining closed players.
    ['timeupdate', 'ratechange', 'loadedmetadata'].forEach(type => v.addEventListener(type, paintAudioBar));
    paintAudioBar();
    if (full) full.style.marginLeft = '2px';
  }
  function dirBuild(parsed, muted) {
    const si = slots.findIndex(s => s && s.parsed === parsed);
    const slot = si >= 0 ? slots[si] : null;
    const urlKey = slot ? slot.url : (parsed.href || pathToFileUrl(parsed.file || ''));
    const meta = dmGetMeta(urlKey) || {};
    const useHls = parsed.ext === 'm3u8', useDash = parsed.ext === 'mpd';
    const wrap = deckBuildNativePlayer({
      muted, urlKey, label: parsed.label, playbackSlot: si,
      // ±10 s skip for local files and LAN-streamed files (not audio, not external remote links).
      skip: (!!parsed.file || /\/lan\/stream\//i.test(parsed.href || '')) && !parsed.audio,
      crossOrigin: (parsed.file || DM.cors[parsed.href] === false) ? null : 'anonymous',
      hlsUrl: useHls ? parsed.href : null,
      src: (!parsed.file && !useHls && !useDash) ? parsed.href : null
    });
    wrap.classList.add('dm-wrap');
    const v = wrap.querySelector('.nv-main');
    const pv = wrap.querySelector('.nv-hidden-pv');
    v._dirParsed = parsed;
    // Route through the mixer (volume, EQ, meters…) once the media is there.
    if (parsed.file || DM.cors[parsed.href] !== false || useHls) {
      v.addEventListener('loadedmetadata', () => { const k = dmSlotOf(v); if (k >= 0) { try { deckAttachSlotAudio(k); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:267', e); } } }, { once: true });
    }
    if (useDash) {
      dmLoadDash().then((dj) => {
        if (!dj || !v.isConnected) { if (!dj) errorLine.textContent = 'DASH playback needs dash.js, which failed to load.'; return; }
        try {
          const pl = dj.MediaPlayer().create();
          pl.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: true } } } });
          pl.initialize(v, parsed.href, true);
          pl.on('error', (e) => { try { errorLine.textContent = 'DASH error: ' + String((e && e.error && e.error.message) || 'stream failed').slice(0, 100); } catch (err) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:276', err); } });
          v._deckDash = pl;
        } catch (e) { errorLine.textContent = 'DASH playback failed.'; }
      });
    }
    if (parsed.file) {
      if (v._plPrepared && v._plPrepared.file === parsed.file && v.readyState >= 2) {
        const prepared = v._plPrepared;
        queueMicrotask(() => { if (v.isConnected) deckPlayableLoad(v, pv, parsed, prepared.reg, wrap); });
      } else if (window.deck && window.deck.mediaRegister) {
        window.deck.mediaRegister(parsed.file).then((r) => {
          if (!r || !r.ok) {
            const gone = /ENOENT|no such file|not a file/i.test(String((r && r.error) || ''));
            const msg = gone
              ? baseName(parsed.file) + ' is no longer where Deck last saw it — it was moved, renamed or deleted.'
              : 'Cannot open ' + baseName(parsed.file) + ': ' + ((r && r.error) || 'unreadable') + (/^\\\\/.test(parsed.file) ? ' (is the network share reachable?)' : '');
            errorLine.textContent = msg;
            try { wrap.classList.add('nv-failed'); const k = dmSlotOf(v); if (k >= 0) wdMarkProblem(k, 'media', msg); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:290', e); }
            return;
          }
          if (!v.isConnected) return;
          // 107: probes the file, converts what Chromium can't play (AC-3 / DTS
          // sound, Xvid video, AVI / TS…) and loads embedded subtitles.
          if (typeof deckPlayableLoad === 'function') { deckPlayableLoad(v, pv, parsed, r, wrap); return; }
          const source = deckLocalMediaSource(r.url);
          v.src = source;
          if (pv) pv.src = source;
          const pr = v.play(); if (pr && pr.catch) pr.catch(() => {});
        });
      }
    }
    // Resume position for sources the builder cannot pre-load (files register late).
    if (parsed.audio) {
      wrap.classList.add('nv-audio');
      const art = document.createElement('div');
      art.className = 'nv-art';
      const img = meta.art || parsed.art;
      art.innerHTML = (img ? '<img loading="lazy" alt="" src="' + escHtml(img) + '">' : '<div class="nv-art-ph">♪</div>') + '<div class="nv-art-t"></div><div class="nv-chap"></div>';
      art.querySelector('.nv-art-t').textContent = parsed.label || '';
      wrap.insertBefore(art, wrap.firstChild);
      dmAudioBar(wrap, v, parsed);
    }
    // Chapters: inline (podcast:chapters / description) or a JSON file.
    try {
      const m = dmGetMeta(urlKey) || {};
      if (m.chapters && m.chapters.length) dmSetChapters(v, m.chapters);
      else if (m.chaptersUrl && window.deck && window.deck.feedFetch) {
        window.deck.feedFetch(m.chaptersUrl).then((r) => {
          try {
            const j = JSON.parse(r.text);
            const list = (j.chapters || []).map(c => ({ t: +c.startTime, title: String(c.title || '') })).filter(c => isFinite(c.t));
            if (list.length && v.isConnected) { dmSetChapters(v, list); const mm = dmGetMeta(urlKey); if (mm) mm.chapters = list; }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:325', e); }
        });
      }
      if (m.folder && m.folder.book && m.folder.files) {
        const cur = m.folder.files.indexOf(urlKey);
        // Audiobook folder: each file is a chapter (jump = play that queue item).
        v._chapters = [];
        m.folder.files.forEach((u, idx) => { v._chapters.push({ t: idx, title: baseName(fileUrlToPath(u)).replace(/\.[^.]+$/, ''), url: u }); });
        v._chapterFiles = true;
        const btn = wrap.querySelector('.nv-chapbtn'); if (btn) { btn.style.display = ''; btn.title = 'Files in this audiobook'; }
        v._chapCur = cur;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:337', e); }
    return wrap;
  }
  // File chapters index by file, not time.
  const __curChapDm = dmCurChapter;
  dmCurChapter = function(v) { if (v && v._chapterFiles) return v._chapCur == null ? -1 : v._chapCur; return __curChapDm(v); };

  const __buildIframeDir = buildIframe;
  buildIframe = function(parsed, muted) {
    if (parsed && parsed.kind === 'local-direct') return dirBuild(parsed, muted);
    return __buildIframeDir.apply(this, arguments);
  };

  // ——— Loading ———

  deckHook('loadUrl', '55-direct-folders-podcasts-__loadUrlDir', function(next, args) { const __loadUrlDir = function() { return next(Array.from(arguments)); }; return (async function(raw, targetSlot) {
    let p = null;
    try { p = parseUrl(raw); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:354', e); }
    if (p && p.kind === 'local-direct' && p.href) await dmRegister(p);
    if (!p && /^https?:\/\//i.test(String(raw || '').trim())) {
      try { if (await dmMaybeFeed(String(raw).trim())) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:357', e); }
    }
    const out = await __loadUrlDir.apply(this, arguments);
    try {
      if (p && p.kind === 'local-direct') {
        let si = typeof targetSlot === 'number' ? targetSlot : activeSlot;
        if (!slots[si] || slots[si].url !== raw) si = slots.findIndex(x => x && x.url === raw);
        // A pending YouTube chapter fetch must not paint onto this file.
        try { if (si >= 0 && typeof deckClearChapterStrip === 'function') deckClearChapterStrip(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:365', e); }
        const s = si >= 0 ? slots[si] : null;
        if (s) {
          s.kind = 'direct';
          try { if (recent[0] && recent[0].url === raw) { recent[0].kind = 'direct'; recent[0].label = p.label; saveRecent(); renderChips(); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:369', e); }
          dmNoteFile(raw);
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:373', e); }
    return out;
  }).apply(this, args); }, { order: deckWrapperOrder() });
  const __kindColorDir = kindColor;
  kindColor = function(kind) { if (kind === 'direct') return '#8b93a1'; return __kindColorDir.apply(this, arguments); };
  const __destroyMediaDir = destroySlotMedia;
  destroySlotMedia = function(i) {
    try { const m = screens[i] && screens[i].querySelectorAll('video'); m && m.forEach(x => { if (x._deckDash) { try { x._deckDash.reset(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:380', e); } x._deckDash = null; } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:380', e); }
    return __destroyMediaDir.apply(this, arguments);
  };

  // ——— Queue ———
  const __addQueueDir = addToQueue;
  addToQueue = function(url, label) {
    if (isDirectUrl(url)) {
      if (deckInQueue(url) >= 0) { errorLine.textContent = 'Already in the queue.'; return; }
      const p = parseUrl(url);
      ytQueue.push({ url, label: label || p.label, direct: true, kind: 'direct' });
      saveQueue(); renderQueue();
            return;
    }
    return __addQueueDir.apply(this, arguments);
  };
  const __pqiDir = playQueueIndex;
  playQueueIndex = function(idx) {
    const it = ytQueue[idx];
    if (it && !it.blobUrl && it.url && isDirectUrl(it.url)) {
      ytQueueIndex = idx;
      saveQueue();
      loadUrl(it.url, activeSlot);
      renderQueue();
      return;
    }
    return __pqiDir.apply(this, arguments);
  };

  // ——— Settings ▸ Direct streams ———
  (function() {
    const ta = document.getElementById('dirHeaderRules');
    if (ta) {
      ta.value = dmRulesText();
      let t = null;
      ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { try { localStorage.setItem('deck_direct_headers', ta.value); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:416', e); } dmPushRules(); }, 400); });
    }
    const test = document.getElementById('dirHeaderTest');
    if (test) test.addEventListener('click', async () => {
      const u = await askText('Test the header rules', 'https://example.com/live/stream.m3u8', 'Paste a stream URL: Deck shows which headers it would send to that host.');
      if (!u) return;
      try { const r = await window.deck.streamHeadersTest(u); errorLine.textContent = r && r.ok ? 'Host ' + r.host + ' → ' + (Object.keys(r.headers).length ? Object.keys(r.headers).map(k => k + ': ' + String(r.headers[k]).slice(0, 40)).join(' · ') : 'no extra headers') + (r.cors ? ' · CORS added' : '') : 'Test failed.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:422', e); }
    });
  })();

  // ═══ Media sources: folders / network shares / DLNA ═══
  const MS_KEY = 'deck_media_sources_v1';
  const MS = { open: false, sel: null, files: [], filter: '', dlna: { stack: [], data: null }, scanning: false };
  function msLoad() { try { const o = JSON.parse(localStorage.getItem(MS_KEY) || 'null'); if (o && Array.isArray(o.sources)) return o; } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:429', e); } return { sources: [] }; }
  function msSave(o) { try { localStorage.setItem(MS_KEY, JSON.stringify(o)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:430', e); } }
  const msId = () => 's' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
  function msFmtSize(n) { if (!n) return ''; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return (n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)) + ' ' + u[i]; }
  function msModal(id, html, cls) {
    document.querySelectorAll('#' + id).forEach(m => m.remove());
    const bd = document.createElement('div');
    bd.className = 'modal-backdrop open';
    bd.id = id;
    bd.innerHTML = '<div class="modal ' + (cls || '') + '" role="dialog" aria-modal="true">' + html + '</div>';
    const dlg = bd.firstElementChild;
    const heading = dlg && dlg.querySelector('h2, h3');
    if (dlg && heading) {
      if (!heading.id) heading.id = id + 'Title';
      dlg.setAttribute('aria-labelledby', heading.id);
    }
    document.body.appendChild(bd);
    // Opening double-clicks land their second click on the fresh backdrop
    // (it covers the menu button just clicked) — that must not instantly
    // close what just opened.
    const born = Date.now();
    bd.addEventListener('click', (e) => { if (e.target === bd && Date.now() - born > 400) bd.remove(); });
    bd.addEventListener('keydown', (e) => { if (e.key === 'Escape') bd.remove(); });
    return bd;
  }
  async function msScan(src) {
    if (!window.deck || !window.deck.folderScan) return { ok: false, error: 'Restart Deck to browse folders.' };
    return window.deck.folderScan({ path: src.path, depth: 3, limit: 3000 });
  }
  function msFileItems(src, files) {
    return files.map((f) => ({ url: pathToFileUrl(f.path), label: f.name.replace(/\.[^.]+$/, ''), path: f.path, size: f.size, kind: f.kind, rel: f.rel }));
  }
  function msDescribeProgress(url) {
    try { const w = deckWatchInfo(url); if (!w) return ''; return w.done ? '✓' : (w.pct != null ? w.pct + '%' : fmtTime(w.max)); } catch (e) { return ''; }
  }
  function msNoteMeta(src, items) {
    items.forEach((it) => dmSetMeta(it.url, { title: it.label, folder: { root: src.path, name: src.name, book: !!src.book, files: src.book ? items.map(x => x.url) : undefined } }));
  }
  function msPlay(src, items, start) {
    if (!items.length) return;
    msNoteMeta(src, items);
    const idx = Math.max(0, Math.min(items.length - 1, start | 0));
    const first = items[idx];
    const rest = items.slice(idx + 1);
    MS.queueSrc = src.id;
    const isLocal = first && (first.path || (typeof deckLocalReal === 'function' && deckLocalReal(first.url)));
    if (isLocal && typeof deckOpenLocalPaths === 'function') {
      const paths = items.slice(idx).map(it => it.path || it.url).filter(Boolean);
      deckOpenLocalPaths(paths, activeSlot);
      return;
    }
    if (first) loadUrl(first.url, activeSlot);
    if (rest.length && window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') {
      window.DeckPlayQueue.addMany(rest.map(it => ({ url: it.url, label: it.label })));
    }
  }
  function dmNoteFile(raw) {
    try {
      if (!/^file:/i.test(String(raw))) return;
      const p = fileUrlToPath(raw);
      const st = msLoad();
      let hit = false;
      st.sources.forEach((s) => { if (s.type === 'folder' && s.path && p.toLowerCase().indexOf(s.path.toLowerCase()) === 0) { s.lastFile = p; s.lastAt = Date.now(); hit = true; } });
      if (hit) msSave(st);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:481', e); }
  }
  function msSrcBar(src) {
    if (!src) return '';
    if (src.type === 'dlna') return '<div class="ms-bar"><button type="button" data-a="dl-play">▶ Play all here</button><button type="button" data-a="dl-queue">＋ Queue all here</button><button type="button" data-a="dl-up">↑ Up</button><button type="button" data-a="rm">Remove server</button></div>';
    return '<div class="ms-bar">' +
      (src.lastFile ? '<button type="button" class="primary" data-a="cont" title="' + escHtml(src.lastFile) + '">▶ Continue: ' + escHtml(baseName(src.lastFile).replace(/\.[^.]+$/, '').slice(0, 28)) + '</button>' : '') +
      '<button type="button" data-a="playall">▶ Play all</button><button type="button" data-a="queueall">＋ Queue all</button><button type="button" data-a="rescan">↻ Rescan</button>' +
      '<label title="Poll this folder every 25 s; new files are added to the playlist automatically"><input type="checkbox" data-a="watch"' + (src.watch ? ' checked' : '') + '> Watch for new files</label>' +
      '<label title="Files play in order as chapters of one book; the speed you choose is remembered for this folder"><input type="checkbox" data-a="book"' + (src.book ? ' checked' : '') + '> Audiobook mode</label>' +
      '<button type="button" data-a="rm">Remove</button></div>';
  }
  async function msRender(bd) {
    const st = msLoad();
    const side = bd.querySelector('.ms-list'), main = bd.querySelector('.ms-main');
    side.innerHTML = st.sources.map(s => '<button type="button" class="ms-src' + (s.id === MS.sel ? ' on' : '') + '" data-id="' + escHtml(s.id) + '" title="' + escHtml(s.path || s.location || '') + '"><b>' + (s.type === 'dlna' ? '📡' : (/^\\\\/.test(s.path || '') ? '🖧' : '📁')) + '</b><span>' + escHtml(s.name) + '</span>' + (s.watch ? '<em>👁</em>' : '') + '</button>').join('') || '<div class="ms-empty">No sources yet — add a folder, a network path (\\\\server\\share) or discover DLNA servers.</div>';
    side.querySelectorAll('.ms-src').forEach(b => b.addEventListener('click', () => { MS.sel = b.dataset.id; MS.filter = ''; MS.dlna = { stack: [], data: null }; msRender(bd); }));
    // No sources yet: one centred empty state across the whole body, with the add buttons in a row.
    const body = bd.querySelector('.ms-body');
    if (body) body.classList.toggle('ms-none', !st.sources.length);
    if (!st.sources.length) {
      main.innerHTML = '<div class="ms-none-box"><b>No media sources yet</b><span>Add a folder on this computer or a network share (<code>\\\\server\\share</code>), or find DLNA / UPnP servers on your network.</span><div class="ms-none-acts"><button type="button" class="primary" data-ms="msAddFolder">＋ Add folder…</button><button type="button" data-ms="msAddPath">＋ Add network path…</button><button type="button" data-ms="msDlna">＋ Find DLNA servers</button></div></div>';
      main.querySelectorAll('[data-ms]').forEach(b => b.addEventListener('click', () => { const t = bd.querySelector('#' + b.dataset.ms); if (t) { if (b.dataset.ms === 'msDlna') { b.disabled = true; b.textContent = 'Searching…'; } t.click(); } }));
      return;
    }
    const src = st.sources.find(s => s.id === MS.sel) || null;
    if (!src) { main.innerHTML = '<div class="ms-empty">Pick a source on the left.</div>'; return; }
    main.innerHTML = '<div class="ms-head"><div class="ms-title"></div></div>' + msSrcBar(src) + '<input type="search" class="ms-filter" placeholder="Filter…" autocomplete="off"><div class="ms-files"><div class="ms-empty">Loading…</div></div>';
    main.querySelector('.ms-title').textContent = src.name + (src.path ? ' — ' + src.path : '');
    const filter = main.querySelector('.ms-filter');
    filter.value = MS.filter;
    const filesEl = main.querySelector('.ms-files');
    const wire = (fn) => { main.querySelector('.ms-bar').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b && b.tagName === 'BUTTON') fn(b.dataset.a, b); }); };
    if (src.type === 'dlna') { await msRenderDlna(bd, src, main, filesEl, filter, wire); return; }
    MS.scanning = true;
    const r = await msScan(src);
    MS.scanning = false;
    if (MS.sel !== src.id || !bd.isConnected) return;
    if (!r || !r.ok) { filesEl.innerHTML = '<div class="ms-empty">' + escHtml((r && r.error) || 'Could not read this folder.') + (/^\\\\/.test(src.path) ? ' Is the network share online?' : '') + '</div>'; wire((a) => { if (a === 'rm') msRemove(bd, src); }); return; }
    MS.files = msFileItems(src, r.files);
    const paint = () => {
      const q = filter.value.trim().toLowerCase();
      MS.filter = filter.value;
      const list = MS.files.filter(f => !q || f.rel.toLowerCase().indexOf(q) >= 0);
      filesEl.innerHTML = (list.length ? list.slice(0, 600).map((f, j) => '<div class="ms-row' + (DIR_WEAK.indexOf(f.path.split('.').pop().toLowerCase()) >= 0 ? ' weak' : '') + '" data-u="' + escHtml(f.url) + '" title="' + escHtml(f.path) + '"><span class="ms-k">' + (f.kind === 'audio' ? '♪' : '▣') + '</span><span class="ms-n">' + escHtml(f.rel) + '</span><span class="ms-sz">' + msFmtSize(f.size) + '</span><span class="ms-pg">' + escHtml(msDescribeProgress(f.url)) + '</span><button type="button" data-p="1" title="Play from here (rest of the list queues after it)">▶</button><button type="button" data-q="1" title="Add to queue">＋</button></div>').join('') : '<div class="ms-empty">' + (MS.files.length ? 'No file matches.' : 'No media files here.') + '</div>') + (list.length > 600 ? '<div class="ms-empty">' + (list.length - 600) + ' more — filter to narrow.</div>' : '');
    };
    paint();
    filter.addEventListener('input', paint);
    filesEl.addEventListener('click', (e) => {
      const row = e.target.closest('.ms-row');
      if (!row) return;
      const it = MS.files.find(f => f.url === row.dataset.u);
      if (!it) return;
      const qBtn = e.target.closest('[data-q]');
      if (qBtn) {
        e.stopPropagation();
        if (typeof deckAddMenuOpen === 'function') deckAddMenuOpen(qBtn, it.url, it.label, { onBeforeAdd: () => msNoteMeta(src, [it]) });
        else { msNoteMeta(src, [it]); addToQueue(it.url, it.label); }
        return;
      }
      const idx = MS.files.indexOf(it);
      msPlay(src, MS.files, idx);
    });
    wire(async (a, btn) => {
      const st2 = msLoad();
      const cur = st2.sources.find(s => s.id === src.id) || src;
      if (a === 'playall') msPlay(cur, MS.files, 0);
      else if (a === 'queueall') {
        const entries = MS.files.map(f => ({ url: f.url, label: f.label }));
        if (typeof deckAddManyMenuOpen === 'function' && btn) {
          deckAddManyMenuOpen(btn, entries, {
            onBeforeAdd: () => msNoteMeta(cur, MS.files),
            onLibrary: (list) => {
              let n = 0;
              const addedUrls = [];
              list.forEach(f => { if (deckInQueue(f.url) < 0) { ytQueue.push({ url: f.url, label: f.label, direct: true, kind: 'direct' }); addedUrls.push(f.url); n++; } });
              saveQueue(); renderQueue();
              try { if (addedUrls.length && typeof deckPreconvertLocal === 'function') deckPreconvertLocal(addedUrls); } catch (_e) { deckDebugCatch('55-direct-folders-podcasts', _e); }
              errorLine.textContent = 'Added ' + n + ' file' + (n === 1 ? '' : 's') + ' from ' + cur.name + ' to Media library.';
            }
          });
        } else {
          msNoteMeta(cur, MS.files); let n = 0; const addedUrls = []; MS.files.forEach(f => { if (deckInQueue(f.url) < 0) { ytQueue.push({ url: f.url, label: f.label, direct: true, kind: 'direct' }); addedUrls.push(f.url); n++; } }); saveQueue(); renderQueue(); try { if (addedUrls.length && typeof deckPreconvertLocal === 'function') deckPreconvertLocal(addedUrls); } catch (_e) { deckDebugCatch('55-direct-folders-podcasts', _e); } errorLine.textContent = 'Queued ' + n + ' file' + (n === 1 ? '' : 's') + ' from ' + cur.name + '.';
        }
      }
      else if (a === 'cont') { const k = MS.files.findIndex(f => f.path === cur.lastFile); msPlay(cur, MS.files, Math.max(0, k)); }
      else if (a === 'rescan') msRender(bd);
      else if (a === 'rm') msRemove(bd, cur);
      else if (a === 'watch' || a === 'book') {
        const box = main.querySelector('[data-a="' + a + '"]');
        cur[a] = !!box.checked;
        if (a === 'watch') cur.known = MS.files.map(f => f.path);
        msSave(st2);
        errorLine.textContent = a === 'watch' ? (cur.watch ? 'Watching ' + cur.name + ' — new files join the playlist.' : 'No longer watching ' + cur.name + '.') : (cur.book ? 'Audiobook mode: ' + cur.name + ' plays as chapters and remembers its speed.' : 'Audiobook mode off.');
        msRender(bd);
      }
    });
  }
  function msRemove(bd, src) {
    const st = msLoad();
    st.sources = st.sources.filter(s => s.id !== src.id);
    msSave(st);
    MS.sel = st.sources[0] ? st.sources[0].id : null;
    msRender(bd);
  }
  async function msAddFolder(bd, p) {
    if (!p) { const r = await window.deck.folderPick(); if (!r || !r.ok) return; p = r.path; }
    const st = msLoad();
    if (st.sources.some(s => s.type === 'folder' && s.path.toLowerCase() === p.toLowerCase())) { MS.sel = st.sources.find(s => s.path.toLowerCase() === p.toLowerCase()).id; msRender(bd); return; }
    const src = { id: msId(), type: 'folder', path: p, name: baseName(p) || p, watch: false, book: false, added: Date.now() };
    st.sources.push(src);
    msSave(st);
    MS.sel = src.id;
    msRender(bd);
  }
  async function msRenderDlna(bd, src, main, filesEl, filter, wire) {
    const id = MS.dlna.stack.length ? MS.dlna.stack[MS.dlna.stack.length - 1].id : '0';
    const r = await window.deck.dlnaBrowse({ control: src.control, id, start: 0, count: 300 });
    if (MS.sel !== src.id || !bd.isConnected) return;
    if (!r || !r.ok) { filesEl.innerHTML = '<div class="ms-empty">' + escHtml((r && r.error) || 'The server did not answer.') + '</div>'; wire((a) => { if (a === 'rm') msRemove(bd, src); }); return; }
    const toItem = (it) => {
      const ext = ({ 'video/mp4': 'mp4', 'video/x-matroska': 'mkv', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/flac': 'flac', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac', 'audio/x-flac': 'flac' })[it.mime] || (it.audio ? 'mp3' : 'mp4');
      const url = it.url.replace(/#.*$/, '') + '#deck=' + ext;
      return { url, label: it.title, size: it.size, kind: it.audio ? 'audio' : 'video', rel: it.title, art: it.art };
    };
    MS.dlna.data = r;
    const items = r.items.map(toItem);
    const crumbs = MS.dlna.stack.map(s => s.title).join(' / ');
    filesEl.innerHTML = (crumbs ? '<div class="ms-crumb">' + escHtml(crumbs) + '</div>' : '') +
      r.containers.map(c => '<div class="ms-row ms-dir" data-cid="' + escHtml(c.id) + '"><span class="ms-k">📁</span><span class="ms-n">' + escHtml(c.title) + '</span><span class="ms-sz">' + (c.count != null ? c.count : '') + '</span></div>').join('') +
      items.map((f, j) => '<div class="ms-row" data-j="' + j + '"><span class="ms-k">' + (f.kind === 'audio' ? '♪' : '▣') + '</span><span class="ms-n">' + escHtml(f.rel) + '</span><span class="ms-sz">' + msFmtSize(f.size) + '</span><span class="ms-pg">' + escHtml(msDescribeProgress(f.url)) + '</span><button type="button" data-p="1">▶</button><button type="button" data-q="1">＋</button></div>').join('') +
      ((r.containers.length + items.length) ? '' : '<div class="ms-empty">Nothing playable here.</div>');
    filter.style.display = 'none';
    filesEl.onclick = (e) => {
      const d = e.target.closest('.ms-dir');
      if (d) { MS.dlna.stack.push({ id: d.dataset.cid, title: d.querySelector('.ms-n').textContent }); msRender(bd); return; }
      const row = e.target.closest('.ms-row[data-j]');
      if (!row) return;
      const it = items[+row.dataset.j];
      const qBtn = e.target.closest('[data-q]');
      if (qBtn) {
        e.stopPropagation();
        if (typeof deckAddMenuOpen === 'function') deckAddMenuOpen(qBtn, it.url, it.label, { onBeforeAdd: () => dmSetMeta(it.url, { title: it.label, art: it.art }) });
        else addToQueue(it.url, it.label);
        return;
      }
      dmSetMeta(it.url, { title: it.label, art: it.art });
      msPlay(src, items, +row.dataset.j);
    };
    wire((a, btn) => {
      if (a === 'dl-up') { MS.dlna.stack.pop(); msRender(bd); }
      else if (a === 'dl-play') { items.forEach(it => dmSetMeta(it.url, { title: it.label, art: it.art })); msPlay(src, items, 0); }
      else if (a === 'dl-queue') {
        if (typeof deckAddManyMenuOpen === 'function' && btn) {
          deckAddManyMenuOpen(btn, items.map(it => ({ url: it.url, label: it.label })), {
            onBeforeAdd: () => items.forEach(it => dmSetMeta(it.url, { title: it.label, art: it.art }))
          });
        } else { items.forEach(it => addToQueue(it.url, it.label)); errorLine.textContent = 'Queued ' + items.length + ' item(s).'; }
      }
      else if (a === 'rm') msRemove(bd, src);
    });
  }
  function msOpen() {
    const bd = msModal('msModal',
      '<h2>Media sources</h2><p class="hint">Folders on a disk or network share (<code>\\\\server\\share</code>, mapped drives) and DLNA / UPnP media servers. Files play in the native player: seek preview, speed, EQ, resume per file.</p>' +
      '<div class="ms-body"><div class="ms-side"><div class="ms-list"></div><div class="ms-add">' +
      '<button type="button" id="msAddFolder">＋ Add folder…</button><button type="button" id="msAddPath">＋ Add network path…</button><button type="button" id="msDlna">＋ Find DLNA servers</button></div></div>' +
      '<div class="ms-main"></div></div><div class="actions"><button type="button" id="msClose">Close</button></div>', 'ms-modal ms-wide');
    bd.querySelector('#msClose').addEventListener('click', () => bd.remove());
    bd.querySelector('#msAddFolder').addEventListener('click', () => msAddFolder(bd));
    bd.querySelector('#msAddPath').addEventListener('click', async () => { const p = await askText('Add a folder or network share', '\\\\server\\share\\videos', 'A local folder (C:\\Videos) or a share (\\\\server\\share).'); if (p && p.trim()) msAddFolder(bd, p.trim()); });
    bd.querySelector('#msDlna').addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Searching…';
      const r = await window.deck.dlnaDiscover();
      b.disabled = false; b.textContent = '＋ Find DLNA servers';
      const st = msLoad();
      let added = 0;
      ((r && r.devices) || []).forEach((d) => { if (!st.sources.some(s => s.type === 'dlna' && s.control === d.control)) { st.sources.push({ id: msId(), type: 'dlna', name: d.name, control: d.control, location: d.location }); added++; } });
      msSave(st);
      errorLine.textContent = r && r.devices && r.devices.length ? 'Found ' + r.devices.length + ' DLNA server' + (r.devices.length === 1 ? '' : 's') + (added ? ' (' + added + ' new).' : '.') : 'No DLNA / UPnP media server answered on this network.';
      msRender(bd);
    });
    const st = msLoad();
    if (!MS.sel || !st.sources.some(s => s.id === MS.sel)) MS.sel = st.sources[0] ? st.sources[0].id : null;
    msRender(bd);
    return bd;
  }
  // Watched folders: new files join the playlist.
  // Session floor: only files created/modified while the app is open queue
  // or toast. Files added while closed become known silently on the next
  // scan — no queue flood, no backlog toasts.
  async function msWatchTick() {
    try {
      if (!window.deck || !window.deck.folderScan) return;
      const boot = (function() { try { if (typeof deckSessionBootTs === 'number') return deckSessionBootTs; if (window.__deckBootTs) return window.__deckBootTs; } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:640', e); } return 0; })();
      const skew = 5 * 60 * 1000;
      const st = msLoad();
      let changed = false;
      for (const src of st.sources) {
        if (src.type !== 'folder' || !src.watch) continue;
        const r = await msScan(src);
        if (!r || !r.ok) continue;
        const known = new Set(src.known || []);
        const fresh = r.files.filter(f => !known.has(f.path));
        if (!src.known) { src.known = r.files.map(f => f.path); changed = true; continue; }
        if (!fresh.length) continue;
        src.known = r.files.map(f => f.path);
        changed = true;
        const sessionFresh = fresh.filter(f => (f.mtime || 0) >= boot - skew);
        if (!sessionFresh.length) continue;
        const items = msFileItems(src, sessionFresh);
        msNoteMeta(src, items);
        let added = 0;
        items.forEach((it) => { if (deckInQueue(it.url) < 0) { ytQueue.push({ url: it.url, label: it.label, direct: true, kind: 'direct' }); added++; } });
        if (added) { saveQueue(); renderQueue(); errorLine.textContent = added + ' new file' + (added === 1 ? '' : 's') + ' in ' + src.name + ' added to the queue.'; try { if (typeof deckNotify === 'function') deckNotify({ title: 'New in ' + src.name, body: items[0].label + (added > 1 ? ' +' + (added - 1) + ' more' : ''), url: items[0].url }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:660', e); } }
      }
      if (changed) msSave(st);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:663', e); }
  }
  setInterval(msWatchTick, 25000);

  // ═══ Podcasts / audiobooks ═══
  const POD_KEY = 'deck_podcasts_v1';
  const POD = { cur: null, results: null };
  function podLoad() { try { return JSON.parse(localStorage.getItem(POD_KEY) || '[]') || []; } catch (e) { return []; } }
  function podSave(l) { try { localStorage.setItem(POD_KEY, JSON.stringify(l.slice(0, 60))); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:671', e); } }
  function podDur(t) {
    t = String(t || '').trim();
    if (!t) return 0;
    if (/^\d+$/.test(t)) return +t;
    const p = t.split(':').map(Number);
    if (p.some(x => !isFinite(x))) return 0;
    return p.reduce((a, x) => a * 60 + x, 0);
  }
  function podChaptersFromText(txt) {
    const out = [];
    String(txt || '').split(/\r?\n|<br\s*\/?>|<\/p>|<\/li>/i).forEach((line) => {
      const l = line.replace(/<[^>]+>/g, '').trim();
      const m = /^[\(\[]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\)\]]?\s*[-–—:.)]?\s*(.{2,90})$/.exec(l);
      if (m) out.push({ t: podDur(m[1]), title: m[2].trim() });
    });
    return out.length >= 3 && out[0].t < 90 && out.every((c, k) => k === 0 || c.t > out[k - 1].t) ? out : [];
  }
  function podParse(text, feedUrl) {
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.querySelector('parsererror')) return null;
    const q = (el, name) => { const n = el.getElementsByTagName(name)[0]; return n ? (n.textContent || '').trim() : ''; };
    const ch = doc.getElementsByTagName('channel')[0];
    const isAtom = !ch && doc.getElementsByTagName('feed')[0];
    const root = ch || doc.getElementsByTagName('feed')[0];
    if (!root) return null;
    const imgEl = Array.from(root.getElementsByTagName('itunes:image'))[0];
    const feed = {
      url: feedUrl,
      title: q(root, 'title') || feedUrl,
      author: q(root, 'itunes:author') || q(root, 'author'),
      image: (imgEl && imgEl.getAttribute('href')) || (root.getElementsByTagName('image')[0] ? q(root.getElementsByTagName('image')[0], 'url') : ''),
      desc: q(root, 'description').replace(/<[^>]+>/g, '').slice(0, 300),
      eps: []
    };
    Array.from(doc.getElementsByTagName(isAtom ? 'entry' : 'item')).forEach((it) => {
      let enc = null, type = '';
      if (isAtom) { const l = Array.from(it.getElementsByTagName('link')).find(x => x.getAttribute('rel') === 'enclosure'); if (l) { enc = l.getAttribute('href'); type = l.getAttribute('type') || ''; } }
      else { const e = it.getElementsByTagName('enclosure')[0]; if (e) { enc = e.getAttribute('url'); type = e.getAttribute('type') || ''; } }
      if (!enc || !/^https?:/i.test(enc)) return;
      const desc = q(it, 'content:encoded') || q(it, 'description') || q(it, 'summary');
      const pc = it.getElementsByTagName('podcast:chapters')[0];
      let inline = Array.from(it.getElementsByTagName('psc:chapter')).map(c => ({ t: podDur(c.getAttribute('start')), title: c.getAttribute('title') || '' }));
      if (!inline.length) inline = podChaptersFromText(desc);
      const ii = it.getElementsByTagName('itunes:image')[0];
      feed.eps.push({
        title: q(it, 'title') || 'Episode', url: enc, type,
        date: Date.parse(q(it, 'pubDate') || q(it, 'published') || q(it, 'updated')) || 0,
        dur: podDur(q(it, 'itunes:duration')),
        ep: parseInt(q(it, 'itunes:episode'), 10) || null,
        desc: desc.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400),
        chaptersUrl: pc ? pc.getAttribute('url') : '',
        chapters: inline,
        image: ii ? ii.getAttribute('href') : ''
      });
    });
    feed.eps.sort((a, b) => b.date - a.date);
    return feed.eps.length ? feed : null;
  }
  function podEpUrl(ep) {
    const ext = (() => { try { const m = /\.([a-z0-9]{2,4})$/i.exec(new URL(ep.url).pathname); if (m && DIR_HTTP_EXT.indexOf(m[1].toLowerCase()) >= 0) return ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:731', e); } return /mpeg|mp3/i.test(ep.type) ? 'mp3' : /mp4|m4a|aac/i.test(ep.type) ? 'm4a' : /ogg|opus/i.test(ep.type) ? 'ogg' : /flac/i.test(ep.type) ? 'flac' : /wav/i.test(ep.type) ? 'wav' : /video/i.test(ep.type) ? 'mp4' : 'mp3'; })();
    return ext ? ep.url.replace(/#.*$/, '') + '#deck=' + ext : ep.url;
  }
  function podPlay(feed, ep, queueAfter) {
    const url = podEpUrl(ep);
    dmSetMeta(url, { title: ep.title, art: ep.image || feed.image, feed: { url: feed.url, title: feed.title }, chapters: ep.chapters && ep.chapters.length ? ep.chapters : undefined, chaptersUrl: ep.chaptersUrl || undefined });
    if (queueAfter) { if (deckInQueue(url) < 0) { ytQueue.push({ url, label: ep.title, direct: true, kind: 'direct' }); saveQueue(); renderQueue(); } return url; }
    loadUrl(url, activeSlot);
    return url;
  }
  async function podFetch(url) {
    const r = await window.deck.feedFetch(url);
    if (!r || !r.ok) return { error: (r && r.error) || ('HTTP ' + (r && r.status)) };
    const feed = podParse(r.text, r.url || url);
    if (!feed) return { error: 'No podcast episodes found in that feed.' };
    return { feed };
  }
  async function dmMaybeFeed(raw) {
    if (!window.deck || !window.deck.feedFetch) return false;
    const msg = 'Checking whether that link is a podcast feed…';
    errorLine.textContent = msg;
    const r = await window.deck.feedFetch(raw);
    if (errorLine.textContent === msg) errorLine.textContent = '';
    if (!r || !r.ok || !/<(rss|feed|channel)\b/i.test(String(r.text).slice(0, 4000))) return false;
    const feed = podParse(r.text, r.url || raw);
    if (!feed) return false;
    podOpen(feed);
    return true;
  }
  function podOpen(preFeed) {
    const bd = msModal('podModal',
      '<h2>Podcasts &amp; audiobooks</h2>' +
      '<form class="pod-search" id="podForm"><input type="text" id="podInput" aria-label="Podcast search or RSS feed URL" placeholder="Paste an RSS feed URL, or search for a podcast…" autocomplete="off"><button type="submit" class="primary">Go</button></form>' +
      '<div class="pod-subs" id="podSubs"></div><div class="pod-main" id="podMain"></div>' +
      '<div class="actions"><button type="button" id="podClose">Close</button></div>', 'pod-modal');
    bd.querySelector('#podClose').addEventListener('click', () => bd.remove());
    const main = bd.querySelector('#podMain'), subs = bd.querySelector('#podSubs'), inp = bd.querySelector('#podInput');
    const paintSubs = () => {
      const l = podLoad();
      subs.innerHTML = l.map(f => '<button type="button" class="pod-sub" data-u="' + escHtml(f.url) + '" title="' + escHtml(f.title) + '">' + (f.image ? '<img loading="lazy" decoding="async" alt="" src="' + escHtml(f.image) + '">' : '<b>♪</b>') + '<span>' + escHtml(f.title.slice(0, 26)) + '</span></button>').join('');
    };
    subs.addEventListener('click', (e) => { const b = e.target.closest('.pod-sub'); if (b) load(b.dataset.u); });
    const showFeed = (feed) => {
      POD.cur = feed;
      const subd = podLoad().some(f => f.url === feed.url);
      main.innerHTML = '<div class="pod-head">' + (feed.image ? '<img loading="lazy" alt="" src="' + escHtml(feed.image) + '">' : '') + '<div><div class="pod-t"></div><div class="pod-a"></div></div>' +
        '<div class="pod-acts"><button type="button" data-a="sub">' + (subd ? '★ Subscribed' : '☆ Subscribe') + '</button><button type="button" data-a="q5">＋ Latest 5</button><button type="button" data-a="qall" title="Every unplayed episode, oldest first (serials / audiobooks)">＋ Unplayed, oldest first</button></div></div><div class="pod-eps"></div>';
      main.querySelector('.pod-t').textContent = feed.title;
      main.querySelector('.pod-a').textContent = feed.author + (feed.eps.length ? ' · ' + feed.eps.length + ' episodes' : '');
      const eps = main.querySelector('.pod-eps');
      eps.innerHTML = feed.eps.slice(0, 300).map((ep, j) => {
        const url = podEpUrl(ep), pr = msDescribeProgress(url);
        return '<div class="pod-ep" data-j="' + j + '"><div class="pod-en"><b></b><span>' + (ep.date ? deckDate(new Date(ep.date)) : '') + (ep.dur ? ' · ' + fmtTime(ep.dur) : '') + (ep.chapters && ep.chapters.length || ep.chaptersUrl ? ' · chapters' : '') + '</span></div><span class="pod-pg">' + escHtml(pr) + '</span><button type="button" data-p="1" title="Play in the active slot">▶</button><button type="button" data-q="1" title="Add to queue">＋</button><button type="button" data-d="1" title="Mark as played">✓</button></div>';
      }).join('');
      eps.querySelectorAll('.pod-ep').forEach((row, j) => { row.querySelector('b').textContent = feed.eps[j].title; row.title = feed.eps[j].desc; });
      eps.onclick = (e) => {
        const row = e.target.closest('.pod-ep');
        if (!row) return;
        const ep = feed.eps[+row.dataset.j];
        const qBtn = e.target.closest('[data-q]');
        if (qBtn) {
          e.stopPropagation();
          const url = podEpUrl(ep);
          const note = () => dmSetMeta(url, { title: ep.title, art: ep.image || feed.image, feed: { url: feed.url, title: feed.title }, chapters: ep.chapters && ep.chapters.length ? ep.chapters : undefined, chaptersUrl: ep.chaptersUrl || undefined });
          if (typeof deckAddMenuOpen === 'function') deckAddMenuOpen(qBtn, url, ep.title, { onBeforeAdd: note });
          else { podPlay(feed, ep, true); errorLine.textContent = 'Queued “' + ep.title.slice(0, 50) + '”.'; }
        }
        else if (e.target.closest('[data-d]')) { deckWatchMarkDone(podEpUrl(ep), ep.title); showFeed(feed); }
        else { podPlay(feed, ep); }
      };
      try {
        deckListKeys(eps, {
          itemSel: '.pod-ep',
          onPick: (row) => { const b = row.querySelector('[data-p]'); if (b) b.click(); else row.click(); }
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:799', e); }
      main.querySelector('.pod-acts').onclick = (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        const noteEp = (ep) => dmSetMeta(podEpUrl(ep), { title: ep.title, art: ep.image || feed.image, feed: { url: feed.url, title: feed.title }, chapters: ep.chapters && ep.chapters.length ? ep.chapters : undefined, chaptersUrl: ep.chaptersUrl || undefined });
        if (b.dataset.a === 'sub') {
          let l = podLoad();
          if (l.some(f => f.url === feed.url)) l = l.filter(f => f.url !== feed.url);
          else l.unshift({ url: feed.url, title: feed.title, image: feed.image, seen: feed.eps[0] ? feed.eps[0].date : 0 });
          podSave(l); paintSubs(); showFeed(feed);
        } else if (b.dataset.a === 'q5') {
          const list = feed.eps.slice(0, 5).reverse();
          if (typeof deckAddManyMenuOpen === 'function') {
            deckAddManyMenuOpen(b, list.map(ep => ({ url: podEpUrl(ep), label: ep.title })), {
              onBeforeAdd: () => list.forEach(noteEp)
            });
          } else { list.forEach(ep => podPlay(feed, ep, true)); errorLine.textContent = 'Queued the latest 5 episodes.'; }
        }
        else if (b.dataset.a === 'qall') {
          const list = feed.eps.slice().reverse().filter((ep) => { const w = deckWatchInfo(podEpUrl(ep)); return !(w && w.done); });
          if (typeof deckAddManyMenuOpen === 'function') {
            deckAddManyMenuOpen(b, list.map(ep => ({ url: podEpUrl(ep), label: ep.title })), {
              emptyText: 'All episodes are already played.',
              onBeforeAdd: () => list.forEach(noteEp)
            });
          } else {
            let n = 0;
            list.forEach((ep) => { podPlay(feed, ep, true); n++; });
            try { if (queueAutoplay) queueAutoplay.checked = true; } catch (err) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:812', err); }
            errorLine.textContent = 'Queued ' + n + ' unplayed episode' + (n === 1 ? '' : 's') + ', oldest first.';
          }
        }
      };
      // The list is now "seen".
      const l = podLoad(); const me = l.find(f => f.url === feed.url);
      if (me) { me.seen = feed.eps[0] ? feed.eps[0].date : 0; podSave(l); }
    };
    const load = async (url) => {
      main.innerHTML = '<div class="ms-empty">Loading feed…</div>';
      const r = await podFetch(url);
      if (r.error) { main.innerHTML = '<div class="ms-empty">' + escHtml(r.error) + '</div>'; return; }
      showFeed(r.feed);
    };
    bd.querySelector('#podForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = inp.value.trim();
      if (!v) return;
      if (/^https?:\/\//i.test(v)) { load(v); return; }
      main.innerHTML = '<div class="ms-empty">Searching…</div>';
      const r = await window.deck.feedFetch('https://itunes.apple.com/search?media=podcast&limit=14&term=' + encodeURIComponent(v));
      let list = [];
      try { list = (JSON.parse(r.text).results || []).filter(x => x.feedUrl); } catch (err) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:834', err); }
      if (!list.length) { main.innerHTML = '<div class="ms-empty">No podcast found for “' + escHtml(v) + '”. Paste its RSS feed URL instead.</div>'; return; }
      main.innerHTML = '<div class="pod-results">' + list.map((x, j) => '<button type="button" class="pod-res" data-j="' + j + '"><img loading="lazy" decoding="async" alt="" src="' + escHtml(x.artworkUrl100 || x.artworkUrl60 || '') + '"><span><b></b><em></em></span></button>').join('') + '</div>';
      main.querySelectorAll('.pod-res').forEach((b, j) => { b.querySelector('b').textContent = list[j].collectionName; b.querySelector('em').textContent = list[j].artistName + (list[j].trackCount ? ' · ' + list[j].trackCount + ' eps' : ''); b.addEventListener('click', () => load(list[j].feedUrl)); });
    });
    paintSubs();
    if (preFeed) showFeed(preFeed);
    else main.innerHTML = '<div class="ms-empty pod-intro">Paste an RSS feed (or a podcast name) above. Episodes play audio-only in the active slot — speed, ±skip and chapters included. Pasting a feed URL straight into the address bar opens it here too.</div>';
    setTimeout(() => inp.focus(), 50);
    return bd;
  }
  // New-episode check (subscriptions): every 2 h while running.
  // Session floor: only episodes published while the app is open toast.
  // Older backlog still updates the badge state silently.
  async function podCheck() {
    try {
      if (!window.deck || !window.deck.feedFetch) return;
      const boot = (function() { try { if (typeof deckSessionBootTs === 'number') return deckSessionBootTs; if (window.__deckBootTs) return window.__deckBootTs; } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:851', e); } return 0; })();
      const skew = 5 * 60 * 1000;
      const l = podLoad();
      let news = 0, title = '', image = '';
      for (const f of l.slice(0, 20)) {
        const r = await podFetch(f.url);
        if (r.error) continue;
        const latest = r.feed.eps[0] ? r.feed.eps[0].date : 0;
        if (latest > (f.seen || 0) + 1000) { f.newest = latest; if (latest >= boot - skew) { news++; if (!title) { title = f.title || r.feed.title; image = r.feed.image || ''; } } }
      }
      if (news) {
        podSave(l);
        errorLine.textContent = news + ' subscribed podcast' + (news === 1 ? ' has' : 's have') + ' new episodes (' + title + (news > 1 ? '…' : '') + ') — More ▸ Podcasts.';
        try { if (typeof deckNotify === 'function') deckNotify({ title: 'New podcast episode', body: title, url: '', avatar: image, channelName: title }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:864', e); }
      } else {
        try { podSave(l); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:866', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:868', e); }
  }
  setTimeout(podCheck, 60000);
  setInterval(podCheck, 2 * 3600 * 1000);

  // ——— Speed defaults for feeds / folders / local series (hooks 54's rows) ———
  // Local identity: a series key from the filename (show name before the
  // episode marker) so every episode of a series learns/opens at one speed;
  // movies fall back to their cleaned title. Feed (podcast) identity wins,
  // then series, then the containing folder, then host.
  function deckLocalSeriesKey(url) {
    try {
      const cleanUrl = String(url || '').split(/[?#]/)[0];
      if (!cleanUrl || /\/stream\/[a-f0-9]{16,}(?:\/\d+)?\/?$/i.test(cleanUrl)) return null;
      let name = cleanUrl.split(/[\\/]/).pop() || '';
      try { name = decodeURIComponent(name); } catch (_) {}
      name = name.replace(/^\[[^\]]+\]\s*/, '').replace(/\.(mkv|mp4|m4v|webm|mov|avi|wmv|flv|ts|m2ts|mpg|mpeg|mp3|m4a|aac|flac|ogg|opus|wav|wma|mka)$/i, '');
      if (!name || /^\d+$/.test(name.trim())) return null;
      const ep = name.match(/^(.+?)[._\- ]+(?:s\d{1,3}e\d{1,4}|season[._\- ]?\d+|ep(?:isode)?[._\- ]?\d+|\d{1,2}x\d{1,3})\b/i)
        || name.match(/^(.+?)[._\- ]+-\s*\d{1,4}(?:\s*(?:\[[^\]]*\]|\([^)]*\))|\s*$)/);
      let show = ep ? ep[1] : name;
      show = show.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim()
        .replace(/\b(720p|1080p|2160p|480p|4k|uhd|hdr|dv|10bit|8bit|webrip|web-dl|web|bluray|blu-ray|x264|x265|h264|h265|hevc|aac|ac3|dts|truehd|remux|proper|repack|amzn|nf|hulu|dsnp|iplayer)\b/gi, ' ')
        .replace(/\s+/g, ' ').replace(/[\s\-–—]+$/, '').trim();
      if (!show || /^\d+$/.test(show)) return null;
      return { key: 'series:' + show.toLowerCase(), name: show.slice(0, 60), isSeries: !!ep };
    } catch (_) { return null; }
  }
  function spdChanExtra(i) {
    try {
      const s = slots[i];
      if (!s || !s.parsed) return null;
      const kind = String(s.parsed.kind || '');
      if (kind.indexOf('local') !== 0) return null;
      const m = kind === 'local-direct' ? (dmGetMeta(s.url) || {}) : {};
      if (m.feed) return { key: 'feed:' + m.feed.url, name: m.feed.title };
      const ser = deckLocalSeriesKey(s.url);
      if (ser && ser.isSeries) return ser;
      if (m.folder && m.folder.root) return { key: 'folder:' + m.folder.root.toLowerCase(), name: m.folder.name || baseName(m.folder.root) };
      if (s.parsed.href) { const h = new URL(s.parsed.href).hostname; return { key: 'host:' + h, name: h }; }
      if (ser) return ser;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:882', e); }
    return null;
  }
  try { Object.assign(window.__deck25 || (window.__deck25 = {}), { localSeriesKey: (u) => deckLocalSeriesKey(u) }); } catch (_) {}

  // ——— Menu, palette, shortcuts ———
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('[data-dm]')) {
        const lab = document.createElement('div'); lab.className = 'menu-group-label'; lab.setAttribute('data-dm', '1'); lab.textContent = 'Sources & events';
        menu.appendChild(lab);
        [['msBtn', 'Media sources: folders, network, DLNA…', () => msOpen(), 'Folders and network shares, DLNA servers — watched folders become playlists'],
         ['podBtn', 'Podcasts & audiobooks…', () => podOpen(), 'Paste an RSS feed → episodes → audio-only slot with speed and chapters']
        ].forEach(([id, t, fn, title]) => { const b = document.createElement('button'); b.type = 'button'; b.id = id; b.setAttribute('data-dm', '1'); b.textContent = t; b.title = title; b.addEventListener('click', fn); menu.appendChild(b); });
      }
      [
        { label: 'Media sources: folders, network shares, DLNA…', run: () => msOpen(), hay: 'folder network share dlna watch playlist' },
        { label: 'Podcasts & audiobooks…', run: () => podOpen(), hay: 'rss feed podcast audiobook episodes' }
      ].forEach(x => deckPaletteExtra.push(x));
      [
        { id: 'chapter-next', label: 'Next chapter (podcast / audiobook)', def: '' },
        { id: 'chapter-prev', label: 'Previous chapter (podcast / audiobook)', def: '' },
        { id: 'media-sources', label: 'Media sources (folders / network / DLNA)', def: '' },
        { id: 'podcasts', label: 'Podcasts & audiobooks', def: '' }
      ].forEach(d => { if (!DECK_SC.defs.some(x => x.id === d.id)) DECK_SC.defs.push(d); });
      deckRebuildShortcutIndex();
      try { deckRenderShortcutList(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:908', e); }
      const __runDm = deckRunAction;
      deckRunAction = function(id) {
        // Unified with the on-screen chapter strip (07): native chapters win
        // when present, otherwise the strip hop runs.
        if (id === 'chapter-next') { deckChapterStepAuto(activeSlot, 1); return true; }
        if (id === 'chapter-prev') { deckChapterStepAuto(activeSlot, -1); return true; }
        if (id === 'media-sources') { msOpen(); return true; }
        if (id === 'podcasts') { podOpen(); return true; }
        return __runDm.apply(this, arguments);
      };
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:919', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      dirParse: (u) => { const p = parseUrl(u); return p && p.kind === 'local-direct' ? { kind: p.kind, ext: p.ext, href: p.href, file: p.file, audio: p.audio, headers: p.headers, label: p.label } : (p ? { kind: p.kind } : null); },
      dirFileUrl: (p) => pathToFileUrl(p), dirFilePath: (u) => fileUrlToPath(u),
      podParse: (t, u) => podParse(t, u),
      podChapters: (t) => podChaptersFromText(t),
      msOpen: () => { msOpen(); return true; }, podOpen: (f) => { podOpen(f); return true; },
      msSources: () => msLoad().sources,
      msAddFolder: (p) => { const bd = document.getElementById('msModal') || msOpen(); return msAddFolder(bd, p); },
      msWatchTick: () => msWatchTick(),
      dmMeta: (u) => dmGetMeta(u),
      slotLevel: (i) => deckSlotLevel(i),
      dmCors: () => DM.cors,
      chapters: (i) => { const v = pbMedia(i); return v && v._chapters ? v._chapters.slice() : null; },
      chapterStep: (i, d) => dmChapterStep(i, d)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('55-direct-folders-podcasts:937', e); }
