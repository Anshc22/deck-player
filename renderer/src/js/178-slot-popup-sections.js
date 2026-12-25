  // ═══ Slot popup: rows grouped into titled sections ═══
  // About ten modules add their own rows to the ⚙ popup, so it read as one
  // long undifferentiated list. Rows stay direct children of the popup
  // (modules insert relative to them with pop.insertBefore), and are only
  // re-ordered by their label, with a small header before each section.
  // Rows that arrive later (async device lists, audio tracks) are sorted in
  // by an observer. Unknown labels keep their order in a final section.
  const SPS_SECTIONS = [
    { key: 'play', title: 'Playback', icon: 'play', labels: ['Quality', 'Speed', 'Default', 'Captions', 'Player', 'Up-next', 'Loop', 'A–B repeat', 'Sleep'] },
    { key: 'audio', title: 'Audio', icon: 'volume', labels: ['Audio track', 'Dialogue', 'Duck to', 'Audio from', 'Audio out', 'Audio tools'] },
    { key: 'pic', title: 'Picture', icon: 'image', labels: ['Zoom', 'Pan', 'Rotate', 'Picture'] },
    { key: 'video', title: 'Video & channel', icon: 'film', labels: ['Extras'] },
    { key: 'slot', title: 'This slot', icon: 'layout', labels: ['Window', 'Swap', 'Move', 'Name', 'Color', 'Note', 'Tags'] }
  ];
  const SPS_OTHER = { key: 'other', title: 'More', icon: 'more', labels: ['Diagnostics', 'Engine'] };
  function spsLabel(row) {
    try { const f = row.firstElementChild; return f && f.tagName === 'SPAN' ? f.textContent.trim() : ''; } catch (e) { return ''; }
  }
  function spsSectionOf(label) {
    for (const s of SPS_SECTIONS) {
      const k = s.labels.findIndex(l => label === l || label.indexOf(l + ' ') === 0);
      if (k >= 0) return { sec: s, order: k };
    }
    return { sec: SPS_OTHER, order: 999 };
  }
  function spsGroup(pop) {
    if (!pop || !pop.isConnected || pop._spsBusy) return;
    pop._spsBusy = true;
    try {
      pop.querySelectorAll(':scope > .sps-head').forEach(h => h.remove());
      // A unit is a labelled row plus what trails it: notes, or continuation
      // rows without a label (the speed chips line).
      const units = [];
      let lead = [];
      [...pop.children].forEach((el) => {
        if (el.classList.contains('slot-popup-title')) return;
        const isRow = el.classList.contains('slot-popup-row');
        const label = isRow ? spsLabel(el) : '';
        if (isRow && label) units.push({ label, els: [el], idx: units.length });
        else if (units.length) units[units.length - 1].els.push(el);
        else lead.push(el);
      });
      if (!units.length) return;
      units.forEach(u => Object.assign(u, spsSectionOf(u.label)));
      const order = SPS_SECTIONS.concat([SPS_OTHER]);
      units.sort((a, b) => (order.indexOf(a.sec) - order.indexOf(b.sec)) || (a.order - b.order) || (a.idx - b.idx));
      const title = pop.querySelector(':scope > .slot-popup-title');
      let at = title ? title.nextSibling : pop.firstChild;
      const place = (el) => { if (el !== at) pop.insertBefore(el, at); else at = at.nextSibling; };
      lead.forEach(place);
      let cur = null;
      units.forEach((u) => {
        if (u.sec !== cur) {
          cur = u.sec;
          const h = document.createElement('button');
          h.type='button';h.className='sps-head sps-toggle';
          h.dataset.sec = cur.key;
          const wrap = document.createElement('span');
          wrap.className = 'sps-head-main';
          if (typeof deckIcon === 'function' && cur.icon) wrap.insertAdjacentHTML('afterbegin', deckIcon(cur.icon));
          const lab = document.createElement('span');
          lab.textContent = cur.title;
          wrap.appendChild(lab);
          h.appendChild(wrap);
          const key=cur.key;h.setAttribute('aria-expanded',String((pop._spsOpen||'play')===key));h.onclick=event=>{event.preventDefault();event.stopPropagation();pop._spsOpen=(pop._spsOpen||'play')===key?'none':key;spsGroup(pop);pop.querySelector('.sps-head[data-sec='+key+']')?.focus({preventScroll:true});};
          pop.insertBefore(h, at);
        }
        u.els.forEach(el=>{el.classList.toggle('sps-folded',(pop._spsOpen||'play')!==u.sec.key);place(el);});
      });
      pop.classList.add('sps-grouped');
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('178-slot-popup-sections:64', e); } finally {
      // Drain only our own DOM moves synchronously so rows appended by later
      // openSlotPopup wrappers in the same turn are still observed and grouped.
      try { if (pop._spsObs) pop._spsObs.takeRecords(); } catch (_) {}
      pop._spsBusy = false;
    }
  }
  function spsWatch(pop) {
    if (!pop || pop._spsObs) return;
    try {
      let queued = false;
      pop._spsObs = new MutationObserver((muts) => {
        if (pop._spsBusy || queued) return;
        // Only rows added/removed at the top level matter (not chip toggles).
        if (!muts.some(m => [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 1 && !n.classList.contains('sps-head')))) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; spsGroup(pop); });
      });
      pop._spsObs.observe(pop, { childList: true });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('178-slot-popup-sections:82', e); }
  }
  try {
    const __ospSps = openSlotPopup;
    openSlotPopup = function(i, anchorBtn) {
      const r = __ospSps.apply(this, arguments);
      try {
        const pop = slotPopupEl;
        if (pop && !pop.classList.contains('layout-popup')) {
          spsGroup(pop);
          spsWatch(pop);
          // Re-group once after outer openSlotPopup wrappers finish appending.
          queueMicrotask(() => { if (pop.isConnected) spsGroup(pop); });
        }
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('178-slot-popup-sections:91', e); }
      return r;
    };
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('178-slot-popup-sections:94', e); }
  try { Object.assign(window.__deck25, { slotPopupSections: () => { const p = slotPopupEl; return p ? [...p.querySelectorAll(':scope > .sps-head')].map(h => h.textContent) : []; } }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('178-slot-popup-sections:95', e); }
