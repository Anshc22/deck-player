  // ═══ Supabase Multi-Device Encrypted Cloud Sync ═══
  // Delta-syncs partitioned buckets (settings, library, queue, favorites,
  // playlists, history, resume, layouts, ai_meta, plus main-process extras,
  // E2EE static secrets & OAuth tokens with refresh-rotation safeguard).
  // Per-device settings (uiScale, window bounds, folder paths, local REST token,
  // website cookies, local media files) stay local by design.
  const CS_PER_DEVICE_SETTINGS = new Set([
    'uiScale', 'startWithWindows', 'openAtLogin', 'startMinimized', 'minimizeToTray',
    'mediaSaveDir', 'mediaAskLastDir', 'lanTransferDir', 'deviceDisplayName', 'localFolders', 'watchedFolders', 'restApiToken'
  ]);
  const CS_SECRET_SETTINGS = new Set([
    'twitchClientSecret', 'youtubeApiKey', 'youtubeClientSecret',
    'spotifyClientSecret', 'kickClientSecret', 'aiKey', 'aiVaultJson'
  ]);
  const CS_SKIP_LOCAL_KEYS = new Set([
    'deck_ai_key', 'deck_ai_vault_v1', 'deck_rest_token', 'deck_dir_meta_v1',
    'deck_cs_sync_base_v1',
    // Disposable/regenerable caches & machine telemetry (keeps buckets compact on free tier).
    'deck_emotes_v1', 'deck_vbfeed_v1', 'deck_vinfo_v1', 'deck_embed_cache_v1',
    'deck_avatars_v1', 'deck_avatars_v2', 'deck_resume_thumbs_v1',
    'deck_memory_trend_v1', 'deck_uploads_v1', 'deck_live_starts_v1',
    'deck_hist_ai_profiles_v1', 'deck_net_hist_v1', 'deck_workspace_revisions_v1',
    'deck_transcript_v1',
    // Per-device volatile crash-recovery & UI scroll/workspace state (prevents 2-PC ping-pong churn).
    'deck_crash_layout_v1', 'deck_resident_workspaces_v2', 'deck_library_workspaces_v1',
    'deck_library_workspace'
  ]);
  const CS_SKIP_KEY_RE = /^deck_(?:crash_|cache_|tmp_|perf_|diag_|dgg_cache|last_err|toast_|tip_)/i;
  const CS_SYNC_BASE_KEY = 'deck_cs_sync_base_v1';
  const CS_TOMBSTONE_TTL_MS = 30 * 24 * 3600 * 1000;
  const CS_TOMBSTONE_MAX = 1000;
  const CS_TOMBSTONE_MAP = {
    deck_play_queue_v1: 'deck_cs_del_queue_v1',
    deck_favorites_v1: 'deck_cs_del_favorites_v1',
    deck_watchlater_v1: 'deck_cs_del_watchlater_v1'
  };
  const CS_TOMBSTONE_KEY_SET = new Set(Object.values(CS_TOMBSTONE_MAP));
  const CS_URL_ARRAY_KEYS = new Set([
    'deck_yt_queue_v1', 'deck_play_queue_v1', 'deck_favorites_v1',
    'deck_watchlater_v1', 'deck_recent_v1'
  ]);
  const CS_TS_MAP_KEYS = new Set([
    'deck_resume_v1', 'deck_watched_v1', 'deck_series_pos_v1',
    'deck_speed_mem_v1', 'deck_viewed_channels_v1'
  ]);

  const CS_LOCAL_MEDIA_MAP_KEYS = new Set([
    'deck_resume_v1', 'deck_watched_v1', 'deck_series_pos_v1', 'deck_speed_mem_v1'
  ]);
  const CS_LOCAL_MEDIA_FILTER_KEYS = new Set([
    'deck_yt_queue_v1', 'deck_play_queue_v1', 'deck_favorites_v1',
    'deck_watchlater_v1', 'deck_recent_v1', 'deck_playlists_v1',
    'deck_resume_v1', 'deck_watched_v1', 'deck_series_pos_v1', 'deck_speed_mem_v1'
  ]);

  function csIsLocalMediaUrl(u) {
    const s = String(u || '').trim();
    if (!s) return false;
    if (/^(file|blob|local):/i.test(s)) return true;
    if (/^[A-Za-z]:[\\/]/.test(s) || /^\\\\/.test(s)) return true;
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/__media\//i.test(s) || /^\/__media\//i.test(s)) return true;
    if (/^https?:\/\/[^/]+\/lan\/(?:stream|sub)\//i.test(s)) return true;
    return false;
  }

  function csIsLocalMediaItem(item) {
    if (!item) return false;
    if (typeof item === 'string') return csIsLocalMediaUrl(item);
    if (typeof item === 'object') {
      if (item.blobUrl || item.localPath || item.filePath) return true;
      if (typeof item.kind === 'string' && /^local/i.test(item.kind)) return true;
      if (item.parsed && typeof item.parsed === 'object' && (item.parsed.blobUrl || /^local/i.test(String(item.parsed.kind || '')))) return true;
      return csIsLocalMediaUrl(item.url || item.src || '');
    }
    return false;
  }

  function csStripLocalItems(key, raw) {
    if (!CS_LOCAL_MEDIA_FILTER_KEYS.has(key) || typeof raw !== 'string') return raw;
    try {
      const parsed = JSON.parse(raw);
      if ((key === 'deck_yt_queue_v1' || key === 'deck_play_queue_v1') && parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
        const items = parsed.items.filter(it => !csIsLocalMediaItem(it));
        if (key === 'deck_yt_queue_v1') {
          // Strip per-device playback pointer (index) so clicking Play on another PC
          // never changes the cloud hash or triggers a spurious Library push/conflict.
          const out = { items, index: 0 };
          if (Number(parsed.updatedAt) > 0) out.updatedAt = Number(parsed.updatedAt);
          return JSON.stringify(out);
        }
        const maxIdx = items.length ? items.length - 1 : -1;
        const idx = typeof parsed.index === 'number' ? Math.min(parsed.index, maxIdx) : -1;
        return JSON.stringify(Object.assign({}, parsed, { items, index: idx }));
      }
      if (Array.isArray(parsed)) {
        return JSON.stringify(parsed.filter(it => !csIsLocalMediaItem(it)));
      }
      if (key === 'deck_playlists_v1' && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const out = {};
        for (const [name, list] of Object.entries(parsed)) {
          out[name] = Array.isArray(list) ? list.filter(it => !csIsLocalMediaItem(it)) : list;
        }
        return JSON.stringify(out);
      }
      if (CS_LOCAL_MEDIA_MAP_KEYS.has(key) && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const out = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (csIsLocalMediaUrl(k) || csIsLocalMediaItem(v)) continue;
          out[k] = v;
        }
        return JSON.stringify(out);
      }
    } catch (_) {}
    return raw;
  }

  function csPreserveLocalItems(key, localRaw, incomingRaw) {
    if (!CS_LOCAL_MEDIA_FILTER_KEYS.has(key) || typeof incomingRaw !== 'string') return incomingRaw;
    try {
      const inc = JSON.parse(incomingRaw);
      const cur = localRaw ? JSON.parse(localRaw) : null;
      const appendUnique = (cleanList, localList) => {
        const seen = new Set(cleanList.map(csItemKey).filter(Boolean));
        const out = cleanList.slice();
        for (const it of localList) {
          const k = csItemKey(it);
          if (k && seen.has(k)) continue;
          if (k) seen.add(k);
          out.push(it);
        }
        return out;
      };
      if ((key === 'deck_yt_queue_v1' || key === 'deck_play_queue_v1') && inc && typeof inc === 'object' && Array.isArray(inc.items)) {
        const clean = inc.items.filter(it => !csIsLocalMediaItem(it));
        const localOnly = (cur && Array.isArray(cur.items)) ? cur.items.filter(csIsLocalMediaItem) : [];
        const mergedItems = appendUnique(clean, localOnly);
        const keepIdx = (key === 'deck_yt_queue_v1' && cur && typeof cur.index === 'number')
          ? Math.max(0, Math.min(cur.index, Math.max(0, mergedItems.length - 1)))
          : inc.index;
        return JSON.stringify(Object.assign({}, inc, { items: mergedItems, index: keepIdx }));
      }
      if (Array.isArray(inc)) {
        const clean = inc.filter(it => !csIsLocalMediaItem(it));
        const localOnly = Array.isArray(cur) ? cur.filter(csIsLocalMediaItem) : [];
        return JSON.stringify(appendUnique(clean, localOnly));
      }
      if (key === 'deck_playlists_v1' && inc && typeof inc === 'object' && !Array.isArray(inc)) {
        const out = {};
        const names = new Set([...Object.keys(inc), ...(cur && typeof cur === 'object' && !Array.isArray(cur) ? Object.keys(cur) : [])]);
        for (const name of names) {
          const incList = Array.isArray(inc[name]) ? inc[name].filter(it => !csIsLocalMediaItem(it)) : [];
          const curLocal = (cur && Array.isArray(cur[name])) ? cur[name].filter(csIsLocalMediaItem) : [];
          if (inc[name] !== undefined || curLocal.length) out[name] = appendUnique(incList, curLocal);
        }
        return JSON.stringify(out);
      }
      if (CS_LOCAL_MEDIA_MAP_KEYS.has(key) && inc && typeof inc === 'object' && !Array.isArray(inc)) {
        const out = {};
        for (const [k, v] of Object.entries(inc)) {
          if (csIsLocalMediaUrl(k) || csIsLocalMediaItem(v)) continue;
          out[k] = v;
        }
        if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
          for (const [k, v] of Object.entries(cur)) {
            if (csIsLocalMediaUrl(k) || csIsLocalMediaItem(v)) out[k] = v;
          }
        }
        return JSON.stringify(out);
      }
    } catch (_) {}
    return incomingRaw;
  }

  function csMainWindow() {
    try {
      if (typeof deckSessionMainWindow === 'function') return !!deckSessionMainWindow() && !/[?&]panel=/.test(location.search);
    } catch (_) {}
    return !/[?&](panel|deckwindow|pip|workspace)=/.test(location.search);
  }

  function csBucketForLocalKey(key) {
    if (key === 'deck_yt_queue_v1' || key === 'deck_cs_del_library_v1') return 'library';
    if (key === 'deck_play_queue_v1' || key === 'deck_cs_del_queue_v1') return 'queue';
    if (key === 'deck_favorites_v1' || key === 'deck_cs_del_favorites_v1' || /^deck_(fav_|groups)/i.test(key)) return 'favorites';
    if (key === 'deck_watchlater_v1' || key === 'deck_cs_del_watchlater_v1' || key === 'deck_playlists_v1' || key === 'deck_recent_v1') return 'playlists';
    if (key === 'deck_watched_v1' || key === 'deck_viewed_channels_v1' || key === 'deck_local_device_map_v1' || key === 'deck_lan_peers_v1' || key === 'deck_device_aliases_v1' || /(^|_)hist/i.test(key)) return 'history';
    if (key === 'deck_resume_v1' || key === 'deck_series_pos_v1' || key === 'deck_speed_mem_v1' || key === 'deck_speed_defaults_v1' || key === 'deck_watched_pct' || key === 'deck_finish_overrides_v1') return 'resume';
    if (key === 'deck_layout_presets_v1' || key === 'deck_global_hotkeys' || /^deck_(shortcut|pin|theme|custom_theme)/i.test(key)) return 'layouts';
    return 'ai_meta';
  }

  function csOnlineKeysFromRaw(listKey, raw) {
    const out = new Set();
    if (!raw || typeof raw !== 'string') return out;
    try {
      const parsed = JSON.parse(raw);
      const arr = (listKey === 'deck_yt_queue_v1' || listKey === 'deck_play_queue_v1')
        ? (parsed && Array.isArray(parsed.items) ? parsed.items : [])
        : (Array.isArray(parsed) ? parsed : []);
      for (const it of arr) {
        if (csIsLocalMediaItem(it)) continue;
        const k = csItemKey(it);
        if (k) out.add(k);
      }
    } catch (_) {}
    return out;
  }

  function csPruneTombstones(map, nowMs) {
    const now = nowMs || Date.now();
    const entries = [];
    for (const [k, ts] of Object.entries(map || {})) {
      const n = Number(ts) || 0;
      if (k && n > 0 && (now - n) <= CS_TOMBSTONE_TTL_MS) entries.push([k, n]);
    }
    if (entries.length > CS_TOMBSTONE_MAX) {
      entries.sort((a, b) => b[1] - a[1]);
      entries.length = CS_TOMBSTONE_MAX;
    }
    const out = {};
    for (const [k, n] of entries) out[k] = n;
    return out;
  }

  function csReadJsonObj(key) {
    try {
      const v = JSON.parse(localStorage.getItem(key) || '{}');
      return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
    } catch (_) { return {}; }
  }

  function csSyncTombstonesFromLocal() {
    const base = csReadJsonObj(CS_SYNC_BASE_KEY);
    const now = Date.now();
    for (const [listKey, delKey] of Object.entries(CS_TOMBSTONE_MAP)) {
      const prevArr = Array.isArray(base[listKey]) ? base[listKey] : null;
      if (!prevArr) continue;
      const curKeys = csOnlineKeysFromRaw(listKey, localStorage.getItem(listKey));
      const delMap = csReadJsonObj(delKey);
      let changed = false;
      for (const k of prevArr) {
        if (k && !curKeys.has(k) && !delMap[k]) {
          delMap[k] = now;
          changed = true;
        }
      }
      for (const k of curKeys) {
        if (delMap[k]) {
          delete delMap[k];
          changed = true;
        }
      }
      if (changed) {
        try { localStorage.setItem(delKey, JSON.stringify(csPruneTombstones(delMap, now))); } catch (_) {}
      }
    }
  }

  function csUpdateSyncBaseline() {
    const base = {};
    for (const listKey of Object.keys(CS_TOMBSTONE_MAP)) {
      base[listKey] = Array.from(csOnlineKeysFromRaw(listKey, localStorage.getItem(listKey)));
    }
    try { localStorage.setItem(CS_SYNC_BASE_KEY, JSON.stringify(base)); } catch (_) {}
  }

  function csCollectRendererState() {
    try { if (typeof deckPrefsFlush === 'function') deckPrefsFlush(); } catch (_) {}
    try { csSyncTombstonesFromLocal(); } catch (_) {}
    const buckets = {
      settings: {},
      library: {},
      queue: {},
      favorites: {},
      playlists: {},
      history: {},
      resume: {},
      layouts: {},
      ai_meta: {}
    };
    const subsSecrets = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('deck_') || CS_SKIP_LOCAL_KEYS.has(key) || CS_SKIP_KEY_RE.test(key)) continue;
      const raw = localStorage.getItem(key);
      if (raw == null) continue;
      if (key === 'deck_subs_v1') {
        try {
          const parsed = JSON.parse(raw || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            if (parsed.pass) subsSecrets.pass = String(parsed.pass);
            if (parsed.key) subsSecrets.key = String(parsed.key);
            const clean = Object.assign({}, parsed);
            delete clean.pass;
            delete clean.key;
            buckets.ai_meta[key] = JSON.stringify(clean);
            continue;
          }
        } catch (_) {}
      }
      if (key === 'deck_lan_peers_v1') {
        try {
          const parsed = JSON.parse(raw || '{}');
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const clean = {};
            for (const [pid, peer] of Object.entries(parsed)) {
              if (!peer || typeof peer !== 'object') continue;
              const pCopy = Object.assign({}, peer);
              // Strip volatile LAN heartbeat timestamps so discovery pings never churn the history bucket.
              delete pCopy.lastSeen;
              delete pCopy.seenAt;
              delete pCopy.checkedAt;
              delete pCopy.rttMs;
              delete pCopy.updatedAt;
              clean[pid] = pCopy;
            }
            buckets.history[key] = JSON.stringify(clean);
            continue;
          }
        } catch (_) {}
      }
      const b = csBucketForLocalKey(key);
      buckets[b][key] = csStripLocalItems(key, raw);
    }
    const cleanSettings = {};
    const srcSettings = (typeof appSettings === 'object' && appSettings) ? appSettings : {};
    for (const [k, v] of Object.entries(srcSettings)) {
      if (CS_PER_DEVICE_SETTINGS.has(k) || CS_SECRET_SETTINGS.has(k)) continue;
      if (['__proto__', 'constructor', 'prototype'].includes(k)) continue;
      cleanSettings[k] = v;
    }
    buckets.settings = cleanSettings;
    return { rendererBuckets: buckets, subsSecrets };
  }

  function csItemKey(it) {
    if (typeof it === 'string') return it;
    if (it && typeof it === 'object') return String(it.url || it.id || it.key || '');
    return '';
  }

  function csItemTs(it) {
    if (!it || typeof it !== 'object') return 0;
    return Number(it.updatedAt || it.last || it.at || it.ts || it.addedAt || it.watchedAt || it.t || 0) || 0;
  }

  function csMergeTombstonesRaw(localRaw, remoteRaw) {
    const l = (() => { try { const v = JSON.parse(localRaw || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; } })();
    const r = (() => { try { const v = JSON.parse(remoteRaw || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; } })();
    const merged = Object.assign({}, l);
    for (const [k, ts] of Object.entries(r)) {
      const n = Number(ts) || 0;
      if (n > (Number(merged[k]) || 0)) merged[k] = n;
    }
    return JSON.stringify(csPruneTombstones(merged, Date.now()));
  }

  function csMergeLocalValue(key, localRaw, remoteRaw, tombstones, opts) {
    if (CS_TOMBSTONE_KEY_SET.has(key)) return csMergeTombstonesRaw(localRaw, remoteRaw);
    if (localRaw == null) return remoteRaw;
    if (remoteRaw == null) return localRaw;
    if (localRaw === remoteRaw && (!tombstones || !Object.keys(tombstones).length)) return localRaw;
    try {
      const l = JSON.parse(localRaw);
      const r = JSON.parse(remoteRaw);
      // Library (deck_yt_queue_v1) syncs by latest updated state across devices:
      // whichever device updated the library most recently becomes the exact
      // authoritative list (additions, removals, and order) for all devices.
      if (key === 'deck_yt_queue_v1' && l && r && typeof l === 'object' && typeof r === 'object' && Array.isArray(l.items) && Array.isArray(r.items)) {
        const localTs = Number(l.updatedAt) || 0;
        const remoteMetaTs = (opts && opts.remoteUpdatedAt) ? (Date.parse(opts.remoteUpdatedAt) || 0) : 0;
        const remoteTs = Number(r.updatedAt) || remoteMetaTs;
        const winner = localTs > remoteTs ? l : (remoteTs > localTs ? r : r);
        const items = winner.items.filter(it => !csIsLocalMediaItem(it));
        return JSON.stringify({
          items,
          index: 0,
          updatedAt: Math.max(localTs, remoteTs) || Date.now()
        });
      }
      const delMap = (tombstones && typeof tombstones === 'object') ? tombstones : null;
      const isDeleted = (item) => {
        if (!delMap) return false;
        const k = csItemKey(item);
        if (!k) return false;
        const delTs = Number(delMap[k]) || 0;
        if (!delTs) return false;
        const itemTs = Number((item && typeof item === 'object') ? (item.addedAt || item.updatedAt || item.at || 0) : 0) || 0;
        return itemTs <= delTs;
      };
      const mergeUrlArr = (la, ra) => {
        const byKey = new Map();
        const order = [];
        const add = (item, fromRemote) => {
          if (isDeleted(item)) return;
          const k = csItemKey(item);
          if (!k) return;
          if (!byKey.has(k)) { byKey.set(k, item); order.push(k); return; }
          const prev = byKey.get(k);
          if (csItemTs(item) > csItemTs(prev) || (fromRemote && csItemTs(item) === csItemTs(prev))) {
            byKey.set(k, item);
          }
        };
        ra.forEach(it => add(it, true));
        la.forEach(it => add(it, false));
        return order.map(k => byKey.get(k));
      };
      if (CS_URL_ARRAY_KEYS.has(key) && Array.isArray(l) && Array.isArray(r)) {
        return JSON.stringify(mergeUrlArr(l, r));
      }
      if (key === 'deck_play_queue_v1' && l && r && typeof l === 'object' && typeof r === 'object' && Array.isArray(l.items) && Array.isArray(r.items)) {
        const items = mergeUrlArr(l.items, r.items);
        const maxIdx = items.length ? items.length - 1 : -1;
        const rawIdx = typeof r.index === 'number' ? r.index : (typeof l.index === 'number' ? l.index : -1);
        return JSON.stringify(Object.assign({}, l, r, { items, index: Math.min(rawIdx, maxIdx) }));
      }
      if (key === 'deck_watched_v1' && l && r && typeof l === 'object' && typeof r === 'object' && !Array.isArray(l) && !Array.isArray(r)) {
        const out = Object.assign({}, l);
        for (const [k, rv] of Object.entries(r)) {
          const lv = out[k];
          if (lv == null) { out[k] = rv; continue; }
          if (typeof lv === 'object' && typeof rv === 'object') {
            const lt = Number(lv.last || lv.updatedAt || lv.at || 0) || 0;
            const rt = Number(rv.last || rv.updatedAt || rv.at || 0) || 0;
            const winner = rt >= lt ? rv : lv;
            const other = rt >= lt ? lv : rv;
            const merged = Object.assign({}, other, winner);
            if (!winner.manualUnwatched) {
              const maxPos = Math.max(Number(lv.max) || 0, Number(rv.max) || 0);
              if (maxPos > 0) merged.max = maxPos;
              const dur = Number(winner.dur) || Number(other.dur) || 0;
              if (dur > 0) merged.dur = dur;
              if (lv.done || rv.done) merged.done = true;
            }
            const firsts = [Number(lv.first) || 0, Number(rv.first) || 0].filter(Boolean);
            if (firsts.length) merged.first = Math.min(...firsts);
            const last = Math.max(lt, rt);
            if (last > 0) merged.last = last;
            out[k] = merged;
          } else {
            out[k] = rv;
          }
        }
        return JSON.stringify(out);
      }
      if (key === 'deck_device_aliases_v1' && l && r && typeof l === 'object' && typeof r === 'object' && !Array.isArray(l) && !Array.isArray(r)) {
        const out = Object.assign({}, l);
        for (const [k, rv] of Object.entries(r)) {
          const lv = out[k];
          if (!lv || typeof lv !== 'object') { out[k] = rv; continue; }
          if (!rv || typeof rv !== 'object') continue;
          out[k] = (Number(rv.updatedAt) || 0) >= (Number(lv.updatedAt) || 0) ? rv : lv;
        }
        return JSON.stringify(out);
      }
      if (key === 'deck_lan_peers_v1' && l && r && typeof l === 'object' && typeof r === 'object' && !Array.isArray(l) && !Array.isArray(r)) {
        const now = Date.now();
        const maxAge = 30 * 24 * 3600 * 1000;
        const out = {};
        const ids = new Set([...Object.keys(l), ...Object.keys(r)]);
        for (const pid of ids) {
          const lv = (l[pid] && typeof l[pid] === 'object') ? l[pid] : null;
          const rv = (r[pid] && typeof r[pid] === 'object') ? r[pid] : null;
          const lt = lv ? (Number(lv.updatedAt) || 0) : 0;
          const rt = rv ? (Number(rv.updatedAt) || 0) : 0;
          const pick = (!lv) ? rv : (!rv) ? lv : (rt >= lt ? rv : lv);
          if (!pick) continue;
          const ts = Number(pick.updatedAt) || 0;
          if (ts > 0 && (now - ts) > maxAge) continue;
          out[pid] = pick;
        }
        return JSON.stringify(out);
      }
      if (key === 'deck_local_device_map_v1' && l && r && typeof l === 'object' && typeof r === 'object' && !Array.isArray(l) && !Array.isArray(r)) {
        const out = Object.assign({}, l);
        for (const [k, rv] of Object.entries(r)) {
          const lv = out[k];
          if (!lv || typeof lv !== 'object') { out[k] = rv; continue; }
          if (!rv || typeof rv !== 'object') continue;
          const devs = Array.from(new Set([...(Array.isArray(lv.devices) ? lv.devices : []), ...(Array.isArray(rv.devices) ? rv.devices : [])].filter(Boolean)));
          const lt = Number(lv.lastPlayedAt) || 0;
          const rt = Number(rv.lastPlayedAt) || 0;
          const seenMap = Object.assign({}, lv.lastSeenByDevice || {}, rv.lastSeenByDevice || {});
          out[k] = {
            devices: devs,
            lastDevice: rt >= lt ? (rv.lastDevice || lv.lastDevice || '') : (lv.lastDevice || rv.lastDevice || ''),
            lastPlayedAt: Math.max(lt, rt),
            lastSeenByDevice: seenMap
          };
        }
        return JSON.stringify(out);
      }
      if (CS_TS_MAP_KEYS.has(key) && l && r && typeof l === 'object' && typeof r === 'object' && !Array.isArray(l) && !Array.isArray(r)) {
        const out = Object.assign({}, l);
        for (const [k, rv] of Object.entries(r)) {
          const lv = out[k];
          if (lv == null) { out[k] = rv; continue; }
          if (typeof lv === 'object' && typeof rv === 'object') {
            const lt = csItemTs(lv), rt = csItemTs(rv);
            const pickRemote = rt > lt || (rt === lt && Number(rv.t || rv.max || rv.secs || 0) > Number(lv.t || lv.max || lv.secs || 0));
            const winner = pickRemote ? rv : lv;
            const other = pickRemote ? lv : rv;
            out[k] = (key === 'deck_resume_v1' && !winner.dur && other.dur) ? Object.assign({}, winner, { dur: other.dur }) : winner;
          } else if (typeof lv === 'number' && typeof rv === 'number') {
            out[k] = Math.max(lv, rv);
          } else {
            out[k] = rv;
          }
        }
        return JSON.stringify(out);
      }
      if (key === 'deck_speed_defaults_v1' && l && r && typeof l === 'object' && typeof r === 'object') {
        return JSON.stringify({
          plat: Object.assign({}, (l.plat && typeof l.plat === 'object') ? l.plat : {}, (r.plat && typeof r.plat === 'object') ? r.plat : {}),
          chan: Object.assign({}, (l.chan && typeof l.chan === 'object') ? l.chan : {}, (r.chan && typeof r.chan === 'object') ? r.chan : {})
        });
      }
      if ((key === 'deck_shortcuts_v1' || key === 'deck_speed_profiles_v1') && l && r && typeof l === 'object' && typeof r === 'object' && !Array.isArray(l) && !Array.isArray(r)) {
        return JSON.stringify(Object.assign({}, l, r));
      }
      if (/(^|_)hist/i.test(key) && Array.isArray(l) && Array.isArray(r)) {
        const seen = new Map();
        for (const it of [...r, ...l]) {
          const k = csItemKey(it) + '|' + csItemTs(it);
          if (!seen.has(k)) seen.set(k, it);
        }
        const merged = Array.from(seen.values()).sort((a, b) => csItemTs(b) - csItemTs(a)).slice(0, 5000);
        return JSON.stringify(merged);
      }
    } catch (_) {}
    return remoteRaw;
  }

  async function csApplyPulled(res, preSyncRaw) {
    const pulled = (res && res.pulled) || {};
    const pulledMeta = (res && res.pulledMeta) || {};
    const mergedToPush = {};
    let localChanged = false;
    let settingsChanged = false;

    for (const [bucket, val] of Object.entries(pulled)) {
      const isConflict = !!(val && typeof val === 'object' && val.__conflict === true);
      const remoteData = isConflict ? val.remote : val;
      const meta = isConflict ? val : (pulledMeta[bucket] || {});
      if (!remoteData || typeof remoteData !== 'object') continue;

      if (bucket === 'settings') {
        const nextSettings = {};
        for (const [k, v] of Object.entries(remoteData)) {
          if (CS_PER_DEVICE_SETTINGS.has(k) || CS_SECRET_SETTINGS.has(k)) continue;
          if (['__proto__', 'constructor', 'prototype'].includes(k)) continue;
          nextSettings[k] = v;
        }
        if (Object.keys(nextSettings).length && window.deck && window.deck.setSettings) {
          await window.deck.setSettings(nextSettings);
          if (typeof appSettings === 'object' && appSettings) Object.assign(appSettings, nextSettings);
          settingsChanged = true;
        }
        if (isConflict) {
          const merged = Object.assign({}, csCollectRendererState().rendererBuckets.settings, nextSettings);
          mergedToPush.settings = { data: merged, remoteRevision: val.remoteRevision, remoteHash: val.remoteHash };
        }
        continue;
      }

      const mergedBucket = {};
      if (isConflict) {
        const cur = csCollectRendererState().rendererBuckets[bucket] || {};
        const keys = new Set([...Object.keys(cur), ...Object.keys(remoteData)]);
        const mergedTombstones = {};
        // Merge tombstone keys first so list merges drop deleted items instead of resurrecting them.
        for (const [listKey, delKey] of Object.entries(CS_TOMBSTONE_MAP)) {
          if (!keys.has(delKey)) continue;
          const mDel = csMergeTombstonesRaw(cur[delKey], remoteData[delKey]);
          mergedBucket[delKey] = mDel;
          try { mergedTombstones[listKey] = JSON.parse(mDel); } catch (_) {}
          if (localStorage.getItem(delKey) !== mDel) {
            csWriteLocalKey(delKey, mDel);
            localChanged = true;
          }
        }
        for (const k of keys) {
          if (!k.startsWith('deck_') || CS_SKIP_LOCAL_KEYS.has(k) || CS_TOMBSTONE_KEY_SET.has(k)) continue;
          const m = csMergeLocalValue(k, cur[k], remoteData[k], mergedTombstones[k] || null, { remoteUpdatedAt: val.remoteUpdatedAt });
          if (typeof m === 'string') {
            mergedBucket[k] = csStripLocalItems(k, m);
            const nextLocal = csPreserveLocalItems(k, localStorage.getItem(k), m);
            if (localStorage.getItem(k) !== nextLocal) {
              csWriteLocalKey(k, nextLocal);
              localChanged = true;
            }
          }
        }
        mergedToPush[bucket] = { data: mergedBucket, remoteRevision: val.remoteRevision, remoteHash: val.remoteHash };
      } else {
        // Guard against two silent revert races on Case A pulls:
        // 1. User edited localStorage while the sync HTTP call was in flight (curNow !== preSyncRaw[k]).
        // 2. Local deck_yt_queue_v1 has a strictly newer updatedAt than the pulled remote snapshot.
        let needMergePush = false;
        const caseAMerged = {};
        const curBucketNow = csCollectRendererState().rendererBuckets[bucket] || {};
        for (const [k, v] of Object.entries(remoteData)) {
          if (!k.startsWith('deck_') || CS_SKIP_LOCAL_KEYS.has(k) || typeof v !== 'string') continue;
          const curNow = localStorage.getItem(k);
          const preRaw = preSyncRaw && Object.prototype.hasOwnProperty.call(preSyncRaw, k) ? preSyncRaw[k] : curNow;
          let inFlightEdit = curNow !== preRaw;
          let localNewerQueue = false;
          if (k === 'deck_yt_queue_v1' && curNow) {
            try {
              const lObj = JSON.parse(curNow);
              const rObj = JSON.parse(v);
              const lTs = Number(lObj && lObj.updatedAt) || 0;
              const rTs = Number(rObj && rObj.updatedAt) || (meta.remoteUpdatedAt ? (Date.parse(meta.remoteUpdatedAt) || 0) : 0);
              if (lTs > rTs) localNewerQueue = true;
            } catch (_) {}
          }
          const alwaysUnion = (k === 'deck_lan_peers_v1' || k === 'deck_device_aliases_v1' || k === 'deck_local_device_map_v1') && !!curNow;
          if (inFlightEdit || localNewerQueue || alwaysUnion) {
            const m = csMergeLocalValue(k, curBucketNow[k] || csStripLocalItems(k, curNow || ''), v, null, { remoteUpdatedAt: meta.remoteUpdatedAt });
            if (typeof m === 'string') {
              const stripped = csStripLocalItems(k, m);
              caseAMerged[k] = stripped;
              if (stripped !== v) needMergePush = true;
              const nextLocal = csPreserveLocalItems(k, curNow, m);
              if (curNow !== nextLocal) {
                csWriteLocalKey(k, nextLocal);
                localChanged = true;
              }
            }
            continue;
          }
          caseAMerged[k] = v;
          const nextLocal = csPreserveLocalItems(k, curNow, v);
          if (curNow !== nextLocal) {
            csWriteLocalKey(k, nextLocal);
            localChanged = true;
          }
        }
        if (needMergePush && meta.remoteRevision != null) {
          mergedToPush[bucket] = { data: Object.assign({}, curBucketNow, caseAMerged), remoteRevision: meta.remoteRevision, remoteHash: meta.remoteHash };
        }
      }
    }

    if (res && res.subsSecrets && (res.subsSecrets.pass || res.subsSecrets.key)) {
      try {
        const cur = JSON.parse(localStorage.getItem('deck_subs_v1') || '{}');
        if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
          if (res.subsSecrets.pass) cur.pass = res.subsSecrets.pass;
          if (res.subsSecrets.key) cur.key = res.subsSecrets.key;
          localStorage.setItem('deck_subs_v1', JSON.stringify(cur));
          localChanged = true;
        }
      } catch (_) {}
    }

    if (Object.keys(mergedToPush).length && window.deck && window.deck.cloudSyncPushMerged) {
      await window.deck.cloudSyncPushMerged(mergedToPush);
    }
    if (settingsChanged) {
      try { if (typeof applyAppSettings === 'function') applyAppSettings(); } catch (_) {}
      try {
        const sy = document.getElementById('setSpeedYoutube');
        const sl = document.getElementById('setSpeedLocal');
        if (sy && typeof appSettings === 'object' && appSettings) sy.value = String(appSettings.speedYoutube || 1);
        if (sl && typeof appSettings === 'object' && appSettings) sl.value = String(appSettings.speedLocal || 1);
        const qy = document.getElementById('setDefaultQualityYoutube');
        const qt = document.getElementById('setDefaultQualityTwitch');
        const qk = document.getElementById('setDefaultQualityKick');
        if (qy && typeof appSettings === 'object' && appSettings) qy.value = String(appSettings.defaultQualityYoutube || 'auto');
        if (qt && typeof appSettings === 'object' && appSettings) qt.value = String(appSettings.defaultQualityTwitch || 'auto');
        if (qk && typeof appSettings === 'object' && appSettings) qk.value = String(appSettings.defaultQualityKick || 'auto');
      } catch (_) {}
    }
    if (localChanged) {
      try { if (typeof deckPanelResync === 'function') deckPanelResync(); } catch (_) {}
      try { if (typeof deckLoadShortcuts === 'function') deckLoadShortcuts(); } catch (_) {}
      try { if (typeof deckRenderShortcutList === 'function') deckRenderShortcutList(); } catch (_) {}
      try { if (typeof subSyncSettings === 'function') subSyncSettings(); } catch (_) {}
      try {
        if (typeof DECK25 === 'object' && DECK25 && typeof deckApplyGlobalHotkeys === 'function') {
          const nextGh = localStorage.getItem('deck_global_hotkeys') === '1';
          if (!!DECK25.globalHotkeys !== nextGh) {
            DECK25.globalHotkeys = nextGh;
            deckApplyGlobalHotkeys(nextGh);
          }
        }
      } catch (_) {}
      try { if (typeof deckWatchNotify === 'function') deckWatchNotify(null, true); } catch (_) {}
      try { window.dispatchEvent(new CustomEvent('deck-cloud-sync-applied')); } catch (_) {}
      try { if (typeof renderQueue === 'function') renderQueue(); } catch (_) {}
      try { if (typeof renderContinue === 'function') renderContinue(); } catch (_) {}
      try { if (typeof renderRecent === 'function') renderRecent(); } catch (_) {}
      try { if (typeof renderFavorites === 'function') renderFavorites(); } catch (_) {}
      try { if (typeof renderChips === 'function') renderChips(); } catch (_) {}
      try { if (typeof renderWL === 'function') renderWL(); } catch (_) {}
      try { if (typeof deckPlRenderReel === 'function') deckPlRenderReel(); } catch (_) {}
      try { if (typeof deckPlWin === 'object' && deckPlWin && deckPlWin.name && typeof deckPlRenderWin === 'function') deckPlRenderWin(); } catch (_) {}
    }
    if (settingsChanged || localChanged) {
      try { if (typeof pbSettingsFill === 'function') pbSettingsFill(); } catch (_) {}
      try {
        if (typeof MAX_SLOTS === 'number' && typeof slots !== 'undefined' && typeof applySlotSpeed === 'function') {
          for (let i = 0; i < MAX_SLOTS; i++) {
            if (slots[i] && typeof slots[i].speed !== 'number') applySlotSpeed(i);
          }
        }
      } catch (_) {}
    }
    try { csUpdateSyncBaseline(); } catch (_) {}
    return { localChanged, settingsChanged };
  }

  function csWriteLocalKey(k, v) {
    if (k === 'deck_subs_v1') {
      try {
        const inc = JSON.parse(v || '{}');
        const cur = JSON.parse(localStorage.getItem(k) || '{}');
        if (inc && typeof inc === 'object' && cur && typeof cur === 'object') {
          if (!inc.key && cur.key) inc.key = cur.key;
          if (!inc.pass && cur.pass) inc.pass = cur.pass;
          localStorage.setItem(k, JSON.stringify(inc));
          return;
        }
      } catch (_) {}
    }
    try { localStorage.setItem(k, v); } catch (_) {}
    try { if (typeof DECK_JSON_CACHE !== 'undefined' && DECK_JSON_CACHE) DECK_JSON_CACHE.delete(k); } catch (_) {}
    try { if (typeof DECK_PREFS_CACHE !== 'undefined' && DECK_PREFS_CACHE) DECK_PREFS_CACHE.delete(k); } catch (_) {}
    try { if (typeof deckStoreBump === 'function') deckStoreBump(k); } catch (_) {}
  }

  const CS = {
    status: null,
    schemaSql: '',
    busy: false,
    lastAutoAt: 0,
    debounceT: 0,
    progressT: 0,
    pollT: 0
  };

  function csFmtBytes(n) {
    const b = Math.max(0, Number(n) || 0);
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(2) + ' MB';
  }

  function csFmtAgo(ts) {
    if (!ts) return 'never';
    const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (sec < 10) return 'just now';
    if (sec < 60) return sec + 's ago';
    if (sec < 3600) return Math.floor(sec / 60) + 'm ago';
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function csMsg(text, isErr) {
    const el = document.getElementById('csMessage');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'hint cs-msg' + (isErr ? ' cs-err' : '');
    el.hidden = !text;
  }

  function csPaint(st) {
    if (st) CS.status = st;
    const s = CS.status;
    if (!s) return;
    const pill = document.getElementById('csStatusPill');
    const summary = document.getElementById('csStatusText');
    const bw = document.getElementById('csBandwidth');
    const urlEl = document.getElementById('csUrl');
    const keyEl = document.getElementById('csAnonKey');
    const emailEl = document.getElementById('csEmail');
    const authBox = document.getElementById('csAuthBox');
    const signedBox = document.getElementById('csSignedInBox');
    const signedEmail = document.getElementById('csSignedEmail');
    const vaultBox = document.getElementById('csVaultBox');
    const vaultUnlocked = document.getElementById('csVaultUnlocked');
    const syncBtn = document.getElementById('csSyncNowBtn');
    const autoCb = document.getElementById('csAutoSync');
    const secCb = document.getElementById('csIncludeSecrets');
    const oauthCb = document.getElementById('csIncludeOAuth');
    const torCb = document.getElementById('csIncludeTorrentLogins');
    const aiUseCb = document.getElementById('csIncludeAiUsage');

    if (urlEl && document.activeElement !== urlEl && s.url && !urlEl.value) urlEl.value = s.url;
    if (keyEl && document.activeElement !== keyEl && s.anonKeySet && !keyEl.value) keyEl.placeholder = 'Saved — enter new Anon key to replace';
    if (emailEl && document.activeElement !== emailEl && s.email && !emailEl.value) emailEl.value = s.email;
    if (autoCb) autoCb.checked = !!s.enabled;
    if (secCb) secCb.checked = !!s.includeSecrets;
    if (oauthCb) oauthCb.checked = !!s.includeOAuth;
    if (torCb) torCb.checked = !!s.includeTorrentLogins;
    if (aiUseCb) aiUseCb.checked = !!s.includeAiUsage;

    let badge = 'Not set up', cls = 'cs-pill';
    if (s.paused) { badge = 'Paused (7d)'; cls += ' cs-warn'; }
    else if (s.offline) { badge = 'Offline'; cls += ' cs-warn'; }
    else if (!s.configured) { badge = 'Not set up'; }
    else if (!s.signedIn) { badge = 'Signed out'; }
    else if (!s.unlocked) { badge = 'Vault locked'; cls += ' cs-warn'; }
    else if (CS.busy) { badge = 'Syncing…'; cls += ' cs-ok'; }
    else if (s.enabled) { badge = 'Connected'; cls += ' cs-ok'; }
    else { badge = 'Paused locally'; }

    if (pill) { pill.textContent = badge; pill.className = cls; }
    if (summary) {
      if (s.lastError) summary.textContent = s.lastError;
      else if (s.signedIn && s.unlocked) summary.textContent = 'Last synced: ' + csFmtAgo(s.lastSyncedAt) + (s.dirtyCount ? ' · ' + s.dirtyCount + ' queued' : '');
      else if (s.signedIn) summary.textContent = 'Signed in as ' + (s.email || 'user') + ' — enter your sync passphrase below.';
      else if (s.configured) summary.textContent = 'Project configured — sign in with your email or Google.';
      else summary.textContent = 'Link multiple laptops using your own free Supabase project with passphrase encryption.';
    }
    if (bw && s.stats) {
      bw.textContent = 'This month (' + s.stats.monthKey + '): ↑ ' + csFmtBytes(s.stats.bytesUp) + ' · ↓ ' + csFmtBytes(s.stats.bytesDown) + ' of 5 GB free cap';
    }
    const bucketsEl = document.getElementById('csBuckets');
    if (bucketsEl) {
      const syncedBuckets = Object.entries(s.buckets || {}).filter(([, v]) => v && (v.revision > 0 || v.byteSize > 0));
      if (syncedBuckets.length && s.signedIn && s.unlocked) {
        const safeJson = (k, fb) => { try { return JSON.parse(localStorage.getItem(k) || '') ?? fb; } catch (_) { return fb; } };
        const arrLen = (v) => Array.isArray(v) ? v.length : (v && Array.isArray(v.items) ? v.items.length : 0);
        const objLen = (v) => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.keys(v).length : 0;
        const countHistory = () => {
          const h = safeJson('deck_history_v2', null);
          if (!h) return 0;
          if (Array.isArray(h)) return h.length;
          if (h.days && typeof h.days === 'object') {
            const seen = new Set();
            for (const day of Object.values(h.days)) {
              if (!day || typeof day !== 'object') continue;
              if (day.items && typeof day.items === 'object') {
                for (const [ek, ev] of Object.entries(day.items)) {
                  seen.add((ev && (ev.url || ev.key)) || ek);
                }
              } else if (day.byChan && typeof day.byChan === 'object') {
                for (const ck of Object.keys(day.byChan)) seen.add('chan:' + ck);
              }
            }
            return seen.size;
          }
          return 0;
        };
        const syncedItems = [
          { label: 'Library', count: arrLen(safeJson('deck_yt_queue_v1', null)) },
          { label: 'Queue', count: arrLen(safeJson('deck_play_queue_v1', null)) },
          { label: 'Favorites', count: arrLen(safeJson('deck_favorites_v1', null)) },
          { label: 'Watch Later', count: arrLen(safeJson('deck_watchlater_v1', null)) },
          { label: 'Playlists', count: objLen(safeJson('deck_playlists_v1', null)) },
          { label: 'History', count: countHistory() },
          { label: 'Watched', count: objLen(safeJson('deck_watched_v1', null)) },
          { label: 'Resume', count: objLen(safeJson('deck_resume_v1', null)) }
        ].filter(x => x.count > 0);
        const hasBucket = (b) => !!(s.buckets && s.buckets[b] && (s.buckets[b].revision > 0 || s.buckets[b].byteSize > 0));
        const hasSettings = hasBucket('settings');
        const chips = syncedItems.map(x =>
          '<span class="cs-bucket-chip" title="Synced successfully">' +
          '<b>' + escHtml(x.label) + '</b> <small>' + escHtml(x.count.toLocaleString()) + '</small></span>'
        );
        if (hasSettings) {
          chips.push('<span class="cs-bucket-chip" title="Synced successfully"><b>Settings</b> <small>✓</small></span>');
        }
        const linkedPlats = [];
        if (hasBucket('yt_cookies')) linkedPlats.push('YouTube');
        if (hasBucket('twitch_cookies')) linkedPlats.push('Twitch');
        if (hasBucket('kick_cookies')) linkedPlats.push('Kick');
        if (linkedPlats.length) {
          chips.push('<span class="cs-bucket-chip" title="Synced signed-in browser sessions"><b>Accounts</b> <small>' + escHtml(linkedPlats.join(' · ')) + '</small></span>');
        } else if (hasBucket('secrets_oauth')) {
          chips.push('<span class="cs-bucket-chip" title="Synced OAuth account links"><b>Accounts</b> <small>✓</small></span>');
        }
        if (chips.length) {
          bucketsEl.innerHTML = chips.join('');
          bucketsEl.hidden = false;
        } else {
          bucketsEl.hidden = true;
        }
      } else {
        bucketsEl.hidden = true;
      }
    }
    if (authBox) authBox.hidden = !s.configured || s.signedIn;
    if (signedBox) signedBox.hidden = !s.signedIn;
    if (signedEmail) signedEmail.textContent = s.email || s.userId || 'Signed in';
    if (vaultBox) vaultBox.hidden = !s.signedIn || s.unlocked;
    if (vaultUnlocked) vaultUnlocked.hidden = !s.signedIn || !s.unlocked;
    if (syncBtn) syncBtn.disabled = !(s.signedIn && s.unlocked) || CS.busy;
    csResetPoll();
  }

  async function csRefreshStatus() {
    if (!window.deck || !window.deck.cloudSyncStatus) return null;
    try {
      const r = await window.deck.cloudSyncStatus();
      if (r && r.ok) {
        if (r.schemaSql) CS.schemaSql = r.schemaSql;
        csPaint(r.status);
        return r.status;
      }
    } catch (_) {}
    return null;
  }

  async function csRunSync(opts) {
    if (!window.deck || !window.deck.cloudSyncNow) return { ok: false, error: 'Cloud sync IPC unavailable' };
    if (CS.busy) {
      CS.pendingSync = true;
      return { ok: false, busy: true };
    }
    const st = CS.status || await csRefreshStatus();
    if (!st || !st.signedIn || !st.unlocked) return { ok: false, error: 'Sign in and unlock your sync passphrase first.' };
    if (opts && opts.auto && !st.enabled) return { ok: false, skipped: true };
    CS.busy = true;
    CS.pendingSync = false;
    if (!(opts && opts.auto)) csMsg('Syncing…', false);
    csPaint();
    try {
      const preSyncRaw = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('deck_') && !CS_SKIP_LOCAL_KEYS.has(k)) preSyncRaw[k] = localStorage.getItem(k);
      }
      const collected = csCollectRendererState();
      const res = await window.deck.cloudSyncNow({
        rendererBuckets: collected.rendererBuckets,
        subsSecrets: collected.subsSecrets,
        auto: !!(opts && opts.auto),
        force: !!(opts && opts.force)
      });
      if (res && res.status) csPaint(res.status);
      if (res && res.ok) {
        await csApplyPulled(res, preSyncRaw);
        const pulledCount = Object.keys(res.pulled || {}).length;
        const pushedCount = (res.pushed || []).length;
        if (!(opts && opts.auto)) {
          csMsg('Sync complete — pushed ' + pushedCount + ', pulled ' + pulledCount + ', unchanged ' + (res.unchanged || []).length + '.', false);
        }
      } else if (res && res.error && !(opts && opts.auto)) {
        csMsg(res.error, true);
      }
      return res;
    } catch (e) {
      const msg = String((e && e.message) || e);
      if (!(opts && opts.auto)) csMsg(msg, true);
      return { ok: false, error: msg };
    } finally {
      CS.busy = false;
      csPaint();
      if (CS.pendingSync) {
        CS.pendingSync = false;
        setTimeout(() => { csRunSync({ auto: true }); }, 150);
      }
    }
  }

  function csScheduleProgressSync() {
    if (!csMainWindow() || !CS.status || !CS.status.enabled || !CS.status.signedIn || !CS.status.unlocked) return;
    // Non-resetting 3-minute throttle for playback ticks so watching videos doesn't
    // burn Supabase Free Plan egress (pause/close still flushes promptly).
    if (CS.progressT) return;
    CS.progressT = setTimeout(() => {
      CS.progressT = 0;
      csRunSync({ auto: true });
    }, 180000);
  }

  function csScheduleDebouncedSync(ev) {
    if (!csMainWindow() || !CS.status || !CS.status.enabled || !CS.status.signedIn || !CS.status.unlocked) return;
    // Playback ticks fire deck-collections-changed('continue') every 2-3s, which would
    // reset the 4s debounce timer forever and starve Library/Favorites pushes.
    const scopes = ev && ev.detail && Array.isArray(ev.detail.scopes) ? ev.detail.scopes : null;
    if (scopes && scopes.length && scopes.every(s => s === 'continue')) {
      csScheduleProgressSync();
      return;
    }
    clearTimeout(CS.debounceT);
    CS.debounceT = setTimeout(() => { csRunSync({ auto: true }); }, 4000);
  }
  window.addEventListener('deck-lan-peers-changed', (ev) => {
    if (!csMainWindow() || !CS.status || !CS.status.enabled || !CS.status.signedIn || !CS.status.unlocked) return;
    const immediate = !!(ev && ev.detail && ev.detail.immediate);
    clearTimeout(CS.debounceT);
    CS.debounceT = setTimeout(() => { csRunSync({ auto: !immediate }); }, immediate ? 250 : 1500);
  });

  function csResetPoll() {
    clearInterval(CS.pollT);
    CS.pollT = 0;
    if (!csMainWindow() || !CS.status || !CS.status.enabled || !CS.status.signedIn || !CS.status.unlocked) return;
    const ms = Math.max(60000, (Number(CS.status.autoSyncSec) || 300) * 1000);
    CS.pollT = setInterval(() => {
      if (document.hidden || CS.busy) return;
      csRunSync({ auto: true });
    }, ms);
  }

  function csWireUi() {
    const byId = (id) => document.getElementById(id);
    const saveCfgBtn = byId('csSaveProjectBtn');
    const testBtn = byId('csTestBtn');
    const copySqlBtn = byId('csCopySqlBtn');
    const sendOtpBtn = byId('csSendOtpBtn');
    const verifyOtpBtn = byId('csVerifyOtpBtn');
    const pwSignInBtn = byId('csPwSignInBtn');
    const pwSignUpBtn = byId('csPwSignUpBtn');
    const googleBtn = byId('csGoogleBtn');
    const signOutBtn = byId('csSignOutBtn');
    const unlockBtn = byId('csUnlockBtn');
    const resetVaultBtn = byId('csResetVaultBtn');
    const syncBtn = byId('csSyncNowBtn');

    if (saveCfgBtn) saveCfgBtn.addEventListener('click', async () => {
      const url = (byId('csUrl')?.value || '').trim();
      const anonKey = (byId('csAnonKey')?.value || '').trim();
      const patch = { url };
      if (anonKey) patch.anonKey = anonKey;
      const r = await window.deck.cloudSyncConfigure(patch);
      if (r && r.ok) { csPaint(r.status); csMsg('Supabase project saved.', false); }
      else csMsg((r && r.error) || 'Could not save Supabase config.', true);
    });

    if (testBtn) testBtn.addEventListener('click', async () => {
      const url = (byId('csUrl')?.value || '').trim();
      const anonKey = (byId('csAnonKey')?.value || '').trim();
      if (url || anonKey) {
        const cfg = await window.deck.cloudSyncConfigure(anonKey ? { url, anonKey } : { url });
        if (!cfg || !cfg.ok) { csMsg((cfg && cfg.error) || 'Invalid URL.', true); return; }
      }
      csMsg('Testing Supabase connection…', false);
      const r = await window.deck.cloudSyncTest();
      if (r && r.ok) { csPaint(r.status); csMsg('Supabase project is reachable and awake.', false); }
      else csMsg((r && r.error) || 'Could not reach Supabase.', true);
    });

    if (copySqlBtn) copySqlBtn.addEventListener('click', async () => {
      if (!CS.schemaSql) await csRefreshStatus();
      try {
        await navigator.clipboard.writeText(CS.schemaSql || '');
        csMsg('Copied SQL setup schema — paste and run it once in Supabase Dashboard ▸ SQL Editor.', false);
      } catch (_) { csMsg('Could not access clipboard.', true); }
    });

    if (sendOtpBtn) sendOtpBtn.addEventListener('click', async () => {
      const email = (byId('csEmail')?.value || '').trim();
      csMsg('Sending 6-digit sign-in code…', false);
      const r = await window.deck.cloudSyncSendOtp(email);
      if (r && r.ok) {
        const otpRow = byId('csOtpRow');
        if (otpRow) otpRow.hidden = false;
        csMsg(r.message || 'Check your email for the 6-digit code.', false);
      } else csMsg((r && r.error) || 'Could not send code.', true);
    });

    if (verifyOtpBtn) verifyOtpBtn.addEventListener('click', async () => {
      const email = (byId('csEmail')?.value || '').trim();
      const code = (byId('csOtpCode')?.value || '').trim();
      csMsg('Verifying code…', false);
      const r = await window.deck.cloudSyncVerifyOtp(email, code);
      if (r && r.ok) { csPaint(r.status); csMsg('Signed in — enter your sync passphrase to unlock.', false); }
      else csMsg((r && r.error) || 'Invalid or expired code.', true);
    });

    const handlePw = async (createAccount) => {
      const email = (byId('csEmail')?.value || '').trim();
      const pw = byId('csPassword')?.value || '';
      csMsg(createAccount ? 'Creating account…' : 'Signing in…', false);
      const r = await window.deck.cloudSyncSignInPassword(email, pw, createAccount);
      if (r && r.ok) {
        if (byId('csPassword')) byId('csPassword').value = '';
        csPaint(r.status);
        csMsg(r.message || 'Signed in — enter your sync passphrase to unlock.', false);
      } else csMsg((r && r.error) || 'Sign-in failed.', true);
    };
    if (pwSignInBtn) pwSignInBtn.addEventListener('click', () => handlePw(false));
    if (pwSignUpBtn) pwSignUpBtn.addEventListener('click', () => handlePw(true));

    if (googleBtn) googleBtn.addEventListener('click', async () => {
      csMsg('Opening Google sign-in window…', false);
      const r = await window.deck.cloudSyncSignInGoogle();
      if (r && r.ok) { csPaint(r.status); csMsg('Signed in with Google — enter your sync passphrase to unlock.', false); }
      else csMsg((r && r.error) || 'Google sign-in failed.', true);
    });

    if (signOutBtn) signOutBtn.addEventListener('click', async () => {
      const r = await window.deck.cloudSyncSignOut();
      if (r && r.ok) { csPaint(r.status); csMsg('Signed out of cloud sync (local data untouched).', false); }
    });

    if (unlockBtn) unlockBtn.addEventListener('click', async () => {
      const pw = byId('csPassphrase')?.value || '';
      csMsg('Deriving encryption key & verifying vault…', false);
      const r = await window.deck.cloudSyncUnlock(pw);
      if (r && r.ok) {
        if (byId('csPassphrase')) byId('csPassphrase').value = '';
        csPaint(r.status);
        csMsg(r.created ? 'Encrypted cloud vault created — running first sync…' : 'Vault unlocked — syncing now…', false);
        await csRunSync({ force: false });
      } else csMsg((r && r.error) || 'Could not unlock vault.', true);
    });

    const handleResetVault = async () => {
      const ok = typeof deckConfirm === 'function'
        ? await deckConfirm('Reset encrypted cloud vault?', 'This deletes all encrypted cloud rows in Supabase so you can start fresh with a new passphrase. Your local Deck data stays untouched.', 'Reset cloud vault')
        : false;
      if (!ok) return;
      const r = await window.deck.cloudSyncReset();
      if (r && r.ok) { csPaint(r.status); csMsg('Cloud vault cleared. Enter a new passphrase to initialize again.', false); }
      else csMsg((r && r.error) || 'Could not reset vault.', true);
    };
    if (resetVaultBtn) resetVaultBtn.addEventListener('click', handleResetVault);
    const resetVaultBtnUnlocked = byId('csResetVaultBtnUnlocked');
    if (resetVaultBtnUnlocked) resetVaultBtnUnlocked.addEventListener('click', handleResetVault);

    if (syncBtn) syncBtn.addEventListener('click', () => csRunSync({ force: false }));

    const bindToggle = (id, key) => {
      const el = byId(id);
      if (!el) return;
      el.addEventListener('change', async () => {
        const r = await window.deck.cloudSyncConfigure({ [key]: !!el.checked });
        if (r && r.ok) csPaint(r.status);
      });
    };
    bindToggle('csAutoSync', 'enabled');
    bindToggle('csIncludeSecrets', 'includeSecrets');
    bindToggle('csIncludeOAuth', 'includeOAuth');
    bindToggle('csIncludeTorrentLogins', 'includeTorrentLogins');
    bindToggle('csIncludeAiUsage', 'includeAiUsage');
  }

  try {
    if (window.deck && window.deck.cloudSyncStatus) {
      csWireUi();
      if (window.deck.onCloudSyncStatus) window.deck.onCloudSyncStatus((st) => csPaint(st));
      const modal = document.getElementById('settingsModal');
      if (modal) {
        new MutationObserver(() => { if (modal.classList.contains('open')) csRefreshStatus(); })
          .observe(modal, { attributes: true, attributeFilter: ['class'] });
      }
      if (csMainWindow()) {
        setTimeout(async () => {
          const st = await csRefreshStatus();
          if (st && st.enabled && st.signedIn && st.unlocked) csRunSync({ auto: true });
        }, 3000);
        window.addEventListener('focus', () => {
          if (Date.now() - CS.lastAutoAt < 15000) return;
          CS.lastAutoAt = Date.now();
          if (CS.status && CS.status.enabled && CS.status.signedIn && CS.status.unlocked) csRunSync({ auto: true });
        });
        window.addEventListener('online', () => {
          if (CS.status && CS.status.enabled && CS.status.signedIn && CS.status.unlocked) csRunSync({ auto: true });
        });
        document.addEventListener('deck-settings-saved', csScheduleDebouncedSync);
        window.addEventListener('deck-collections-changed', csScheduleDebouncedSync);
        window.addEventListener('deck-watch-changed', csScheduleProgressSync);
        if (modal) {
          modal.addEventListener('change', (ev) => {
            const t = ev && ev.target;
            if (!t || (t.id && /^cs[A-Z]/.test(t.id))) return;
            csScheduleDebouncedSync();
          });
        }
      }
      if (typeof deckPaletteExtra !== 'undefined' && Array.isArray(deckPaletteExtra)) {
        deckPaletteExtra.push({
          label: 'Cloud sync: Sync now (Supabase)',
          hay: 'cloud sync supabase backups push pull devices',
          run: () => csRunSync({ force: false })
        });
      }
      Object.assign(window.__deck25 || (window.__deck25 = {}), {
        cloudSync: {
          status: csRefreshStatus,
          syncNow: csRunSync,
          collect: csCollectRendererState,
          mergeLocalValue: csMergeLocalValue
        }
      });
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('290-cloud-sync:boot', e); }
