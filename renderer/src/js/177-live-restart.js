  // Refreshing a live player must retain the broadcast moment being watched.
  // A pending restore belongs to this slot object and this replacement player.
  function deckLiveRestartSlot(i) {
    const s = slots[i];
    if (!s || !s.parsed) return false;
    try { if (deckIsLiveNow(s.url) || pbLive(i)) return true; } catch (e) { if (typeof deckWarn === 'function') deckWarn('177-live-restart:6', e); }
    const m = pbMedia(i);
    return !!(m && (m.duration === Infinity || m._ytnLive));
  }
  function deckRestartPreservesPosition(i) {
    return !!(slots[i] && slots[i].parsed && slots[i].parsed.kind === 'kick-vod') || deckLiveRestartSlot(i);
  }
  function deckCaptureLiveRestart(i) {
    if (slots[i] && slots[i]._slotReordering) return null;
    const s = slots[i];
    if (!deckRestartPreservesPosition(i)) return null;
    const pos = pbPos(i);
    let t = pos && Number.isFinite(pos.t) ? pos.t : s.ytTime;
    if (pos && pos.el && (pos.el.readyState < 1 || pos.el._deckResumePending)) {
      const saved = getResume(s.url);
      t = s._liveRestart ? s._liveRestart.t : saved && saved.t;
    }
    if (!Number.isFinite(t)) { const saved = getResume(s.url); t = saved && saved.t; }
    if (!Number.isFinite(t) || t < 0) return null;
    const previous = s._liveRestart;
    if (previous && previous.cleanup) previous.cleanup();
    // Buffering/unstarted YouTube states are not a request to stay paused.
    const paused = previous ? previous.paused : pos && pos.type === 'yt' ? !!(PB.yt[i] && PB.yt[i].state === 2) : !!(pos && pos.paused);
    const snap = { slot: s, url: s.url, id: s.parsed.id || s.parsed.video, t, paused: !!(s._dvrPaused || paused), oldEl: pos && pos.el, programTime: null };
    try {
      const date = pos && pos.el && pos.el._deckHls && pos.el._deckHls.playingDate;
      if (date && Number.isFinite(date.getTime())) snap.programTime = date.getTime();
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('177-live-restart:33', e); }
    s.parsed._resumeStart = Math.floor(t);
    setResume(s.url, t, s.label, pos && pos.dur, s.parsed);
    s._liveRestart = snap;
    return snap;
  }
  function deckRestoreLiveRestart(i, snap) {
    if (!snap || slots[i] !== snap.slot || slots[i].url !== snap.url || slots[i]._liveRestart !== snap) return;
    const s = snap.slot, media = pbMedia(i), frame = pbYtFrame(i);
    const valid = () => slots[i] === s && s.url === snap.url && (s.parsed.id || s.parsed.video) === snap.id && s._liveRestart === snap && (!media || screens[i].contains(media)) && (!frame || screens[i].contains(frame));
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      if (media) ['loadedmetadata', 'canplay', 'progress', 'loadeddata'].forEach(type => media.removeEventListener(type, restoreMedia));
      if (frame) { window.removeEventListener('message', restoreFrame); frame.removeEventListener('load', frameLoaded); }
      if (s._liveRestart === snap) delete s._liveRestart;
    };
    snap.cleanup = cleanup;
    function restoreMedia() {
      if (!valid()) { cleanup(); return; }
      try {
        let target = snap.t;
        if (snap.programTime != null) {
          const fragments = media._deckHls && media._deckHls.latestLevelDetails && media._deckHls.latestLevelDetails.fragments;
          const dated = (fragments || []).filter(f => f && Number.isFinite(f.programDateTime) && Number.isFinite(f.start));
          if (!dated.length) return;
          const frag = dated.find(f => snap.programTime >= f.programDateTime && snap.programTime < f.programDateTime + f.duration * 1000) || dated[0];
          target = frag.start + (snap.programTime - frag.programDateTime) / 1000;
        }
        if (media.seekable.length) {
          let nearest = null, distance = Infinity;
          for (let n = 0; n < media.seekable.length; n++) {
            const start = media.seekable.start(n), end = Math.max(start, media.seekable.end(n) - 0.05);
            const pick = Math.max(start, Math.min(end, target)), gap = Math.abs(pick - target);
            if (gap < distance) { nearest = pick; distance = gap; }
          }
          target = nearest;
        } else if (Number.isFinite(media.duration) && media.duration > 0) target = Math.max(0, Math.min(media.duration - 0.05, target));
        else return;
        media.currentTime = target;
        if (snap.paused) media.pause();
        else { const playing = media.play(); if (playing && playing.catch) playing.catch(() => {}); }
        cleanup();
        saveResumeForSlot(i, true);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('177-live-restart:77', e); }
    }
    function frameLoaded() { snap.loaded = true; }
    function restoreFrame(event) {
      if (!valid()) { cleanup(); return; }
      if (event.source !== frame.contentWindow || !snap.loaded) return;
      let data = event.data;
      try { if (typeof data === 'string') data = JSON.parse(data); } catch (e) { return; }
      if (!data || !['onReady', 'infoDelivery', 'initialDelivery', 'onStateChange'].includes(data.event)) return;
      const info = data.info && typeof data.info === 'object' ? data.info : null;
      if (snap.sent && info && Number.isFinite(info.currentTime) && Math.abs(info.currentTime - snap.t) <= 2) { cleanup(); return; }
      if (snap.sent) return;
      snap.sent = true;
      pbYtCmd(frame, 'seekTo', [snap.t, true]);
      pbYtCmd(frame, snap.paused ? 'pauseVideo' : 'playVideo');
    }
    // New iframe windows cannot deliver stale messages from the old player.
    // A src reload reuses its WindowProxy, so wait for that document's load.
    if (frame) {
      snap.loaded = frame !== snap.oldEl;
      frame.addEventListener('load', frameLoaded);
      window.addEventListener('message', restoreFrame);
      const src = new URL(frame.src); src.searchParams.set('start', String(Math.floor(snap.t)));
      if (frame.src !== src.href) { snap.loaded = false; frame.src = src.href; }
    }
    if (media) ['loadedmetadata', 'canplay', 'progress', 'loadeddata'].forEach(type => media.addEventListener(type, restoreMedia));
    timer = setTimeout(cleanup, 20000);
    if (media && media.readyState >= 1) restoreMedia();
    if (!media && !frame) cleanup();
  }
  function deckRefreshLivePlayer(original, self, args) {
    const snap = deckCaptureLiveRestart(args[0]);
    try {
      const result = original.apply(self, args);
      deckRestoreLiveRestart(args[0], snap);
      return result;
    } catch (error) {
      if (snap && snap.cleanup) snap.cleanup();
      else if (snap && snap.slot._liveRestart === snap) delete snap.slot._liveRestart;
      throw error;
    }
  }
  const __renderLiveRestart = renderSlot;
  renderSlot = function() { return deckRefreshLivePlayer(__renderLiveRestart, this, arguments); };
  const __rebuildLiveRestart = rebuildSlotMedia;
  rebuildSlotMedia = function() { return deckRefreshLivePlayer(__rebuildLiveRestart, this, arguments); };
  const __reloadLiveRestart = slotReload;
  slotReload = function() { return deckRefreshLivePlayer(__reloadLiveRestart, this, arguments); };
  const __saveLiveRestart = saveResumeForSlot;
  saveResumeForSlot = function(i) {
    if (slots[i] && slots[i]._liveRestart) return;
    return __saveLiveRestart.apply(this, arguments);
  };
