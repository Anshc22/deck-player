  // YouTube errors retry the embedded player in this slot, with a bounded budget.
  // Owner-blocked embeds (101/150/152) continue in the in-app page player; the
  // page player is also available from the manual Page player action.
  const DECK_YT_PAGE_CSS = [
    'html, body, ytd-app { overflow: hidden !important; background: #000 !important; }',
    '#masthead-container, ytd-masthead, #secondary, #below, #chat, ytd-watch-metadata, tp-yt-app-drawer, ytd-mini-guide-renderer,',
    'ytd-popup-container, tp-yt-iron-overlay-backdrop, ytd-consent-bump-v2-lightbox, #guide { display: none !important; }',
    '#movie_player, #player-container-outer, #player-container-inner, #player-container, #ytd-player, ytd-player {',
    '  position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important;',
    '  max-width: none !important; max-height: none !important; margin: 0 !important; padding: 0 !important; z-index: 2147483000 !important; }',
    '#movie_player video.html5-main-video { width: 100vw !important; height: 100vh !important; left: 0 !important; top: 0 !important; object-fit: contain !important; }'
  ].join('\n');
  const DECK_YT_EMBED_BLOCKED = { 2: 1, 5: 1, 100: 1, 101: 1, 150: 1, 152: 1, 153: 1 };
  // Recovery notices are tracked per slot so they can be cleared once playback
  // is actually moving again, without wiping unrelated user-facing messages.
  function deckYtSetStatus(si, text) {
    try {
      errorLine.textContent = text;
      const s = slots[si];
      if (s) { s._ytStatusText = text; s._ytStatusAt = Date.now(); }
    } catch (_e) { deckDebugCatch('34-youtube-page-fallback', _e); }
  }
  function deckYtClearStatus(si) {
    try {
      const line = errorLine.textContent || '';
      if (!line) return;
      const s = slots[si];
      const mine = !!(s && s._ytStatusText && line === s._ytStatusText);
      const recovery = line.startsWith('Slot ' + (si + 1) + ':') &&
        /(YouTube embed stalled|only plays on YouTube itself|YouTube playback error|picture frozen|Retrying)/.test(line);
      if (!mine && !recovery) return;
      errorLine.textContent = '';
      if (s && mine) { s._ytStatusText = ''; s._ytStatusAt = 0; }
    } catch (_e) { deckDebugCatch('34-youtube-page-fallback', _e); }
  }
  // The watch page reports t=0 while loading, which lets SponsorBlock auto-skip
  // a leading segment (e.g. preview) and overwrite the requested resume time.
  // Hold the target across the load settle window and ignore lower positions
  // from the fresh page until the window expires or an explicit seek clears it.
  const DECK_YT_RESUME_HOLD_MS = 8000;
  function deckYtHoldPageResume(s, t) {
    try {
      if (!s) return;
      const target = Math.max(0, Math.floor(Number(t) || 0));
      s._ytPageResumeT = target;
      s._ytPageResumeAt = target > 0 ? Date.now() : 0;
      if (target > 0) s.ytTime = target;
    } catch (_e) { deckDebugCatch('34-youtube-page-fallback', _e); }
  }
  function deckYtResumeGate(s, t) {
    if (!s || !(s._ytPageResumeT > 0)) return true;
    if (Date.now() - (s._ytPageResumeAt || 0) >= DECK_YT_RESUME_HOLD_MS) {
      s._ytPageResumeT = 0; s._ytPageResumeAt = 0;
      return true;
    }
    return typeof t === 'number' && isFinite(t) && t >= s._ytPageResumeT - 2;
  }
  function deckYtPageResumeHolding(s) {
    return !!(s && s._ytPageResumeT > 0 && Date.now() - (s._ytPageResumeAt || 0) < DECK_YT_RESUME_HOLD_MS);
  }
  // Embed-only liveness monitor. The YouTube iframe API can silently reset a
  // playing embed to t=0 / paused / readyState 0, or sit buffering forever,
  // without onError or a visible error element. Neither case leaves `_ytState`
  // in {playing, buffering}, so the freeze heuristic never saw it. Track the
  // last good position and fall back to the in-app page player there.
  const DECK_YT_MON = Object.create(null);
  const DECK_YT_RESET_CONFIRM_MS = 4000;
  const DECK_YT_STALL_MS = 12000;
  const DECK_YT_INIT_HANG_MS = 8000;
  const DECK_YT_UNSTARTED_DROP_MS = 4000;
  const DECK_YT_EMBED_PAGE_KEY = 'deck_yt_embed_page_until_v1';
  const DECK_YT_EMBED_PAGE_TTL_MS = 24 * 60 * 60 * 1000;
  function deckYtEmbedDirectPageActive() {
    try {
      const until = Number(localStorage.getItem(DECK_YT_EMBED_PAGE_KEY) || 0);
      return Number.isFinite(until) && until > Date.now();
    } catch (_) { return false; }
  }
  function deckYtLatchEmbedDirectPage() {
    try { localStorage.setItem(DECK_YT_EMBED_PAGE_KEY, String(Date.now() + DECK_YT_EMBED_PAGE_TTL_MS)); } catch (_) {}
  }
  function deckYtMonFallback(i, m, why) {
    const s = slots[i];
    const fallbackT = m.goodT > 0 ? m.goodT : (s && s.ytTime > 0 ? s.ytTime : ((s && typeof getResume === 'function' && getResume(s.url)?.t) || 0));
    const resumeAt = Math.max(0, Math.floor(Number(fallbackT) || 0));
    delete DECK_YT_MON[i];
    if (why === 'stall' || why === 'init-hang' || why === 'unstarted-drop') deckYtLatchEmbedDirectPage();
    try {
      if (typeof deckYtPageFallback === 'function' && deckYtPageFallback(i, 5, resumeAt)) return;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:mon-' + why, e); }
  }
  function deckYtMonTick() {
    try {
      if (typeof layoutCount === 'undefined' || typeof slots === 'undefined' || typeof screens === 'undefined') return;
      for (let i = 0; i < MAX_SLOTS; i++) {
        const s = slots[i], sc = screens[i];
        const kind = s && s.parsed && s.parsed.kind;
        if (!s || !sc || !['youtube', 'youtube-channel'].includes(kind) || !s.parsed.id) { delete DECK_YT_MON[i]; continue; }
        const frame = sc.querySelector('iframe');
        if (!frame) { delete DECK_YT_MON[i]; continue; }
        let m = DECK_YT_MON[i];
        if (!m || m.frame !== frame || m.id !== s.parsed.id) {
          const nowInit = Date.now();
          m = DECK_YT_MON[i] = { frame, id: s.parsed.id, lastT: null, goodT: 0, createdAt: nowInit, progressAt: nowInit, resetAt: 0, started: false };
        }
        const now = Date.now();
        const t = typeof s.ytTime === 'number' && isFinite(s.ytTime) ? s.ytTime : null;
        const st = s._ytState;
        if (s._ad || (typeof pausedGlobal !== 'undefined' && pausedGlobal)) {
          m.lastT = t; m.progressAt = now; m.resetAt = 0;
          continue;
        }
        if (t !== null) {
          if (m.lastT === null) {
            m.lastT = t;
            if (t > 0.5) { m.goodT = t; m.progressAt = now; }
            continue;
          }
          if (t > m.lastT + 0.04) {
            m.lastT = t; m.goodT = t; m.progressAt = now; m.resetAt = 0;
            if (t >= 3 || m.started) {
              m.started = true;
              if (st === 1 && now - (s._ytStatusAt || 0) > 1200) deckYtClearStatus(i);
            }
            continue;
          }
          if (t < m.lastT - 0.04) {
            const resetJump = m.goodT >= 5 && t <= 1.0;
            m.lastT = t;
            if (resetJump) {
              if (!m.resetAt) m.resetAt = now;
            } else {
              // Intentional backward seek inside the embed: still normal playback.
              m.goodT = Math.max(0, t);
              m.progressAt = now;
              m.resetAt = 0;
            }
          } else {
            m.lastT = t;
          }
        }
        if (m.resetAt && now - m.resetAt >= DECK_YT_RESET_CONFIRM_MS && now - m.progressAt >= DECK_YT_RESET_CONFIRM_MS &&
            t !== null && t <= 1.5 && !s.userPaused) {
          deckYtMonFallback(i, m, 'reset');
          continue;
        }
        if (!m.started && !s.userPaused && now - (m.createdAt || m.progressAt) >= DECK_YT_INIT_HANG_MS &&
            (t === null || t <= 0.5) && (st === undefined || st === null || st === -1 || st === 3)) {
          deckYtMonFallback(i, m, 'init-hang');
          continue;
        }
        if (m.started && !m.resetAt && !s.userPaused && st === -1 && now - m.progressAt >= DECK_YT_UNSTARTED_DROP_MS) {
          deckYtMonFallback(i, m, 'unstarted-drop');
          continue;
        }
        if (m.started && !m.resetAt && !s.userPaused && (st === 1 || st === 3) && now - m.progressAt >= DECK_YT_STALL_MS) {
          deckYtMonFallback(i, m, 'stall');
        }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:mon', e); }
  }
  if (typeof setInterval === 'function') setInterval(deckYtMonTick, 1000);
  // Owner errors arrive as numbers from the iframe and as reason strings from
  // the health watchdog. One classifier keeps both vocabularies from drifting.
  function deckYtErrorCode(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const text = String(value || '').toLowerCase();
    if (text === 'owner-blocked') return 150;
    if (text === 'gone') return 100;
    if (text === 'no-response') return 5;
    if (text === 'media' || text === 'error') return 5;
    const number = Number(text);
    return Number.isFinite(number) ? number : 5;
  }
  function deckYtErrorReason(code) {
    const value = deckYtErrorCode(code);
    return value === 100 ? 'gone' : [101, 150, 152].includes(value) ? 'owner-blocked' : 'youtube-error';
  }
  // One machine per slot owner: embed -> retrying -> embed|blocked. `attempts`
  // is context, not a timer side-channel, and leaving `retrying` clears the
  // timer, so a slot switch cannot rebuild an unrelated player.
  const DECK_YT_MACHINES = new WeakMap();
  let deckYtMachineSeq = 0;
  function deckYtDefinition() {
    const base = DeckStateMachineCatalog.machines.youtubeEmbed;
    return {
      ...base,
      states: {
        ...base.states,
        retrying: {
          ...base.states.retrying,
          after: { ...base.states.retrying.after, run: deckYtRetryFire }
        }
      }
    };
  }
  function deckYtMachine(i, owner) {
    let machine = owner && DECK_YT_MACHINES.get(owner);
    if (machine && (machine.destroyed || machine.context.id !== owner.parsed?.id || machine.context.slot !== i)) {
      deckYtRetryReset(i);
      machine = null;
    }
    if (!machine) {
      machine = DeckStateMachines.create({ ...deckYtDefinition(), id: baseMachineId('youtube.embed', i) });
      DECK_YT_MACHINES.set(owner, machine);
    }
    return machine;
  }
  function baseMachineId(prefix, i) {
    return prefix + ':' + (i + 1) + ':' + (++deckYtMachineSeq);
  }
  function deckYtRetryInfo(i) {
    const owner = slots[i], state = owner && DECK_YT_MACHINES.get(owner);
    if (!state || state.destroyed || state.context.id !== owner.parsed?.id || state.context.slot !== i) return null;
    return { attempts: state.context.attempts || 0, pending: state.state === 'retrying', code: state.context.code };
  }
  function deckYtRetryReset(i) {
    const owner = slots[i];
    const state = owner && DECK_YT_MACHINES.get(owner);
    if (state) { try { state.destroy(); } catch (_e) { deckDebugCatch('34-youtube-page-fallback', _e); } DECK_YT_MACHINES.delete(owner); }
    if (owner) { DECK_YT_MACHINES.delete(owner); delete owner._fbTried; }
  }
  function deckYtRetryFire(ctx, machine) {
    const slot = ctx.slot, owner = slots[slot];
    if (slot < 0 || !owner || owner.parsed?.id !== ctx.id || screens[slot]?.querySelector('iframe') !== ctx.frame) {
      machine.destroy();
      return false;
    }
    try {
      if (!deckYtRetryEmbed(slot)) {
        machine.send('BLOCK', { code: ctx.code, reason: ctx.reason, attempts: 2 });
        wdMarkProblem(slot, ctx.reason || 'youtube-error', 'Could not retry the YouTube player. Try Retry in Deck again.');
        return false;
      }
    } catch (error) {
      deckWarn('youtube-retry', error);
      machine.send('BLOCK', { code: ctx.code, reason: ctx.reason, attempts: 2 });
      wdMarkProblem(slot, ctx.reason || 'youtube-error', 'Could not retry the YouTube player. Try Retry in Deck again.');
      return false;
    }
    return true;
  }
  function deckYtRetryEmbed(i) {
    const owner = slots[i];
    if (!owner?.parsed?.id || !['youtube', 'youtube-channel'].includes(owner.parsed.kind)) return false;
    try { if (window.deck && typeof window.deck.ytResetPlaybackSession === 'function') window.deck.ytResetPlaybackSession({ loggedOut: false }).catch(() => {}); } catch (_) {}
    const parsed = owner.parsed, previous = parsed._resumeStart;
    const wasFullscreen = document.fullscreenElement && frames[i]?.contains(document.fullscreenElement);
    const position = pbPos(i);
    const t = Math.max(0, Math.floor(position?.t || owner.ytTime || 0));
    if (t > 0 && !deckYtSlotLive(owner)) parsed._resumeStart = t;
    else delete parsed._resumeStart;
    delete owner._ytPage;
    owner.ytPaused = !!owner.userPaused;
    try {
      rebuildSlotMedia(i); wdHideOffline(i);
      const replacement = screens[i]?.querySelector('iframe');
      if (wasFullscreen && replacement) {
        const retryStartAt = Date.now();
        const abort = new AbortController();
        const expires = setTimeout(() => abort.abort(), 15000);
        const cancel = event => { if (event.isTrusted && (event.type === 'pointerdown' || event.key === 'Escape' || event.key === 'f' || event.key === 'F')) { clearTimeout(expires); abort.abort(); } };
        document.addEventListener('keydown', cancel, { capture: true, signal: abort.signal });
        document.addEventListener('pointerdown', cancel, { capture: true, signal: abort.signal });
        replacement.addEventListener('load', () => {
          clearTimeout(expires); abort.abort();
          const slot = slots.indexOf(owner);
          if ((window.__deckFsExitedAt || 0) >= retryStartAt) return;
          if (slot < 0 || screens[slot]?.querySelector('iframe') !== replacement || document.fullscreenElement || !document.hasFocus()) return;
          Promise.resolve(window.deck.fsFrame(slot)).catch(error => deckWarn('youtube-retry-fullscreen', error));
        }, { once: true, signal: abort.signal });
      }
      return true;
    }
    finally { if (previous === undefined) delete parsed._resumeStart; else parsed._resumeStart = previous; }
  }
  function deckYtRetryInApp(i, rawCode) {
    const owner = slots[i], frame = screens[i]?.querySelector('iframe');
    if (!owner?.parsed?.id || !['youtube', 'youtube-channel'].includes(owner.parsed.kind) || !frame) return false;
    const code = deckYtErrorCode(rawCode), reason = deckYtErrorReason(code);
    const machine = deckYtMachine(i, owner);
    // A retry already owns the slot; duplicate onError events (including one
    // from a frame replaced by another action) must not consume another
    // attempt or schedule a second timer.
    if (machine.state === 'retrying') return true;
    if (machine.state === 'blocked' && machine.context.frame === frame) return true;
    const attempts = Number(machine.context.attempts) || 0;
    if (code === 5) owner._ytCode5Count = (owner._ytCode5Count || 0) + 1;
    // HTML5 / SABR embed errors (code 5, "Something went wrong") cannot recover
    // cleanly by repeatedly reloading the iframe; switch to the in-app page
    // player immediately on the first occurrence instead of looping retries.
    if (code === 5) {
      deckYtLatchEmbedDirectPage();
      try {
        if (deckYtPageFallback(i, code)) {
          owner._ytCode5Count = 0;
          deckYtRetryReset(i);
          wdHideOffline(i);
          return true;
        }
      } catch (error) { deckWarn('youtube-page-fallback', error); }
    }
    if (attempts >= 2) {
      // Owner-blocked embeds (101/150/152) and exhausted recoverable embed
      // errors (e.g. 5/153/2) continue in the in-app YouTube page player
      // while keeping slot, queue and position.
      if (reason === 'owner-blocked' || reason === 'youtube-error') {
        try {
          if (deckYtPageFallback(i, code)) {
            owner._ytCode5Count = 0;
            deckYtRetryReset(i);
            wdHideOffline(i);
            return true;
          }
        } catch (error) { deckWarn('youtube-page-fallback', error); }
      }
      machine.send('BLOCK', { code, reason, frame });
      wdMarkProblem(i, reason, 'Video unavailable right now — try again when ready.');
      return true;
    }
    machine.send('RETRY', { code, reason, frame, slot: i, id: owner.parsed.id });
    wdMarkProblem(i, reason, code === 5 ? 'YouTube embed stalled — retrying…' : 'Retrying playback…', { retrying: true });
    return true;
  }
  // Explicit machine cleanup on slot close: the registry must not keep a
  // machine for a player that no longer exists.
  const deckYtCloseSlot = closeSlot;
  closeSlot = function(i) {
    try { deckYtRetryReset(i); } catch (error) { deckWarn('youtube-retry-close', error); }
    return deckYtCloseSlot.apply(this, arguments);
  };
  // Replacing a slot's media creates a new owner object. Retire the old
  // machine immediately instead of waiting for a retry timer to notice.
  try {
    deckHook('loadUrl', 'youtube-machine-owner', function(next, args) {
      const target = Number.isInteger(args[1]) ? args[1] : activeSlot;
      const before = target >= 0 ? slots[target] : null;
      const result = next(args);
      const after = target >= 0 ? slots[target] : null;
      if (before && after !== before) {
        const machine = DECK_YT_MACHINES.get(before);
        if (machine) { try { machine.destroy(); } catch (_e) { deckDebugCatch('34-youtube-page-fallback', _e); } DECK_YT_MACHINES.delete(before); }
      }
      return result;
    }, { order: 1 });
  } catch (error) { if (typeof deckWarn === 'function') deckWarn('youtube-machine-load', error); }

  // Subscribe explicitly: listening/state updates alone do not request errors.
  const deckYtRetryBuild = buildIframe;
  buildIframe = function(parsed) {
    const node = deckYtRetryBuild.apply(this, arguments);
    if (['youtube', 'youtube-channel'].includes(parsed?.kind)) {
      const frame = node.matches('iframe') ? node : node.querySelector('iframe');
      if (frame && parsed.id && deckYtEmbedDirectPageActive()) {
        const resumeHint = Number.isFinite(parsed._resumeStart) ? parsed._resumeStart : undefined;
        if (typeof slots !== 'undefined' && Array.isArray(slots) && slots.some(s => s && s.parsed === parsed)) {
          frame.src = 'about:blank';
        }
        queueMicrotask(() => {
          if (!frame.isConnected || typeof screens === 'undefined') return;
          for (let si = 0; si < MAX_SLOTS; si++) {
            if (screens[si]?.contains(frame) && slots[si]?.parsed?.id === parsed.id) {
              deckYtPageFallback(si, 5, resumeHint, { silent: true });
              break;
            }
          }
        });
        return node;
      }
      const subscribeErrors = () => {
        if (!frame || !frame.isConnected || !frame.contentWindow) return;
        try {
          frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', channel: 'deck' }), '*');
          frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onError'] }), '*');
        } catch (_) {}
      };
      frame?.addEventListener('load', () => {
        subscribeErrors();
        setTimeout(subscribeErrors, 1200);
      });
    }
    return node;
  };
  Object.assign(window.__deck25, {
    youtubeRetryState: deckYtRetryInfo,
    youtubeErrorCode: deckYtErrorCode,
    youtubeEmbedDirectPageActive: deckYtEmbedDirectPageActive,
    youtubeEmbedDirectPageReset: () => { try { localStorage.removeItem(DECK_YT_EMBED_PAGE_KEY); } catch (_) {} }
  });

  function deckYtPageFallback(si, code, resumeAt, opts) {
    const s = slots[si], sc = screens[si];
    if (!s || !sc || !s.parsed || !['youtube', 'youtube-channel'].includes(s.parsed.kind) || !s.parsed.id) return false;
    const fr = sc.querySelector('iframe');
    // The slot object survives moves/rebuilds. Its previous fallback marker
    // must not prevent a new iframe instance from falling back again.
    if (!fr) return false;
    const id = s.parsed.id;
    s._ytPage = id;
    const position=typeof pbPos==='function'?pbPos(si):null;
    // A broken embed reports paused; that must not become the user's intent.
    // Only an intentional pause keeps the page player paused.
    s.ytPaused=!!s.userPaused;
    let t = 0;
    try {
      if (typeof resumeAt === 'number' && isFinite(resumeAt) && resumeAt >= 0) t = Math.floor(resumeAt);
      else t = Math.floor(position?.t ?? s.ytTime ?? ((getResume(s.url) || {}).t) ?? 0);
      if (!(t > 0)) t = 0;
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:27', e); }
    s.ytTime = t;
    deckYtHoldPageResume(s, t);
    const w = document.createElement('webview');
    try { const part = (typeof lfContainerPartition === 'function') ? lfContainerPartition('youtube', si) : null; if (part) w.setAttribute('partition', part); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:29', e); }
    w.setAttribute('allowfullscreen', 'true');
    w.setAttribute('webpreferences', 'autoplayPolicy=no-user-gesture-required');
    // Plain Chrome UA matching the running Chromium version (keeps User-Agent
    // aligned with Sec-CH-UA client hints so YouTube SABR attestation passes).
    w.setAttribute('useragent', typeof deckPlainChromeUa === 'function' ? deckPlainChromeUa() : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36');
    w.className = fr.className;
    w.style.cssText = 'width:100%;height:100%;border:0;background:#000;';
    w.dataset.ytPage = id;
    w.src = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id) + (t > 0 ? '&t=' + t + 's' : '') + '#deck-watch=1&deck-paused=' + (s.userPaused?'1':'0') + (t > 0 ? '&deck-start=' + t : '');
    w.addEventListener('ipc-message',event=>{
      if(event.channel!=='deck-yt-playback'||!w.isConnected||slots[si]!==s||s.parsed.id!==id)return;
      const data=event.args?.[0];
      if(data?.id!==id||!Number.isFinite(data.t)||typeof data.paused!=='boolean')return;
      w._deckPlaybackBridge=true;
      w._deckPlaybackAt=Date.now();
      s._ytPageEvent=(s._ytPageEvent||0)+1;
      if (!deckYtResumeGate(s, data.t)) return;
      s.ytTime=data.t;s.ytPaused=data.paused;s.ytEnded=!!data.ended;
      s._ytState=data.ended?0:(data.paused?2:1);
      if(Number.isFinite(data.dur)&&data.dur>0)s.ytDur=data.dur;
      if(!data.paused&&data.t>0.5&&Date.now()-(s._ytStatusAt||0)>1200)deckYtClearStatus(si);
      saveResumeForSlot(si,!!data.important);
    });
    w.addEventListener('dom-ready', () => {
      if (slots[si] !== s || !w.isConnected) return;
      try { w.send('deck-yt-transport',{play:!s.userPaused}); } catch (_e) { deckDebugCatch('34-youtube-page-fallback', _e); }
      try { Promise.resolve(w.insertCSS(DECK_YT_PAGE_CSS)).catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:39', e); }
      try { w.setAudioMuted(!!effectiveMuted(si)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:40', e); }
      try { imemFrameRate(si, true); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:rate', e); }
      try { Promise.resolve(w.executeJavaScript('setTimeout(() => dispatchEvent(new Event("resize")), 400); setTimeout(() => dispatchEvent(new Event("resize")), 2000);')).catch(() => {}); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:41', e); }
      setTimeout(() => {
        try {
          if (slots[si] === s && w.isConnected && !frames[si]?.querySelector('.deck-chapters') && typeof deckChapterStrip === 'function') {
            deckChapterStrip(si);
          }
        } catch (_) {}
      }, 1500);
    });
    fr.replaceWith(w);
    try { wireHealth(si, w); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:44', e); }
    try { wdHideOffline(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:hide', e); }
    if (!(opts && opts.silent)) {
      deckYtSetStatus(si, code === 5
        ? 'Slot ' + (si + 1) + ': YouTube embed stalled — switched to the YouTube page player.'
        : 'Slot ' + (si + 1) + ': this video only plays on YouTube itself — switched to the YouTube page player.');
    }
    deckYtPagePoll(si, w, id);
    return true;
  }

  function deckYtPagePoll(si, w, id) {
    let ended = false, pending = false, pendingAt = 0, lastAdvT = null;
    const owner = slots[si];
    const current = () => w.isConnected && slots[si] === owner && owner?.parsed?.id === id;
    const timer = setInterval(() => {
      if (!current()) { clearInterval(timer); return; }
      if (pending && Date.now() - pendingAt < 8000) return;
      const s = slots[si];
      const revision=s._ytPageCommand||0,eventSequence=s._ytPageEvent||0;
      try { w.setAudioMuted(!!effectiveMuted(si)); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:55', e); }
      let p;
      try { p = w.executeJavaScript('(() => { const v = document.querySelector("#movie_player video, video"); const nodes = document.querySelectorAll("#movie_player .ytp-error, .ytp-error, .ytp-error-content-wrap, .ytp-error-content, #error-screen, yt-playability-error-supported-renderers"); let errText = ""; for (const e of nodes) { const st = getComputedStyle(e); if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0 || !(e.offsetHeight > 0)) continue; const txt = String(e.innerText || e.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 180); if (/something went wrong|refresh or try again|an error occurred|playback id/i.test(txt) && !/video unavailable|private|removed|age/i.test(txt)) { errText = txt; break; } } const loggedOut = !!(window.ytcfg && typeof window.ytcfg.get === "function" && window.ytcfg.get("LOGGED_IN") === false); return v ? [v.currentTime, v.duration, v.ended, v.paused, errText, loggedOut] : (errText ? [null, null, false, true, errText, loggedOut] : null); })()'); } catch (e) { return; }
      pending = true; pendingAt = Date.now();
      Promise.resolve(p).then(async (r) => {
        if (!r || !current()) return;
        const errText = typeof r[4] === 'string' ? r[4] : '';
        const loggedOut = !!r[5];
        if (errText && /something went wrong|refresh or try again|an error occurred|playback id/i.test(errText) && !/video unavailable|private|removed|age/i.test(errText)) {
          const now = Date.now();
          const hist = Array.isArray(s._ytPageErrAt) ? s._ytPageErrAt.filter(ts => now - ts < 300000) : [];
          const lastAt = hist.length ? hist[hist.length - 1] : 0;
          if (hist.length < 2 && now - lastAt >= 10000) {
            hist.push(now);
            s._ytPageErrAt = hist;
            const resumeAt = Math.max(0, Math.floor(isFinite(r[0]) && r[0] > 0 ? r[0] : (s.ytTime || 0)));
            const nextSrc = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id) + (resumeAt > 0 ? '&t=' + resumeAt + 's' : '') + '#deck-watch=1&deck-paused=' + (s.userPaused ? '1' : '0') + (resumeAt > 0 ? '&deck-start=' + resumeAt : '');
            deckYtHoldPageResume(s, resumeAt);
            try {
              if (window.deck && typeof window.deck.ytResetPlaybackSession === 'function') {
                await window.deck.ytResetPlaybackSession({ loggedOut });
              }
            } catch (_) {}
            if (!current()) return;
            try {
              if (w.src === nextSrc) {
                if (typeof w.reloadIgnoringCache === 'function') w.reloadIgnoringCache();
                else if (typeof w.reload === 'function') w.reload();
                else w.src = nextSrc;
              } else {
                w.src = nextSrc;
              }
              lastAdvT = null;
              deckYtSetStatus(si, 'Slot ' + (si + 1) + ': YouTube playback error — refreshing session' + (resumeAt > 0 ? ' at ' + Math.floor(resumeAt / 60) + ':' + String(resumeAt % 60).padStart(2, '0') : '') + '…');
            } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:err-reload', e); }
            return;
          }
          if (hist.length >= 2 && now - lastAt >= 10000 && typeof wdMarkProblem === 'function') {
            wdMarkProblem(si, 'youtube-error', 'YouTube reported a playback error — click Retry in Deck to reload with a fresh session.');
            return;
          }
        }
        if (revision !== (s._ytPageCommand || 0) || eventSequence !== (s._ytPageEvent || 0)) return;
        if (isFinite(r[0]) && deckYtResumeGate(s, r[0])) {
          const tNow = r[0];
          s.ytTime = tNow;
          if (lastAdvT !== null && !r[3] && tNow > lastAdvT + 0.4) deckYtClearStatus(si);
          lastAdvT = tNow;
        }
        w._deckPlaybackAt=Date.now();
        if (isFinite(r[1]) && r[1] > 0) s.ytDur = r[1];
        if(typeof r[3]==='boolean')s.ytPaused=r[3];
        s.ytEnded=!!r[2];
        try { if (typeof wdAlive === 'function') wdAlive(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:62', e); }
        try { saveResumeForSlot(si, false); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:63', e); }
        if (r[2] && !ended) {
          ended = true;
          try { if (window.__deckQAutoEnded) window.__deckQAutoEnded(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:qar-end', e); }
          try { deckWatchMarkDone(s.url, s.label); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:66', e); }
          try { deckAutoplayNext(si); } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:67', e); }
        } else if (!r[2]) ended = false;
      }).catch(() => {}).finally(() => { pending = false; });
    }, 3000);
  }

  window.addEventListener('message', (event) => {
    try {
      let data = event.data;
      if (typeof data === 'string') { if (data.indexOf('onError') < 0 && data.indexOf('deckYtDomError') < 0) return; data = JSON.parse(data); }
      if (!data) return;
      if (data.event === 'deckYtDomError') {
        for (let si = 0; si < MAX_SLOTS; si++) {
          const fr = screens[si] && screens[si].querySelector('iframe');
          if (fr && fr.contentWindow === event.source) { deckYtRetryInApp(si, 5); break; }
        }
        return;
      }
      if (data.event !== 'onError' || !DECK_YT_EMBED_BLOCKED[data.info]) return;
      for (let si = 0; si < MAX_SLOTS; si++) {
        const fr = screens[si] && screens[si].querySelector('iframe');
        if (fr && fr.contentWindow === event.source) { deckYtRetryInApp(si, data.info); break; }
      }
    } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:82', e); }
  });

  // Wire Settings ▸ Accounts ▸ YouTube player sign-in (defaultSession cookies for Premium / ad-free playback).
  async function deckYtBrowserAuthPaint() {
    const pill = document.getElementById('ytBrowserAuthStatus');
    const btn = document.getElementById('btnYtBrowserSignIn');
    if (!pill || !window.deck || typeof window.deck.ytBrowserAuthStatus !== 'function') return;
    try {
      const st = await window.deck.ytBrowserAuthStatus();
      const on = !!(st && st.signedIn);
      pill.textContent = on ? 'Signed in (Premium / cookies active)' : 'Not signed in on this PC';
      pill.classList.toggle('ok', on);
      if (btn) btn.textContent = on ? 'Manage YouTube sign-in' : 'Sign in to YouTube';
    } catch (_) {}
  }
  try {
    const btn = document.getElementById('btnYtBrowserSignIn');
    if (btn && !btn._ytBrowserWired) {
      btn._ytBrowserWired = true;
      btn.addEventListener('click', async () => {
        try {
          if (window.deck && typeof window.deck.ytBrowserLogin === 'function') await window.deck.ytBrowserLogin();
        } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:yt-login', e); }
      });
    }
    const sm = document.getElementById('settingsModal');
    if (sm) {
      new MutationObserver(() => { if (sm.classList.contains('open')) deckYtBrowserAuthPaint(); }).observe(sm, { attributes: true, attributeFilter: ['class'] });
    }
    if (window.deck && typeof window.deck.onSigninDone === 'function') {
      window.deck.onSigninDone(() => { deckYtBrowserAuthPaint(); });
    }
    setTimeout(deckYtBrowserAuthPaint, 1500);
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('34-youtube-page-fallback:yt-auth-wire', e); }
