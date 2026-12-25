  // All swap/move entry points share one permutation of content and slot state.
  function deckSlotReorderAllowed(a, b) {
    if (!Number.isInteger(a) || !Number.isInteger(b) || a === b || a < 0 || b < 0 || a >= layoutCount || b >= layoutCount) {
      errorLine.textContent = 'Choose two different slots inside the current layout.';
      return false;
    }
    return true;
  }
  function deckRemapSlotStore(store, order) {
    const old = Object.assign({}, store);
    order.forEach((from, to) => {
      if (from === to) return;
      if (Object.prototype.hasOwnProperty.call(old, from)) store[to] = old[from];
      else delete store[to];
    });
  }
  function deckRestoreReorderedSlot(i, snap) {
    if (!snap || !snap.slot) return;
    const s = snap.slot;
    let timer, attempts = 0;
    const stop = () => { clearTimeout(timer); if (s._slotRestore === snap) delete s._slotRestore; };
    snap.cleanup = stop;
    s._slotRestore = snap;
    const tick = () => {
      if (slots[i] !== s || s._slotRestore !== snap || s.url !== snap.url || (s.parsed.id || s.parsed.video) !== snap.id) { stop(); return; }
      const p = pbPos(i);
      let ready = p && (p.type !== 'media' || (p.el.readyState >= 1 && !p.el._deckResumePending));
      if (p && p.type === 'yt') ready = !!PB.yt[i];
      if (ready || (!snap.seek && typeof dkTwFrame === 'function' && dkTwFrame(i) && TWS[i])) {
        if (snap.seek && !pbSeek(i, snap.t)) ready = false;
        if (ready || !snap.seek) {
          if (snap.paused != null) {
            const busy = GRP.busy; GRP.busy = true;
            try { dkSlotPlay(i, !snap.paused); } finally { GRP.busy = busy; }
          }
          deckReapplySlotMedia(i);
          stop(); return;
        }
      }
      if (++attempts < 200) timer = setTimeout(tick, 100);
      else stop();
    };
    timer = setTimeout(tick, 0);
  }
  function deckReorderSlots(order) {
    const changed = order.map((from, to) => from === to ? -1 : to).filter(i => i >= 0);
    if (!changed.length) return false;
    // Capture pipelines hold the original player's element/rectangle. Keep an
    // active recording and its unsaved replay buffer intact until the user stops.
    if ((deckRec.active && (deckRec.slot == null || changed.includes(deckRec.slot))) || (deckClip.on && changed.includes(deckClip.slot))) {
      errorLine.textContent = 'Stop the recording or save and stop its clip buffer before rearranging these slots.';
      return false;
    }
    // Storage may be full/disabled. Check the persistent mixer write before
    // tearing down any player, so a failed write cannot leave a partial swap.
    const audio = deckAudioSettings(); deckRemapSlotStore(audio, order);
    try { localStorage.setItem(AUDIO_KEY, JSON.stringify(audio)); }
    catch (e) { errorLine.textContent = 'Could not save slot audio settings. Free some app storage and try again.'; return false; }
    const previous = slots.slice(), inverse = [];
    order.forEach((from, to) => { inverse[from] = to; });
    const remap = i => Number.isInteger(i) && inverse[i] !== undefined ? inverse[i] : i;
    const active = remap(activeSlot), chat = remap(activeChatTab), theater = remap(DECK_SLOT_THEATER.slot);
    const lockedChat = (typeof deckChatLockSlot === 'function') ? deckChatLockSlot() : -1;
    // A crossfade owns an interval tied to its old slot number. Cancel it
    // without advancing the queue before that number is reused.
    if (typeof XF !== 'undefined' && XF.on && changed.includes(XF.on.slot)) xfEnd(XF.on, false);
    if (typeof PL !== 'undefined' && PL.rec) PL.rec.slot = remap(PL.rec.slot);
    const snapshots = {}, histories = {};
    changed.forEach(i => {
      const s = slots[i];
      if (s) {
        const pending = s._slotRestore;
        let p = null;
        try { p = pbPos(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-slot-reorder:73', e); }
        const sleeping = SLP.asleep[i];
        const live = typeof pbLive === 'function' && pbLive(i);
        // Loading media can report zero before its saved seek finishes.
        // Keep the video's persisted point when no current time is ready.
        const ready = p && (p.type !== 'media' || (p.el.readyState >= 1 && !p.el._deckResumePending));
        const saved = !pending && !sleeping && !live && !ready && typeof getResume === 'function' ? getResume(s.url) : null;
        snapshots[i] = pending ? Object.assign({}, pending) : {
          slot: s, url: s.url, id: s.parsed.id || s.parsed.video, t: sleeping ? sleeping.t : saved ? saved.t : ready ? p.t : null,
          dur: saved ? saved.dur : p && p.dur,
          paused: sleeping ? true : typeof dkSlotPaused === 'function' ? dkSlotPaused(i) : p && p.paused,
          seek: !live && !!(sleeping || saved || (ready && Number.isFinite(p.t)))
        };
        if (pending && pending.cleanup) pending.cleanup();
        if (snapshots[i].paused != null) s.userPaused = !!snapshots[i].paused;
        if (live && typeof deckCaptureLiveRestart === 'function') snapshots[i].live = deckCaptureLiveRestart(i);
        else if (s._liveRestart && s._liveRestart.cleanup) s._liveRestart.cleanup();
        saveResumeForSlot(i, true, snapshots[i]);
        s._slotReordering = true;
        if (snapshots[i].seek) s.parsed._resumeStart = Math.floor(snapshots[i].t);
      }
      try { if (DECK_LC[i]) histories[i] = { msgs: DECK_LC[i].msgs.slice(), ids: Object.assign({}, DECK_LC[i].ids) }; deckLcStop(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-slot-reorder:93', e); }
      deckAutoplayCancel(i);
      delete PB.fade[i]; delete PB.yt[i]; delete PB.sil[i];
      delete WD.slots[i]; delete TWS[i];
      if (s) delete s._ad;
      try { if (typeof adState !== 'undefined' && adState && adState.cur) delete adState.cur[i]; } catch (_e) { deckDebugCatch('182-slot-reorder', _e); }
      wdHideOffline(i);
      delete LAT.trim[i]; delete LAT.info[i]; delete LAT.cool[i]; delete GRP.last[i];
      destroySlotMedia(i);
      screens[i].replaceChildren();
    });
    deckSessionUserEdit();
    // Remap before rebuilding, so EQ/volume and sleep state are available to
    // the new players. Metadata (name, color, notes, quality, mute/solo, speed,
    // private container and sleep timer) already belongs to the slot object.
    [SLP.asleep, SLP.since, GRP.map, SH.region, SH.force, SH.peek, SH.ahead, DVR.st, deckViewStats, deckChatUnread, deckChatSeenT].forEach(store => deckRemapSlotStore(store, order));
    if (typeof deckHistStash !== 'undefined') deckRemapSlotStore(deckHistStash, order);
    if (typeof deckNormBase !== 'undefined') deckRemapSlotStore(deckNormBase, order);
    if (typeof CP !== 'undefined') deckRemapSlotStore(CP.room, order);
    if (typeof deckReplaySeenAt !== 'undefined' && deckReplaySeenAt) {
      const nextSeen = {};
      Object.keys(deckReplaySeenAt).forEach((k) => {
        const bar = k.indexOf('|');
        if (bar > 0) {
          const oldSlot = Number(k.slice(0, bar));
          if (Number.isInteger(oldSlot) && oldSlot >= 0) {
            const mapped = remap(oldSlot);
            if (mapped >= 0) nextSeen[mapped + k.slice(bar)] = deckReplaySeenAt[k];
            return;
          }
        }
        nextSeen[k] = deckReplaySeenAt[k];
      });
      Object.keys(deckReplaySeenAt).forEach(k => delete deckReplaySeenAt[k]);
      Object.assign(deckReplaySeenAt, nextSeen);
    }
    if (window.DeckNativeEngine && typeof window.DeckNativeEngine.stopChanged === 'function') {
      try { window.DeckNativeEngine.stopChanged(changed); } catch (_) {}
    }
    if (typeof deckShieldRemapSlots === 'function') deckShieldRemapSlots(order);
    order.forEach((from, to) => { slots[to] = previous[from]; });
    if (typeof lockedChat === 'number' && lockedChat >= 0 && typeof deckChatSetLock === 'function') {
      const newLocked = remap(lockedChat);
      deckChatSetLock(newLocked >= 0 && slots[newLocked] && (typeof chatable !== 'function' || chatable(slots[newLocked])) ? newLocked : -1);
    }
    slots.forEach(s => { if (s && Number.isInteger(s.audioFrom)) s.audioFrom = remap(s.audioFrom); });
    AF.gen++; clearTimeout(AF.timer); AF.focus = remap(AF.focus); AF.pending = null;
    activeChatTab = chat;
    DECK_SLOT_THEATER.slot = theater;
    changed.forEach(i => {
      const s = slots[i], snap = snapshots[order[i]];
      try {
        if (SLP.asleep[i] && s) slpSleep(i, SLP.asleep[i].t);
        else renderSlot(i);
      } catch (e) {
        try { wdMarkProblem(i, 'error', 'Player could not reconnect after rearranging. Retry this slot.'); } catch (err) { if (typeof deckWarn === 'function') deckWarn('182-slot-reorder:121', err); }
      } finally { if (s) delete s._slotReordering; }
      try { delete vodChatState[i]; } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-slot-reorder:123', e); }
      if (histories[order[i]] && s) {
        try { deckLiveChatEnsure(i); const st = DECK_LC[i]; if (st) { st.msgs = histories[order[i]].msgs; st.ids = histories[order[i]].ids; } } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-slot-reorder:125', e); }
      }
      if (s && !SLP.asleep[i]) {
        if (snap && snap.live) deckRestoreLiveRestart(i, snap.live);
        else deckRestoreReorderedSlot(i, snap);
      }
      try { if (typeof wdAdTick === 'function') wdAdTick(i); } catch (_e) { deckDebugCatch('182-slot-reorder', _e); }
      try { if (typeof pbPaintPills === 'function') pbPaintPills(i); } catch (_e) { deckDebugCatch('182-slot-reorder', _e); }
    });
    setActiveSlot(active);
    activeChatTab = chat;
    if (theater >= 0) deckSetSlotTheater(theater, true);
    applyAudioStates();
    // Unmoved slots can still point at an analyser that was just replaced.
    for (let i = 0; i < MAX_SLOTS; i++) { try { deckApplySlotAudio(i); } catch (e) { if (typeof deckWarn === 'function') deckWarn('182-slot-reorder:137', e); } }
    grpSave();
    refreshChats(); updateStatus(); updateSlotPicker(); updateSlotChrome();
    persistLayoutCrash(); deckPushState(true);
    return true;
  }
