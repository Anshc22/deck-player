  // Selected playback upgrades 001 / 003 / 004 / 006 / 009.
  const PT = window.DeckPlaybackTools;
  const PT_STATE = new WeakMap();
  const PT_PLAYLIST_KEY = 'deck_playlist_playback_v1';
  let ptView = null;
  // Last tab and time format per slot; the global format seeds new slots.
  const PT_SLOT_KEY = 'deck_playback_tools_slot_v1';
  const ptRead = (key) => { try { const v = JSON.parse(localStorage.getItem(key) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } };
  const ptWrite = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  const ptText = (tag, text, cls) => { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; return el; };
  function ptSlotMem(i, patch) {
    const all = ptRead(PT_SLOT_KEY), cur = all[i] && typeof all[i] === 'object' ? all[i] : {};
    if (!patch) return cur;
    all[i] = { ...cur, ...patch }; ptWrite(PT_SLOT_KEY, all); return all[i];
  }
  function ptState(i) {
    const s = slots[i];
    if (!s) return null;
    let state = PT_STATE.get(s);
    if (!state) { state = { trail: new PT.SeekTrail(), last: null, expected: 0, arm: null, gesture: null, frameT: null }; PT_STATE.set(s, state); }
    return state;
  }
  const ptRawSeek = pbSeek;
  // Automatic loops, resume and sponsor skips do not become user history.
  pbSeek = function(i, t) {
    const state = ptState(i); if (state) { state.expected = Date.now() + 1500; state.arm = null; }
    return ptRawSeek.apply(this, arguments);
  };
  function ptSeek(i, target, options) {
    options = options || {};
    const p = pbPos(i), state = ptState(i), s = slots[i];
    if (!p || !state || !Number.isFinite(+target)) return false;
    const t = PT.clampTime(+target, p.dur);
    if (t == null) return false;
    const before = p.t;
    state.expected = Date.now() + 1500; state.arm = null; state.gesture = null;
    if (!ptRawSeek(i, t)) { state.expected = 0; return false; }
    if (options.history !== false) state.trail.record(before, t, options.label || 'Seek');
    if (!options.frame) state.frameT = null;
    state.last = t;
    if (options.pause) {
      s.userPaused = true;
      if (p.type === 'media') p.el.pause();
      else if (p.type === 'yt') { pbYtCmd(p.el, 'pauseVideo'); if (PB.yt[i]) PB.yt[i].state = 2; }
      else if (p.type === 'tw' && p.el.pause) p.el.pause();
      else if (p.type === 'page') Promise.resolve(p.el.executeJavaScript('(() => { const v = document.querySelector("#movie_player video"); if (v) v.pause(); })()')).catch(() => {});
    }
    ptRefresh();
    return true;
  }
  const ptOldSeekSlot = deckSeekSlot;
  deckSeekSlot = function(i, sec) {
    if (deckSecondaryAll() || !pbPos(i)) return ptOldSeekSlot.apply(this, arguments);
    return ptSeek(i, +sec, { label: 'Chapter / timestamp' });
  };
  const ptOldSeekActive = deckSeekActive;
  deckSeekActive = function(delta) {
    const p = pbPos(activeSlot);
    if (!p) return ptOldSeekActive.apply(this, arguments);
    const amount = Math.abs(+delta) || appSettings.seekSeconds || 10;
    return ptSeek(activeSlot, p.t + (delta < 0 ? -amount : amount), { label: 'Jump' });
  };
  function ptHistory(i, dir) {
    const state = ptState(i), p = pbPos(i);
    const move = state && p && state.trail.target(dir, p.t);
    if (!move) { pbFlash(dir < 0 ? 'No seek to undo in this slot.' : 'No seek to redo in this slot.'); return false; }
    if (!ptSeek(i, move.value, { history: false })) return false;
    state.trail.commit(move); ptRefresh();
    pbFlash((dir < 0 ? 'Undid' : 'Redid') + ' seek · ' + PT.timecode(move.value));
    return true;
  }
  function ptArm(i, held) {
    const p = pbPos(i), state = ptState(i);
    if (!p || !state || p.type !== 'media') return;
    state.expected = 0; state.last = p.t;
    state.arm = { from: p.t, until: Date.now() + 2000, held: !!held };
  }
  function ptCommitGesture(i) {
    const state = ptState(i), p = pbPos(i);
    if (!state || !state.gesture || !p || (state.arm && state.arm.held)) return;
    state.trail.record(state.gesture.from, p.t, 'Player controls');
    state.last = p.t; state.gesture = null; state.arm = null; ptRefresh();
  }
  window.addEventListener('pointerdown', e => {
    if (e.target.closest('.pt-panel')) return;
    const fr = e.target.closest('.screen-frame[data-slot]'); if (fr) ptArm(+fr.dataset.slot, true);
  }, true);
  window.addEventListener('pointerup', () => {
    for (let i = 0; i < MAX_SLOTS; i++) { const state = slots[i] && PT_STATE.get(slots[i]); if (state && state.arm) { state.arm.held = false; ptCommitGesture(i); } }
  }, true);
  window.addEventListener('keydown', e => {
    if (typeof e.target?.closest === 'function' && e.target.closest('input,textarea,select,[contenteditable="true"],.pt-panel')) return;
    ptCommitGesture(activeSlot);
    ptArm(activeSlot, false);
  }, true);
  document.addEventListener('seeking', e => {
    if (!e.target.matches || !e.target.matches('.nv-main')) return;
    const i = pbSlotOfEl(e.target), state = ptState(i);
    if (!state || state.expected > Date.now() || !state.arm || (!state.arm.held && state.arm.until < Date.now())) return;
    if (!state.gesture) state.gesture = { from: state.arm.from };
  }, true);
  document.addEventListener('seeked', e => { if (e.target.matches && e.target.matches('.nv-main')) ptCommitGesture(pbSlotOfEl(e.target)); }, true);
  document.addEventListener('timeupdate', e => {
    if (!e.target.matches || !e.target.matches('.nv-main') || e.target.seeking) return;
    const i = pbSlotOfEl(e.target), state = ptState(i); if (state) state.last = e.target.currentTime;
    if (ptView && ptView.i === i) ptRefresh();
  }, true);

  function ptStep(i, dir, count) {
    const p = pbPos(i), state = ptState(i);
    if (!p || !state || (pbLive(i) && !pbMedia(i))) { pbFlash('Frame inspection needs a seekable video.'); return false; }
    const m = pbMedia(i);
    if (m && (m.tagName !== 'VIDEO' || (m._deckInfo && m._deckInfo.audioOnly) || (!m.videoWidth && m.readyState >= 2))) { pbFlash('Audio files have no video frames.'); return false; }
    const info = PT.fpsInfo(m);
    const base = p.type !== 'media' && state.frameT != null && Date.now() - (state.frameAt || 0) < 6000 ? state.frameT : p.t;
    const t = PT.frameTarget(base, dir, count || 1, info.fps, p.dur);
    if (!ptSeek(i, t, { label: 'Frame step', pause: true, frame: true })) return false;
    state.frameT = t; state.frameAt = Date.now();
    pbFlash('Frame ' + PT.frameAt(t, info.fps) + ' · ' + PT.timecode(t) + ' · ' + info.fps.toFixed(2).replace(/0+$/, '').replace(/\.$/, '') + ' fps (' + info.source + ')' + (dir < 0 ? ' · decoding from an earlier keyframe' : ''));
    return true;
  }
  pbFps = function(m) { return PT.fpsInfo(m).fps; };
  pbStepFrame = function(i, dir) { return ptStep(i, dir, 1); };
  deckStepFrame = function(i, dir) { return ptStep(i, dir, 1); };
  deckStepAny = function(i, dir, count) { return ptStep(i, dir, count); };
  plFrame = function(v) { return ptStep(plSlotOf(v), 1, 1); };
  plJump = function(v) { return ptOpen(plSlotOf(v), 'seek'); };

  // Sources are ordered explicitly. A single-field reset removes only that
  // override; applying inherited values must never teach a new item default.
  function ptPlaylist(i) {
    const s = slots[i]; if (!s) return null;
    if (s._playbackPlaylist && Object.hasOwn(deckPlaylists, s._playbackPlaylist)) return s._playbackPlaylist;
    const q = ytQueue[ytQueueIndex];
    return q && q.playbackPlaylist && Object.hasOwn(deckPlaylists, q.playbackPlaylist) && deckQueueItemMatchesSlot(q, s) ? q.playbackPlaylist : null;
  }
  function ptLayers(i) {
    const s = slots[i]; if (!s) return [];
    const local = String(s.parsed && s.parsed.kind || '').startsWith('local');
    const next = deckUpNextPrefs(), plat = deckUpNextPlat(s.parsed && s.parsed.kind);
    const layers = [{ source: 'App', key: 'app', values: { speed: (local ? appSettings.speedLocal : appSettings.speedYoutube) || 1, volume: 100, muted: false, quality: 'auto', cc: false, zoom: { mode: 'fit', z: 1, x: 0, y: 0 }, autoNext: next.def !== false } }];
    const mixer = deckAudioSettings()[i];
    if (mixer && typeof mixer.vol === 'number') layers.push({ source: 'Slot mixer', key: String(i), values: { volume: mixer.vol } });
    const profiles = deckSpdProfiles(), category = deckSpdCat(s.url, s.parsed && s.parsed.kind);
    if (profiles.on && profiles[category] > 0 && layers[0].values.speed === 1 && profiles[category] !== 1) layers.push({ source: 'App listening profile', key: category, values: { speed: profiles[category] } });
    const speeds = spdAll(), platform = spdPlat(i), values = {};
    if (spdApplies(i) && platform && Number.isFinite(speeds.plat[platform])) values.speed = speeds.plat[platform];
    if (next.plat && typeof next.plat[plat] === 'boolean') values.autoNext = next.plat[plat];
    const defQ = typeof deckDefaultQualityFor === 'function' ? deckDefaultQualityFor(plat) : 'auto';
    if (defQ && defQ !== 'auto') values.quality = defQ;
    layers.push({ source: 'Platform', key: platform || plat, values });
    const learned = cprefOn() ? cprefGet(s.url) : null, channel = spdChan(i), manualKey = deckCpKey(s.url), manual = manualKey && deckCpGet(manualKey);
    if (learned) layers.push({ source: 'Channel', key: learned.key, values: PT.clean(learned) });
    if (spdApplies(i) && channel && speeds.chan[channel.key]) layers.push({ source: 'Channel', key: channel.key, values: { speed: speeds.chan[channel.key].v } });
    if (manual) layers.push({ source: 'Channel preset', key: manualKey, values: { volume: manual.vol, muted: manual.muted } });
    const name = ptPlaylist(i), lists = ptRead(PT_PLAYLIST_KEY);
    if (name && lists[name]) layers.push({ source: 'Playlist', key: name, values: lists[name] });
    // YouTube DVR defaults to 1x; an explicit per-video choice wins below.
    if (pbLive(i) && pbIsYT(i)) layers.push({ source: 'Live playback', key: 'live', values: { speed: 1 } });
    if (imemOn()) {
      const legacySpeed = ptRead('deck_speed_mem_v1')[deckCanonUrl(s.url)];
      const legacyVolume = ptRead('deck_volmem_v1')[deckVolMemKey(i)];
      layers.push({ source: 'Item (saved controls)', key: imemKey(s.url), values: { speed: legacySpeed, volume: typeof legacyVolume === 'number' ? legacyVolume : undefined } });
      const mem = imemGet(s.url);
      if (mem) layers.push({ source: 'Item', key: imemKey(s.url), values: mem });
    }
    if (s._playbackSession) layers.push({ source: 'Workspace / restore', key: 'session', values: s._playbackSession });
    if (pbLive(i) && !pbIsYT(i)) layers.push({ source: 'Live playback', key: 'live', values: { speed: 1 } });
    return layers;
  }
  function ptResolve(i, current) {
    const layers = ptLayers(i), base = PT.resolve(layers), s = slots[i];
    if (current !== false && s && s._ptApplied && !s._defaultsApplying) {
      const now = PT.clean(s), changed = {};
      for (const field of PT.fields) if (Object.hasOwn(now, field) && base[field] && JSON.stringify(now[field]) !== JSON.stringify(base[field].value)) changed[field] = now[field];
      if (Object.keys(changed).length) return PT.resolve([...layers, { source: 'Current slot', key: 'current', values: changed }]);
    }
    return base;
  }
  function ptApply(i) {
    // Browsing panels mirror slots for remote controls. They own no player;
    // applying defaults to that mirror can rebuild a hidden decoder.
    if (DECK25_SECONDARY && ['panel', 'control'].includes(deckSecondaryMode())) return false;
    const s = slots[i]; if (!s) return false;
    const resolved = ptResolve(i, false), oldQuality = s.quality, oldCc = !!s.cc;
    const oldLoading = IMEM_LOADING[i];
    s._defaultsApplying = true; IMEM_LOADING[i] = true;
    try {
      for (const [key, rec] of Object.entries(resolved)) {
        if (key === 'autoNext' && ['App', 'Platform'].includes(rec.source)) delete s.autoNext;
        else s[key] = typeof rec.value === 'object' ? { ...rec.value } : rec.value;
      }
      applySlotSpeed(i); applySlotVolume(i); applyAudioStates();
      // Mute application can return early when its boolean is unchanged.
      // Volume inheritance must still reach an already attached native graph.
      deckApplySlotAudio(i);
      if ((oldQuality !== s.quality || oldCc !== s.cc) && screens[i] && screens[i].firstElementChild) rebuildSlotMedia(i);
      if (typeof deckApplyZoom === 'function') deckApplyZoom(i);
      s._imemBase = JSON.stringify(imemSnap(s));
      s._ptApplied = true;
    } finally { s._defaultsApplying = false; if (oldLoading) IMEM_LOADING[i] = oldLoading; else delete IMEM_LOADING[i]; }
    ptRefresh(true); return true;
  }
  function ptReset(i, field) {
    if (!PT.fields.includes(field) || !slots[i]) return false;
    const s = slots[i], resolved = ptResolve(i), rec = resolved[field];
    if (!rec || rec.source === 'App' || rec.source === 'Live playback') return false;
    if (rec.source === 'Current slot') delete s[field];
    else if (rec.source === 'Workspace / restore') delete s._playbackSession[field];
    else if (rec.source.startsWith('Item')) {
      const all = imemAll(), key = imemKey(s.url), item = { ...(all[key] || {}) }; delete item[field];
      if (PT.fields.some(k => Object.hasOwn(item, k))) all[key] = item; else delete all[key];
      imemSave(all);
      if (field === 'speed') { const old = ptRead('deck_speed_mem_v1'); delete old[deckCanonUrl(s.url)]; ptWrite('deck_speed_mem_v1', old); }
      if (field === 'volume') { const old = ptRead('deck_volmem_v1'); delete old[deckVolMemKey(i)]; ptWrite('deck_volmem_v1', old); }
    } else if (rec.source === 'Slot mixer') { const all = deckAudioSettings(); if (all[i]) delete all[i].vol; localStorage.setItem(AUDIO_KEY, JSON.stringify(all)); }
    else if (rec.source === 'Playlist') { const all = ptRead(PT_PLAYLIST_KEY); delete all[rec.key][field]; ptWrite(PT_PLAYLIST_KEY, all); }
    else if (rec.source === 'Channel preset') { const all = deckCpAll(); delete all[rec.key][field === 'volume' ? 'vol' : field]; localStorage.setItem('deck_chan_preset_v1', JSON.stringify(all)); }
    else if (rec.source === 'Channel') {
      if (field === 'speed') { const all = spdAll(); delete all.chan[rec.key]; spdSave(all); }
      else { const all = cprefAll(); if (all[rec.key]) delete all[rec.key][field]; cprefSave(all); }
    } else if (rec.source === 'Platform') {
      if (field === 'speed') { const all = spdAll(); delete all.plat[rec.key]; spdSave(all); }
      else if (field === 'autoNext') { const p = deckUpNextPrefs(); if (p.plat) delete p.plat[rec.key]; localStorage.setItem('deck_upnext_v1', JSON.stringify(p)); }
      else if (field === 'quality') {
        const kMap = { youtube: 'defaultQualityYoutube', twitch: 'defaultQualityTwitch', kick: 'defaultQualityKick' };
        const sk = kMap[rec.key];
        if (sk && appSettings) {
          appSettings[sk] = 'auto';
          try { window.deck && window.deck.saveSettings && window.deck.saveSettings({ [sk]: 'auto' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('222-playback-tools:ptReset-q', e); }
        }
      }
    } else if (rec.source === 'App listening profile') { const p = deckSpdProfiles(); p[rec.key] = 1; ptWrite('deck_speed_profiles_v1', p); }
    return ptApply(i);
  }
  function ptSavePlaylist(i, name, fields) {
    if (!name || !Object.hasOwn(deckPlaylists, name) || !slots[i]) return false;
    const resolved = ptResolve(i), all = ptRead(PT_PLAYLIST_KEY), values = { ...(all[name] || {}) };
    for (const field of fields) if (PT.fields.includes(field) && resolved[field]) values[field] = resolved[field].value;
    all[name] = PT.clean(values); ptWrite(PT_PLAYLIST_KEY, all); ptRefresh(true); return true;
  }
  deckHook('loadUrl', '222-playback-defaults', async function(next, args) {
    const i = typeof args[1] === 'number' ? Math.max(0, Math.min(MAX_SLOTS - 1, args[1])) : activeSlot;
    const pending = PT.clean(pendingSlotFlagsMap[i]);
    const result = await next(args);
    const s = slots[i];
    if (!s || s.url !== args[0] || (typeof deckSessionRequestCurrent === 'function' && !deckSessionRequestCurrent(args[2]))) return result;
    s._playbackSession = pending;
    const q = ytQueue[ytQueueIndex], context = args[2] && args[2].playbackPlaylist;
    s._playbackPlaylist = context || (q && q.playbackPlaylist && deckQueueItemMatchesSlot(q, s) ? q.playbackPlaylist : null);
    ptApply(i); return result;
  }, { order: deckWrapperOrder() });
  window.addEventListener('deck-media-info', event => {
    if (DECK25_SECONDARY && ['panel', 'control'].includes(deckSecondaryMode())) return;
    const urls = event.detail?.urls || [];
    for (let i = 0; i < layoutCount; i++) {
      const s = slots[i];
      if (s && urls.some(url => deckVinfoKey(url) === deckVinfoKey(s.url)) && s._imemBase === JSON.stringify(imemSnap(s))) ptApply(i);
    }
  });
  deckSettingsOnCommit(document.getElementById('settingsSave'), () => { for (let i = 0; i < layoutCount; i++) if (slots[i]) ptApply(i); });

  function ptFileMode() { const value = pbGet('deck_file_transition', 'seamless'); return ['off', 'seamless', 'crossfade'].includes(value) ? value : 'seamless'; }
  function ptFileCandidate() {
    const queuedSlot = plQueueSlot(), queued = plNext();
    if (queuedSlot >= 0) {
      if(typeof fxSegmentRule==='function'&&fxSegmentRule(ytQueue[ytQueueIndex]))return null;
      const name = deckPlQueueSig(), rule = name ? deckPlAutoRule(name) : null;
      // The ordinary autoplay path owns shuffled/repeated playlists and
      // queue completion. Never guess a different destination for a fade.
      if (!queued || DW.cancelled.get(queuedSlot) === slots[queuedSlot]?.url || rule?.repeatOne || rule?.shuffle) return null;
      return { slot: queuedSlot, item: queued, folder: false };
    }
    const order = [activeSlot, ...Array.from({ length: layoutCount }, (_, i) => i).filter(i => i !== activeSlot)];
    for (const i of order) {
      const v = pbMedia(i), s = slots[i];
      if (!v || !v._plFile || !s || (plCfg().autoNext === false && plCfg().loop !== 'folder') || DW.cancelled.get(i) === s.url) continue;
      if (!v._plSibs) {
        if (!v._ptSiblingsPending && Date.now() - (v._ptSiblingsAt || 0) > 10000) {
          v._ptSiblingsPending = true; v._ptSiblingsAt = Date.now();
          Promise.resolve(plSiblings(v)).catch(() => {}).finally(() => { v._ptSiblingsPending = false; });
        }
        continue;
      }
      const siblings = v._plSibs;
      if (siblings.index < 0 || !siblings.files.length) continue;
      let index = siblings.index + 1;
      if (index >= siblings.files.length) { if (plCfg().loop !== 'folder') continue; index = 0; }
      const file = siblings.files[index]; if (file === v._plFile) continue;
      if (!v._ptFolderNext || v._ptFolderNext.file !== file) v._ptFolderNext = { file, item: { url: pathToFileUrl(file), label: plBase(file), kind: 'local-direct' } };
      return { slot: i, item: v._ptFolderNext.item, folder: true };
    }
    return null;
  }
  function ptFilePreloadAllowed(i, item) {
    const local = !!pbMedia(i)?._plFile || /^file:\/\//i.test(item.url || '');
    return !local || ptFileMode() !== 'off';
  }
  function ptFileFadeSeconds(i, item) {
    if (plQueueSlot() === i && typeof dwNextIndex === 'function' && dwNextIndex(ytQueueIndex) !== ytQueueIndex + 1) return 0;
    const noFade = ptRead('deck_file_separate_v1');
    const separate = url => !!url && (noFade[deckCanonUrl(url)] === true || !!dmGetMeta(url)?.feed || /podcast/i.test((parseUrl(url) || {}).kind || ''));
    if (separate(slots[i]?.url) || separate(item.url)) return 0;
    const media = pbMedia(i), local = !!media?._plFile || /^file:\/\//i.test(item.url || '');
    if (!local) return xfSecs();
    if (PL.rec?.folder) return 0;
    return PT.transitionSeconds(ptFileMode(), xfSecs(), !!media?._deckInfo?.audioOnly, !!PL.rec?.info?.audioOnly);
  }
  deckSettingsSelect({ id: 'setFileTransitions', key: 'deck_file_transition', def: 'seamless', section: 'Playback', label: 'Compatible file transitions', hint: 'Pre-open directly playable files. Seamless keeps each item separate; Crossfade overlaps only known audio-only queue items when a crossfade duration is set.', options: [['off', 'Off'], ['seamless', 'Seamless, no overlap'], ['crossfade', 'Crossfade audio queue items']], onChange: () => { if (XF.on) xfEnd(XF.on, false); plDrop(); } });
  deckPaletteExtra.push({ label: 'Compatible file transitions: seamless (no overlap)', run: () => { pbPut('deck_file_transition', 'seamless'); if (XF.on) xfEnd(XF.on, false); plDrop(); pbFlash('Compatible files pre-open without overlapping.'); }, hay: 'gapless preload queue folder transition' });

  function ptClose() {
    const view = ptView; if (!view) return;
    ptView = null; view.abort.abort(); clearTimeout(view.stripTimer);
    if (view.resize) view.resize.disconnect();
    if (view.frameCallback && view.media && view.media.cancelVideoFrameCallback) view.media.cancelVideoFrameCallback(view.frameCallback);
    view.el.remove();
    if (view.returnFocus && view.returnFocus.isConnected) view.returnFocus.focus({ preventScroll: true });
  }
  function ptValid(view) { return !!(view && ptView === view && slots[view.i] === view.slot && view.el.isConnected && (!view.media || screens[view.i].contains(view.media))); }
  function ptPlace(view) {
    if (!ptValid(view)) return;
    const floating = frames[view.i].clientHeight < 380;
    if (floating === view.el.classList.contains('pt-panel-floating')) return;
    const focused = view.el.contains(document.activeElement) ? document.activeElement : null;
    view.el.classList.toggle('pt-panel-floating', floating); (floating ? document.body : frames[view.i]).append(view.el);
    if (focused) focused.focus({ preventScroll: true });
  }
  deckHookAfter('applyLayout', '222-playback-tools', () => { ptPlace(ptView); }, { order: 40 });
  window.addEventListener('resize', () => ptPlace(ptView));
  function ptValue(field, value) {
    if (field === 'speed') return (+value).toFixed(2) + '×';
    if (field === 'volume') return value + '%';
    if (typeof value === 'boolean') return value ? 'On' : 'Off';
    if (field === 'zoom') return (value.mode || 'fit') + ' · ' + (value.z || 1).toFixed(2) + '×';
    return String(value);
  }
  function ptRefresh(force) {
    const view = ptView; if (!view) return;
    if (!ptValid(view)) { ptClose(); return; }
    const p = pbPos(view.i), state = ptState(view.i);
    view.el.querySelector('[data-pt="undo"]').disabled = !state.trail.canUndo;
    view.el.querySelector('[data-pt="redo"]').disabled = !state.trail.canRedo;
    const history=view.el.querySelector('[data-pt="history"]');
    if(history){const signature=JSON.stringify([state.trail.entries,state.trail.cursor]);if(history.dataset.signature!==signature){history.dataset.signature=signature;history.replaceChildren();const entries=state.trail.entries;const summary=document.createElement('summary');summary.textContent='Seek history · '+state.trail.cursor+' of '+entries.length+' applied';history.append(summary);const list=document.createElement('ol');for(const [index,entry]of entries.entries()){const row=document.createElement('li');row.textContent=(index>=state.trail.cursor?'Undone · ':'')+entry.label+' · '+PT.timecode(entry.from)+' → '+PT.timecode(entry.to);list.append(row);}if(!entries.length){const p=document.createElement('p');p.textContent='Jumps, chapter changes and scrub gestures appear here for this slot. Automatic resume and loops are excluded.';history.append(p);}else history.append(list);}}
    const fmt = view.el.querySelector('[data-pt="format"]').value, info = PT.fpsInfo(view.media);
    view.el.querySelector('[data-pt="position"]').textContent = p ? PT.timecode(p.t, fmt, info.fps) : 'Position unavailable';
    const hasFrames = !!(view.media && view.media.tagName === 'VIDEO' && view.media.videoWidth);
    view.el.querySelector('[data-pt="frame"]').textContent = hasFrames && p ? (info.estimated?'Estimated frame ':'Frame ') + PT.frameAt(view.presented != null && Math.abs(view.presented - p.t) < 1 / info.fps ? view.presented : p.t, info.fps) + ' · ' + info.fps.toFixed(2).replace(/0+$/, '').replace(/\.$/, '') + ' fps (' + info.source + ')' : 'Exact frame inspection is unavailable on this source.';
    view.el.querySelectorAll('[data-pt-step]').forEach(b => { b.disabled = !p || (!hasFrames && p.type === 'media'); });
    // Position can update per frame; large preference stores only need a
    // refresh while their pane is visible, or after an explicit change.
    if (view.defaultsSignature && force !== true && (view.el.querySelector('[data-pt-pane="defaults"]').hidden || Date.now() - (view.defaultsAt || 0) < 1000)) return;
    view.defaultsAt = Date.now();
    const resolved = ptResolve(view.i), signature = JSON.stringify(resolved);
    if (view.defaultsSignature === signature) return;
    view.defaultsSignature = signature;
    const activeReset = document.activeElement?.dataset.ptReset;
    const rows = view.el.querySelector('[data-pt="defaults"]'); rows.replaceChildren();
    const labels = { speed: 'Speed', volume: 'Slot volume', muted: 'Slot mute', quality: 'Quality', cc: 'Player captions', zoom: 'Picture fit', autoNext: 'Up next' };
    for (const [field, rec] of Object.entries(resolved)) {
      const row = ptText('div', '', 'pt-default-row');
      const label = ptText('div', ''); label.append(ptText('strong', labels[field]), ptText('div', ptValue(field, rec.value), 'pt-effective'));
      const chain = document.createElement('details'); chain.append(ptText('summary', rec.source), ptText('p', rec.chain.map(r => r.source + ': ' + ptValue(field, r.value)).join(' → ')));
      const button = ptText('button', 'Use inherited'); button.type = 'button'; button.dataset.ptReset = field;
      button.disabled = rec.source === 'App' || rec.source === 'Live playback';
      button.title = rec.source.startsWith('Item') || rec.source === 'Workspace / restore' ? 'Remove only this setting override' : 'Clear this ' + rec.source.toLowerCase() + ' default for every item that inherits it';
      button.addEventListener('click', () => ptReset(view.i, field)); row.append(label, chain, button); rows.append(row);
    }
    if (activeReset) view.el.querySelector('[data-pt-reset="' + activeReset + '"]:not(:disabled)')?.focus({ preventScroll: true });
  }
  function ptTarget(view, value, coarse) {
    if (!ptValid(view)) return;
    const p = pbPos(view.i), t = p && PT.clampTime(+value, p.dur); if (t == null) return;
    view.target = t; view.targetAt = Date.now();
    if (typeof fxReplayPreviewPaint === 'function') fxReplayPreviewPaint(view.i, t, view.el.querySelector('[data-pt-pane="seek"]'));
    const q = sel => view.el.querySelector('[data-pt="' + sel + '"]');
    if (document.activeElement !== q('target')) q('target').value = t.toFixed(3);
    q('coarse').value = String(t); q('targetText').textContent = 'Jump to ' + PT.timecode(t);
    if (coarse || t < +q('fine').min || t > +q('fine').max) { const window = PT.fineWindow(t, p.dur,Number(q('span')?.value)||10); q('fine').min = String(window.lo); q('fine').max = String(window.hi); q('fineLabel').textContent = 'Fine seek · ' + PT.timecode(window.lo) + ' to ' + PT.timecode(window.hi); }
    q('fine').value = String(t);
    const pv = view.media && view.media.closest('.nv-wrap')?.querySelector('.nv-hidden-pv');
    if (pv && pv.readyState >= 1 && Math.abs(pv.currentTime - t) > 0.005) { try { pv.currentTime = t; } catch (e) {} }
    ptStripMark(view); ptStripQueue(view);
  }
  // Frames across the fine-seek window, captured one at a time on the hidden
  // preview player whenever the user pauses scrubbing for a moment.
  const PT_STRIP = 8;
  const ptStripStamp = t => fmtTime(Math.floor(t)) + '.' + Math.floor((t % 1) * 10);
  function ptPvSeek(pv, t) {
    return new Promise(resolve => {
      let timer = 0;
      const done = ok => { clearTimeout(timer); pv.removeEventListener('seeked', on); resolve(ok); };
      const on = () => done(Math.abs(pv.currentTime - t) < 0.05);
      timer = setTimeout(() => done(false), 2500);
      pv.addEventListener('seeked', on);
      try { pv.currentTime = t; } catch (e) { done(false); }
    });
  }
  function ptStripMark(view) {
    let best = null;
    view.el.querySelectorAll('[data-pt="strip"] button').forEach(b => { const d = Math.abs(+b.dataset.t - view.target); b.setAttribute('aria-pressed', 'false'); if (!best || d < best.d) best = { b, d }; });
    if (best) best.b.setAttribute('aria-pressed', 'true');
  }
  function ptStripQueue(view) { clearTimeout(view.stripTimer); view.stripTimer = setTimeout(() => ptStrip(view), 400); }
  async function ptStrip(view) {
    const pv = view.pv, strip = view.el.querySelector('[data-pt="strip"]'), fine = view.el.querySelector('[data-pt="fine"]');
    const lo = +fine.min, hi = +fine.max, sig = lo + ':' + hi;
    if (!ptValid(view) || view.rangePointer != null || !pv || pv.readyState < 1 || !pv.videoWidth || !(hi > lo) || view.stripSig === sig) return;
    view.stripSig = sig;
    const job = view.stripJob = {}, cells = [];
    strip.replaceChildren(); strip.hidden = false;
    for (let k = 0; k < PT_STRIP; k++) {
      const t = lo + (k + 0.5) * (hi - lo) / PT_STRIP, b = ptText('button', ''), c = document.createElement('canvas');
      b.type = 'button'; b.dataset.t = String(t); b.setAttribute('aria-label', 'Preview frame at ' + PT.timecode(t)); b.title = 'Preview ' + PT.timecode(t);
      c.width = 96; c.height = 54; b.append(c, ptText('span', ptStripStamp(t)));
      b.addEventListener('click', () => ptTarget(view, t, false));
      strip.append(b); cells.push({ t, c });
    }
    ptStripMark(view);
    const live = () => ptValid(view) && view.stripJob === job;
    for (const cell of cells) {
      for (let tries = 0; tries < 3; tries++) {
        while (live() && (view.rangePointer != null || Date.now() - (view.targetAt || 0) < 350)) await new Promise(r => setTimeout(r, 120));
        if (!live()) return;
        if (!await ptPvSeek(pv, cell.t)) continue;
        if (!live()) return;
        try { cell.c.getContext('2d').drawImage(pv, 0, 0, 96, 54); } catch (e) { strip.hidden = true; return; }
        break;
      }
    }
    // Return the preview player to the chosen target for the large preview.
    if (live()) { try { pv.currentTime = view.target; } catch (e) {} }
  }
  function ptOpen(i, tab, target) {
    if (!slots[i]) return false;
    // Without an explicit tab (Scrubber button) reopen this slot's last tab.
    if (tab !== 'seek' && tab !== 'defaults') tab = ptSlotMem(i).tab === 'defaults' ? 'defaults' : 'seek';
    ptClose();
    closeSlotPopup();
    document.querySelectorAll('.pl-menu').forEach(menu => menu.remove());
    imemCapture(i, true);
    const slot = slots[i], p = pbPos(i), media = pbMedia(i), fr = frames[i];
    const el = ptText('section', '', 'pt-panel'); el.id = 'playbackTools'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Playback tools');
    el.innerHTML = '<header><strong>Playback tools · Slot ' + (i + 1) + '</strong><button type="button" data-pt="close" aria-label="Close playback tools">×</button></header>' +
      '<nav aria-label="Playback tool"><button type="button" data-pt-tab="seek">Seek / inspect</button><button type="button" data-pt-tab="defaults">Playback defaults</button></nav>' +
      '<div data-pt-pane="seek"><div class="pt-position"><output data-pt="position"></output><label>Time format<select data-pt="format"><option value="clock">Time + milliseconds</option><option value="seconds">Seconds</option><option value="frames">Timecode (non-drop)</option></select></label></div>' +
      '<p data-pt="frame" class="hint"></p><div class="pt-actions"><button type="button" data-pt="undo">Undo seek</button><button type="button" data-pt="redo">Redo seek</button><button type="button" data-pt-step="-1">Previous frame</button><button type="button" data-pt-step="1">Next frame</button></div>' +
      '<details data-pt="history" class="pt-history"></details><p class="hint">Undo: Ctrl+Alt+Left · Redo: Ctrl+Alt+Right. History belongs to this slot and recording.</p><p class="hint">Frame numbers use the reported or measured rate; variable-rate video can differ. Backward stepping seeks and decodes from an earlier keyframe.</p>' +
      '<div class="pt-seek-controls"><canvas width="320" height="180" data-pt="preview" aria-label="Seek preview"></canvas><p class="hint" data-pt="previewStatus">Preview appears when a frame is available.</p><div class="pt-strip" data-pt="strip" role="group" aria-label="Frames across the fine-seek window" hidden></div><label>Coarse seek<input type="range" min="0" step="0.01" data-pt="coarse"></label>' +
      '<label>Fine window<select data-pt="span" aria-label="Fine seek window"><option value="2">2 seconds</option><option value="10">10 seconds</option><option value="30">30 seconds</option><option value="60">60 seconds</option></select></label><label><span data-pt="fineLabel">Fine seek</span><input type="range" step="0.001" data-pt="fine" aria-label="Fine seek"></label><div class="pt-target"><label>Target seconds<input type="number" min="0" step="0.001" data-pt="target"></label><button type="button" data-pt="jump">Jump</button></div><output data-pt="targetText" aria-live="polite"></output><p class="hint">Previewing does not seek the main player. Jump or Enter commits and keeps this panel open; Escape closes it.</p></div></div>' +
      '<div data-pt-pane="defaults"><p class="hint">Each setting shows its winning source. Expand it to inspect the lower defaults. Use inherited clears only this setting; clearing a channel or playlist default affects its other items too.</p><div data-pt="defaults"></div><p class="hint">Player captions are the playback request; subtitle track and language choices remain in the Subtitles menu.</p><label class="pt-boundary"><input type="checkbox" data-pt="noCrossfade">Always keep this item separate (no crossfade)</label><p class="hint">Videos and known podcast episodes stay separate. Audio crossfades also require enabling them in Settings.</p><details class="pt-playlist"><summary>Save defaults for a playlist</summary><label>Playlist<select data-pt="playlist"></select></label><div data-pt="playlistFields" class="pt-field-checks"></div><button type="button" data-pt="playlistSave">Save selected current values</button><p class="hint">Applied when items are played from that playlist. Individual item overrides still win.</p></details></div>';
    const floating = fr.clientHeight < 380;
    if (floating) el.classList.add('pt-panel-floating');
    (floating ? document.body : fr).append(el);
    const view = { i, slot, media, el, target: 0, presented: null, returnFocus: document.activeElement, abort: new AbortController() }; ptView = view;
    const q = sel => el.querySelector('[data-pt="' + sel + '"]');
    q('span').value=String(ptSlotMem(i).span||10);q('span').addEventListener('change',()=>{ptSlotMem(i,{span:+q('span').value});view.stripSig=null;ptTarget(view,view.target,true);});
    const choose = name => { el.querySelectorAll('[data-pt-pane]').forEach(n => { n.hidden = n.dataset.ptPane !== name; }); el.querySelectorAll('[data-pt-tab]').forEach(n => n.setAttribute('aria-pressed', String(n.dataset.ptTab === name))); ptSlotMem(i, { tab: name }); ptRefresh(true); };
    el.querySelectorAll('[data-pt-tab]').forEach(b => b.addEventListener('click', () => choose(b.dataset.ptTab))); choose(tab === 'defaults' ? 'defaults' : 'seek');
    q('close').addEventListener('click', ptClose);
    q('undo').addEventListener('click', () => ptHistory(i, -1)); q('redo').addEventListener('click', () => ptHistory(i, 1));
    el.querySelectorAll('[data-pt-step]').forEach(b => b.addEventListener('click', () => { ptStep(i, +b.dataset.ptStep, 1); ptTarget(view, pbPos(i)?.t || 0, true); }));
    q('format').value = ptSlotMem(i).format || localStorage.getItem('deck_inspection_format') || 'clock';
    if (!q('format').value) q('format').value = 'clock';
    q('format').addEventListener('change', () => { localStorage.setItem('deck_inspection_format', q('format').value); ptSlotMem(i, { format: q('format').value }); ptRefresh(); });
    const seekable = !!(p && Number.isFinite(p.dur) && p.dur > 0);
    q('coarse').max = String(p?.dur || 0); el.querySelectorAll('.pt-seek-controls input,.pt-seek-controls button').forEach(n => { n.disabled = !seekable; });
    q('coarse').addEventListener('input', () => ptTarget(view, +q('coarse').value, true));
    q('fine').addEventListener('input', () => ptTarget(view, +q('fine').value, false));
    el.addEventListener('pointerdown', e => { if(e.target.matches('input[type="range"]')){view.rangePointer=e.pointerId;clearTimeout(view.stripTimer);} },{signal:view.abort.signal});
    const rangeEnd=e=>{if(view.rangePointer!==e.pointerId)return;view.rangePointer=null;ptStripQueue(view);};
    for(const event of ['pointerup','pointercancel'])window.addEventListener(event,rangeEnd,{capture:true,signal:view.abort.signal});
    window.addEventListener('blur',()=>{view.rangePointer=null;ptStripQueue(view);},{signal:view.abort.signal});
    q('fine').addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); const step = e.shiftKey ? 1 : 1 / PT.fpsInfo(media).fps;
      ptTarget(view, view.target + (e.key === 'ArrowLeft' ? -step : step), false);
    });
    q('target').addEventListener('input', () => { const valid = q('target').value !== '' && Number.isFinite(+q('target').value); q('jump').disabled = !seekable || !valid; if (valid) ptTarget(view, +q('target').value, true); });
    q('target').addEventListener('blur', () => { if (q('target').value !== '') q('target').value = view.target.toFixed(3); });
    const jump = () => {
      if (q('target').value === '') return;
      if (ptValid(view) && seekable && ptSeek(i, view.target, { label: 'Precision seek' })) {
        ptTarget(view, view.target, true);
        // Keep the chat-preview section in view: keeping the panel open is
        // pointless if the section the viewer was reading scrolls away.
        const preview = view.el.querySelector('.fx-replay-preview');
        if (preview) { try { preview.scrollIntoView({ block: 'nearest' }); } catch (e) { if (typeof deckWarn === 'function') deckWarn('222-playback-tools:jump-preview', e); } }
      }
    };
    q('jump').addEventListener('click', jump);
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ptClose(); } else if (e.key === 'Enter' && e.target.matches('[data-pt="target"],[data-pt="coarse"],[data-pt="fine"]')) { e.preventDefault(); e.stopPropagation(); jump(); } });
    for (const name of Object.keys(deckPlaylists).sort()) { const opt = ptText('option', name); opt.value = name; q('playlist').append(opt); }
    if (ptPlaylist(i)) q('playlist').value = ptPlaylist(i);
    for (const field of PT.fields) { const label = ptText('label', ''), input = document.createElement('input'); input.type = 'checkbox'; input.value = field; input.checked = field === 'speed'; label.append(input, document.createTextNode(field === 'cc' ? 'Player captions' : field)); q('playlistFields').append(label); }
    q('playlistSave').disabled = !q('playlist').options.length;
    q('playlistSave').addEventListener('click', () => { const fields = [...q('playlistFields').querySelectorAll('input:checked')].map(n => n.value); if (ptSavePlaylist(i, q('playlist').value, fields)) pbFlash('Saved selected defaults for ' + q('playlist').value + '.'); });
    q('noCrossfade').checked = ptRead('deck_file_separate_v1')[deckCanonUrl(slot.url)] === true;
    q('noCrossfade').addEventListener('change', () => { const all = ptRead('deck_file_separate_v1'), key = deckCanonUrl(slot.url); if (q('noCrossfade').checked) all[key] = true; else delete all[key]; ptWrite('deck_file_separate_v1', all); if (q('noCrossfade').checked && XF.on?.slot === i) xfEnd(XF.on, false); });
    const pv = media?.closest('.nv-wrap')?.querySelector('.nv-hidden-pv');
    view.pv = pv;
    // HLS previews attach lazily on seek-bar hover; the panel needs one now.
    if (pv && !pv._deckHls && pv._pvHlsUrl && typeof deckAttachPreviewHls === 'function') deckAttachPreviewHls(pv, pv._pvHlsUrl, true);
    const preview = () => {
      // Strip captures also seek this player; paint only the chosen target.
      if (!ptValid(view) || !pv || pv.readyState < 2 || !pv.videoWidth || Math.abs(pv.currentTime - view.target) > 0.05) return;
      try { q('preview').getContext('2d').drawImage(pv, 0, 0, 320, 180); q('previewStatus').textContent = 'Preview · ' + PT.timecode(pv.currentTime); } catch (e) { q('previewStatus').textContent = 'This source does not allow frame previews.'; }
    };
    if (pv) { pv.addEventListener('seeked', preview, { signal: view.abort.signal }); pv.addEventListener('loadeddata', () => { ptTarget(view, view.target, false); preview(); }, { signal: view.abort.signal }); }
    if (media) {
      for (const event of ['seeked', 'loadedmetadata', 'playing', 'pause']) media.addEventListener(event, ptRefresh, { signal: view.abort.signal });
      if (media.requestVideoFrameCallback) {
        const frame = (_now, md) => { if (!ptValid(view)) return; view.presented = md.mediaTime; if (!el.querySelector('[data-pt-pane="seek"]').hidden || Date.now() - (view.defaultsAt || 0) >= 1000) ptRefresh(); view.frameCallback = media.requestVideoFrameCallback(frame); };
        view.frameCallback = media.requestVideoFrameCallback(frame);
      }
    }
    view.resize = new ResizeObserver(() => ptPlace(view));
    view.resize.observe(fr);
    ptTarget(view, target == null ? p?.t || 0 : target, true); ptRefresh(); (tab === 'defaults' || !seekable ? q('close') : q('fine')).focus({ preventScroll: true });
    return true;
  }
  const ptOldNative = deckBuildNativePlayer;
  deckBuildNativePlayer = function(options) {
    const wrap = ptOldNative.apply(this, arguments), media = wrap?.querySelector('.nv-main'), bar = wrap?.querySelector('.nv-bar');
    if (!media || !bar) return wrap;
    // The seek bar seeks directly; the precision panel opens only on request.
    const tools = ptText('button', 'Scrubber'); tools.type = 'button'; tools.className = 'pt-tools-btn'; tools.title = 'Advanced scrubber: frame preview, fine seek, seek history, frame stepping and playback defaults';
    tools.setAttribute('aria-label', 'Open advanced scrubber');
    tools.addEventListener('click', e => { e.stopPropagation(); if (ptView?.media === media) ptClose(); else ptOpen(pbSlotOfEl(media)); }); bar.append(tools);
    return wrap;
  };
  const ptObserver = new MutationObserver(() => { if (ptView && !ptValid(ptView)) ptClose(); });
  screens.forEach(sc => { if (sc) ptObserver.observe(sc, { childList: true }); });
  const ptOldAction = deckRunAction;
  deckRunAction = function(id) { if (id === 'seek-undo') return ptHistory(activeSlot, -1); if (id === 'seek-redo') return ptHistory(activeSlot, 1); if (id === 'playback-tools') return ptOpen(activeSlot, 'seek'); if (id === 'playback-defaults') return ptOpen(activeSlot, 'defaults'); return ptOldAction.apply(this, arguments); };
  for (const item of [{ id: 'seek-undo', label: 'Undo seek (active slot)', def: 'ctrl+alt+arrowleft' }, { id: 'seek-redo', label: 'Redo seek (active slot)', def: 'ctrl+alt+arrowright' }, { id: 'playback-tools', label: 'Precision seek / frame inspection', def: '' }, { id: 'playback-defaults', label: 'Playback defaults and sources', def: '' }]) if (!DECK_SC.defs.some(d => d.id === item.id)) DECK_SC.defs.push(item);
  deckRebuildShortcutIndex();
  deckPaletteExtra.push({ label: 'Undo seek in active slot', run: () => ptHistory(activeSlot, -1), hay: 'seek history back undo' }, { label: 'Redo seek in active slot', run: () => ptHistory(activeSlot, 1), hay: 'seek history forward redo' }, { label: 'Precision seek / inspect frames…', run: () => ptOpen(activeSlot, 'seek'), hay: 'fine seek timecode frame inspect' }, { label: 'Playback defaults: show sources / use inherited…', run: () => ptOpen(activeSlot, 'defaults'), hay: 'settings source inheritance item playlist channel platform app' });
  Object.assign(window.__deck25, { playbackTools: (i, tab) => ptOpen(i == null ? activeSlot : i, tab), userSeek: ptSeek, seekUndo: i => ptHistory(i, -1), seekRedo: i => ptHistory(i, 1), seekTrail: i => { const t = ptState(i)?.trail; return t ? { entries: t.entries.map(e => ({ ...e })), cursor: t.cursor } : null; }, playbackDefaults: ptResolve, playbackReset: ptReset, playbackApply: ptApply, playbackPlaylistSave: ptSavePlaylist, inspectStep: ptStep, playbackToolsClose: ptClose });
  Object.assign(window.__deck25, { qaPlaybackQueue: (items, i) => { plDrop(); ytQueue = items.map(item => ({ ...item })); ytQueueIndex = 0; queueAutoplay.checked = true; if (typeof i === 'number') setActiveSlot(i); saveQueue(); renderQueue(); if (ytQueue.length) playQueueIndex(0); }, qaPlaybackAdvance: index => playQueueIndex(index), qaPlaybackSeek: (i, t) => pbSeek(i, t) });
  window.__deck25.qaPlaybackAudio = i => ({ stored: deckSlotAudio(i).vol, effective: deckPlaybackSlotAudio(i).vol, gain: deckAudioNodes[i]?.gain?.gain.value });
