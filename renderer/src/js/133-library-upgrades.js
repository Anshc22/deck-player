  // Library upgrades: YT playlist import, home feed, transcript search,
  // timestamped share, storage manager, safe mode + reset, health score.
  // --- YouTube playlist URL import (key-free page parse, API when present) ---
  function deckYtListId(url) {
    try {
      const u = new URL(String(url || '').trim());
      const l = u.searchParams.get('list');
      if (l && /^[A-Za-z0-9_-]{8,}$/.test(l)) return l;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:9', e); }
    return null;
  }
  async function deckImportYtPlaylist(raw, name) {
    const prog = (o) => { try { if (typeof deckPlaylistProgress === 'function') deckPlaylistProgress(o); } catch (_) {} };
    try {
      const listId = deckYtListId(raw);
      if (!listId) {
        const msg = 'That is not a YouTube playlist link (needs ?list=…).';
        errorLine.textContent = msg;
        prog({ title: 'Invalid playlist link', sub: msg, state: 'err', autoHideMs: 4500 });
        return false;
      }
      errorLine.textContent = 'Reading playlist…';
      prog({ title: 'Fetching YouTube playlist…', sub: listId, indeterminate: true });
      let items = [];
      let plTitle = '';
      let lastErr = '';
      try {
        if (window.deck && window.deck.ytPlaylist) {
          const pr = await window.deck.ytPlaylist(listId);
          if (pr && pr.ok && pr.items && pr.items.length) {
            items = pr.items.map(v => ({ url: v.url, label: v.title || v.id }));
            if (pr.title) plTitle = pr.title;
          } else if (pr && !pr.ok) {
            lastErr = pr.error || 'unreadable';
            errorLine.textContent = 'Playlist: ' + lastErr;
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:29', e); }
      try {
        if (!items.length && appSettings.youtubeApiKey && window.deck && window.deck.fetchJson) {
          let page = '';
          for (let k = 0; k < 4 && items.length < 150; k++) {
            const r = await window.deck.fetchJson('https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=' + encodeURIComponent(listId) + '&maxResults=50' + (page ? '&pageToken=' + encodeURIComponent(page) : '') + '&key=' + encodeURIComponent(appSettings.youtubeApiKey));
            const d = r && r.data;
            ((d && d.items) || []).forEach(it => {
              const vid = it && it.contentDetails && it.contentDetails.videoId;
              if (vid) items.push({ url: 'https://www.youtube.com/watch?v=' + vid, label: (it.snippet && it.snippet.title) || vid });
            });
            page = d && d.nextPageToken;
            if (!page) break;
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:44', e); }
      if (!items.length) {
        const r = window.deck && window.deck.fetchText ? await window.deck.fetchText('https://www.youtube.com/playlist?list=' + encodeURIComponent(listId)) : null;
        const html = (r && (r.text || r.data)) || '';
        const seen = {};
        const re = /watch\?v=([A-Za-z0-9_-]{11})/g;
        let m;
        while ((m = re.exec(String(html))) && items.length < 150) {
          if (!seen[m[1]]) { seen[m[1]] = 1; items.push({ url: 'https://www.youtube.com/watch?v=' + m[1], label: 'YouTube video' }); }
        }
      }
      if (!items.length) {
        const msg = lastErr || 'Playlist unreadable (private, invalid ID, or blocked).';
        errorLine.textContent = msg;
        prog({ title: 'Playlist import failed', sub: msg, state: 'err', autoHideMs: 5500 });
        return false;
      }
      const nm = String(name || plTitle || ('Playlist ' + listId.slice(0, 8))).slice(0, 60);
      const total = items.length;
      const chunk = total > 24 ? 10 : 6;
      const nextTick = () => new Promise(r => setTimeout(r, 16));
      prog({ title: 'Importing playlist…', sub: nm, done: 0, total });
      try {
        if (typeof deckPlAddItems === 'function') {
          for (let i = 0; i < total; i += chunk) {
            deckPlAddItems(nm, items.slice(i, i + chunk));
            prog({ title: 'Importing playlist…', sub: nm, done: Math.min(i + chunk, total), total });
            if (i + chunk < total) await nextTick();
          }
        } else if (typeof deckPlaylists !== 'undefined') {
          deckPlaylists[nm] = items;
          try { deckPlSave(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:59', e); }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:60', e); }
      errorLine.textContent = 'Imported ' + total + ' videos → playlist “' + nm + '”.';
      prog({
        title: 'Imported ' + total + ' videos → playlist',
        sub: nm,
        done: total,
        total,
        state: 'ok',
        actionLabel: 'Open playlist',
        onAction: () => { try { if (typeof deckPlOpen === 'function') deckPlOpen(nm); } catch (_) {} },
        autoHideMs: 5500
      });
      try { if (typeof deckPlOpen === 'function') deckPlOpen(nm); } catch (_) {}
      return true;
    } catch (e) {
      prog({ title: 'Playlist import failed', sub: String((e && e.message) || e), state: 'err', autoHideMs: 5000 });
      return false;
    }
  }
  async function deckImportYtPlaylistPrompt(mock) {
    try {
      const raw = (mock && mock.url) ? mock.url : await askText('Import YouTube playlist', '', 'Paste a youtube.com/playlist?list=… or watch?v=…&list=… link');
      if (!raw || !String(raw).trim()) return false;
      return deckImportYtPlaylist(String(raw).trim());
    } catch (e) { return false; }
  }
  // --- Personalized home feed ("because you watched") ---
  // Rich rows: video thumbnail, title, channel (avatar + name), platform,
  // why it is here, last-watched — thumbnails and channels enrich in place
  // from Deck's caches (one watch-page read per unknown YouTube video).
  function deckHomeFeedOpen() {
    try {
      let items = [];
      try { if (typeof deckRecs === 'function') items = deckRecs(24) || []; } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:79', e); }
      const bd = msModal('homeModal', '<h2>Home · Because you watched</h2><p class="hint">Fresh picks from channels you actually watch.</p><div class="ev-list hm-list" id="homeList"></div><div class="actions"><button type="button" class="primary" id="homeClose">Done</button></div>', 'ms-modal');
      const box = bd.querySelector('#homeList');
      if (!items.length) {
        box.innerHTML = '<div class="ms-empty">Watch something first — the feed learns from history + favorites.</div>';
      } else {
        box.innerHTML = items.map((it, k) => '<div class="hm-row" data-k="' + k + '" role="button" tabindex="0" title="Play in the active slot"><span class="hm-thumb"></span><span class="hm-main"><b class="hm-title"></b><span class="hm-sub"></span></span><button type="button" class="hm-play" title="Play">▶</button></div>').join('');
        const paint = (k) => {
          try {
            const it = items[k];
            if (!it) return;
            const row = box.querySelector('[data-k="' + k + '"]');
            if (!row) return;
            let v = {};
            try { v = (typeof deckVinfoGet === 'function') ? deckVinfoGet(it.url) : {}; } catch (e) { v = {}; }
            row.querySelector('.hm-title').textContent = String(v.title || it.title || it.label || it.url || '').slice(0, 90);
            let chan = String(v.channel || it.channel || '').trim();
            let vid = null;
            try {
              const p = parseUrl(it.url);
              if (p && p.kind === 'youtube' && p.id) vid = p.id;
              if (!chan) {
                if (p && (p.kind === 'twitch' || p.kind === 'kick') && p.channel) chan = p.channel;
                else if (p && p.kind === 'youtube-channel') chan = String(p.handle || p.channelId || '');
              }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:104', e); }
            const th = row.querySelector('.hm-thumb');
            const thumbUrl = (vid ? 'https://i.ytimg.com/vi/' + vid + '/hqdefault.jpg' : '') || v.thumb || '';
            if (thumbUrl) th.innerHTML = '<img src="' + escHtml(thumbUrl) + '" alt="" loading="lazy">';
            else th.innerHTML = (typeof deckIcon === 'function' ? deckIcon('play') : '▶');
            const plat = (typeof deckPlatOf === 'function') ? deckPlatOf(it.url) : '';
            const sub = row.querySelector('.hm-sub');
            sub.innerHTML = '';
            const av = document.createElement('span');
            av.className = 'hm-av';
            try { av.innerHTML = (typeof deckAvatarTag === 'function') ? deckAvatarTag(it.url, 16) : ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:114', e); }
            sub.appendChild(av);
            const cn = document.createElement('b');
            cn.className = 'hm-channame';
            cn.textContent = chan || (plat ? plat.charAt(0).toUpperCase() + plat.slice(1) : (it.fav ? 'Favorite' : 'Video'));
            sub.appendChild(cn);
            try {
              const ps = document.createElement('span');
              ps.className = 'hm-plat';
              ps.innerHTML = deckAvHasPlat(av.innerHTML) ? '' : (typeof deckSiteIcon === 'function') ? deckSiteIcon(it.url, null, 'dk-plat') : ((typeof deckPlatSvg === 'function' && plat) ? deckPlatSvg(plat) : '');
              if (ps.innerHTML) sub.appendChild(ps);
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:125', e); }
            const bits = [];
            let chanCount = 0;
            try {
              if (chan && typeof deckHistItems === 'function' && typeof deckRecKey === 'function') {
                const k = deckRecKey({ url: it.url, channel: chan, plat: (v && v.channelId) ? 'youtube' : (plat || '') });
                const seenU = {};
                deckHistItems().forEach((h) => {
                  try {
                    if (!h || !h.url || seenU[h.url]) return;
                    seenU[h.url] = 1;
                    if (deckRecKey(h) === k) chanCount++;
                  } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:137', e); }
                });
              }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:140', e); }
            if (chanCount > 1) bits.push(chanCount + ' videos from ' + chan);
            else if (it.why > 0) bits.push('because you watch ×' + it.why);
            else if (it.fav) bits.push('saved favorite');
            try { if (it.last && typeof deckAgo === 'function') bits.push('last watched ' + deckAgo(it.last)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:144', e); }
            try {
              if (v.durSec && typeof fmtTime === 'function') bits.push(fmtTime(v.durSec));
              else if (v.pubText) bits.push(v.pubText);
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:148', e); }
            if (bits.length) {
              const mt = document.createElement('span');
              mt.className = 'hm-meta';
              mt.textContent = bits.join(' · ');
              sub.appendChild(mt);
            }
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:155', e); }
        };
        const repaint = (k) => { try { const r = box.querySelector('[data-k="' + k + '"]'); if (r && r.isConnected) paint(k); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:157', e); } };
        items.forEach((it, k) => {
          paint(k);
          try {
            const f = (typeof deckVinfoFetch === 'function') ? deckVinfoFetch(it.url) : null;
            if (f && typeof f.then === 'function') f.then(() => repaint(k)).catch(() => {});
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:163', e); }
          try {
            if (typeof deckAvatarResolve === 'function') deckAvatarResolve(it.url).then((img) => {
              try {
                const r = box.querySelector('[data-k="' + k + '"]');
                if (!r || !r.isConnected || !img) return;
                const ph = r.querySelector('.deck-av-ph');
                if (ph) ph.outerHTML = '<img class="deck-av" style="width:16px;height:16px" src="' + escHtml(img) + '" alt="" loading="lazy">';
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:171', e); }
            }).catch(() => {});
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:173', e); }
        });
        box.querySelectorAll('.hm-row').forEach((row) => {
          const k = +row.dataset.k;
          const go = () => { try { const it = items[k]; if (it && it.url) { input.value = it.url; loadUrl(it.url, activeSlot); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:177', e); } };
          row.addEventListener('click', go);
          const pb = row.querySelector('.hm-play');
          if (pb) pb.addEventListener('click', (e) => { try { e.stopPropagation(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:180', err); } go(); });
          row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
        });
      }
      bd.querySelector('#homeClose').addEventListener('click', () => bd.remove());
      return bd;
    } catch (e) { return null; }
  }
  // --- Full-text search across saved transcripts ---
  async function deckTranscriptSearchAll(q) {
    const out = [];
    try {
      q = String(q || '').trim().toLowerCase();
      if (q.length < 2) return out;
      const pools = [];
      try { pools.push(JSON.parse(localStorage.getItem('deck_transcript_v1') || '{}') || {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:195', e); }
      try { pools.push(JSON.parse(localStorage.getItem('deck_transcripts_custom_v1') || '{}') || {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:196', e); }
      pools.forEach((pool) => {
        Object.keys(pool || {}).forEach((vid) => {
          try {
            const e = pool[vid];
            const segs = (e && (e.segments || e.segs)) || [];
            segs.forEach((s) => {
              const tx = String((s && s.text) || '');
              if (tx.toLowerCase().indexOf(q) >= 0) out.push({ vid, t: (s && s.t) || 0, text: tx.slice(0, 140) });
            });
          } catch (err) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:206', err); }
        });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:209', e); }
    return out.slice(0, 200);
  }
  async function deckTranscriptSearchOpen(prefill) {
    try {
      const q0 = prefill || await askText('Search all transcripts', '', 'Full text across every saved transcript');
      if (q0 == null || !String(q0).trim()) return false;
      const hits = await deckTranscriptSearchAll(q0);
      const bd = msModal('trAllModal', '<h2>Transcript hits · ' + escHtml(String(q0).slice(0, 40)) + '</h2><div class="ev-list">' +
        (hits.length ? hits.slice(0, 80).map((h, k) => '<div class="tg-row" data-k="' + k + '"><b>' + escHtml(h.vid) + ' · ' + escHtml(fmtTime(h.t)) + '</b><em>' + escHtml(h.text.slice(0, 60)) + '</em><span class="tg-sp"></span><button type="button">▶</button></div>').join('') : '<div class="ms-empty">No saved transcript contains that yet — open Transcript on a video first.</div>') +
        '</div><div class="actions"><button type="button" class="primary" id="trAllClose">Done</button></div>', 'ms-modal');
      hits.slice(0, 80).forEach((h, k) => {
        try {
          const row = bd.querySelector('[data-k="' + k + '"]');
          if (row) row.querySelector('button').addEventListener('click', () => { try { input.value = 'https://www.youtube.com/watch?v=' + h.vid + '&t=' + Math.max(0, Math.floor(h.t)) + 's'; loadUrl(input.value, activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:223', e); } });
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:224', e); }
      });
      bd.querySelector('#trAllClose').addEventListener('click', () => bd.remove());
      return true;
    } catch (e) { return false; }
  }
  // --- Timestamped share links ("share at 1:23") ---
  function deckShareNow(i) {
    try {
      if (typeof i !== 'number') i = activeSlot;
      const s = slots[i];
      if (!s || !s.url) { errorLine.textContent = 'Nothing loaded in slot ' + (i + 1) + ' to share.'; return false; }
      let url = s.url;
      try {
        const p = pbPos(i);
        if (p && isFinite(p.t) && p.t > 3) {
          if (typeof deckMomentUrl === 'function') url = deckMomentUrl(s.url, Math.floor(p.t));
          else if (/youtu\.be|youtube\.com/.test(s.url)) url = s.url.split('&t=')[0] + (s.url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Math.floor(p.t) + 's';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:243', e); }
      try {
        if (typeof deckCopyUrl === 'function') deckCopyUrl(url, s.label || url);
        else if (navigator.clipboard) navigator.clipboard.writeText(url);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:247', e); }
      errorLine.textContent = 'Share link copied (with timestamp).';
      return true;
    } catch (e) { return false; }
  }
  // --- Storage manager: disk by category + caps + auto-prune ---
  function deckStoreCaps() {
    try { return JSON.parse(localStorage.getItem('deck_store_caps_v1') || '{}') || {}; } catch (e) { return {}; }
  }
  async function deckStorageOpen() {
    try {
      const bd = msModal('storeModal', '<h2>Storage &amp; Caches</h2><p class="hint">Disk usage by category. Clear safely wipes regenerable caches; Deck never deletes your recordings, transcripts, or downloads without asking.</p><div class="ev-list" id="storeList"><div class="ms-empty">Measuring…</div></div><div class="actions"><button type="button" id="storePrune" data-keep-action-label="">Prune old chat logs</button><button type="button" class="primary" id="storeClose" data-keep-action-label="">Done</button></div>', 'ms-modal');
      const box = bd.querySelector('#storeList');
      const fmt = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round((n || 0) / 1024) + ' KB';
      const names = {
        recordings: 'Recordings',
        downloads: 'Downloads',
        offline: 'Offline library',
        transcripts: 'Transcripts',
        backups: 'Backups',
        chatlogs: 'Chat logs',
        thumbs: 'Thumbnails & cache',
        playable: 'Transcode cache',
        dvr: 'Live DVR buffer',
        subcache: 'Subtitle cache'
      };
      const safeClear = new Set(['thumbs', 'playable', 'dvr', 'subcache']);
      const paint = async () => {
        let usage = null;
        try { if (window.deck && window.deck.diskUsage) { const r = await window.deck.diskUsage(); if (r && r.ok) usage = r.usage; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:261', e); }
        const caps = deckStoreCaps();
        const cats = usage && usage.cats ? usage.cats : {};
        box.innerHTML = Object.keys(names).map((k) => {
          const u = cats[k] || { bytes: 0, files: 0 };
          const cap = caps[k] || '';
          const over = cap && u.bytes > (+cap) * 1048576;
          const clrBtn = safeClear.has(k)
            ? '<button type="button" class="pin-btn" data-store-clear="' + k + '" data-keep-action-label=""' + (!(u.files > 0) ? ' disabled' : '') + '>Clear</button>'
            : '';
          return '<div class="tg-row' + (over ? ' store-over' : '') + '" data-k="' + k + '"><b>' + escHtml(names[k]) + '</b><em>' + fmt(u.bytes) + ' · ' + (u.files || 0) + ((u.files || 0) === 1 ? ' file' : ' files') + (over ? ' · over the ' + escHtml(String(cap)) + ' MB cap' : '') + '</em><span class="tg-sp"></span>' + clrBtn + '<input type="number" min="0" aria-label="' + escHtml(names[k]) + ' cap in MB" placeholder="No cap" title="Size cap in MB — empty means no cap" value="' + escHtml(String(cap)) + '" style="width:84px"><span class="hint" style="margin:0 0 0 6px">MB</span></div>';
        }).join('') || '<div class="ms-empty">No data.</div>';
        box.querySelectorAll('input').forEach((inp) => {
          inp.addEventListener('change', () => {
            try {
              const k = inp.closest('[data-k]').dataset.k;
              const m = deckStoreCaps();
              const v = parseInt(inp.value, 10);
              if (isFinite(v) && v > 0) m[k] = v; else delete m[k];
              localStorage.setItem('deck_store_caps_v1', JSON.stringify(m));
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:280', e); }
          });
        });
        box.querySelectorAll('[data-store-clear]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const cat = btn.getAttribute('data-store-clear');
            if (!cat || !window.deck || !window.deck.diskPrune) return;
            btn.disabled = true;
            try {
              const r = await window.deck.diskPrune({ cat, maxBytes: 0 });
              if (r && r.ok) {
                if (typeof deckToast === 'function') deckToast('Cleared ' + (r.removed || 0) + ' cached file(s) from ' + (names[cat] || cat) + '.', 'ok');
                await paint();
              }
            } catch (_) { btn.disabled = false; }
          });
        });
      };
      await paint();
      bd.querySelector('#storePrune').addEventListener('click', async () => {
        try {
          errorLine.textContent = 'Pruning…';
          let ok = false;
          if (window.deck && window.deck.chatLogPrune) { try { await window.deck.chatLogPrune(30); ok = true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:287', e); } }
          errorLine.textContent = ok ? 'Chat logs older than 30 days cleared.' : 'Pruning needs the app bridge.';
          await paint();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:290', e); }
      });
      bd.querySelector('#storeClose').addEventListener('click', () => bd.remove());
      return bd;
    } catch (e) { return null; }
  }
  // --- Safe mode + one-click config reset ---
  async function deckSafeRestart() {
    try {
      const u = new URL(location.href);
      u.searchParams.set('safe', '1');
      location.href = u.toString();
      return true;
    } catch (e) { return false; }
  }
  async function deckConfigReset() {
    try {
      const ok = await deckConfirm('Reset all settings?', 'Clears every deck_* key + app settings, keeps favorites/queue/history/backups. Reloads after.', 'Reset');
      if (!ok) return false;
      const keepFav = localStorage.getItem('deck_favorites_v1'), keepQ = localStorage.getItem('deck_yt_queue_v1');
      const keep = {};
      ['deck_favorites_v1', 'deck_yt_queue_v1', 'deck_resume_v1', 'deck_url_history'].forEach((k) => { try { const v = localStorage.getItem(k); if (v != null) keep[k] = v; } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:311', e); } });
      Object.keys(localStorage).filter((k) => /^deck_|^set|^pb|^sp/.test(k)).forEach((k) => { try { localStorage.removeItem(k); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:312', e); } });
      Object.keys(keep).forEach((k) => { try { localStorage.setItem(k, keep[k]); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:313', e); } });
      if (keepFav == null && keepQ == null) { try { localStorage.setItem('deck_favorites_v1', '[]'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:314', e); } }
      location.reload();
      return true;
    } catch (e) { return false; }
  }
  // --- Playback health score 0–100 per slot ---
  function deckHealthScore(i) {
    let score = 100;
    const notes = [];
    try {
      const s = slots[i];
      if (!s) return { score: 0, notes: ['empty slot'] };
      let st = null;
      try { st = wdSt(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:327', e); }
      if (st) {
        if (st.state === 'blocked' || st.state === 'error') { score -= 50; notes.push(st.reason || 'blocked'); }
        else if (st.state === 'stalled' || st.state === 'loading') { score -= 20; notes.push(st.state); }
        if ((st.attempts || 0) > 0) { score -= Math.min(15, st.attempts * 5); notes.push(st.attempts + ' retries'); }
      }
      try { if (s.bwPaused) { score -= 25; notes.push('bandwidth-paused'); } else if (s._qCap) { score -= 10; notes.push('quality-capped'); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:333', e); }
      try {
        const el = screens[i] && screens[i].querySelector('video, audio');
        if (el && el.error && el.error.code) { score -= 30; notes.push('decoder error'); }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:337', e); }
      try { if (!navigator.onLine) { score -= 40; notes.push('offline'); } } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:338', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:339', e); }
    score = Math.max(0, Math.min(100, Math.round(score)));
    return { score, notes };
  }
  try {
    if (typeof deckPaletteExtra !== 'undefined' && deckPaletteExtra) {
      deckPaletteExtra.push(
        { label: 'Import a YouTube playlist URL…', run: () => deckImportYtPlaylistPrompt(), hay: 'import youtube playlist list url' },
        { label: 'Home feed: because you watched…', run: () => deckHomeFeedOpen(), hay: 'home feed recommended because watched' },
        { label: 'Search every saved transcript…', run: () => deckTranscriptSearchOpen(), hay: 'transcript search full text captions' },
        { label: 'Share slot with timestamp (copy link)…', run: () => deckShareNow(), hay: 'share timestamp copy link at time' },
        { label: 'Storage manager: disk + caps…', run: () => deckStorageOpen(), hay: 'storage disk recordings downloads cache prune' },
        { label: 'Restart in safe mode (clean, no slots)', run: () => deckSafeRestart(), hay: 'safe mode clean boot no slots' },
        { label: 'Reset all settings (keep library)…', run: () => deckConfigReset(), hay: 'reset config settings factory defaults' },
        { label: 'AI chapters for every loaded slot…', run: () => { try { return window.__deck25.aiChaptersAll(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:353', e); } }, hay: 'ai chapters all slots' }
      );
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:356', e); }
  try {
    const menu = document.getElementById('moreMenu');
    if (menu && !menu.querySelector('#homeFeedBtn')) {
      const mk = (id, t, fn) => { const b = document.createElement('button'); b.type = 'button'; b.id = id; b.setAttribute('data-dm', '1'); b.textContent = t; b.addEventListener('click', fn); menu.appendChild(b); };
      mk('homeFeedBtn', 'Home feed: because you watched…', () => deckHomeFeedOpen());
      mk('ytPlImportBtn', 'Import YouTube playlist…', () => deckImportYtPlaylistPrompt());
      mk('trSearchBtn', 'Search all transcripts…', () => deckTranscriptSearchOpen());
      mk('shareTsBtn', 'Share slot with timestamp', () => deckShareNow());
      mk('storeBtn', 'Storage manager…', () => deckStorageOpen());
      mk('safeBtn', 'Restart in safe mode', () => deckSafeRestart());
      mk('cfgResetBtn', 'Reset all settings…', () => deckConfigReset());
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:369', e); }
  try {
    Object.assign(window.__deck25, {
      importYtPlaylist: (u, n) => deckImportYtPlaylist(u, n),
      homeFeed: () => { deckHomeFeedOpen(); return true; },
      trSearchAll: (q) => deckTranscriptSearchAll(q),
      trSearchOpen: (q) => deckTranscriptSearchOpen(q),
      shareNow: (i) => deckShareNow(typeof i === 'number' ? i : activeSlot),
      storageOpen: () => { deckStorageOpen(); return true; },
      safeRestart: () => deckSafeRestart(),
      configReset: () => deckConfigReset(),
      healthScore: (i) => deckHealthScore(typeof i === 'number' ? i : activeSlot),
      properCase: (s) => { try { return deckProperCase(s); } catch (e) { return s; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('133-library-upgrades:383', e); }
