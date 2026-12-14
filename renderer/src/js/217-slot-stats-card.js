  // ═══ Slot Stats card: one place for a slot's numbers ═══
  // The slot's Stats button (159) used to show only CPU / GPU / memory, while
  // the viewer pill ("8.6K watching", 28 + 170) and the live latency badge
  // (216) floated on their own. They now share the Stats card: viewers (or
  // views) with this session's trend, live latency with Go live when the
  // player has fallen behind, then CPU / GPU / memory. Stats off = none of
  // them on the video. The old .slot-stats element stays up to date (chat
  // header, tests) but is no longer drawn over the slot.
  function scEsc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
  // The stats card is movable: drag it anywhere over its slot and the spot is
  // saved per slot. Fractions (not pixels) keep the card in a sensible place
  // when the layout changes between 1-up and a wall.
  const SC_POS_KEY = 'deck_slot_stats_pos_v1';
  let SC_POS = [];
  try { const a = JSON.parse(localStorage.getItem(SC_POS_KEY) || '[]'); if (Array.isArray(a)) SC_POS = a; } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:pos-load', e); }
  function scPosSave() { try { localStorage.setItem(SC_POS_KEY, JSON.stringify(SC_POS)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:pos-save', e); } }
  function scFrameOf(b) { try { return b && b.closest ? b.closest('.screen-frame') : null; } catch (e) { return null; } }
  function scSlotOf(b) { const fr = scFrameOf(b); const i = fr ? +(fr.dataset.slot || -1) : -1; return Number.isInteger(i) && i >= 0 ? i : -1; }
  function scVisualOffset(b,fr){const rect=b.getBoundingClientRect(),frame=fr.getBoundingClientRect(),style=getComputedStyle(b),left=parseFloat(style.left),top=parseFloat(style.top);return {x:rect.left-frame.left-(Number.isFinite(left)?left:b.offsetLeft),y:rect.top-frame.top-(Number.isFinite(top)?top:b.offsetTop)};}
  function scApplyPos(i, b) {
    try {
      if (!b) return;
      if (scDrag && scDrag.b === b) return;
      const fr = scFrameOf(b), p = SC_POS[i];
      if (!fr || !p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
        b.style.left = ''; b.style.top = ''; b.style.right = ''; b.style.bottom = '';
        return;
      }
      const maxX = Math.max(0, fr.clientWidth - b.offsetWidth - 16), maxY = Math.max(0, fr.clientHeight - b.offsetHeight - 16);
      const offset=scVisualOffset(b,fr);
      b.style.left = (8 + Math.max(0, Math.min(1, p.x)) * maxX-offset.x) + 'px';
      b.style.top = (8 + Math.max(0, Math.min(1, p.y)) * maxY-offset.y) + 'px';
      b.style.right = 'auto'; b.style.bottom = 'auto';
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:pos-apply', e); }
  }
  let scDrag = null;
  function scDragStart(e) {
    try {
      if (e.button !== 0 || !e.target || !e.target.closest) return;
      const b = e.target.closest('.res-badge.sc-card');
      if (!b || e.target.closest('.sc-golive')) return;
      const fr = scFrameOf(b), i = scSlotOf(b);
      if (!fr || i < 0) return;
      const r = b.getBoundingClientRect();
      scDrag = { b, i, fr, id: e.pointerId, offX: e.clientX - r.left, offY: e.clientY - r.top, startX: e.clientX, startY: e.clientY, moved: false };
      try { b.setPointerCapture(e.pointerId); } catch (_) { /* mouse fallback */ }
      b.classList.add('dragging');
      // The draggable stream frame otherwise starts a native drag before
      // pointer capture can move this card. Go live is excluded above.
      e.preventDefault();e.stopPropagation();
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:drag-start', err); }
  }
  function scDragMove(e) {
    const d = scDrag; if (!d || (e.pointerId != null && e.pointerId !== d.id)) return;
    try {
      const dx = e.clientX - d.startX, dy = e.clientY - d.startY;
      if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      d.moved = true;
      const f = d.fr.getBoundingClientRect();
      const maxX = Math.max(8, d.fr.clientWidth - d.b.offsetWidth - 8), maxY = Math.max(8, d.fr.clientHeight - d.b.offsetHeight - 8);
      const left = Math.max(8, Math.min(maxX, e.clientX - d.offX - f.left));
      const top = Math.max(8, Math.min(maxY, e.clientY - d.offY - f.top));
      const offset=scVisualOffset(d.b,d.fr);
      d.b.style.left = (left-offset.x) + 'px'; d.b.style.top = (top-offset.y) + 'px';
      d.b.style.right = 'auto'; d.b.style.bottom = 'auto';
      e.preventDefault(); e.stopPropagation();
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:drag-move', err); }
  }
  function scDragEnd(e) {
    const d = scDrag; if (!d || (e && e.pointerId != null && e.pointerId !== d.id)) return;
    scDrag = null;
    try { d.b.classList.remove('dragging'); } catch (_) { /* removed */ }
    try { d.b.releasePointerCapture(d.id); } catch (_) { /* already released */ }
    if (!d.moved||!d.b.isConnected||!d.fr.isConnected) return;
    try {
      const maxX = Math.max(1, d.fr.clientWidth - d.b.offsetWidth - 16), maxY = Math.max(1, d.fr.clientHeight - d.b.offsetHeight - 16);
      const rect=d.b.getBoundingClientRect(),frame=d.fr.getBoundingClientRect(),left=rect.left-frame.left,top=rect.top-frame.top;
      SC_POS[d.i] = { x: Math.max(0, Math.min(1, (left - 8) / maxX)), y: Math.max(0, Math.min(1, (top - 8) / maxY)) };
      scPosSave(); scApplyPos(d.i, d.b);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:drag-end', err); }
  }
  window.addEventListener('resize', () => { try { scPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:resize', e); } });
  document.addEventListener('pointerdown', scDragStart, true);
  document.addEventListener('pointermove', scDragMove, true);
  document.addEventListener('pointerup', scDragEnd, true);
  document.addEventListener('pointercancel', scDragEnd, true);
  document.addEventListener('lostpointercapture', scDragEnd, true);
  window.addEventListener('blur', () => scDragEnd());
  document.addEventListener('dblclick', (e) => {
    try {
      const b = e.target && e.target.closest && e.target.closest('.res-badge.sc-card');
      if (!b || e.target.closest('.sc-golive')) return;
      const i = scSlotOf(b); if (i < 0) return;
      SC_POS[i] = null; scPosSave(); scApplyPos(i, b);
      e.preventDefault(); e.stopPropagation();
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:pos-reset', err); }
  }, true);
  function scViewers(i) {
    const s = slots[i];
    let r = null;
    try { r = deckSlotStatsText(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:text', e); }
    if (!r) return '';
    let spark = '', tip = '', extra = '';
    try {
      const a = r.live && s && LT.series[s.url];
      if (a && a.length >= 3) {
        const vs = a.map(p => p.v);
        spark = ltSpark(a, 44, 14);
        extra = ' · peak ' + deckCompactViewers(Math.max(...vs)) + ' · low ' + deckCompactViewers(Math.min(...vs));
        const cur = ltCurrent(s.url);
        tip = 'Viewers this session: now ' + deckCompactViewers(vs[vs.length - 1]) + extra.replace(/^ · /, ' · ') +
          ' · over ' + ltDur(a[a.length - 1].t - a[0].t) + (cur ? ' · live for ' + ltDur(Date.now() - cur.at) : '');
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:spark', e); }
    return '<div class="sc-row sc-viewers' + (r.live ? ' live' : '') + '"' + (tip ? ' data-tip="' + scEsc(tip) + '" data-tip-pos="below"' : '') + '>' +
      spark + '<b>' + scEsc(r.text) + '</b>' + (extra ? '<span class="sc-dim">' + scEsc(extra) + '</span>' : '') + '</div>';
  }
  function scLatency(i) {
    const L = LLB.info[i];
    if (!L) return '';
    if (L.behind && L.gap != null) {
      return '<div class="sc-row sc-lat behind" title="This player is ' + scEsc(llbDur(L.gap)) + ' behind its live edge (paused, buffered or seeked back)">' +
        '<span>' + scEsc(llbDur(L.gap)) + ' behind live</span><button type="button" class="sc-golive" data-slot="' + i + '">Go live</button></div>';
    }
    return '<div class="sc-row sc-lat" data-tone="' + scEsc(L.tone || '') + '" title="Seconds behind the broadcaster (' + scEsc(L.src || '') + ')' +
      (L.gap == null ? ' — this player can’t report its live edge' : ' · at the live edge') + '">' +
      '<span class="sc-dot">●</span><span>Latency ' + scEsc(llbDur(L.lat)) + '</span></div>';
  }
  // Rebuild every enabled card from the latest numbers. The resource line is
  // whatever 159 just painted into the badge.
  function scPaint() {
    for (let i = 0; i < MAX_SLOTS; i++) {
      const fr = frames[i];
      const b = fr && fr.querySelector(':scope > .res-badge');
      if (!b) continue;
      let res = b.dataset.scRes || '';
      const fresh = b.firstChild && b.firstChild.nodeType === 3 ? b.textContent : null;   // 159 wrote plain text
      if (fresh != null) { res = fresh; b.dataset.scRes = res; }
      const html = scViewers(i) + scLatency(i) + '<div class="sc-row sc-res">' + scEsc(res) + '</div>';
      if (b._scHtml !== html || fresh != null) { b.innerHTML = html; b._scHtml = html; }
      b.classList.add('sc-card');
      b.title = 'Drag to move · double-click to reset';
      scApplyPos(i, b);
    }
  }
  try {
    const __resPaintSC = resPaintOverlay;
    resPaintOverlay = function() { const r = __resPaintSC.apply(this, arguments); try { scPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:res', e); } return r; };
    const __statsPaintSC = deckSlotStatsPaint;
    deckSlotStatsPaint = function() { const r = __statsPaintSC.apply(this, arguments); try { scPaint(); } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:stats', e); } return r; };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:wrap', e); }
  // The shared Stats painter owns its button label; this layer paints the card.
  try {
    const __syncSC = resOverlaySync;
    resOverlaySync = function() {
      const r = __syncSC.apply(this, arguments);
      try {
        scPaint();
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:btn', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:sync', e); }
  document.addEventListener('click', (e) => {
    try {
      const b = e.target && e.target.closest && e.target.closest('.res-badge .sc-golive');
      if (!b) return;
      e.stopPropagation();
      e.preventDefault();
      llbGoLive(+b.dataset.slot);
    } catch (err) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:golive', err); }
  }, true);
  try {
    Object.assign(window.__deck25 || (window.__deck25 = {}), {
      statsCard: (i) => {
        const b = frames[i] && frames[i].querySelector(':scope > .res-badge');
        if (!b) return null;
        const q = (sel) => { const el = b.querySelector(sel); return el ? el.textContent : null; };
        return { viewers: q('.sc-viewers'), latency: q('.sc-lat'), res: q('.sc-res'), goLive: !!b.querySelector('.sc-golive'), tip: (b.querySelector('.sc-viewers') || {}).getAttribute ? b.querySelector('.sc-viewers') && b.querySelector('.sc-viewers').getAttribute('data-tip') : null };
      },
      statsCardPaint: () => { scPaint(); return true; },
      statsCardPos: (i) => (Number.isInteger(i) ? (SC_POS[i] || null) : SC_POS),
      // QA: pretend slot i measured { lat, gap } (gap > 4 s = behind its live edge).
      qaLatSeed: (i, lat, gap) => { LLB.info[i] = { lat, gap, behind: gap != null && gap > 4, src: 'QA', tone: llbTone(lat) }; scPaint(); return true; },
      latDur: (sec) => llbDur(sec),
      // QA: a live channel with this session's viewer counts (oldest first).
      qaViewersSeed: (url, vals) => {
        liveStatus[url] = 'on';
        liveMeta[url] = Object.assign(liveMeta[url] || {}, { viewers: vals[vals.length - 1] });
        LT.series[url] = vals.map((v, k) => ({ t: Date.now() - (vals.length - k) * 60000, v }));
        deckSlotStatsPaint();
        return true;
      }
    });
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('217-slot-stats-card:qa', e); }
