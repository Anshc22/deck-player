  // ═══ #25 Unified Cross-Platform Universal Search (Ctrl+K) ═══
  // Extends the Command Palette to instantaneously search across:
  //   • Live channels (favorites + popular live)
  //   • Cached VOD feeds (deck_vbfeed_v1)
  //   • Library (Media library, Watch Later, Playlists, Local files)
  //   • Watch History (deckHist)
  //   • Saved Video Markers & Notes (with jump-to-timestamp)
  //   • Saved YouTube / local Whisper Transcripts (with jump-to-timestamp)
  (function initUniversalSearch() {
    if (typeof buildPaletteItems !== 'function') return;

    const US_CACHE = {
      vodRaw: '', vodItems: [],
      histAt: 0, histItems: [],
      markersRaw: '', markersEntries: [],
      trLsRaw: '', trLsDocs: [],
      trDocs: null, trDocsAt: 0, trLoading: false
    };

    function usCanon(u) {
      try { return (typeof deckCanonUrl === 'function' ? deckCanonUrl(u) : '') || String(u || '').toLowerCase(); }
      catch (_) { return String(u || '').toLowerCase(); }
    }

    function usCleanTitle(title, url) {
      let t = String(title || '').trim();
      if (!t && url && typeof deckFriendlyLabel === 'function') {
        try { t = deckFriendlyLabel(url, ''); } catch (_) {}
      }
      if (t && typeof deckCleanLocalTitle === 'function') {
        try { t = deckCleanLocalTitle(t); } catch (_) {}
      }
      return t || String(url || '');
    }

    function usMatchScore(hay, terms, label) {
      const h = String(hay || '').toLowerCase();
      for (let i = 0; i < terms.length; i++) {
        if (!h.includes(terms[i])) return 0;
      }
      const l = String(label || '').toLowerCase();
      const first = terms[0] || '';
      if (l === first) return 100;
      if (l.startsWith(first)) return 80;
      if (l.includes(first)) return 55;
      return 30;
    }

    function usJumpUrlTime(url, t) {
      if (!url) return;
      if (window.DeckHistoryIntelligence && typeof window.DeckHistoryIntelligence.jump === 'function') {
        window.DeckHistoryIntelligence.jump(url, Math.max(0, Number(t) || 0));
        return;
      }
      try {
        loadUrl(url, activeSlot);
        if (Number(t) > 0 && typeof deckSeekSlot === 'function') {
          setTimeout(() => { try { deckSeekSlot(activeSlot, Number(t)); } catch (_) {} }, 1200);
        }
      } catch (_) {}
    }

    function usCachedVods() {
      try {
        const raw = localStorage.getItem('deck_vbfeed_v1') || '';
        if (raw === US_CACHE.vodRaw) return US_CACHE.vodItems;
        US_CACHE.vodRaw = raw;
        const parsed = raw ? JSON.parse(raw) : {};
        const seen = new Set();
        const out = [];
        Object.values(parsed || {}).forEach((entry) => {
          const items = Array.isArray(entry && entry.items) ? entry.items : [];
          for (let i = 0; i < items.length; i++) {
            const v = items[i];
            if (!v || !v.url || !v.title) continue;
            const ck = usCanon(v.url);
            if (seen.has(ck)) continue;
            seen.add(ck);
            out.push({
              v,
              hayLow: [v.title, v.chName, v.plat, v.ago, v.url].join(' ').toLowerCase(),
              titleLow: String(v.title || '').toLowerCase()
            });
          }
        });
        US_CACHE.vodItems = out;
        return out;
      } catch (_) {
        return [];
      }
    }

    function usIndexTranscriptDoc(doc) {
      const segs = Array.isArray(doc && doc.segments) ? doc.segments : [];
      const parts = [];
      for (let i = 0; i < segs.length; i++) {
        const txt = segs[i] && segs[i].text;
        if (txt) parts.push(String(txt));
      }
      return {
        url: doc.url,
        canon: usCanon(doc.url),
        label: doc.label || doc.url,
        segments: segs,
        fullLow: parts.join('\n').toLowerCase()
      };
    }

    function usCachedLsTranscripts() {
      try {
        const raw = localStorage.getItem('deck_transcript_v1') || '';
        if (raw === US_CACHE.trLsRaw) return US_CACHE.trLsDocs;
        US_CACHE.trLsRaw = raw;
        const parsed = raw ? (JSON.parse(raw) || {}) : {};
        const out = [];
        Object.entries(parsed).forEach(([vid, obj]) => {
          if (!obj || !Array.isArray(obj.segments) || !obj.segments.length) return;
          const url = 'https://www.youtube.com/watch?v=' + vid;
          out.push(usIndexTranscriptDoc({
            url,
            label: obj.label || (typeof deckVinfoGet === 'function' && deckVinfoGet(url)?.title) || url,
            segments: obj.segments
          }));
        });
        US_CACHE.trLsDocs = out;
        return out;
      } catch (_) {
        return [];
      }
    }

    function usWarmTranscriptDocs(querySnapshot) {
      if (US_CACHE.trLoading) return;
      if (US_CACHE.trDocs && Date.now() - US_CACHE.trDocsAt < 30000) return;
      if (!window.DeckHistoryIntelligence || typeof window.DeckHistoryIntelligence.documents !== 'function') return;
      US_CACHE.trLoading = true;
      window.DeckHistoryIntelligence.documents()
        .then((docs) => {
          const arr = Array.isArray(docs) ? docs : [];
          US_CACHE.trDocs = arr.map(usIndexTranscriptDoc);
          US_CACHE.trDocsAt = Date.now();
          if (arr.length > 0 && palette && palette.classList.contains('open') && paletteInput && paletteInput.value === querySnapshot && typeof deckPaletteRefreshSoon === 'function') {
            deckPaletteRefreshSoon(querySnapshot);
          }
        })
        .catch(() => {})
        .finally(() => { US_CACHE.trLoading = false; });
    }

    function usResolveMarkerUrl(key) {
      if (!key) return '';
      if (key.startsWith('yt:')) return 'https://www.youtube.com/watch?v=' + key.slice(3);
      if (key.startsWith('twv:')) return 'https://www.twitch.tv/videos/' + key.slice(4);
      if (key.startsWith('kkv:')) return 'https://kick.com/video/' + key.slice(4);
      if (key.startsWith('direct:')) return key.slice(7);
      if (key.startsWith('file:')) {
        const p = key.slice(5);
        return p.startsWith('file:') ? p : ('file:///' + p.replace(/^\/+/, ''));
      }
      return key;
    }

    function usCollect(qq, scope) {
      const terms = qq.toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.length) return [];
      const hits = [];
      const seenKeys = new Set();
      const pushHit = (item, score) => {
        if (!item || !item.label || typeof item.run !== 'function') return;
        const k = (item.__gs || '') + '|' + (item.url ? usCanon(item.url) : '') + '|' + item.label;
        if (seenKeys.has(k)) return;
        seenKeys.add(k);
        item.__usScore = score;
        hits.push(item);
      };

      // 1. Live channels (favorites + popular live)
      if (scope === 'all' || scope === 'channels' || scope === 'videos') {
        const liveSources = [];
        try {
          (favorites || []).forEach((f) => {
            if (!f || !f.url) return;
            const isLive = typeof liveStatus !== 'undefined' && liveStatus[f.url] === 'on';
            const meta = (typeof liveMeta !== 'undefined' && liveMeta[f.url]) || {};
            if (isLive) {
              liveSources.push({
                url: f.url,
                name: f.label || f.url,
                title: meta.title || '',
                game: meta.game || '',
                viewers: meta.viewers,
                thumb: (typeof deckLiveThumb === 'function' ? deckLiveThumb(f.url) : '') || (typeof avatarCacheGet === 'function' ? avatarCacheGet(f.url) : ''),
                fav: true
              });
            }
          });
          if (typeof HOME !== 'undefined' && Array.isArray(HOME.popular)) {
            HOME.popular.forEach((p) => {
              if (p && p.url) liveSources.push({ url: p.url, name: p.name, title: p.title || '', game: p.game || '', viewers: p.viewers, thumb: p.thumb || '', fav: false });
            });
          }
        } catch (_) {}
        for (const s of liveSources) {
          const hay = [s.name, s.title, s.game, s.url, 'live'].join(' ');
          const sc = usMatchScore(hay, terms, s.name);
          if (!sc) continue;
          const plat = typeof deckPlatOf === 'function' ? deckPlatOf(s.url) : '';
          const vText = s.viewers ? ' · ' + (typeof deckCompactViewers === 'function' ? deckCompactViewers(s.viewers) : s.viewers) + ' watching' : '';
          pushHit({
            label: (s.fav ? '★ ' : '') + s.name + ' · LIVE' + (s.game ? ' · ' + s.game : ''),
            sub: (s.title ? String(s.title).slice(0, 90) : 'Live stream') + vText,
            url: s.url,
            thumb: s.thumb || '',
            icon: plat ? 'plat:' + plat : 'live',
            __gs: 'channels',
            __ch: true,
            run: () => loadUrl(s.url, activeSlot)
          }, sc + (s.fav ? 35 : 20));
        }
      }

      // 2. Cached VODs (instant, zero-network, pre-lowercased index)
      if (scope === 'all' || scope === 'vods' || scope === 'videos') {
        const vods = usCachedVods();
        const first = terms[0] || '';
        let added = 0;
        for (let i = 0; i < vods.length && added < 14; i++) {
          const entry = vods[i];
          let ok = true;
          for (let t = 0; t < terms.length; t++) { if (!entry.hayLow.includes(terms[t])) { ok = false; break; } }
          if (!ok) continue;
          const v = entry.v;
          const sc = entry.titleLow === first ? 100 : (entry.titleLow.startsWith(first) ? 80 : (entry.titleLow.includes(first) ? 55 : 30));
          added++;
          const durTxt = v.dur && typeof fmtTime === 'function' ? fmtTime(v.dur) : '';
          pushHit({
            label: v.title,
            sub: [v.chName || '', durTxt, v.ago || '', 'Cached VOD'].filter(Boolean).join(' · '),
            url: v.url,
            thumb: v.thumb || '',
            icon: v.plat ? 'plat:' + v.plat : 'film',
            __gs: 'vods',
            run: () => loadUrl(v.url, activeSlot)
          }, sc + 12);
        }
      }

      // 3. Library items (ytQueue, watchLater, local files, playlists)
      if (scope === 'all' || scope === 'library') {
        try {
          const libSources = [
            { list: typeof ytQueue !== 'undefined' ? ytQueue : [], tag: 'Media library' },
            { list: typeof watchLater !== 'undefined' ? watchLater : [], tag: 'Watch later' }
          ];
          for (const src of libSources) {
            let added = 0;
            for (let i = 0; i < (src.list || []).length && added < 12; i++) {
              const it = src.list[i];
              if (!it || !it.url) continue;
              const vi = typeof deckVinfoGet === 'function' ? (deckVinfoGet(it.url) || {}) : {};
              const clean = usCleanTitle(it.label || vi.title, it.url);
              const isLocal = /^file:/i.test(it.url) || /^local/.test(String(it.kind || ''));
              const hay = [clean, it.label, vi.title, vi.channel, it.url, isLocal ? 'local file video tv episode' : '', src.tag].join(' ');
              const sc = usMatchScore(hay, terms, clean);
              if (!sc) continue;
              added++;
              const plat = typeof deckPlatOf === 'function' ? deckPlatOf(it.url) : '';
              pushHit({
                label: clean,
                sub: [vi.channel || (isLocal ? 'Local file' : ''), src.tag].filter(Boolean).join(' · '),
                url: it.url,
                thumb: it.thumb || vi.thumb || '',
                icon: isLocal ? 'film' : (plat ? 'plat:' + plat : 'folder'),
                __gs: 'library',
                run: () => loadUrl(it.url, activeSlot)
              }, sc + 18);
            }
          }
        } catch (_) {}

        // 4. Watch History entries (cached fast scan; clean title only on matches)
        try {
          const nowTs = Date.now();
          if (!US_CACHE.histItems.length || (nowTs - US_CACHE.histAt) > 10000) {
            const rawHist = typeof deckHistItems === 'function' ? deckHistItems() : [];
            US_CACHE.histAt = nowTs;
            US_CACHE.histItems = rawHist.slice(0, 600).map((h) => {
              if (!h || !h.url) return null;
              const rawT = String(h.title || h.label || '');
              return {
                h,
                rawT,
                hayLow: [rawT, h.channel || '', h.plat || '', h.url, 'history'].join(' ').toLowerCase(),
                titleLow: rawT.toLowerCase()
              };
            }).filter(Boolean);
          }
          let added = 0;
          for (let i = 0; i < US_CACHE.histItems.length && added < 10; i++) {
            const entry = US_CACHE.histItems[i];
            let matched = true;
            for (let t = 0; t < terms.length; t++) {
              if (!entry.hayLow.includes(terms[t])) { matched = false; break; }
            }
            if (!matched) continue;
            const h = entry.h;
            const clean = usCleanTitle(entry.rawT, h.url);
            const first = terms[0] || '';
            const sc = entry.titleLow === first ? 100 : (entry.titleLow.startsWith(first) ? 80 : (entry.titleLow.includes(first) ? 55 : 30));
            added++;
            pushHit({
              label: clean,
              sub: [h.channel || '', 'Watch history'].filter(Boolean).join(' · '),
              url: h.url,
              icon: 'history',
              __gs: 'library',
              run: () => loadUrl(h.url, activeSlot)
            }, sc + 8);
          }
        } catch (_) {}

        // 5. Saved Video Markers (with timestamp jump!)
        try {
          const mRaw = localStorage.getItem('deck_video_markers_v1') || '';
          if (mRaw !== US_CACHE.markersRaw) {
            US_CACHE.markersRaw = mRaw;
            const parsed = mRaw ? (JSON.parse(mRaw) || {}) : {};
            US_CACHE.markersEntries = Object.entries(parsed);
          }
          let added = 0;
          US_CACHE.markersEntries.forEach(([mKey, list]) => {
            if (added >= 10 || !Array.isArray(list)) return;
            const url = usResolveMarkerUrl(mKey);
            const vi = url && typeof deckVinfoGet === 'function' ? (deckVinfoGet(url) || {}) : {};
            const vidTitle = usCleanTitle(vi.title || '', url);
            for (let i = 0; i < list.length && added < 10; i++) {
              const mk = list[i];
              if (!mk || !mk.title) continue;
              const hay = [mk.title, vidTitle, url, 'marker bookmark note'].join(' ');
              const sc = usMatchScore(hay, terms, mk.title);
              if (!sc) continue;
              added++;
              const ts = typeof fmtTime === 'function' ? fmtTime(mk.t || 0) : Math.round(mk.t || 0) + 's';
              pushHit({
                label: 'Marker: ' + mk.title + ' (' + ts + ')',
                sub: vidTitle ? ('Jump to ' + ts + ' in ' + vidTitle) : ('Jump to ' + ts),
                url,
                icon: 'bookmark',
                __gs: 'library',
                run: () => usJumpUrlTime(url, mk.t || 0)
              }, sc + 22);
            }
          });
        } catch (_) {}

        // 6. Saved Transcripts (cached full-text index, jump-to-timestamp; require 3+ chars)
        if (qq.length >= 3) try {
          usWarmTranscriptDocs(paletteInput ? paletteInput.value : qq);
          const seenCanons = new Set();
          const docPool = [];
          if (Array.isArray(US_CACHE.trDocs)) {
            for (let i = 0; i < US_CACHE.trDocs.length; i++) {
              const d = US_CACHE.trDocs[i];
              seenCanons.add(d.canon);
              docPool.push(d);
            }
          }
          const lsDocs = usCachedLsTranscripts();
          for (let i = 0; i < lsDocs.length; i++) {
            const d = lsDocs[i];
            if (!seenCanons.has(d.canon)) { seenCanons.add(d.canon); docPool.push(d); }
          }

          let trAdded = 0;
          for (let dIdx = 0; dIdx < docPool.length && trAdded < 8; dIdx++) {
            const doc = docPool[dIdx];
            // Fast O(1) document reject before scanning individual segments
            let docHit = true;
            for (let t = 0; t < terms.length; t++) {
              if (!doc.fullLow.includes(terms[t])) { docHit = false; break; }
            }
            if (!docHit) continue;
            const segs = doc.segments;
            for (let sIdx = 0; sIdx < segs.length; sIdx++) {
              const seg = segs[sIdx];
              const txt = String((seg && seg.text) || '');
              if (!txt) continue;
              const sc = usMatchScore(txt, terms, txt);
              if (!sc) continue;
              trAdded++;
              const tSec = Math.max(0, Number(seg.t) || 0);
              const ts = typeof fmtTime === 'function' ? fmtTime(tSec) : Math.round(tSec) + 's';
              const cleanDoc = usCleanTitle(doc.label, doc.url);
              const snippet = txt.replace(/\s+/g, ' ').trim().slice(0, 100);
              pushHit({
                label: '“' + snippet + (txt.length > 100 ? '…' : '') + '” (' + ts + ')',
                sub: 'Transcript · ' + cleanDoc + ' · Jump to ' + ts,
                url: doc.url,
                icon: 'subDoc',
                __gs: 'library',
                run: () => usJumpUrlTime(doc.url, tSec)
              }, sc + 24);
              break; // best matching passage per video keeps list clean
            }
          }
        } catch (_) {}
      }

      hits.sort((a, b) => (b.__usScore || 0) - (a.__usScore || 0));
      return hits;
    }

    const prevBuildPalette = buildPaletteItems;
    buildPaletteItems = function(raw) {
      const qStr = String(raw || '').trim();
      const parsed = (qStr.length >= 2 && !/^https?:|^slot:|^=|^\//i.test(qStr) && typeof gsParse === 'function')
        ? gsParse(qStr)
        : { scope: 'all', q: qStr };
      const qq = String(parsed.q || '').trim();
      const willAugment = qStr.length >= 2 && qq.length >= 2 && !/^https?:|^slot:|^=|^\//i.test(qStr) && parsed.scope !== 'commands' && parsed.scope !== 'settings';
      const wasCollecting = typeof deckPaletteCollecting !== 'undefined' ? deckPaletteCollecting : false;
      const interceptCommit = willAugment && !wasCollecting && typeof deckPaletteCommit === 'function';
      if (interceptCommit) deckPaletteCollecting = true;
      let res;
      try {
        res = prevBuildPalette.apply(this, arguments);
        if (willAugment) {
          const extra = usCollect(qq, parsed.scope);
          if (extra.length) {
            const existingKeys = new Set(paletteItems.map(it => (it.url ? usCanon(it.url) : '') + '|' + String(it.label || '').toLowerCase()));
            const toAdd = extra.filter(it => {
              const k = (it.url ? usCanon(it.url) : '') + '|' + String(it.label || '').toLowerCase();
              if (existingKeys.has(k)) return false;
              existingKeys.add(k);
              return true;
            });
            if (toAdd.length) paletteItems = toAdd.concat(paletteItems);
          }
        }
      } catch (e) {
        if (typeof deckWarn === 'function') deckWarn('293-universal-search', e);
      } finally {
        if (interceptCommit) {
          deckPaletteCollecting = false;
          try { deckPaletteCommit(raw, null, 0); } catch (e) { if (typeof deckWarn === 'function') deckWarn('293-universal-search:commit', e); }
        }
      }
      return res;
    };

    try {
      Object.assign(window.__deck25 || (window.__deck25 = {}), {
        universalSearch: (q, scope) => usCollect(String(q || '').trim(), scope || 'all')
      });
    } catch (_) {}
  })();
