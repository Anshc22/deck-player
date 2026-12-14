  // ═══ Finish-ups: crash-proof restore extras + transcripts in Ctrl+K ═══
  // Layout URLs already restore; this adds what they missed: chat tabs +
  // visibility, VOD resume positions (skipped while live), periodic resume
  // snapshots so a crash loses at most ~30 s of progress.
  setInterval(() => {
    try {
      const n = (typeof layoutCount !== 'undefined' ? layoutCount : 0);
      for (let i = 0; i < n; i++) {
        const s = slots[i];
        if (!s || !s.url) continue;
        const k = (s.parsed && s.parsed.kind) || '';
        if (/^(youtube|twitch-vod|kick-vod|local|direct)/.test(k) && typeof saveResumeForSlot === 'function') {
          try { saveResumeForSlot(i, false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:13', e); }
        }
      }
      try { persistLayoutCrash(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:16', e); }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:17', e); }
  }, 30000);
  try { window.addEventListener('beforeunload', () => { try { persistLayoutCrash(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:19', e); } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:19', e); }
  function deckRestoreExtras() {
    try {
      if (!deckSessionState.main || deckSessionState.phase === 'waiting' || deckSessionState.phase === 'safe' || deckSessionState.phase === 'idle') return;
      const n = (typeof layoutCount !== 'undefined' ? layoutCount : 0);
      for (let i = 0; i < n; i++) {
        try {
          const s = slots[i];
          if (!s || !s.url || s._resRestored) continue;
          const k = (s.parsed && s.parsed.kind) || '';
          if (!/^(youtube|twitch-vod|kick-vod|local|direct)/.test(k)) continue;
          try { if (typeof liveStatus !== 'undefined' && liveStatus[s.url] === 'on') { s._resRestored = true; continue; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:30', e); }
          let t = null;
          try { const r = (typeof getResume === 'function') ? getResume(s.url) : null; t = r && (r.t != null ? r.t : r.pos); } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:32', e); }
          if (!(t > 5)) { s._resRestored = true; continue; }
          let pos = null;
          try { if (typeof heatPosDur === 'function') { const pd = heatPosDur(i); pos = pd && pd.pos; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:35', e); }
          if (pos != null && pos > 5) { s._resRestored = true; continue; }
          let done = false;
          try { if (typeof ptSeek === 'function' && typeof pbPos === 'function' && pbPos(i)) done = ptSeek(i, t, { history: false }); else if (typeof deckSeekSlot === 'function') { deckSeekSlot(i, t); done = true; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:38', e); }
          if (!done) { try { if (typeof pbSeek === 'function') { pbSeek(i, t); done = true; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:39', e); } }
          if (done) s._resRestored = true;
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:41', e); }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:43', e); }
  }
  try { [10, 22, 45].forEach(s => setTimeout(() => { try { deckRestoreExtras(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:45', e); } }, s * 1000)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:45', e); }
  // ——— Saved transcripts inside Ctrl+K (by video title) ———
  try {
    const __bpiTr = buildPaletteItems;
    buildPaletteItems = function(q) {
      if (deckPaletteCollecting) return __bpiTr.apply(this, arguments);
      try {
        if (Array.isArray(paletteItems)) {
          for (let i = paletteItems.length - 1; i >= 0; i--) if (paletteItems[i] && paletteItems[i].__trx) paletteItems.splice(i, 1);
          const query = String(q || '').trim().toLowerCase();
          if (query.length >= 2) {
            let pool = {};
            try { pool = JSON.parse(localStorage.getItem('deck_transcript_v1') || '{}') || {}; } catch (e) { pool = {}; }
            Object.keys(pool).slice(0, 500).forEach((vid) => {
              try {
                if (paletteItems.length > 80) return;
                let title = vid;
                try {
                  const v = (typeof deckVinfoGet === 'function') ? deckVinfoGet('https://www.youtube.com/watch?v=' + vid) : {};
                  if (v && v.title) title = v.title;
                } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:64', e); }
                if ((title + ' ' + vid).toLowerCase().indexOf(query) < 0) return;
                if (paletteItems.some(it => it.label === 'Transcript: ' + title)) return;
                paletteItems.push({
                  label: 'Transcript: ' + String(title).slice(0, 70),
                  run: ((u) => () => {
                    try { input.value = u; loadUrl(u, activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:70', e); }
                    setTimeout(() => { try { transcriptOpen(activeSlot); } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:71', e); } }, 2500);
                  })('https://www.youtube.com/watch?v=' + vid),
                  icon: 'text', hay: 'transcript captions ' + title, __trx: true
                });
              } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:75', e); }
            });
          }
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:79', e); }
      return __bpiTr.apply(this, arguments);
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:82', e); }
  try {
    deckPaletteExtra.push(
      { label: 'Restore extras now (chat tabs, VOD positions)…', run: () => { deckRestoreExtras(); errorLine.textContent = 'Restore pass done.'; }, icon: 'refresh', hay: 'restore layout crash resume vod positions chat tabs' }
    );
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:87', e); }
  try {
    Object.assign(window.__deck25, { restoreExtras: () => deckRestoreExtras() });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('152-finish-ups:90', e); }
