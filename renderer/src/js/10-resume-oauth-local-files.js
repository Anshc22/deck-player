  // ——— VOD resume (YouTube embeds + local files; Twitch embeds expose no position API) ———
  const RESUME_KEY = 'deck_resume_v1';
  const RESUME_TTL = 90 * 24 * 3600 * 1000;
  function deckProgressMapCached(key) {
    if (typeof deckJsonCacheGet === 'function') {
      return deckJsonCacheGet(key, (rawStr) => {
        try {
          const raw = JSON.parse(rawStr || '{}');
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
          const out = {};
          for (const k in raw) {
            const entry = raw[k];
            if (entry && typeof entry === 'object' && !Array.isArray(entry)) out[k] = entry;
          }
          return out;
        } catch (_) { return {}; }
      });
    }
    try {
      const raw=JSON.parse(localStorage.getItem(key)||'{}');
      if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
      return Object.fromEntries(Object.entries(raw).filter(([,entry])=>entry&&typeof entry==='object'&&!Array.isArray(entry)));
    } catch (_) { return {}; }
  }
  function deckProgressMap(key) { return Object.assign({}, deckProgressMapCached(key)); }
  function loadResumeMap() { return deckProgressMap(RESUME_KEY); }
  function saveResumeMap(m) { try { const raw=JSON.stringify(m);localStorage.setItem(RESUME_KEY,raw);deckCollectionChanged('continue',raw); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:5', e); } }
  // Progress belongs to a VIDEO, not to whatever text was pasted: the same
  // watch link with extra params, or a channel URL that later plays a different
  // stream, used to share one entry — that is what made the bar jump around.
  const __resumeKeyCache = new Map();
  let __resumeKeyGen = -1;
  let __resumeAliasMemo = null;
  function resumeKeyFor(url, parsed) {
    const original=/^file:/i.test(String(url||''))?window.DeckMediaIdentity?.canonical(url):url;if(original&&original!==url){url=original;parsed=null;}
    const linked=window.DeckTorrentIdentity?.key(url);if(linked)return linked;
    const rawStr = String(url || '');
    const curGen = typeof __deckParseUrlGen === 'number' ? __deckParseUrlGen : 0;
    if (!parsed && __resumeKeyGen === curGen && __resumeKeyCache.has(rawStr)) return __resumeKeyCache.get(rawStr);
    let out = rawStr;
    try {
      // File picker, playlists and pasted links can spell the same Windows
      // path differently. Use the decoded absolute path as its identity.
      if (/^file:\/\//i.test(rawStr) && typeof deckLocalReal === 'function' && deckLocalReal(rawStr)) {
        const file = fileUrlToPath(rawStr);
        out = pathToFileUrl(file);
      } else {
        const p = parsed || parseUrl(rawStr);
        if (p && p.id && (p.kind === 'youtube' || p.kind === 'youtube-channel')) out = 'yt:' + p.id;
        else if (p && p.kind === 'youtube-channel') {
          const t = p.channelId || p.handle || p.legacy;
          if (t) out = 'ytch:' + String(t).toLowerCase();
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:23', e); }
    if (!parsed) {
      if (__resumeKeyGen !== curGen) { __resumeKeyCache.clear(); __resumeKeyGen = curGen; }
      if (__resumeKeyCache.size >= 2048) __resumeKeyCache.delete(__resumeKeyCache.keys().next().value);
      __resumeKeyCache.set(rawStr, out);
    }
    return out;
  }
  function resumeFileKeyMatches(candidate, key) {
    const other = resumeKeyFor(candidate);
    return typeof isWin !== 'undefined' && isWin ? other.toLowerCase() === key.toLowerCase() : other === key;
  }
  function getResume(url, snapshot) {
    const m = snapshot && snapshot.resume ? snapshot.resume : deckProgressMapCached(RESUME_KEY);
    const key = resumeKeyFor(url), localFile = /^file:\/\//i.test(String(url));
    let aliasKeys = [];
    if (localFile) {
      const rev = typeof deckStoreRev === 'function' ? deckStoreRev(RESUME_KEY) : '';
      if (!__resumeAliasMemo || __resumeAliasMemo.rev !== rev || __resumeAliasMemo.ref !== m) __resumeAliasMemo = { rev, ref: m, byKey: new Map() };
      aliasKeys = __resumeAliasMemo.byKey.get(key) || null;
      if (!aliasKeys) { aliasKeys = Object.keys(m).filter(k => resumeFileKeyMatches(k,key)); __resumeAliasMemo.byKey.set(key, aliasKeys); }
    }
    const keys = Array.from(new Set([key, String(url || '')].concat(aliasKeys)));
    if (localFile) keys.sort((a,b) => (m[b] && m[b].ts || 0) - (m[a] && m[a].ts || 0));
    const earlyResume = localFile || (String(url || '').includes('kick.com') && (parseUrl(url) || {}).kind === 'kick-vod');
    for (let i = 0; i < keys.length; i++) {
      const r = m[keys[i]];
      if (!r || !Number.isFinite(r.t) || (earlyResume ? r.t <= 0 : r.t < 10)) continue;
      if (Date.now() - (r.ts || 0) > RESUME_TTL) continue;
      // Saved at the very end (it played to the finish): open from the start
      // rather than seeking into the last seconds, where it ends at once.
      if (Number.isFinite(r.dur) && r.dur > 10 && r.t >= r.dur - 5) return null;
      return r;
    }
    return null;
  }
  function setResume(url, t, label, dur, parsed) {
    if (!url || !Number.isFinite(t) || t < 0) return;
    try { if (typeof lfPrivateUrl === 'function' && lfPrivateUrl(url)) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:49', e); }
    const m = loadResumeMap();
    const key = resumeKeyFor(url, parsed);
    const fileKeys = /^file:\/\//i.test(String(url)) ? Object.keys(m).filter(k => k !== key && resumeFileKeyMatches(k,key)) : [];
    const prev = m[key] || m[url] || (fileKeys.length ? m[fileKeys[0]] : null) || {};
    m[key] = { t: Math.floor(t), ts: Date.now(), label: String(label || prev.label || '').slice(0, 80),
      dur: (dur && isFinite(dur) && dur > 0) ? Math.floor(dur) : (prev.dur || null),
      // Keep a loadable URL: 'yt:<id>' keys still need watch?v=<id> to replay.
      u: (/^https?:/i.test(String(url)) || (typeof deckLocalReal === 'function' && deckLocalReal(url))) ? url : (prev.u || null) };
    if (key !== url && m[url] && m[url].u) delete m[url];
    fileKeys.forEach(k => delete m[k]);
    const keys = Object.keys(m);
    if (keys.length > 200) {
      keys.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0));
      keys.slice(0, keys.length - 200).forEach(k => delete m[k]);
    }
    saveResumeMap(m);
    try { deckWatchLog(url, t, dur, label, parsed); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:66', e); }
  }
  // ——— Watch log: how much of each video was watched, and when ———
  // Separate from resume points (those are dropped when a video is finished
  // or cleared) so lists can keep showing "✓ 71% · 2d ago" / "✓ Watched".
  const WATCHLOG_KEY = 'deck_watched_v1';
  const deckWatchChangedUrls = new Set();
  let deckWatchChangedAll = false;
  let deckWatchNotifyT = 0;
  function deckWatchNotify(urls, all) {
    try {
      if (all) deckWatchChangedAll = true;
      else if (Array.isArray(urls)) urls.forEach(u => { if (u) deckWatchChangedUrls.add(String(u)); });
      else if (urls) deckWatchChangedUrls.add(String(urls));
      if (deckWatchNotifyT) return;
      deckWatchNotifyT = setTimeout(() => {
        deckWatchNotifyT = 0;
        const list = Array.from(deckWatchChangedUrls);
        const isAll = deckWatchChangedAll;
        deckWatchChangedUrls.clear();
        deckWatchChangedAll = false;
        if (!isAll && !list.length) return;
        try { window.dispatchEvent(new CustomEvent('deck-watch-changed', { detail: { urls: list, all: isAll } })); } catch (_e) { deckDebugCatch('10-resume-oauth-local-files', _e); }
      }, 0);
    } catch (_e) { deckDebugCatch('10-resume-oauth-local-files', _e); }
  }
  function deckWatchLoad() { return deckProgressMap(WATCHLOG_KEY); }
  function deckWatchSave(m) {
    try {
      const keys = Object.keys(m);
      if (keys.length > 1500) {
        keys.sort((a, b) => (m[a].last || 0) - (m[b].last || 0));
        keys.slice(0, keys.length - 1500).forEach(k => delete m[k]);
      }
      localStorage.setItem(WATCHLOG_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:81', e); }
  }
  function deckWatchLog(url, t, dur, label, parsed) {
    if (!url || !Number.isFinite(t) || t < 0) return;
    try { if (typeof lfPrivateUrl === 'function' && lfPrivateUrl(url)) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:85', e); }
    const key = resumeKeyFor(url, parsed);
    if (!/^yt:|^https?:|^file:/i.test(key)) return;
    const m = deckWatchLoad();
    const now = Date.now();
    const prev = m[key];
    const e = prev || { first: now, max: 0 };
    const prevMax = e.max || 0, prevDur = e.dur || 0, prevDone = !!e.done;
    // A rewatch is a new playback session, not a paused tab or a seek: require
    // either a long gap since the last progress write or a restart from 0:00.
    const prevLast = Number(e.last) || 0, prevT = Number(e._lastT) || 0;
    const restart = t < 10 && prevT > 30;
    if (!e.plays) e.plays = 1;
    else if ((prevLast && now - prevLast > 20 * 60000) || restart) e.plays = Math.min(999, e.plays + 1);
    e._lastT = restart ? Math.floor(t) : Math.max(prevT, Math.floor(t));
    e.last = now;
    e.max = Math.max(e.max || 0, Math.floor(t));
    let useDur = dur && isFinite(dur) && dur > 0 ? Math.floor(dur) : 0;
    if (!useDur && !e.dur) {
      try { const vi = typeof deckVinfoGet === 'function' ? deckVinfoGet(url) : null; if (vi && vi.durSec > 0) useDur = Math.floor(vi.durSec); } catch (_e) { deckDebugCatch('10-resume-oauth-local-files', _e); }
    }
    if (useDur > 0) e.dur = useDur;
    if (label) e.label = String(label).slice(0, 80);
    if (e.dur && e.max >= e.dur - 8) { e.done = true; delete e.manualUnwatched; }
    m[key] = e;
    deckWatchSave(m);
    if (!prev || e.max !== prevMax || (e.dur || 0) !== prevDur || !!e.done !== prevDone) deckWatchNotify(url);
  }
  function deckWatchMarkDone(url, label) {
    if (!url) return;
    try { if (typeof lfPrivateUrl === 'function' && lfPrivateUrl(url)) return; } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:101', e); }
    const key = resumeKeyFor(url);
    const m = deckWatchLoad();
    const now = Date.now();
    const e = m[key] || { first: now, max: 0 };
    if (typeof e.manualMax !== 'number') e.manualMax = e.max || 0;
    e.last = now; e.done = true; delete e.manualUnwatched;
    if (e.dur) e.max = e.dur;
    if (label && !e.label) e.label = String(label).slice(0, 80);
    m[key] = e;
    deckWatchSave(m);
    deckWatchNotify(url);
  }
  function deckWatchActualProgress(url, snapshot) {
    try {
      if (!url) return { max: 0, dur: 0, pct: 0 };
      const key = resumeKeyFor(url);
      const e = (snapshot ? snapshot.watch : deckProgressMapCached(WATCHLOG_KEY))[key] || null;
      const r = typeof getResume === 'function' ? getResume(url, snapshot) : null;
      const eMax = e ? (typeof e.manualMax === 'number' ? e.manualMax : (e.max || 0)) : 0;
      const rMax = r && Number.isFinite(r.t) && r.t > 0 ? Math.floor(r.t) : 0;
      const max = Math.max(eMax, rMax);
      let dur = (e && e.dur > 0 ? e.dur : 0) || (r && r.dur > 0 ? Math.floor(r.dur) : 0);
      if (!dur && typeof deckVinfoGet === 'function') {
        try { const vi = deckVinfoGet(url); if (vi && vi.durSec > 0) dur = Math.floor(vi.durSec); } catch (_e) {}
      }
      const pct = dur > 0 && max > 0 ? Math.max(1, Math.min(100, Math.round(max / dur * 100))) : 0;
      return { max, dur, pct };
    } catch (_e) { return { max: 0, dur: 0, pct: 0 }; }
  }
  function deckWatchToggle(url, label) {
    if (!url) return null;
    try { if (typeof lfPrivateUrl === 'function' && lfPrivateUrl(url)) return null; } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:toggle', e); }
    const key = resumeKeyFor(url);
    if (!/^yt:|^https?:|^file:/i.test(key)) return null;
    const wasWatched = typeof deckIsWatched === 'function' ? deckIsWatched(url) : !!deckWatchInfo(url)?.done;
    const m = deckWatchLoad();
    const now = Date.now();
    const r = typeof getResume === 'function' ? getResume(url) : null;
    if (!wasWatched) {
      const e = m[key] || { first: now, max: 0 };
      const actualMax = Math.max(typeof e.manualMax === 'number' ? e.manualMax : (e.max || 0), r && Number.isFinite(r.t) ? Math.floor(r.t) : 0);
      if (typeof e.manualMax !== 'number') e.manualMax = actualMax;
      if (!e.dur && r && r.dur > 0) e.dur = Math.floor(r.dur);
      if (!e.dur && typeof deckVinfoGet === 'function') {
        try { const vi = deckVinfoGet(url); if (vi && vi.durSec > 0) e.dur = Math.floor(vi.durSec); } catch (_e) {}
      }
      e.max = actualMax;
      e.last = now;
      e.done = true;
      e.manualDone = true;
      delete e.manualUnwatched;
      if (label && !e.label) e.label = String(label).slice(0, 80);
      m[key] = e;
      deckWatchSave(m);
    } else {
      const e = m[key] || { first: now, max: 0 };
      if (typeof e.manualMax === 'number') { e.max = e.manualMax; delete e.manualMax; }
      else if (r && Number.isFinite(r.t) && r.t > 0 && e.dur && e.max >= e.dur - 8) { e.max = Math.floor(r.t); }
      e.done = false;
      delete e.manualDone;
      const thresh = deckWatchedPct(url);
      const stillOver = !!(e.dur && e.max / e.dur * 100 >= thresh) || !!(r && r.dur && r.t / r.dur * 100 >= thresh);
      if (stillOver) e.manualUnwatched = true;
      else delete e.manualUnwatched;
      if (!e.max && !e.manualUnwatched && !(r && r.t > 0)) delete m[key];
      else m[key] = e;
      deckWatchSave(m);
    }
    deckWatchNotify(url);
    try { if (typeof renderContinue === 'function') renderContinue(); } catch (_e) {}
    try { if (typeof renderQueue === 'function') renderQueue(); } catch (_e) {}
    try { if (typeof renderRelated === 'function') renderRelated(); } catch (_e) {}
    try { if (typeof deckUploadsDecorate === 'function') deckUploadsDecorate(); } catch (_e) {}
    const actual = deckWatchActualProgress(url);
    const watched = !wasWatched;
    try {
      if (typeof errorLine !== 'undefined' && errorLine) {
        errorLine.textContent = watched
          ? 'Marked as fully watched.'
          : (actual.pct > 0 ? ('Restored actual watch time (' + actual.pct + '%).') : 'Marked as unwatched.');
      }
    } catch (_e) {}
    return { watched, actual, info: deckWatchInfo(url) };
  }
  // "Fully watched" threshold (Settings → Library & recommendations), 50–100%.
  // A video / VOD / playlist item can have its own (right-click ▸ Finish
  // threshold…), which wins over the global one.
  const FINISH_OVR_KEY = 'deck_finish_overrides_v1';
  let __finishOvrRaw = null, __finishOvrVal = null;
  function deckFinishOverrides() {
    try {
      const raw = (typeof deckPrefGet === 'function' ? deckPrefGet(FINISH_OVR_KEY) : localStorage.getItem(FINISH_OVR_KEY)) || '{}';
      if (raw === __finishOvrRaw && __finishOvrVal) return __finishOvrVal;
      __finishOvrRaw = raw;
      __finishOvrVal = JSON.parse(raw) || {};
      return __finishOvrVal;
    } catch (e) { return {}; }
  }
  function deckFinishOverride(url, snapshot) {
    try { if (!url) return null; const v = (snapshot ? snapshot.finish : deckFinishOverrides())[resumeKeyFor(url)]; return isFinite(v) ? Math.max(10, Math.min(100, v)) : null; } catch (e) { return null; }
  }
  function deckWatchedPct(url, snapshot) {
    const o = deckFinishOverride(url, snapshot);
    if (o != null) return o;
    if (snapshot) return snapshot.pct;
    try { const v = parseFloat(typeof deckPrefGet === 'function' ? deckPrefGet('deck_watched_pct') : localStorage.getItem('deck_watched_pct')); if (isFinite(v)) return Math.max(50, Math.min(100, v)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:124', e); }
    return 95;
  }
  // One immutable read per list render. Parsing the full watch log for every
  // resume candidate made growing libraries block the renderer for hundreds
  // of milliseconds. Writers still read fresh data; nothing is cached across
  // events, windows, threshold changes, backup restores, or clear-history.
  function deckWatchSnapshot(withResume) {
    const snapshot = { watch: deckProgressMapCached(WATCHLOG_KEY), finish: deckFinishOverrides(), pct: deckWatchedPct() };
    if (withResume) snapshot.resume = deckProgressMapCached(RESUME_KEY);
    return snapshot;
  }
  function deckWatchInfo(url, snapshot) {
    try {
      if (!url) return null;
      const e = (snapshot ? snapshot.watch : deckProgressMapCached(WATCHLOG_KEY))[resumeKeyFor(url)];
      if (!e || !(e.max > 0 || e.done)) return null;
      // Applied on read, so changing the threshold also re-rates past videos.
      const reached = !e.manualUnwatched && !!(e.dur && e.max / e.dur * 100 >= deckWatchedPct(url, snapshot));
      const done = !e.manualUnwatched && (!!e.done || reached);
      const pct = done ? 100 : (e.dur && e.max > 0 ? Math.max(1, Math.min(99, Math.round(e.max / e.dur * 100))) : null);
      return { pct, done, manualDone: !!e.manualDone, manualUnwatched: !!e.manualUnwatched, first: e.first, last: e.last, max: e.max, dur: e.dur || null, plays: e.plays || undefined };
    } catch (e) { return null; }
  }
  function deckAgo(ts) {
    const s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 90) return 'just now';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    if (s < 86400 * 30) return Math.round(s / 86400) + 'd ago';
    return deckDate(new Date(ts));
  }
  // Small "watched" badge for any list row; '' when never watched.
  function deckWatchDateValue(value) {
    const ts = Number(value);
    return Number.isFinite(ts) && ts > 0 && !isNaN(new Date(ts).getTime()) ? ts : null;
  }
  function deckWatchDateText(value, short) {
    const ts = deckWatchDateValue(value);
    if (!ts) return '—';
    return short ? deckAgo(ts) : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(ts);
  }
  function deckWatchDatesText(record) {
    const w = record || {};
    return 'First watched ' + deckWatchDateText(w.first) + ' · Last watched ' + deckWatchDateText(w.last);
  }
  function deckWatchDatesHtml(record) {
    const w = record || {};
    return '<div class="watch-dates">' + [['first', 'First watched'], ['last', 'Last watched']].map(([key, label]) => {
      const ts = deckWatchDateValue(w[key]);
      return '<span class="watch-date-part"><b>' + label + '</b> <time' + (ts ? ' datetime="' + new Date(ts).toISOString() + '"' : '') + '>' +
        escHtml(deckWatchDateText(ts)) + '</time></span>';
    }).join('') + '</div>';
  }
  function deckWatchedBadge(url, snapshot) {
    const w = deckWatchInfo(url, snapshot);
    if (!w) return '';
    const what = w.done ? 'Watched' : (w.pct != null ? w.pct + '%' : fmtTime(w.max));
    const tip = (w.done ? 'Watched to the end' : 'Watched ' + (w.pct != null ? w.pct + '% (' + fmtTime(w.max) + (w.dur ? ' of ' + fmtTime(w.dur) : '') + ')' : 'up to ' + fmtTime(w.max))) +
      ' · ' + deckWatchDatesText(w);
    return '<span class="watched-badge' + (w.done ? ' done' : '') + '" title="' + escHtml(tip) + '">✓ ' + what +
      ' <span class="watch-date-part">· First ' + escHtml(deckWatchDateText(w.first, true)) + '</span>' +
      ' <span class="watch-date-part">· Last ' + escHtml(deckWatchDateText(w.last, true)) + '</span></span>';
  }
  function deckWatchedBar(url, snapshot) {
    const w = deckWatchInfo(url, snapshot);
    if (!w || w.pct == null) return '';
    return '<div class="watched-bar" title="Watched ' + w.pct + '% — resume position"><div style="width:' + w.pct + '%"></div></div>';
  }
  function clearResume(url) {
    if (!url) return;
    const m = loadResumeMap();
    const key = resumeKeyFor(url);
    let hit = false;
    [key, String(url)].forEach((k) => { if (m[k]) { delete m[k]; hit = true; } });
    if (/^file:\/\//i.test(String(url))) Object.keys(m).forEach(k => { if (resumeFileKeyMatches(k,key)) { delete m[k]; hit = true; } });
    if (hit) { saveResumeMap(m); deckWatchNotify(url); }
  }
  function clearAllResume() { try { localStorage.removeItem(RESUME_KEY); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:202', e); } }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  }
  // Runs on a short timer (below) as well as on pause/seek/close, so the
  // continue-watching bar tracks real playback instead of stale jumps.
  function saveResumeForSlot(i, force, captured) {
    if (typeof deckSessionMainWindow === 'function' && !deckSessionMainWindow()) return;
    try {
      const s = slots[i];
      if (!s || !s.url || s._slotReordering) return;
      let t = null, dur = null;
      // Reordering already captured the outgoing player. A second drop can
      // arrive while its replacement is still at zero; save the captured
      // video position, never that temporary player's time.
      const point = captured && captured.slot === s && captured.url === s.url && captured.seek ? captured :
        s._slotRestore && s._slotRestore.slot === s && s._slotRestore.url === s.url && s._slotRestore.seek ? s._slotRestore : null;
      const asleep = typeof SLP !== 'undefined' && SLP.asleep[i];
      // Prefer the native player even for YouTube: an earlier iframe
      // position must not override a video now playing natively.
      const media = typeof pbMedia === 'function' ? pbMedia(i) : screens[i] && screens[i].querySelector('video, audio');
      if (point) {
        t = point.t; dur = point.dur;
      } else if (asleep && asleep.url === s.url) {
        t = asleep.t; dur = s._resumeSavedDur;
      } else if (media) {
        // A replacement player reports zero until its metadata and resume seek
        // finish. Keep the previous progress during that interval.
        if (media.readyState < 1 || media._deckResumePending) return;
        t = media.currentTime; dur = media.duration;
      }
      else if (typeof pbPos === 'function') {
        // Includes the latest YouTube embed estimate and Twitch SDK time.
        const pos = pbPos(i);
        if (pos) { t = pos.t; dur = pos.dur; }
      }
      if (t == null && s.parsed && /^youtube(?:-channel)?$/.test(s.parsed.kind)) { t = s.ytTime; dur = s.ytDur; }
      if (typeof t !== 'number' || !isFinite(t) || t < 0) return;
      t = Math.floor(t);
      dur = typeof dur === 'number' && isFinite(dur) && dur > 0 ? Math.floor(dur) : null;
      // Media events can fire several times a second. Persist each changed
      // second once; pause/seek/close also flush the latest position/duration.
      if (!force && s._resumeSavedT === t && s._resumeSavedDur === dur) return;
      s._resumeSavedT = t;
      s._resumeSavedDur = dur;
      setResume(s.url, t, s.label, dur, s.parsed);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:250', e); }
  }
  // Central restore for local <video>/<audio>: seeks on metadata load
  function attachResumeRestore(mediaEl, urlKey, label) {
    if (!mediaEl || !urlKey) return;
    try {
      const rs = getResume(urlKey);
      if (!rs || !Number.isFinite(rs.t)) return;
      if (mediaEl._deckResumeUrl === urlKey) return;
      mediaEl._deckResumeUrl = urlKey;
      mediaEl._deckResumePending = true;
      mediaEl._deckResumeTarget = rs.t;
      const events = ['loadedmetadata', 'durationchange', 'canplay'];
      const restore = () => {
        if (mediaEl.readyState < 1) return;
        try {
          const dur = mediaEl.duration;
          // A growing converted copy may not yet contain the saved moment.
          if (mediaEl._plProg && Number.isFinite(dur) && dur < rs.t + 2) return;
          const end = Number.isFinite(dur) && dur > 0 ? Math.max(0, dur - 2) : rs.t;
          const target = Math.max(0, Math.min(rs.t, end));
          mediaEl.currentTime = target;
          if (Math.abs(mediaEl.currentTime - target) > 0.5) return;
        } catch (e) { return; }
        events.forEach(type => mediaEl.removeEventListener(type, restore));
        delete mediaEl._deckResumePending;
        let resumeName2 = label || 'file';
        try { if (typeof deckFriendlyLabel === 'function' && urlKey) resumeName2 = deckFriendlyLabel(urlKey, resumeName2); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:277', e); }
        const kickVod = typeof parseUrl === 'function' && (parseUrl(urlKey) || {}).kind === 'kick-vod';
        errorLine.textContent = 'Resumed ' + resumeName2 + ' from ' + fmtTime(rs.t) + (kickVod ? ' — ↻ reloads from this position.' : ' — ↻ restarts.');
      };
      events.forEach(type => mediaEl.addEventListener(type, restore));
      if (mediaEl.readyState >= 1) restore();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:283', e); }
  }
  // Native events update progress immediately; the inexpensive fallback also
  // covers SDK players and embeds that deliver fewer position messages.
  ['timeupdate', 'pause', 'seeked', 'ended'].forEach(type => document.addEventListener(type, (e) => {
    for (let i = 0; i < MAX_SLOTS; i++) {
      if (!slots[i] || !screens[i] || !screens[i].contains(e.target)) continue;
      const media = typeof pbMedia === 'function' ? pbMedia(i) : screens[i].querySelector('video, audio');
      if (media === e.target) saveResumeForSlot(i, type !== 'timeupdate');
      break;
    }
  }, true));
  setInterval(() => { for (let i = 0; i < MAX_SLOTS; i++) saveResumeForSlot(i); }, 1000);
  window.addEventListener('beforeunload', () => { for (let i = 0; i < MAX_SLOTS; i++) saveResumeForSlot(i, true); });

  // ——— OAuth UI ———
  // Status pill + buttons that only make sense once connected (Import,
  // Disconnect) are disabled until then; Connect turns into Reconnect….
  // Platform brand marks on the Accounts sub-headers (Twitch / YouTube /
  // Spotify). Idempotent: repaints must not stack icons.
  function deckOAuthIcons() {
    try {
      if (typeof deckPlatSvg !== 'function') return;
      [['Twitch', 'twitch'], ['YouTube', 'youtube'], ['Spotify', 'spotify'], ['Kick', 'kick']].forEach(([name, plat]) => {
        Array.from(document.querySelectorAll('#settingsModal .set-sub'))
          .filter(el => el.textContent.trim() === name)
          .forEach(el => {
            if (el.querySelector(':scope > .dk-plat, :scope > .dk-ic')) return;
            el.insertAdjacentHTML('afterbegin', deckPlatSvg(plat));
          });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:314', e); }
  }
  function deckOAuthPaint(st) {
    try {
      deckOAuthIcons();
      st = st || {};
      deckOAuthConnected = { twitch: !!st.twitch, youtube: !!st.youtube, spotify: !!st.spotify, kick: !!st.kick };
      [
        ['twitch', 'Twitch', 'twitchOAuthStatus', 'btnTwitchConnect', ['btnTwitchImport', 'btnTwitchDisconnect']],
        ['youtube', 'YouTube', 'ytOAuthStatus', 'btnYtConnect', ['btnYtImport', 'btnYtDisconnect']],
        ['spotify', 'Spotify', 'spOAuthStatus', 'btnSpConnect', ['btnSpDisconnect']],
        ['kick', 'Kick', 'kickOAuthStatus', 'btnKickConnect', ['btnKickDisconnect']]
      ].forEach(([k, name, sid, cid, deps]) => {
        const on = !!st[k];
        const pill = document.getElementById(sid);
        if (pill) { pill.textContent = on ? 'Connected' : 'Not connected'; pill.style.color = ''; pill.classList.add('oauth-pill'); pill.classList.toggle('on', on); }
        const c = document.getElementById(cid);
        if (c) { c.textContent = (on ? 'Reconnect ' : 'Connect ') + name + (on ? '…' : ''); c.classList.toggle('primary', !on); }
        deps.forEach((id) => {
          const b = document.getElementById(id);
          if (!b) return;
          b.disabled = !on;
          b.title = on ? '' : 'Connect ' + name + ' first';
        });
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:338', e); }
  }
  async function refreshOAuthStatus() {
    if (!window.deck || !window.deck.getOAuthStatus) return;
    try {
      const st = await window.deck.getOAuthStatus();
      const ts = document.getElementById('twitchOAuthStatus');
      const ys = document.getElementById('ytOAuthStatus');
      const ss = document.getElementById('spOAuthStatus');
      deckOAuthPaint(st);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:348', e); }
    try { if (typeof refreshSpotifyPanel === 'function') refreshSpotifyPanel(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:349', e); }
  }
  if (window.deck && window.deck.onOAuthUpdate) {
    window.deck.onOAuthUpdate((d) => {
      refreshOAuthStatus();
      try {
        if (d && d.provider === 'spotify' && typeof refreshSpotifyPanel === 'function') refreshSpotifyPanel();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:356', e); }
    });
  }
  settingsBtn.addEventListener('click', () => {
    setTimeout(() => {
      refreshOAuthStatus();
      const sec = document.getElementById('setTwitchSecret');
      const yid = document.getElementById('setYtClientId');
      const ysec = document.getElementById('setYtClientSecret');
      const kid = document.getElementById('setKickClientId');
      const ksec = document.getElementById('setKickClientSecret');
      if (sec) sec.value = appSettings.twitchClientSecret || '';
      if (yid) yid.value = appSettings.youtubeClientId || '';
      if (ysec) ysec.value = appSettings.youtubeClientSecret || '';
      if (kid) kid.value = appSettings.kickClientId || '';
      if (ksec) ksec.value = appSettings.kickClientSecret || '';
    }, 80);
  });
  // Already signed in: "Reconnect…" asks first instead of silently starting a
  // brand-new sign-in (Twitch shows a fresh activation code every time).
  var deckOAuthConnected = { twitch: false, youtube: false, spotify: false, kick: false };
  let deckReconnectOk = null;
  document.addEventListener('click', async (e) => {
    const b = e.target && e.target.closest ? e.target.closest('#btnTwitchConnect, #btnYtConnect, #btnSpConnect, #btnKickConnect') : null;
    if (!b) return;
    const prov = b.id === 'btnTwitchConnect' ? 'twitch' : b.id === 'btnYtConnect' ? 'youtube' : b.id === 'btnKickConnect' ? 'kick' : 'spotify';
    if (!deckOAuthConnected[prov] || deckReconnectOk === b.id) { deckReconnectOk = null; return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    const name = prov === 'twitch' ? 'Twitch' : prov === 'youtube' ? 'YouTube' : prov === 'kick' ? 'Kick' : 'Spotify';
    const ok = await deckConfirm('Reconnect ' + name + '?',
      'You are already connected to ' + name + '. Reconnecting signs you in again from scratch — only needed if chat sending or imports stopped working.',
      'Reconnect');
    if (!ok) { errorLine.textContent = name + ' is still connected — nothing changed.'; return; }
    deckReconnectOk = b.id;
    const cur = document.getElementById(b.id);
    if (cur) cur.click();
  }, true);

  // Connect uses what is typed in Settings right now (saved first — no
  // separate Save needed) and reports inside the dialog: the status line is
  // hidden behind it, which made a refused Connect look like a dead button.
  const DECK_OAUTH_FIELDS = {
    btnTwitchConnect: { status: 'twitchOAuthStatus', fields: { setTwitch: 'twitchClientId', setTwitchSecret: 'twitchClientSecret' } },
    btnYtConnect: { status: 'ytOAuthStatus', fields: { setYtClientId: 'youtubeClientId', setYtClientSecret: 'youtubeClientSecret' } },
    btnSpConnect: { status: 'spOAuthStatus', fields: { setSpotifyId: 'spotifyClientId', setSpotifySecret: 'spotifyClientSecret' } },
    btnKickConnect: { status: 'kickOAuthStatus', fields: { setKickClientId: 'kickClientId', setKickClientSecret: 'kickClientSecret' } },
    btnTwitchDisconnect: { status: 'twitchOAuthStatus' },
    btnYtDisconnect: { status: 'ytOAuthStatus' },
    btnSpDisconnect: { status: 'spOAuthStatus' },
    btnKickDisconnect: { status: 'kickOAuthStatus' }
  };
  function deckOAuthSay(id, text, bad) {
    const cfg = DECK_OAUTH_FIELDS[id];
    const st = cfg && document.getElementById(cfg.status);
    if (st) { st.textContent = text; st.style.color = bad ? '#ff7b72' : ''; }
    errorLine.textContent = text;
  }
  function deckSpotifyIdProblem(v) {
    v = String(v || '').trim();
    if (!v) return 'Paste your Spotify app’s Client ID first (developer.spotify.com → your app → Settings).';
    if (/^[0-9a-f]{32}$/i.test(v)) return '';
    if (/^[a-z0-9]{30}$/.test(v)) return 'That is not a Spotify Client ID (it looks like a Twitch app ID). Spotify IDs are 32 characters, 0–9 and a–f: developer.spotify.com → your app → Settings → Client ID.';
    return 'That does not look like a Spotify Client ID (' + v.length + ' characters; expected 32, only 0–9 and a–f). Copy the Client ID, not the secret.';
  }
  function bindOAuthBtn(id, fn) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', async () => {
      try {
        const cfg = DECK_OAUTH_FIELDS[id];
        if (cfg && cfg.fields && window.deck && window.deck.setSettings) {
          const partial = {};
          Object.keys(cfg.fields).forEach(fid => {
            const f = document.getElementById(fid);
            if (!f) return;
            const v = String(f.value || '').trim();
            if (v !== String(appSettings[cfg.fields[fid]] || '')) partial[cfg.fields[fid]] = v;
          });
          if (id === 'btnSpConnect') {
            const f = document.getElementById('setSpotifyId');
            const bad = deckSpotifyIdProblem(f ? f.value : appSettings.spotifyClientId);
            if (bad) { deckOAuthSay(id, bad, true); return; }
          }
          if (Object.keys(partial).length) { Object.assign(appSettings, partial); await window.deck.setSettings(partial); }
        }
        deckOAuthSay(id, 'Working…');
        const res = await fn();
        if (res && res.error) deckOAuthSay(id, res.error, true);
        else if (res && res.message) deckOAuthSay(id, res.message);
        else { errorLine.textContent = ''; refreshOAuthStatus(); }
      } catch (e) { deckOAuthSay(id, String(e.message || e), true); }
    });
  }
  // Live check while typing the Spotify Client ID.
  try {
    const spf = document.getElementById('setSpotifyId');
    if (spf) spf.addEventListener('input', () => {
      const v = spf.value.trim();
      const bad = v ? deckSpotifyIdProblem(v) : '';
      spf.style.borderColor = bad ? '#ff7b72' : '';
      spf.title = bad || '';
      const st = document.getElementById('spOAuthStatus');
      if (st && (bad || st.style.color)) { st.textContent = bad || ''; st.style.color = bad ? '#ff7b72' : ''; }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:467', e); }
  bindOAuthBtn('btnTwitchConnect', () => window.deck.startTwitchOAuth());
  bindOAuthBtn('btnTwitchDisconnect', () => window.deck.disconnectTwitch());
  bindOAuthBtn('btnYtConnect', () => window.deck.startYouTubeOAuth());
  bindOAuthBtn('btnYtDisconnect', () => window.deck.disconnectYouTube());
  bindOAuthBtn('btnSpConnect', () => window.deck.startSpotifyOAuth());
  bindOAuthBtn('btnSpDisconnect', () => window.deck.disconnectSpotify());
  bindOAuthBtn('btnKickConnect', () => window.deck.startKickOAuth());
  bindOAuthBtn('btnKickDisconnect', () => window.deck.disconnectKick());

  const btnKickImport = document.getElementById('btnKickImport');
  if (btnKickImport) {
    btnKickImport.addEventListener('click', async () => {
      try {
        if (!window.deck || !window.deck.importKickFollows) {
          errorLine.textContent = 'Import bridge missing — restart Deck fully';
          return;
        }
        const partition = typeof lfActivePartition === 'function' ? lfActivePartition('kick') : null;
        deckOAuthSay('btnKickConnect', 'Importing Kick follows…');
        let res = await Promise.race([
          window.deck.importKickFollows({ partition }),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Import timed out — check connection and retry')), 25000))
        ]);
        if (res && res.needLogin && window.deck.webLogin) {
          deckOAuthSay('btnKickConnect', 'Sign in to Kick to import follows…');
          await window.deck.webLogin({ platform: 'kick', partition });
          res = await Promise.race([
            window.deck.importKickFollows({ partition }),
            new Promise((_, rej) => setTimeout(() => rej(new Error('Import timed out — check connection and retry')), 25000))
          ]);
        }
        if (!res || !res.ok) {
          deckOAuthSay('btnKickConnect', (res && res.error) || 'Import failed', true);
          return;
        }
        let added = 0;
        (res.follows || []).forEach(f => {
          if (f && f.url && !deckFindFavorite(f.url)) {
            favorites.push({ url: f.url, label: f.label || f.slug || f.url, kind: 'kick' });
            added++;
          }
        });
        saveFavorites();
        const lib = document.getElementById('library');
        if (lib) lib.classList.remove('collapsed');
        renderFavorites();
        renderChips();
        refreshOAuthStatus();
        errorLine.textContent = 'Imported ' + added + ' new Kick follows (' + (res.follows || []).length + ' total). Open LIBRARY to see them.';
      } catch (e) {
        deckOAuthSay('btnKickConnect', 'Import error: ' + (e.message || e), true);
      }
    });
  }

  const btnTwitchImport = document.getElementById('btnTwitchImport');
  if (btnTwitchImport) {
    btnTwitchImport.addEventListener('click', async () => {
      try {
        if (!window.deck || !window.deck.importTwitchFollows) {
          errorLine.textContent = 'Import bridge missing — restart Deck fully';
          return;
        }
        // Fast pre-check: never leave the button hanging on network/OAuth.
        try {
          if (window.deck.getOAuthStatus) {
            const st = await Promise.race([
              window.deck.getOAuthStatus(),
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))
            ]);
            if (st && !st.twitch) { errorLine.textContent = 'Connect Twitch first (Settings → Connect Twitch)'; return; }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:492', e); }
        errorLine.textContent = 'Importing Twitch follows…';
        const res = await Promise.race([
          window.deck.importTwitchFollows(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Import timed out — check connection and retry')), 25000))
        ]);
        if (!res || !res.ok) {
          const msg = (res && res.error) || 'Import failed';
          errorLine.textContent = msg;
          return;
        }
        let added = 0;
        (res.follows || []).forEach(f => {
          if (!deckFindFavorite(f.url)) {
            favorites.push({ url: f.url, label: f.label, kind: 'twitch' });
            added++;
          }
        });
        saveFavorites();
        const lib = document.getElementById('library');
        if (lib) lib.classList.remove('collapsed');
        renderFavorites();
        renderChips();
        errorLine.textContent = 'Imported ' + added + ' new Twitch follows (' + (res.follows || []).length + ' total). Open LIBRARY to see them.';
      } catch (e) {
        errorLine.textContent = 'Import error: ' + (e.message || e);
      }
    });
  }
  const btnYtImport = document.getElementById('btnYtImport');
  if (btnYtImport) {
    btnYtImport.addEventListener('click', async () => {
      try {
        if (!window.deck || !window.deck.importYouTubeSubs) {
          errorLine.textContent = 'Import bridge missing — restart Deck fully';
          return;
        }
        // Fast pre-check: never leave the button hanging on network/OAuth.
        try {
          if (window.deck.getOAuthStatus) {
            const st = await Promise.race([
              window.deck.getOAuthStatus(),
              new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))
            ]);
            if (st && !st.youtube) { errorLine.textContent = 'Connect YouTube first (Settings → Connect YouTube)'; return; }
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:538', e); }
        errorLine.textContent = 'Importing YouTube subscriptions…';
        const res = await Promise.race([
          window.deck.importYouTubeSubs(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Import timed out — check connection and retry')), 25000))
        ]);
        if (!res || !res.ok) {
          errorLine.textContent = (res && res.error) || 'Import failed';
          return;
        }
        let added = 0;
        (res.channels || []).forEach(f => {
          if (!deckFindFavorite(f.url)) {
            favorites.push({ url: f.url, label: f.label, kind: f.kind || 'youtube-channel' });
            added++;
          }
        });
        saveFavorites();
        const lib = document.getElementById('library');
        if (lib) lib.classList.remove('collapsed');
        renderFavorites();
        renderChips();
        errorLine.textContent = 'Imported ' + added + ' new YouTube subscriptions (' + (res.channels || []).length + ' total). Open LIBRARY to see them.';
      } catch (e) {
        errorLine.textContent = 'Import error: ' + (e.message || e);
      }
    });
  }

  // Palette: play next in queue
  // (openPalette already defined; patch buildPaletteItems if exists)
  try {
    const _bpi = buildPaletteItems;
    buildPaletteItems = function(q) {
      _bpi(q);
      if (ytQueue.length) {
        paletteItems.unshift({
          label: 'Play next in queue',
          run: () => {
            const next = Math.min(ytQueueIndex + 1, ytQueue.length - 1);
            playQueueIndex(next);
          }
        });
        // re-render list roughly
        if (paletteList) {
          const qq = (q || '').trim().toLowerCase();
          const filtered = paletteItems.filter(it => !qq || it.label.toLowerCase().includes(qq));
          if (deckPaletteCollecting) { paletteItems = filtered; return; }
          paletteList.innerHTML = '';
          filtered.slice(0, 14).forEach((it, idx) => {
            const div = document.createElement('div');
            div.className = 'palette-item' + (idx === 0 ? ' active' : '');
            div.textContent = it.label;
            div.addEventListener('click', () => { it.run(); closePalette(); });
            paletteList.appendChild(div);
          });
          paletteItems = filtered;
        }
      }
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:597', e); }


  // ——— Motion-only slot chrome (number, controls, viewers, volume, ×) ———
  // Like an embed's own controls: shown on a real mouse move over the slot,
  // hidden 2 s after the pointer stops or soon after it leaves. Held while the
  // pointer rests on the bar strip, a bar control is being dragged (volume)
  // or has keyboard focus. Moves over an embed's iframe never reach Deck, so
  // while the pointer is inside one the cursor position is polled instead.
  const chromeTimers = {};
  const chromePos = { x: -1, y: -1, cx: -1, cy: -1 };
  let chromeDragFrame = null;
  const CHROME_SEL = '.slot-label, .health, .slot-controls, .vol-row, .close-slot, .slot-meter, .slot-stats';
  function chromeOnBar(f) {
    try {
      if (f.querySelector(':scope > :is(' + CHROME_SEL + '):hover')) return true;
      // The strip between the controls (frame padding above the video).
      if (f.matches(':hover')) {
        const r = f.getBoundingClientRect();
        const bar = parseFloat(getComputedStyle(f).paddingTop) || 0;
        if (bar >= 12 && chromePos.cy >= r.top && chromePos.cy < r.top + bar) return true;
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:619', e); }
    return false;
  }
  function chromeHold(f) {
    try {
      if (chromeDragFrame === f) return true;
      const a = document.activeElement;
      // Keyboard focus only: a clicked button keeps focus, which must not pin the chrome.
      if (a && a !== document.body && a.tagName !== 'IFRAME' && a.tagName !== 'WEBVIEW' && f.contains(a) && a.closest(CHROME_SEL) && a.matches(':focus-visible')) return true;
      return chromeOnBar(f);
    } catch (e) { return false; }
  }
  function chromeHide(i, f, delay) {
    clearTimeout(chromeTimers[i]);
    chromeTimers[i] = setTimeout(() => {
      if (chromeHold(f)) { chromeHide(i, f, 2000); return; }
      f.classList.remove('chrome-visible');
    }, delay);
  }
  function chromeShow(i, f) {
    f.classList.add('chrome-visible');
    chromeHide(i, f, 2000);
  }
  let chromeIfr = null, chromeIfrLast = null, chromeIfrT = 0;
  function chromeIfrStop() { clearTimeout(chromeIfrT); chromeIfrT = 0; chromeIfr = null; chromeIfrLast = null; }
  function chromeIfrPoll() {
    chromeIfrT = 0;
    const f = chromeIfr;
    if (!f || !window.deck || !window.deck.cursorPos) return;
    window.deck.cursorPos().then((p) => {
      if (chromeIfr !== f) return;
      const i = frames.indexOf(f);
      const r = f.getBoundingClientRect();
      if (!p || p.x < r.left || p.x >= r.right || p.y < r.top || p.y >= r.bottom) {
        chromeIfrStop();
        if (i >= 0 && chromeDragFrame !== f) chromeHide(i, f, 600);
        return;
      }
      if (chromeIfrLast && (p.x !== chromeIfrLast.x || p.y !== chromeIfrLast.y) && i >= 0) chromeShow(i, f);
      chromeIfrLast = p;
      chromeIfrT = setTimeout(chromeIfrPoll, 250);
    }).catch(() => { chromeIfrStop(); });
  }
  frames.forEach((f, i) => {
    f.addEventListener('mouseover', (e) => {
      try {
        // Embeds (iframe or webview) swallow mouse events: poll the cursor instead.
        if (e.target && (e.target.tagName === 'IFRAME' || e.target.tagName === 'WEBVIEW')) {
          chromePos.cy = -1;
          chromeShow(i, f);
          if (chromeIfr !== f) { chromeIfrStop(); chromeIfr = f; chromeIfrPoll(); }
        } else if (chromeIfr === f) chromeIfrStop();
      } catch (err) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:671', err); }
    });
    f.addEventListener('mousemove', (e) => {
      chromePos.cx = e.clientX; chromePos.cy = e.clientY;
      // Chromium also fires mousemove when the page changes under a still cursor.
      if (e.screenX === chromePos.x && e.screenY === chromePos.y) return;
      chromePos.x = e.screenX; chromePos.y = e.screenY;
      chromeShow(i, f);
    }, { passive: true });
    f.addEventListener('pointerdown', (e) => {
      chromeShow(i, f);
      try { if (e.target.closest(CHROME_SEL)) chromeDragFrame = f; } catch (err) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:682', err); }
    }, true);
    f.addEventListener('focusin', (e) => {
      try { if (e.target.closest(CHROME_SEL) && e.target.matches(':focus-visible')) chromeShow(i, f); } catch (err) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:685', err); }
    });
    f.addEventListener('focusout', () => chromeHide(i, f, 2000));
    f.addEventListener('mouseleave', () => {
      chromePos.cy = -1;
      if (chromeIfr === f) chromeIfrStop();
      if (chromeDragFrame === f) return;
      chromeHide(i, f, 600);
    });
  });
  // A slot going fullscreen fills the screen with its embed, so the pointer
  // may never "enter" the iframe: start watching the cursor right away.
  document.addEventListener('fullscreenchange', () => {
    try {
      const fe = document.fullscreenElement;
      const f = fe && (fe.classList.contains('screen-frame') ? fe : (fe.closest && fe.closest('.screen-frame')));
      const i = f ? frames.indexOf(f) : -1;
      if (fe) {
        // Blur mouse-clicked buttons (e.g. Fullscreen button or Now Playing pin)
        // and arm auto-hide on both frame chrome and native video bar.
        try {
          const a = document.activeElement;
          if (a && a !== document.body && !a.matches(':focus-visible') && typeof a.blur === 'function') a.blur();
        } catch (_) {}
        if (i >= 0) chromeHide(i, f, 2000);
        const nv = fe.matches('.nv-wrap') ? fe : (fe.querySelector && fe.querySelector('.nv-wrap'));
        if (nv) nvBarShow(nv);
      }
      if (i >= 0 && f.querySelector('iframe, webview')) {
        chromeShow(i, f);
        if (chromeIfr !== f) { chromeIfrStop(); chromeIfr = f; chromeIfrPoll(); }
      } else if (!fe && chromeIfr && !chromeIfr.matches(':hover')) chromeIfrStop();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:706', e); }
  });
  // A drag ends however the release arrives: outside the window there may be
  // no pointerup at all, only lost capture, a blur or a button-less move.
  function chromeDragEnd() {
    const f = chromeDragFrame;
    if (!f) return;
    chromeDragFrame = null;
    const i = frames.indexOf(f);
    if (i >= 0) chromeHide(i, f, f.matches(':hover') ? 2000 : 600);
  }
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => document.addEventListener(t, chromeDragEnd, true));
  window.addEventListener('blur', chromeDragEnd);
  document.addEventListener('mousemove', (e) => { if (chromeDragFrame && !e.buttons) chromeDragEnd(); }, { capture: true, passive: true });

  // Native bar: shows on a real mouse move over the player and hides 2 s
  // after the pointer stops (Chromium also fires mousemove when the page
  // changes under a still cursor, so moves are compared by position). It
  // stays while the pointer is on the bar or one of its menus is open.
  const nvBarTimers = new WeakMap();
  const nvBarPos = { x: -1, y: -1 };
  function nvBarHold(nv) {
    try {
      const bar = nv.querySelector('.nv-bar');
      const a = document.activeElement;
      // Keyboard focus only (:focus-visible): a mouse-clicked button (like Play or
      // Fullscreen) keeps focus, which must never pin the controls open in fullscreen.
      const keyFocused = !!(bar && a && bar.contains(a) && a.matches(':focus-visible'));
      return !!((bar && (bar.matches(':hover') || keyFocused)) || nv.querySelector('.pl-menu'));
    } catch (err) { return false; }
  }
  function nvBarShow(nv) {
    nv.classList.add('controls-visible');
    clearTimeout(nvBarTimers.get(nv));
    const arm = () => nvBarTimers.set(nv, setTimeout(() => {
      if (nvBarHold(nv)) { arm(); return; }
      nv.classList.remove('controls-visible');
    }, 2000));
    arm();
  }
  document.addEventListener('mousemove', (e) => {
    try {
      if (e.screenX === nvBarPos.x && e.screenY === nvBarPos.y) return;
      nvBarPos.x = e.screenX; nvBarPos.y = e.screenY;
      const nv = e.target && e.target.closest ? e.target.closest('.nv-wrap') : null;
      if (nv) nvBarShow(nv);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:748', err); }
  }, { passive: true });
  document.addEventListener('mousedown', (e) => {
    try { const nv = e.target && e.target.closest ? e.target.closest('.nv-wrap') : null; if (nv) nvBarShow(nv); } catch (err) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:751', err); }
  }, true);
  document.addEventListener('mouseout', (e) => {
    try {
      const nv = e.target && e.target.closest ? e.target.closest('.nv-wrap') : null;
      if (!nv || (e.relatedTarget && nv.contains(e.relatedTarget)) || nvBarHold(nv)) return;
      clearTimeout(nvBarTimers.get(nv));
      nvBarTimers.set(nv, setTimeout(() => {
        if (nvBarHold(nv)) { nvBarShow(nv); return; }
        nv.classList.remove('controls-visible');
      }, 600));
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:759', err); }
  }, { passive: true });
  document.addEventListener('focusin', (e) => {
    try {
      const nv = e.target && e.target.closest ? e.target.closest('.nv-wrap') : null;
      if (nv) nvBarShow(nv);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:focus', err); }
  });

  // ——— Local file playback ———
  const fileInput = document.getElementById('fileInput');
  const openFileBtn = document.getElementById('openFileBtn');
  if (openFileBtn && fileInput) {
    // Native open dialog first: it hands back real paths, so the file keeps
    // working after a restart (resume, Continue watching, subtitles, thumbs).
    openFileBtn.addEventListener('click', async () => {
      if (window.deck && window.deck.mediaPick) {
        try {
          const r = await window.deck.mediaPick();
          if (r && r.ok && r.files && r.files.length) { deckOpenLocalPaths(r.files, activeSlot); return; }
          if (r && (r.canceled || r.cancelled)) return;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:774', e); }
      }
      fileInput.click();
    });
    fileInput.addEventListener('change', async () => {
      const files = Array.from(fileInput.files || []).filter(Boolean);
      if (!files.length) return;
      // Files with a real path go through the normal file:// route.
      const paths = files.map(f => { try { return (window.deck && window.deck.pathForFile && window.deck.pathForFile(f)) || ''; } catch (e) { return ''; } });
      if (paths.every(Boolean)) { deckOpenLocalPaths(paths, activeSlot); fileInput.value = ''; return; }
      let slot = activeSlot;
      fileInput.value = '';
      if (slots[slot] && slots[slot].url && typeof deckConfirmLocalSlotAction === 'function') {
        const choice = await deckConfirmLocalSlotAction(slot, files.map(f => 'file://' + f.name), files.map(f => f.name));
        if (choice === 'cancel') {
          try { errorLine.textContent = 'Kept slot ' + (slot + 1) + ' as it was.'; } catch (_e) { deckDebugCatch('10-resume-oauth-local-files', _e); }
          return;
        }
        if (choice === 'new-slot') {
          const maxS = typeof MAX_SLOTS === 'number' ? MAX_SLOTS : slots.length;
          const free = Array.from({ length: maxS }, (_, k) => k).find(k => !(slots[k] && slots[k].url));
          if (!Number.isInteger(free)) {
            try { errorLine.textContent = 'All slots are in use. Close a slot or add to Media queue.'; } catch (_e) { deckDebugCatch('10-resume-oauth-local-files', _e); }
            return;
          }
          if (typeof layoutCount === 'number' && free >= layoutCount) {
            try { if (typeof deckReserveSlot === 'function') deckReserveSlot(free); } catch (_e) { deckDebugCatch('10-resume-oauth-local-files', _e); }
            layoutCount = Math.max(layoutCount, (typeof layoutAutoFit !== 'undefined' && layoutAutoFit && typeof minimalLayoutFor === 'function') ? minimalLayoutFor(free + 1) : (free + 1));
            try { if (typeof applyLayout === 'function') applyLayout(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:new-slot-layout', e); }
          }
          slot = free;
        } else if (typeof choice === 'string' && choice.indexOf('slot:') === 0) {
          const picked = parseInt(choice.slice(5), 10);
          if (Number.isInteger(picked) && picked >= 0) slot = picked;
        }
        if (choice === 'queue' || choice === 'library') {
          let added = 0;
          const pq = choice === 'queue' ? window.DeckPlayQueue : null;
          files.forEach((f) => {
            try {
              if (!f) return;
              const bu = URL.createObjectURL(f);
              if (pq && typeof pq.add === 'function') {
                if (pq.add(bu, f.name, { silent: true }) === 'added') added++;
              } else {
                const k = ((f.type || '').startsWith('video') || /\.(mp4|webm|mkv|mov)$/i.test(f.name || '')) ? 'local-video' : 'local-audio';
                ytQueue.push({ url: 'file://' + f.name, label: f.name, kind: k, blobUrl: bu });
                added++;
              }
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:blob-queue', e); }
          });
          if (added) {
            const dest = choice === 'library' ? 'Media library' : 'Media queue';
            if (!pq) { try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:blob-queue-save', e); } }
            try { errorLine.textContent = (added === 1 ? ('Added ' + files[0].name + ' to ' + dest) : ('Added all ' + added + ' files to ' + dest)) + ' · kept slot ' + (slot + 1) + ' playing.'; } catch (_e) { deckDebugCatch('10-resume-oauth-local-files', _e); }
          }
          return;
        }
      }
      const file = files[0];
      const url = URL.createObjectURL(file);
      const isVideo = (file.type || '').startsWith('video') || /\.(mp4|webm|mkv|mov)$/i.test(file.name);
      setActiveSlot(slot);
      const playback = deckSlotPlaybackFlags(slot);
      saveResumeForSlot(slot, true);
      try { destroySlotMedia(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:790', e); }
      slots[slot] = {
        url: 'file://' + file.name,
        label: file.name,
        kind: isVideo ? 'local-video' : 'local-audio',
        parsed: { kind: isVideo ? 'local-video' : 'local-audio', blobUrl: url, name: file.name },
        ...playback, muted: !!playback.muted
      };
      try { if (typeof deckClearChapterStrip === 'function') deckClearChapterStrip(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:798', e); }
      screens[slot].innerHTML = '';
      if (isVideo) {
        const wrap = deckBuildNativePlayer({ src: url, muted: !!playback.muted, urlKey: 'file://' + file.name, label: file.name, skip: true, owner: slots[slot] });
        screens[slot].appendChild(wrap);
        try { if (typeof wdAttach === 'function') wdAttach(slot, wrap.querySelector('.nv-main')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:803', e); }
        try { deckAttachSlotAudio(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:804', e); }
      } else {
        // Unified native player (same bar + fullscreen + auto-hide as
        // video): a bare <audio controls> tag loses its controls in
        // fullscreen, the nv-bar does not.
        const wrap = deckBuildNativePlayer({ src: url, muted: !!playback.muted, urlKey: 'file://' + file.name, label: file.name, owner: slots[slot] });
        try {
          wrap.classList.add('nv-audio');
          const art = document.createElement('div');
          art.className = 'nv-art';
          art.innerHTML = '<div class="nv-art-ph">♪</div><div class="nv-art-t"></div>';
          art.querySelector('.nv-art-t').textContent = file.name;
          wrap.insertBefore(art, wrap.firstChild);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:817', e); }
        screens[slot].appendChild(wrap);
        try { if (typeof wdAttach === 'function') wdAttach(slot, wrap.querySelector('.nv-main')); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:819', e); }
        try { deckAttachSlotAudio(slot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:820', e); }
      }
      updateStatus(); updateSlotPicker(); updateSlotChrome();
      stopBtn.disabled = false;
      try { recent = recent.filter(r => r.label !== file.name); recent.unshift({ url: 'file://' + file.name, label: file.name, kind: isVideo ? 'local-video' : 'local-audio' }); saveRecent(); renderChips(); } catch(e){ if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:824', e); }
      // Bulk drop: everything after the first file joins the media queue
      // (blob URLs live this session — re-open via File after a restart).
      if (files.length > 1) {
        let queued = 0;
        files.slice(1).forEach((f) => {
          try {
            if (!f) return;
            const bu = URL.createObjectURL(f);
            const k = ((f.type || '').startsWith('video') || /\.(mp4|webm|mkv|mov)$/i.test(f.name || '')) ? 'local-video' : 'local-audio';
            ytQueue.push({ url: 'file://' + f.name, label: f.name, kind: k, blobUrl: bu });
            queued++;
          } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:836', e); }
        });
        if (queued) {
          try { saveQueue(); renderQueue(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:839', e); }
          try { errorLine.textContent = 'Playing ' + file.name + ' — ' + queued + ' more file' + (queued === 1 ? '' : 's') + ' queued.'; } catch (e) { if (typeof deckWarn === 'function') deckWarn('10-resume-oauth-local-files:841', e); }
        }
      }
      fileInput.value = '';
    });
  }

