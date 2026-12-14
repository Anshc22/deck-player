  // ═══ Overnight library jobs: auto-tags + auto-chapters over everything ═══
  // Per-video auto-tags/auto-chapters already exist; this runs them over the
  // whole library while you sleep (default 02:00–04:00, off by default):
  // a tag sweep (counts per automatic tag, so the tag bar stays instant) and
  // AI chapters for YouTube videos that have a transcript but no chapters
  // yet. Throttled, resumable, and skipped when the AI key/model is missing
  // (tags still sweep). "Run overnight jobs now" forces a run.
  const ON = { running: false, timer: null };
  function onGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function onPut(k, v) { try { localStorage.setItem(k, v); } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:10', e); } }
  function onEnabled() { return onGet('deck_overnight_on', '0') === '1'; }
  function onAt() { const v = onGet('deck_overnight_at', '02:00'); return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '02:00'; }
  function onTodayKey(d) { const t = d || new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }
  function onPool() {
    try {
      if (typeof libPool === 'function') return libPool();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:17', e); }
    try { return (favorites || []).map(f => ({ url: f.url, label: f.label || f.url })); } catch (e) { return []; }
  }
  function onVidOf(url) {
    try {
      const p = parseUrl(url);
      if (p && p.kind === 'youtube' && p.id) return p.id;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:24', e); }
    return null;
  }
  function onTagsOf(item) {
    try {
      if (typeof autoTags === 'function') return autoTags(item);
      if (window.__deck25 && typeof window.__deck25.autoTags === 'function') return window.__deck25.autoTags(item.url, item.label);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:31', e); }
    return [];
  }
  function onChaptersCached(vid) {
    try {
      const m = JSON.parse(onGet('deck_ai_chapters_v1', '{}') || '{}') || {};
      const saved = m[vid];
      if (!saved || saved.v !== 5 || saved.partial || !(saved.dur > 0)) return false;
      const list = typeof deckChapterEnforceMin === 'function' ? deckChapterEnforceMin(saved.list, saved.dur) : saved.list;
      return typeof aiChapterCoverage === 'function' && aiChapterCoverage(list, saved.dur, saved.coverageEnd);
    } catch (e) { return false; }
  }
  function onAiReady() {
    try {
      return (typeof aiKey === 'function' && !!aiKey()) &&
        (typeof aiModelConfigured === 'function' ? aiModelConfigured() : true);
    } catch (e) { return false; }
  }
  const onSleep = (ms) => new Promise(r => setTimeout(r, ms));
  async function onRunNow(mockPool) {
    if (ON.running) { errorLine.textContent = 'Overnight jobs are already running.'; return ON.last || { ok: false }; }
    ON.running = true;
    const rep = { ts: Date.now(), day: onTodayKey(), tagged: 0, tags: {}, chaptersDone: [], chaptersFailed: [], skippedNoAi: 0 };
    try {
      const pool = Array.isArray(mockPool) ? mockPool : onPool();
      const seen = new Set();
      const vids = [];
      pool.forEach(it => {
        if (!it || !it.url || seen.has(it.url)) return;
        seen.add(it.url);
        try { (onTagsOf(it) || []).forEach(t => { rep.tags[t] = (rep.tags[t] || 0) + 1; }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:58', e); }
        rep.tagged++;
        const vid = onVidOf(it.url);
        if (vid && !onChaptersCached(vid)) vids.push({ vid, label: it.label || it.url });
      });
      try { onPut('deck_overnight_tags_v1', JSON.stringify({ ts: Date.now(), n: rep.tagged, tags: rep.tags })); } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:63', e); }
      const aiOk = onAiReady();
      for (const v of vids.slice(0, 25)) {
        if (!aiOk) { rep.skippedNoAi++; continue; }
        try {
          if (typeof aiChaptersGen !== 'function') { rep.skippedNoAi++; continue; }
          await aiChaptersGen(v.vid);
          rep.chaptersDone.push(v.vid);
        } catch (e) { rep.chaptersFailed.push(v.vid); }
        await onSleep(1500);
      }
      rep.ok = true;
    } catch (e) { rep.ok = false; rep.error = String((e && e.message) || e).slice(0, 120); }
    ON.running = false;
    ON.last = rep;
    try { onPut('deck_overnight_last_v1', JSON.stringify(rep)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:78', e); }
    errorLine.textContent = 'Overnight jobs: tagged ' + rep.tagged + ' items, AI chapters +' + rep.chaptersDone.length +
      (rep.skippedNoAi ? ' (' + rep.skippedNoAi + ' skipped — no AI key/model)' : '') + '.';
    return rep;
  }
  function onDue() {
    try {
      if (!onEnabled() || ON.running) return false;
      const last = JSON.parse(onGet('deck_overnight_last_v1', '{}') || '{}');
      if (last && last.day === onTodayKey()) return false;
      const [h, m] = onAt().split(':').map(Number);
      const now = new Date();
      const start = new Date(now); start.setHours(h, m, 0, 0);
      const end = new Date(start.getTime() + 120 * 60000);
      return now >= start && now <= end;
    } catch (e) { return false; }
  }
  ON.timer = setInterval(() => { try { if (onDue()) onRunNow(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:95', e); } }, 60000);
  function onToggle(v) {
    const on = v === undefined ? !onEnabled() : !!v;
    onPut('deck_overnight_on', on ? '1' : '0');
    errorLine.textContent = 'Overnight library jobs ' + (on ? 'on — around ' + onAt() + ' daily (tags + AI chapters).' : 'off.');
    return on;
  }
  (function() {
    try {
      deckPaletteExtra.push(
        { label: 'Run overnight jobs now (tags + AI chapters)…', run: () => onRunNow(), hay: 'overnight batch tags chapters library run now' },
        { label: 'Overnight library jobs: on / off', run: () => onToggle(), hay: 'overnight schedule automatic tags chapters' }
      );
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:108', e); }
  })();
  (function() {
    try {
      const syncOn = () => {
        try {
          const on = document.getElementById('setOvernightOn'); if (on) on.checked = onEnabled();
          const at = document.getElementById('setOvernightAt'); if (at) at.value = onAt();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:116', e); }
      };
      const saveOn = () => {
        try {
          const on = document.getElementById('setOvernightOn'); if (on) onPut('deck_overnight_on', on.checked ? '1' : '0');
          const at = document.getElementById('setOvernightAt'); if (at && /^([01]\d|2[0-3]):[0-5]\d$/.test(at.value)) onPut('deck_overnight_at', at.value);
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:122', e); }
      };
      const b = document.getElementById('settingsBtn'); if (b) b.addEventListener('click', () => setTimeout(syncOn, 80));
      const s = document.getElementById('settingsSave'); if (s) deckSettingsOnCommit(s, saveOn);
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:126', e); }
  })();
  try {
    Object.assign(window.__deck25, {
      overnightRun: (mockPool) => onRunNow(mockPool),
      overnightToggle: (v) => onToggle(v),
      overnightCfg: (patch) => {
        if (patch && patch.at !== undefined) onPut('deck_overnight_at', patch.at);
        if (patch && patch.on !== undefined) onPut('deck_overnight_on', patch.on ? '1' : '0');
        return { on: onEnabled(), at: onAt() };
      },
      overnightLast: () => { try { return JSON.parse(onGet('deck_overnight_last_v1', '{}') || '{}'); } catch (e) { return {}; } },
      overnightTags: () => { try { return JSON.parse(onGet('deck_overnight_tags_v1', '{}') || '{}'); } catch (e) { return {}; } }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('124-overnight:140', e); }
