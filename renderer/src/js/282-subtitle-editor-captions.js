  // ═══ #350 Subtitle correction editor, #354 Caption collision avoidance, #355 Descriptive sound captions ═══

  // ——— #350 Subtitle correction editor ———
  const SUB_ED_KEY = 'deck_sub_corrections_v1';
  const SUB_ED_MAX_ENTRIES = 20;
  function subEdStoreRead() {
    try { const o = JSON.parse(localStorage.getItem(SUB_ED_KEY) || '{}'); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; } catch (_) { return {}; }
  }
  function subEdStoreSave(o) {
    try {
      const entries = Object.entries(o || {}).sort((a, b) => ((b[1] && b[1].updatedAt) || 0) - ((a[1] && a[1].updatedAt) || 0)).slice(0, SUB_ED_MAX_ENTRIES);
      const bounded = {};
      entries.forEach(([k, v]) => { bounded[k] = v; });
      let json = JSON.stringify(bounded);
      while (json.length > 1500000 && entries.length > 1) {
        entries.pop();
        const next = {};
        entries.forEach(([k, v]) => { next[k] = v; });
        json = JSON.stringify(next);
      }
      localStorage.setItem(SUB_ED_KEY, json);
    } catch (_e) { deckDebugCatch('282-subtitle-editor-captions', _e); }
  }
  function subEdParseTime(s) {
    const raw = String(s || '').trim().replace(',', '.');
    if (/^\d+(?:\.\d+)?$/.test(raw)) return parseFloat(raw);
    const p = raw.split(':').map(Number);
    if (p.some(n => !Number.isFinite(n) || n < 0)) return NaN;
    if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
    if (p.length === 2) return p[0] * 60 + p[1];
    return NaN;
  }
  function subEdFmtVttTime(sec) {
    const totalMs = Math.max(0, Math.round((Number(sec) || 0) * 1000));
    const h = Math.floor(totalMs / 3600000);
    const m = Math.floor((totalMs % 3600000) / 60000);
    const whole = Math.floor((totalMs % 60000) / 1000);
    const ms = totalMs % 1000;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(whole).padStart(2, '0') + '.' + String(ms).padStart(3, '0');
  }
  function subEdParseCues(text) {
    const vtt = typeof srtToVtt === 'function' ? srtToVtt(text) : String(text || '');
    const lines = vtt.replace(/\r\n?/g, '\n').split('\n');
    const cues = [];
    const tsRe = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3})/;
    let cur = null;
    for (const line of lines) {
      const m = line.match(tsRe);
      if (m) {
        if (cur && cur.body.length) cues.push({ start: cur.start, end: cur.end, text: cur.body.join('\n').trim() });
        cur = { start: subEdParseTime(m[1]), end: subEdParseTime(m[2]), body: [] };
        continue;
      }
      if (!cur) continue;
      if (!line.trim()) {
        if (cur.body.length) { cues.push({ start: cur.start, end: cur.end, text: cur.body.join('\n').trim() }); cur = null; }
        continue;
      }
      cur.body.push(line);
    }
    if (cur && cur.body.length) cues.push({ start: cur.start, end: cur.end, text: cur.body.join('\n').trim() });
    return cues.filter(c => Number.isFinite(c.start) && Number.isFinite(c.end));
  }
  function subEdFormatVtt(cues) {
    const out = ['WEBVTT', ''];
    (cues || []).forEach((c) => {
      if (!c || !Number.isFinite(c.start) || !Number.isFinite(c.end)) return;
      const body = String(c.text || '').replace(/-->/g, '\u2192').trim();
      if (!body) return;
      out.push(subEdFmtVttTime(c.start) + ' --> ' + subEdFmtVttTime(c.end), body, '');
    });
    return out.join('\n');
  }
  function subEdFormatSrt(cues) {
    const out = [];
    let n = 1;
    (cues || []).forEach((c) => {
      const body = String(c.text || '').trim();
      if (!body || !Number.isFinite(c.start) || !Number.isFinite(c.end)) return;
      out.push(String(n++), subEdFmtVttTime(c.start).replace('.', ',') + ' --> ' + subEdFmtVttTime(c.end).replace('.', ','), body, '');
    });
    return out.join('\n');
  }
  function subEdValidate(cues) {
    const errors = [], warnings = [], overlapIndices = new Set(), invalidIndices = new Set();
    const list = Array.isArray(cues) ? cues : [];
    const validRanges = [];
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!Number.isFinite(c.start) || !Number.isFinite(c.end)) {
        errors.push({ index: i, type: 'nan', message: 'Cue #' + (i + 1) + ' has an invalid timestamp.' });
        invalidIndices.add(i);
        continue;
      }
      if (c.start < 0) {
        errors.push({ index: i, type: 'negative', message: 'Cue #' + (i + 1) + ' starts before 0.00s.' });
        invalidIndices.add(i);
      }
      if (c.end <= c.start) {
        errors.push({ index: i, type: 'invalid-range', message: 'Cue #' + (i + 1) + ' ends before or at its start (' + c.start.toFixed(2) + 's).' });
        invalidIndices.add(i);
      } else {
        const dur = c.end - c.start;
        if (dur < 0.25) warnings.push({ index: i, type: 'short', message: 'Cue #' + (i + 1) + ' is very short (' + dur.toFixed(2) + 's).' });
        const cps = String(c.text || '').replace(/\s+/g, ' ').trim().length / dur;
        if (cps > 28) warnings.push({ index: i, type: 'cps', message: 'Cue #' + (i + 1) + ' is dense (' + Math.round(cps) + ' chars/s).' });
        validRanges.push({ index: i, start: c.start, end: c.end });
      }
    }
    validRanges.sort((a, b) => (a.start - b.start) || (a.index - b.index));
    for (let k = 0; k + 1 < validRanges.length; k++) {
      const a = validRanges[k], b = validRanges[k + 1];
      if (a.end > b.start + 0.001) {
        const ov = a.end - b.start;
        errors.push({ index: a.index, type: 'overlap', withIndex: b.index, overlapSec: Math.round(ov * 1000) / 1000, message: 'Cue #' + (a.index + 1) + ' overlaps Cue #' + (b.index + 1) + ' by ' + ov.toFixed(2) + 's.' });
        overlapIndices.add(a.index);
        overlapIndices.add(b.index);
      }
    }
    return { valid: errors.length === 0, errors, warnings, overlapIndices: Array.from(overlapIndices), invalidIndices: Array.from(invalidIndices) };
  }
  function subEdAutoFixOverlaps(cues) {
    const out = (cues || []).map(c => ({ start: Math.max(0, Number(c.start) || 0), end: Math.max(0, Number(c.end) || 0), text: String(c.text || '') }));
    out.sort((a, b) => a.start - b.start);
    for (let i = 0; i < out.length; i++) {
      if (out[i].end <= out[i].start) out[i].end = Math.round((out[i].start + 1.5) * 1000) / 1000;
      if (i + 1 < out.length && out[i].end > out[i + 1].start) {
        const clamped = Math.round((out[i + 1].start - 0.05) * 1000) / 1000;
        if (clamped > out[i].start + 0.05) {
          out[i].end = clamped;
        } else {
          // Only shift next start when both cues begin at virtually the same timestamp.
          out[i].end = Math.round((out[i].start + 0.2) * 1000) / 1000;
          out[i + 1].start = Math.round((out[i].end + 0.05) * 1000) / 1000;
          if (out[i + 1].end <= out[i + 1].start) out[i + 1].end = Math.round((out[i + 1].start + 1.2) * 1000) / 1000;
        }
      }
    }
    return out;
  }
  function subEdActiveTrack(slotIdx) {
    const i = Number.isInteger(slotIdx) ? slotIdx : activeSlot;
    const v = typeof subSlotVideo === 'function' ? subSlotVideo(i) : null;
    if (!v) return null;
    const els = Array.from(v.querySelectorAll('track')).filter(x => x._deckSub);
    const showing = els.find(x => x.track && x.track.mode === 'showing') || els[0] || null;
    return showing ? { slot: i, video: v, el: showing, url: (slots[i] && slots[i].url) || '' } : null;
  }
  function subEdApplyToTrack(slotIdx, cues, opts) {
    opts = opts || {};
    const target = subEdActiveTrack(slotIdx);
    const i = Number.isInteger(slotIdx) ? slotIdx : activeSlot;
    const url = (target && target.url) || (slots[i] && slots[i].url) || opts.url || 'local:untitled';
    const key = (target && target.el && target.el._deckKey) || opts.trackKey || 'default';
    const label = (target && target.el && target.el._deckLabel) || opts.label || 'Edited subtitles';
    const lang = (target && target.el && target.el._deckLang) || opts.lang || 'en';
    const store = subEdStoreRead();
    const storeKey = url + '|' + key;
    const originalText = (target && target.el && (target.el._deckOriginalText || target.el._deckText)) || (store[storeKey] && store[storeKey].originalText) || opts.originalText || subEdFormatVtt(cues);
    const vtt = subEdFormatVtt(cues);
    store[storeKey] = { originalText, editedCues: cues, label, lang, updatedAt: Date.now() };
    subEdStoreSave(store);
    if (target && target.el) {
      target.el._deckOriginalText = originalText;
      if (typeof subAttachText === 'function') {
        subAttachText(i, vtt, label, lang, true, { key, kind: target.el._deckKind || 'file', file: target.el._deckFile || '', show: true, quiet: true });
        const fresh = subEdActiveTrack(i);
        if (fresh && fresh.el) fresh.el._deckOriginalText = originalText;
      }
    }
    return { ok: true, storeKey, originalPreserved: true, cueCount: cues.length, vtt };
  }
  function subEdRestoreOriginal(slotIdx) {
    const target = subEdActiveTrack(slotIdx);
    const i = Number.isInteger(slotIdx) ? slotIdx : activeSlot;
    const url = (target && target.url) || (slots[i] && slots[i].url) || '';
    const key = (target && target.el && target.el._deckKey) || 'default';
    const store = subEdStoreRead();
    const storeKey = url + '|' + key;
    const orig = (target && target.el && target.el._deckOriginalText) || (store[storeKey] && store[storeKey].originalText) || '';
    if (!orig) return { ok: false, error: 'No preserved original found.' };
    delete store[storeKey];
    subEdStoreSave(store);
    if (target && target.el && typeof subAttachText === 'function') {
      subAttachText(i, orig, target.el._deckLabel || 'subtitles', target.el._deckLang || 'en', /^\s*WEBVTT/i.test(orig), { key, kind: target.el._deckKind || 'file', file: target.el._deckFile || '', show: true, quiet: true });
      const fresh = subEdActiveTrack(i);
      if (fresh && fresh.el) fresh.el._deckOriginalText = orig;
    }
    return { ok: true, text: orig };
  }
  function subEditorOpen(slotIdx, seedOpts) {
    const i = Number.isInteger(slotIdx) ? slotIdx : activeSlot;
    const target = subEdActiveTrack(i);
    const url = (target && target.url) || (slots[i] && slots[i].url) || (seedOpts && seedOpts.url) || 'local:editor';
    const trackKey = (target && target.el && target.el._deckKey) || (seedOpts && seedOpts.trackKey) || 'default';
    const store = subEdStoreRead();
    const saved = store[url + '|' + trackKey];
    const originalText = (target && target.el && (target.el._deckOriginalText || target.el._deckText)) || (saved && saved.originalText) || (seedOpts && seedOpts.text) || '';
    if (target && target.el && !target.el._deckOriginalText) target.el._deckOriginalText = originalText;
    const origCues = subEdParseCues(originalText);
    let working = (saved && Array.isArray(saved.editedCues) && saved.editedCues.length)
      ? saved.editedCues.map(c => Object.assign({}, c))
      : origCues.map(c => Object.assign({}, c));
    let selectedIdx = 0;
    const pageSize = 200;
    let page = 0;
    const bd = msModal('subEditorModal',
      '<h2>Subtitle Correction Editor — Slot ' + (i + 1) + '</h2>' +
      '<p class="hint">Edit cue text and start/end boundaries on the timeline, validate overlaps, and apply live while preserving the untouched original.</p>' +
      '<div id="subEdIssues" class="sub-ed-issues" role="status"></div>' +
      '<div id="subEdTimeline" class="sub-ed-timeline" aria-label="Subtitle cue timeline"></div>' +
      '<div class="row" style="gap:6px;margin-bottom:8px;flex-wrap:wrap">' +
        '<button type="button" id="subEdAddCue">+ Add cue</button>' +
        '<button type="button" id="subEdFixOverlap">Auto-fix overlaps</button>' +
        '<button type="button" id="subEdExportSrt">Copy corrected SRT</button>' +
        '<button type="button" id="subEdRestore">Restore untouched original</button>' +
        '<span id="subEdPager" style="margin-left:auto;display:none;align-items:center;gap:6px;font-size:11.5px;color:var(--text-dim)">' +
          '<button type="button" id="subEdPrevPage">Prev</button>' +
          '<span id="subEdPageInfo"></span>' +
          '<button type="button" id="subEdNextPage">Next</button>' +
        '</span>' +
      '</div>' +
      '<div id="subEdTable" class="sub-ed-table"></div>' +
      '<div class="hint" id="subEdStatus" role="status"></div>' +
      '<div class="actions"><button type="button" id="subEdApply" class="primary">Apply corrections</button><button type="button" id="subEdClose">Done</button></div>', 'ms-modal sub-ed-modal');
    const issuesEl = bd.querySelector('#subEdIssues');
    const tlEl = bd.querySelector('#subEdTimeline');
    const tableEl = bd.querySelector('#subEdTable');
    const statusEl = bd.querySelector('#subEdStatus');
    const pagerEl = bd.querySelector('#subEdPager');
    const pageInfoEl = bd.querySelector('#subEdPageInfo');
    const prevPageBtn = bd.querySelector('#subEdPrevPage');
    const nextPageBtn = bd.querySelector('#subEdNextPage');
    const paintMetaAndTimeline = (skipTimeline) => {
      const val = subEdValidate(working);
      issuesEl.className = 'sub-ed-issues' + (val.errors.length ? ' has-errors' : '');
      if (val.errors.length) {
        issuesEl.textContent = val.errors.length + ' validation issue' + (val.errors.length === 1 ? '' : 's') + ': ' + val.errors.slice(0, 3).map(e => e.message).join(' · ');
      } else if (val.warnings.length) {
        issuesEl.textContent = 'No overlaps or invalid boundaries · ' + val.warnings.length + ' timing note' + (val.warnings.length === 1 ? '' : 's') + ' (' + val.warnings[0].message + '). Original preserved.';
      } else {
        issuesEl.textContent = working.length ? (working.length + ' cues valid · 0 overlaps · Untouched original preserved.') : 'No subtitle cues loaded. Add a cue or attach a subtitle track first.';
      }
      const ovSet = new Set(val.overlapIndices);
      const invSet = new Set(val.invalidIndices);
      if (!skipTimeline) {
        tlEl.innerHTML = '';
        let maxT = 10;
        for (let k = 0; k < working.length; k++) {
          const end = working[k] && working[k].end;
          if (Number.isFinite(end) && end > maxT) maxT = end;
        }
        working.forEach((c, idx) => {
          const blk = document.createElement('div');
          blk.className = 'sub-ed-block' + (ovSet.has(idx) ? ' is-overlap' : '') + (idx === selectedIdx ? ' is-selected' : '');
          const leftPct = Math.max(0, Math.min(99, (c.start / maxT) * 100));
          const widthPct = Math.max(1.2, Math.min(100 - leftPct, ((Math.max(c.end, c.start + 0.3) - c.start) / maxT) * 100));
          blk.style.left = leftPct + '%';
          blk.style.width = widthPct + '%';
          blk.title = '#' + (idx + 1) + ' (' + c.start.toFixed(2) + 's–' + c.end.toFixed(2) + 's): ' + c.text;
          blk.textContent = '#' + (idx + 1) + ' ' + c.text;
          blk.addEventListener('click', () => {
            selectedIdx = idx;
            const targetPage = Math.floor(idx / pageSize);
            if (targetPage !== page) { page = targetPage; paint(); }
            else { paintMetaAndTimeline(); }
            const row = tableEl.querySelector('[data-cue="' + idx + '"]');
            if (row) row.scrollIntoView({ block: 'nearest' });
          });
          tlEl.appendChild(blk);
        });
      }
      tableEl.querySelectorAll('.sub-ed-row').forEach((row) => {
        const idx = parseInt(row.dataset.cue, 10);
        const c = working[idx];
        if (!c) return;
        const orig = origCues[idx];
        const edited = !orig || Math.abs(orig.start - c.start) > 0.01 || Math.abs(orig.end - c.end) > 0.01 || orig.text !== c.text;
        row.classList.toggle('has-issue', ovSet.has(idx) || invSet.has(idx));
        row.classList.toggle('is-edited', edited);
      });
      return { val, ovSet, invSet };
    };
    const paint = () => {
      const totalPages = Math.max(1, Math.ceil(working.length / pageSize));
      page = Math.max(0, Math.min(page, totalPages - 1));
      const { ovSet, invSet } = paintMetaAndTimeline();
      const startIdx = page * pageSize;
      const endIdx = Math.min(working.length, startIdx + pageSize);
      if (pagerEl) {
        pagerEl.style.display = working.length > pageSize ? 'inline-flex' : 'none';
        if (pageInfoEl) pageInfoEl.textContent = 'Cues ' + (startIdx + 1) + '–' + endIdx + ' of ' + working.length;
        if (prevPageBtn) prevPageBtn.disabled = page <= 0;
        if (nextPageBtn) nextPageBtn.disabled = page >= totalPages - 1;
      }
      tableEl.innerHTML = '';
      for (let idx = startIdx; idx < endIdx; idx++) {
        const c = working[idx];
        const orig = origCues[idx];
        const edited = !orig || Math.abs(orig.start - c.start) > 0.01 || Math.abs(orig.end - c.end) > 0.01 || orig.text !== c.text;
        const row = document.createElement('div');
        row.className = 'sub-ed-row' + (ovSet.has(idx) || invSet.has(idx) ? ' has-issue' : '') + (edited ? ' is-edited' : '');
        row.dataset.cue = String(idx);
        row.innerHTML = '<b>#' + (idx + 1) + '</b>' +
          '<input type="number" step="0.1" min="0" data-f="start" aria-label="Start seconds" value="' + Number(c.start || 0).toFixed(2) + '">' +
          '<input type="number" step="0.1" min="0" data-f="end" aria-label="End seconds" value="' + Number(c.end || 0).toFixed(2) + '">' +
          '<input type="text" data-f="text" aria-label="Cue text" value="' + escHtml(c.text || '') + '">' +
          '<div class="wu-inline"><button type="button" data-a="seek" title="Seek to cue">▶</button><button type="button" data-a="del" title="Remove cue">×</button></div>';
        row.querySelector('[data-f="start"]').addEventListener('change', (e) => { working[idx].start = parseFloat(e.target.value); selectedIdx = idx; paintMetaAndTimeline(); });
        row.querySelector('[data-f="end"]').addEventListener('change', (e) => { working[idx].end = parseFloat(e.target.value); selectedIdx = idx; paintMetaAndTimeline(); });
        row.querySelector('[data-f="text"]').addEventListener('change', (e) => { working[idx].text = e.target.value; selectedIdx = idx; paintMetaAndTimeline(true); });
        row.querySelector('[data-a="seek"]').addEventListener('click', () => { if (typeof pbSeek === 'function') pbSeek(i, Math.max(0, working[idx].start)); });
        row.querySelector('[data-a="del"]').addEventListener('click', () => { working.splice(idx, 1); paint(); });
        tableEl.appendChild(row);
      }
    };
    if (prevPageBtn) prevPageBtn.addEventListener('click', () => { if (page > 0) { page--; paint(); } });
    if (nextPageBtn) nextPageBtn.addEventListener('click', () => { page++; paint(); });
    bd.querySelector('#subEdAddCue').addEventListener('click', () => {
      const last = working[working.length - 1];
      const start = last ? Math.round((last.end + 0.5) * 100) / 100 : 0;
      working.push({ start, end: start + 2.5, text: 'New caption line' });
      selectedIdx = working.length - 1;
      page = Math.floor(selectedIdx / pageSize);
      paint();
    });
    bd.querySelector('#subEdFixOverlap').addEventListener('click', () => {
      working = subEdAutoFixOverlaps(working);
      statusEl.textContent = 'Overlapping and invalid cue boundaries resolved.';
      paint();
    });
    bd.querySelector('#subEdExportSrt').addEventListener('click', () => {
      const srt = subEdFormatSrt(working);
      navigator.clipboard?.writeText(srt).then(() => { statusEl.textContent = 'Copied corrected SRT (' + working.length + ' cues).'; }).catch(() => { statusEl.textContent = 'Copy failed.'; });
    });
    bd.querySelector('#subEdRestore').addEventListener('click', () => {
      const r = subEdRestoreOriginal(i);
      if (r.ok) {
        working = subEdParseCues(r.text);
        statusEl.textContent = 'Restored untouched original subtitle track (' + working.length + ' cues).';
        paint();
      } else {
        working = origCues.map(c => Object.assign({}, c));
        statusEl.textContent = 'Reverted editor to original cues.';
        paint();
      }
    });
    bd.querySelector('#subEdApply').addEventListener('click', () => {
      const val = subEdValidate(working);
      if (!val.valid) {
        statusEl.textContent = 'Fix ' + val.errors.length + ' validation error(s) (or click Auto-fix overlaps) before applying.';
        return;
      }
      const res = subEdApplyToTrack(i, working, { url, trackKey, originalText });
      statusEl.textContent = 'Applied ' + res.cueCount + ' corrected cues. Original track remains preserved.';
    });
    bd.querySelector('#subEdClose').addEventListener('click', () => bd.remove());
    paint();
    return bd;
  }

  // ——— #354 Caption collision avoidance ———
  const CAP_AVOID_KEY = 'deck_caption_collision_avoid';
  const CAP_AVOID_STATE = {};
  function capAvoidOn() { return localStorage.getItem(CAP_AVOID_KEY) !== '0'; }
  function capAvoidSet(on) {
    localStorage.setItem(CAP_AVOID_KEY, on ? '1' : '0');
    deckCaptionCollisionMeasureAll();
    return !!on;
  }
  function deckCaptionCollisionMeasure(slotIdx) {
    const i = Number.isInteger(slotIdx) ? slotIdx : activeSlot;
    const fr = frames[i];
    if (!fr) return { slot: i, enabled: capAvoidOn(), clearancePx: 0, lines: 0, obstacles: [] };
    if (!capAvoidOn()) {
      fr.style.removeProperty('--caption-avoid-px');
      fr.style.removeProperty('--caption-avoid-lines');
      fr.removeAttribute('data-caption-avoid');
      CAP_AVOID_STATE[i] = { slot: i, enabled: false, clearancePx: 0, lines: 0, obstacles: [] };
      const v = typeof subSlotVideo === 'function' ? subSlotVideo(i) : null;
      if (v && v.textTracks) {
        const baseUp = (typeof plCfg === 'function' ? plCfg().subUp : 0) || 0;
        for (let k = 0; k < v.textTracks.length; k++) {
          const cues = v.textTracks[k].cues;
          if (!cues) continue;
          for (let j = 0; j < cues.length; j++) { cues[j].snapToLines = true; cues[j].line = baseUp > 0 ? (-1 - baseUp) : 'auto'; }
        }
      }
      return CAP_AVOID_STATE[i];
    }
    const vCheck = typeof subSlotVideo === 'function' ? subSlotVideo(i) : null;
    let hasShowingTrack = false;
    if (vCheck && vCheck.textTracks) {
      for (let k = 0; k < vCheck.textTracks.length; k++) {
        if (vCheck.textTracks[k].mode === 'showing') { hasShowingTrack = true; break; }
      }
    }
    const hasActiveCaptions = hasShowingTrack || !!fr.querySelector('.deck-sound-captions, .deck-live-captions');
    if (!hasActiveCaptions) {
      if (fr.hasAttribute('data-caption-avoid') || (CAP_AVOID_STATE[i] && CAP_AVOID_STATE[i].clearancePx > 0)) {
        fr.style.removeProperty('--caption-avoid-px');
        fr.style.removeProperty('--caption-avoid-lines');
        fr.removeAttribute('data-caption-avoid');
      }
      CAP_AVOID_STATE[i] = { slot: i, enabled: true, clearancePx: 0, lines: 0, obstacles: [] };
      return CAP_AVOID_STATE[i];
    }
    const obstacles = [];
    let clearancePx = 0;
    // Batch all DOM geometry reads before writing styles
    const frRect = fr.getBoundingClientRect();
    const visibleH = (el, label) => {
      if (!el || el.hidden) return 0;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return 0;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return 0;
      obstacles.push({ label, height: Math.round(r.height) });
      return Math.round(r.height);
    };
    fr.querySelectorAll(':scope > .deck-chapters, :scope > .deck-video-markers').forEach(el => {
      clearancePx += visibleH(el, 'chapter-strip');
    });
    const nvBar = fr.querySelector('.nv-bar');
    if (nvBar) clearancePx += visibleH(nvBar, 'native-controls');
    const skipBtn = fr.querySelector('.nv-skipmark, .pb-sbbtn, .pb-toast.show');
    if (skipBtn) clearancePx += visibleH(skipBtn, 'overlay-action');
    if (fr.classList.contains('slot-stats-enabled')) {
      const stat = fr.querySelector(':scope > .res-badge, :scope > .lat-pill, :scope > .slot-meter');
      if (stat) clearancePx += Math.max(24, visibleH(stat, 'slot-stats'));
    }
    const maxClear = frRect.height > 80 ? Math.round(frRect.height * 0.45) : 180;
    clearancePx = Math.max(0, Math.min(maxClear, clearancePx));
    const lines = clearancePx > 0 ? Math.min(6, Math.ceil(clearancePx / 28)) : 0;
    if (clearancePx > 0) {
      const pxVal = clearancePx + 'px';
      if (fr.style.getPropertyValue('--caption-avoid-px') !== pxVal) fr.style.setProperty('--caption-avoid-px', pxVal);
      if (fr.style.getPropertyValue('--caption-avoid-lines') !== String(lines)) fr.style.setProperty('--caption-avoid-lines', String(lines));
      if (fr.getAttribute('data-caption-avoid') !== 'active') fr.setAttribute('data-caption-avoid', 'active');
    } else if (fr.hasAttribute('data-caption-avoid')) {
      fr.style.removeProperty('--caption-avoid-px');
      fr.style.removeProperty('--caption-avoid-lines');
      fr.removeAttribute('data-caption-avoid');
    }
    const v = vCheck;
    if (v && v.textTracks) {
      const baseUp = (typeof plCfg === 'function' ? plCfg().subUp : 0) || 0;
      const targetLine = (baseUp + lines) > 0 ? (-1 - (baseUp + lines)) : 'auto';
      for (let k = 0; k < v.textTracks.length; k++) {
        const track = v.textTracks[k];
        const cues = track.cues;
        if (!cues) continue;
        if (track._deckAvoidLine === targetLine && track._deckAvoidCount === cues.length) continue;
        track._deckAvoidLine = targetLine;
        track._deckAvoidCount = cues.length;
        for (let j = 0; j < cues.length; j++) {
          try { cues[j].snapToLines = true; cues[j].line = targetLine; } catch (_e) { deckDebugCatch('282-subtitle-editor-captions', _e); }
        }
      }
    }
    CAP_AVOID_STATE[i] = { slot: i, enabled: true, clearancePx, lines, obstacles };
    return CAP_AVOID_STATE[i];
  }
  function deckCaptionCollisionMeasureAll() {
    for (let i = 0; i < (typeof layoutCount === 'number' ? layoutCount : 4); i++) {
      if (frames[i] && (slots[i] || CAP_AVOID_STATE[i])) deckCaptionCollisionMeasure(i);
    }
  }
  try {
    deckEvery(700, () => { deckCaptionCollisionMeasureAll(); }, { when: () => !document.hidden && !deckAppHidden });
    window.addEventListener('resize', () => deckCaptionCollisionMeasureAll());
  } catch (_e) { deckDebugCatch('282-subtitle-editor-captions', _e); }

  // ——— #355 Descriptive sound captions ———
  const SOUND_CAP_KEY = 'deck_sound_captions_v1';
  const SOUND_CAP_CATS_KEY = 'deck_sound_caption_cats_v1';
  const SOUND_CAP = { detector: null, storeCache: null, catsCache: null };
  const SOUND_CAP_CATS = {
    laughter: { name: 'Laughter', icon: '😄', defLabel: '[Laughter]', re: /\b(laugh(?:s|ing|ter)?|chuckl(?:e|es|ing)|giggl(?:e|es|ing)|haha+)\b/i },
    applause: { name: 'Applause', icon: '👏', defLabel: '[Applause]', re: /\b(applaus(?:e|es)|clapp(?:ing|ed)|ovation)\b/i },
    music: { name: 'Music', icon: '♪', defLabel: '[Music]', re: /\b(music|singing|song plays|melody|♪|♫)\b/i },
    alarm: { name: 'Alarm / siren', icon: '🔔', defLabel: '[Alarm / siren]', re: /\b(alarm|siren|beeping|buzzer|bell rings|phone rings)\b/i },
    cheer: { name: 'Cheering', icon: '🎉', defLabel: '[Cheering]', re: /\b(cheer(?:s|ing)|crowd roars|whooping)\b/i },
    knock: { name: 'Knock / impact', icon: '🚪', defLabel: '[Knock / impact]', re: /\b(knock(?:s|ing)|bang|slam|crash|thud)\b/i },
    gasp: { name: 'Gasp / sigh', icon: '😮', defLabel: '[Gasp / sigh]', re: /\b(gasp(?:s|ing)|sigh(?:s|ing)|groan(?:s|ing))\b/i },
    silence: { name: 'Extended silence', icon: '…', defLabel: '[Extended silence]', re: /\b(silence|quiet pause)\b/i }
  };
  function soundCapEnabledCats() {
    if (SOUND_CAP.catsCache) return SOUND_CAP.catsCache.slice();
    try {
      const a = JSON.parse(localStorage.getItem(SOUND_CAP_CATS_KEY) || 'null');
      if (Array.isArray(a)) { SOUND_CAP.catsCache = a.filter(k => SOUND_CAP_CATS[k]); return SOUND_CAP.catsCache.slice(); }
    } catch (_e) { deckDebugCatch('282-subtitle-editor-captions', _e); }
    SOUND_CAP.catsCache = ['laughter', 'applause', 'music', 'alarm', 'cheer', 'knock'];
    return SOUND_CAP.catsCache.slice();
  }
  function soundCapSaveCats(cats) {
    const clean = (Array.isArray(cats) ? cats : []).filter(k => SOUND_CAP_CATS[k]);
    SOUND_CAP.catsCache = clean.slice();
    localStorage.setItem(SOUND_CAP_CATS_KEY, JSON.stringify(clean));
    return clean;
  }
  function soundCapStoreRead() {
    if (SOUND_CAP.storeCache) return SOUND_CAP.storeCache;
    try {
      const o = JSON.parse(localStorage.getItem(SOUND_CAP_KEY) || '{}');
      SOUND_CAP.storeCache = (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
    } catch (_) { SOUND_CAP.storeCache = {}; }
    return SOUND_CAP.storeCache;
  }
  function soundCapStoreSave(o) {
    try {
      const src = o && typeof o === 'object' ? o : {};
      const ks = Object.keys(src);
      let bounded = src;
      if (ks.length > 100) {
        bounded = {};
        ks.slice(-100).forEach(k => { bounded[k] = src[k]; });
      }
      SOUND_CAP.storeCache = bounded;
      localStorage.setItem(SOUND_CAP_KEY, JSON.stringify(bounded));
    } catch (_e) { deckDebugCatch('282-subtitle-editor-captions', _e); }
  }
  function soundCaptionsFor(urlOrSlot) {
    const url = typeof urlOrSlot === 'number' ? ((slots[urlOrSlot] && slots[urlOrSlot].url) || '') : String(urlOrSlot || '');
    if (!url) return [];
    const list = soundCapStoreRead()[url];
    return Array.isArray(list) ? list : [];
  }
  function soundCaptionsSaveFor(url, list) {
    if (!url) return [];
    const all = soundCapStoreRead();
    all[url] = (Array.isArray(list) ? list : []).sort((a, b) => (a.start || 0) - (b.start || 0));
    soundCapStoreSave(all);
    return all[url];
  }
  function soundCaptionAdd(urlOrSlot, ev) {
    const url = typeof urlOrSlot === 'number' ? ((slots[urlOrSlot] && slots[urlOrSlot].url) || '') : String(urlOrSlot || '');
    if (!url) return null;
    const cat = SOUND_CAP_CATS[ev.category] ? ev.category : 'laughter';
    const item = {
      id: ev.id || ('snd-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
      start: Math.max(0, Number(ev.start) || 0),
      end: Math.max((Number(ev.start) || 0) + 0.5, Number(ev.end) || ((Number(ev.start) || 0) + 2.5)),
      category: cat,
      label: String(ev.label || SOUND_CAP_CATS[cat].defLabel).slice(0, 80),
      confidence: Number.isFinite(Number(ev.confidence)) ? Math.max(0, Math.min(1, Number(ev.confidence))) : 0.85,
      source: ev.source || 'manual',
      edited: !!ev.edited,
      enabled: ev.enabled !== false
    };
    const list = soundCaptionsFor(url).slice();
    list.push(item);
    soundCaptionsSaveFor(url, list);
    return item;
  }
  function soundCaptionUpdate(urlOrSlot, id, patch) {
    const url = typeof urlOrSlot === 'number' ? ((slots[urlOrSlot] && slots[urlOrSlot].url) || '') : String(urlOrSlot || '');
    if (!url) return null;
    const list = soundCaptionsFor(url).slice();
    const hit = list.find(x => x.id === id);
    if (!hit) return null;
    if (patch.start !== undefined && Number.isFinite(Number(patch.start))) hit.start = Math.max(0, Number(patch.start));
    if (patch.end !== undefined && Number.isFinite(Number(patch.end))) hit.end = Math.max(hit.start + 0.25, Number(patch.end));
    if (patch.category && SOUND_CAP_CATS[patch.category]) hit.category = patch.category;
    if (patch.label !== undefined) { hit.label = String(patch.label || '').slice(0, 80); hit.edited = true; }
    if (patch.enabled !== undefined) hit.enabled = !!patch.enabled;
    soundCaptionsSaveFor(url, list);
    return hit;
  }
  function soundCaptionDelete(urlOrSlot, id) {
    const url = typeof urlOrSlot === 'number' ? ((slots[urlOrSlot] && slots[urlOrSlot].url) || '') : String(urlOrSlot || '');
    if (!url) return false;
    const list = soundCaptionsFor(url).filter(x => x.id !== id);
    soundCaptionsSaveFor(url, list);
    return true;
  }
  async function soundCaptionDetect(slotIdx, opts) {
    opts = opts || {};
    const i = Number.isInteger(slotIdx) ? slotIdx : activeSlot;
    const s = slots[i];
    const url = opts.url || (s && s.url) || '';
    if (!url) return { ok: false, error: 'Load a media item first.', events: [] };
    const enabledCats = new Set(soundCapEnabledCats());
    if (typeof SOUND_CAP.detector === 'function') {
      const custom = await SOUND_CAP.detector({ slot: i, url, categories: Array.from(enabledCats) });
      const filtered = (Array.isArray(custom) ? custom : []).filter(e => enabledCats.has(e.category));
      filtered.forEach(e => soundCaptionAdd(url, Object.assign({ source: 'model' }, e)));
      return { ok: true, events: soundCaptionsFor(url), added: filtered.length, mode: 'model' };
    }
    const found = [];
    // 1. Scan attached subtitle cues or transcript for non-speech descriptors
    const tr = typeof subAITranscript === 'function' ? await subAITranscript(i).catch(() => null) : null;
    const cues = (tr && tr.segments) || opts.cues || [];
    for (const c of cues) {
      const txt = String(c.text || '');
      for (const catKey of enabledCats) {
        const def = SOUND_CAP_CATS[catKey];
        if (def.re.test(txt)) {
          found.push({
            start: Math.max(0, Number(c.t || c.start || 0)),
            end: Math.max(Number(c.t || c.start || 0) + 1.5, Number(c.t || c.start || 0) + Number(c.d || 2.5)),
            category: catKey, label: def.defLabel, confidence: 0.84, source: 'transcript-model'
          });
          break;
        }
      }
    }
    // 2. If AI model is configured and cues exist, ask compatible model to identify non-speech moments
    if (!found.length && cues.length >= 4 && typeof aiChat === 'function' && typeof aiKey === 'function' && aiKey() && (typeof aiModelConfigured !== 'function' || aiModelConfigured())) {
      try {
        const sample = cues.slice(0, 120).map(c => Math.round(c.t || 0) + 's: ' + String(c.text || '').slice(0, 120)).join('\n');
        const raw = await aiChat([
          { role: 'system', content: 'Identify non-speech sound events from this transcript (categories: ' + Array.from(enabledCats).join(', ') + '). Reply with JSON only: {"events":[{"start":seconds,"end":seconds,"category":"laughter"|"applause"|"music"|"alarm"|"cheer"|"knock"|"gasp"|"silence","label":"[Description]","confidence":0.0-1.0}]}.' },
          { role: 'user', content: sample.slice(0, 10000) }
        ], 500, { feature: 'Descriptive Sound Captions', timeoutMs: 45000 }).catch(() => '');
        const parsed = typeof deckAiJson === 'function' ? deckAiJson(raw) : JSON.parse(String(raw || '').replace(/```(?:json)?/g, '').trim());
        if (parsed && Array.isArray(parsed.events)) {
          parsed.events.forEach(ev => {
            if (ev && enabledCats.has(ev.category) && Number.isFinite(Number(ev.start))) {
              found.push({
                start: Number(ev.start), end: Number(ev.end) || (Number(ev.start) + 2.5),
                category: ev.category, label: ev.label || SOUND_CAP_CATS[ev.category].defLabel,
                confidence: Number(ev.confidence) || 0.78, source: 'ai-model'
              });
            }
          });
        }
      } catch (_e) { deckDebugCatch('282-subtitle-editor-captions', _e); }
    }
    const existing = soundCaptionsFor(url);
    let added = 0;
    found.forEach(ev => {
      const dup = existing.some(x => x.category === ev.category && Math.abs(x.start - ev.start) < 2);
      if (!dup) { soundCaptionAdd(url, ev); added++; }
    });
    return { ok: true, events: soundCaptionsFor(url), added, mode: found.length ? 'detected' : 'none' };
  }
  function soundCaptionMergeToTrack(slotIdx) {
    const i = Number.isInteger(slotIdx) ? slotIdx : activeSlot;
    const s = slots[i];
    if (!s || !s.url) return { ok: false, error: 'No active media in slot.' };
    const events = soundCaptionsFor(s.url).filter(e => e.enabled !== false);
    if (!events.length) return { ok: false, error: 'No enabled sound captions to merge.' };
    const target = subEdActiveTrack(i);
    const baseCues = target && target.el && target.el._deckText ? subEdParseCues(target.el._deckText) : [];
    const merged = baseCues.concat(events.map(e => ({ start: e.start, end: e.end, text: e.label }))).sort((a, b) => a.start - b.start);
    const vtt = subEdFormatVtt(merged);
    if (typeof subAttachText === 'function') {
      subAttachText(i, vtt, (target && target.el ? target.el._deckLabel : 'Captions') + ' (SDH)', (target && target.el && target.el._deckLang) || 'en', true, { key: 'sdh:merged', kind: 'generated', show: true, quiet: true });
    }
    return { ok: true, cueCount: merged.length, vtt };
  }
  function soundCapRenderOverlays() {
    const store = soundCapStoreRead();
    if (!Object.keys(store).length) {
      if (SOUND_CAP._hasOverlays) {
        document.querySelectorAll('.deck-sound-captions').forEach(el => el.remove());
        SOUND_CAP._hasOverlays = false;
      }
      return;
    }
    const enabledCats = new Set(soundCapEnabledCats());
    let anyOverlay = false;
    for (let i = 0; i < (typeof layoutCount === 'number' ? layoutCount : 4); i++) {
      const s = slots[i], sc = screens[i];
      if (!sc) continue;
      let box = sc.querySelector('.deck-sound-captions');
      if (!s || !s.url) { if (box) box.remove(); continue; }
      const evs = soundCaptionsFor(s.url);
      if (!evs.length) { if (box) box.remove(); continue; }
      const p = typeof pbPos === 'function' ? pbPos(i) : null;
      const t = p && Number.isFinite(p.t) ? p.t : -1;
      const active = t >= 0 ? evs.filter(e => e.enabled !== false && enabledCats.has(e.category) && t >= e.start && t <= e.end) : [];
      if (!active.length) { if (box) box.innerHTML = ''; continue; }
      if (!box) {
        box = document.createElement('div');
        box.className = 'deck-sound-captions';
        box.setAttribute('aria-live', 'polite');
        sc.style.position = sc.style.position || 'relative';
        sc.appendChild(box);
      }
      anyOverlay = true;
      const html = active.map(e => '<span class="deck-sound-pill">' + escHtml((SOUND_CAP_CATS[e.category]?.icon || '♪') + ' ' + e.label) + '</span>').join('');
      if (box.innerHTML !== html) box.innerHTML = html;
    }
    SOUND_CAP._hasOverlays = anyOverlay;
  }
  try { setInterval(() => { if (!document.hidden) soundCapRenderOverlays(); }, 300); } catch (_e) { deckDebugCatch('282-subtitle-editor-captions', _e); }

  function soundCaptionsOpen(slotIdx) {
    const i = Number.isInteger(slotIdx) ? slotIdx : activeSlot;
    const s = slots[i];
    const url = (s && s.url) || 'local:sound-captions';
    const bd = msModal('soundCaptionsModal',
      '<h2>Descriptive Sound Captions — Slot ' + (i + 1) + '</h2>' +
      '<p class="hint">Detect and edit labels for non-speech sound events (laughter, applause, alarms, music) and show them as live pills or merge into SDH subtitles.</p>' +
      '<div class="sb-section-head">Enabled non-speech event categories</div>' +
      '<div id="sndCapCats" class="sound-cap-cats"></div>' +
      '<div class="row" style="gap:6px;margin-bottom:8px">' +
        '<button type="button" id="sndCapDetect" class="primary">Detect sound events</button>' +
        '<button type="button" id="sndCapAdd">+ Add event at playhead</button>' +
        '<button type="button" id="sndCapMerge">Merge into subtitle track (SDH)</button>' +
      '</div>' +
      '<div id="sndCapList" class="sound-cap-list"></div>' +
      '<div class="hint" id="sndCapStatus" role="status"></div>' +
      '<div class="actions"><button type="button" class="primary" id="sndCapClose">Done</button></div>', 'ms-modal sound-cap-modal');
    const catsEl = bd.querySelector('#sndCapCats');
    const listEl = bd.querySelector('#sndCapList');
    const stEl = bd.querySelector('#sndCapStatus');
    const enabled = new Set(soundCapEnabledCats());
    Object.keys(SOUND_CAP_CATS).forEach(k => {
      const lb = document.createElement('label');
      lb.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:12px;';
      lb.innerHTML = '<input type="checkbox" data-cat="' + k + '"' + (enabled.has(k) ? ' checked' : '') + '> ' + escHtml(SOUND_CAP_CATS[k].icon + ' ' + SOUND_CAP_CATS[k].name);
      lb.querySelector('input').addEventListener('change', (e) => {
        if (e.target.checked) enabled.add(k); else enabled.delete(k);
        soundCapSaveCats(Array.from(enabled));
        soundCapRenderOverlays();
      });
      catsEl.appendChild(lb);
    });
    const paint = () => {
      const evs = soundCaptionsFor(url);
      listEl.innerHTML = '';
      if (!evs.length) {
        listEl.innerHTML = '<div class="hint">No descriptive sound captions yet. Click Detect sound events or + Add event at playhead.</div>';
        return;
      }
      evs.forEach(ev => {
        const row = document.createElement('div');
        row.className = 'sound-cap-row';
        row.dataset.id = ev.id;
        row.innerHTML = '<input type="number" step="0.1" min="0" data-f="start" value="' + Number(ev.start).toFixed(1) + '" aria-label="Start seconds">' +
          '<input type="number" step="0.1" min="0" data-f="end" value="' + Number(ev.end).toFixed(1) + '" aria-label="End seconds">' +
          '<select data-f="category">' + Object.keys(SOUND_CAP_CATS).map(k => '<option value="' + k + '"' + (ev.category === k ? ' selected' : '') + '>' + escHtml(SOUND_CAP_CATS[k].name) + '</option>').join('') + '</select>' +
          '<input type="text" data-f="label" value="' + escHtml(ev.label) + '" aria-label="Editable sound caption label">' +
          '<div class="wu-inline"><button type="button" data-a="del">×</button></div>';
        row.querySelector('[data-f="start"]').addEventListener('change', (e) => { soundCaptionUpdate(url, ev.id, { start: parseFloat(e.target.value) }); soundCapRenderOverlays(); });
        row.querySelector('[data-f="end"]').addEventListener('change', (e) => { soundCaptionUpdate(url, ev.id, { end: parseFloat(e.target.value) }); soundCapRenderOverlays(); });
        row.querySelector('[data-f="category"]').addEventListener('change', (e) => { soundCaptionUpdate(url, ev.id, { category: e.target.value }); soundCapRenderOverlays(); });
        row.querySelector('[data-f="label"]').addEventListener('change', (e) => { soundCaptionUpdate(url, ev.id, { label: e.target.value }); stEl.textContent = 'Saved edited label: ' + e.target.value; soundCapRenderOverlays(); });
        row.querySelector('[data-a="del"]').addEventListener('click', () => { soundCaptionDelete(url, ev.id); paint(); soundCapRenderOverlays(); });
        listEl.appendChild(row);
      });
    };
    bd.querySelector('#sndCapDetect').addEventListener('click', async (e) => {
      e.target.disabled = true;
      stEl.textContent = 'Scanning for non-speech sound events…';
      const r = await soundCaptionDetect(i, { url });
      e.target.disabled = false;
      stEl.textContent = r.added ? ('Added ' + r.added + ' descriptive sound caption(s).') : 'No new non-speech sound events detected (you can add custom labels manually).';
      paint();
      soundCapRenderOverlays();
    });
    bd.querySelector('#sndCapAdd').addEventListener('click', () => {
      const p = typeof pbPos === 'function' ? pbPos(i) : null;
      const t = (p && Number.isFinite(p.t)) ? Math.round(p.t * 10) / 10 : 0;
      const cat = Array.from(enabled)[0] || 'laughter';
      soundCaptionAdd(url, { start: t, end: t + 2.5, category: cat, label: SOUND_CAP_CATS[cat].defLabel, source: 'manual' });
      stEl.textContent = 'Added sound event at ' + fmtTime(t) + '.';
      paint();
      soundCapRenderOverlays();
    });
    bd.querySelector('#sndCapMerge').addEventListener('click', () => {
      const r = soundCaptionMergeToTrack(i);
      stEl.textContent = r.ok ? ('Merged into SDH subtitle track (' + r.cueCount + ' total cues).') : (r.error || 'Could not merge.');
    });
    bd.querySelector('#sndCapClose').addEventListener('click', () => bd.remove());
    paint();
    return bd;
  }

  // Hook subOpen() to expose Subtitle Correction Editor & Descriptive Sound Captions buttons
  try {
    if (typeof subOpen === 'function') {
      const __subOpenEd = subOpen;
      subOpen = function() {
        const bd = __subOpenEd.apply(this, arguments);
        try {
          const tools = bd && bd.querySelector('.sub-tools');
          if (tools && !tools.querySelector('#subEditCuesBtn')) {
            const b1 = document.createElement('button');
            b1.type = 'button'; b1.id = 'subEditCuesBtn'; b1.textContent = 'Edit cues…';
            b1.addEventListener('click', () => { bd.remove(); subEditorOpen(activeSlot); });
            const b2 = document.createElement('button');
            b2.type = 'button'; b2.id = 'subSoundCapsBtn'; b2.textContent = 'Sound captions…';
            b2.addEventListener('click', () => { bd.remove(); soundCaptionsOpen(activeSlot); });
            tools.insertBefore(b2, tools.querySelector('.sub-tools-sp') || null);
            tools.insertBefore(b1, b2);
          }
        } catch (_e) { deckDebugCatch('282-subtitle-editor-captions', _e); }
        return bd;
      };
    }
  } catch (_e) { deckDebugCatch('282-subtitle-editor-captions', _e); }

  try {
    deckPaletteExtra.push(
      { label: 'Subtitles: open subtitle correction editor…', run: () => subEditorOpen(activeSlot), hay: 'subtitle correction editor timeline overlap vtt srt edit cues' },
      { label: 'Captions: toggle collision avoidance (chapter strips / stats / controls)', run: () => { const on = capAvoidSet(!capAvoidOn()); errorLine.textContent = 'Caption collision avoidance ' + (on ? 'enabled.' : 'disabled.'); }, hay: 'caption subtitle collision avoidance chapter strip overlap' },
      { label: 'Descriptive sound captions (laughter, applause, alarms)…', run: () => soundCaptionsOpen(activeSlot), hay: 'descriptive sound captions sdh non-speech laughter applause alarm music' }
    );
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      subEditorOpen, subEdParseCues, subEdFormatVtt, subEdFormatSrt, subEdValidate, subEdAutoFixOverlaps, subEdApplyToTrack, subEdRestoreOriginal,
      captionCollisionMeasure: deckCaptionCollisionMeasure,
      captionCollisionState: (i) => CAP_AVOID_STATE[Number.isInteger(i) ? i : activeSlot] || null,
      captionCollisionOn: capAvoidOn,
      captionCollisionSet: capAvoidSet,
      soundCaptionsOpen, soundCaptionDetect, soundCaptionsFor, soundCaptionAdd, soundCaptionUpdate, soundCaptionDelete, soundCaptionMergeToTrack,
      soundCaptionSetDetector: (fn) => { SOUND_CAP.detector = typeof fn === 'function' ? fn : null; },
      soundCapRenderOverlays
    });
  } catch (_e) { deckDebugCatch('282-subtitle-editor-captions', _e); }
