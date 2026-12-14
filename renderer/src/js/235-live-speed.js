  // Fast live playback stops catching up before it runs out of live segments.
  // No seek/reload/play: a paused stream and its DVR position stay untouched.
  const LIVE_SPEED_BUSY = new WeakSet();
  function liveSpeedNormal(i, owner) {
    if (slots[i] !== owner) return;
    owner.speed = 1;
    owner._rateAt = Date.now();
    owner._liveSpeedAuto = true;
    try { applySlotSpeed(i); } finally { delete owner._liveSpeedAuto; }
    try { updateSlotChrome(); } catch (_e) { deckDebugCatch('235-live-speed', _e); }
    pbFlash('Slot ' + (i + 1) + ': caught up to live — speed returned to 1×.', true);
  }
  async function liveSpeedTick() {
    let any = false;
    for (let i = 0; i < layoutCount; i++) { if (slots[i]) { any = true; break; } }
    if (!any) return;
    await Promise.all(Array.from({ length: layoutCount }, async (_, i) => {
      const owner = slots[i];
      const kind = owner?.parsed?.kind || '';
      const isYt = kind === 'youtube' || kind === 'youtube-channel';
      if (!owner || LIVE_SPEED_BUSY.has(owner) || !/^(youtube|youtube-channel|twitch|kick)$/.test(kind)) return;
      const isLiveKnown = pbLive(i);
      if (!isLiveKnown) {
        // For YouTube, a livestream URL may load before deckYtSlotLive marks it
        // live; let the frame probe check getVideoData().isLive / .ytp-live-badge
        // once, and re-check non-live VODs/premieres after 60 s.
        if (!isYt || (owner._liveSpdNotLiveUrl === owner.url && owner._liveSpdNotLiveAt && Date.now() - owner._liveSpdNotLiveAt < 60000)) return;
      }
      const media = pbMedia(i);
      if (media) {
        const seekSettling = media.seeking || (media._deckLastSeekAt && Date.now() - media._deckLastSeekAt < 2500);
        if (isLiveKnown && !seekSettling && window.DeckLiveSpeed.inspect(media, true, media._deckHls?.liveSyncPosition)) {
          liveSpeedNormal(i, owner);
          media.defaultPlaybackRate = 1; media.playbackRate = 1;
        }
        return;
      }
      const frame = screens[i]?.querySelector('iframe,webview');
      if (!frame || !window.deck?.normalizeLiveSpeed) return;
      const wantRate = isYt ? slotSpeed(i) : (typeof owner.speed === 'number' ? owner.speed : 1);
      if (wantRate <= 1.01 || !isLiveKnown) {
        if (!isYt) return;
        const now = Date.now();
        const intervalMs = isLiveKnown ? 2000 : 4000;
        if (owner._liveSpdIdleAt && now - owner._liveSpdIdleAt < intervalMs) return;
        owner._liveSpdIdleAt = now;
      }
      const source = frame.getAttribute('src');
      if (!source || !/^https:\/\//i.test(source)) return;
      const match = isYt && owner.parsed?.id
        ? (frame.tagName === 'WEBVIEW' ? 'watch?v=' + owner.parsed.id : 'embed/' + owner.parsed.id)
        : source;
      if (frame.tagName === 'IFRAME' && !frame.name) frame.name = 'deck-live-' + i + '-' + Math.random().toString(36).slice(2);
      const url = owner.url;
      LIVE_SPEED_BUSY.add(owner);
      const implicit = typeof owner.speed !== 'number' || owner._spdUser === false || owner._spdAuto === true;
      try {
        const result = await window.deck.normalizeLiveSpeed({ ...imemRateTarget(i, match), live: true, rate: wantRate, implicit });
        if (slots[i] !== owner || owner.url !== url || screens[i]?.querySelector('iframe,webview') !== frame) return;
        if (isYt && result?.isLive === false) { owner._liveSpdNotLiveUrl = url; owner._liveSpdNotLiveAt = Date.now(); return; }
        if (isYt && result?.isLive === true && owner.parsed) { owner.parsed._isLive = true; delete owner._liveSpdNotLiveUrl; }
        if (!result?.normalized) return;
        if (result.implicit) {
          delete owner.speed;
          delete owner._spdAuto;
          owner._rateAt = Date.now();
          owner._liveSpeedAuto = true;
          try { applySlotSpeed(i); } finally { delete owner._liveSpeedAuto; }
          try { updateSlotChrome(); } catch (_e) { deckDebugCatch('235-live-speed', _e); }
          return;
        }
        liveSpeedNormal(i, owner);
      } catch (_e) { deckDebugCatch('235-live-speed', _e); }
      finally { LIVE_SPEED_BUSY.delete(owner); }
    }));
  }
  setInterval(() => { liveSpeedTick().catch(() => {}); }, 500);
  Object.assign(window.__deck25, { liveSpeedTick: () => liveSpeedTick() });
