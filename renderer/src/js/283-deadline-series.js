  // ═══ #322 Play-until-deadline & #320 Series and season metadata ═══

  // ——— #322 Play-until-deadline ———
  const DEADLINE_KEY = 'deck_queue_deadline_v1';
  const DEADLINE_STATE = { stoppedAt: 0, cfgCache: null };
  function deckDeadlineGet() {
    if (DEADLINE_STATE.cfgCache) return Object.assign({}, DEADLINE_STATE.cfgCache);
    try {
      const o = JSON.parse(localStorage.getItem(DEADLINE_KEY) || 'null');
      if (o && typeof o === 'object') {
        const rawAt = Number(o.deadlineAt) || 0;
        const expired = !!(o.enabled && rawAt > 0 && rawAt < Date.now() - 60000);
        DEADLINE_STATE.cfgCache = {
          enabled: !expired && !!o.enabled,
          deadlineAt: expired ? 0 : rawAt,
          clockText: expired ? '' : String(o.clockText || ''),
          stopAtBoundary: o.stopAtBoundary !== false,
          mode: o.mode === 'chapter' ? 'chapter' : 'item'
        };
        if (expired) {
          try { localStorage.setItem(DEADLINE_KEY, JSON.stringify(DEADLINE_STATE.cfgCache)); } catch (_e) { deckDebugCatch('283-deadline-series', _e); }
        }
        return Object.assign({}, DEADLINE_STATE.cfgCache);
      }
    } catch (_e) { deckDebugCatch('283-deadline-series', _e); }
    DEADLINE_STATE.cfgCache = { enabled: false, deadlineAt: 0, clockText: '', stopAtBoundary: true, mode: 'item' };
    return Object.assign({}, DEADLINE_STATE.cfgCache);
  }
  function deckDeadlineParseClock(clockText, nowMs) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(clockText || '').trim());
    if (!m) return 0;
    const h = parseInt(m[1], 10), min = parseInt(m[2], 10);
    if (h < 0 || h > 23 || min < 0 || min > 59) return 0;
    const now = new Date(nowMs || Date.now());
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, min, 0, 0);
    if (target.getTime() <= now.getTime() + 15000) target.setDate(target.getDate() + 1);
    return target.getTime();
  }
  function deckDeadlineSet(opts) {
    opts = opts || {};
    const now = Number(opts.now) || Date.now();
    let deadlineAt = Number(opts.deadlineAt) || 0;
    let clockText = String(opts.clockText || '').trim();
    if (!deadlineAt && Number.isFinite(Number(opts.minutesFromNow)) && Number(opts.minutesFromNow) > 0) {
      deadlineAt = now + Math.round(Number(opts.minutesFromNow) * 60000);
    } else if (!deadlineAt && clockText) {
      deadlineAt = deckDeadlineParseClock(clockText, now);
    }
    if (deadlineAt > 0 && !clockText) {
      const d = new Date(deadlineAt);
      clockText = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    const cfg = {
      enabled: opts.enabled !== false && deadlineAt > 0,
      deadlineAt,
      clockText,
      stopAtBoundary: opts.stopAtBoundary !== false,
      mode: opts.mode === 'chapter' ? 'chapter' : 'item'
    };
    DEADLINE_STATE.stoppedAt = 0;
    DEADLINE_STATE.cfgCache = Object.assign({}, cfg);
    localStorage.setItem(DEADLINE_KEY, JSON.stringify(cfg));
    try { if (typeof fxQueuePaint === 'function') fxQueuePaint(); } catch (_e) { deckDebugCatch('283-deadline-series', _e); }
    return cfg;
  }
  function deckDeadlineClear() {
    localStorage.removeItem(DEADLINE_KEY);
    DEADLINE_STATE.stoppedAt = 0;
    DEADLINE_STATE.cfgCache = null;
    try { if (typeof fxQueuePaint === 'function') fxQueuePaint(); } catch (_e) { deckDebugCatch('283-deadline-series', _e); }
    return deckDeadlineGet();
  }
  function deckDeadlineChaptersFor(url, idx, opts) {
    if (opts && opts.chaptersByUrl && Array.isArray(opts.chaptersByUrl[url])) return opts.chaptersByUrl[url];
    if (opts && opts.chaptersByIndex && Array.isArray(opts.chaptersByIndex[idx])) return opts.chaptersByIndex[idx];
    try {
      const si = slots.findIndex(s => s && s.url === url);
      if (si >= 0 && typeof fxChapters === 'function') {
        const ch = fxChapters(si);
        if (ch && ch.length) return ch;
      }
      const info = typeof deckVinfoGet === 'function' ? deckVinfoGet(url) : null;
      if (info && Array.isArray(info.chapters) && info.chapters.length) return info.chapters;
    } catch (_e) { deckDebugCatch('283-deadline-series', _e); }
    return [];
  }
  function deckDeadlinePlan(nowMs, opts) {
    opts = opts || {};
    const cfg = opts.config || deckDeadlineGet();
    const now = Number(nowMs) || Date.now();
    if (!cfg.enabled || !(cfg.deadlineAt > 0)) {
      return { enabled: false, deadlineAt: 0, budgetSec: 0, lastFullItemIndex: -1, boundaryItemIndex: -1, lastFittingChapter: null, fitsCount: 0, mode: cfg.mode, stopAtBoundary: cfg.stopAtBoundary };
    }
    const items = Array.isArray(opts.items) ? opts.items : (typeof fxQueueEstimateItems === 'function' ? fxQueueEstimateItems() : []);
    const startIndex = Number.isInteger(opts.startIndex) ? Math.max(0, opts.startIndex) : Math.max(0, typeof ytQueueIndex === 'number' ? ytQueueIndex : 0);
    const budgetSec = Math.max(0, (cfg.deadlineAt - now) / 1000);
    let usedSec = 0;
    let lastFullItemIndex = -1;
    let boundaryItemIndex = -1;
    let lastFittingChapter = null;
    for (let k = startIndex; k < items.length; k++) {
      const it = items[k];
      if (!it || it.live || !Number.isFinite(it.duration) || it.duration <= 0) {
        boundaryItemIndex = k;
        break;
      }
      const speed = (Number.isFinite(it.speed) && it.speed > 0) ? it.speed : 1;
      const pos = Math.max(0, Number(it.position) || 0);
      const remSec = Math.max(0, it.duration - pos) / speed;
      if (usedSec + remSec <= budgetSec + 0.5) {
        usedSec += remSec;
        lastFullItemIndex = k;
      } else {
        boundaryItemIndex = k;
        if (cfg.mode === 'chapter') {
          const chaps = deckDeadlineChaptersFor(it.url, k, opts);
          if (chaps && chaps.length) {
            const remainingBudgetInItem = Math.max(0, budgetSec - usedSec) * speed;
            const maxMediaTime = pos + remainingBudgetInItem;
            for (let c = 0; c < chaps.length; c++) {
              const cStart = Number(chaps[c].t ?? chaps[c].start ?? 0);
              const cEnd = (c + 1 < chaps.length) ? Number(chaps[c + 1].t ?? chaps[c + 1].start ?? it.duration) : it.duration;
              if (cEnd <= pos + 0.5) continue;
              if (cEnd <= maxMediaTime + 0.5) {
                const finishWall = now + (usedSec + Math.max(0, cEnd - pos) / speed) * 1000;
                lastFittingChapter = {
                  itemIndex: k, chapterIndex: c, title: String(chaps[c].title || ('Chapter ' + (c + 1))),
                  start: cStart, end: cEnd, finishesAt: Math.round(finishWall)
                };
              }
            }
          }
        }
        break;
      }
    }
    const fitsCount = lastFullItemIndex >= startIndex ? (lastFullItemIndex - startIndex + 1) : 0;
    const slackSec = Math.max(0, Math.round(budgetSec - usedSec));
    return {
      enabled: true, deadlineAt: cfg.deadlineAt, clockText: cfg.clockText, budgetSec: Math.round(budgetSec),
      usedSec: Math.round(usedSec), slackSec, startIndex, lastFullItemIndex, boundaryItemIndex,
      lastFittingChapter, fitsCount, totalFromCurrent: Math.max(0, items.length - startIndex),
      mode: cfg.mode, stopAtBoundary: cfg.stopAtBoundary
    };
  }
  function deckDeadlinePaintQueue() {
    try {
      const est = document.querySelector('.fx-queue-estimate');
      if (est && !est.querySelector('.fx-deadline-btn')) {
        const btn = fxButton('Deadline…', () => deckDeadlineOpen());
        btn.classList.add('fx-deadline-btn');
        if (!document.getElementById('fxDeadlineBtn')) btn.id = 'fxDeadlineBtn';
        est.append(btn);
      }
      const plan = deckDeadlinePlan();
      let pill = est && est.querySelector('.queue-deadline-pill');
      if (!plan.enabled) {
        if (pill) pill.remove();
        document.querySelectorAll('#queueList .queue-item').forEach(row => {
          row.classList.remove('queue-deadline-fit', 'queue-after-deadline');
          row.querySelector('.queue-deadline-tag')?.remove();
        });
        return;
      }
      if (est) {
        if (!pill) { pill = document.createElement('span'); pill.className = 'queue-deadline-pill'; est.append(pill); }
        const clk = new Date(plan.deadlineAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        let summary = 'Deadline ' + clk + ' · ';
        if (plan.lastFittingChapter) summary += 'Fits through #' + (plan.lastFittingChapter.itemIndex + 1) + ' ch. "' + plan.lastFittingChapter.title.slice(0, 26) + '"';
        else if (plan.lastFullItemIndex >= 0) summary += 'Fits through #' + (plan.lastFullItemIndex + 1) + ' (' + plan.fitsCount + ' item' + (plan.fitsCount === 1 ? '' : 's') + ')';
        else summary += 'Current item exceeds deadline';
        if (plan.stopAtBoundary) summary += ' · stops';
        if (pill.textContent !== summary) pill.textContent = summary;
      }
      const rows = document.querySelectorAll('#queueList .queue-item');
      rows.forEach((row, idx) => {
        row.classList.remove('queue-deadline-fit', 'queue-after-deadline');
        let tag = row.querySelector('.queue-deadline-tag');
        const isFinalItem = idx === plan.lastFullItemIndex && !plan.lastFittingChapter;
        const isChapterFit = plan.lastFittingChapter && idx === plan.lastFittingChapter.itemIndex;
        const after = (plan.lastFittingChapter ? idx > plan.lastFittingChapter.itemIndex : (plan.lastFullItemIndex >= 0 ? idx > plan.lastFullItemIndex : idx >= plan.startIndex));
        if (isFinalItem || isChapterFit) {
          row.classList.add('queue-deadline-fit');
          if (!tag) { tag = document.createElement('span'); tag.className = 'queue-deadline-tag is-boundary'; (row.querySelector('.q-label') || row).append(tag); }
          tag.className = 'queue-deadline-tag is-boundary';
          tag.textContent = isChapterFit ? ('Fits through: ' + plan.lastFittingChapter.title.slice(0, 28)) : ('Final item before ' + plan.clockText);
        } else if (after) {
          row.classList.add('queue-after-deadline');
          if (!tag) { tag = document.createElement('span'); tag.className = 'queue-deadline-tag'; (row.querySelector('.q-label') || row).append(tag); }
          tag.className = 'queue-deadline-tag';
          tag.textContent = 'After deadline';
        } else if (tag) {
          tag.remove();
        }
      });
    } catch (_e) { deckDebugCatch('283-deadline-series', _e); }
  }
  try {
    deckHookAfter('renderQueue', '283-deadline', deckDeadlinePaintQueue, { order: deckWrapperOrder() });
    const __autoNextDeadline = deckAutoplayNext;
    deckAutoplayNext = async function(i) {
      const plan = deckDeadlinePlan();
      if (plan.enabled && plan.stopAtBoundary) {
        const curIdx = typeof ytQueueIndex === 'number' ? ytQueueIndex : 0;
        const limitIdx = (plan.mode === 'chapter' && plan.lastFittingChapter) ? plan.lastFittingChapter.itemIndex : plan.lastFullItemIndex;
        if (limitIdx >= 0 && curIdx >= limitIdx) {
          DEADLINE_STATE.stoppedAt = Date.now();
          if (typeof deckToast === 'function') deckToast('Stopped at play-until-deadline boundary (' + plan.clockText + ').', 'info');
          else errorLine.textContent = 'Stopped at play-until-deadline boundary (' + plan.clockText + ').';
          return true;
        }
      }
      return __autoNextDeadline.apply(this, arguments);
    };
    setInterval(() => {
      if (document.hidden) return;
      const cfg = deckDeadlineGet();
      if (!cfg.enabled || !cfg.stopAtBoundary || cfg.mode !== 'chapter') return;
      const plan = deckDeadlinePlan(Date.now(), { config: cfg });
      if (plan.mode === 'chapter' && plan.lastFittingChapter) {
        const curIdx = typeof ytQueueIndex === 'number' ? ytQueueIndex : 0;
        const boundaryKey = curIdx + '#' + Math.round(plan.lastFittingChapter.end);
        if (DEADLINE_STATE.stoppedKey === boundaryKey) return;
        if (curIdx === plan.lastFittingChapter.itemIndex) {
          const qSlot = (typeof plQueueSlot === 'function' && plQueueSlot() >= 0) ? plQueueSlot() : activeSlot;
          const p = typeof pbPos === 'function' ? pbPos(qSlot) : null;
          if (p && !p.paused && p.t >= plan.lastFittingChapter.end - 0.5) {
            DEADLINE_STATE.stoppedAt = Date.now();
            DEADLINE_STATE.stoppedKey = boundaryKey;
            if (typeof dkSlotPlay === 'function') dkSlotPlay(qSlot, false);
            if (typeof deckToast === 'function') deckToast('Stopped at deadline chapter boundary: ' + plan.lastFittingChapter.title, 'info');
          }
        }
      }
    }, 1000);
  } catch (_e) { deckDebugCatch('283-deadline-series', _e); }

  function deckDeadlineOpen() {
    const cur = deckDeadlineGet();
    const defClock = cur.clockText || (() => { const d = new Date(Date.now() + 60 * 60000); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); })();
    const bd = msModal('deadlineModal',
      '<h2>Play Until Deadline</h2>' +
      '<p class="hint">Set a real clock deadline to see the final queue item or chapter that fits, with an optional automatic stop at the boundary.</p>' +
      '<div class="sb-hybrid-controls">' +
        '<div class="row" style="gap:8px;align-items:center">' +
          '<label>Clock deadline <input type="time" id="dlClockIn" value="' + escHtml(defClock) + '"></label>' +
          '<button type="button" data-dl-min="15">+15m</button>' +
          '<button type="button" data-dl-min="30">+30m</button>' +
          '<button type="button" data-dl-min="60">+1h</button>' +
          '<button type="button" data-dl-min="90">+1.5h</button>' +
        '</div>' +
        '<label class="row" style="gap:8px">Boundary mode <select id="dlModeSel"><option value="item"' + (cur.mode === 'item' ? ' selected' : '') + '>Full queue item boundary</option><option value="chapter"' + (cur.mode === 'chapter' ? ' selected' : '') + '>Chapter boundary (stop after last fitting chapter)</option></select></label>' +
        '<label class="row" style="gap:8px"><input type="checkbox" id="dlStopChk"' + (cur.stopAtBoundary ? ' checked' : '') + '> Stop playback automatically at the deadline boundary</label>' +
      '</div>' +
      '<div id="dlPreview" class="sb-channel-box" role="status"></div>' +
      '<div class="actions"><button type="button" id="dlClearBtn">Clear deadline</button><button type="button" id="dlSaveBtn" class="primary">Apply deadline</button><button type="button" id="dlCloseBtn">Done</button></div>', 'ms-modal');
    const clockIn = bd.querySelector('#dlClockIn');
    const modeSel = bd.querySelector('#dlModeSel');
    const stopChk = bd.querySelector('#dlStopChk');
    const prevEl = bd.querySelector('#dlPreview');
    const paint = () => {
      const targetAt = deckDeadlineParseClock(clockIn.value);
      const plan = deckDeadlinePlan(Date.now(), { config: { enabled: !!targetAt, deadlineAt: targetAt, clockText: clockIn.value, mode: modeSel.value, stopAtBoundary: stopChk.checked } });
      if (!plan.enabled) { prevEl.textContent = 'Pick a clock time to calculate what fits.'; return; }
      const itemLabel = (idx) => {
        const it = ytQueue[idx];
        return it ? ('#' + (idx + 1) + ' ' + (typeof deckFriendlyLabel === 'function' ? deckFriendlyLabel(it.url, it.label || it.url) : (it.label || it.url))) : ('#' + (idx + 1));
      };
      let html = '<b>Budget: ' + fmtTime(plan.budgetSec) + '</b> until ' + escHtml(clockIn.value) + ' · ';
      if (plan.lastFittingChapter) {
        html += 'Final fitting chapter: <b>' + escHtml(plan.lastFittingChapter.title) + '</b> in ' + escHtml(itemLabel(plan.lastFittingChapter.itemIndex)) + ' (ends at ' + fmtTime(plan.lastFittingChapter.end) + ').';
      } else if (plan.lastFullItemIndex >= 0) {
        html += 'Final fitting item: <b>' + escHtml(itemLabel(plan.lastFullItemIndex)) + '</b> (' + plan.fitsCount + ' of ' + plan.totalFromCurrent + ' remaining items fit · ' + fmtTime(plan.slackSec) + ' spare).';
      } else {
        html += 'No full item fits before ' + escHtml(clockIn.value) + '.';
      }
      prevEl.innerHTML = html;
    };
    bd.querySelectorAll('[data-dl-min]').forEach(b => b.addEventListener('click', () => {
      const d = new Date(Date.now() + parseInt(b.dataset.dlMin, 10) * 60000);
      clockIn.value = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      paint();
    }));
    clockIn.addEventListener('input', paint);
    modeSel.addEventListener('change', paint);
    stopChk.addEventListener('change', paint);
    bd.querySelector('#dlSaveBtn').addEventListener('click', () => {
      deckDeadlineSet({ clockText: clockIn.value, mode: modeSel.value, stopAtBoundary: stopChk.checked });
      deckDeadlinePaintQueue();
      paint();
    });
    bd.querySelector('#dlClearBtn').addEventListener('click', () => {
      deckDeadlineClear();
      deckDeadlinePaintQueue();
      prevEl.textContent = 'Deadline cleared.';
    });
    bd.querySelector('#dlCloseBtn').addEventListener('click', () => bd.remove());
    paint();
    return bd;
  }

  // ——— #320 Series and season metadata ———
  const SERIES_KEY = 'deck_series_meta_v1';
  const SERIES_AUTONEXT_KEY = 'deck_series_autonext';
  function deckSeriesStoreRead() {
    try {
      const o = JSON.parse(localStorage.getItem(SERIES_KEY) || '{}');
      return {
        series: (o && o.series && typeof o.series === 'object') ? o.series : {},
        overrides: (o && o.overrides && typeof o.overrides === 'object') ? o.overrides : {},
        watched: (o && o.watched && typeof o.watched === 'object') ? o.watched : {}
      };
    } catch (_) { return { series: {}, overrides: {}, watched: {} }; }
  }
  function deckSeriesStoreSave(st) {
    try {
      const trimObj = (o, max) => {
        if (!o || typeof o !== 'object') return {};
        const ks = Object.keys(o);
        if (ks.length <= max) return o;
        const out = {};
        ks.slice(-max).forEach(k => { out[k] = o[k]; });
        return out;
      };
      const bounded = {
        series: trimObj(st && st.series, 300),
        overrides: trimObj(st && st.overrides, 500),
        watched: trimObj(st && st.watched, 2000)
      };
      localStorage.setItem(SERIES_KEY, JSON.stringify(bounded));
    } catch (_e) { deckDebugCatch('283-deadline-series', _e); }
  }
  function deckSeriesNormKey(title) {
    return String(title || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff\u3040-\u30ff]+/g, ' ').trim();
  }
  function deckSeriesParseItem(item, store) {
    if (!item || !item.url) return null;
    const st = store || deckSeriesStoreRead();
    const ov = st.overrides[item.url];
    if (ov && ov.seriesTitle && Number.isInteger(ov.season) && Number.isInteger(ov.episode)) {
      const key = deckSeriesNormKey(ov.seriesTitle);
      return {
        seriesKey: key, seriesTitle: ov.seriesTitle, season: ov.season, episode: ov.episode,
        episodeTitle: ov.episodeTitle || item.label || item.title || '', url: item.url,
        duration: Number(item.duration || item.dur || 0) || 0, thumb: item.thumb || ''
      };
    }
    const rawName = String(item.label || item.title || item.url || '').split(/[/\\]/).pop().replace(/\.[a-z0-9]{2,4}$/i, '');
    const cleaned = rawName.replace(/\[[^\]]*\]/g, ' ').replace(/[._]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    let m = cleaned.match(/^(.*?)\s*[-–·]?\s*\bS(\d{1,2})\s*[·._ -]?\s*E(\d{1,3})\b(?:\s*[-–·:]?\s+(.*))?$/i);
    if (!m) m = cleaned.match(/^(.*?)\s*[-–·]?\s*\b(\d{1,2})x(\d{2,3})\b(?:\s*[-–·:]?\s+(.*))?$/i);
    if (!m) m = cleaned.match(/^(.*?)\s*[-–·]?\s*\bSeason\s*(\d{1,2})\s*(?:Episode|Ep\.?)\s*(\d{1,3})\b(?:\s*[-–·:]?\s+(.*))?$/i);
    if (!m) return null;
    const seriesTitle = String(m[1] || '').replace(/[-–·:\s]+$/, '').trim();
    const season = parseInt(m[2], 10);
    const episode = parseInt(m[3], 10);
    if (!seriesTitle || !Number.isFinite(season) || !Number.isFinite(episode)) return null;
    const epTail = String(m[4] || '').replace(/\b(2160p|1080p|720p|480p|x26[45]|hevc|web-?dl|bluray|aac|ddp).*$/i, '').trim();
    return {
      seriesKey: deckSeriesNormKey(seriesTitle), seriesTitle, season, episode,
      episodeTitle: epTail || ('Episode ' + episode), url: item.url,
      duration: Number(item.duration || item.dur || 0) || 0, thumb: item.thumb || ''
    };
  }
  function deckSeriesScan(extraItems) {
    const store = deckSeriesStoreRead();
    const resumeMap = typeof loadResumeMap === 'function' ? loadResumeMap() : {};
    const seen = new Map();
    const addCand = (it) => {
      if (!it || !it.url || seen.has(it.url)) return;
      seen.set(it.url, it);
    };
    (Array.isArray(extraItems) ? extraItems : []).forEach(addCand);
    (typeof ytQueue !== 'undefined' && Array.isArray(ytQueue) ? ytQueue : []).forEach(addCand);
    (typeof favorites !== 'undefined' && Array.isArray(favorites) ? favorites : []).forEach(addCand);
    (typeof recent !== 'undefined' && Array.isArray(recent) ? recent : []).forEach(addCand);
    try { if (typeof deckHistItems === 'function') deckHistItems().forEach(addCand); } catch (_e) { deckDebugCatch('283-deadline-series', _e); }
    Object.keys(resumeMap || {}).forEach(u => {
      const r = resumeMap[u];
      if (r) addCand({ url: u, label: r.label || u, duration: r.dur || 0 });
    });
    Object.keys(store.overrides || {}).forEach(u => {
      if (!seen.has(u)) addCand({ url: u, label: store.overrides[u].episodeTitle || u });
    });
    const groups = new Map();
    seen.forEach((it) => {
      const parsed = deckSeriesParseItem(it, store);
      if (!parsed || !parsed.seriesKey) return;
      const meta = store.series[parsed.seriesKey] || {};
      let g = groups.get(parsed.seriesKey);
      if (!g) {
        g = { key: parsed.seriesKey, title: meta.title || parsed.seriesTitle, art: meta.art || '', seasonsMap: new Map() };
        groups.set(parsed.seriesKey, g);
      }
      if (!g.art) {
        const thumb = parsed.thumb || (typeof deckTipThumb === 'function' ? deckTipThumb(parsed.url) : '') || '';
        if (thumb) g.art = thumb;
      }
      let sm = g.seasonsMap.get(parsed.season);
      if (!sm) {
        const sMeta = (meta.seasons && meta.seasons[String(parsed.season)]) || {};
        sm = { season: parsed.season, title: sMeta.title || ('Season ' + parsed.season), art: sMeta.art || g.art || '', episodes: [] };
        g.seasonsMap.set(parsed.season, sm);
      }
      const res = resumeMap[parsed.url] || null;
      const info = typeof deckVinfoGet === 'function' ? (deckVinfoGet(parsed.url) || {}) : {};
      const dur = parsed.duration || (res && res.dur) || info.durSec || 0;
      const watchedSec = (res && Number.isFinite(res.t)) ? Math.max(0, res.t) : 0;
      const manual = store.watched[parsed.url];
      const pct = manual === true ? 100 : manual === false ? 0 : (dur > 0 ? Math.min(100, Math.round((watchedSec / dur) * 100)) : 0);
      const completed = manual === true || (manual !== false && pct >= 90);
      sm.episodes.push({
        url: parsed.url, season: parsed.season, episode: parsed.episode,
        code: 'S' + String(parsed.season).padStart(2, '0') + 'E' + String(parsed.episode).padStart(2, '0'),
        title: parsed.episodeTitle, duration: dur, watchedSec, pct, completed,
        thumb: parsed.thumb || info.thumb || ''
      });
    });
    const out = [];
    groups.forEach((g) => {
      const seasons = Array.from(g.seasonsMap.values()).sort((a, b) => a.season - b.season);
      let totalEps = 0, watchedEps = 0, totalSec = 0, watchedSec = 0;
      const flat = [];
      seasons.forEach((sn) => {
        sn.episodes.sort((a, b) => a.episode - b.episode);
        sn.totalEpisodes = sn.episodes.length;
        sn.watchedEpisodes = sn.episodes.filter(e => e.completed).length;
        sn.pct = sn.totalEpisodes ? Math.round((sn.watchedEpisodes / sn.totalEpisodes) * 100) : 0;
        sn.remainingSec = sn.episodes.reduce((acc, e) => acc + (e.completed ? 0 : Math.max(0, (e.duration || 0) - (e.watchedSec || 0))), 0);
        totalEps += sn.totalEpisodes;
        watchedEps += sn.watchedEpisodes;
        totalSec += sn.episodes.reduce((acc, e) => acc + (e.duration || 0), 0);
        watchedSec += sn.episodes.reduce((acc, e) => acc + (e.completed ? (e.duration || 0) : (e.watchedSec || 0)), 0);
        flat.push(...sn.episodes);
      });
      // Next-up: resume in-progress episode first, else next episode after highest watched, else first unwatched
      let nextUp = flat.find(e => !e.completed && e.pct >= 2) || null;
      if (!nextUp) {
        let lastWatchedIdx = -1;
        flat.forEach((e, idx) => { if (e.completed) lastWatchedIdx = idx; });
        if (lastWatchedIdx >= 0 && lastWatchedIdx + 1 < flat.length) nextUp = flat[lastWatchedIdx + 1];
        else nextUp = flat.find(e => !e.completed) || flat[0] || null;
      }
      out.push({
        key: g.key, title: g.title, art: g.art, seasons,
        totalEpisodes: totalEps, watchedEpisodes: watchedEps,
        pct: totalEps ? Math.round((watchedEps / totalEps) * 100) : 0,
        totalSec, watchedSec, remainingSec: Math.max(0, totalSec - watchedSec),
        nextUp
      });
    });
    out.sort((a, b) => a.title.localeCompare(b.title));
    return out;
  }
  function deckSeriesNextUp(seriesKeyOrUrl, extraItems) {
    const all = deckSeriesScan(extraItems);
    const byKey = all.find(s => s.key === seriesKeyOrUrl);
    if (byKey) return byKey.nextUp;
    for (const ser of all) {
      const flat = ser.seasons.flatMap(sn => sn.episodes);
      const idx = flat.findIndex(e => e.url === seriesKeyOrUrl);
      if (idx >= 0) return flat[idx + 1] || null;
    }
    return null;
  }
  function deckSeriesSaveMeta(seriesKey, patch) {
    const k = deckSeriesNormKey(seriesKey);
    if (!k) return null;
    const st = deckSeriesStoreRead();
    st.series[k] = Object.assign({}, st.series[k] || {}, patch || {});
    deckSeriesStoreSave(st);
    return st.series[k];
  }
  function deckSeriesAssign(url, { seriesTitle, season, episode, episodeTitle }) {
    if (!url || !seriesTitle) return null;
    const st = deckSeriesStoreRead();
    st.overrides[url] = {
      seriesTitle: String(seriesTitle).trim().slice(0, 120),
      season: Math.max(1, parseInt(season, 10) || 1),
      episode: Math.max(1, parseInt(episode, 10) || 1),
      episodeTitle: String(episodeTitle || '').trim().slice(0, 140)
    };
    deckSeriesStoreSave(st);
    return st.overrides[url];
  }
  function deckSeriesMarkWatched(url, watched) {
    if (!url) return false;
    const st = deckSeriesStoreRead();
    if (watched === null) delete st.watched[url];
    else st.watched[url] = !!watched;
    deckSeriesStoreSave(st);
    return !!watched;
  }
  function deckSeriesOpen(selectedKey) {
    let activeKey = selectedKey || '';
    const bd = msModal('seriesModal',
      '<h2>Series &amp; Season Metadata</h2>' +
      '<p class="hint">Group episodes into series and seasons with custom artwork, season-level progress tracking, and automatic Next-Up playback.</p>' +
      '<label class="row" style="gap:8px;margin-bottom:8px"><input type="checkbox" id="seriesAutoNextChk"' + (localStorage.getItem(SERIES_AUTONEXT_KEY) !== '0' ? ' checked' : '') + '> Auto-play Next Up episode when a series episode finishes</label>' +
      '<div id="seriesBody"></div>' +
      '<div class="sb-section-head">Assign active slot to a series / season</div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap">' +
        '<input type="text" id="serAssignName" placeholder="Series title" style="flex:1;min-width:140px">' +
        '<input type="number" id="serAssignS" min="1" max="99" value="1" style="width:62px" aria-label="Season">' +
        '<input type="number" id="serAssignE" min="1" max="999" value="1" style="width:68px" aria-label="Episode">' +
        '<button type="button" id="serAssignBtn">Assign active slot</button>' +
      '</div>' +
      '<div class="hint" id="seriesStatus" role="status"></div>' +
      '<div class="actions"><button type="button" class="primary" id="seriesCloseBtn">Done</button></div>', 'ms-modal series-modal');
    const bodyEl = bd.querySelector('#seriesBody');
    const stEl = bd.querySelector('#seriesStatus');
    const paint = () => {
      const all = deckSeriesScan();
      bodyEl.innerHTML = '';
      if (!all.length) {
        bodyEl.innerHTML = '<div class="hint">No multi-episode series detected yet. Open files named like "Show Name S01E01.mkv" or assign the active slot below.</div>';
        return;
      }
      if (activeKey && !all.some(s => s.key === activeKey)) activeKey = '';
      if (!activeKey) {
        const grid = document.createElement('div');
        grid.className = 'series-grid';
        all.forEach(ser => {
          const card = document.createElement('div');
          card.className = 'series-card';
          card.innerHTML = (ser.art ? '<img loading="lazy" class="series-art" src="' + escHtml(ser.art) + '" alt="">' : '<div class="series-art">📺</div>') +
            '<div class="series-card-body"><b>' + escHtml(ser.title) + '</b>' +
            '<small style="color:var(--text-dim)">' + ser.seasons.length + ' season' + (ser.seasons.length === 1 ? '' : 's') + ' · ' + Number(ser.watchedEpisodes) + '/' + Number(ser.totalEpisodes) + ' watched (' + Number(ser.pct) + '%)</small>' +
            '<div class="series-progress-bar"><i style="width:' + ser.pct + '%"></i></div>' +
            '<div class="wu-inline"><button type="button" class="primary" data-act="open">Seasons</button>' +
            (ser.nextUp ? '<button type="button" data-act="next">Next: ' + escHtml(ser.nextUp.code) + '</button>' : '') + '</div></div>';
          card.querySelector('[data-act="open"]').addEventListener('click', () => { activeKey = ser.key; paint(); });
          const nb = card.querySelector('[data-act="next"]');
          if (nb && ser.nextUp) nb.addEventListener('click', () => { loadUrl(ser.nextUp.url, activeSlot); bd.remove(); });
          grid.appendChild(card);
        });
        bodyEl.appendChild(grid);
        return;
      }
      const ser = all.find(s => s.key === activeKey);
      const top = document.createElement('div');
      top.className = 'row';
      top.style.cssText = 'justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap;';
      top.innerHTML = '<button type="button" id="serBackBtn">← All series</button>' +
        '<div class="row" style="gap:6px;flex:1"><input type="text" id="serEditTitle" value="' + escHtml(ser.title) + '" aria-label="Series title" style="flex:1">' +
        '<input type="url" id="serEditArt" value="' + escHtml(ser.art || '') + '" placeholder="Poster artwork URL" aria-label="Poster artwork URL" style="flex:1">' +
        '<button type="button" id="serSaveMetaBtn">Save metadata</button></div>';
      top.querySelector('#serBackBtn').addEventListener('click', () => { activeKey = ''; paint(); });
      top.querySelector('#serSaveMetaBtn').addEventListener('click', () => {
        deckSeriesSaveMeta(ser.key, { title: top.querySelector('#serEditTitle').value.trim() || ser.title, art: top.querySelector('#serEditArt').value.trim() });
        stEl.textContent = 'Series metadata saved.';
        paint();
      });
      bodyEl.appendChild(top);
      ser.seasons.forEach(sn => {
        const box = document.createElement('div');
        box.className = 'series-season';
        box.innerHTML = '<div class="series-season-head"><b>' + escHtml(sn.title) + '</b><small style="color:var(--text-dim)">' + Number(sn.watchedEpisodes) + ' / ' + Number(sn.totalEpisodes) + ' episodes (' + Number(sn.pct) + '%)' + (sn.remainingSec > 0 ? ' · ' + fmtTime(sn.remainingSec) + ' left' : '') + '</small></div>' +
          '<div class="series-progress-bar" style="margin-bottom:8px"><i style="width:' + Number(sn.pct) + '%"></i></div><div class="series-ep-list"></div>';
        const epList = box.querySelector('.series-ep-list');
        sn.episodes.forEach(ep => {
          const row = document.createElement('div');
          row.className = 'series-ep-row' + (ep.completed ? ' is-watched' : '');
          row.innerHTML = '<div class="series-ep-main"><b>' + escHtml(ep.code) + '</b> · ' + escHtml(ep.title) + ' <small style="color:var(--text-dim)">(' + (ep.completed ? 'Watched' : ep.pct > 0 ? ep.pct + '%' : 'Unwatched') + ')</small></div>' +
            '<div class="series-ep-acts"><button type="button" data-a="play" class="primary">Play</button><button type="button" data-a="queue" title="Add to Media library or Media queue">＋ Add</button><button type="button" data-a="watch">' + (ep.completed ? 'Unwatch' : 'Watched') + '</button></div>';
          row.querySelector('[data-a="play"]').addEventListener('click', () => { loadUrl(ep.url, activeSlot); bd.remove(); });
          row.querySelector('[data-a="queue"]').addEventListener('click', (e) => {
            e.stopPropagation();
            const lbl = ser.title + ' · ' + ep.code;
            if (typeof deckAddMenuOpen === 'function') deckAddMenuOpen(e.currentTarget, ep.url, lbl);
            else if (typeof deckQueueAddItem === 'function') { deckQueueAddItem(ep.url, lbl); saveQueue(); renderQueue(); stEl.textContent = 'Queued ' + ep.code; }
          });
          row.querySelector('[data-a="watch"]').addEventListener('click', () => { deckSeriesMarkWatched(ep.url, !ep.completed); paint(); });
          epList.appendChild(row);
        });
        bodyEl.appendChild(box);
      });
    };
    bd.querySelector('#seriesAutoNextChk').addEventListener('change', (e) => {
      localStorage.setItem(SERIES_AUTONEXT_KEY, e.target.checked ? '1' : '0');
    });
    bd.querySelector('#serAssignBtn').addEventListener('click', () => {
      const s = slots[activeSlot];
      const name = bd.querySelector('#serAssignName').value.trim();
      if (!s || !s.url) { stEl.textContent = 'Load a video in the active slot first.'; return; }
      if (!name) { stEl.textContent = 'Enter a series title.'; return; }
      deckSeriesAssign(s.url, { seriesTitle: name, season: bd.querySelector('#serAssignS').value, episode: bd.querySelector('#serAssignE').value, episodeTitle: s.label || name });
      stEl.textContent = 'Assigned active slot to ' + name + '.';
      activeKey = deckSeriesNormKey(name);
      paint();
    });
    bd.querySelector('#seriesCloseBtn').addEventListener('click', () => bd.remove());
    paint();
    return bd;
  }

  // Auto Next-Up when an episode ends (capture phase: media 'ended' does not bubble)
  window.addEventListener('ended', (e) => {
    try {
      if (localStorage.getItem(SERIES_AUTONEXT_KEY) === '0') return;
      const fr = e.target && e.target.closest && e.target.closest('.screen-frame');
      const i = fr ? Number(fr.dataset.slot) : -1;
      if (!Number.isInteger(i) || !slots[i] || !slots[i].url) return;
      if ((slots[i].loopMode || 'off') === 'one') return;
      if (typeof autoPref === 'function' && autoPref('endAction', 'default') !== 'default') return;
      if (queueAutoplay && queueAutoplay.checked && ytQueue.length && ytQueueIndex + 1 < ytQueue.length) return;
      const endedUrl = slots[i].url;
      const next = deckSeriesNextUp(endedUrl);
      if (next && next.url && next.url !== endedUrl) {
        deckSeriesMarkWatched(endedUrl, true);
        setTimeout(() => {
          if (slots[i] && slots[i].url === endedUrl) {
            loadUrl(next.url, i);
            if (typeof deckToast === 'function') deckToast('Series Next Up: ' + next.code + ' · ' + next.title, 'info');
          }
        }, 700);
      }
    } catch (_e) { deckDebugCatch('283-deadline-series', _e); }
  }, true);

  try {
    deckPaletteExtra.push(
      { label: 'Queue: Play until deadline (clock boundary)…', run: () => deckDeadlineOpen(), hay: 'play until deadline clock time queue stop boundary chapter' },
      { label: 'Series & season browser (progress, artwork & next-up)…', run: () => deckSeriesOpen(), hay: 'series season episode metadata progress artwork next up tv show' }
    );
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      deadlineOpen: deckDeadlineOpen,
      deadlineSet: deckDeadlineSet,
      deadlineClear: deckDeadlineClear,
      deadlineGet: deckDeadlineGet,
      deadlinePlan: deckDeadlinePlan,
      deadlinePaintQueue: deckDeadlinePaintQueue,
      seriesOpen: deckSeriesOpen,
      seriesScan: deckSeriesScan,
      seriesParseItem: deckSeriesParseItem,
      seriesNextUp: deckSeriesNextUp,
      seriesSaveMeta: deckSeriesSaveMeta,
      seriesAssign: deckSeriesAssign,
      seriesMarkWatched: deckSeriesMarkWatched
    });
  } catch (_e) { deckDebugCatch('283-deadline-series', _e); }
