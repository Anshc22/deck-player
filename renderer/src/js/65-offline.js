  // ═══ Offline library ═══
  // Download direct files + HLS VODs (Twitch via Client-ID token, Kick via
  // page resolve, YouTube via the native HLS resolve, any .m3u8) into the
  // app-data offline folder (main-modules/offline-dl.js does the fetching).
  // Storage manager: sizes, play, keep, delete, reveal, auto-delete watched.
  const OF = { poll: 0 };
  const BS = String.fromCharCode(92);
  function lfOffName(url, label) {
    let base = String(label || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
    if (!base) {
      try {
        const u = new URL(url);
        base = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname).slice(0, 60);
      } catch (e) { base = 'download'; }
    }
    return base.slice(0, 80) || 'download';
  }
  function lfFileUrl(file) {
    let p = String(file || '').split(BS).join('/');
    if (/^[A-Za-z]:\//.test(p)) p = '/' + p;
    return 'file://' + p;
  }
  // Resolve a playable/downloadable URL into { url, name } for dl-start.
  async function lfDlSource(raw) {
    const url = String(raw || '').trim();
    if (!url) return { ok: false, error: 'empty' };
    if (/^file:/i.test(url)) return { ok: false, error: 'already on disk' };
    let p = null;
    try { p = parseUrl(url); } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:29', e); }
    const name = lfOffName(url, (function() { try { const s = slots.find(x => x && x.url === url); return s && s.label; } catch (e) { return ''; } })());
    if (!p) {
      if (/^https?:/i.test(url) && /\.(mp4|m4v|mkv|webm|mov|mp3|m4a|flac|ogg|opus|wav|m3u8|mpd)($|[?#])/i.test(url)) return { ok: true, url, name };
      return { ok: false, error: 'not a downloadable link' };
    }
    const k = p.kind || '';
    if (k === 'twitch-vod' && p.video) {
      if (typeof resolveTwitchHls !== 'function') return { ok: false, error: 'no Twitch resolver' };
      const r = await resolveTwitchHls(p.video);
      if (!r || !r.hls) return { ok: false, error: (twitchHlsErr[p.video] || 'could not resolve this VOD (sub-only or deleted?)') };
      return { ok: true, url: r.hls, name };
    }
    if (k === 'kick-vod') {
      if (!window.deck || !window.deck.resolveKickVod) return { ok: false, error: 'restart Deck to resolve Kick VODs' };
      const r = await window.deck.resolveKickVod(url);
      if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'Kick resolve failed' };
      return { ok: true, url: r.hls, name };
    }
    if ((k === 'youtube' || k === 'youtube-channel') && p.id) {
      if (!window.deck || !window.deck.ytHls) return { ok: false, error: 'restart Deck for YouTube downloads' };
      const r = await window.deck.ytHls({ id: p.id });
      if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'no downloadable stream for this video' };
      if (r.live) return { ok: false, error: 'live streams cannot be downloaded' };
      return { ok: true, url: r.hls, name };
    }
    if (/^https?:/i.test(url) && /\.(mp4|m4v|mkv|webm|mov|mp3|m4a|flac|ogg|opus|wav|m3u8|mpd)($|[?#])/i.test(url)) return { ok: true, url, name };
    if (k === 'twitch' || k === 'kick' || k === 'youtube-channel') return { ok: false, error: 'live streams cannot be downloaded' };
    return { ok: false, error: 'nothing downloadable here' };
  }
  async function lfDlStartUrl(raw, name) {
    const src = await lfDlSource(raw);
    if (!src.ok) { errorLine.textContent = 'Download: ' + src.error + '.'; return src; }
    const r = await window.deck.dlStart({ sourceUrl: src.url, name: name || src.name });
    if (!r || !r.ok) { errorLine.textContent = 'Download failed: ' + ((r && r.error) || 'unknown'); return r || { ok: false }; }
    errorLine.textContent = 'Downloading “' + (name || src.name).slice(0, 50) + '” — Offline library tracks progress.';
    try { lfOffOpen(true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:65', e); }
    return r;
  }
  function lfFmtBytes(n) {
    n = +n || 0;
    if (n >= 1073741824) return (n / 1073741824).toFixed(1) + ' GB';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }
  async function lfOffOpen(silent) {
    let bd = document.getElementById('lfOffModal');
    if (!bd) {
      bd = msModal('lfOffModal', '<h2>Offline library</h2><p class="hint">Finished VODs and audio on this machine. Play works without a connection. <b>Auto-delete watched</b> removes a file when you finish it (unless Kept).</p>' +
        '<div class="row" style="gap:6px"><input type="text" id="lfOffUrl" aria-label="Video URL to download" placeholder="Paste a VOD / video / .m3u8 link…" autocomplete="off" style="flex:1"><button type="button" class="primary" id="lfOffDl">Download</button><button type="button" id="lfOffSlot">Download active slot</button></div>' +
        '<div class="row"><label class="mp-t"><input type="checkbox" id="lfOffAuto"> Auto-delete watched</label><span class="hint" id="lfOffInfo" style="margin:0 0 0 auto"></span></div>' +
        '<div class="ev-list" id="lfOffJobs"></div><div class="ev-list" id="lfOffList"></div>' +
        '<div class="actions"><button type="button" id="lfOffReveal">Open folder</button><button type="button" id="lfOffClose">Close</button></div>', 'ms-modal');
      bd.querySelector('#lfOffClose').addEventListener('click', () => bd.remove());
      bd.querySelector('#lfOffReveal').addEventListener('click', () => window.deck.dlReveal(null));
      bd.querySelector('#lfOffAuto').addEventListener('change', (e) => { try { localStorage.setItem('deck_offline_autodel', e.target.checked ? '1' : '0'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('65-offline:85', err); } });
      const goUrl = () => { const v = bd.querySelector('#lfOffUrl').value.trim(); if (v) { bd.querySelector('#lfOffUrl').value = ''; lfDlStartUrl(v); } };
      bd.querySelector('#lfOffDl').addEventListener('click', goUrl);
      bd.querySelector('#lfOffUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goUrl(); } });
      bd.querySelector('#lfOffSlot').addEventListener('click', () => { const s = slots[activeSlot]; if (s && s.url) lfDlStartUrl(s.url, s.label); else errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty.'; });
      bd.querySelector('#lfOffList').addEventListener('click', async (e) => {
        const row = e.target.closest('[data-id]');
        if (!row) return;
        const id = row.dataset.id;
        if (e.target.closest('[data-play]')) { const f = row.dataset.file; if (f) { input.value = lfFileUrl(f); loadUrl(lfFileUrl(f), activeSlot); } }
        else if (e.target.closest('[data-del]')) { if (await deckConfirm('Delete this download?', 'The file is removed from this computer.', 'Delete')) { await window.deck.dlDelete(id); lfOffPaint(); } }
        else if (e.target.closest('[data-reveal]')) window.deck.dlReveal(id);
      });
      bd.querySelector('#lfOffList').addEventListener('change', async (e) => {
        const row = e.target.closest('[data-id]');
        if (row && e.target.dataset.keep != null) { await window.deck.dlKeep(id0(row), e.target.checked); lfOffPaint(); }
        function id0(r) { return r.dataset.id; }
      });
      try {
        deckListKeys(bd.querySelector('#lfOffList'), {
          itemSel: '[data-id]',
          onPick: (row) => { const b = row.querySelector('[data-play]'); if (b) b.click(); },
          onDelete: (row) => { const b = row.querySelector('[data-del]'); if (b) b.click(); }
        });
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:109', e); }
      bd.querySelector('#lfOffJobs').addEventListener('click', async (e) => {
        const row = e.target.closest('[data-id]');
        if (row && e.target.closest('[data-cancel]')) { await window.deck.dlCancel(row.dataset.id); lfOffPaint(); }
      });
    } else if (!silent) bd.classList.add('open');
    try { bd.querySelector('#lfOffAuto').checked = localStorage.getItem('deck_offline_autodel') === '1'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:115', e); }
    lfOffPaint();
    clearInterval(OF.poll);
    OF.poll = setInterval(() => { try { if (document.getElementById('lfOffModal')) lfOffPaint(); else clearInterval(OF.poll); } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:118', e); } }, 1500);
    return bd;
  }
  async function lfOffPaint() {
    const bd = document.getElementById('lfOffModal');
    if (!bd) return;
    try {
      const [info, list, prog] = await Promise.all([window.deck.dlInfo(), window.deck.dlList(), window.deck.dlProgress()]);
      const inf = bd.querySelector('#lfOffInfo');
      if (inf && info.ok) inf.textContent = list.entries.length + ' files · ' + lfFmtBytes(info.bytes);
      const paintOff = () => {
        const jb = bd.querySelector('#lfOffJobs');
        const jobs = (prog.ok && prog.jobs ? prog.jobs : []).filter(j => j.state === 'queued' || j.state === 'resolving' || j.state === 'downloading');
        jb.innerHTML = jobs.length ? jobs.map(j => '<div class="lp-series-row" data-id="' + escHtml(j.id) + '"><span class="lp-m"></span><span class="lp-s"></span><button type="button" data-cancel="1">Cancel</button></div>').join('') : '';
        jobs.forEach((j, x) => {
          const row = jb.children[x];
          row.querySelector('.lp-m').textContent = '↓ ' + j.name;
          row.querySelector('.lp-s').textContent = (j.total ? Math.round(j.done / j.total * 100) + '% · ' : '') + lfFmtBytes(j.bytes) + (j.state === 'resolving' ? ' · resolving…' : '');
        });
        const lb = bd.querySelector('#lfOffList');
        const entries = (list.ok && list.entries) || [];
        lb.innerHTML = entries.length ? entries.map(e => '<div class="lp-series-row" data-id="' + escHtml(e.id) + '" data-file="' + escHtml(String(e.file || '')) + '"><span class="lp-m"></span><span class="lp-s"></span><label class="mp-t" title="Keep even when watched"><input type="checkbox" data-keep="1"' + (e.keep ? ' checked' : '') + '> keep</label><button type="button" data-play="1">Play</button><button type="button" data-reveal="1">Files</button><button type="button" data-del="1">×</button></div>').join('') : '<div class="ms-empty">Nothing downloaded yet. Paste a link above, or download the active slot.</div>';
        entries.forEach((e2, x) => {
          const row = lb.children[x];
          if (!row || !row.classList.contains('lp-series-row')) return;
          row.querySelector('.lp-m').textContent = (e2.missing ? '(missing) ' : '') + (e2.name || e2.file);
          row.querySelector('.lp-s').textContent = lfFmtBytes(e2.bytes) + (e2.ts ? ' · ' + deckAgo(e2.ts) : '');
        });
      };
      if (typeof deckKeepScroll === 'function') deckKeepScroll(bd, paintOff);
      else paintOff();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:145', e); }
  }
  // Auto-delete watched: finishing a video removes its download (unless Kept).
  try {
    const __markDoneOff = deckWatchMarkDone;
    deckWatchMarkDone = function(url, label) {
      const r = __markDoneOff.apply(this, arguments);
      try {
        if (localStorage.getItem('deck_offline_autodel') !== '1' || !url || !window.deck || !window.deck.dlList) return r;
        const c = deckCanonUrl(url);
        window.deck.dlList().then(async (list) => {
          if (!list || !list.ok) return;
          for (const e of list.entries) {
            try {
              if (e.keep) continue;
              if (deckCanonUrl(e.sourceUrl) !== c) continue;
              await window.deck.dlDelete(e.id);
              errorLine.textContent = 'Offline copy deleted (watched): ' + String(e.name || '').slice(0, 50) + '. Kept nothing? Tick “keep” to exempt a file.';
              try { lfOffPaint(); } catch (err) { if (typeof deckWarn === 'function') deckWarn('65-offline:163', err); }
            } catch (err) { if (typeof deckWarn === 'function') deckWarn('65-offline:164', err); }
          }
        }).catch(() => {});
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:167', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:170', e); }

  // ——— Settings wiring ———
  function lfOffSyncSettings() {
    try {
      const cb = document.getElementById('setOfflineAuto');
      if (cb) cb.checked = localStorage.getItem('deck_offline_autodel') === '1';
      const btn = document.getElementById('offlineOpenBtn');
      if (btn && !btn.dataset.lf) { btn.dataset.lf = '1'; btn.addEventListener('click', () => { try { document.getElementById('settingsModal').classList.remove('open'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:178', e); } lfOffOpen(); }); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:179', e); }
  }
  function lfOffSaveSettings() {
    try { const cb = document.getElementById('setOfflineAuto'); if (cb) localStorage.setItem('deck_offline_autodel', cb.checked ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:182', e); }
  }
  try {
    const sbtn = document.getElementById('settingsBtn');
    if (sbtn) sbtn.addEventListener('click', () => setTimeout(lfOffSyncSettings, 90));
    const ssave = document.getElementById('settingsSave');
    if (ssave) deckSettingsOnCommit(ssave, lfOffSaveSettings);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:189', e); }

  // ——— Menu, palette ———
  (function() {
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !menu.querySelector('#lfOffBtn')) {
        [['lfOffBtn', 'Offline library: downloads…', () => lfOffOpen()], ['lfDlBtn', 'Download active slot for offline…', () => { const s = slots[activeSlot]; if (s && s.url) lfDlStartUrl(s.url, s.label); else errorLine.textContent = 'Slot ' + (activeSlot + 1) + ' is empty.'; }]].forEach(([id, t, fn]) => {
          const b = document.createElement('button'); b.type = 'button'; b.id = id; b.setAttribute('data-dm', '1'); b.textContent = t; b.addEventListener('click', fn); menu.appendChild(b);
        });
      }
      [
        { label: 'Offline library: downloads, storage…', run: () => lfOffOpen(), hay: 'offline download vod save storage' },
        { label: 'Download active slot for offline viewing…', run: () => { const s = slots[activeSlot]; if (s && s.url) lfDlStartUrl(s.url, s.label); }, hay: 'download offline save vod' }
      ].forEach(x => deckPaletteExtra.push(x));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:204', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      dlSource: (u) => lfDlSource(u),
      dlStartUrl: (u, n) => lfDlStartUrl(u, n),
      dlList: () => window.deck.dlList(),
      dlInfo: () => window.deck.dlInfo(),
      dlDelete: (id) => window.deck.dlDelete(id),
      dlProgress: () => window.deck.dlProgress(),
      offOpen: () => { lfOffOpen(); return true; },
      markDone: (u, l) => { deckWatchMarkDone(u, l); return true; },
      offAutoDel: (v) => { if (v !== undefined) { try { localStorage.setItem('deck_offline_autodel', v ? '1' : '0'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:216', e); } } return localStorage.getItem('deck_offline_autodel') === '1'; },
      offFileUrl: (f) => lfFileUrl(f)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('65-offline:219', e); }
