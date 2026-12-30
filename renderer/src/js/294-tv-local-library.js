  // ═══ #23 TV & Local Series Library + Poster Art + Auto-Next + LAN Stream & Transfer ═══
  // Groups local files into Shows -> Seasons -> Episodes (plus Movies / Other),
  // fetches & caches free poster + episode metadata from TVMaze (zero API key),
  // tracks per-device file presence, and lets you stream or transfer missing
  // episodes/movies directly from your other PCs over Wi-Fi / LAN / Tailscale
  // right inside the TV & Local Library modal.
  (function initTvLocalLibrary() {
    const TV_CACHE_KEY = 'tv_maze_meta_v1';
    const TV_MOVIE_CACHE_KEY = 'tv_movie_meta_v1';
    const TV_DEV_MAP_KEY = 'deck_local_device_map_v1';
    const TV_LAN_PEERS_KEY = 'deck_lan_peers_v1';
    const TV_DEV_ALIAS_KEY = 'deck_device_aliases_v1';
    const TV_CACHE_TTL = 14 * 86400000;
    const TV_MISS_TTL = 24 * 3600000;
    const TV_NEXT_LEAD_SEC = 15;
    const TV_COUNTDOWN_SEC = 10;

    let currentDeviceName = '';
    const deviceInfoPromise = (async () => {
      try {
        if (window.deck && typeof window.deck.deviceInfo === 'function') {
          const info = await window.deck.deviceInfo();
          if (info && info.deviceName) currentDeviceName = String(info.deviceName).trim();
        }
      } catch (_) {}
      if (!currentDeviceName) currentDeviceName = 'This PC';
      return currentDeviceName;
    })();

    const presenceCache = new Map(); // normalized lowercase file url -> boolean
    const downloadedLocalMap = new Map(); // remote original url (lower) -> newly saved local file:// url
    const lanStreamOriginMap = new Map(); // active http://.../lan/stream/... url -> { originUrl, peer, remoteItem, cleanTitle, show, season, episode, epTag, thumb }
    const lanStreamThumbMap = new Map();  // active http://.../lan/stream/... url -> real raster/http thumbnail URL
    const activeDownloads = new Map(); // transferId -> { transferId, key, fileId, fileName, title, peerName, status, pct, speedBps, etaSec, received, total, error, destUrl }
    let activeCtxMenu = null;
    let activeCtxSub = null;
    let activeCtxTargetEl = null;

    function tvCloseCtxSub() {
      if (!activeCtxSub) return;
      const s = activeCtxSub;
      activeCtxSub = null;
      try { s.remove(); } catch (_) {}
    }

    function tvCloseCtxMenu() {
      tvCloseCtxSub();
      if (activeCtxTargetEl) {
        try { activeCtxTargetEl.classList.remove('ctx-active'); } catch (_) {}
        activeCtxTargetEl = null;
      }
      if (!activeCtxMenu) return;
      const m = activeCtxMenu;
      activeCtxMenu = null;
      try { if (typeof m._cleanup === 'function') m._cleanup(); } catch (_) {}
      try { m.remove(); } catch (_) {}
    }

    function tvOpenCtxSub(anchorBtn, subItems) {
      tvCloseCtxSub();
      const list = Array.isArray(subItems) ? subItems.filter(Boolean) : [];
      if (!list.length || !anchorBtn || !anchorBtn.isConnected) return null;
      const sub = document.createElement('div');
      sub.className = 'deck-ctx-menu ctx-submenu tv-ctx-menu tv-ctx-sub';
      sub.setAttribute('role', 'menu');
      sub.tabIndex = -1;
      list.forEach((entry) => {
        if (entry.sep) {
          const sep = document.createElement('div');
          sep.className = 'ctx-sep';
          sep.setAttribute('role', 'separator');
          sub.appendChild(sep);
          return;
        }
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ctx-item' + (entry.danger ? ' ctx-danger' : '');
        b.setAttribute('role', 'menuitem');
        b.setAttribute('data-no-action-icon', '');
        if (entry.disabled) b.disabled = true;
        if (entry.title) b.title = entry.title;
        const icHtml = (entry.icon && typeof deckIcon === 'function') ? deckIcon(entry.icon) : '';
        const hintHtml = entry.hint ? '<em>' + escHtml(entry.hint) + '</em>' : '';
        b.innerHTML = icHtml + '<span>' + escHtml(entry.label) + '</span>' + hintHtml;
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          tvCloseCtxMenu();
          if (typeof entry.run === 'function') entry.run();
        });
        sub.appendChild(b);
      });
      (activeCtxMenu || document.body).appendChild(sub);
      const ar = anchorBtn.getBoundingClientRect();
      const sr = sub.getBoundingClientRect();
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      let left = ar.right + 4;
      if (left + sr.width > vw - 8) left = Math.max(8, ar.left - sr.width - 4);
      const top = Math.max(8, Math.min(ar.top - 4, vh - sr.height - 8));
      sub.style.left = left + 'px';
      sub.style.top = top + 'px';
      sub._anchor = anchorBtn;
      activeCtxSub = sub;
      return sub;
    }

    function tvOpenCtxMenu(x, y, opts) {
      tvCloseCtxMenu();
      try { if (typeof deckCtxClose === 'function') deckCtxClose(); } catch (_) {}
      const items = (opts && Array.isArray(opts.items)) ? opts.items.filter(Boolean) : [];
      if (!items.length) return null;

      // Trim leading/trailing/duplicate separators
      const clean = [];
      for (const it of items) {
        if (it.sep) {
          if (clean.length && !clean[clean.length - 1].sep) clean.push(it);
        } else {
          clean.push(it);
        }
      }
      while (clean.length && clean[clean.length - 1].sep) clean.pop();
      if (!clean.length) return null;

      const m = document.createElement('div');
      m.className = 'deck-ctx-menu tv-ctx-menu';
      m.setAttribute('role', 'menu');
      m.tabIndex = -1;

      if (opts && opts.title) {
        const head = document.createElement('div');
        head.className = 'ctx-head';
        head.innerHTML =
          (opts.icon && typeof deckIcon === 'function' ? deckIcon(opts.icon) : '') +
          '<span class="ctx-title"></span>' +
          (opts.sub ? '<em>' + escHtml(opts.sub) + '</em>' : '');
        const tSpan = head.querySelector('.ctx-title');
        if (tSpan) tSpan.textContent = String(opts.title).slice(0, 70);
        m.appendChild(head);
      }

      clean.forEach((entry) => {
        if (entry.sep) {
          const sep = document.createElement('div');
          sep.className = 'ctx-sep';
          sep.setAttribute('role', 'separator');
          m.appendChild(sep);
          return;
        }
        const hasSub = Array.isArray(entry.subItems) && entry.subItems.length > 0;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ctx-item' + (entry.danger ? ' ctx-danger' : '') + (hasSub ? ' ctx-sub' : '');
        btn.setAttribute('role', 'menuitem');
        btn.setAttribute('data-no-action-icon', '');
        if (hasSub) btn.setAttribute('aria-haspopup', 'menu');
        if (entry.disabled) btn.disabled = true;
        if (entry.title) btn.title = entry.title;
        const icHtml = (entry.icon && typeof deckIcon === 'function') ? deckIcon(entry.icon) : '';
        const hintHtml = entry.hint ? '<em>' + escHtml(entry.hint) + '</em>' : '';
        btn.innerHTML = icHtml + '<span>' + escHtml(entry.label) + '</span>' + hintHtml;
        if (hasSub) {
          btn._subItems = entry.subItems;
          btn.addEventListener('mouseenter', () => tvOpenCtxSub(btn, entry.subItems));
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const sub = tvOpenCtxSub(btn, entry.subItems);
            const first = sub && sub.querySelector('.ctx-item:not(:disabled)');
            if (first) first.focus({ preventScroll: true });
          });
        } else {
          btn.addEventListener('mouseenter', () => tvCloseCtxSub());
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            tvCloseCtxMenu();
            if (typeof entry.run === 'function') entry.run();
          });
        }
        m.appendChild(btn);
      });

      document.body.appendChild(m);
      const rect = m.getBoundingClientRect();
      const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
      const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
      m.style.left = left + 'px';
      m.style.top = top + 'px';

      if (opts && opts.targetEl) {
        activeCtxTargetEl = opts.targetEl;
        try { activeCtxTargetEl.classList.add('ctx-active'); } catch (_) {}
      }

      const onDown = (e) => {
        if (m.contains(e.target) || (activeCtxSub && activeCtxSub.contains(e.target))) return;
        tvCloseCtxMenu();
      };
      const onScroll = () => tvCloseCtxMenu();
      const onKey = (e) => {
        if (!m.isConnected) { tvCloseCtxMenu(); return; }
        const inSub = !!(activeCtxSub && activeCtxSub.contains(document.activeElement));
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (activeCtxSub) {
            const anc = activeCtxSub._anchor;
            tvCloseCtxSub();
            if (anc && anc.isConnected) anc.focus({ preventScroll: true });
          } else {
            tvCloseCtxMenu();
          }
          return;
        }
        if (e.key === 'ArrowRight' && !inSub && document.activeElement && document.activeElement._subItems) {
          e.preventDefault();
          const sub = tvOpenCtxSub(document.activeElement, document.activeElement._subItems);
          const first = sub && sub.querySelector('.ctx-item:not(:disabled)');
          if (first) first.focus({ preventScroll: true });
          return;
        }
        if (e.key === 'ArrowLeft' && inSub) {
          e.preventDefault();
          const anc = activeCtxSub && activeCtxSub._anchor;
          tvCloseCtxSub();
          if (anc && anc.isConnected) anc.focus({ preventScroll: true });
          return;
        }
        const scope = inSub ? activeCtxSub : m;
        const btns = Array.from(scope.querySelectorAll('.ctx-item:not(:disabled)'));
        if (!btns.length) return;
        const idx = btns.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          btns[idx < 0 ? 0 : (idx + 1) % btns.length].focus({ preventScroll: true });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          btns[idx <= 0 ? btns.length - 1 : idx - 1].focus({ preventScroll: true });
        } else if (e.key === 'Home') {
          e.preventDefault();
          btns[0].focus({ preventScroll: true });
        } else if (e.key === 'End') {
          e.preventDefault();
          btns[btns.length - 1].focus({ preventScroll: true });
        }
      };

      setTimeout(() => {
        if (activeCtxMenu !== m) return;
        document.addEventListener('mousedown', onDown, true);
        window.addEventListener('blur', onScroll);
        window.addEventListener('resize', onScroll);
      }, 0);
      window.addEventListener('keydown', onKey, true);
      if (activeModalRoot) {
        const bodyEl = activeModalRoot.querySelector('#tvLibBody');
        if (bodyEl) bodyEl.addEventListener('scroll', onScroll, { passive: true });
      }
      m._cleanup = () => {
        document.removeEventListener('mousedown', onDown, true);
        window.removeEventListener('blur', onScroll);
        window.removeEventListener('resize', onScroll);
        window.removeEventListener('keydown', onKey, true);
        if (activeModalRoot) {
          const bodyEl = activeModalRoot.querySelector('#tvLibBody');
          if (bodyEl) bodyEl.removeEventListener('scroll', onScroll);
        }
      };
      activeCtxMenu = m;
      try { m.focus({ preventScroll: true }); } catch (_) {}
      return m;
    }

    function tvDecodeFilePath(url) {
      const s = String(url || '');
      if (!/^file:/i.test(s)) return s;
      try {
        let p = decodeURIComponent(s.replace(/^file:\/+/i, ''));
        if (/^[A-Za-z]:\//.test(p)) p = p.replace(/\//g, '\\');
        return p;
      } catch (_) {
        return s;
      }
    }

    function tvSetWatchedBatch(items, markWatched) {
      let changed = 0;
      (items || []).forEach((it) => {
        if (!it || !it.url) return;
        if (!!it.watched === !!markWatched) return;
        if (typeof deckWatchToggle === 'function') {
          deckWatchToggle(it.url, it.cleanTitle || it.label || '');
          changed++;
        }
      });
      if (changed && typeof activeModalRender === 'function') activeModalRender();
      if (changed && typeof deckToast === 'function') {
        deckToast(
          (markWatched ? 'Marked ' : 'Marked unwatched: ') +
          (changed === 1 ? '1 item' : (changed + ' episodes')) +
          (markWatched ? ' as watched.' : '.'),
          'ok'
        );
      }
      return changed;
    }

    function tvResetProgressBatch(items) {
      const list = (items || []).filter(it => it && it.url);
      if (!list.length) return 0;
      let changed = 0;
      try {
        const resMap = JSON.parse(localStorage.getItem('deck_resume_v1') || '{}') || {};
        let resDirty = false;
        list.forEach((it) => {
          const low = it.url.toLowerCase();
          for (const [k, rec] of Object.entries(resMap)) {
            const ru = (rec && rec.u) || k;
            if (String(ru).toLowerCase() === low) {
              if (rec && Number(rec.t) > 0) {
                rec.t = 0;
                rec.at = Date.now();
                resDirty = true;
                changed++;
              }
            }
          }
        });
        if (resDirty) localStorage.setItem('deck_resume_v1', JSON.stringify(resMap));
      } catch (_) {}
      try {
        if (typeof deckWatchLoad === 'function' && typeof deckWatchSave === 'function' && typeof resumeKeyFor === 'function') {
          const wm = deckWatchLoad();
          let wDirty = false;
          list.forEach((it) => {
            const k = resumeKeyFor(it.url);
            if (wm[k]) {
              wm[k].max = 0;
              wm[k].done = false;
              delete wm[k].manualDone;
              delete wm[k].manualMax;
              wDirty = true;
              changed++;
            }
          });
          if (wDirty) {
            deckWatchSave(wm);
            if (typeof deckWatchNotify === 'function') list.forEach(it => deckWatchNotify(it.url));
          }
        }
      } catch (_) {}
      if (typeof activeModalRender === 'function') activeModalRender();
      if (typeof deckToast === 'function') deckToast('Reset resume progress.', 'info');
      return changed;
    }

    function tvRemoveItemsFromLibrary(items, displayLabel) {
      const urls = new Set((items || []).map(it => it && it.url ? String(it.url).toLowerCase() : '').filter(Boolean));
      if (!urls.size) return 0;

      // Remove from ytQueue and keep ytQueueIndex pointing at the same item (or clamped)
      try {
        if (typeof ytQueue !== 'undefined' && Array.isArray(ytQueue)) {
          const before = ytQueue.length;
          const curUrl = (typeof ytQueueIndex === 'number' && ytQueue[ytQueueIndex]) ? ytQueue[ytQueueIndex].url : '';
          for (let i = ytQueue.length - 1; i >= 0; i--) {
            const q = ytQueue[i];
            if (q && q.url && urls.has(String(q.url).toLowerCase())) ytQueue.splice(i, 1);
          }
          if (ytQueue.length !== before) {
            if (typeof ytQueueIndex === 'number') {
              const ni = curUrl ? ytQueue.findIndex(q => q && q.url === curUrl) : -1;
              ytQueueIndex = ni >= 0 ? ni : Math.max(0, Math.min(ytQueueIndex, ytQueue.length - 1));
            }
            if (typeof saveQueue === 'function') saveQueue();
            if (typeof renderQueue === 'function') renderQueue();
          }
        }
      } catch (_) {}

      // Remove from watchLater
      try {
        if (typeof watchLater !== 'undefined' && Array.isArray(watchLater)) {
          const before = watchLater.length;
          for (let i = watchLater.length - 1; i >= 0; i--) {
            const w = watchLater[i];
            if (w && w.url && urls.has(String(w.url).toLowerCase())) watchLater.splice(i, 1);
          }
          if (watchLater.length !== before && typeof saveWatchLater === 'function') saveWatchLater();
        }
      } catch (_) {}

      // Remove from recent
      try {
        if (typeof recent !== 'undefined' && Array.isArray(recent)) {
          const before = recent.length;
          for (let i = recent.length - 1; i >= 0; i--) {
            const r = recent[i];
            if (r && r.url && urls.has(String(r.url).toLowerCase())) recent.splice(i, 1);
          }
          if (recent.length !== before && typeof saveRecent === 'function') saveRecent();
        }
      } catch (_) {}

      // Remove from deck_resume_v1
      try {
        const resMap = JSON.parse(localStorage.getItem('deck_resume_v1') || '{}') || {};
        let resDirty = false;
        for (const [k, rec] of Object.entries(resMap)) {
          const ru = (rec && rec.u) || k;
          if (urls.has(String(ru).toLowerCase())) {
            delete resMap[k];
            resDirty = true;
          }
        }
        if (resDirty) localStorage.setItem('deck_resume_v1', JSON.stringify(resMap));
      } catch (_) {}

      // Remove from deck_local_device_map_v1
      try {
        const dm = tvDevMapRead();
        let dmDirty = false;
        for (const k of Object.keys(dm)) {
          if (urls.has(k.toLowerCase())) { delete dm[k]; dmDirty = true; }
        }
        if (dmDirty) tvDevMapWrite(dm);
      } catch (_) {}

      // Clear session download map references
      for (const [k, v] of Array.from(downloadedLocalMap.entries())) {
        if (urls.has(k) || urls.has(String(v).toLowerCase())) downloadedLocalMap.delete(k);
      }

      tvPublishSelfCatalog(true).catch(() => {});
      if (typeof activeModalRender === 'function') activeModalRender();
      if (typeof deckToast === 'function') {
        deckToast('Removed ' + (displayLabel || (urls.size + ' item(s)')) + ' from library (files on disk untouched).', 'info');
      }
      return urls.size;
    }

    function tvQueueManyToMediaQueue(items, label) {
      const list = (items || []).filter(it => it && it.url && it.presentHere !== false);
      if (!list.length) return 0;
      if (window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') {
        window.DeckPlayQueue.addMany(list.map(it => ({ url: it.url, label: it.cleanTitle || it.label || it.fileName })));
        if (typeof deckToast === 'function') {
          deckToast('Added ' + (label || (list.length + ' item' + (list.length > 1 ? 's' : ''))) + ' to Media queue.', 'ok');
        }
        return list.length;
      }
      return 0;
    }

    function tvSaveMultipleLan(items, label) {
      const list = (items || []).filter(it => it && it.presentHere === false && it.remoteMatch);
      let started = 0;
      list.forEach((it) => {
        const dl = tvFindActiveDownloadForMatch(it.remoteMatch);
        if (dl && (dl.status === 'starting' || dl.status === 'downloading')) return;
        tvStartLanDownload(it, it.remoteMatch);
        started++;
      });
      if (started && typeof deckToast === 'function') {
        deckToast('Started saving ' + started + ' ' + (label || ('file' + (started > 1 ? 's' : ''))) + ' to this PC.', 'ok');
      }
      return started;
    }

    const lanState = {
      selfInfo: null,
      peers: [],
      hostStreams: [],
      probing: false,
      lastProbedAt: 0,
      transfersDir: ''
    };
    let activeModalRender = null;
    let activeLanBarRender = null;
    let activeModalRoot = null;

    function tvFmtDurationShort(ms) {
      const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
      if (sec < 60) return sec + 's';
      const m = Math.floor(sec / 60);
      const s = sec % 60;
      if (m < 60) return m + 'm ' + (s < 10 ? '0' : '') + s + 's';
      const h = Math.floor(m / 60);
      return h + 'h ' + (m % 60) + 'm';
    }

    async function tvRefreshLanActivity() {
      try {
        if (window.deck && typeof window.deck.lanActivity === 'function') {
          const r = await window.deck.lanActivity();
          if (r && r.ok) {
            if (r.self) lanState.selfInfo = Object.assign({}, lanState.selfInfo || {}, r.self);
            lanState.hostStreams = Array.isArray(r.activeStreams) ? r.activeStreams : [];
          }
        }
      } catch (_) {}
      const onlinePeers = (lanState.peers || []).filter(p => p && p.online && p.ip && p.port && p.token);
      if (onlinePeers.length) {
        const acctFallback = (lanState.selfInfo && lanState.selfInfo.accountTag) || '';
        await Promise.all(onlinePeers.map(async (p) => {
          try {
            const acct = p.accountTag || acctFallback;
            const statusUrl = 'http://' + p.ip + ':' + p.port + '/lan/status?token=' + encodeURIComponent(p.token) + (acct ? ('&acct=' + encodeURIComponent(acct)) : '');
            const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
            const t = ctrl ? setTimeout(() => ctrl.abort(), 2000) : 0;
            try {
              const resp = await fetch(statusUrl, { mode: 'cors', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
              if (resp && resp.ok) {
                const data = await resp.json();
                if (data && data.ok && Array.isArray(data.activeStreams)) {
                  p.activeStreams = data.activeStreams;
                }
              }
            } finally {
              if (t) clearTimeout(t);
            }
          } catch (_) {}
        }));
      }
      if (typeof activeLanBarRender === 'function') activeLanBarRender();
      return { hostStreams: lanState.hostStreams, peers: lanState.peers };
    }

    if (window.deck && typeof window.deck.onLanActivity === 'function') {
      window.deck.onLanActivity((ev) => {
        if (ev && Array.isArray(ev.activeStreams)) {
          lanState.hostStreams = ev.activeStreams;
          if (typeof activeLanBarRender === 'function') activeLanBarRender();
        }
      });
    }

    function tvFmtBytes(n) {
      const v = Number(n) || 0;
      if (v < 1024) return v + ' B';
      if (v < 1024 * 1024) return (v / 1024).toFixed(0) + ' KB';
      if (v < 1024 * 1024 * 1024) return (v / (1024 * 1024)).toFixed(1) + ' MB';
      return (v / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
    }
    function tvFmtSpeed(bps) {
      const v = Number(bps) || 0;
      if (v <= 0) return '';
      if (v < 1024 * 1024) return (v / 1024).toFixed(0) + ' KB/s';
      return (v / (1024 * 1024)).toFixed(1) + ' MB/s';
    }
    function tvFmtEta(sec) {
      const s = Number(sec);
      if (!isFinite(s) || s <= 0) return '';
      if (s < 60) return Math.ceil(s) + 's left';
      const m = Math.floor(s / 60);
      const r = Math.round(s % 60);
      return m + 'm ' + (r < 10 ? '0' : '') + r + 's left';
    }

    function tvDevMapRead() {
      try {
        const parsed = JSON.parse(localStorage.getItem(TV_DEV_MAP_KEY) || '{}');
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
      } catch (_) { return {}; }
    }
    function tvDevMapWrite(map) {
      try { localStorage.setItem(TV_DEV_MAP_KEY, JSON.stringify(map)); } catch (_) {}
    }
    function tvLanPeersRead() {
      try {
        const parsed = JSON.parse(localStorage.getItem(TV_LAN_PEERS_KEY) || '{}');
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
      } catch (_) { return {}; }
    }
    function tvLanPeersWrite(map) {
      try { localStorage.setItem(TV_LAN_PEERS_KEY, JSON.stringify(map)); } catch (_) {}
    }
    function tvRequestCloudSync(immediate) {
      try { window.dispatchEvent(new CustomEvent('deck-lan-peers-changed', { detail: { immediate: !!immediate } })); } catch (_) {}
    }
    // Remove synthetic QA fixtures that leaked into real Cloud Sync during early development
    // (before test isolation disabled auto-sync), without touching any real peer or live test peer.
    function tvCleanLeakedTestPeers() {
      const LEAK_CUTOFF_MS = Date.parse('2026-12-25T13:35:00+05:30');
      const map = tvLanPeersRead();
      let dirty = false;
      const now = Date.now();
      for (const [pid, p] of Object.entries(map)) {
        if (!p || typeof p !== 'object' || p.deleted) continue;
        const ts = Number(p.updatedAt) || 0;
        const ips = Array.isArray(p.ips) ? p.ips : [];
        const isLeakedTest = ts > 0 && ts < LEAK_CUTOFF_MS && (
          pid === 'offline-peer-001'
          || p.token === 'deadbeef000011112222333344445555'
          || ips.includes('192.0.2.55')
          || (ips.length === 1 && ips[0] === '127.0.0.1' && /^(ANSH-3050-LAPTOP|Living Room PC|OFFICE-PC)$/i.test(String(p.deviceName || '')))
          || String(p.deviceName || '') === 'Living Room PC'
        );
        if (isLeakedTest) {
          map[pid] = { peerId: pid, deleted: true, updatedAt: now };
          dirty = true;
        }
      }
      if (dirty) {
        tvLanPeersWrite(map);
        tvRequestCloudSync(false);
      }
      // Also clean any leaked "Living Room PC" label in device map when this PC isn't named "Living Room PC"
      if (currentDeviceName && currentDeviceName !== 'Living Room PC') {
        const dm = tvDevMapRead();
        let dmDirty = false;
        for (const rec of Object.values(dm)) {
          if (!rec || typeof rec !== 'object') continue;
          if (Array.isArray(rec.devices) && rec.devices.includes('Living Room PC')) {
            rec.devices = Array.from(new Set(rec.devices.map(d => d === 'Living Room PC' ? 'Ansh' : d)));
            dmDirty = true;
          }
          if (rec.lastDevice === 'Living Room PC') { rec.lastDevice = 'Ansh'; dmDirty = true; }
          if (rec.lastSeenByDevice && Object.prototype.hasOwnProperty.call(rec.lastSeenByDevice, 'Living Room PC')) {
            rec.lastSeenByDevice['Ansh'] = rec.lastSeenByDevice['Living Room PC'];
            delete rec.lastSeenByDevice['Living Room PC'];
            dmDirty = true;
          }
        }
        if (dmDirty) {
          tvDevMapWrite(dm);
          tvRequestCloudSync(false);
        }
      }
    }
    function tvRemoveLanPeer(peerId) {
      const pid = String(peerId || '').trim();
      if (!pid) return;
      const map = tvLanPeersRead();
      map[pid] = { peerId: pid, deleted: true, updatedAt: Date.now() };
      tvLanPeersWrite(map);
      lanState.peers = (lanState.peers || []).filter(p => p && p.peerId !== pid);
      tvRequestCloudSync(true);
    }
    function tvAliasesRead() {
      try {
        const parsed = JSON.parse(localStorage.getItem(TV_DEV_ALIAS_KEY) || '{}');
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
      } catch (_) { return {}; }
    }
    function tvAliasesWrite(map) {
      try { localStorage.setItem(TV_DEV_ALIAS_KEY, JSON.stringify(map)); } catch (_) {}
    }
    function tvSetDeviceAlias(key, rawName, nextLabel) {
      const clean = String(nextLabel || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
      const map = tvAliasesRead();
      const k1 = String(key || '').trim().toLowerCase();
      const k2 = String(rawName || '').trim().toLowerCase();
      if (!clean) {
        if (k1) delete map[k1];
        if (k2) delete map[k2];
      } else {
        const rec = { name: clean, updatedAt: Date.now() };
        if (k1) map[k1] = rec;
        if (k2) map[k2] = rec;
      }
      tvAliasesWrite(map);
      return clean;
    }
    function tvDeviceDisplayName(rawName, peerId, arch) {
      const rn = String(rawName || '').trim();
      const pid = String(peerId || '').trim().toLowerCase();
      const map = tvAliasesRead();
      if (pid && map[pid] && map[pid].name) return map[pid].name;
      const nk = rn.toLowerCase();
      // Only apply raw-name alias if it doesn't collide with this PC's own hostname
      if (nk && nk !== String(currentDeviceName || '').toLowerCase() && map[nk] && map[nk].name) return map[nk].name;
      if (rn && currentDeviceName && rn.toLowerCase() === currentDeviceName.toLowerCase() && arch) {
        const tag = String(arch).toLowerCase() === 'arm64' ? 'ARM64' : String(arch);
        return rn + ' (' + tag + ')';
      }
      return rn || 'Other PC';
    }
    async function tvRenameThisDevice(nextName) {
      const prevName = currentDeviceName || 'This PC';
      const clean = String(nextName || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
      if (!clean) return prevName;
      let savedName = clean;
      try {
        if (window.deck && typeof window.deck.lanSetDeviceName === 'function') {
          const r = await window.deck.lanSetDeviceName(clean);
          if (r && r.ok && r.deviceName) savedName = String(r.deviceName).trim();
          if (r && r.self) lanState.selfInfo = Object.assign({}, lanState.selfInfo || {}, r.self);
        }
      } catch (_) {}
      currentDeviceName = savedName;
      // Update our own entry in deck_lan_peers_v1 and migrate local device map references
      if (lanState.selfInfo && lanState.selfInfo.peerId) {
        const peers = tvLanPeersRead();
        const cur = peers[lanState.selfInfo.peerId];
        if (cur) {
          cur.deviceName = savedName;
          cur.updatedAt = Date.now();
          tvLanPeersWrite(peers);
          tvRequestCloudSync(true);
        }
      }
      if (prevName && prevName !== savedName) {
        const dm = tvDevMapRead();
        let dirty = false;
        for (const rec of Object.values(dm)) {
          if (!rec || typeof rec !== 'object') continue;
          if (Array.isArray(rec.devices) && rec.devices.includes(prevName)) {
            rec.devices = Array.from(new Set(rec.devices.map(d => d === prevName ? savedName : d)));
            dirty = true;
          }
          if (rec.lastDevice === prevName) { rec.lastDevice = savedName; dirty = true; }
          if (rec.lastSeenByDevice && Object.prototype.hasOwnProperty.call(rec.lastSeenByDevice, prevName)) {
            rec.lastSeenByDevice[savedName] = rec.lastSeenByDevice[prevName];
            delete rec.lastSeenByDevice[prevName];
            dirty = true;
          }
        }
        if (dirty) tvDevMapWrite(dm);
      }
      if (typeof activeModalRender === 'function') activeModalRender();
      return savedName;
    }
    function tvOpenCloudSyncSettings(closeModal) {
      try { if (typeof closeModal === 'function') closeModal(); } catch (_) {}
      try {
        const sb = document.getElementById('settingsBtn');
        if (sb) sb.click();
        setTimeout(() => {
          const navItems = Array.from(document.querySelectorAll('#settingsModal .set-nav-item'));
          const hit = navItems.find(b => /cloud\s*sync/i.test(b.textContent || ''))
            || navItems.find(b => /backups/i.test(b.textContent || ''));
          if (hit) hit.click();
          setTimeout(() => {
            const cs = document.getElementById('csStatus') || document.getElementById('csProjectUrl') || document.querySelector('#settingsModal [id^="cs"]');
            if (cs && typeof cs.scrollIntoView === 'function') cs.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 80);
        }, 120);
      } catch (_) {}
    }

    function tvRecordDeviceForUrl(rawUrl, opts) {
      const url = String(rawUrl || '').trim();
      if (!url || !/^file:/i.test(url)) return;
      const dev = (opts && opts.deviceName) || currentDeviceName;
      if (!dev) return;
      const key = url.toLowerCase();
      const map = tvDevMapRead();
      const cur = (map[key] && typeof map[key] === 'object') ? map[key] : { devices: [], lastDevice: '', lastPlayedAt: 0, lastSeenByDevice: {} };
      const devices = Array.isArray(cur.devices) ? cur.devices.slice() : [];
      let changed = false;
      if (!devices.includes(dev)) { devices.push(dev); changed = true; }
      const now = Date.now();
      const seen = Object.assign({}, cur.lastSeenByDevice || {});
      if (!seen[dev] || (now - Number(seen[dev])) > 6 * 3600000) {
        seen[dev] = now;
        changed = true;
      }
      let lastDevice = cur.lastDevice || '';
      let lastPlayedAt = Number(cur.lastPlayedAt) || 0;
      if (opts && opts.played) {
        if (lastDevice !== dev || (now - lastPlayedAt) > 60000) {
          lastDevice = dev;
          lastPlayedAt = now;
          changed = true;
        }
      } else if (!lastDevice) {
        lastDevice = dev;
        changed = true;
      }
      if (!changed) return;
      map[key] = { devices, lastDevice, lastPlayedAt, lastSeenByDevice: seen };
      tvDevMapWrite(map);
    }

    async function tvCheckPresenceBatch(urls) {
      const list = Array.from(new Set((urls || []).filter(u => u && /^file:/i.test(String(u)))));
      const dev = await deviceInfoPromise;
      if (!list.length) return { deviceName: dev, results: {} };
      let results = {};
      try {
        if (window.deck && typeof window.deck.localExistsBatch === 'function') {
          const res = await window.deck.localExistsBatch(list);
          if (res && res.deviceName) currentDeviceName = String(res.deviceName).trim();
          if (res && res.results) results = res.results;
        } else if (window.deck && typeof window.deck.localExists === 'function') {
          for (const u of list) {
            const r = await window.deck.localExists(u);
            results[u] = !!(r && r.exists);
          }
        }
      } catch (_) {}
      const map = tvDevMapRead();
      let dirty = false;
      const now = Date.now();
      for (const u of list) {
        if (!Object.prototype.hasOwnProperty.call(results, u)) continue;
        const exists = !!results[u];
        const key = u.toLowerCase();
        presenceCache.set(key, exists);
        if (exists && currentDeviceName) {
          const cur = (map[key] && typeof map[key] === 'object') ? map[key] : { devices: [], lastDevice: '', lastPlayedAt: 0, lastSeenByDevice: {} };
          const devices = Array.isArray(cur.devices) ? cur.devices.slice() : [];
          if (!devices.includes(currentDeviceName)) { devices.push(currentDeviceName); dirty = true; }
          const seen = Object.assign({}, cur.lastSeenByDevice || {});
          if (!seen[currentDeviceName] || (now - Number(seen[currentDeviceName])) > 6 * 3600000) {
            seen[currentDeviceName] = now;
            dirty = true;
          }
          if (!cur.lastDevice) dirty = true;
          if (dirty) {
            map[key] = {
              devices,
              lastDevice: cur.lastDevice || currentDeviceName,
              lastPlayedAt: Number(cur.lastPlayedAt) || 0,
              lastSeenByDevice: seen
            };
          }
        }
      }
      if (dirty) tvDevMapWrite(map);
      return { deviceName: currentDeviceName || dev, results };
    }

    function deckParseLocalMedia(rawTitle, rawUrl) {
      const urlStr = String(rawUrl || '');
      const titleStr = String(rawTitle || '').trim();
      const isLocal = /^file:/i.test(urlStr) || /\.(?:mkv|mp4|avi|mov|m4v|webm|ts|wmv|flv)(?:$|[?#])/i.test(urlStr) || /\.(?:mkv|mp4|avi|mov|m4v|webm|ts)$/i.test(titleStr);

      let decodedPath = '';
      if (/^file:/i.test(urlStr)) {
        try { decodedPath = decodeURIComponent(urlStr.replace(/^file:\/+/i, '')); } catch (_) { decodedPath = urlStr; }
      }
      const pathParts = decodedPath.split(/[\\/]+/).filter(Boolean);
      const fileBase = pathParts.length ? pathParts[pathParts.length - 1] : titleStr;
      const parentFolder = pathParts.length >= 2 ? pathParts[pathParts.length - 2] : '';
      const grandFolder = pathParts.length >= 3 ? pathParts[pathParts.length - 3] : '';

      const cleanFileBase = String(fileBase || '').replace(/\.(?:mkv|mp4|avi|mov|m4v|webm|ts|wmv|flv)$/i, '');
      const cleanTitleRaw = String(titleStr || '').replace(/\.(?:mkv|mp4|avi|mov|m4v|webm|ts|wmv|flv)$/i, '');
      const epRegexes = [
        /\bS(\d{1,2})[\s._-]*E(\d{1,3})\b/i,
        /\b(\d{1,2})x(\d{2,3})\b/i,
        /\bSeason\s*(\d{1,2})[\s._-]*Episode\s*(\d{1,3})\b/i
      ];
      const matchEp = (str) => {
        for (const re of epRegexes) { const hit = str.match(re); if (hit) return hit; }
        return null;
      };
      const fileM = cleanFileBase ? matchEp(cleanFileBase) : null;
      const titleM = cleanTitleRaw ? matchEp(cleanTitleRaw) : null;
      const combined = fileM ? cleanFileBase : (titleM ? cleanTitleRaw : (cleanTitleRaw || cleanFileBase || ''));
      const m = fileM || titleM;
      const qualityM = (cleanFileBase + ' ' + cleanTitleRaw + ' ' + parentFolder).match(/\b(2160p|4k|1080p|720p|480p)\b/i);
      const quality = qualityM ? qualityM[1].toUpperCase() : '';
      const yearM = (cleanFileBase + ' ' + cleanTitleRaw + ' ' + parentFolder).match(/\b((?:19|20)\d{2})\b/);
      const year = yearM ? yearM[1] : '';

      let season = null, episode = null, show = '', epTitle = '';

      if (m) {
        season = Number(m[1]);
        episode = Number(m[2]);
        show = combined.slice(0, m.index);
        const after = combined.slice(m.index + m[0].length);
        epTitle = after
          .replace(/\b(?:2160p|1080p|720p|480p|4k|uhd|hdr10?|bluray|blu-ray|bdrip|brrip|webrip|web-dl|hdtv|dvdrip|remux|x264|x265|h\.?264|h\.?265|hevc|av1|aac|ac3|dts|ddp?\d(?:\.\d)?|10bit|repack|proper|extended|uncut).*$/i, '')
          .replace(/\[[^\]]*\]/g, ' ')
          .replace(/[._]+/g, ' ')
          .replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, '')
          .replace(/\s{2,}/g, ' ').trim();
      } else {
        const folderSeaM = parentFolder.match(/\bSeason\s*(\d{1,2})\b|\bS(\d{1,2})\b/i);
        const fileEpM = combined.match(/(?:^|\b)(?:Ep(?:isode)?\s*\.?\s*(\d{1,3})|(\d{1,2})\s*[-–—.]\s*([A-Za-z].+))$/i);
        if (folderSeaM) {
          season = Number(folderSeaM[1] || folderSeaM[2]);
          if (fileEpM) {
            episode = Number(fileEpM[1] || fileEpM[2]);
            if (fileEpM[3]) epTitle = fileEpM[3].replace(/[._]+/g, ' ').trim();
          }
          show = parentFolder.slice(0, folderSeaM.index).trim() || grandFolder;
        }
      }

      const cleanShowName = (raw) => String(raw || '')
        .replace(/^(?:www\.?\s*)?(?:1tamilmv|tamilmv|tamilblasters|yts|rarbg|eztv|ettv|tgx|psa|pahe|mkvcage|mkvking|galaxy(?:rg|tv)|moviesmod|hdhub4u|vegamovies|filmyzilla|katmoviehd|bollyflix|mkvmoviespoint)[a-z0-9.\-]*[\s\-–—._*]*/gi, ' ')
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\((?:19|20)\d{2}\)/g, ' ')
        .replace(/[._*]+/g, ' ')
        .replace(/\b(?:2160p|1080p|720p|480p|4k|uhd|hdr10?|bluray|blu-ray|bdrip|brrip|webrip|web-dl|hdtv|dvdrip|remux|x264|x265|h\.?264|h\.?265|hevc|av1|complete|repack|proper).*$/i, '')
        .replace(/\b(?:19|20)\d{2}\b\s*$/g, '')
        .replace(/^[\s\-–—:*|]+|[\s\-–—:*|]+$/g, '')
        .replace(/\s{2,}/g, ' ').trim();

      show = cleanShowName(show);
      if (!show && season != null && parentFolder) {
        show = cleanShowName(parentFolder.replace(/\bSeason\s*\d{1,2}\b.*$/i, '')) || cleanShowName(grandFolder);
      }

      const baseClean = typeof deckCleanLocalTitle === 'function' ? deckCleanLocalTitle(combined) : cleanShowName(combined);
      const epTag = season != null && episode != null
        ? ('S' + String(season).padStart(2, '0') + 'E' + String(episode).padStart(2, '0'))
        : (season != null ? ('Season ' + season) : '');
      const cleanTitle = show && epTag
        ? (show + ' · ' + epTag + (epTitle ? ' · ' + epTitle : ''))
        : (baseClean || combined);

      const parentDir = pathParts.length >= 2 ? pathParts.slice(0, -1).join('/').toLowerCase() : '';
      const grandDir = pathParts.length >= 3 ? pathParts.slice(0, -2).join('/').toLowerCase() : '';

      return {
        isLocal,
        isEpisode: !!(show && season != null),
        show: show || '',
        season,
        episode,
        episodeTitle: epTitle,
        year,
        quality,
        epTag,
        cleanTitle,
        fileName: fileBase || '',
        parentFolder: parentFolder || '',
        parentDir,
        grandDir
      };
    }

    const TV_GENERIC_DIRS = new Set([
      'downloads', 'download', 'videos', 'video', 'movies', 'movie', 'tv', 'tv shows', 'tvshows',
      'shows', 'series', 'desktop', 'documents', 'deck transfers', 'transfers', 'media',
      'torrents', 'torrent', 'incoming', 'complete', 'completed', 'temp', 'tmp', 'new folder', 'files'
    ]);

    function tvNormShowKey(name) {
      return String(name || '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/['’`]/g, '')
        .replace(/\((?:19|20)\d{2}\)/g, ' ')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\b(?:19|20)\d{2}\b\s*$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function tvShowDirOf(item) {
      if (!item || !item.parentDir) return '';
      const pf = String(item.parentFolder || '').trim();
      const isSeasonSub = /^(?:season\s*\d{1,2}|s\d{1,2}|series\s*\d{1,2}|specials|extras)$/i.test(pf);
      const dir = isSeasonSub ? (item.grandDir || '') : item.parentDir;
      if (!dir) return '';
      const segs = dir.split('/').filter(Boolean);
      if (segs.length < 2) return '';
      const leaf = segs[segs.length - 1].toLowerCase().trim();
      if (!leaf || TV_GENERIC_DIRS.has(leaf)) return '';
      return dir;
    }

    function tvWordPrefixMatch(a, b) {
      if (!a || !b || a === b) return a === b;
      const shorter = a.length < b.length ? a : b;
      const longer = a.length < b.length ? b : a;
      if (shorter.length < 4) return false;
      return longer.startsWith(shorter + ' ');
    }

    function tvLookupMetaEntry(showName, cache) {
      if (!cache || !showName) return null;
      const rawKey = String(showName || '').trim().toLowerCase();
      if (cache[rawKey] && cache[rawKey].data) return cache[rawKey].data;
      const norm = tvNormShowKey(showName);
      if (!norm) return null;
      if (cache[norm] && cache[norm].data) return cache[norm].data;
      for (const [k, v] of Object.entries(cache)) {
        if (v && v.data && tvNormShowKey(k) === norm) return v.data;
      }
      return null;
    }

    function tvShowMeta(sh, cache) {
      if (!sh || !cache) return null;
      if (cache[sh.key] && cache[sh.key].data) return cache[sh.key].data;
      if (Array.isArray(sh.aliasKeys)) {
        for (const ak of sh.aliasKeys) {
          if (cache[ak] && cache[ak].data) return cache[ak].data;
        }
      }
      return tvLookupMetaEntry(sh.name, cache);
    }

    function tvConsolidateShowGroups(rawGroups, metaCache) {
      const groups = (rawGroups || []).map((g) => {
        const meta = tvLookupMetaEntry(g.name, metaCache);
        const normName = tvNormShowKey(g.name);
        const metaId = meta && meta.id != null ? String(meta.id) : '';
        const metaNorm = meta && meta.name ? tvNormShowKey(meta.name) : '';
        const showDirs = new Set();
        const epKeys = new Set();
        for (const ep of (g.episodes || [])) {
          const sd = tvShowDirOf(ep);
          if (sd) showDirs.add(sd);
          if (ep.season != null && ep.episode != null) epKeys.add(ep.season + ':' + ep.episode);
        }
        return {
          ...g,
          aliasKeys: new Set([g.key]),
          normName,
          meta,
          metaId,
          metaNorm,
          showDirs,
          epKeys
        };
      });

      const hasConflictingMeta = (a, b) => {
        if (a.metaId && b.metaId) return a.metaId !== b.metaId;
        if (a.metaNorm && b.metaNorm) return a.metaNorm !== b.metaNorm;
        return false;
      };

      const sharesShowDir = (a, b) => {
        for (const d of a.showDirs) if (b.showDirs.has(d)) return true;
        return false;
      };

      const hasOverlappingEpisodes = (a, b) => {
        if (!a.epKeys.size || !b.epKeys.size) return false;
        for (const ek of a.epKeys) if (b.epKeys.has(ek)) return true;
        return false;
      };

      const shouldMerge = (a, b) => {
        if (hasConflictingMeta(a, b)) return false;
        if (a.normName && b.normName && a.normName === b.normName) return true;
        if (a.metaId && b.metaId && a.metaId === b.metaId) return true;
        if (a.metaNorm && b.metaNorm && a.metaNorm === b.metaNorm) return true;
        if (sharesShowDir(a, b)) {
          if (tvWordPrefixMatch(a.normName, b.normName)) return true;
          if (!hasOverlappingEpisodes(a, b)) return true;
        }
        return false;
      };

      const mergeInto = (dst, src) => {
        for (const ak of src.aliasKeys) dst.aliasKeys.add(ak);
        for (const d of src.showDirs) dst.showDirs.add(d);
        for (const ek of src.epKeys) dst.epKeys.add(ek);
        if (!dst.year && src.year) dst.year = src.year;
        if (!dst.meta && src.meta) {
          dst.meta = src.meta;
          dst.metaId = src.metaId;
          dst.metaNorm = src.metaNorm;
        }
        if (dst.meta && dst.meta.name) {
          dst.name = dst.meta.name;
          dst.key = dst.meta.name.toLowerCase();
          dst.normName = tvNormShowKey(dst.name);
        } else if (src.name && dst.name && src.name.length < dst.name.length) {
          dst.name = src.name;
          dst.key = src.key;
          dst.normName = src.normName;
        }
        for (const ep of src.episodes) {
          dst.episodes.push(ep);
          const sNum = ep.season != null ? ep.season : 1;
          if (!dst.seasons.has(sNum)) dst.seasons.set(sNum, []);
          dst.seasons.get(sNum).push(ep);
        }
      };

      const merged = [];
      for (const g of groups) {
        const hit = merged.find(m => shouldMerge(m, g));
        if (hit) mergeInto(hit, g);
        else {
          if (g.meta && g.meta.name) {
            g.aliasKeys.add(g.key);
            g.name = g.meta.name;
            g.key = g.meta.name.toLowerCase();
            g.aliasKeys.add(g.key);
          }
          merged.push(g);
        }
      }

      return merged.map((g) => ({
        key: g.key,
        aliasKeys: Array.from(g.aliasKeys),
        name: g.name,
        year: g.year,
        seasons: g.seasons,
        episodes: g.episodes
      }));
    }

    function tvCacheRead() {
      try { return JSON.parse(localStorage.getItem(TV_CACHE_KEY) || '{}') || {}; } catch (_) { return {}; }
    }
    function tvCacheWrite(map) {
      try { localStorage.setItem(TV_CACHE_KEY, JSON.stringify(map)); } catch (_) {}
    }

    const tvInflight = new Map();
    async function tvFetchMeta(showName) {
      const key = String(showName || '').trim().toLowerCase();
      if (!key) return null;
      const cache = tvCacheRead();
      const cached = cache[key];
      const ttl = cached && cached.data ? TV_CACHE_TTL : TV_MISS_TTL;
      if (cached && cached.at && Date.now() - cached.at < ttl) return cached.data || null;
      if (tvInflight.has(key)) return tvInflight.get(key);
      if (!window.deck || !window.deck.fetchJson || !navigator.onLine) return null;

      const job = window.deck.fetchJson('https://api.tvmaze.com/singlesearch/shows?q=' + encodeURIComponent(showName) + '&embed=episodes')
        .then((res) => {
          if (!res || !res.ok || !res.data || !res.data.name) {
            if (res && res.status === 404) {
              const next = tvCacheRead();
              next[key] = { at: Date.now(), data: null };
              tvCacheWrite(next);
            }
            return null;
          }
          const d = res.data;
          const episodes = {};
          ((d._embedded && d._embedded.episodes) || []).forEach((ep) => {
            if (!ep || ep.season == null || ep.number == null) return;
            const ek = 'S' + String(ep.season).padStart(2, '0') + 'E' + String(ep.number).padStart(2, '0');
            episodes[ek] = {
              name: ep.name || '',
              airdate: ep.airdate || '',
              runtime: ep.runtime || 0,
              thumb: (ep.image && (ep.image.medium || ep.image.original)) || ''
            };
          });
          const rawSummary = String(d.summary || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
          const trimmedSummary = rawSummary.length <= 320
            ? rawSummary
            : (rawSummary.slice(0, 320).replace(/\s+\S*$/, '').replace(/[,;:\s]+$/, '') + '…');
          const data = {
            id: d.id != null ? d.id : null,
            name: d.name,
            premiered: d.premiered ? d.premiered.slice(0, 4) : '',
            rating: d.rating && d.rating.average ? d.rating.average : null,
            genres: Array.isArray(d.genres) ? d.genres.slice(0, 3) : [],
            poster: (d.image && (d.image.medium || d.image.original)) || '',
            summary: trimmedSummary,
            episodes
          };
          const next = tvCacheRead();
          const keys = Object.keys(next);
          if (keys.length > 150) keys.slice(0, keys.length - 150).forEach(k => delete next[k]);
          next[key] = { at: Date.now(), data };
          tvCacheWrite(next);
          return data;
        })
        .catch(() => null)
        .finally(() => { tvInflight.delete(key); });
      tvInflight.set(key, job);
      return job;
    }

    function tvMovieCacheRead() {
      try { return JSON.parse(localStorage.getItem(TV_MOVIE_CACHE_KEY) || '{}') || {}; } catch (_) { return {}; }
    }
    function tvMovieCacheWrite(map) {
      try { localStorage.setItem(TV_MOVIE_CACHE_KEY, JSON.stringify(map)); } catch (_) {}
    }
    function tvNormTitle(s) {
      return String(s || '').toLowerCase().replace(/\(\s*(?:19|20)\d{2}\s*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
    }

    const tvMovieInflight = new Map();
    async function tvFetchMovieMeta(rawTitle, year) {
      const cleanTitle = String(rawTitle || '').replace(/\(\s*(?:19|20)\d{2}\s*\)/g, '').replace(/\s+/g, ' ').trim();
      const norm = tvNormTitle(cleanTitle);
      if (!norm || norm.length < 2) return null;
      const key = norm + (year ? ':' + String(year) : '');
      const cache = tvMovieCacheRead();
      const cached = cache[key];
      const ttl = cached && cached.data ? TV_CACHE_TTL : TV_MISS_TTL;
      if (cached && cached.at && Date.now() - cached.at < ttl) return cached.data || null;
      if (tvMovieInflight.has(key)) return tvMovieInflight.get(key);
      if (!window.deck || !window.deck.fetchJson || !navigator.onLine) return null;

      const saveHit = (data) => {
        const next = tvMovieCacheRead();
        const keys = Object.keys(next);
        if (keys.length > 200) keys.slice(0, keys.length - 200).forEach(k => delete next[k]);
        next[key] = { at: Date.now(), data };
        tvMovieCacheWrite(next);
        return data;
      };

      const job = (async () => {
        try {
          // 1. IMDb public suggestion API (free, zero API key, global incl. 2026 releases, crisp 2:3 theatrical posters)
          const qStr = (cleanTitle + (year ? ' ' + year : '')).trim();
          const imdbRes = await window.deck.fetchJson('https://v3.sg.media-imdb.com/suggestion/x/' + encodeURIComponent(qStr) + '.json');
          const rows = imdbRes && imdbRes.ok && imdbRes.data && Array.isArray(imdbRes.data.d) ? imdbRes.data.d : [];
          const wantYr = year ? String(year) : '';
          let bestImdb = null, bestImdbScore = -1;
          for (const item of rows) {
            if (!item || !item.l || !item.i || !item.i.imageUrl) continue;
            if (item.qid && !/^(movie|tvMovie|short|video|tvSpecial|tvSeries|tvMiniSeries)$/i.test(String(item.qid))) continue;
            const cand = tvNormTitle(item.l);
            let score = 0;
            if (cand === norm) score += 100;
            else if (cand.includes(norm) || norm.includes(cand)) score += 65;
            else {
              const wA = new Set(norm.split(' ').filter(w => w.length > 2));
              const wB = cand.split(' ').filter(w => w.length > 2);
              const overlap = wB.filter(w => wA.has(w)).length;
              if (wA.size && overlap / Math.max(wA.size, wB.length) >= 0.6) score += 45;
            }
            if (score <= 0) continue;
            if (/^movie$/i.test(String(item.qid || ''))) score += 15;
            const relYr = item.y ? String(item.y) : '';
            if (wantYr && relYr === wantYr) score += 35;
            else if (wantYr && relYr && Math.abs(Number(relYr) - Number(wantYr)) <= 1) score += 15;
            if (score > bestImdbScore) { bestImdbScore = score; bestImdb = item; }
          }
          if (bestImdb && bestImdbScore >= 60) {
            const poster = String(bestImdb.i.imageUrl).replace(/\._V1_(\.[a-z]+)$/i, '._V1_UX420_$1');
            return saveHit({
              name: bestImdb.l,
              year: bestImdb.y ? String(bestImdb.y) : (wantYr || ''),
              poster,
              genre: bestImdb.q || '',
              summary: bestImdb.s || ''
            });
          }
        } catch (_) {}

        try {
          // 2. iTunes Search API fallback (US catalog, 600x900 2:3 theatrical movie posters)
          const itRes = await window.deck.fetchJson('https://itunes.apple.com/search?country=US&media=movie&entity=movie&limit=8&term=' + encodeURIComponent(cleanTitle));
          if (itRes && itRes.ok && itRes.data && Array.isArray(itRes.data.results) && itRes.data.results.length) {
            const wantYr = year ? String(year) : '';
            let best = null, bestScore = -1;
            for (const item of itRes.data.results) {
              if (!item || !item.trackName || !item.artworkUrl100) continue;
              const cand = tvNormTitle(item.trackName);
              let score = 0;
              if (cand === norm) score += 100;
              else if (cand.includes(norm) || norm.includes(cand)) score += 60;
              else {
                const wA = new Set(norm.split(' ').filter(w => w.length > 2));
                const wB = cand.split(' ').filter(w => w.length > 2);
                const overlap = wB.filter(w => wA.has(w)).length;
                if (wA.size && overlap / Math.max(wA.size, wB.length) >= 0.6) score += 45;
              }
              if (score <= 0) continue;
              const relYr = String(item.releaseDate || '').slice(0, 4);
              if (wantYr && relYr === wantYr) score += 35;
              else if (wantYr && relYr && Math.abs(Number(relYr) - Number(wantYr)) <= 1) score += 15;
              if (score > bestScore) { bestScore = score; best = item; }
            }
            if (best && bestScore >= 60) {
              const poster = String(best.artworkUrl100 || '').replace(/\/\d+x\d+bb\./i, '/600x900bb.');
              return saveHit({
                name: best.trackName,
                year: String(best.releaseDate || '').slice(0, 4),
                poster,
                genre: best.primaryGenreName || '',
                summary: String(best.shortDescription || best.longDescription || '').slice(0, 260)
              });
            }
          }
        } catch (_) {}

        return saveHit(null);
      })().finally(() => { tvMovieInflight.delete(key); });

      tvMovieInflight.set(key, job);
      return job;
    }

    // ─── LAN Peer Media Server: Catalog Publish, Peer Probe, Match, Stream & Transfer ───
    function tvTransferKey(peerId, fileId) {
      return String(peerId || '') + ':' + String(fileId || '');
    }

    function tvFindActiveDownloadForMatch(match) {
      if (!match || !match.peer || !match.item) return null;
      const k = tvTransferKey(match.peer.peerId, match.item.id);
      for (const d of activeDownloads.values()) {
        if (d.key === k) return d;
      }
      return null;
    }

    function tvMatchRemoteItem(item) {
      if (!item) return null;
      const onlinePeers = (lanState.peers || []).filter(p => p && p.online && Array.isArray(p.items) && p.items.length);
      if (!onlinePeers.length) return null;

      // Prefer a peer that is recorded as having played this file, then lowest latency.
      const preferredNames = new Set((item.devices || []).map(d => String(d).toLowerCase()));
      if (item.lastDevice) preferredNames.add(String(item.lastDevice).toLowerCase());
      const ordered = onlinePeers.slice().sort((a, b) => {
        const pa = preferredNames.has(String(a.deviceName || '').toLowerCase()) ? 0 : 1;
        const pb = preferredNames.has(String(b.deviceName || '').toLowerCase()) ? 0 : 1;
        return (pa - pb) || ((a.latencyMs || 9999) - (b.latencyMs || 9999));
      });

      const urlLow = String(item.url || '').toLowerCase();
      const fnameLow = String(item.fileName || '').toLowerCase();
      const showLow = String(item.show || '').toLowerCase();

      for (const peer of ordered) {
        if (urlLow) {
          const exact = peer.items.find(r => r && String(r.url || '').toLowerCase() === urlLow);
          if (exact) return { peer, item: exact };
        }
        if (fnameLow) {
          const byName = peer.items.find(r => r && String(r.fileName || '').toLowerCase() === fnameLow);
          if (byName) return { peer, item: byName };
        }
        if (showLow && item.season != null && item.episode != null) {
          const byEp = peer.items.find(r => r && String(r.show || '').toLowerCase() === showLow && Number(r.season) === Number(item.season) && Number(r.episode) === Number(item.episode));
          if (byEp) return { peer, item: byEp };
        }
      }
      return null;
    }

    async function tvPublishSelfCatalog(skipPresenceScan) {
      if (!window.deck || typeof window.deck.lanRegisterCatalog !== 'function') return null;
      try {
        let lib = tvCollectLocalLibrary({ includeRemotePeers: false });
        if (!skipPresenceScan && lib.allUrls.length) {
          await tvCheckPresenceBatch(lib.allUrls);
          lib = tvCollectLocalLibrary({ includeRemotePeers: false });
        }
        const entries = [];
        const pushIfHere = (it) => {
          if (!it || !it.url || !/^file:/i.test(it.url)) return;
          if (presenceCache.get(it.url.toLowerCase()) !== true) return;
          entries.push({
            url: it.url,
            title: it.cleanTitle || it.label || '',
            show: it.show || '',
            season: it.season,
            episode: it.episode,
            epTag: it.epTag || '',
            quality: it.quality || ''
          });
        };
        lib.shows.forEach(sh => sh.episodes.forEach(pushIfHere));
        lib.movies.forEach(pushIfHere);

        const reg = await window.deck.lanRegisterCatalog(entries);
        const self = (reg && reg.self) || (typeof window.deck.lanSelfInfo === 'function' ? await window.deck.lanSelfInfo() : null);
        if (self && self.peerId) {
          lanState.selfInfo = self;
          if (self.transfersDir) lanState.transfersDir = self.transfersDir;
          if (self.deviceName) currentDeviceName = String(self.deviceName).trim();
          const map = tvLanPeersRead();
          const prev = map[self.peerId];
          const nextIps = Array.isArray(self.ips) ? self.ips : [];
          const prevIps = (prev && Array.isArray(prev.ips)) ? prev.ips : [];
          const changed = !prev
            || prev.deleted
            || prev.deviceName !== self.deviceName
            || String(prev.arch || '') !== String(self.arch || '')
            || Number(prev.port) !== Number(self.port)
            || prev.token !== self.token
            || String(prev.accountTag || '') !== String(self.accountTag || '')
            || Number(prev.fileCount || 0) !== Number(self.fileCount || 0)
            || prevIps.join(',') !== nextIps.join(',');
          if (changed) {
            map[self.peerId] = {
              peerId: self.peerId,
              deviceName: self.deviceName,
              arch: self.arch || '',
              ips: nextIps,
              port: self.port,
              token: self.token,
              accountTag: self.accountTag || '',
              fileCount: Number(self.fileCount || 0),
              updatedAt: Date.now()
            };
            tvLanPeersWrite(map);
            tvRequestCloudSync(false);
          }
        }
        return self;
      } catch (_) {
        return null;
      }
    }

    async function tvProbeRemotePeers() {
      if (!window.deck || typeof window.deck.lanProbePeers !== 'function') return [];
      lanState.probing = true;
      if (typeof activeModalRender === 'function') activeModalRender();
      try {
        if (!lanState.selfInfo && typeof window.deck.lanSelfInfo === 'function') {
          const info = await window.deck.lanSelfInfo();
          if (info && info.peerId) {
            lanState.selfInfo = info;
            if (info.transfersDir) lanState.transfersDir = info.transfersDir;
          }
        }
        tvCleanLeakedTestPeers();
        const selfId = (lanState.selfInfo && lanState.selfInfo.peerId) || '';
        const peerMap = tvLanPeersRead();
        const remotePeers = Object.values(peerMap).filter(p => p && !p.deleted && p.peerId && p.peerId !== selfId);
        const res = await window.deck.lanProbePeers(remotePeers);
        if (res && res.self) {
          lanState.selfInfo = Object.assign({}, lanState.selfInfo || {}, res.self);
          if (Array.isArray(res.self.activeStreams)) lanState.hostStreams = res.self.activeStreams;
        }
        if (res && res.transfersDir) lanState.transfersDir = res.transfersDir;
        lanState.authRequired = !!(res && res.authRequired);
        lanState.peers = (res && Array.isArray(res.peers)) ? res.peers : [];
        lanState.lastProbedAt = Date.now();
        return lanState.peers;
      } catch (_) {
        return lanState.peers;
      } finally {
        lanState.probing = false;
        if (typeof activeModalRender === 'function') activeModalRender();
      }
    }

    function tvBuildStreamUrl(peer, remoteItem, sid) {
      const safeName = encodeURIComponent(remoteItem.fileName || 'video.mp4');
      const acct = peer.accountTag || (lanState.selfInfo && lanState.selfInfo.accountTag) || '';
      const selfName = currentDeviceName || (lanState.selfInfo && lanState.selfInfo.deviceName) || '';
      const selfPid = (lanState.selfInfo && lanState.selfInfo.peerId) || '';
      let q = '?token=' + encodeURIComponent(peer.token);
      if (acct) q += '&acct=' + encodeURIComponent(acct);
      if (selfName) q += '&client=' + encodeURIComponent(selfName);
      if (selfPid) q += '&clientId=' + encodeURIComponent(selfPid);
      if (sid) q += '&sid=' + encodeURIComponent(sid);
      q += '&kind=stream';
      return 'http://' + peer.ip + ':' + peer.port + '/lan/stream/' + encodeURIComponent(remoteItem.id) + '/' + safeName + q;
    }

    function tvSendStreamBye(origin) {
      if (!origin || !origin.byeUrl || origin._byeSent) return;
      origin._byeSent = true;
      try { fetch(origin.byeUrl, { mode: 'cors', cache: 'no-store' }).catch(() => {}); } catch (_) {}
    }

    function tvWatchClientStreamSlot(slotIdx, streamUrl, origin) {
      let sawVideo = false;
      let revokedNotified = false;
      let tries = 0;
      const onErr = async () => {
        if (revokedNotified) return;
        try {
          const r = await fetch(streamUrl, { method: 'HEAD', mode: 'cors', cache: 'no-store' });
          if (r && r.status === 403) {
            revokedNotified = true;
            const hostName = tvDeviceDisplayName(origin.peer.deviceName, origin.peer.peerId, origin.peer.arch);
            const msg = 'Stream stopped by host (' + hostName + ').';
            if (typeof deckToast === 'function') deckToast(msg, 'warn');
            else if (typeof errorLine !== 'undefined' && errorLine) errorLine.textContent = msg;
          }
        } catch (_) {}
      };
      const iv = setInterval(() => {
        tries++;
        const s = (typeof slots !== 'undefined' && slots[slotIdx]) ? slots[slotIdx] : null;
        if (!s || s.url !== streamUrl) {
          clearInterval(iv);
          if (sawVideo || tries > 5) tvSendStreamBye(origin);
          return;
        }
        if (!sawVideo) {
          const v = (typeof screens !== 'undefined' && screens[slotIdx]) ? screens[slotIdx].querySelector('video') : null;
          if (v) {
            sawVideo = true;
            v.addEventListener('error', onErr, { once: true });
          }
        }
      }, 1500);
    }

    function tvBuildLanThumbUrl(peer, remoteItem) {
      if (!peer || !remoteItem || !peer.ip || !peer.port || !remoteItem.id || !peer.token) return '';
      const acct = peer.accountTag || (lanState.selfInfo && lanState.selfInfo.accountTag) || '';
      return 'http://' + peer.ip + ':' + peer.port + '/lan/thumb/' + encodeURIComponent(remoteItem.id) + '.jpg' +
        '?token=' + encodeURIComponent(peer.token) + (acct ? ('&acct=' + encodeURIComponent(acct)) : '');
    }

    async function tvAttachRemoteSubtitle(slotIdx, streamUrl, peer, remoteItem) {
      if (!remoteItem || !Array.isArray(remoteItem.subs) || !remoteItem.subs.length) return;
      if (typeof subAttachText !== 'function') return;
      const sub = remoteItem.subs[0];
      if (!sub || !sub.name) return;
      const acct = peer.accountTag || (lanState.selfInfo && lanState.selfInfo.accountTag) || '';
      const subUrl = 'http://' + peer.ip + ':' + peer.port + '/lan/sub/' + encodeURIComponent(remoteItem.id) + '/' + encodeURIComponent(sub.name) +
        '?token=' + encodeURIComponent(peer.token) + (acct ? ('&acct=' + encodeURIComponent(acct)) : '');
      try {
        const resp = await fetch(subUrl, { mode: 'cors', cache: 'no-store' });
        if (!resp.ok) return;
        const text = await resp.text();
        if (!text || !text.trim()) return;
        // Wait briefly for the slot's <video> element to mount
        for (let attempt = 0; attempt < 25; attempt++) {
          const s = slots[slotIdx];
          if (!s || s.url !== streamUrl) return;
          const v = screens[slotIdx] && screens[slotIdx].querySelector('video');
          if (v) {
            subAttachText(slotIdx, text, sub.name, 'en', /\.vtt$/i.test(sub.name));
            return;
          }
          await new Promise(r => setTimeout(r, 200));
        }
      } catch (_) {}
    }

    function tvApplyResumeOnStream(slotIdx, streamUrl, posSec) {
      const target = Number(posSec) || 0;
      if (target < 10) return;
      let tries = 0;
      const iv = setInterval(() => {
        tries++;
        const s = slots[slotIdx];
        if (!s || s.url !== streamUrl || tries > 50) { clearInterval(iv); return; }
        const v = screens[slotIdx] && screens[slotIdx].querySelector('video');
        if (!v) return;
        const seekNow = () => {
          try {
            if (isFinite(v.duration) && target < v.duration - 5 && v.currentTime < 5) {
              v.currentTime = target;
            }
          } catch (_) {}
        };
        if (v.readyState >= 1) { seekNow(); clearInterval(iv); }
        else { v.addEventListener('loadedmetadata', seekNow, { once: true }); clearInterval(iv); }
      }, 200);
    }

    function tvLookupCachedThumb(showName, epTag, originUrl) {
      try {
        const sk = String(showName || '').trim().toLowerCase();
        if (sk) {
          const cache = tvCacheRead();
          const meta = cache[sk] && cache[sk].data;
          if (meta) {
            const epThumb = epTag && meta.episodes && meta.episodes[epTag] && meta.episodes[epTag].thumb;
            if (epThumb) return epThumb;
            if (meta.poster) return meta.poster;
          }
        }
      } catch (_) {}
      try {
        if (originUrl && typeof deckLocalThumb === 'function') {
          const lt = deckLocalThumb(originUrl);
          if (lt && /^data:image\/(?!svg\+xml)/i.test(lt)) return lt;
        }
      } catch (_) {}
      return '';
    }

    function tvSetLanStreamThumb(streamUrl, thumb, cleanTitle) {
      if (!streamUrl || !thumb) return;
      lanStreamThumbMap.set(streamUrl, thumb);
      const origin = lanStreamOriginMap.get(streamUrl);
      if (origin) origin.thumb = thumb;
      try { if (typeof dmSetMeta === 'function') dmSetMeta(streamUrl, { title: cleanTitle || (origin && origin.cleanTitle) || '', art: thumb }); } catch (_) {}
      try { if (typeof deckVinfoSet === 'function') deckVinfoSet(streamUrl, { title: cleanTitle || (origin && origin.cleanTitle) || '', thumb }); } catch (_) {}
      try { window.dispatchEvent(new CustomEvent('deck-media-info', { detail: { url: streamUrl, thumb } })); } catch (_) {}
    }

    function tvStartLanStream(item, match, closeCb, targetSlot) {
      if (!match || !match.peer || !match.item) return false;
      const sid = 'st-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      const streamUrl = tvBuildStreamUrl(match.peer, match.item, sid);
      const acct = match.peer.accountTag || (lanState.selfInfo && lanState.selfInfo.accountTag) || '';
      const byeUrl = 'http://' + match.peer.ip + ':' + match.peer.port + '/lan/stream-bye?sid=' + encodeURIComponent(sid) +
        '&token=' + encodeURIComponent(match.peer.token) + (acct ? ('&acct=' + encodeURIComponent(acct)) : '');
      const slotIdx = typeof targetSlot === 'number' ? targetSlot : activeSlot;
      const cleanTitle = (item && item.cleanTitle) || match.item.title || match.item.fileName || 'LAN Stream';
      const showName = (item && item.show) || match.item.show || '';
      const season = (item && item.season != null) ? item.season : match.item.season;
      const episode = (item && item.episode != null) ? item.episode : match.item.episode;
      const epTag = (item && item.epTag) || match.item.epTag || (season != null && episode != null ? ('S' + String(season).padStart(2, '0') + 'E' + String(episode).padStart(2, '0')) : '');
      const originUrl = (item && item.url) || match.item.url || '';
      const initialThumb = tvLookupCachedThumb(showName, epTag, originUrl) || tvBuildLanThumbUrl(match.peer, match.item);

      const originObj = {
        sid,
        byeUrl,
        originUrl,
        peer: match.peer,
        remoteItem: match.item,
        cleanTitle,
        show: showName,
        season,
        episode,
        epTag,
        thumb: initialThumb
      };
      lanStreamOriginMap.set(streamUrl, originObj);
      if (initialThumb) lanStreamThumbMap.set(streamUrl, initialThumb);
      try {
        if (typeof dmSetMeta === 'function') dmSetMeta(streamUrl, initialThumb ? { title: cleanTitle, art: initialThumb } : { title: cleanTitle });
      } catch (_) {}
      try {
        if (typeof deckVinfoSet === 'function') deckVinfoSet(streamUrl, initialThumb ? { title: cleanTitle, thumb: initialThumb } : { title: cleanTitle });
      } catch (_) {}
      if (!initialThumb && showName) {
        tvFetchMeta(showName).then((meta) => {
          if (!meta) return;
          const th = (epTag && meta.episodes && meta.episodes[epTag] && meta.episodes[epTag].thumb) || meta.poster || '';
          if (th) tvSetLanStreamThumb(streamUrl, th, cleanTitle);
        }).catch(() => {});
      }
      loadUrl(streamUrl, slotIdx);
      tvWatchClientStreamSlot(slotIdx, streamUrl, originObj);
      if (item && item.pos > 10 && !item.watched) {
        tvApplyResumeOnStream(slotIdx, streamUrl, item.pos);
      }
      tvAttachRemoteSubtitle(slotIdx, streamUrl, match.peer, match.item);
      if (typeof deckToast === 'function') {
        deckToast('Streaming ' + cleanTitle + ' from ' + tvDeviceDisplayName(match.peer.deviceName, match.peer.peerId), 'ok');
      }
      if (typeof closeCb === 'function') closeCb();
      return true;
    }

    function tvRegisterDownloadedLocalFile(originItem, destUrl) {
      if (!destUrl || !/^file:/i.test(destUrl)) return;
      const lowDest = destUrl.toLowerCase();
      presenceCache.set(lowDest, true);
      if (originItem && originItem.url) {
        downloadedLocalMap.set(String(originItem.url).toLowerCase(), destUrl);
      }
      tvRecordDeviceForUrl(destUrl, { deviceName: currentDeviceName });
      // Register in deck_resume_v1 (copying watch progress from origin item) so TV & Local Library
      // always remembers the downloaded file across restarts even if not in ytQueue.
      try {
        const resKey = 'deck_resume_v1';
        const map = JSON.parse(localStorage.getItem(resKey) || '{}') || {};
        const prev = (originItem && originItem.url && map[originItem.url]) ? map[originItem.url] : null;
        map[destUrl] = {
          u: destUrl,
          t: (prev && Number(prev.t)) || (originItem && Number(originItem.pos)) || 0,
          dur: (prev && Number(prev.dur)) || (originItem && Number(originItem.dur)) || 0,
          label: (originItem && (originItem.cleanTitle || originItem.label)) || '',
          at: Date.now()
        };
        localStorage.setItem(resKey, JSON.stringify(map));
      } catch (_) {}
      // Carry over watched state from the remote origin entry onto the new local file URL.
      try {
        if (originItem && originItem.watched && typeof deckWatchMarkDone === 'function') {
          deckWatchMarkDone(destUrl, originItem.cleanTitle || originItem.label || '');
        }
      } catch (_) {}
      // Re-publish our catalog so the other PC knows this PC now has it too.
      tvPublishSelfCatalog(true).catch(() => {});
    }

    function tvUpdateDownloadRowDom(transferId) {
      if (!activeModalRoot || !activeModalRoot.isConnected) return;
      const dl = activeDownloads.get(transferId);
      if (!dl) return;
      const wraps = activeModalRoot.querySelectorAll('[data-lan-dl="' + CSS.escape(dl.key) + '"]');
      if (!wraps.length) return;
      wraps.forEach((w) => {
        const bar = w.querySelector('.tv-dl-fill');
        const txt = w.querySelector('.tv-dl-txt');
        if (bar) bar.style.width = Math.max(0, Math.min(100, Number(dl.pct) || 0)) + '%';
        if (txt) {
          const parts = [(Number(dl.pct) || 0) + '%'];
          const spd = tvFmtSpeed(dl.speedBps);
          const eta = tvFmtEta(dl.etaSec);
          if (spd) parts.push(spd);
          if (eta) parts.push(eta);
          txt.textContent = parts.join(' · ');
        }
      });
      if (typeof activeModalRoot._updateBatchBar === 'function') activeModalRoot._updateBatchBar();
    }

    async function tvStartLanDownload(item, match) {
      if (!match || !match.peer || !match.item) return;
      if (!window.deck || typeof window.deck.lanDownloadStart !== 'function') return;
      const key = tvTransferKey(match.peer.peerId, match.item.id);
      const existing = tvFindActiveDownloadForMatch(match);
      if (existing && (existing.status === 'downloading' || existing.status === 'starting')) return;

      const transferId = 'dl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const cleanTitle = (item && item.cleanTitle) || match.item.title || match.item.fileName;
      activeDownloads.set(transferId, {
        transferId,
        key,
        originItem: item,
        fileId: match.item.id,
        fileName: match.item.fileName,
        title: cleanTitle,
        peerName: match.peer.deviceName || 'other PC',
        status: 'starting',
        pct: 0,
        speedBps: 0,
        etaSec: 0,
        received: 0,
        total: match.item.size || 0,
        error: '',
        destUrl: ''
      });
      if (typeof activeModalRender === 'function') activeModalRender();

      try {
        const res = await window.deck.lanDownloadStart({
          transferId,
          baseUrl: match.peer.baseUrl || ('http://' + match.peer.ip + ':' + match.peer.port),
          ip: match.peer.ip,
          port: match.peer.port,
          token: match.peer.token,
          fileId: match.item.id,
          fileName: match.item.fileName,
          show: (item && item.show) || match.item.show || '',
          season: (item && item.season != null) ? item.season : match.item.season,
          subs: match.item.subs || [],
          size: match.item.size || 0
        });
        if (!res || !res.ok) {
          const cur = activeDownloads.get(transferId);
          if (cur && cur.status !== 'cancelled') {
            cur.status = (res && res.cancelled) ? 'cancelled' : 'error';
            cur.error = (res && res.error) || 'Transfer failed';
            if (cur.status === 'cancelled') activeDownloads.delete(transferId);
            if (typeof activeModalRender === 'function') activeModalRender();
          }
          if (res && !res.cancelled && typeof deckToast === 'function') {
            deckToast('Download paused: ' + (res.error || 'connection lost') + '. Click Resume to continue.', 'warn');
          }
        }
      } catch (err) {
        const cur = activeDownloads.get(transferId);
        if (cur) {
          cur.status = 'error';
          cur.error = String((err && err.message) || err);
        }
        if (typeof activeModalRender === 'function') activeModalRender();
      }
    }

    async function tvCancelLanDownload(transferId) {
      const cur = activeDownloads.get(transferId);
      if (cur) cur.status = 'cancelled';
      try {
        if (window.deck && typeof window.deck.lanDownloadCancel === 'function') {
          await window.deck.lanDownloadCancel(transferId);
        }
      } catch (_) {}
      activeDownloads.delete(transferId);
      if (typeof activeModalRender === 'function') activeModalRender();
      if (typeof deckToast === 'function') deckToast('Transfer cancelled.', 'info');
    }

    if (window.deck && typeof window.deck.onLanDownloadProgress === 'function') {
      window.deck.onLanDownloadProgress((ev) => {
        if (!ev || !ev.transferId) return;
        const cur = activeDownloads.get(ev.transferId);
        if (!cur) return;
        Object.assign(cur, ev);
        if (ev.status === 'downloading') {
          tvUpdateDownloadRowDom(ev.transferId);
        } else if (ev.status === 'done') {
          if (ev.destUrl) tvRegisterDownloadedLocalFile(cur.originItem, ev.destUrl);
          activeDownloads.delete(ev.transferId);
          if (typeof deckToast === 'function') {
            const subCount = Array.isArray(ev.subsDownloaded) ? ev.subsDownloaded.length : (Number(ev.subsDownloaded) || 0);
            const subNote = subCount ? (' + ' + subCount + ' subtitle' + (subCount > 1 ? 's' : '')) : '';
            deckToast('Saved ' + cur.title + subNote + ' to this PC.', 'ok');
          }
          if (typeof activeModalRender === 'function') activeModalRender();
        } else if (ev.status === 'cancelled') {
          activeDownloads.delete(ev.transferId);
          if (typeof activeModalRender === 'function') activeModalRender();
        } else if (ev.status === 'error') {
          if (typeof activeModalRender === 'function') activeModalRender();
        }
      });
    }

    function tvCollectLocalLibrary(opts) {
      const includeRemotePeers = !(opts && opts.includeRemotePeers === false);
      const seen = new Map();
      const snap = typeof deckWatchSnapshot === 'function' ? deckWatchSnapshot() : null;
      const resume = typeof loadResumeMap === 'function' ? (loadResumeMap() || {}) : {};
      const devMap = tvDevMapRead();

      const addEntry = (url, label, extra) => {
        if (!url || !/^file:/i.test(String(url))) return;
        const normUrl = String(url);
        const ck = normUrl.toLowerCase();
        // If this remote URL was already downloaded locally in this session, prefer the local copy.
        const swappedLocal = downloadedLocalMap.get(ck);
        const effUrl = swappedLocal || normUrl;
        const effKey = effUrl.toLowerCase();
        if (seen.has(effKey)) return;
        const parsed = deckParseLocalMedia(label || '', effUrl);
        let watched = false, pct = 0, dur = 0, pos = 0;
        try {
          const w = typeof deckWatchInfo === 'function' ? deckWatchInfo(effUrl, snap) : null;
          if (w) { watched = !!w.done; pct = w.pct || 0; dur = w.dur || 0; pos = w.max || 0; }
        } catch (_) {}
        try {
          const r = resume[effUrl] || resume[normUrl];
          if (r && r.dur) {
            dur = dur || r.dur;
            pos = Math.max(pos, r.t || 0);
            pct = Math.max(pct, Math.round((r.t / r.dur) * 100));
          }
        } catch (_) {}
        const rec = devMap[effKey] || devMap[ck] || null;
        const devices = rec && Array.isArray(rec.devices) ? rec.devices.filter(Boolean) : [];
        if (extra && extra.peerDeviceName && !devices.includes(extra.peerDeviceName)) devices.push(extra.peerDeviceName);
        const lastDevice = (rec && rec.lastDevice) || (extra && extra.peerDeviceName) || devices[0] || '';
        const presentHere = presenceCache.has(effKey) ? presenceCache.get(effKey) : (extra && extra.presentHere === false ? false : null);
        const item = { url: effUrl, label: label || '', ...parsed, watched, pct, dur, pos, devices, lastDevice, presentHere, remoteMatch: null };
        if (includeRemotePeers && presentHere !== true) {
          item.remoteMatch = (extra && extra.remoteMatch) || tvMatchRemoteItem(item);
        }
        seen.set(effKey, item);
      };

      try { (ytQueue || []).forEach(q => q && addEntry(q.url, q.label)); } catch (_) {}
      try { (watchLater || []).forEach(w => w && addEntry(w.url, w.label)); } catch (_) {}
      try { (recent || []).forEach(r => r && addEntry(r.url, r.label)); } catch (_) {}
      try {
        Object.entries(resume).forEach(([k, r]) => {
          const u = (r && r.u) || (/^file:/i.test(k) ? k : '');
          if (u) addEntry(u, r && r.label);
        });
      } catch (_) {}

      // Also include files advertised by online LAN peers that this PC hasn't tracked yet.
      if (includeRemotePeers) {
        const seenByShowEp = new Set();
        const seenByFname = new Set();
        for (const it of seen.values()) {
          if (it.fileName) seenByFname.add(it.fileName.toLowerCase());
          if (it.show && it.season != null && it.episode != null) {
            seenByShowEp.add(it.show.toLowerCase() + '|' + it.season + '|' + it.episode);
          }
        }
        for (const peer of (lanState.peers || [])) {
          if (!peer || !peer.online || !Array.isArray(peer.items)) continue;
          for (const ri of peer.items) {
            if (!ri || !ri.url) continue;
            const rk = String(ri.url).toLowerCase();
            if (seen.has(rk)) continue;
            if (ri.fileName && seenByFname.has(String(ri.fileName).toLowerCase())) continue;
            if (ri.show && ri.season != null && ri.episode != null) {
              const epK = String(ri.show).toLowerCase() + '|' + ri.season + '|' + ri.episode;
              if (seenByShowEp.has(epK)) continue;
            }
            addEntry(ri.url, ri.title || ri.fileName, {
              presentHere: false,
              peerDeviceName: peer.deviceName,
              remoteMatch: { peer, item: ri }
            });
          }
        }
      }

      // Deduplicate: if a downloaded/copied local copy exists on THIS PC for the same
      // filename or same (show, season, episode) as an older missing-here path (e.g. from another PC's drive letter),
      // fold the missing entry's watch progress & device list into the local copy so there are never duplicate rows.
      const localByFname = new Map();
      const localByShowEp = new Map();
      for (const it of seen.values()) {
        if (it.presentHere !== true) continue;
        if (it.fileName) localByFname.set(it.fileName.toLowerCase(), it);
        if (it.show && it.season != null && it.episode != null) {
          localByShowEp.set(it.show.toLowerCase() + '|' + it.season + '|' + it.episode, it);
        }
      }
      for (const [ck, it] of Array.from(seen.entries())) {
        if (it.presentHere !== false) continue;
        const localHit = (it.fileName && localByFname.get(it.fileName.toLowerCase()))
          || (it.show && it.season != null && it.episode != null && localByShowEp.get(it.show.toLowerCase() + '|' + it.season + '|' + it.episode));
        if (localHit && localHit !== it) {
          localHit.devices = Array.from(new Set([...(localHit.devices || []), ...(it.devices || [])].filter(Boolean)));
          localHit.watched = !!(localHit.watched || it.watched);
          localHit.pos = Math.max(Number(localHit.pos) || 0, Number(it.pos) || 0);
          localHit.dur = Number(localHit.dur) || Number(it.dur) || 0;
          localHit.pct = Math.max(Number(localHit.pct) || 0, Number(it.pct) || 0);
          seen.delete(ck);
        }
      }

      const showsMap = new Map();
      const movies = [];
      for (const item of seen.values()) {
        if (item.isEpisode && item.show) {
          const sk = item.show.toLowerCase();
          if (!showsMap.has(sk)) {
            showsMap.set(sk, { key: sk, name: item.show, year: item.year || '', seasons: new Map(), episodes: [] });
          }
          const sh = showsMap.get(sk);
          if (!sh.year && item.year) sh.year = item.year;
          const sNum = item.season != null ? item.season : 1;
          if (!sh.seasons.has(sNum)) sh.seasons.set(sNum, []);
          sh.seasons.get(sNum).push(item);
          sh.episodes.push(item);
        } else {
          movies.push(item);
        }
      }

      const consolidatedShows = tvConsolidateShowGroups(Array.from(showsMap.values()), tvCacheRead());
      const shows = consolidatedShows.map((sh) => {
        sh.episodes.sort((a, b) => ((a.season || 0) - (b.season || 0)) || ((a.episode || 0) - (b.episode || 0)) || a.cleanTitle.localeCompare(b.cleanTitle));
        sh.seasons.forEach((arr) => arr.sort((a, b) => ((a.episode || 0) - (b.episode || 0)) || a.cleanTitle.localeCompare(b.cleanTitle)));
        const watchedCount = sh.episodes.filter(e => e.watched).length;
        const presentCount = sh.episodes.filter(e => e.presentHere === true).length;
        const streamableCount = sh.episodes.filter(e => e.presentHere !== true && !!e.remoteMatch).length;
        const streamPeers = Array.from(new Set(sh.episodes.map(e => e.remoteMatch && e.remoteMatch.peer && e.remoteMatch.peer.deviceName).filter(Boolean)));
        const checkedCount = sh.episodes.filter(e => e.presentHere !== null).length;
        const allDevices = Array.from(new Set(sh.episodes.flatMap(e => e.devices || []).filter(Boolean)));
        const otherDevices = allDevices.filter(d => d !== currentDeviceName);
        const playable = sh.episodes.filter(e => e.presentHere !== false || !!e.remoteMatch);
        const pool = playable.length ? playable : sh.episodes;
        const inProgress = pool.find(e => !e.watched && e.pct > 0);
        const nextEp = inProgress || pool.find(e => !e.watched) || pool[0];
        return { ...sh, watchedCount, totalCount: sh.episodes.length, presentCount, streamableCount, streamPeers, checkedCount, allDevices, otherDevices, nextEp };
      }).sort((a, b) => ((b.presentCount > 0) - (a.presentCount > 0)) || ((b.streamableCount > 0) - (a.streamableCount > 0)) || (b.totalCount - a.totalCount) || a.name.localeCompare(b.name));

      movies.sort((a, b) => ((b.presentHere !== false) - (a.presentHere !== false)) || ((!!b.remoteMatch) - (!!a.remoteMatch)) || a.cleanTitle.localeCompare(b.cleanTitle));
      return { shows, movies, total: seen.size, allUrls: Array.from(seen.values()).filter(x => !x.remoteMatch || presenceCache.has(x.url.toLowerCase())).map(x => x.url) };
    }

    function tvFindNextEpisode(currentUrl) {
      if (!currentUrl) return null;
      const origin = lanStreamOriginMap.get(String(currentUrl));
      const lookupUrl = origin ? origin.originUrl : String(currentUrl);
      if (!lookupUrl || !/^file:/i.test(lookupUrl)) return null;
      const lib = tvCollectLocalLibrary();
      const low = lookupUrl.toLowerCase();
      for (const sh of lib.shows) {
        const idx = sh.episodes.findIndex(e => e.url.toLowerCase() === low);
        if (idx >= 0) {
          for (let j = idx + 1; j < sh.episodes.length; j++) {
            const cand = sh.episodes[j];
            if (cand.presentHere !== false || cand.remoteMatch) {
              return { show: sh, episode: cand };
            }
          }
        }
      }
      return null;
    }

    function tvOpenModal(initialShowKey) {
      const existing = document.getElementById('tvLibraryModal');
      if (existing) existing.remove();

      const bd = document.createElement('div');
      bd.className = 'modal-backdrop open tv-lib-backdrop';
      bd.id = 'tvLibraryModal';
      bd.innerHTML =
        '<div class="modal tv-lib-modal" role="dialog" aria-modal="true" aria-label="TV and Local Media Library" tabindex="-1">' +
          '<div class="tv-lib-head deck-dialog-header">' +
            '<div class="tv-lib-title">' + (typeof deckIcon === 'function' ? deckIcon('tvSeries') : '') + '<h2>TV &amp; Local Library</h2><span class="tv-lib-stats" id="tvLibStats"></span></div>' +
            '<input type="search" id="tvLibSearch" class="tv-lib-search" aria-label="Filter shows, episodes, and movies" placeholder="Filter shows, episodes, movies…" autocomplete="off">' +
            '<button type="button" class="tv-lib-filter" id="tvLibHereOnly" aria-pressed="false" title="Show only files saved on this device" data-keep-action-label="">This device only</button>' +
            '<button type="button" class="tv-lib-add" id="tvLibAddBtn" data-keep-action-label="">Add local files</button>' +
            '<button type="button" class="modal-x" id="tvLibClose" data-modal-x="" aria-label="Close" title="Close (Esc)">×</button>' +
          '</div>' +
          '<div class="tv-lan-bar" id="tvLanBar" hidden></div>' +
          '<div class="tv-lib-body" id="tvLibBody"></div>' +
        '</div>';
      document.body.appendChild(bd);

      let activityPollT = 0;
      const close = () => {
        tvCloseCtxMenu();
        if (activityPollT) { clearInterval(activityPollT); activityPollT = 0; }
        if (activeModalRoot === bd) { activeModalRoot = null; activeModalRender = null; activeLanBarRender = null; }
        bd.remove();
      };
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
      bd.querySelector('#tvLibClose').addEventListener('click', close);
      bd.querySelector('#tvLibAddBtn').addEventListener('click', () => {
        const fi = document.getElementById('fileInput');
        if (fi) fi.click();
      });
      const onKey = (e) => {
        if (!bd.isConnected) { document.removeEventListener('keydown', onKey, true); return; }
        if (e.key === 'Escape') {
          if (activeCtxMenu && activeCtxMenu.isConnected) {
            e.preventDefault(); e.stopPropagation(); tvCloseCtxMenu(); return;
          }
          if (editingDeviceTarget) {
            e.preventDefault(); e.stopPropagation(); editingDeviceTarget = null; renderLanBar(); return;
          }
          e.preventDefault(); e.stopPropagation(); close();
        }
      };
      document.addEventListener('keydown', onKey, true);

      let selectedShow = initialShowKey || '';
      let selectedSeason = null;
      let filterQ = '';
      let hereOnly = false;
      let editingDeviceTarget = null; // { kind: 'self' | 'peer', peerId, rawName, value }
      const metaCache = tvCacheRead();

      const body = bd.querySelector('#tvLibBody');
      const lanBar = bd.querySelector('#tvLanBar');
      const statsEl = bd.querySelector('#tvLibStats');
      const searchEl = bd.querySelector('#tvLibSearch');
      const hereOnlyBtn = bd.querySelector('#tvLibHereOnly');
      searchEl.addEventListener('input', () => { filterQ = searchEl.value.trim().toLowerCase(); render(); });
      hereOnlyBtn.addEventListener('click', () => {
        hereOnly = !hereOnly;
        hereOnlyBtn.classList.toggle('on', hereOnly);
        hereOnlyBtn.setAttribute('aria-pressed', String(hereOnly));
        render();
      });

      function missingNotice(item) {
        const others = (item.devices || []).filter(d => d !== currentDeviceName).map(d => tvDeviceDisplayName(d));
        const where = others.length ? others.join(', ') : (item.lastDevice && item.lastDevice !== currentDeviceName ? tvDeviceDisplayName(item.lastDevice) : '');
        const signedOut = !!(lanState.selfInfo && lanState.selfInfo.requireSyncAccount && !lanState.selfInfo.accountSignedIn);
        const msg = signedOut
          ? 'Sign in to Cloud Sync (click Sign in above) to stream or save files from your other PCs.'
          : (where
            ? ('Not on ' + (currentDeviceName || 'this PC') + ' — open Deck on ' + where + ' signed into the same Cloud Sync account on the same Wi-Fi (or Tailscale), then click Refresh above.')
            : ('File not found on ' + (currentDeviceName || 'this PC') + '. If it is on another PC, open Deck there and click Refresh.'));
        if (typeof deckToast === 'function') deckToast(msg, 'warn');
        else if (typeof errorLine !== 'undefined' && errorLine) errorLine.textContent = msg;
      }

      function deviceTagHtml(item) {
        if (item.presentHere === false && item.remoteMatch) {
          const pn = tvDeviceDisplayName(item.remoteMatch.peer.deviceName, item.remoteMatch.peer.peerId, item.remoteMatch.peer.arch);
          const sz = item.remoteMatch.item.size ? (' · ' + tvFmtBytes(item.remoteMatch.item.size)) : '';
          return '<span class="tv-dev-badge streamable" title="Online on ' + escHtml(pn) + ' — ready to stream or save">' + escHtml('Online on ' + pn + sz) + '</span>';
        }
        if (item.presentHere === false) {
          const others = (item.devices || []).filter(d => d !== currentDeviceName).map(d => tvDeviceDisplayName(d));
          const lbl = others.length ? ('On ' + others[0] + ' (offline)') : (item.lastDevice && item.lastDevice !== currentDeviceName ? ('On ' + tvDeviceDisplayName(item.lastDevice) + ' (offline)') : 'Not on this PC');
          return '<span class="tv-dev-badge missing" title="File is not on ' + escHtml(currentDeviceName || 'this PC') + '">' + escHtml(lbl) + '</span>';
        }
        if (item.presentHere === true) {
          const others = (item.devices || []).filter(d => d !== currentDeviceName).map(d => tvDeviceDisplayName(d));
          const lbl = others.length ? ('On this PC · also ' + others[0]) : (currentDeviceName ? ('On ' + currentDeviceName) : 'On this PC');
          return '<span class="tv-dev-badge here" title="Verified present on disk">' + escHtml(lbl) + '</span>';
        }
        return '';
      }

      function renderLanBar() {
        const self = lanState.selfInfo;
        const signedOut = !!(lanState.authRequired || (self && self.requireSyncAccount && !self.accountSignedIn));
        const peers = lanState.peers || [];
        const hostStreams = Array.isArray(lanState.hostStreams) ? lanState.hostStreams : [];
        lanBar.hidden = false;

        const rawSelfName = currentDeviceName || (self && self.deviceName) || 'This PC';
        const hasSameNamePeer = peers.some(p => p && String(p.deviceName || '').toLowerCase() === rawSelfName.toLowerCase());
        const selfArchTag = self && self.arch ? (String(self.arch).toLowerCase() === 'arm64' ? 'ARM64' : String(self.arch)) : '';
        const selfName = (hasSameNamePeer && selfArchTag) ? (rawSelfName + ' (' + selfArchTag + ')') : rawSelfName;
        const onlinePeers = peers.filter(p => p && p.online);
        const activeCount = 1 + onlinePeers.length;
        const activeSummaryHtml = !signedOut
          ? '<span class="tv-peer-pill active-count" title="Currently active devices on your LAN (' + activeCount + ' online)">' +
              '<i class="tv-peer-dot"></i><b>' + activeCount + ' active</b>' +
            '</span>'
          : '';
        const selfHostingTag = hostStreams.length
          ? '<span class="tv-hosting-tag" title="This PC is actively hosting ' + hostStreams.length + ' stream' + (hostStreams.length === 1 ? '' : 's') + '">Hosting ' + hostStreams.length + '</span>'
          : '';
        const isEditingSelf = editingDeviceTarget && editingDeviceTarget.kind === 'self';
        const selfChipHtml = isEditingSelf
          ? '<form class="tv-rename-form" id="tvRenameForm">' +
              '<input type="text" class="tv-rename-input" id="tvRenameInput" maxlength="40" placeholder="This PC name…" value="' + escHtml(editingDeviceTarget.value) + '">' +
              '<button type="submit" class="tv-lan-btn primary" data-keep-action-label="">Save</button>' +
              '<button type="button" class="tv-lan-btn" id="tvRenameCancel" data-keep-action-label="">Cancel</button>' +
            '</form>'
          : '<span class="tv-peer-pill self' + (hostStreams.length ? ' is-hosting' : '') + '" title="This PC\'s name shown to your other devices (click ✎ to rename)">' +
              '<i class="tv-peer-dot"></i><small>This PC:</small><b>' + escHtml(selfName) + '</b>' + selfHostingTag +
              '<button type="button" class="tv-rename-btn" id="tvRenameSelfBtn" title="Rename this device" aria-label="Rename this device" data-no-action-icon="">✎</button>' +
            '</span>';

        let middleHtml = '';
        if (signedOut) {
          middleHtml =
            '<span class="tv-peer-pill locked">' +
              '<b>Sign in to Cloud Sync</b><small>Stream &amp; transfer uses your Cloud Sync account to authenticate devices</small>' +
            '</span>' +
            '<button type="button" class="tv-lan-btn primary" id="tvLanSignInBtn" data-no-action-icon="" data-keep-action-label="">Sign in…</button>';
        } else {
          const acctChip = (self && self.accountEmail)
            ? '<span class="tv-peer-pill acct" title="Authenticated via your Cloud Sync account (' + escHtml(self.accountEmail) + ')">' +
                '<small>Synced as</small><b>' + escHtml(self.accountEmail) + '</b>' +
              '</span>'
            : '';
          const chipsHtml = peers.map((p, idx) => {
            const dispName = tvDeviceDisplayName(p.deviceName, p.peerId, p.arch);
            const isEditingPeer = editingDeviceTarget && editingDeviceTarget.kind === 'peer' && editingDeviceTarget.peerId === (p.peerId || p.deviceName);
            if (isEditingPeer) {
              return '<form class="tv-rename-form" id="tvRenameForm">' +
                '<input type="text" class="tv-rename-input" id="tvRenameInput" maxlength="40" placeholder="Device nickname…" value="' + escHtml(editingDeviceTarget.value) + '">' +
                '<button type="submit" class="tv-lan-btn primary" data-keep-action-label="">Save</button>' +
                '<button type="button" class="tv-lan-btn" id="tvRenameCancel" data-keep-action-label="">Cancel</button>' +
              '</form>';
            }
            const renameBtn = '<button type="button" class="tv-rename-btn" data-rename-peer="' + idx + '" title="Rename ' + escHtml(dispName) + '" aria-label="Rename ' + escHtml(dispName) + '" data-no-action-icon="">✎</button>';
            const removeBtn = !p.online && !p.unpaired
              ? '<button type="button" class="tv-remove-peer-btn" data-remove-peer="' + escHtml(p.peerId || '') + '" title="Remove ' + escHtml(dispName) + ' from synced devices" aria-label="Remove ' + escHtml(dispName) + '" data-no-action-icon="">×</button>'
              : '';
            if (p.online) {
              const pStreams = Array.isArray(p.activeStreams) ? p.activeStreams : [];
              const pHostTag = pStreams.length
                ? '<span class="tv-hosting-tag" title="Hosting ' + pStreams.length + ' active stream' + (pStreams.length === 1 ? '' : 's') + '">Hosting ' + pStreams.length + '</span>'
                : '';
              return '<span class="tv-peer-pill online' + (pStreams.length ? ' is-hosting' : '') + '" title="Active on LAN (' + escHtml(p.ip || '') + ' · ' + (p.latencyMs || 1) + ' ms)">' +
                '<i class="tv-peer-dot"></i><b>' + escHtml(dispName) + '</b>' +
                '<small>' + (p.fileCount || (p.items ? p.items.length : 0)) + ' files · ' + (p.latencyMs || 1) + ' ms</small>' +
                pHostTag + renameBtn +
              '</span>';
            }
            if (p.unpaired) {
              return '<span class="tv-peer-pill unpaired" title="Found on Wi-Fi — click Refresh to sync both devices on the same Cloud Sync account">' +
                '<i class="tv-peer-dot"></i><b>' + escHtml(dispName) + '</b>' +
                '<small>Found on Wi-Fi · syncing…</small>' +
                renameBtn +
              '</span>';
            }
            return '<span class="tv-peer-pill offline" title="Open Deck on ' + escHtml(dispName) + ' on the same Wi-Fi or Tailscale, then click Refresh (or × to remove old device)">' +
              '<i class="tv-peer-dot"></i><b>' + escHtml(dispName) + '</b>' +
              '<small>Offline</small>' +
              renameBtn + removeBtn +
            '</span>';
          }).join('');
          middleHtml = activeSummaryHtml + acctChip + (chipsHtml || (lanState.probing ? '<span class="tv-peer-pill checking">Checking your other devices…</span>' : '<span class="tv-peer-pill offline"><small>No other devices synced yet</small></span>'));
        }

        // Collect all live streaming / hosting activity across This PC (host) and online peers
        const allStreams = [];
        const seenStreamIds = new Set();
        const pushStream = (st, isLocalHost, peerObj) => {
          if (!st || !st.id || seenStreamIds.has(st.id)) return;
          seenStreamIds.add(st.id);
          const hostName = isLocalHost
            ? selfName
            : tvDeviceDisplayName((peerObj && peerObj.deviceName) || st.hostDeviceName || 'Host PC', (peerObj && peerObj.peerId) || st.hostPeerId, peerObj && peerObj.arch);
          const clientPeerMatch = st.clientPeerId ? peers.find(x => x && x.peerId === st.clientPeerId) : null;
          const clientIsSelf = !!(self && self.peerId && st.clientPeerId && self.peerId === st.clientPeerId);
          const clientName = clientIsSelf
            ? (selfName + ' (this PC)')
            : tvDeviceDisplayName(st.clientName || (clientPeerMatch && clientPeerMatch.deviceName) || st.clientIp || 'Other device', st.clientPeerId, clientPeerMatch && clientPeerMatch.arch);
          const mediaLabel = st.show && st.epTag ? (st.show + ' · ' + st.epTag) : (st.title || st.fileName || 'Local video');
          allStreams.push({
            id: st.id,
            isLocalHost,
            hostName,
            clientName,
            mediaLabel,
            kind: st.kind === 'download' ? 'Transfer' : 'Streaming',
            bytesSent: Number(st.bytesSent) || 0,
            elapsedMs: st.startedAt ? Math.max(0, Date.now() - st.startedAt) : 0
          });
        };
        hostStreams.forEach(st => pushStream(st, true, null));
        onlinePeers.forEach(p => {
          if (Array.isArray(p.activeStreams)) p.activeStreams.forEach(st => pushStream(st, false, p));
        });

        const localHostCount = allStreams.filter(s => s.isLocalHost).length;
        const activityHtml = allStreams.length
          ? '<div class="tv-lan-activity" id="tvLanActivity">' +
              '<div class="tv-lan-act-head">' +
                '<span class="tv-lan-act-title"><i class="tv-stream-dot"></i>Active host streams (' + allStreams.length + ')</span>' +
                (localHostCount > 1 ? '<button type="button" class="tv-stream-stop-btn" id="tvLanStopAllBtn" data-no-action-icon="" data-keep-action-label="">Stop all (' + localHostCount + ')</button>' : '') +
              '</div>' +
              '<div class="tv-lan-act-list">' +
                allStreams.map((st) => {
                  const metaParts = [st.kind];
                  if (st.elapsedMs >= 1000) metaParts.push(tvFmtDurationShort(st.elapsedMs));
                  if (st.bytesSent > 0) metaParts.push(tvFmtBytes(st.bytesSent) + ' sent');
                  const ctrlHtml = st.isLocalHost
                    ? '<button type="button" class="tv-stream-stop-btn" data-stop-stream="' + escHtml(st.id) + '" title="Turn off this stream sent to ' + escHtml(st.clientName) + '" data-no-action-icon="" data-keep-action-label="">Stop stream</button>'
                    : '<span class="tv-stream-readonly" title="Hosted by ' + escHtml(st.hostName) + ' — only the host computer can stop this stream">Hosted by ' + escHtml(st.hostName) + '</span>';
                  return '<div class="tv-stream-row' + (st.isLocalHost ? ' is-host' : '') + '">' +
                    '<div class="tv-stream-info">' +
                      '<span class="tv-stream-route"><b>' + escHtml(st.hostName) + '</b><span class="tv-stream-arrow">→</span><b>' + escHtml(st.clientName) + '</b></span>' +
                      '<span class="tv-stream-media" title="' + escHtml(st.mediaLabel) + '">' + escHtml(st.mediaLabel) + '</span>' +
                      '<span class="tv-stream-meta">' + escHtml(metaParts.join(' · ')) + '</span>' +
                    '</div>' +
                    ctrlHtml +
                  '</div>';
                }).join('') +
              '</div>' +
            '</div>'
          : '';

        // Do not clobber an active inline device rename input during background peer/poster refreshes.
        const activeRenameInp = lanBar.querySelector('#tvRenameInput');
        if (editingDeviceTarget && activeRenameInp && document.activeElement === activeRenameInp) return;
        const folderTip = lanState.transfersDir ? ('Saved files folder: ' + lanState.transfersDir) : 'Open downloaded files folder';
        lanBar.innerHTML =
          '<div class="tv-lan-top">' +
            '<div class="tv-lan-peers">' +
              selfChipHtml +
              middleHtml +
            '</div>' +
            '<div class="tv-lan-utils">' +
              (!signedOut ? '<button type="button" class="tv-lan-btn" id="tvLanRefreshBtn" data-no-action-icon="" data-keep-action-label=""' + (lanState.probing ? ' disabled' : '') + '>' + (lanState.probing ? 'Checking…' : '↻ Refresh') + '</button>' : '') +
              '<button type="button" class="tv-lan-btn" id="tvLanOpenDirBtn" data-no-action-icon="" title="' + escHtml(folderTip) + '" data-keep-action-label="">Downloads folder</button>' +
              '<button type="button" class="tv-lan-btn" id="tvLanPickDirBtn" data-no-action-icon="" title="Choose where saved episodes &amp; videos are stored" data-keep-action-label="">Change…</button>' +
            '</div>' +
          '</div>' +
          activityHtml;

        lanBar.querySelectorAll('[data-stop-stream]').forEach((btn) => {
          btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const sid = btn.getAttribute('data-stop-stream');
            if (!sid || !window.deck || typeof window.deck.lanStopStream !== 'function') return;
            const match = allStreams.find(x => x.id === sid);
            btn.disabled = true;
            try {
              const r = await window.deck.lanStopStream(sid);
              if (r && r.ok) {
                lanState.hostStreams = Array.isArray(r.activeStreams) ? r.activeStreams : [];
                renderLanBar();
                if (typeof deckToast === 'function') {
                  deckToast(match ? ('Stopped stream of ' + match.mediaLabel + ' to ' + match.clientName + '.') : 'Stopped active stream.', 'info');
                }
              }
            } catch (_) {
              btn.disabled = false;
            }
          });
        });

        const stopAllBtn = lanBar.querySelector('#tvLanStopAllBtn');
        if (stopAllBtn) {
          stopAllBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (!window.deck || typeof window.deck.lanStopStream !== 'function') return;
            stopAllBtn.disabled = true;
            try {
              const r = await window.deck.lanStopStream('all');
              if (r && r.ok) {
                lanState.hostStreams = Array.isArray(r.activeStreams) ? r.activeStreams : [];
                renderLanBar();
                if (typeof deckToast === 'function') deckToast('Stopped all outbound streams from this PC.', 'info');
              }
            } catch (_) {
              stopAllBtn.disabled = false;
            }
          });
        }

        const signInBtn = lanBar.querySelector('#tvLanSignInBtn');
        if (signInBtn) signInBtn.addEventListener('click', () => tvOpenCloudSyncSettings(close));

        const selfRenBtn = lanBar.querySelector('#tvRenameSelfBtn');
        if (selfRenBtn) selfRenBtn.addEventListener('click', () => {
          editingDeviceTarget = { kind: 'self', value: rawSelfName };
          renderLanBar();
          const inp = lanBar.querySelector('#tvRenameInput');
          if (inp) { inp.focus(); inp.select(); }
        });

        lanBar.querySelectorAll('[data-remove-peer]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const pid = btn.getAttribute('data-remove-peer');
            if (!pid) return;
            tvRemoveLanPeer(pid);
            if (typeof deckToast === 'function') deckToast('Removed offline device from synced list.', 'info');
            render();
          });
        });

        lanBar.querySelectorAll('[data-rename-peer]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const p = peers[Number(btn.getAttribute('data-rename-peer'))];
            if (!p) return;
            editingDeviceTarget = {
              kind: 'peer',
              peerId: p.peerId || p.deviceName,
              rawName: p.deviceName || '',
              value: tvDeviceDisplayName(p.deviceName, p.peerId, p.arch)
            };
            renderLanBar();
            const inp = lanBar.querySelector('#tvRenameInput');
            if (inp) { inp.focus(); inp.select(); }
          });
        });

        const renameForm = lanBar.querySelector('#tvRenameForm');
        if (renameForm) {
          const inp = renameForm.querySelector('#tvRenameInput');
          const cancelBtn = renameForm.querySelector('#tvRenameCancel');
          if (cancelBtn) cancelBtn.addEventListener('click', () => { editingDeviceTarget = null; renderLanBar(); });
          if (inp) inp.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); editingDeviceTarget = null; renderLanBar(); }
          });
          renameForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const val = inp ? inp.value.trim() : '';
            const target = editingDeviceTarget;
            editingDeviceTarget = null;
            if (!target) { renderLanBar(); return; }
            if (target.kind === 'self') {
              if (val) {
                const finalName = await tvRenameThisDevice(val);
                if (typeof deckToast === 'function') deckToast('Renamed this device to "' + finalName + '".', 'ok');
              }
            } else {
              tvSetDeviceAlias(target.peerId, target.rawName, val);
              tvRequestCloudSync(true);
              if (typeof deckToast === 'function') {
                deckToast(val ? ('Renamed device to "' + val + '".') : 'Restored default device name.', 'ok');
              }
            }
            render();
          });
        }

        const refBtn = lanBar.querySelector('#tvLanRefreshBtn');
        if (refBtn) refBtn.addEventListener('click', async () => {
          const curLib = tvCollectLocalLibrary({ includeRemotePeers: false });
          if (curLib.allUrls.length) await tvCheckPresenceBatch(curLib.allUrls);
          await tvPublishSelfCatalog(true);
          tvRequestCloudSync(true);
          await tvProbeRemotePeers();
        });
        const openDirBtn = lanBar.querySelector('#tvLanOpenDirBtn');
        if (openDirBtn) openDirBtn.addEventListener('click', () => {
          if (window.deck && window.deck.lanOpenTransfersDir) window.deck.lanOpenTransfersDir();
        });
        const pickDirBtn = lanBar.querySelector('#tvLanPickDirBtn');
        if (pickDirBtn) pickDirBtn.addEventListener('click', async () => {
          if (!window.deck || !window.deck.lanPickTransfersDir) return;
          const r = await window.deck.lanPickTransfersDir();
          if (r && r.ok && r.dir) {
            lanState.transfersDir = r.dir;
            if (typeof deckToast === 'function') deckToast('Downloads folder set to ' + r.dir, 'ok');
            renderLanBar();
          }
        });
      }

      function buildRowActions(item, container) {
        const missing = item.presentHere === false;
        const match = missing ? item.remoteMatch : null;
        if (!missing) {
          const playBtn = document.createElement('button');
          playBtn.type = 'button';
          playBtn.className = 'tv-ep-play';
          playBtn.setAttribute('data-keep-action-label', '');
          playBtn.textContent = 'Play';
          playBtn.addEventListener('click', () => {
            tvRecordDeviceForUrl(item.url, { played: true });
            loadUrl(item.url, activeSlot);
            close();
          });
          container.appendChild(playBtn);
          return () => playBtn.click();
        }

        if (match) {
          const dl = tvFindActiveDownloadForMatch(match);
          const wrap = document.createElement('div');
          wrap.className = 'tv-ep-acts';

          if (dl && (dl.status === 'starting' || dl.status === 'downloading')) {
            const prog = document.createElement('div');
            prog.className = 'tv-dl-prog';
            prog.setAttribute('data-lan-dl', dl.key);
            const parts = [(Number(dl.pct) || 0) + '%'];
            const spd = tvFmtSpeed(dl.speedBps);
            const eta = tvFmtEta(dl.etaSec);
            if (spd) parts.push(spd);
            if (eta) parts.push(eta);
            prog.innerHTML =
              '<div class="tv-dl-track"><i class="tv-dl-fill" style="width:' + Math.max(0, Math.min(100, Number(dl.pct) || 0)) + '%"></i></div>' +
              '<span class="tv-dl-txt">' + escHtml(parts.join(' · ')) + '</span>';
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'tv-ep-cancel';
            cancelBtn.setAttribute('data-keep-action-label', '');
            cancelBtn.textContent = 'Cancel';
            cancelBtn.addEventListener('click', (e) => { e.stopPropagation(); tvCancelLanDownload(dl.transferId); });
            wrap.appendChild(prog);
            wrap.appendChild(cancelBtn);
            container.appendChild(wrap);
            return () => {};
          }

          const streamBtn = document.createElement('button');
          streamBtn.type = 'button';
          streamBtn.className = 'tv-ep-stream';
          streamBtn.setAttribute('data-no-action-icon', '');
          streamBtn.setAttribute('data-keep-action-label', '');
          streamBtn.title = 'Stream directly from ' + (match.peer.deviceName || 'other PC') + ' over Wi-Fi/LAN (0 disk space)';
          streamBtn.textContent = '▶ Stream';
          streamBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            tvStartLanStream(item, match, close);
          });

          const saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'tv-ep-save' + (dl && dl.status === 'error' ? ' retry' : '');
          saveBtn.setAttribute('data-no-action-icon', '');
          saveBtn.setAttribute('data-keep-action-label', '');
          saveBtn.title = dl && dl.status === 'error'
            ? ('Previous transfer paused (' + (dl.error || 'interrupted') + ') — click to resume from where it stopped')
            : ('Download file' + (match.item.subs && match.item.subs.length ? ' + subtitles' : '') + ' to this PC for offline playback');
          saveBtn.textContent = (dl && dl.status === 'error') ? '↻ Resume' : '⬇ Save';
          saveBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            tvStartLanDownload(item, match);
          });

          wrap.appendChild(streamBtn);
          wrap.appendChild(saveBtn);
          container.appendChild(wrap);
          return () => streamBtn.click();
        }

        const others = (item.devices || []).filter(d => d !== currentDeviceName).map(d => tvDeviceDisplayName(d));
        const btnLabel = others.length ? ('On ' + others[0]) : 'Not on this PC';
        const offBtn = document.createElement('button');
        offBtn.type = 'button';
        offBtn.className = 'tv-ep-play tv-ep-missing';
        offBtn.setAttribute('data-keep-action-label', '');
        offBtn.textContent = btnLabel;
        offBtn.addEventListener('click', () => missingNotice(item));
        container.appendChild(offBtn);
        return () => offBtn.click();
      }

      function tvAllocateNewSlot() {
        const maxS = typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16;
        const vis = Math.max(1, Math.min(maxS, typeof layoutCount === 'number' ? layoutCount : 1));
        let free = -1;
        for (let k = vis; k < maxS; k++) {
          if (!(slots[k] && slots[k].url)) { free = k; break; }
        }
        if (free < 0) {
          for (let k = 0; k < maxS; k++) {
            if (!(slots[k] && slots[k].url)) { free = k; break; }
          }
        }
        if (free < 0) {
          if (typeof deckToast === 'function') deckToast('All slots are in use. Close a slot or add this item to Media queue.', 'info');
          return -1;
        }
        if (free >= vis) {
          try { if (typeof deckReserveSlot === 'function') deckReserveSlot(free); } catch (_) {}
          try {
            const want = (typeof layoutAutoFit !== 'undefined' && layoutAutoFit && typeof minimalLayoutFor === 'function')
              ? minimalLayoutFor(free + 1)
              : (free + 1);
            if (typeof setLayoutCount === 'function') setLayoutCount(Math.max(vis, want));
            else if (typeof layoutCount === 'number') { layoutCount = Math.max(vis, want); if (typeof applyLayout === 'function') applyLayout(); }
          } catch (_) {}
        }
        return free;
      }

      function tvPlayInTargetSlot(item, match, targetSlot, closeFn) {
        let slotIdx = targetSlot;
        if (slotIdx === 'new') {
          slotIdx = tvAllocateNewSlot();
          if (slotIdx < 0) return;
        } else if (typeof slotIdx === 'number' && typeof layoutCount === 'number' && slotIdx >= layoutCount) {
          try { if (typeof deckReserveSlot === 'function') deckReserveSlot(slotIdx); } catch (_) {}
          try {
            if (typeof setLayoutCount === 'function') setLayoutCount(slotIdx + 1);
            else { layoutCount = slotIdx + 1; if (typeof applyLayout === 'function') applyLayout(); }
          } catch (_) {}
        }
        if (typeof slotIdx !== 'number' || slotIdx < 0) slotIdx = typeof activeSlot === 'number' ? activeSlot : 0;
        try { if (typeof setActiveSlot === 'function') setActiveSlot(slotIdx); } catch (_) {}
        if (match) {
          tvStartLanStream(item, match, closeFn, slotIdx);
        } else {
          tvRecordDeviceForUrl(item.url, { played: true });
          try { if (typeof input !== 'undefined' && input) input.value = item.url; } catch (_) {}
          loadUrl(item.url, slotIdx);
          if (typeof closeFn === 'function') closeFn();
        }
      }

      function tvBuildSlotSubItems(item, match, closeFn) {
        const vis = Math.max(1, typeof layoutCount === 'number' ? layoutCount : 1);
        const maxS = typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16;
        const curActive = typeof activeSlot === 'number' ? activeSlot : 0;
        const sub = [];
        for (let n = 0; n < vis; n++) {
          const busy = !!(slots[n] && slots[n].url);
          let lbl = 'Slot ' + (n + 1);
          if (busy) {
            const rawName = String(slots[n].label || slots[n].kind || '').trim();
            if (rawName) lbl += ' · ' + rawName.slice(0, 26);
          }
          if (n === curActive) lbl += ' (active)';
          sub.push({
            label: lbl,
            icon: busy ? 'sync' : 'grid',
            hint: busy ? 'busy' : 'empty',
            run: () => tvPlayInTargetSlot(item, match, n, closeFn)
          });
        }
        if (vis < maxS) {
          sub.push({ sep: true });
          sub.push({
            label: 'New slot (Slot ' + (vis + 1) + ')',
            icon: 'plus',
            hint: 'adds slot',
            run: () => tvPlayInTargetSlot(item, match, 'new', closeFn)
          });
        }
        return sub;
      }

      function openItemContextMenu(e, item, rowEl, headingOverride) {
        e.preventDefault();
        e.stopPropagation();
        const missing = item.presentHere === false;
        const match = missing ? item.remoteMatch : null;
        const maxS = typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16;
        const canNewSlot = (typeof layoutCount !== 'number' || layoutCount < maxS);
        const menuItems = [];

        if (!missing) {
          menuItems.push({
            label: item.pos > 10 && !item.watched ? 'Resume in active slot' : 'Play in active slot',
            icon: 'play',
            run: () => tvPlayInTargetSlot(item, null, typeof activeSlot === 'number' ? activeSlot : 0, close)
          });
          menuItems.push({
            label: 'Play in slot…',
            icon: 'play',
            subItems: tvBuildSlotSubItems(item, null, close)
          });
          if (canNewSlot) {
            menuItems.push({
              label: 'Open in new slot',
              icon: 'grid',
              run: () => tvPlayInTargetSlot(item, null, 'new', close)
            });
          }
          if (window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') {
            menuItems.push({
              label: 'Add to Media queue',
              icon: 'queue',
              run: () => tvQueueManyToMediaQueue([item], item.epTag || item.cleanTitle)
            });
          }
          menuItems.push({ sep: true });
          menuItems.push({
            label: 'Show in folder',
            icon: 'folder',
            run: () => {
              if (typeof deckLocalReveal === 'function') deckLocalReveal(item.url);
              else if (window.deck && window.deck.localReveal) window.deck.localReveal(item.url);
            }
          });
          if (window.deck && typeof window.deck.localOpen === 'function') {
            menuItems.push({
              label: 'Open with default app',
              icon: 'window',
              run: () => { window.deck.localOpen(item.url); }
            });
          }
          menuItems.push({
            label: 'Copy file path',
            icon: 'copy',
            run: () => {
              const p = tvDecodeFilePath(item.url);
              try { navigator.clipboard.writeText(p); } catch (_) {}
              if (typeof deckToast === 'function') deckToast('Copied file path.', 'ok');
            }
          });
        } else if (match) {
          const pName = tvDeviceDisplayName(match.peer.deviceName, match.peer.peerId, match.peer.arch);
          const sz = match.item.size ? tvFmtBytes(match.item.size) : '';
          menuItems.push({
            label: 'Stream from ' + pName,
            icon: 'play',
            hint: sz,
            run: () => tvStartLanStream(item, match, close)
          });
          menuItems.push({
            label: 'Stream in slot…',
            icon: 'play',
            subItems: tvBuildSlotSubItems(item, match, close)
          });
          if (canNewSlot) {
            menuItems.push({
              label: 'Stream in new slot',
              icon: 'grid',
              run: () => tvPlayInTargetSlot(item, match, 'new', close)
            });
          }
          const dl = tvFindActiveDownloadForMatch(match);
          if (dl && (dl.status === 'starting' || dl.status === 'downloading')) {
            menuItems.push({
              label: 'Cancel download (' + (Number(dl.pct) || 0) + '%)',
              icon: 'trash',
              danger: true,
              run: () => tvCancelLanDownload(dl.transferId)
            });
          } else {
            menuItems.push({
              label: (dl && dl.status === 'error') ? 'Resume download' : 'Save to this PC',
              icon: 'download',
              hint: sz,
              run: () => tvStartLanDownload(item, match)
            });
          }
        } else {
          menuItems.push({
            label: 'Refresh devices',
            icon: 'refresh',
            run: async () => {
              await tvPublishSelfCatalog(true);
              tvRequestCloudSync(true);
              await tvProbeRemotePeers();
            }
          });
        }

        menuItems.push({ sep: true });
        menuItems.push({
          label: item.watched ? 'Mark as unwatched' : 'Mark as watched',
          icon: item.watched ? 'eye' : 'check',
          run: () => tvSetWatchedBatch([item], !item.watched)
        });
        if (item.pos > 0 || item.pct > 0) {
          menuItems.push({
            label: 'Reset resume progress',
            icon: 'history',
            run: () => tvResetProgressBatch([item])
          });
        }
        menuItems.push({ sep: true });
        menuItems.push({
          label: 'Remove from library',
          icon: 'trash',
          danger: true,
          title: 'Removes this entry from Deck library (does not delete the file from disk)',
          run: () => tvRemoveItemsFromLibrary([item], headingOverride || item.cleanTitle)
        });

        tvOpenCtxMenu(e.clientX, e.clientY, {
          title: headingOverride || item.cleanTitle,
          sub: item.quality || '',
          icon: item.isEpisode ? 'tvSeries' : 'film',
          targetEl: rowEl,
          items: menuItems
        });
      }

      function openShowContextMenu(e, sh, meta, cardEl) {
        e.preventDefault();
        e.stopPropagation();
        const showTitle = (meta && meta.name) || sh.name;
        const menuItems = [
          {
            label: 'Open series',
            icon: 'tvSeries',
            run: () => { selectedShow = sh.key; selectedSeason = null; render(); }
          }
        ];

        if (sh.nextEp) {
          const epTag = sh.nextEp.epTag || 'next episode';
          const maxS = typeof MAX_SLOTS === 'number' ? MAX_SLOTS : 16;
          const canNewSlot = (typeof layoutCount !== 'number' || layoutCount < maxS);
          if (sh.nextEp.presentHere !== false) {
            menuItems.push({
              label: (sh.nextEp.pct > 0 ? 'Resume ' : 'Play ') + epTag,
              icon: 'play',
              run: () => tvPlayInTargetSlot(sh.nextEp, null, typeof activeSlot === 'number' ? activeSlot : 0, close)
            });
            menuItems.push({
              label: 'Play ' + epTag + ' in slot…',
              icon: 'play',
              subItems: tvBuildSlotSubItems(sh.nextEp, null, close)
            });
            if (canNewSlot) {
              menuItems.push({
                label: 'Open ' + epTag + ' in new slot',
                icon: 'grid',
                run: () => tvPlayInTargetSlot(sh.nextEp, null, 'new', close)
              });
            }
          } else if (sh.nextEp.remoteMatch) {
            const pName = tvDeviceDisplayName(sh.nextEp.remoteMatch.peer.deviceName, sh.nextEp.remoteMatch.peer.peerId, sh.nextEp.remoteMatch.peer.arch);
            menuItems.push({
              label: 'Stream ' + epTag,
              icon: 'play',
              hint: pName,
              run: () => tvStartLanStream(sh.nextEp, sh.nextEp.remoteMatch, close)
            });
            menuItems.push({
              label: 'Stream ' + epTag + ' in slot…',
              icon: 'play',
              subItems: tvBuildSlotSubItems(sh.nextEp, sh.nextEp.remoteMatch, close)
            });
            if (canNewSlot) {
              menuItems.push({
                label: 'Stream ' + epTag + ' in new slot',
                icon: 'grid',
                run: () => tvPlayInTargetSlot(sh.nextEp, sh.nextEp.remoteMatch, 'new', close)
              });
            }
            menuItems.push({
              label: 'Save ' + epTag + ' to this PC',
              icon: 'download',
              run: () => tvStartLanDownload(sh.nextEp, sh.nextEp.remoteMatch)
            });
          }
        }

        if (sh.streamableCount > 1 || (sh.streamableCount === 1 && (!sh.nextEp || !sh.nextEp.remoteMatch))) {
          menuItems.push({
            label: 'Save all missing episodes',
            icon: 'download',
            hint: String(sh.streamableCount),
            run: () => tvSaveMultipleLan(sh.episodes, 'episode' + (sh.streamableCount > 1 ? 's' : ''))
          });
        }

        if (sh.presentCount > 0) {
          menuItems.push({ sep: true });
          if (window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') {
            menuItems.push({
              label: 'Add local episodes to Media queue',
              icon: 'queue',
              hint: String(sh.presentCount),
              run: () => tvQueueManyToMediaQueue(sh.episodes, showTitle)
            });
          }
          const firstLocal = sh.episodes.find(ep => ep.presentHere === true);
          if (firstLocal) {
            menuItems.push({
              label: 'Show folder in Explorer',
              icon: 'folder',
              run: () => {
                if (typeof deckLocalReveal === 'function') deckLocalReveal(firstLocal.url);
                else if (window.deck && window.deck.localReveal) window.deck.localReveal(firstLocal.url);
              }
            });
          }
        }

        menuItems.push({ sep: true });
        if (sh.watchedCount < sh.totalCount) {
          menuItems.push({
            label: 'Mark all episodes watched',
            icon: 'check',
            run: () => tvSetWatchedBatch(sh.episodes, true)
          });
        }
        if (sh.watchedCount > 0) {
          menuItems.push({
            label: 'Mark all episodes unwatched',
            icon: 'eye',
            run: () => tvSetWatchedBatch(sh.episodes, false)
          });
        }
        menuItems.push({
          label: 'Refresh poster & metadata',
          icon: 'refresh',
          run: async () => {
            const cache = tvCacheRead();
            delete cache[sh.key];
            tvCacheWrite(cache);
            delete metaCache[sh.key];
            const fresh = await tvFetchMeta(sh.name);
            metaCache[sh.key] = { at: Date.now(), data: fresh };
            if (bd.isConnected) render();
            if (typeof deckToast === 'function') deckToast('Refreshed metadata for ' + showTitle + '.', 'ok');
          }
        });
        menuItems.push({ sep: true });
        menuItems.push({
          label: 'Remove series from library',
          icon: 'trash',
          danger: true,
          title: 'Removes all episodes of this series from Deck library (does not delete files from disk)',
          run: () => tvRemoveItemsFromLibrary(sh.episodes, showTitle)
        });

        tvOpenCtxMenu(e.clientX, e.clientY, {
          title: showTitle,
          sub: sh.seasons.size + 'S · ' + sh.totalCount + 'E',
          icon: 'tvSeries',
          targetEl: cardEl,
          items: menuItems
        });
      }

      function openSeasonContextMenu(e, sh, seasonNum, tabEl) {
        e.preventDefault();
        e.stopPropagation();
        const eps = sh.seasons.get(seasonNum) || [];
        if (!eps.length) return;
        const localEps = eps.filter(ep => ep.presentHere === true);
        const streamEps = eps.filter(ep => ep.presentHere === false && ep.remoteMatch);
        const watchedN = eps.filter(ep => ep.watched).length;
        const menuItems = [];

        if (streamEps.length) {
          menuItems.push({
            label: 'Save all missing in Season ' + seasonNum,
            icon: 'download',
            hint: String(streamEps.length),
            run: () => tvSaveMultipleLan(streamEps, 'Season ' + seasonNum + ' episode' + (streamEps.length > 1 ? 's' : ''))
          });
        }
        if (localEps.length && window.DeckPlayQueue && typeof window.DeckPlayQueue.addMany === 'function') {
          menuItems.push({
            label: 'Add Season ' + seasonNum + ' to Media queue',
            icon: 'queue',
            hint: String(localEps.length),
            run: () => tvQueueManyToMediaQueue(localEps, sh.name + ' S' + seasonNum)
          });
        }
        menuItems.push({ sep: true });
        if (watchedN < eps.length) {
          menuItems.push({
            label: 'Mark Season ' + seasonNum + ' watched',
            icon: 'check',
            run: () => tvSetWatchedBatch(eps, true)
          });
        }
        if (watchedN > 0) {
          menuItems.push({
            label: 'Mark Season ' + seasonNum + ' unwatched',
            icon: 'eye',
            run: () => tvSetWatchedBatch(eps, false)
          });
        }
        tvOpenCtxMenu(e.clientX, e.clientY, {
          title: 'Season ' + seasonNum,
          sub: eps.length + ' episodes',
          icon: 'tvSeries',
          targetEl: tabEl,
          items: menuItems
        });
      }

      function tvUpdateBatchBar() {
        if (!activeModalRoot || !activeModalRoot.isConnected) return;
        const bar = activeModalRoot.querySelector('#tvBatchTransferBar');
        const active = Array.from(activeDownloads.values()).filter(d => d && (d.status === 'starting' || d.status === 'downloading'));
        if (!bar) return;
        if (!active.length) { bar.hidden = true; return; }
        let total = 0, received = 0, speed = 0;
        active.forEach(d => {
          total += Number(d.totalBytes || d.total || 0);
          received += Number(d.receivedBytes || d.received || 0);
          speed += Number(d.speedBps || 0);
        });
        const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : Math.round(active.reduce((a, d) => a + (Number(d.pct) || 0), 0) / active.length);
        const fill = bar.querySelector('.tv-batch-fill');
        const txt = bar.querySelector('.tv-batch-txt');
        if (fill) fill.style.width = pct + '%';
        if (txt) {
          const parts = ['Saving ' + active.length + ' file' + (active.length === 1 ? '' : 's') + ' · ' + pct + '%'];
          const spd = tvFmtSpeed(speed);
          if (spd) parts.push(spd);
          txt.textContent = parts.join(' · ');
        }
        bar.hidden = false;
      }

      function render() {
        if (typeof window.__deckLastScrollAt === 'number' && Date.now() - window.__deckLastScrollAt < 350 && body && body.childElementCount) {
          clearTimeout(render._deferT);
          render._deferT = setTimeout(() => { if (bd && bd.isConnected && bd.classList.contains('open')) render(); }, 400);
          return;
        }
        renderLanBar();
        const lib = tvCollectLocalLibrary();
        const presentTotal = lib.shows.reduce((a, s) => a + s.presentCount, 0) + lib.movies.filter(m => m.presentHere === true).length;
        const streamableTotal = lib.shows.reduce((a, s) => a + s.streamableCount, 0) + lib.movies.filter(m => m.presentHere !== true && !!m.remoteMatch).length;
        const checkedTotal = lib.shows.reduce((a, s) => a + s.checkedCount, 0) + lib.movies.filter(m => m.presentHere !== null).length;
        let devSuffix = checkedTotal > 0 ? (' · ' + presentTotal + '/' + lib.total + ' on ' + (currentDeviceName || 'this PC')) : '';
        if (streamableTotal > 0) devSuffix += ' · ' + streamableTotal + ' streamable';
        statsEl.textContent = lib.shows.length + ' series · ' + lib.movies.length + ' movies/videos' + devSuffix;
        body.innerHTML = '';

        // Batch LAN transfer progress bar (shown whenever 1+ transfers are active)
        const activeDls = Array.from(activeDownloads.values()).filter(d => d && (d.status === 'starting' || d.status === 'downloading'));
        const batchBar = document.createElement('div');
        batchBar.id = 'tvBatchTransferBar';
        batchBar.className = 'tv-batch-bar';
        batchBar.hidden = !activeDls.length;
        batchBar.innerHTML =
          '<div class="tv-batch-meta"><span class="tv-batch-txt"></span><button type="button" class="tv-ep-cancel" id="tvBatchCancelAll" data-no-action-icon="" data-keep-action-label="">Cancel all</button></div>' +
          '<div class="tv-dl-track"><i class="tv-dl-fill tv-batch-fill" style="width:0%"></i></div>';
        batchBar.querySelector('#tvBatchCancelAll').addEventListener('click', () => {
          Array.from(activeDownloads.keys()).forEach(tid => tvCancelLanDownload(tid));
        });
        body.appendChild(batchBar);
        if (activeDls.length) tvUpdateBatchBar();

        if (!lib.total) {
          body.innerHTML =
            '<div class="tv-lib-empty">' +
              '<strong>No local TV shows or videos found yet</strong>' +
              '<p>Drop local video files into Deck or click <b>Add local files</b> above. Episodes named like <code>Show.Name.S01E01.mkv</code> automatically group by series and season with poster art, auto-next, and cross-device Wi-Fi streaming.</p>' +
            '</div>';
          return;
        }

        const q = filterQ;
        let shows = q
          ? lib.shows.filter(sh => sh.name.toLowerCase().includes(q) || sh.episodes.some(ep => ep.cleanTitle.toLowerCase().includes(q)))
          : lib.shows;
        let movies = q
          ? lib.movies.filter(m => m.cleanTitle.toLowerCase().includes(q) || m.label.toLowerCase().includes(q))
          : lib.movies;
        if (hereOnly) {
          shows = shows.filter(sh => sh.presentCount > 0 || sh.checkedCount === 0);
          movies = movies.filter(m => m.presentHere !== false);
        }

        if (selectedShow) {
          const sh = lib.shows.find(x => x.key === selectedShow || (Array.isArray(x.aliasKeys) && x.aliasKeys.includes(selectedShow)));
          if (!sh) { selectedShow = ''; render(); return; }
          if (sh.key !== selectedShow) selectedShow = sh.key;
          const meta = tvShowMeta(sh, metaCache);
          const seasonNums = Array.from(sh.seasons.keys()).sort((a, b) => a - b);
          if (selectedSeason == null || !sh.seasons.has(selectedSeason)) selectedSeason = seasonNums[0];

          const detail = document.createElement('div');
          detail.className = 'tv-detail';

          const backBtn = document.createElement('button');
          backBtn.type = 'button';
          backBtn.className = 'tv-back-btn';
          backBtn.textContent = '← All series & local files';
          backBtn.addEventListener('click', () => { selectedShow = ''; selectedSeason = null; render(); });
          detail.appendChild(backBtn);

          const hero = document.createElement('div');
          hero.className = 'tv-hero';
          hero.innerHTML =
            '<div class="tv-hero-poster">' +
              '<div class="tv-poster-ph">' + escHtml(sh.name.slice(0, 2).toUpperCase()) + '</div>' +
              (meta && meta.poster ? '<img src="' + escHtml(meta.poster) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
            '</div>' +
            '<div class="tv-hero-info">' +
              '<h3 data-no-action-icon="">' + escHtml((meta && meta.name) || sh.name) + (meta && meta.premiered ? ' <span class="tv-year">(' + escHtml(meta.premiered) + ')</span>' : sh.year ? ' <span class="tv-year">(' + escHtml(sh.year) + ')</span>' : '') + '</h3>' +
              '<div class="tv-hero-meta">' +
                (meta && meta.rating ? '<span class="tv-badge">★ ' + escHtml(String(meta.rating)) + '</span>' : '') +
                (meta && meta.genres && meta.genres.length ? '<span>' + escHtml(meta.genres.join(' · ')) + '</span>' : '') +
                '<span>' + sh.watchedCount + ' / ' + sh.totalCount + ' episodes watched</span>' +
              '</div>' +
              (meta && meta.summary ? '<p class="tv-hero-desc">' + escHtml(meta.summary) + '</p>' : '') +
              '<div class="tv-hero-acts"></div>' +
            '</div>';

          const heroActs = hero.querySelector('.tv-hero-acts');
          if (sh.nextEp) {
            const epTag = sh.nextEp.epTag || 'Episode';
            if (sh.nextEp.presentHere === false && sh.nextEp.remoteMatch) {
              const streamHero = document.createElement('button');
              streamHero.type = 'button';
              streamHero.className = 'primary tv-play-next';
              streamHero.setAttribute('data-keep-action-label', '');
              streamHero.textContent = '▶ Stream ' + epTag + ' from ' + tvDeviceDisplayName(sh.nextEp.remoteMatch.peer.deviceName, sh.nextEp.remoteMatch.peer.peerId, sh.nextEp.remoteMatch.peer.arch);
              streamHero.addEventListener('click', () => tvStartLanStream(sh.nextEp, sh.nextEp.remoteMatch, close));

              const saveHero = document.createElement('button');
              saveHero.type = 'button';
              saveHero.className = 'tv-ep-save';
              saveHero.setAttribute('data-no-action-icon', '');
              saveHero.setAttribute('data-keep-action-label', '');
              saveHero.textContent = '⬇ Save ' + epTag + ' to PC';
              saveHero.addEventListener('click', () => tvStartLanDownload(sh.nextEp, sh.nextEp.remoteMatch));

              heroActs.appendChild(streamHero);
              heroActs.appendChild(saveHero);
            } else {
              const playHero = document.createElement('button');
              playHero.type = 'button';
              playHero.className = 'primary tv-play-next';
              playHero.setAttribute('data-keep-action-label', '');
              playHero.textContent = '▶ ' + (sh.nextEp.pct > 0 ? 'Resume ' : 'Play ') + epTag;
              playHero.addEventListener('click', () => {
                if (sh.nextEp.presentHere === false) { missingNotice(sh.nextEp); return; }
                tvRecordDeviceForUrl(sh.nextEp.url, { played: true });
                loadUrl(sh.nextEp.url, activeSlot);
                close();
              });
              heroActs.appendChild(playHero);
            }
          }
          detail.appendChild(hero);

          const tabs = document.createElement('div');
          tabs.className = 'tv-season-tabs';
          seasonNums.forEach((sn) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'tv-season-tab' + (sn === selectedSeason ? ' on' : '');
            b.textContent = 'Season ' + sn + ' (' + sh.seasons.get(sn).length + ')';
            b.addEventListener('click', () => { selectedSeason = sn; render(); });
            b.addEventListener('contextmenu', (e) => openSeasonContextMenu(e, sh, sn, b));
            tabs.appendChild(b);
          });
          detail.appendChild(tabs);

          const epList = document.createElement('div');
          epList.className = 'tv-ep-list';
          let shownEps = 0;
          (sh.seasons.get(selectedSeason) || []).forEach((ep) => {
            if (hereOnly && ep.presentHere === false) return;
            const epMeta = meta && meta.episodes && ep.epTag ? meta.episodes[ep.epTag] : null;
            const epName = (epMeta && epMeta.name) || ep.episodeTitle || ('Episode ' + (ep.episode != null ? ep.episode : ''));
            if (filterQ) {
              const hay = [sh.name, ep.epTag, epName, ep.cleanTitle, ep.quality].filter(Boolean).join(' ').toLowerCase();
              if (!hay.includes(filterQ)) return;
            }
            shownEps++;
            const missingOffline = ep.presentHere === false && !ep.remoteMatch;
            const row = document.createElement('div');
            row.className = 'tv-ep-row' + (ep.watched ? ' watched' : '') + (missingOffline ? ' tv-missing-here' : '') + (ep.remoteMatch ? ' tv-remote-ready' : '');
            const epThumbSrc = (epMeta && epMeta.thumb) || (ep.remoteMatch ? tvBuildLanThumbUrl(ep.remoteMatch.peer, ep.remoteMatch.item) : '');
            row.innerHTML =
              '<div class="tv-ep-thumb">' +
                '<span>' + escHtml(ep.epTag || 'EP') + '</span>' +
                (epThumbSrc ? '<img src="' + escHtml(epThumbSrc) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
                (ep.pct > 0 ? '<i class="tv-ep-bar" style="width:' + Math.min(100, ep.pct) + '%"></i>' : '') +
              '</div>' +
              '<div class="tv-ep-info">' +
                '<strong>' + escHtml(ep.epTag ? (ep.epTag + ' · ' + epName) : ep.cleanTitle) + '</strong>' +
                '<div class="tv-ep-sub">' +
                  (ep.quality ? '<span class="tv-qbadge">' + escHtml(ep.quality) + '</span>' : '') +
                  (epMeta && epMeta.airdate ? '<span>' + escHtml(epMeta.airdate) + '</span>' : '') +
                  (ep.watched ? '<span class="tv-done-tag">✓ Watched</span>' : (ep.pct > 0 ? '<span>' + ep.pct + '% watched</span>' : '<span>Unwatched</span>')) +
                  deviceTagHtml(ep) +
                '</div>' +
              '</div>';
            const primaryAction = buildRowActions(ep, row);
            row.addEventListener('dblclick', primaryAction);
            row.addEventListener('contextmenu', (e) => openItemContextMenu(e, ep, row, ep.epTag ? (ep.epTag + ' · ' + epName) : ep.cleanTitle));
            epList.appendChild(row);
          });
          if (!shownEps) {
            const emptyEp = document.createElement('div');
            emptyEp.className = 'tv-lib-empty';
            emptyEp.innerHTML = filterQ
              ? '<strong>No episodes match “' + escHtml(searchEl.value.trim()) + '”</strong><p><button type="button" class="tv-lan-btn" id="tvClearEpFilter">Clear search</button></p>'
              : '<strong>No episodes from Season ' + escHtml(String(selectedSeason)) + ' are stored on ' + escHtml(currentDeviceName || 'this PC') + '</strong><p>Turn off <b>This device only</b> to stream or save them from another PC.</p>';
            const clr = emptyEp.querySelector('#tvClearEpFilter');
            if (clr) clr.addEventListener('click', () => { filterQ = ''; searchEl.value = ''; render(); });
            epList.appendChild(emptyEp);
          }
          detail.appendChild(epList);
          body.appendChild(detail);

          if (!Object.prototype.hasOwnProperty.call(metaCache, sh.key)) {
            tvFetchMeta(sh.name).then((fresh) => {
              metaCache[sh.key] = { at: Date.now(), data: fresh };
              if (bd.isConnected && selectedShow === sh.key) render();
            });
          }
          return;
        }

        // Continue Watching shelf (in-progress local or streamable LAN episodes & movies)
        const continueItems = [];
        shows.forEach((sh) => {
          const inp = sh.episodes.find(e => !e.watched && e.pct > 0 && (e.presentHere !== false || !!e.remoteMatch));
          if (inp) continueItems.push({ item: inp, show: sh, meta: tvShowMeta(sh, metaCache) });
        });
        movies.forEach((m) => {
          if (!m.watched && m.pct > 0 && (m.presentHere !== false || !!m.remoteMatch)) continueItems.push({ item: m, show: null, meta: null });
        });
        if (continueItems.length && !q) {
          const cSec = document.createElement('section');
          cSec.className = 'tv-section tv-continue-sec';
          cSec.innerHTML = '<h3 data-no-action-icon="">Continue Watching (' + continueItems.length + ')</h3>';
          const cRow = document.createElement('div');
          cRow.className = 'tv-continue-row';
          continueItems.slice(0, 8).forEach(({ item, show, meta }) => {
            const epMeta = meta && meta.episodes && item.epTag ? meta.episodes[item.epTag] : null;
            const thumb = (epMeta && epMeta.thumb) || (meta && meta.poster) || (item.remoteMatch ? tvBuildLanThumbUrl(item.remoteMatch.peer, item.remoteMatch.item) : '') || (typeof deckLocalThumb === 'function' ? deckLocalThumb(item.url) : '');
            const goodThumb = thumb && !/^data:image\/svg\+xml/i.test(thumb) ? thumb : '';
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'tv-continue-card';
            const titleText = show ? ((meta && meta.name) || show.name) : item.cleanTitle;
            const subText = (item.epTag ? item.epTag + ' · ' : '') + item.pct + '% watched' + (item.presentHere === false && item.remoteMatch ? (' · Stream from ' + tvDeviceDisplayName(item.remoteMatch.peer.deviceName, item.remoteMatch.peer.peerId, item.remoteMatch.peer.arch)) : '');
            card.innerHTML =
              '<div class="tv-continue-thumb">' +
                '<span>' + escHtml(item.epTag || titleText.slice(0, 2).toUpperCase()) + '</span>' +
                (goodThumb ? '<img src="' + escHtml(goodThumb) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
                '<i class="tv-ep-bar" style="width:' + Math.min(100, item.pct) + '%"></i>' +
              '</div>' +
              '<div class="tv-continue-info"><strong>' + escHtml(titleText) + '</strong><small>' + escHtml(subText) + '</small></div>';
            card.addEventListener('click', () => {
              if (item.presentHere === false && item.remoteMatch) tvStartLanStream(item, item.remoteMatch, close);
              else { tvRecordDeviceForUrl(item.url, { played: true }); loadUrl(item.url, activeSlot); close(); }
            });
            card.addEventListener('contextmenu', (e) => openItemContextMenu(e, item, card, titleText));
            cRow.appendChild(card);
          });
          cSec.appendChild(cRow);
          body.appendChild(cSec);
        }

        // Grid of TV series posters
        if (shows.length) {
          const sec = document.createElement('section');
          sec.className = 'tv-section';
          sec.innerHTML = '<h3 data-no-action-icon="">TV Series (' + shows.length + ')</h3>';
          const grid = document.createElement('div');
          grid.className = 'tv-poster-grid';
          shows.forEach((sh) => {
            const meta = tvShowMeta(sh, metaCache);
            const pct = sh.totalCount ? Math.round((sh.watchedCount / sh.totalCount) * 100) : 0;
            const allMissing = sh.checkedCount > 0 && sh.presentCount === 0;
            const partialMissing = sh.checkedCount > 0 && sh.presentCount > 0 && sh.presentCount < sh.totalCount;
            let devBadge = '';
            if (allMissing && sh.streamableCount > 0) {
              const firstMatchEp = sh.episodes.find(e => e.remoteMatch);
              const pName = firstMatchEp ? tvDeviceDisplayName(firstMatchEp.remoteMatch.peer.deviceName, firstMatchEp.remoteMatch.peer.peerId, firstMatchEp.remoteMatch.peer.arch) : tvDeviceDisplayName(sh.streamPeers[0] || sh.otherDevices[0] || 'LAN');
              devBadge = '<span class="tv-card-dev streamable">Stream · ' + escHtml(pName) + '</span>';
            } else if (allMissing) {
              const lbl = sh.otherDevices.length ? ('On ' + tvDeviceDisplayName(sh.otherDevices[0])) : 'Not on this PC';
              devBadge = '<span class="tv-card-dev missing">' + escHtml(lbl) + '</span>';
            } else if (partialMissing && sh.streamableCount > 0) {
              devBadge = '<span class="tv-card-dev streamable">' + sh.presentCount + '/' + sh.totalCount + ' local · LAN ready</span>';
            } else if (partialMissing) {
              devBadge = '<span class="tv-card-dev partial">' + sh.presentCount + '/' + sh.totalCount + ' local</span>';
            }
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'tv-show-card' + (allMissing && sh.streamableCount === 0 ? ' tv-missing-here' : '');
            card.innerHTML =
              '<div class="tv-card-poster">' +
                '<div class="tv-poster-ph">' + escHtml(sh.name.slice(0, 2).toUpperCase()) + '</div>' +
                (meta && meta.poster ? '<img src="' + escHtml(meta.poster) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
                '<span class="tv-card-seasons">' + sh.seasons.size + 'S · ' + sh.totalCount + 'E</span>' +
                devBadge +
                '<i class="tv-card-prog"><b style="width:' + pct + '%"></b></i>' +
              '</div>' +
              '<div class="tv-card-meta">' +
                '<strong>' + escHtml((meta && meta.name) || sh.name) + '</strong>' +
                '<small>' + sh.watchedCount + '/' + sh.totalCount + ' watched' + (sh.nextEp && sh.nextEp.epTag ? ' · Next ' + escHtml(sh.nextEp.epTag) : '') + '</small>' +
              '</div>';
            card.addEventListener('click', () => { selectedShow = sh.key; selectedSeason = null; render(); });
            card.addEventListener('contextmenu', (e) => openShowContextMenu(e, sh, meta, card));
            grid.appendChild(card);

            if (!Object.prototype.hasOwnProperty.call(metaCache, sh.key)) {
              metaCache[sh.key] = { pending: true, data: null };
              tvFetchMeta(sh.name).then((fresh) => {
                metaCache[sh.key] = { at: Date.now(), data: fresh };
                if (bd.isConnected && !selectedShow) render();
              });
            }
          });
          sec.appendChild(grid);
          body.appendChild(sec);
        }

        // Movies / standalone local files — same 2:3 poster card grid format as TV Series
        if (movies.length) {
          const sec = document.createElement('section');
          sec.className = 'tv-section';
          sec.innerHTML = '<h3 data-no-action-icon="">Movies &amp; Local Videos (' + movies.length + ')</h3>';
          const grid = document.createElement('div');
          grid.className = 'tv-poster-grid';
          const movieCache = tvMovieCacheRead();
          movies.forEach((m) => {
            const missingOffline = m.presentHere === false && !m.remoteMatch;
            const mKey = tvNormTitle(m.cleanTitle) + (m.year ? ':' + String(m.year) : '');
            const mCached = movieCache[mKey];
            const mMeta = (mCached && mCached.data) || null;
            let posterSrc = (mMeta && mMeta.poster) || '';
            if (!posterSrc && m.remoteMatch) {
              posterSrc = tvBuildLanThumbUrl(m.remoteMatch.peer, m.remoteMatch.item) || '';
            }
            if (!posterSrc && m.presentHere !== false && typeof deckTipThumb === 'function') {
              try { posterSrc = deckTipThumb(m.url) || ''; } catch (_) {}
            }

            const topBadge = [m.quality, m.year].filter(Boolean).join(' · ');
            let devBadge = '';
            if (m.presentHere !== false) {
              devBadge = '<span class="tv-card-dev local">On ' + escHtml(currentDeviceName || 'this PC') + '</span>';
            } else if (m.remoteMatch) {
              const pName = tvDeviceDisplayName(m.remoteMatch.peer.deviceName, m.remoteMatch.peer.peerId, m.remoteMatch.peer.arch);
              devBadge = '<span class="tv-card-dev streamable">Stream · ' + escHtml(pName) + '</span>';
            } else {
              const lbl = m.otherDevices && m.otherDevices.length ? ('On ' + tvDeviceDisplayName(m.otherDevices[0])) : 'Not on this PC';
              devBadge = '<span class="tv-card-dev missing">' + escHtml(lbl) + '</span>';
            }

            const progPct = m.watched ? 100 : Math.max(0, Math.min(100, Number(m.pct) || 0));
            const subTxt = m.watched ? '✓ Watched' : (m.pct > 0 ? (m.pct + '% watched') : (m.remoteMatch && m.remoteMatch.item && m.remoteMatch.item.size ? tvFmtBytes(m.remoteMatch.item.size) : 'Local video'));
            const monogram = (m.cleanTitle || 'MV').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'MV';

            const card = document.createElement('div');
            card.role = 'button';
            card.tabIndex = 0;
            card.className = 'tv-show-card tv-movie-card' + (missingOffline ? ' tv-missing-here' : '') + (m.watched ? ' watched' : '');
            card.innerHTML =
              '<div class="tv-card-poster">' +
                '<div class="tv-poster-ph">' + escHtml(monogram) + '</div>' +
                (posterSrc ? '<img src="' + escHtml(posterSrc) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
                (topBadge ? '<span class="tv-card-seasons">' + escHtml(topBadge) + '</span>' : '') +
                devBadge +
                '<i class="tv-card-prog"><b style="width:' + progPct + '%"></b></i>' +
              '</div>' +
              '<div class="tv-card-meta">' +
                '<strong title="' + escHtml(m.cleanTitle) + '">' + escHtml(m.cleanTitle) + '</strong>' +
                '<small>' + escHtml(subTxt) + '</small>' +
              '</div>';

            if (m.presentHere === false && m.remoteMatch) {
              const saveBtn = document.createElement('button');
              saveBtn.type = 'button';
              saveBtn.className = 'tv-movie-save-btn';
              saveBtn.setAttribute('data-no-action-icon', '');
              saveBtn.setAttribute('data-keep-action-label', '');
              saveBtn.title = 'Save a local copy from ' + (m.remoteMatch.peer.deviceName || 'LAN peer');
              saveBtn.textContent = '⬇ Save';
              saveBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof tvStartLanDownload === 'function') tvStartLanDownload(m, m.remoteMatch);
              });
              card.querySelector('.tv-card-poster')?.appendChild(saveBtn);
            }

            const playMovie = () => {
              if (m.presentHere !== false) {
                tvRecordDeviceForUrl(m.url, { played: true });
                loadUrl(m.url, activeSlot);
                close();
              } else if (m.remoteMatch) {
                tvStartLanStream(m, m.remoteMatch, close);
              } else if (typeof deckToast === 'function') {
                deckToast('This file is not on ' + (currentDeviceName || 'this PC') + ' and its source PC is offline.', 'info');
              }
            };
            card.addEventListener('click', playMovie);
            card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); playMovie(); } });
            card.addEventListener('contextmenu', (e) => openItemContextMenu(e, m, card, m.cleanTitle));
            grid.appendChild(card);

            if (mKey && !Object.prototype.hasOwnProperty.call(movieCache, mKey)) {
              movieCache[mKey] = { pending: true, data: null };
              tvFetchMovieMeta(m.cleanTitle, m.year).then((fresh) => {
                if (fresh && bd.isConnected && !selectedShow) render();
              });
            }
          });
          sec.appendChild(grid);
          body.appendChild(sec);
        }

        if (!shows.length && !movies.length) {
          if (filterQ) {
            body.innerHTML =
              '<div class="tv-lib-empty">' +
                '<strong>No shows or videos match “' + escHtml(searchEl.value.trim()) + '”</strong>' +
                '<p><button type="button" class="tv-lan-btn" id="tvClearSearchBtn">Clear search</button></p>' +
              '</div>';
            const clr = body.querySelector('#tvClearSearchBtn');
            if (clr) clr.addEventListener('click', () => { filterQ = ''; searchEl.value = ''; render(); });
          } else if (hereOnly) {
            body.innerHTML =
              '<div class="tv-lib-empty">' +
                '<strong>No local files found on ' + escHtml(currentDeviceName || 'this PC') + '</strong>' +
                '<p>The tracked shows and videos in your library were played on another device or moved. Turn off <b>This device only</b> to stream or save them.</p>' +
              '</div>';
          }
        }
      }

      activeModalRoot = bd;
      activeModalRoot._updateBatchBar = tvUpdateBatchBar;
      activeModalRender = () => { if (bd.isConnected) render(); };
      activeLanBarRender = () => { if (bd.isConnected) renderLanBar(); };
      render();

      const initialLib = tvCollectLocalLibrary({ includeRemotePeers: false });
      (async () => {
        if (initialLib.allUrls.length) {
          await tvCheckPresenceBatch(initialLib.allUrls);
          if (bd.isConnected) render();
        }
        await tvPublishSelfCatalog(true);
        await tvProbeRemotePeers();
        if (bd.isConnected) await tvRefreshLanActivity();
      })().catch(() => {});

      activityPollT = setInterval(() => {
        if (!bd.isConnected) { clearInterval(activityPollT); activityPollT = 0; return; }
        if (document.hidden) return;
        tvRefreshLanActivity().catch(() => {});
      }, 5000);

      try { bd.querySelector('.tv-lib-modal').focus({ preventScroll: true }); } catch (_) {}
      return bd;
    }

    // ─── Auto-Next Episode Countdown Overlay ("Next Episode in 10s") ───
    const dismissedForUrl = new Set();
    const activeOverlays = new Map();

    function clearNextOverlay(slotIdx) {
      const st = activeOverlays.get(slotIdx);
      if (!st) return;
      clearInterval(st.timer);
      if (st.el && st.el.isConnected) st.el.remove();
      activeOverlays.delete(slotIdx);
    }

    function showNextEpisodeOverlay(slotIdx, currentUrl, nextInfo) {
      if (activeOverlays.has(slotIdx)) return;
      const frame = frames[slotIdx];
      if (!frame) return;
      let secLeft = TV_COUNTDOWN_SEC;
      const ep = nextInfo.episode;
      const isStreamNext = ep.presentHere === false && !!ep.remoteMatch;
      const el = document.createElement('div');
      el.className = 'tv-next-overlay';
      el.setAttribute('role', 'status');
      el.innerHTML =
        '<div class="tv-next-head">' + (isStreamNext ? 'Streaming next in ' : 'Up next in ') + '<b class="tv-next-sec">' + secLeft + '</b>s</div>' +
        '<div class="tv-next-title">' + escHtml(ep.cleanTitle) + '</div>' +
        '<div class="tv-next-bar"><i style="width:100%"></i></div>' +
        '<div class="tv-next-acts">' +
          '<button type="button" class="primary tv-next-go" data-keep-action-label="">' + (isStreamNext ? 'Stream now' : 'Play now') + '</button>' +
          '<button type="button" class="tv-next-cancel" data-keep-action-label="">Cancel</button>' +
        '</div>';
      frame.appendChild(el);

      const playNow = () => {
        clearNextOverlay(slotIdx);
        try {
          if (isStreamNext) tvStartLanStream(ep, ep.remoteMatch, null, slotIdx);
          else loadUrl(ep.url, slotIdx);
        } catch (_) {}
      };
      el.querySelector('.tv-next-go').addEventListener('click', (e) => { e.stopPropagation(); playNow(); });
      el.querySelector('.tv-next-cancel').addEventListener('click', (e) => {
        e.stopPropagation();
        dismissedForUrl.add(String(currentUrl).toLowerCase());
        clearNextOverlay(slotIdx);
      });

      const secEl = el.querySelector('.tv-next-sec');
      const barEl = el.querySelector('.tv-next-bar > i');
      const timer = setInterval(() => {
        const s = slots[slotIdx];
        if (!el.isConnected || !s || String(s.url || '').toLowerCase() !== String(currentUrl).toLowerCase()) {
          clearNextOverlay(slotIdx);
          return;
        }
        secLeft--;
        if (secLeft <= 0) { playNow(); return; }
        if (secEl) secEl.textContent = String(secLeft);
        if (barEl) barEl.style.width = Math.max(0, Math.round((secLeft / TV_COUNTDOWN_SEC) * 100)) + '%';
      }, 1000);

      activeOverlays.set(slotIdx, { el, timer, url: currentUrl });
    }

    function pollAutoNext() {
      try {
        const n = typeof layoutCount === 'number' ? layoutCount : 1;
        for (let i = 0; i < n; i++) {
          const s = slots[i];
          const url = s && s.url;
          const lanOrigin = url ? lanStreamOriginMap.get(String(url)) : null;
          if (!url || (!/^file:/i.test(String(url)) && !lanOrigin)) {
            clearNextOverlay(i);
            continue;
          }
          if (!lanOrigin) tvRecordDeviceForUrl(url, { played: true });
          const v = screens[i] && screens[i].querySelector('video');
          if (!v || !isFinite(v.duration) || v.duration < 30) continue;
          // Mirror LAN stream progress back onto the canonical episode URL in deck_resume_v1.
          if (lanOrigin && lanOrigin.originUrl && v.currentTime > 5) {
            try {
              const map = JSON.parse(localStorage.getItem('deck_resume_v1') || '{}') || {};
              const cur = map[lanOrigin.originUrl] || { u: lanOrigin.originUrl, label: lanOrigin.cleanTitle };
              if (Math.abs((Number(cur.t) || 0) - v.currentTime) >= 5) {
                map[lanOrigin.originUrl] = Object.assign({}, cur, {
                  u: lanOrigin.originUrl,
                  t: Math.floor(v.currentTime),
                  dur: Math.floor(v.duration),
                  at: Date.now()
                });
                localStorage.setItem('deck_resume_v1', JSON.stringify(map));
              }
            } catch (_) {}
          }
          if (dismissedForUrl.has(String(url).toLowerCase())) continue;
          const rem = v.duration - v.currentTime;
          if ((v.ended || (!v.paused && rem <= TV_NEXT_LEAD_SEC && rem > 0)) && !activeOverlays.has(i)) {
            const nxt = tvFindNextEpisode(url);
            if (nxt) showNextEpisodeOverlay(i, url, nxt);
          }
        }
      } catch (_) {}
    }
    if (typeof deckEvery === 'function') deckEvery(1000, pollAutoNext);
    else setInterval(pollAutoNext, 1000);

    // Publish this PC's verified local files to the LAN server after startup settles,
    // and re-publish + re-probe automatically whenever Cloud Sync finishes a sync.
    setTimeout(() => { tvPublishSelfCatalog(false).catch(() => {}); }, 4500);
    window.addEventListener('deck-cloud-sync-applied', () => {
      tvPublishSelfCatalog(true).then(() => {
        if (activeModalRoot && activeModalRoot.isConnected) return tvProbeRemotePeers();
      }).catch(() => {});
    });

    // Existing TV & Local Library entry point only (no extra separate actions).
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !document.getElementById('tvLibraryBtn')) {
        const b = document.createElement('button');
        b.type = 'button';
        b.id = 'tvLibraryBtn';
        b.textContent = 'TV & Local Library…';
        b.title = 'Browse local TV series by show, season & episode with poster art, auto-next, and cross-device streaming';
        b.addEventListener('click', () => tvOpenModal());
        menu.appendChild(b);
      }
      if (typeof deckPaletteExtra !== 'undefined' && Array.isArray(deckPaletteExtra)) {
        deckPaletteExtra.push({
          label: 'TV & Local Series Library…',
          run: () => tvOpenModal(),
          icon: 'tvSeries',
          hay: 'tv series local library episodes seasons posters movies shows stream transfer lan'
        });
      }
    } catch (_) {}

    try {
      if (typeof deckTipThumb === 'function') {
        const __tipTvLan = deckTipThumb;
        deckTipThumb = function(url) {
          const u = String(url || '');
          if (u && lanStreamThumbMap.has(u)) return lanStreamThumbMap.get(u);
          const origin = u ? lanStreamOriginMap.get(u) : null;
          if (origin) {
            const th = origin.thumb || tvLookupCachedThumb(origin.show, origin.epTag, origin.originUrl);
            if (th) { lanStreamThumbMap.set(u, th); origin.thumb = th; return th; }
          }
          return __tipTvLan.apply(this, arguments);
        };
      }
    } catch (_) {}

    window.deckParseLocalMedia = deckParseLocalMedia;
    try {
      Object.assign(window.__deck25 || (window.__deck25 = {}), {
        tvParseLocal: deckParseLocalMedia,
        tvConsolidateShows: tvConsolidateShowGroups,
        tvLibraryShows: tvCollectLocalLibrary,
        tvLibraryOpen: tvOpenModal,
        tvNextEpisode: tvFindNextEpisode,
        tvCheckPresence: tvCheckPresenceBatch,
        tvDeviceMap: tvDevMapRead,
        tvDeviceName: () => currentDeviceName,
        tvRecordDevice: tvRecordDeviceForUrl,
        tvLanPublish: tvPublishSelfCatalog,
        tvLanProbe: tvProbeRemotePeers,
        tvLanRefreshActivity: tvRefreshLanActivity,
        tvLanStopStream: (sid) => (window.deck && typeof window.deck.lanStopStream === 'function' ? window.deck.lanStopStream(sid) : Promise.resolve({ ok: false })),
        tvLanState: () => lanState,
        tvSetLanThumb: tvSetLanStreamThumb,
        tvTipThumb: (u) => (typeof deckTipThumb === 'function' ? deckTipThumb(u) : ''),
        tvActiveSlotInfo: () => {
          const s = (typeof slots !== 'undefined' && slots[activeSlot]) ? slots[activeSlot] : null;
          return {
            url: (s && s.url) || '',
            label: (s && s.parsed && s.parsed.label) || ''
          };
        }
      });
    } catch (_) {}
  })();
