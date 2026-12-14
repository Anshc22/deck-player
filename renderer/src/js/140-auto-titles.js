  // ═══ Auto chapter titles ═══
  // Silence splits and raw markers arrive with placeholder names ("Marker 3",
  // "Silence 2"). This names them: AI first when a key is configured, else
  // the transcript line spoken at that timestamp, else "Part N · mm:ss".
  // Runs on demand, or automatically right after chapters are painted when
  // the "auto" switch is on.
  function deckTitleGeneric(t) {
    return /^(marker|chapter|silence|part)\s*\d*$/i.test(String(t || '').trim()) || !String(t || '').trim();
  }
  async function deckTitleViaAI(items) {
    try {
      if (typeof aiKey !== 'function' || !aiKey()) return null;
      if (typeof aiModelConfigured === 'function' && !aiModelConfigured()) return null;
      if (typeof aiChat !== 'function') return null;
      const lines = items.map((c, k) => (k + 1) + '. ' + fmtTime(c.t || 0) + ' — ' + String(c.ctx || '').slice(0, 120)).join('\n');
      const out = await aiChat([
        { role: 'system', content: 'Name each video chapter with 2-5 words. Reply with one title per line, same order, nothing else.' },
        { role: 'user', content: 'Chapters with nearby transcript context:\n' + lines }
      ], 400);
      const titles = String(out || '').split('\n').map(s => s.replace(/^\d+[.)\-:]\s*/, '').trim().slice(0, 60)).filter(Boolean);
      return titles.length === items.length ? titles : null;
    } catch (e) { return null; }
  }
  async function deckTitleViaTranscript(items, vid) {
    try {
      if (!vid || typeof transcriptGet !== 'function') return null;
      const r = await transcriptGet(vid);
      const segs = r && r.ok && r.segments;
      if (!segs || !segs.length) return null;
      return items.map((c) => {
        let best = null, bd = Infinity;
        segs.forEach((s) => {
          const t = (typeof s.t === 'number') ? s.t : -1;
          if (t < 0) return;
          const d = Math.abs(t - (c.t || 0));
          if (d < bd) { bd = d; best = s; }
        });
        const tx = best ? String(best.text || '').trim() : '';
        if (!tx) return null;
        return tx.split(/(?<=[.!?])\s+/)[0].split(/\s+/).slice(0, 6).join(' ').slice(0, 60) || null;
      });
    } catch (e) { return null; }
  }
  async function deckAutoTitles(i) {
    try {
      const fr = document.querySelector('.screen-frame[data-slot="' + i + '"]');
      if (!fr) { errorLine.textContent = 'No slot ' + (i + 1) + '.'; return false; }
      const btns = Array.from(fr.querySelectorAll('.deck-chapters button[data-t]'));
      if (!btns.length) { errorLine.textContent = 'No chapters on slot ' + (i + 1) + ' to name.'; return false; }
      const items = btns.map(b => ({ t: parseFloat(b.dataset.t) || 0, title: b.dataset.chapterTitle ?? b.textContent ?? '', el: b }));
      if (!items.some(c => deckTitleGeneric(c.title))) { errorLine.textContent = 'Chapters on slot ' + (i + 1) + ' already have names.'; return true; }
      errorLine.textContent = 'Naming chapters…';
      const s = slots[i];
      const vid = s && s.parsed && s.parsed.id;
      let ctx = [];
      try {
        if (vid && typeof transcriptGet === 'function') {
          const r = await transcriptGet(vid);
          if (r && r.ok && r.segments) ctx = r.segments;
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('140-auto-titles:61', e); }
      const withCtx = items.map((c) => {
        let best = '', bd = Infinity;
        ctx.forEach((sg) => {
          const t = (typeof sg.t === 'number') ? sg.t : -1;
          if (t < 0) return;
          const d = Math.abs(t - c.t);
          if (d < bd) { bd = d; best = String(sg.text || ''); }
        });
        return Object.assign({}, c, { ctx: best.slice(0, 160) });
      });
      let titles = await deckTitleViaAI(withCtx);
      if (!titles) titles = await deckTitleViaTranscript(items, vid);
      if (!titles) titles = items.map((c, k) => 'Part ' + (k + 1) + ' · ' + fmtTime(c.t || 0));
      let named = 0;
      items.forEach((c, k) => {
        if (!deckTitleGeneric(c.title)) return;
        const nt = String(titles[k] || '').trim();
        if (!nt) return;
        try {
          deckChapterLabel(c.el, nt, c.el.dataset.ai === '1');
          named++;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('140-auto-titles:84', e); }
      });
      // Persist renamed lists back to their sidecar meta when present.
      try {
        const v = (typeof chEdVideo === 'function') ? chEdVideo(i) : (screens[i] && (screens[i].querySelector('.nv-main') || screens[i].querySelector('video')));
        if (v && v._chapters && v._chapters.length === items.length) {
          v._chapters = items.map(c => ({ t: c.t, title: c.el.dataset.chapterTitle ?? c.el.textContent ?? '' }));
          const s2 = slots[i];
          if (s2 && s2.url && typeof dmSetMeta === 'function') dmSetMeta(s2.url, { chapters: v._chapters.map(x => ({ t: x.t, title: x.title })) });
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('140-auto-titles:94', e); }
      errorLine.textContent = named ? ('Named ' + named + ' chapter' + (named === 1 ? '' : 's') + ' on slot ' + (i + 1) + '.') : 'Nothing generic left to name.';
      return true;
    } catch (e) { return false; }
  }
  function deckAutoTitlesOn() {
    try { return localStorage.getItem('deck_auto_titles') === '1'; } catch (e) { return false; }
  }
  try {
    if (typeof deckChapterStripPaint === 'function') {
      const __paintT = deckChapterStripPaint;
      deckChapterStripPaint = function(i, ch, isAI, vid) {
        const r = __paintT.apply(this, arguments);
        try {
          if (r && deckAutoTitlesOn() && Array.isArray(ch) && ch.some(c => deckTitleGeneric(c.title))) {
            setTimeout(() => { try { deckAutoTitles(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('140-auto-titles:109', e); } }, 800);
          }
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('140-auto-titles:111', e); }
        return r;
      };
    }
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('140-auto-titles:115', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Name generic chapters on the active slot…', run: () => deckAutoTitles(activeSlot), hay: 'chapter titles name rename markers silence ai transcript' },
      { label: 'Auto-name new chapters: on / off', run: () => { try { const on = !deckAutoTitlesOn(); localStorage.setItem('deck_auto_titles', on ? '1' : '0'); errorLine.textContent = 'Auto chapter titles ' + (on ? 'on.' : 'off.'); } catch (e) { if (typeof deckWarn === 'function') deckWarn('140-auto-titles:119', e); } }, hay: 'auto chapter titles rename' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('140-auto-titles:121', e); }
  try {
    Object.assign(window.__deck25, {
      autoTitles: (i) => deckAutoTitles(typeof i === 'number' ? i : activeSlot),
      autoTitlesOn: () => deckAutoTitlesOn()
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('140-auto-titles:127', e); }
