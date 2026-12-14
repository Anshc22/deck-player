  // Save decoding/bandwidth for invisible slots. Audible files keep playing;
  // only muted native video pauses, and only a pause owned here is resumed.
  const DECK_BG_MEDIA = new Map(), DECK_BG_VISIBLE = new Set();
  function deckBackgroundMediaTick() {
    const enabled = localStorage.getItem('deck_background_media') !== '0';
    for (let i = 0; i < MAX_SLOTS; i++) {
      const s = slots[i], frame = frames[i], media = screens[i] && screens[i].querySelector('.nv-main');
      const hidden = enabled && s && (deckAppHidden || frame && !DECK_BG_VISIBLE.has(frame));
      let saved = DECK_BG_MEDIA.get(i);
      if (saved && (!s || saved.slot !== s || saved.media !== media)) { DECK_BG_MEDIA.delete(i); saved = null; }
      if (!hidden) {
        if (!saved) continue;
        DECK_BG_MEDIA.delete(i);
        if (saved.hls && media && media._deckHls === saved.hls) {
          saved.hls._bgAutoCap = -1;
          if (typeof window.deckApplyHlsAutoCap === 'function') window.deckApplyHlsAutoCap(saved.hls);
          else saved.hls.autoLevelCapping = saved.cap;
        }
        else if (saved.capped && s) { try { deckUndegradeSlot(i); } catch (e) { deckWarn('background.quality', e); } }
        if (saved.paused && media && media.paused && media.isConnected) media.play().catch(e => deckWarn('background.resume', e));
        continue;
      }
      if (saved || !s || !s.parsed) continue;
      const hls = media && media._deckHls;
      if (hls && hls.levels && hls.levels.length) {
        const heights = hls.levels.map(l => l.height || 0);
        const floor = heights.indexOf(Math.min(...heights));
        DECK_BG_MEDIA.set(i, { slot: s, media, hls, cap: hls.autoLevelCapping });
        hls._bgAutoCap = floor;
        if (typeof window.deckApplyHlsAutoCap === 'function') window.deckApplyHlsAutoCap(hls);
        else hls.autoLevelCapping = floor;
      } else if (media && media.tagName === 'VIDEO' && (effectiveMuted(i) || s.volume === 0 || media.muted || media.volume === 0) && !media.paused) {
        DECK_BG_MEDIA.set(i, { slot: s, media, paused: true });
        media.pause();
      } else if (/^youtube/.test(s.parsed.kind) && !s._qCap) {
        try { if (deckDegradeSlot(i, 'hidden')) DECK_BG_MEDIA.set(i, { slot: s, media, capped: true }); }
        catch (e) { deckWarn('background.quality', e); }
      }
    }
  }
  const deckBgObserver = new IntersectionObserver(entries => {
    for (const e of entries) { if (e.isIntersecting) DECK_BG_VISIBLE.add(e.target); else DECK_BG_VISIBLE.delete(e.target); }
    deckBackgroundMediaTick();
  }, { threshold: 0.01 });
  frames.forEach(frame => { if (frame) { DECK_BG_VISIBLE.add(frame); deckBgObserver.observe(frame); } });
  if (window.deck && window.deck.onBgState) window.deck.onBgState(() => deckBackgroundMediaTick());
  setInterval(deckBackgroundMediaTick, 2500);
  deckSettingsToggle({ id: 'setBackgroundMedia', key: 'deck_background_media', def: true, section: 'Playback',
    label: 'Save resources for hidden slots', hint: 'Lower stream quality while hidden; pause muted video until it is visible again.' });
  Object.assign(window.__deck25, { backgroundMediaTick: deckBackgroundMediaTick, backgroundMediaState: () => [...DECK_BG_MEDIA.keys()] });
