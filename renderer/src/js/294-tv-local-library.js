  // ═══ #23 TV & Local Series Library View + Poster Art + Auto-Next Episode ═══
  // Groups local files into Shows -> Seasons -> Episodes (plus Movies / Other),
  // fetches & caches free poster + episode metadata from TVMaze (zero API key),
  // tracks per-show & per-episode watch progress, and shows a "Next Episode in 10s"
  // prompt on native local video slots.
  (function initTvLocalLibrary() {
    const TV_CACHE_KEY = 'tv_maze_meta_v1';
    const TV_CACHE_TTL = 14 * 86400000;
    const TV_MISS_TTL = 24 * 3600000;
    const TV_NEXT_LEAD_SEC = 15;
    const TV_COUNTDOWN_SEC = 10;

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
        // Check folder for Season N + Episode N in filename (e.g., "The Killing 2011 Season 1/.../02 - The Cage.mkv")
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
        .replace(/\[[^\]]*\]/g, ' ')
        .replace(/\((?:19|20)\d{2}\)/g, ' ')
        .replace(/[._]+/g, ' ')
        .replace(/\b(?:2160p|1080p|720p|480p|4k|uhd|hdr10?|bluray|blu-ray|bdrip|brrip|webrip|web-dl|hdtv|dvdrip|remux|x264|x265|h\.?264|h\.?265|hevc|av1|complete|repack|proper).*$/i, '')
        .replace(/\b(?:19|20)\d{2}\b\s*$/g, '')
        .replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, '')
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
        cleanTitle
      };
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
            // Only cache genuine 404 misses, never transient network/rate-limit errors.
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
          const data = {
            name: d.name,
            premiered: d.premiered ? d.premiered.slice(0, 4) : '',
            rating: d.rating && d.rating.average ? d.rating.average : null,
            genres: Array.isArray(d.genres) ? d.genres.slice(0, 3) : [],
            poster: (d.image && (d.image.medium || d.image.original)) || '',
            summary: String(d.summary || '').replace(/<[^>]+>/g, '').trim().slice(0, 220),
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

    function tvCollectLocalLibrary() {
      const seen = new Map();
      const snap = typeof deckWatchSnapshot === 'function' ? deckWatchSnapshot() : null;
      const resume = typeof loadResumeMap === 'function' ? (loadResumeMap() || {}) : {};

      const addEntry = (url, label) => {
        if (!url || !/^file:/i.test(String(url))) return;
        const normUrl = String(url);
        const ck = normUrl.toLowerCase();
        if (seen.has(ck)) return;
        const parsed = deckParseLocalMedia(label || '', normUrl);
        let watched = false, pct = 0, dur = 0, pos = 0;
        try {
          const w = typeof deckWatchInfo === 'function' ? deckWatchInfo(normUrl, snap) : null;
          if (w) { watched = !!w.done; pct = w.pct || 0; dur = w.dur || 0; pos = w.max || 0; }
        } catch (_) {}
        try {
          const r = resume[normUrl];
          if (r && r.dur) {
            dur = dur || r.dur;
            pos = Math.max(pos, r.t || 0);
            pct = Math.max(pct, Math.round((r.t / r.dur) * 100));
          }
        } catch (_) {}
        seen.set(ck, { url: normUrl, label: label || '', ...parsed, watched, pct, dur, pos });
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

      const shows = Array.from(showsMap.values()).map((sh) => {
        sh.episodes.sort((a, b) => ((a.season || 0) - (b.season || 0)) || ((a.episode || 0) - (b.episode || 0)) || a.cleanTitle.localeCompare(b.cleanTitle));
        sh.seasons.forEach((arr) => arr.sort((a, b) => ((a.episode || 0) - (b.episode || 0)) || a.cleanTitle.localeCompare(b.cleanTitle)));
        const watchedCount = sh.episodes.filter(e => e.watched).length;
        const inProgress = sh.episodes.find(e => !e.watched && e.pct > 0);
        const nextEp = inProgress || sh.episodes.find(e => !e.watched) || sh.episodes[0];
        return { ...sh, watchedCount, totalCount: sh.episodes.length, nextEp };
      }).sort((a, b) => b.totalCount - a.totalCount || a.name.localeCompare(b.name));

      movies.sort((a, b) => a.cleanTitle.localeCompare(b.cleanTitle));
      return { shows, movies, total: seen.size };
    }

    function tvFindNextEpisode(currentUrl) {
      if (!currentUrl || !/^file:/i.test(String(currentUrl))) return null;
      const lib = tvCollectLocalLibrary();
      const low = String(currentUrl).toLowerCase();
      for (const sh of lib.shows) {
        const idx = sh.episodes.findIndex(e => e.url.toLowerCase() === low);
        if (idx >= 0 && idx + 1 < sh.episodes.length) {
          return { show: sh, episode: sh.episodes[idx + 1] };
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
            '<input type="search" id="tvLibSearch" class="tv-lib-search" placeholder="Filter shows, episodes, movies…" autocomplete="off">' +
            '<button type="button" class="tv-lib-add" id="tvLibAddBtn" data-keep-action-label="">Add local files</button>' +
            '<button type="button" class="modal-x" id="tvLibClose" data-modal-x="" aria-label="Close" title="Close (Esc)">×</button>' +
          '</div>' +
          '<div class="tv-lib-body" id="tvLibBody"></div>' +
        '</div>';
      document.body.appendChild(bd);

      const close = () => { bd.remove(); };
      bd.addEventListener('click', (e) => { if (e.target === bd) close(); });
      bd.querySelector('#tvLibClose').addEventListener('click', close);
      bd.querySelector('#tvLibAddBtn').addEventListener('click', () => {
        const fi = document.getElementById('fileInput');
        if (fi) fi.click();
      });
      const onKey = (e) => {
        if (!bd.isConnected) { document.removeEventListener('keydown', onKey, true); return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      };
      document.addEventListener('keydown', onKey, true);

      let selectedShow = initialShowKey || '';
      let selectedSeason = null;
      let filterQ = '';
      const metaCache = tvCacheRead();

      const body = bd.querySelector('#tvLibBody');
      const statsEl = bd.querySelector('#tvLibStats');
      const searchEl = bd.querySelector('#tvLibSearch');
      searchEl.addEventListener('input', () => { filterQ = searchEl.value.trim().toLowerCase(); render(); });

      function render() {
        const lib = tvCollectLocalLibrary();
        statsEl.textContent = lib.shows.length + ' series · ' + lib.movies.length + ' movies/videos';
        body.innerHTML = '';

        if (!lib.total) {
          body.innerHTML =
            '<div class="tv-lib-empty">' +
              '<strong>No local TV shows or videos found yet</strong>' +
              '<p>Drop local video files into Deck or click <b>Add local files</b> above. Episodes named like <code>Show.Name.S01E01.mkv</code> automatically group by series and season with poster art and auto-next episode.</p>' +
            '</div>';
          return;
        }

        const q = filterQ;
        const shows = q
          ? lib.shows.filter(sh => sh.name.toLowerCase().includes(q) || sh.episodes.some(ep => ep.cleanTitle.toLowerCase().includes(q)))
          : lib.shows;
        const movies = q
          ? lib.movies.filter(m => m.cleanTitle.toLowerCase().includes(q) || m.label.toLowerCase().includes(q))
          : lib.movies;

        if (selectedShow) {
          const sh = lib.shows.find(x => x.key === selectedShow);
          if (!sh) { selectedShow = ''; render(); return; }
          const meta = (metaCache[sh.key] && metaCache[sh.key].data) || null;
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
              (meta && meta.poster ? '<img src="' + escHtml(meta.poster) + '" alt="" referrerpolicy="no-referrer">' : '<div class="tv-poster-ph">' + escHtml(sh.name.slice(0, 2).toUpperCase()) + '</div>') +
            '</div>' +
            '<div class="tv-hero-info">' +
              '<h3>' + escHtml((meta && meta.name) || sh.name) + (meta && meta.premiered ? ' <span class="tv-year">(' + escHtml(meta.premiered) + ')</span>' : sh.year ? ' <span class="tv-year">(' + escHtml(sh.year) + ')</span>' : '') + '</h3>' +
              '<div class="tv-hero-meta">' +
                (meta && meta.rating ? '<span class="tv-badge">★ ' + escHtml(String(meta.rating)) + '</span>' : '') +
                (meta && meta.genres && meta.genres.length ? '<span>' + escHtml(meta.genres.join(' · ')) + '</span>' : '') +
                '<span>' + sh.watchedCount + ' / ' + sh.totalCount + ' episodes watched</span>' +
              '</div>' +
              (meta && meta.summary ? '<p class="tv-hero-desc">' + escHtml(meta.summary) + '</p>' : '') +
              '<div class="tv-hero-acts">' +
                '<button type="button" class="primary tv-play-next" data-keep-action-label="">▶ ' + (sh.nextEp && sh.nextEp.pct > 0 ? 'Resume ' : 'Play ') + escHtml((sh.nextEp && sh.nextEp.epTag) || 'Episode') + '</button>' +
              '</div>' +
            '</div>';
          hero.querySelector('.tv-play-next').addEventListener('click', () => {
            if (sh.nextEp) { loadUrl(sh.nextEp.url, activeSlot); close(); }
          });
          detail.appendChild(hero);

          const tabs = document.createElement('div');
          tabs.className = 'tv-season-tabs';
          seasonNums.forEach((sn) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'tv-season-tab' + (sn === selectedSeason ? ' on' : '');
            b.textContent = 'Season ' + sn + ' (' + sh.seasons.get(sn).length + ')';
            b.addEventListener('click', () => { selectedSeason = sn; render(); });
            tabs.appendChild(b);
          });
          detail.appendChild(tabs);

          const epList = document.createElement('div');
          epList.className = 'tv-ep-list';
          (sh.seasons.get(selectedSeason) || []).forEach((ep) => {
            const epMeta = meta && meta.episodes && ep.epTag ? meta.episodes[ep.epTag] : null;
            const row = document.createElement('div');
            row.className = 'tv-ep-row' + (ep.watched ? ' watched' : '');
            const epName = (epMeta && epMeta.name) || ep.episodeTitle || ('Episode ' + (ep.episode != null ? ep.episode : ''));
            row.innerHTML =
              '<div class="tv-ep-thumb">' +
                (epMeta && epMeta.thumb ? '<img src="' + escHtml(epMeta.thumb) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span>' + escHtml(ep.epTag || 'EP') + '</span>') +
                (ep.pct > 0 ? '<i class="tv-ep-bar" style="width:' + Math.min(100, ep.pct) + '%"></i>' : '') +
              '</div>' +
              '<div class="tv-ep-info">' +
                '<strong>' + escHtml(ep.epTag ? (ep.epTag + ' · ' + epName) : ep.cleanTitle) + '</strong>' +
                '<div class="tv-ep-sub">' +
                  (ep.quality ? '<span class="tv-qbadge">' + escHtml(ep.quality) + '</span>' : '') +
                  (epMeta && epMeta.airdate ? '<span>' + escHtml(epMeta.airdate) + '</span>' : '') +
                  (ep.watched ? '<span class="tv-done-tag">✓ Watched</span>' : (ep.pct > 0 ? '<span>' + ep.pct + '% watched</span>' : '<span>Unwatched</span>')) +
                '</div>' +
              '</div>' +
              '<button type="button" class="tv-ep-play" data-keep-action-label="">Play</button>';
            row.querySelector('.tv-ep-play').addEventListener('click', () => { loadUrl(ep.url, activeSlot); close(); });
            row.addEventListener('dblclick', () => { loadUrl(ep.url, activeSlot); close(); });
            epList.appendChild(row);
          });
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

        // Grid of TV series posters
        if (shows.length) {
          const sec = document.createElement('section');
          sec.className = 'tv-section';
          sec.innerHTML = '<h3>TV Series (' + shows.length + ')</h3>';
          const grid = document.createElement('div');
          grid.className = 'tv-poster-grid';
          shows.forEach((sh) => {
            const meta = (metaCache[sh.key] && metaCache[sh.key].data) || null;
            const pct = sh.totalCount ? Math.round((sh.watchedCount / sh.totalCount) * 100) : 0;
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'tv-show-card';
            card.innerHTML =
              '<div class="tv-card-poster">' +
                (meta && meta.poster ? '<img src="' + escHtml(meta.poster) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<div class="tv-poster-ph">' + escHtml(sh.name.slice(0, 2).toUpperCase()) + '</div>') +
                '<span class="tv-card-seasons">' + sh.seasons.size + 'S · ' + sh.totalCount + 'E</span>' +
                '<i class="tv-card-prog"><b style="width:' + pct + '%"></b></i>' +
              '</div>' +
              '<div class="tv-card-meta">' +
                '<strong>' + escHtml((meta && meta.name) || sh.name) + '</strong>' +
                '<small>' + sh.watchedCount + '/' + sh.totalCount + ' watched' + (sh.nextEp && sh.nextEp.epTag ? ' · Next ' + escHtml(sh.nextEp.epTag) : '') + '</small>' +
              '</div>';
            card.addEventListener('click', () => { selectedShow = sh.key; selectedSeason = null; render(); });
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

        // Movies / standalone local files
        if (movies.length) {
          const sec = document.createElement('section');
          sec.className = 'tv-section';
          sec.innerHTML = '<h3>Movies &amp; Local Videos (' + movies.length + ')</h3>';
          const list = document.createElement('div');
          list.className = 'tv-ep-list';
          movies.forEach((m) => {
            const row = document.createElement('div');
            row.className = 'tv-ep-row' + (m.watched ? ' watched' : '');
            row.innerHTML =
              '<div class="tv-ep-info">' +
                '<strong>' + escHtml(m.cleanTitle) + '</strong>' +
                '<div class="tv-ep-sub">' +
                  (m.quality ? '<span class="tv-qbadge">' + escHtml(m.quality) + '</span>' : '') +
                  (m.year ? '<span>' + escHtml(m.year) + '</span>' : '') +
                  (m.watched ? '<span class="tv-done-tag">✓ Watched</span>' : (m.pct > 0 ? '<span>' + m.pct + '% watched</span>' : '<span>Local file</span>')) +
                '</div>' +
              '</div>' +
              '<button type="button" class="tv-ep-play" data-keep-action-label="">Play</button>';
            row.querySelector('.tv-ep-play').addEventListener('click', () => { loadUrl(m.url, activeSlot); close(); });
            list.appendChild(row);
          });
          sec.appendChild(list);
          body.appendChild(sec);
        }
      }

      render();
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
      const el = document.createElement('div');
      el.className = 'tv-next-overlay';
      el.setAttribute('role', 'status');
      el.innerHTML =
        '<div class="tv-next-head">Up next in <b class="tv-next-sec">' + secLeft + '</b>s</div>' +
        '<div class="tv-next-title">' + escHtml(ep.cleanTitle) + '</div>' +
        '<div class="tv-next-bar"><i style="width:100%"></i></div>' +
        '<div class="tv-next-acts">' +
          '<button type="button" class="primary tv-next-go" data-keep-action-label="">Play now</button>' +
          '<button type="button" class="tv-next-cancel" data-keep-action-label="">Cancel</button>' +
        '</div>';
      frame.appendChild(el);

      const playNow = () => {
        clearNextOverlay(slotIdx);
        try { loadUrl(ep.url, slotIdx); } catch (_) {}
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
          if (!url || !/^file:/i.test(String(url))) {
            clearNextOverlay(i);
            continue;
          }
          if (dismissedForUrl.has(String(url).toLowerCase())) continue;
          const v = screens[i] && screens[i].querySelector('video');
          if (!v || !isFinite(v.duration) || v.duration < 30) continue;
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

    // Wire More-menu button + Command Palette entry
    try {
      const menu = document.getElementById('moreMenu');
      if (menu && !document.getElementById('tvLibraryBtn')) {
        const b = document.createElement('button');
        b.type = 'button';
        b.id = 'tvLibraryBtn';
        b.textContent = 'TV & Local Library…';
        b.title = 'Browse local TV series by show, season & episode with poster art and auto-next';
        b.addEventListener('click', () => tvOpenModal());
        menu.appendChild(b);
      }
      if (typeof deckPaletteExtra !== 'undefined' && Array.isArray(deckPaletteExtra)) {
        deckPaletteExtra.push({
          label: 'TV & Local Series Library…',
          run: () => tvOpenModal(),
          icon: 'tvSeries',
          hay: 'tv series local library episodes seasons posters movies shows'
        });
      }
    } catch (_) {}

    window.deckParseLocalMedia = deckParseLocalMedia;
    try {
      Object.assign(window.__deck25 || (window.__deck25 = {}), {
        tvParseLocal: deckParseLocalMedia,
        tvLibraryShows: tvCollectLocalLibrary,
        tvLibraryOpen: tvOpenModal,
        tvNextEpisode: tvFindNextEpisode
      });
    } catch (_) {}
  })();
