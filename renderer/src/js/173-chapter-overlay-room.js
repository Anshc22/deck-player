  // ═══ Slot overlays clear the chapter strip ═══
  // The badges pinned to a slot's bottom edge (load, latency, DVR, private,
  // codec, meter, toasts…) were placed for a frame with nothing under the
  // video, so they landed on the chapter strip. Each frame publishes the
  // strip's height as --chap-h and the overlays lift by it (40-audit-polish).
  function deckChapRoomPaint() {
    try {
      frames.forEach((fr) => {
        const strips = fr.querySelectorAll(':scope > .deck-chapters, :scope > .deck-video-markers');
        const h = Array.from(strips).reduce((sum, strip) => sum + (strip.getClientRects().length ? Math.round(strip.getBoundingClientRect().height) : 0), 0);
        const v = h ? h + 'px' : '';
        if (fr.style.getPropertyValue('--chap-h') !== v) {
          if (v) fr.style.setProperty('--chap-h', v); else fr.style.removeProperty('--chap-h');
        }
      });
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('173-chapter-overlay-room:16', e); }
  }
  let chapRoomT = 0;
  const deckChapRoomSoon = () => { clearTimeout(chapRoomT); chapRoomT = setTimeout(deckChapRoomPaint, 60); };
  try {
    // Strips come and go with the video; they also re-wrap when a slot resizes.
    const ro = new ResizeObserver(deckChapRoomSoon);
    const mo = new MutationObserver((recs) => {
      for (const r of recs) {
        for (const n of [...r.addedNodes, ...r.removedNodes]) {
          if (n.nodeType === 1 && (n.classList.contains('deck-chapters') || n.classList.contains('deck-video-markers'))) { if (n.isConnected) ro.observe(n); deckChapRoomSoon(); return; }
        }
      }
    });
    frames.forEach((fr) => { mo.observe(fr, { childList: true }); fr.querySelectorAll(':scope > .deck-chapters, :scope > .deck-video-markers').forEach(s => ro.observe(s)); });
    deckChapRoomPaint();
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('173-chapter-overlay-room:32', e); }
