  // ═══ AI live-time predictions ═══
  // When an AI model is set up (Settings → AI: key + model) and "AI live-time
  // predictions" is on, each channel's next stream comes from the model
  // instead of the weekday heuristic in 170. The model gets the channel's
  // recent stream starts (local time, weekday, length) and the current time,
  // and answers next start + confidence + usual pattern. Everything that reads
  // deckLiveTimesFor follows: the "When channels go live" list (rows, pills,
  // "Next 24 h" counts), favorite chips ("~tmrw 8 PM"), the favorites
  // "Next live" sort and channel hover cards.
  //   • Official schedules (Twitch schedule, YouTube scheduled streams) still
  //     win, and live channels show live — the AI only replaces estimates.
  //   • No model, AI off, a failed request or no answer yet: the heuristic,
  //     exactly as before. Nothing is sent without a configured model.
  //   • Answers are cached per channel until its history changes, the model
  //     changes, 12 h pass, or the predicted start is 2 h gone.
  // ——— AI feature switches (Settings ▸ AI) ———
  // Every AI feature needs a configured model (key + model picked in Settings).
  // "Use AI across the app" turns them all off at once; each also has its own
  // switch. All default on — with no model set none of them does anything.
  const DECK_AI_FEATURES = [
    { id: 'livepred', key: 'deck_ai_livepred', el: 'setAiLivePred' },
    { id: 'livetitles', key: 'deck_ai_f_livetitles', el: 'setAiLiveTitles' },
    { id: 'alerts', key: 'deck_ai_f_alerts', el: 'setAiAlerts' },
    { id: 'queue', key: 'deck_ai_f_queue', el: 'setAiQueue' },
    { id: 'queuemem', key: 'deck_ai_f_queuemem', el: 'setAiQueueMem' },
    { id: 'queuememuse', key: 'deck_ai_f_queuememuse', el: 'setAiQueueMemUse' },
    { id: 'home', key: 'deck_ai_f_home', el: 'setAiHome' },
    { id: 'search', key: 'deck_ai_f_search', el: 'setAiSearch' },
    { id: 'digest', key: 'deck_ai_f_digest', el: 'setAiDigest' }
  ];
  function deckAiReady() {
    try { return typeof aiModelConfigured === 'function' && aiModelConfigured() && typeof aiKey === 'function' && !!aiKey() && typeof aiChat === 'function'; } catch (e) { return false; }
  }
  function deckAiAllOn() { try { return localStorage.getItem('deck_ai_features') !== '0'; } catch (e) { return true; } }
  function deckAiFeatSwitch(id) {
    const f = DECK_AI_FEATURES.find(x => x.id === id);
    try { return !!f && localStorage.getItem(f.key) !== '0'; } catch (e) { return true; }
  }
  // May this feature use the AI right now?
  function deckAiFeat(id) { return deckAiReady() && deckAiAllOn() && deckAiFeatSwitch(id); }
  const LTAI_KEY = 'deck_ai_live_pred_v1';
  const LTAI_TTL = 12 * 3600e3, LTAI_GRACE = 2 * 3600e3, LTAI_BATCH = 12, LTAI_SESSIONS = 30;
  const LTAI = { m: null, want: new Set(), busy: false, t: 0, lastRun: 0, failAt: 0, err: '' };
  function ltAiOn() { return deckAiFeat('livepred'); }
  function ltAiTitlesOn() { return ltAiOn() && deckAiFeatSwitch('livetitles'); }
  function ltAiAll() {
    if (LTAI.m) return LTAI.m;
    try { LTAI.m = JSON.parse(localStorage.getItem(LTAI_KEY) || '{}') || {}; } catch (e) { LTAI.m = {}; }
    return LTAI.m;
  }
  function ltAiSave() {
    try {
      const m = ltAiAll(), ks = Object.keys(m);
      if (ks.length > 300) ks.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0)).slice(0, ks.length - 300).forEach(k => delete m[k]);
      localStorage.setItem(LTAI_KEY, JSON.stringify(m));
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:54', e); }
  }
  // Changes whenever the channel's history does (new stream, seeded VODs).
  function ltAiSig(url) {
    const e = ltAll()[ltKey(url)];
    const s = (e && e.starts) || [];
    let sig = s.length + ':' + (s.length ? s[s.length - 1] : 0);
    // A new stream title or offline channel title can announce a change.
    if (ltAiTitlesOn() && e) sig += ':' + ltAiHash(ltAiTitles(url).join('|')) + ':' + ltAiHash(e.chTitle || '');
    return sig;
  }
  function ltAiHash(t) { let h = 0; t = String(t || ''); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return h.toString(36); }
  // Last few stream titles with their dates, newest last.
  function ltAiTitles(url) {
    const e = ltAll()[ltKey(url)];
    if (!e || !e.titles) return [];
    return Object.keys(e.titles).map(Number).sort((a, b) => a - b).slice(-6).map(t => ltAiLocalStamp(t).slice(0, 14) + ' “' + e.titles[t] + '”');
  }
  // Twitch keeps the offline channel title (often "NEXT STREAM SUNDAY…").
  // Refreshed every 3 h for channels about to be predicted.
  async function ltAiChannelTitles(urls) {
    if (!ltAiTitlesOn() || !window.deck || !window.deck.twitchPublic) return 0;
    const now = Date.now(), m = ltAll();
    const todo = urls.filter((u) => {
      let p = null; try { p = parseUrl(u); } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:78', e); }
      if (!p || p.kind !== 'twitch' || !p.channel) return false;
      const e = m[ltKey(u)];
      return e && now - (e.chTitleAt || 0) > 3 * 3600e3;
    });
    let n = 0;
    const work = todo.slice();
    await Promise.all([0, 1, 2, 3].map(async () => {
      while (work.length) {
        const u = work.shift();
        try {
          const r = await window.deck.twitchPublic({ op: 'channel', login: parseUrl(u).channel });
          const e = m[ltKey(u)];
          if (!e) continue;
          e.chTitleAt = Date.now();
          if (r && r.ok) { e.chTitle = String(r.title || '').slice(0, 160); n++; }
        } catch (err) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:94', err); }
      }
    }));
    if (todo.length) ltSave();
    return n;
  }
  function ltAiModelId() { try { return aiModel(); } catch (e) { return ''; } }
  // A usable cached answer, or null (missing / stale → refresh wanted).
  function ltAiGet(url, now) {
    const c = ltAiAll()[ltKey(url)];
    if (!c || c.model !== ltAiModelId() || c.sig !== ltAiSig(url) || now - (c.ts || 0) > LTAI_TTL) return null;
    if (c.at && c.at + LTAI_GRACE < now) return null;
    return c;
  }
  // The channel's sessions, one per stream day (same rule as ltModel).
  function ltAiHistory(url, now) {
    const e = ltAll()[ltKey(url)];
    const raw = ((e && e.starts) || []).filter(t => t < now && now - t < LT_WINDOW_DAYS * 86400000);
    const byDay = {};
    raw.forEach((t) => { const sd = ltStreamDay(t); if (!byDay[sd.day] || t < byDay[sd.day].t) byDay[sd.day] = { t, sd }; });
    const pad = (n) => String(n).padStart(2, '0');
    const wd = LT_WD();
    return Object.values(byDay).sort((a, b) => a.t - b.t).slice(-LTAI_SESSIONS).map((x) => {
      const d = new Date(x.t);
      const len = e.dur && e.dur[x.t] ? Math.round(e.dur[x.t] / 60) : 0;
      return wd[d.getDay()] + ' ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + (len > 10 ? ' ' + (len >= 60 ? Math.floor(len / 60) + 'h' + (len % 60 ? pad(len % 60) : '') : len + 'm') : '');
    });
  }
  function ltAiLocalStamp(t) {
    const d = new Date(t), pad = (n) => String(n).padStart(2, '0');
    return LT_WD()[d.getDay()] + ' ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  // "2026-10-18 20:05" (also "T", seconds) as local time.
  function ltAiParseTime(s) {
    const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
    if (!m) return 0;
    const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
    return isFinite(t) ? t : 0;
  }
  // Reply → { id: { at, level, pattern, why } }; anything malformed is dropped.
  function ltAiParse(text, ids, now) {
    let txt = String(text || '').replace(/```(?:json)?/g, '').trim();
    const a0 = txt.indexOf('{'), a1 = txt.lastIndexOf('}');
    if (a0 < 0 || a1 <= a0) throw new Error('no JSON in the reply');
    const obj = JSON.parse(txt.slice(a0, a1 + 1));
    const out = {};
    ids.forEach((id) => {
      const v = obj && obj[id];
      if (!v || typeof v !== 'object') return;
      let at = v.next ? ltAiParseTime(v.next) : 0;
      if (at && (at < now - LTAI_GRACE || at > now + LT_AHEAD_DAYS * 86400000)) at = 0;
      const lv = String(v.conf || v.confidence || '').toLowerCase();
      out[id] = {
        at,
        level: at ? (/^(likely|probably|maybe)$/.test(lv) ? lv : 'maybe') : 'none',
        pattern: String(v.pattern || '').replace(/\s+/g, ' ').trim().slice(0, 90),
        why: String(v.why || '').replace(/\s+/g, ' ').trim().slice(0, 160)
      };
    });
    return out;
  }
  async function ltAiPredictBatch(urls) {
    const now = Date.now();
    const items = [], ids = [];
    urls.forEach((u, i) => {
      const hist = ltAiHistory(u, now);
      if (hist.length < 2) return;
      const id = 'c' + i;
      let name = '';
      try { name = String(deckFriendlyLabel(u, u)).replace(/^(LIVE|YouTube|Twitch|Kick)\s*·\s*/i, ''); } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:163', e); }
      let plat = '';
      try { plat = (parseUrl(u) || {}).kind || ''; } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:165', e); }
      const it = { id, name: name.slice(0, 60), platform: plat, starts: hist };
      if (ltAiTitlesOn()) {
        const tt = ltAiTitles(u);
        if (tt.length) it.recentTitles = tt;
        const e = ltAll()[ltKey(u)];
        if (e && e.chTitle && liveStatus[u] !== 'on') it.offlineChannelTitle = e.chTitle;
      }
      items.push(it);
      ids.push({ id, url: u });
    });
    if (!items.length) return 0;
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } })();
    const reply = await aiChat([
      { role: 'system', content: 'You predict when streamers will next go live. For each channel you get its recent stream start times (local time, weekday, and length when known), oldest first. Find its real routine — weekdays, usual start time, drift, recent changes, breaks, after-midnight starts belonging to the evening before — and predict the NEXT start strictly after the current time (a start up to 2 hours ago that has not happened yet is fine: the streamer may be running late). Reply with ONLY a JSON object keyed by channel id: {"c0":{"next":"YYYY-MM-DD HH:MM","conf":"likely|probably|maybe","pattern":"short usual-week summary, e.g. Mon–Fri ~7:30 PM · Sat ~2 PM","why":"one short reason"}}. Use local time in the same format as the input. conf: likely = a clear, recent, regular routine; probably = a routine with gaps or drift; maybe = weak evidence. If there is no usable routine, set "next" to null. Some channels also list recentTitles (past stream titles with dates) and offlineChannelTitle (the title shown while offline); when either announces a schedule change — a set day/time, "no stream tomorrow", a vacation or break, a special event — follow the announcement over the routine and say so in "why". Ignore titles that announce nothing. No other text.' },
      { role: 'user', content: 'Current local time: ' + ltAiLocalStamp(now) + (tz ? ' (' + tz + ')' : '') + '\nChannels: ' + JSON.stringify(items) }
    ], 1600);
    const got = ltAiParse(reply, ids.map(x => x.id), now);
    const m = ltAiAll(), model = ltAiModelId();
    let n = 0;
    ids.forEach(({ id, url }) => {
      const g = got[id];
      if (!g) return;
      m[ltKey(url)] = Object.assign(g, { sig: ltAiSig(url), model, ts: now });
      n++;
    });
    ltAiSave();
    return n;
  }
  // Predict for these channels (stale ones only unless force). Serial batches.
  function ltAiCleanErr(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    const m = s.match(/\{[\s\S]*$/);
    if (m) {
      const prefix = s.slice(0, m.index).replace(/[\s.:—-]+$/, '').trim();
      let msg = '';
      try { const j = JSON.parse(m[0]); msg = (j && j.error && j.error.message) || (j && j.message) || ''; } catch (e) {
        const mm = m[0].match(/"message"\s*:\s*"([^"]+)"/);
        if (mm) msg = mm[1];
      }
      msg = String(msg || '').replace(/\s+/g, ' ').trim();
      if (/rate.?limit|free-models-per-day/i.test(msg)) msg = 'daily free-model limit reached';
      s = [prefix, msg].filter(Boolean).join(' — ');
    }
    return s.replace(/\s+/g, ' ').trim().slice(0, 110);
  }
  async function ltAiRefresh(urls, force) {
    if (!ltAiOn() || LTAI.busy) return { ok: false, n: 0, error: LTAI.busy ? 'busy' : 'AI off' };
    const now = Date.now();
    const seen = {};
    const todo = (urls || []).filter((u) => {
      const k = ltKey(u);
      if (!k || seen[k]) return false;
      seen[k] = 1;
      if (!force && ltAiGet(u, now)) return false;
      return ltAiHistory(u, now).length >= 2;
    });
    if (!todo.length) return { ok: true, n: 0 };
    LTAI.busy = true; LTAI.lastRun = now;
    try { await ltAiChannelTitles(todo); } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:208', e); }
    let n = 0, error = '';
    try {
      for (let i = 0; i < todo.length; i += LTAI_BATCH) {
        try { n += await ltAiPredictBatch(todo.slice(i, i + LTAI_BATCH)); }
        catch (e) { error = ltAiCleanErr((e && e.message) || e); LTAI.failAt = Date.now(); break; }
      }
    } finally { LTAI.busy = false; }
    LTAI.err = error;
    if (n) ltAiRepaint();
    return { ok: !error, n, error };
  }
  function ltAiRepaint() {
    try { if (typeof renderFavorites === 'function') renderFavorites(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:221', e); }
    try { if (document.getElementById('liveSchedModal')) lsPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:222', e); }
  }
  // Renders ask for channels lacking an answer; one quiet background run at
  // most every 10 min, 30 min after a failure.
  function ltAiWant(url) {
    LTAI.want.add(url);
    clearTimeout(LTAI.t);
    const delay = (typeof performance !== 'undefined' && performance.now() < 25000) ? 18000 : 4000;
    LTAI.t = setTimeout(() => {
      const now = Date.now();
      if (LTAI.busy || now - LTAI.lastRun < 10 * 60000 || now - LTAI.failAt < 30 * 60000) return;
      const urls = Array.from(LTAI.want); LTAI.want.clear();
      ltAiRefresh(urls, false).catch(() => {});
    }, delay);
  }
  // Live stream titles (53's poll) join the channel's title history.
  try {
    deckHookAfter('liveTitle', 'ai-title-history', function(r, args) {
      const url = args[0], title = args[1];
      try {
        if (title && url) {
          const e = ltAll()[ltKey(url)];
          if (e) {
            const at = e.cur || Date.now();
            e.titles = e.titles || {};
            if (e.titles[at] !== String(title).slice(0, 140)) {
              e.titles[at] = String(title).slice(0, 140);
              const ks = Object.keys(e.titles).map(Number).sort((a, b) => a - b);
              if (ks.length > 30) ks.slice(0, ks.length - 30).forEach(k => delete e.titles[k]);
              ltSave();
            }
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:254', e); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:256', e); }
  // ——— Every reader of live times ———
  try {
    deckHook('liveTimes', 'ai-live-times', function(next, args) {
      const url = args[0];
      const base = next(args);
      try {
        if (!ltAiOn() || (base && (base.live || base.scheduled))) return base;
        if (typeof liveStatus !== 'undefined' && liveStatus[url] === 'on') return base;
        const now = Date.now();
        const a = ltAiGet(url, now);
        if (!a) { if (ltAiHistory(url, now).length >= 2) ltAiWant(url); return base; }
        const md = ltModel(url, now);
        const pat = a.pattern || (base && base.pattern) || '';
        const from = md ? ' — from ' + md.total + ' stream' + (md.total === 1 ? '' : 's') + ' in the last ' + Math.max(1, Math.round(md.weeks)) + ' week' + (Math.round(md.weeks) === 1 ? '' : 's') : '';
        const usual = pat ? ' · Usually live ' + pat + (md && md.dur ? ' · streams ~' + ltDurShort(md.dur) : '') : '';
        const why = a.why ? ' · ' + a.why : '';
        if (!a.at) return { live: false, at: 0, nextText: '', level: 'none', pattern: pat, dur: md && md.dur, ai: true, tip: 'AI: no regular schedule' + why + usual + from };
        const late = a.at < now;
        const aiLevelPct = { likely: 75, probably: 50, maybe: 25 }[a.level] ?? null;
        const confPct = (base && base.confPct != null && (!a.level || a.level === base.level)) ? base.confPct : aiLevelPct;
        const spread = (base && base.spread != null) ? base.spread : null;
        return {
          live: false, at: a.at, nextText: ltWhenShort(a.at, now), late, level: a.level, confPct, spread, scheduledAt: (base && base.scheduledAt) || 0, scheduledTitle: (base && base.scheduledTitle) || '', pattern: pat, dur: md && md.dur, ai: true,
          tip: (late ? 'Running late — AI expected ~' + ltClock(a.at) : 'AI: next stream ' + a.level + ' ' + ltDay(a.at) + ' around ' + ltClock(a.at) + ' (' + ltInText((a.at - now) / 60000) + ')') + (confPct != null ? ' · ~' + confPct + '% confident (AI)' : '') + ((base && base.scheduledAt) ? ' · Also scheduled: ' + ltDay(base.scheduledAt) + ' ' + ltClock(base.scheduledAt) + (base.scheduledTitle ? ' “' + String(base.scheduledTitle).slice(0, 80) + '”' : '') : '') + why + usual + from
        };
      } catch (e) { return base; }
    }, { order: 50 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:281', e); }
  // Chips: AI estimates get a marker class (tooltip already says "AI").
  // Order 50 wraps 170's chip hook (100), which adds the estimate span.
  try {
    deckHookAfter('badgeHtml', 'ai-chip-marker', function(html, args) {
      try {
        if (html.indexOf('class="lt-next ') < 0 || !ltAiOn()) return html;
        const lt = deckLiveTimesFor(args[0]);
        return lt && lt.ai ? html.replace('class="lt-next ', 'class="lt-next lt-ai ') : html;
      } catch (e) { return html; }
    }, { order: 50 });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:292', e); }
  // Schedule list: AI pills, honest header, and a refresh on open.
  try {
    deckHookAfter('lsRowHtml', 'ai-pill', function(html, args) {
      const r = args[0];
      try {
        if (!r.lt || !r.lt.ai) return html;
        if (r.state === 'estimate' || r.state === 'late') return html.replace(/<span class="ls-pill (likely|probably|maybe)"([^>]*)>/, '<span class="ls-pill $1 ai"$2><i class="ls-ai-mk">AI</i> ');
        return html;
      } catch (e) { return html; }
    });
    deckHookAfter('lsPaint', 'ai-header', function() {
      try {
        const bd = document.getElementById('liveSchedModal');
        const hint = bd && bd.querySelector('.ls-hint-txt');
        if (hint) {
          hint.textContent = ltAiOn()
            ? 'Official schedules first; otherwise your AI model (' + ltAiModelId() + ') predicts from each channel’s past streams' + (LTAI.busy ? ' — updating…' : LTAI.err ? ' — last update failed (' + ltAiCleanErr(LTAI.err) + '), showing Deck’s own estimate where needed' : '') + '. '
            : 'Official schedules first; otherwise Deck estimates from each channel’s past streams, day by day of the week. ';
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:312', e); }
    });
    deckHookAfter('liveScheduleOpen', 'ai-refresh', function(bd) {
      try {
        const p = bd && bd.querySelector('.hint');
        const sum = p && p.querySelector('.ls-sum');
        if (p && sum && !p.querySelector('.ls-hint-txt')) {
          Array.from(p.childNodes).forEach(n => { if (n.nodeType === 3) n.remove(); });
          const s = document.createElement('span'); s.className = 'ls-hint-txt'; p.insertBefore(s, sum);
        }
        lsPaint();
        if (ltAiOn()) {
          // After 184's history seeding has had a moment, so new Twitch/Kick
          // history goes into the same request.
          setTimeout(() => {
            if (!document.getElementById('liveSchedModal')) return;
            const run = ltAiRefresh(lsChannels().map(c => c.url), false);
            lsPaint();
            run.then(() => { try { lsPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:330', e); } }).catch(() => {});
          }, 2500);
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:333', e); }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:335', e); }
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      aiLiveOn: () => ltAiOn(),
      aiLiveTitleNote: (u, t) => { deckLiveTitleChanged(u, t); return (ltAll()[ltKey(u)] || {}).titles || {}; },
      aiLiveParse: (text, ids, now) => ltAiParse(text, ids, now || Date.now()),
      aiLiveHistory: (u, now) => ltAiHistory(u, now || Date.now()),
      aiLiveSeed: (u, pred) => { const m = ltAiAll(); m[ltKey(u)] = Object.assign({ level: 'likely', pattern: '', why: '' }, pred, { sig: ltAiSig(u), model: ltAiModelId(), ts: Date.now() }); ltAiSave(); return true; },
      aiLiveGet: (u) => ltAiGet(u, Date.now()),
      aiLiveRefresh: (urls, force) => ltAiRefresh(urls, force)
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('192-ai-live-times:346', e); }
